import { readBrand, logoUrlFor } from "../services/branding.js";
import { Router } from "express";
import { z } from "zod";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { withTenant, prisma } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm, can } from "../middleware/auth.js";
import { BookingError, createBooking, confirmAndIssueTickets } from "../services/booking.js";
import { expectedCash, discrepancy, shiftStatusAfterClose } from "../services/pos.js";
import { deliverTicket, resendDelivery } from "../services/delivery.js";
import { cappedDiscount } from "../services/pos.js";
import { audit } from "../audit.js";
import { randomToken } from "../crypto.js";

/** Mounted at /api/v1/parks/:parkSlug/pos */
export const posRouter = Router({ mergeParams: true });
posRouter.use(requireAuth);
const T = (r: any): string => r.tenantId, U = (r: any): string => r.auth.userId, ROLE = (r: any): string => r.role;
const money = z.coerce.bigint().refine((v) => v >= 0n, "Must not be negative");

posRouter.post("/shifts/open", requirePerm("shift.own"), asyncH(async (req, res) => {
  const { openingFloatMinor } = z.object({ openingFloatMinor: money }).parse(req.body);
  const s = await withTenant(T(req), (tx) => tx.cashierShift.create({ data: { tenantId: T(req), cashierId: U(req), openingFloatMinor } })).catch(() => null); // partial unique index rejects a 2nd open shift
  if (!s) return res.status(409).json({ error: "You already have an open shift" });
  await audit("shift.opened", { tenantId: T(req), actorId: U(req), resource: s.id, ip: req.ip });
  res.status(201).json({ ...s, openingFloatMinor: s.openingFloatMinor.toString() });
}));

posRouter.get("/shifts/current", requirePerm("shift.own"), asyncH(async (req, res) => {
  const s = await withTenant(T(req), (tx) => tx.cashierShift.findFirst({ where: { tenantId: T(req), cashierId: U(req), closedAt: null } }));
  res.json(s ? { id: s.id, openedAt: s.openedAt, openingFloatMinor: s.openingFloatMinor.toString() } : null);
}));

posRouter.post("/shifts/close", requirePerm("shift.own"), asyncH(async (req, res) => {
  const { actualCashMinor } = z.object({ actualCashMinor: money }).parse(req.body);
  const out = await withTenant(T(req), async (tx) => {
    const s = await tx.cashierShift.findFirst({ where: { tenantId: T(req), cashierId: U(req), closedAt: null } });
    if (!s) return null;
    const sales = await tx.payment.aggregate({ _sum: { amountMinor: true }, where: { tenantId: T(req), shiftId: s.id, method: "CASH", status: { in: ["SUCCESSFUL", "REFUNDED"] } } });
    const refunds = await tx.refund.aggregate({ _sum: { amountMinor: true }, where: { tenantId: T(req), shiftId: s.id, method: "CASH" } });
    const cargo = await tx.ledgerEntry.aggregate({ _sum: { amountMinor: true }, where: { tenantId: T(req), kind: "CARGO_SALE", cashierId: U(req), createdAt: { gte: s.openedAt } } });
    const expected = expectedCash(s.openingFloatMinor, (sales._sum.amountMinor ?? 0n) + (cargo._sum.amountMinor ?? 0n), refunds._sum.amountMinor ?? 0n);
    const d = discrepancy(actualCashMinor, expected);
    return tx.cashierShift.update({ where: { id: s.id }, data: { closedAt: new Date(), expectedCashMinor: expected, actualCashMinor, discrepancyMinor: d, status: shiftStatusAfterClose(d) } });
  });
  if (!out) return res.status(404).json({ error: "No open shift" });
  await audit("shift.closed", { tenantId: T(req), actorId: U(req), resource: out.id, ip: req.ip, meta: { discrepancyMinor: String(out.discrepancyMinor) } });
  res.json({ status: out.status, expectedCashMinor: String(out.expectedCashMinor), discrepancyMinor: String(out.discrepancyMinor) });
}));

// Closed shifts are never edited; a manager only records a review decision.
posRouter.post("/shifts/:id/review", requirePerm("shift.review"), asyncH(async (req, res) => {
  const v = z.object({ note: z.string().trim().min(3).max(500) }).parse(req.body);
  const r = await withTenant(T(req), (tx) => tx.cashierShift.updateMany({ where: { id: z.string().uuid().parse(req.params.id), tenantId: T(req), status: "NEEDS_REVIEW" }, data: { status: "REVIEWED", reviewedBy: U(req), reviewNote: v.note } }));
  if (!r.count) return res.status(404).json({ error: "No shift awaiting review" });
  await audit("shift.reviewed", { tenantId: T(req), actorId: U(req), resource: String(req.params.id), ip: req.ip });
  res.json({ ok: true });
}));

