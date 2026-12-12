import { Router } from "express";
import { z } from "zod";
import { prisma, withTenant } from "../db.js";
import { sendReport, type Report } from "../services/exporters.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm, can } from "../middleware/auth.js";
import { BOARDING_STATUSES, canTransition, manifestLocked } from "../services/trip.js";
import { randomToken } from "../crypto.js";
import { audit } from "../audit.js";

/** Mounted at /api/v1/parks/:parkSlug/trips */
export const manifestRouter = Router({ mergeParams: true });
manifestRouter.use(requireAuth);
const T = (r: any): string => r.tenantId, U = (r: any): string => r.auth.userId, ROLE = (r: any): string => r.role;
const uuid = z.string().uuid();

/** Full-access roles pass; driver/conductor pass only for trips they are assigned to (TripStaff). Tenant comes from verified membership. */
const tripAccess = (allPerm: string, assignedPerm: string) => asyncH(async (req, res, next) => {
  const ms = await prisma.membership.findMany({ where: { userId: U(req), status: 'ACTIVE', tenant: { slug: String(req.params.parkSlug), status: 'ACTIVE' } } });
  if (!ms.length) return res.status(404).json({ error: 'Not found' });
  const full = ms.find((m) => can(m.role, allPerm));
  const assigned = ms.find((m) => can(m.role, assignedPerm));
  const m = full ?? assigned;
  if (!m) return res.status(403).json({ error: 'Forbidden' });
  (req as any).tenantId = m.tenantId; (req as any).role = m.role;
  if (full) return next();
  const a = await withTenant(m.tenantId, (tx) => tx.tripStaff.findFirst({ where: { tenantId: m.tenantId, tripId: uuid.parse(req.params.id), userId: U(req) } }));
  return a ? next() : res.status(404).json({ error: 'Not found' });
});

async function loadManifest(req: any) {
  const id = uuid.parse(req.params.id);
  const out = await withTenant(T(req), async (tx) => {
    const trip = await tx.trip.findFirst({ where: { id, tenantId: T(req) }, include: { vehicle: { select: { regNumber: true } } } });
    if (!trip) return null;
    const [tickets, locs, cargo] = await Promise.all([
      tx.ticket.findMany({ where: { tenantId: T(req), booking: { tripId: id } }, include: { booking: { select: { reference: true, source: true, status: true, contactPhone: true, currency: true, payments: { select: { status: true, method: true } } } } }, orderBy: { seatLabel: "asc" } }),
      tx.location.findMany({ where: { tenantId: T(req), id: { in: [trip.fromId, trip.toId] } } }),
      tx.cargoItem.count({ where: { tenantId: T(req), tripId: id } }),
    ]);
    return { trip, tickets, locs, cargo };
  });
  if (!out) return null;
  const { trip, tickets, locs } = out, nm = (i: string) => locs.find((l) => l.id === i)?.name ?? "";
  const showPhone = can(ROLE(req), "manifest.manage"); // drivers/conductors don't get phone numbers
  const rows = tickets.map((t) => ({ ticketId: t.id, ticketNo: t.number, reference: t.booking.reference, passenger: t.passenger, seat: t.seatLabel, phone: showPhone ? t.booking.contactPhone : undefined,
    from: nm(trip.fromId), to: nm(trip.toId), fareMinor: trip.fareMinor.toString(), paid: t.booking.payments.some((p) => p.status === "SUCCESSFUL"), source: t.booking.source, boarding: t.boardingStatus }));
  const live = rows.filter((r) => r.boarding !== "CANCELLED");
  return ({ trip: { id: trip.id, status: trip.status, departsAt: trip.departsAt, actualDepartAt: trip.actualDepartAt, vehicle: trip.vehicle.regNumber, locked: manifestLocked(trip.status) },
    summary: { capacity: trip.capacity, booked: live.length, boarded: rows.filter((r) => r.boarding === "BOARDED").length, noShow: rows.filter((r) => r.boarding === "NO_SHOW").length, cancelled: rows.length - live.length, available: trip.capacity - live.length,
      paidMinor: live.filter((r) => r.paid).reduce((a, r) => a + BigInt(r.fareMinor), 0n).toString(), unpaidMinor: live.filter((r) => !r.paid).reduce((a, r) => a + BigInt(r.fareMinor), 0n).toString(), cargoItems: out.cargo }, rows }); // BigInt sums → strings
}