const saleSchema = z.object({
  clientRef: z.string().uuid(), // idempotency: a retried request cannot create a second sale
  tripId: z.string().uuid(), seats: z.array(z.string().max(6)).min(1).max(8), passengers: z.array(z.string().trim().min(2).max(100)).min(1).max(8),
  phone: z.string().trim().max(20).optional(), country: z.string().length(2).toUpperCase().optional(), email: z.string().trim().toLowerCase().email().optional(),
  discountMinor: money.optional(), discountReason: z.string().trim().min(3).max(200).optional(),
  method: z.literal("CASH"), cashReceivedConfirmed: z.literal(true), // payment is "paid" only after the cashier confirms receipt
});

posRouter.post("/sales", requirePerm("pos.sell"), asyncH(async (req, res) => {
  const v = saleSchema.parse(req.body);
  const phone = v.phone ? parsePhoneNumberFromString(v.phone, (v.country ?? "SL") as any) : undefined;
  if (v.phone && !phone?.isValid()) return res.status(422).json({ error: "Invalid phone number" });
  const key = `pos:${T(req)}:${v.clientRef}`;
  try {
    const out = await withTenant(T(req), async (tx) => {
      const prior = await tx.payment.findUnique({ where: { idempotencyKey: key }, include: { booking: { include: { tickets: true } } } });
      if (prior) return { booking: prior.booking, payment: prior, tickets: prior.booking.tickets, replay: true };
      const shift = await tx.cashierShift.findFirst({ where: { tenantId: T(req), cashierId: U(req), closedAt: null } });
      if (!shift) throw new BookingError("NO_SHIFT", "Open a shift before selling", 409);
      const created = await createBooking(tx, { tenantId: T(req), tripId: v.tripId, source: "POS", labels: v.seats, passengers: v.passengers });
      const disc = v.discountMinor ?? 0n;
      if (disc > 0n) {
        if (!can(ROLE(req), "discount.apply") || !v.discountReason) throw new BookingError("DISCOUNT_FORBIDDEN", "Discount not permitted or reason missing", 403);
        if (!cappedDiscount(created.booking.totalMinor, disc, ROLE(req))) throw new BookingError("DISCOUNT_TOO_LARGE", "Discount exceeds your limit", 403);
      }
      const booking = await tx.booking.update({ where: { id: created.booking.id }, data: { contactPhone: phone?.number, contactEmail: v.email, discountMinor: disc, discountReason: v.discountReason, totalMinor: created.booking.totalMinor - disc } });
      const payment = await tx.payment.create({ data: { tenantId: T(req), bookingId: booking.id, method: "CASH", provider: null, idempotencyKey: key, amountMinor: booking.totalMinor, currency: booking.currency, status: "SUCCESSFUL", cashierId: U(req), shiftId: shift.id } }); // never a Monime record
      await tx.ledgerEntry.create({ data: { tenantId: T(req), reference: `SALE-${payment.id}`, kind: "SALE", amountMinor: payment.amountMinor, currency: payment.currency, bookingId: booking.id, tripId: booking.tripId, cashierId: U(req) } });
      const tickets = await confirmAndIssueTickets(tx, T(req), booking.id);
      return { booking, payment, tickets, replay: false };
    });
    if (!out.replay) await deliverTicket(T(req), out.booking.id, { phone: phone?.number, email: v.email }).catch(() => null); // best-effort; deduped; never re-issues tickets
    if (!out.replay) await audit("pos.sale", { tenantId: T(req), actorId: U(req), resource: out.payment.id, ip: req.ip });
    res.status(out.replay ? 200 : 201).json({ paymentId: out.payment.id, reference: out.booking.reference, receiptNo: out.payment.id.slice(0, 8).toUpperCase(), totalMinor: out.booking.totalMinor.toString(), currency: out.booking.currency, tickets: out.tickets.map((t) => ({ number: t.number, seat: t.seatLabel, pdf: `/api/v1/tickets/pdf/${t.verifyToken}` })) });
  } catch (e) {
    if (e instanceof BookingError) return res.status(e.status).json({ error: e.message, code: e.code });
    throw e;
  }
}));