const boardSchema = z.object({ status: z.enum(BOARDING_STATUSES) });
async function setBoarding(req: any, res: any, correction: boolean) {
  const v = boardSchema.parse(req.body);
  const reason = correction ? z.string().trim().min(5).max(300).parse(req.body.reason) : null;
  const r = await withTenant(T(req), async (tx) => {
    const t = await tx.ticket.findFirst({ where: { id: uuid.parse(req.params.ticketId), tenantId: T(req) }, include: { booking: { include: { trip: true } } } });
    if (!t || t.booking.tripId !== uuid.parse(req.params.id)) return "NF" as const;
    if (manifestLocked(t.booking.trip.status) !== correction) return correction ? ("NOTLOCKED" as const) : ("LOCKED" as const);
    await tx.ticket.update({ where: { id: t.id }, data: { boardingStatus: v.status, redeemedAt: v.status === "BOARDED" ? t.redeemedAt ?? new Date() : t.redeemedAt } });
    return { from: t.boardingStatus };
  });
  if (r === "NF") return res.status(404).json({ error: "Not found" });
  if (r === "LOCKED") return res.status(409).json({ error: "Manifest is locked after departure; use an authorised correction" });
  if (r === "NOTLOCKED") return res.status(409).json({ error: "Use the normal boarding action before departure" });
  await audit(correction ? "manifest.correction" : "manifest.boarding", { tenantId: T(req), actorId: U(req), resource: String(req.params.ticketId), ip: req.ip, meta: { from: r.from, to: v.status, reason } });
  res.json({ ok: true });
}
manifestRouter.post("/:id/manifest/tickets/:ticketId/boarding", tripAccess("manifest.manage", "boarding.confirm"), asyncH((req, res) => setBoarding(req, res, false)));
manifestRouter.post("/:id/manifest/tickets/:ticketId/correction", requirePerm("manifest.correct"), asyncH((req, res) => setBoarding(req, res, true)));

// Lifecycle transitions with departure control + vehicle clearance.
manifestRouter.post("/:id/status", requirePerm("trip.manage"), asyncH(async (req, res) => {
  const { to } = z.object({ to: z.enum(["BOARDING", "READY", "DEPARTED", "IN_TRANSIT", "ARRIVED", "COMPLETED", "CANCELLED", "DELAYED"]) }).parse(req.body);
  const r = await withTenant(T(req), async (tx) => {
    const t = await tx.trip.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) } });
    if (!t) return "NF" as const;
    if (!canTransition(t.status, to)) return "BAD" as const;
    const upd = await tx.trip.updateMany({ where: { id: t.id, status: t.status }, data: { status: to, ...(to === "DEPARTED" ? { actualDepartAt: new Date() } : {}) } }); // optimistic: concurrent change loses
    if (upd.count !== 1) return "BAD" as const;
    if (to === "DEPARTED") await tx.vehicle.update({ where: { id: t.vehicleId }, data: { status: "ON_TRIP" } });
    if (to === "COMPLETED") await tx.vehicle.update({ where: { id: t.vehicleId }, data: { status: "PENDING_CLEARANCE" } }); // not reusable until inspected
    if (to === "CANCELLED") await tx.tripSeat.updateMany({ where: { tenantId: T(req), tripId: t.id, status: { in: ["HELD", "AVAILABLE"] } }, data: { status: "UNAVAILABLE", holdUntil: null } });
    return t.status;
  });
  if (r === "NF") return res.status(404).json({ error: "Not found" });
  if (r === "BAD") return res.status(409).json({ error: "Invalid status change" });
  await audit("trip.status", { tenantId: T(req), actorId: U(req), resource: String(req.params.id), ip: req.ip, meta: { from: r, to } });
  res.json({ ok: true });
}));

// ---- Cargo (separate capacity from passengers) ----
const cargoSchema = z.object({ description: z.string().trim().min(2).max(200), category: z.string().trim().min(2).max(40), quantity: z.number().int().min(1).max(10000), weightKg: z.number().min(0).max(100000),
  ownerName: z.string().trim().min(2).max(100), ownerPhone: z.string().trim().min(5).max(20), destination: z.string().trim().min(2).max(80), feeMinor: z.number().int().min(0), notes: z.string().max(500).optional() });

manifestRouter.post("/:id/cargo", requirePerm("cargo.manage"), asyncH(async (req, res) => {
  const v = cargoSchema.parse(req.body);
  const r = await withTenant(T(req), async (tx) => {
    const t = await tx.trip.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) }, include: { vehicle: true } });
    if (!t) return "NF" as const;
    if (manifestLocked(t.status) || ["CANCELLED"].includes(t.status)) return "LOCKED" as const;
    if (t.vehicle.cargoKg) {
      const sum = await tx.cargoItem.aggregate({ _sum: { weightKg: true }, where: { tenantId: T(req), tripId: t.id } });
      if (Number(sum._sum.weightKg ?? 0) + v.weightKg > Number(t.vehicle.cargoKg)) return "FULL" as const;
    }
    return tx.cargoItem.create({ data: { tenantId: T(req), tripId: t.id, reference: `CG${randomToken(5).toUpperCase().replace(/[^A-Z0-9]/g, "X")}`, ...v, feeMinor: BigInt(v.feeMinor), currency: t.currency, receivedBy: U(req) } });
  });
  if (r === "NF") return res.status(404).json({ error: "Not found" });
  if (r === "LOCKED") return res.status(409).json({ error: "Trip is closed for cargo" });
  if (r === "FULL") return res.status(409).json({ error: "Cargo capacity exceeded" });
  await audit("cargo.received", { tenantId: T(req), actorId: U(req), resource: r.id, ip: req.ip });
  res.status(201).json({ ...r, feeMinor: r.feeMinor.toString(), weightKg: r.weightKg.toString() });
}));

manifestRouter.get("/:id/cargo", requirePerm("cargo.manage"), asyncH(async (req, res) => {
  const rows = await withTenant(T(req), (tx) => tx.cargoItem.findMany({ where: { tenantId: T(req), tripId: uuid.parse(req.params.id) }, orderBy: { createdAt: "asc" } }));
  res.json(rows.map((c) => ({ ...c, feeMinor: c.feeMinor.toString(), weightKg: c.weightKg.toString() })));
}));

// Cash payment for cargo: ledger entry (kind CARGO_SALE) attributed to the cashier; counted in their shift on close.
manifestRouter.post("/:id/cargo/:cargoId/pay", requirePerm("cargo.manage"), asyncH(async (req, res) => {
  const r = await withTenant(T(req), async (tx) => {
    const shift = await tx.cashierShift.findFirst({ where: { tenantId: T(req), cashierId: U(req), closedAt: null } });
    if (!shift) return "NOSHIFT" as const;
    const c = await tx.cargoItem.findFirst({ where: { id: uuid.parse(req.params.cargoId), tripId: uuid.parse(req.params.id), tenantId: T(req) } });
    if (!c) return "NF" as const;
    const claimed = await tx.cargoItem.updateMany({ where: { id: c.id, paymentStatus: "UNPAID" }, data: { paymentStatus: "PAID" } });
    if (claimed.count !== 1) return "PAID" as const;
    await tx.ledgerEntry.create({ data: { tenantId: T(req), reference: `CARGO-${c.id}`, kind: "CARGO_SALE", amountMinor: c.feeMinor, currency: c.currency, tripId: c.tripId, cashierId: U(req) } });
    return "OK" as const;
  });
  if (r === "NF") return res.status(404).json({ error: "Not found" });
  if (r === "NOSHIFT") return res.status(409).json({ error: "Open a shift first" });
  if (r === "PAID") return res.status(409).json({ error: "Already paid" });
  await audit("cargo.paid", { tenantId: T(req), actorId: U(req), resource: String(req.params.cargoId), ip: req.ip });
  res.json({ ok: true });
}));

// Vehicle clearance after a completed trip.
export const clearanceRouter = Router({ mergeParams: true });
clearanceRouter.post("/vehicles/:vehicleId/clear", requireAuth, requirePerm("vehicle.manage"), asyncH(async (req, res) => {
  const r = await withTenant(T(req), (tx) => tx.vehicle.updateMany({ where: { id: uuid.parse(req.params.vehicleId), tenantId: T(req), status: "PENDING_CLEARANCE" }, data: { status: "AVAILABLE" } }));
  if (!r.count) return res.status(404).json({ error: "No vehicle awaiting clearance" });
  await audit("vehicle.cleared", { tenantId: T(req), actorId: U(req), resource: String(req.params.vehicleId), ip: req.ip });
  res.json({ ok: true });
}));

manifestRouter.get('/:id/manifest', tripAccess('manifest.view', 'manifest.view.assigned'), asyncH(async (req, res) => { const m = await loadManifest(req); m ? res.json(m) : res.status(404).json({ error: 'Not found' }); }));