posRouter.get("/transactions", requirePerm("txn.view.own"), asyncH(async (req, res) => {
  const q = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), cashierId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1) }).parse(req.query);
  const own = !can(ROLE(req), "report.view"); // cashiers only ever see their own rows
  const from = q.date ? new Date(`${q.date}T00:00:00Z`) : new Date(Date.now() - 86_400_000);
  const rows = await withTenant(T(req), (tx) => tx.payment.findMany({ where: { tenantId: T(req), createdAt: { gte: from, lt: new Date(from.getTime() + 86_400_000) }, method: "CASH", cashierId: own ? U(req) : q.cashierId }, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * 50, take: 50, include: { booking: { select: { reference: true } } } }));
  res.json(rows.map((p) => ({ id: p.id, bookingRef: p.booking.reference, method: p.method, status: p.status, amountMinor: p.amountMinor.toString(), currency: p.currency, cashierId: p.cashierId, at: p.createdAt })));
}));

// Cash refund: independent record + reversing ledger entry; original payment/sale is preserved.
posRouter.post("/refunds", requirePerm("refund.approve"), asyncH(async (req, res) => {
  const v = z.object({ paymentId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).parse(req.body);
  const out = await withTenant(T(req), async (tx) => {
    const p = await tx.payment.findFirst({ where: { id: v.paymentId, tenantId: T(req), status: "SUCCESSFUL" } });
    if (!p) return "NOPAY" as const;
    if (p.method !== "CASH") return "NOTCASH" as const; // Monime refunds need provider confirmation (not built yet)
    const shift = await tx.cashierShift.findFirst({ where: { tenantId: T(req), cashierId: U(req), closedAt: null } });
    if (!shift) return "NOSHIFT" as const;
    const claimed = await tx.payment.updateMany({ where: { id: p.id, status: "SUCCESSFUL" }, data: { status: "REFUNDED" } });
    if (claimed.count !== 1) return "NOPAY" as const;
    const r = await tx.refund.create({ data: { tenantId: T(req), paymentId: p.id, reference: `RF-${randomToken(6)}`, amountMinor: p.amountMinor, method: "CASH", reason: v.reason, operatorId: U(req), shiftId: shift.id } });
    await tx.ledgerEntry.create({ data: { tenantId: T(req), reference: `REFUND-${r.id}`, kind: "REFUND", amountMinor: -p.amountMinor, currency: p.currency, bookingId: p.bookingId, cashierId: U(req) } });
    await tx.booking.update({ where: { id: p.bookingId }, data: { status: "REFUNDED" } });
    await tx.tripSeat.updateMany({ where: { tenantId: T(req), bookingId: p.bookingId }, data: { status: "AVAILABLE", holdUntil: null, bookingId: null } });
    return r;
  });
  if (out === "NOPAY") return res.status(404).json({ error: "No refundable payment" });
  if (out === "NOTCASH") return res.status(422).json({ error: "Only cash payments can be refunded here" });
  if (out === "NOSHIFT") return res.status(409).json({ error: "Open a shift to pay out a cash refund" });
  await audit("refund.cash", { tenantId: T(req), actorId: U(req), resource: out.id, ip: req.ip });
  res.status(201).json({ reference: out.reference, amountMinor: out.amountMinor.toString() });
}));

// Staff view of open trips for the POS (names resolved, live availability).
posRouter.get('/trips', requirePerm('pos.sell'), asyncH(async (req, res) => {
  const out = await withTenant(T(req), async (tx) => {
    const trips = await tx.trip.findMany({ where: { tenantId: T(req), status: { in: ['SCHEDULED', 'BOARDING'] }, departsAt: { gt: new Date() } }, orderBy: { departsAt: 'asc' }, take: 40, include: { vehicle: { select: { regNumber: true, category: true } } } });
    const locs = await tx.location.findMany({ where: { tenantId: T(req) } });
    const nm = (id: string) => locs.find((l) => l.id === id)?.name ?? '';
    const now = new Date();
    return Promise.all(trips.map(async (t) => ({ id: t.id, from: nm(t.fromId), to: nm(t.toId), departsAt: t.departsAt, fareMinor: t.fareMinor.toString(), currency: t.currency, vehicle: t.vehicle,
      seats: (await tx.tripSeat.findMany({ where: { tenantId: T(req), tripId: t.id }, select: { label: true, status: true, holdUntil: true }, orderBy: { id: 'asc' } })).map((s) => ({ label: s.label, status: s.status === 'HELD' && (!s.holdUntil || s.holdUntil < now) ? 'AVAILABLE' : s.status })) })));
  });
  res.json(out);
}));

// Receipt data (rendered/printed by the client; 80mm-friendly).
posRouter.get('/receipts/:paymentId', requirePerm('txn.view.own'), asyncH(async (req, res) => {
  const own = !can(ROLE(req), 'report.view');
  const r = await withTenant(T(req), async (tx) => {
    const p = await tx.payment.findFirst({ where: { id: z.string().uuid().parse(req.params.paymentId), tenantId: T(req), ...(own ? { cashierId: U(req) } : {}) }, include: { booking: { include: { tickets: true, trip: { include: { vehicle: true, tenant: { select: { name: true, settings: true } } } } } } } });
    if (!p) return null;
    const locs = await tx.location.findMany({ where: { tenantId: T(req), id: { in: [p.booking.trip.fromId, p.booking.trip.toId] } } });
    const cashier = p.cashierId ? await prisma.user.findUnique({ where: { id: p.cashierId }, select: { fullName: true } }) : null;
    return { p, locs, cashier };
  });
  if (!r) return res.status(404).json({ error: 'Not found' });
  const { p, locs, cashier } = r, t = p.booking.trip, nm = (id: string) => locs.find((l) => l.id === id)?.name ?? '';
  const br = readBrand(t.tenant.settings);
  res.json({ park: t.tenant.name, brandColor: br.brandColor, address: br.address, contactPhone: br.contactPhone, footer: br.receiptFooter, timezone: br.timezone, logoUrl: await logoUrlFor(T(req)), receiptNo: p.id.slice(0, 8).toUpperCase(), reference: p.booking.reference, cashier: cashier?.fullName, method: p.method, status: p.status, currency: p.currency,
    grossMinor: (p.booking.totalMinor + p.booking.discountMinor).toString(), discountMinor: p.booking.discountMinor.toString(), totalMinor: p.amountMinor.toString(), at: p.createdAt,
    trip: { from: nm(t.fromId), to: nm(t.toId), departsAt: t.departsAt, vehicle: t.vehicle.regNumber }, tickets: p.booking.tickets.map((x) => ({ number: x.number, passenger: x.passenger, seat: x.seatLabel })) });
}));

posRouter.post('/bookings/:reference/resend', requirePerm('pos.sell'), asyncH(async (req, res) => {
  const b = await withTenant(T(req), (tx) => tx.booking.findFirst({ where: { reference: String(req.params.reference), tenantId: T(req), status: 'CONFIRMED' }, select: { id: true } }));
  if (!b) return res.status(404).json({ error: 'Not found' });
  res.json({ retried: await resendDelivery(T(req), b.id) });
}));

// Monime has no refund API (docs caph.2025-08-23): request is recorded PENDING_PROVIDER; finance pays out via Monime
// dashboard/other channel and then confirms with the provider reference. Nothing is called 'refunded' until then.
posRouter.post('/refunds/provider', requirePerm('refund.approve'), asyncH(async (req, res) => {
  const v = z.object({ paymentId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }).parse(req.body);
  const out = await withTenant(T(req), async (tx) => {
    const p = await tx.payment.findFirst({ where: { id: v.paymentId, tenantId: T(req), method: 'MONIME', status: 'SUCCESSFUL' } });
    if (!p) return null;
    const dup = await tx.refund.findUnique({ where: { paymentId: p.id } });
    if (dup) return dup;
    await tx.booking.update({ where: { id: p.bookingId }, data: { status: 'REFUND_PENDING' } });
    await tx.tripSeat.updateMany({ where: { tenantId: T(req), bookingId: p.bookingId }, data: { status: 'AVAILABLE', holdUntil: null, bookingId: null } });
    return tx.refund.create({ data: { tenantId: T(req), paymentId: p.id, reference: `RF-${randomToken(6)}`, amountMinor: p.amountMinor, method: 'MONIME', reason: v.reason, operatorId: U(req), status: 'PENDING_PROVIDER' } });
  });
  if (!out) return res.status(404).json({ error: 'No refundable Monime payment' });
  await audit('refund.provider.requested', { tenantId: T(req), actorId: U(req), resource: out.id, ip: req.ip });
  res.status(202).json({ reference: out.reference, status: out.status });
}));

// ── Refund desk: lookup, list, confirm ──
posRouter.get('/refunds/lookup', requirePerm('refund.approve'), asyncH(async (req, res) => {
  const ref = z.string().regex(/^BK[A-Z0-9]{8}$/).parse(String(req.query.reference ?? '').trim().toUpperCase());
  const out = await withTenant(T(req), async (tx) => {
    const b = await tx.booking.findFirst({ where: { reference: ref, tenantId: T(req) }, include: { tickets: { select: { number: true, passenger: true, seatLabel: true } }, trip: { select: { departsAt: true, status: true } } } });
    if (!b) return null;
    const pays = await tx.payment.findMany({ where: { bookingId: b.id, tenantId: T(req) }, select: { id: true, method: true, status: true, amountMinor: true, currency: true }, orderBy: { createdAt: 'asc' } });
    const refunds = await tx.refund.findMany({ where: { paymentId: { in: pays.map((x) => x.id) }, tenantId: T(req) }, select: { paymentId: true, status: true, reference: true } });
    return { b, pays, refunds };
  });
  if (!out) return res.status(404).json({ error: 'Booking not found' });
  res.json({ reference: ref, status: out.b.status, departsAt: out.b.trip.departsAt, tripStatus: out.b.trip.status, tickets: out.b.tickets,
    payments: out.pays.map((x) => ({ id: x.id, method: x.method, status: x.status, amountMinor: x.amountMinor.toString(), currency: x.currency, refund: out.refunds.find((r) => r.paymentId === x.id) ?? null, providerRefundable: x.method === 'MONIME' && x.status === 'SUCCESSFUL' && !out.refunds.some((r) => r.paymentId === x.id) })) });
}));

posRouter.get('/refunds', requirePerm('refund.view'), asyncH(async (req, res) => {
  const status = z.enum(['PENDING_PROVIDER', 'COMPLETED']).optional().parse(req.query.status);
  const rows = await withTenant(T(req), async (tx) => {
    const rs = await tx.refund.findMany({ where: { tenantId: T(req), method: 'MONIME', ...(status ? { status } : {}) }, orderBy: { createdAt: 'desc' }, take: 200 });
    const pays = await tx.payment.findMany({ where: { id: { in: rs.map((r) => r.paymentId) }, tenantId: T(req) }, include: { booking: { select: { reference: true, contactPhone: true, contactEmail: true } } } });
    return rs.map((r) => ({ id: r.id, reference: r.reference, bookingReference: pays.find((p) => p.id === r.paymentId)?.booking.reference, amountMinor: r.amountMinor.toString(), status: r.status, reason: r.reason, providerRef: r.providerRef, requestedBy: r.operatorId, createdAt: r.createdAt, contact: pays.find((p) => p.id === r.paymentId)?.booking.contactPhone ?? pays.find((p) => p.id === r.paymentId)?.booking.contactEmail ?? null, canConfirm: r.status === 'PENDING_PROVIDER' && (r.operatorId !== U(req) || ROLE(req) === 'PARK_OWNER') }));
  });
  res.json(rows);
}));

posRouter.post('/refunds/:id/confirm', requirePerm('ledger.view'), asyncH(async (req, res) => {
  const v = z.object({ providerRef: z.string().trim().min(3).max(100), amountMinor: z.coerce.bigint() }).parse(req.body);
  const rid = z.string().uuid().parse(req.params.id);
  const pre = await withTenant(T(req), (tx) => tx.refund.findFirst({ where: { id: rid, tenantId: T(req), status: 'PENDING_PROVIDER' } }));
  if (!pre) return res.status(404).json({ error: 'No pending refund' });
  if (pre.operatorId === U(req) && ROLE(req) !== 'PARK_OWNER') return res.status(403).json({ error: 'A different person from the requester must confirm the payout' }); // four-eyes (the owner may self-confirm)
  if (v.amountMinor !== pre.amountMinor) return res.status(422).json({ error: 'Amount does not match the refund' }); // guards against confirming the wrong refund
  const dupRef = await withTenant(T(req), (tx) => tx.refund.findFirst({ where: { tenantId: T(req), providerRef: v.providerRef }, select: { id: true } }));
  if (dupRef) return res.status(409).json({ error: 'That provider reference was already used for another refund' });
  const r = await withTenant(T(req), async (tx) => {
    const c = await tx.refund.updateMany({ where: { id: z.string().uuid().parse(req.params.id), tenantId: T(req), status: 'PENDING_PROVIDER' }, data: { status: 'COMPLETED', providerRef: v.providerRef } });
    if (c.count !== 1) return null;
    const f = await tx.refund.findFirstOrThrow({ where: { id: String(req.params.id), tenantId: T(req) } });
    const p = await tx.payment.update({ where: { id: f.paymentId }, data: { status: 'REFUNDED' } });
    await tx.ledgerEntry.create({ data: { tenantId: T(req), reference: `REFUND-${f.id}`, kind: 'REFUND', amountMinor: -f.amountMinor, currency: p.currency, bookingId: p.bookingId } });
    await tx.booking.update({ where: { id: p.bookingId }, data: { status: 'REFUNDED' } });
    return f;
  });
  if (!r) return res.status(404).json({ error: 'No pending refund' });
  await audit('refund.provider.confirmed', { tenantId: T(req), actorId: U(req), resource: r.id, ip: req.ip });
  res.json({ ok: true });
}));