const FMT = z.enum(['csv', 'xlsx', 'pdf']);
manifestRouter.get('/:id/manifest.:fmt', tripAccess('manifest.view', 'manifest.view.assigned'), asyncH(async (req, res) => {
  const m = await loadManifest(req); if (!m) return res.status(404).json({ error: 'Not found' });
  const hasPhone = m.rows.some((r) => r.phone !== undefined);
  const rep: Report = { title: `Passenger manifest — ${m.trip.vehicle}`, subtitle: `Departure ${new Date(m.trip.departsAt).toISOString()} · status ${m.trip.status} · booked ${m.summary.booked}/${m.summary.capacity} · boarded ${m.summary.boarded}`,
    columns: [{ key: 'seat', label: 'Seat' }, { key: 'passenger', label: 'Passenger' }, { key: 'ticketNo', label: 'Ticket' }, { key: 'reference', label: 'Booking' }, ...(hasPhone ? [{ key: 'phone', label: 'Phone' }] : []), { key: 'source', label: 'Source' }, { key: 'paid', label: 'Paid' }, { key: 'boarding', label: 'Status' }, { key: 'fareMinor', label: 'Fare', money: true }],
    rows: m.rows.map((r) => ({ ...r, paid: r.paid ? 'Yes' : 'No' })) };
  await audit('manifest.export', { tenantId: T(req), actorId: U(req), resource: String(req.params.id), ip: req.ip, meta: { format: req.params.fmt } });
  await sendReport(res, rep, FMT.parse(req.params.fmt), `manifest-${m.trip.vehicle}`);
}));

manifestRouter.get('/:id/cargo.:fmt', requirePerm('cargo.manage'), asyncH(async (req, res) => {
  const rows = await withTenant(T(req), (tx) => tx.cargoItem.findMany({ where: { tenantId: T(req), tripId: uuid.parse(req.params.id) }, orderBy: { createdAt: 'asc' } }));
  const rep: Report = { title: 'Cargo manifest', columns: [{ key: 'reference', label: 'Reference' }, { key: 'description', label: 'Description' }, { key: 'category', label: 'Category' }, { key: 'quantity', label: 'Qty' }, { key: 'weightKg', label: 'Weight kg' }, { key: 'ownerName', label: 'Owner' }, { key: 'ownerPhone', label: 'Phone' }, { key: 'destination', label: 'Destination' }, { key: 'feeMinor', label: 'Fee', money: true }, { key: 'paymentStatus', label: 'Payment' }],
    rows: rows.map((c) => ({ ...c, weightKg: c.weightKg.toString(), feeMinor: c.feeMinor.toString() })) };
  await sendReport(res, rep, FMT.parse(req.params.fmt), 'cargo-manifest');
}));

// Trip list: managers see all; drivers/conductors only trips they are assigned to.
manifestRouter.get('/', asyncH(async (req, res) => {
  const ms = await prisma.membership.findMany({ where: { userId: U(req), status: 'ACTIVE', tenant: { slug: String(req.params.parkSlug), status: 'ACTIVE' } } });
  const all = ms.find((m) => can(m.role, 'trip.view') || can(m.role, 'trip.manage') || can(m.role, 'manifest.view'));
  const mine = ms.find((m) => can(m.role, 'trip.view.assigned'));
  const m = all ?? mine;
  if (!m) return res.status(ms.length ? 403 : 404).json({ error: ms.length ? 'Forbidden' : 'Not found' });
  const q = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).parse(req.query);
  const from = q.date ? new Date(q.date + 'T00:00:00Z') : new Date(Date.now() - 86_400_000);
  const to = q.date ? new Date(from.getTime() + 86_400_000) : new Date(Date.now() + 14 * 86_400_000);
  const out = await withTenant(m.tenantId, async (tx) => {
    const trips = await tx.trip.findMany({ where: { tenantId: m.tenantId, departsAt: { gte: from, lt: to }, ...(all ? {} : { id: { in: (await tx.tripStaff.findMany({ where: { tenantId: m.tenantId, userId: U(req) }, select: { tripId: true } })).map((x) => x.tripId) } }) }, orderBy: { departsAt: 'asc' }, take: 100, include: { vehicle: { select: { regNumber: true } } } });
    const locs = await tx.location.findMany({ where: { tenantId: m.tenantId } });
    const staff = await tx.tripStaff.findMany({ where: { tenantId: m.tenantId, tripId: { in: trips.map((t) => t.id) } } });
    const names = await prisma.user.findMany({ where: { id: { in: staff.map((x) => x.userId) } }, select: { id: true, fullName: true } });
    const booked = await tx.ticket.groupBy({ by: ['bookingId'], where: { tenantId: m.tenantId, booking: { tripId: { in: trips.map((t) => t.id) } }, boardingStatus: { not: 'CANCELLED' } }, _count: true });
    const nm = (id: string) => locs.find((l) => l.id === id)?.name ?? '';
    const bookingTrip = new Map((await tx.booking.findMany({ where: { id: { in: booked.map((b) => b.bookingId) } }, select: { id: true, tripId: true } })).map((b) => [b.id, b.tripId]));
    const count = new Map<string, number>(); booked.forEach((b) => { const t = bookingTrip.get(b.bookingId); if (t) count.set(t, (count.get(t) ?? 0) + b._count); });
    return trips.map((t) => ({ id: t.id, from: nm(t.fromId), to: nm(t.toId), departsAt: t.departsAt, status: t.status, vehicle: t.vehicle.regNumber, capacity: t.capacity, booked: count.get(t.id) ?? 0,
      staff: staff.filter((x) => x.tripId === t.id).map((x) => ({ role: x.role, name: names.find((n) => n.id === x.userId)?.fullName ?? '' })) }));
  });
  res.json({ canManage: !!ms.find((x) => can(x.role, 'trip.manage')), trips: out });
}));

manifestRouter.post('/:id/staff', requirePerm('trip.manage'), asyncH(async (req, res) => {
  const v = z.object({ userId: uuid, role: z.enum(['DRIVER', 'CONDUCTOR']) }).parse(req.body);
  const ok = await prisma.membership.findFirst({ where: { tenantId: T(req), userId: v.userId, role: v.role, status: 'ACTIVE' } }); // must be this park's active driver/conductor
  if (!ok) return res.status(422).json({ error: 'User is not an active ' + v.role.toLowerCase() + ' of this park' });
  const r = await withTenant(T(req), async (tx) => {
    const t = await tx.trip.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) } });
    if (!t || manifestLocked(t.status)) return null;
    return tx.tripStaff.create({ data: { tenantId: T(req), tripId: t.id, userId: v.userId, role: v.role } }).catch(() => 'DUP' as const);
  });
  if (r === null) return res.status(409).json({ error: 'Trip not found or already departed' });
  if (r === 'DUP') return res.status(409).json({ error: 'Already assigned' });
  await audit('trip.staff.assigned', { tenantId: T(req), actorId: U(req), resource: String(req.params.id), ip: req.ip, meta: v });
  res.status(201).json({ ok: true });
}));

clearanceRouter.get('/staff-directory', requireAuth, requirePerm('trip.manage'), asyncH(async (req, res) => {
  const ms = await prisma.membership.findMany({ where: { tenantId: T(req), status: 'ACTIVE', role: { in: ['DRIVER', 'CONDUCTOR'] } }, include: { user: { select: { id: true, fullName: true } } } });
  res.json(ms.map((m) => ({ userId: m.user.id, name: m.user.fullName, role: m.role })));
}));

manifestRouter.post('/:id/incidents', tripAccess('trip.manage', 'incident.report'), asyncH(async (req, res) => {
  const v = z.object({ type: z.enum(['DELAY', 'BREAKDOWN', 'ACCIDENT', 'OTHER']), description: z.string().trim().min(3).max(1000) }).parse(req.body);
  const i = await withTenant(T(req), async (tx) => { const t = await tx.trip.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) } }); return t ? tx.incident.create({ data: { tenantId: T(req), tripId: t.id, reporterId: U(req), ...v } }) : null; });
  if (!i) return res.status(404).json({ error: 'Not found' });
  await audit('incident.reported', { tenantId: T(req), actorId: U(req), resource: i.id, ip: req.ip, meta: { type: v.type } });
  res.status(201).json({ id: i.id });
}));
manifestRouter.get('/:id/incidents', tripAccess('trip.manage', 'incident.report'), asyncH(async (req, res) => {
  res.json(await withTenant(T(req), (tx) => tx.incident.findMany({ where: { tenantId: T(req), tripId: uuid.parse(req.params.id) }, orderBy: { createdAt: 'desc' } })));
}));
