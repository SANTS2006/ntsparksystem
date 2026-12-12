import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma, withTenant, tenantOfBooking } from "../db.js";
import { config } from "../config.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth } from "../middleware/auth.js";
import { createCheckoutSession, getCheckoutSession, monimeConfigured, verifyWebhook } from "../services/monime.js";
import { confirmAndIssueTickets } from "../services/booking.js";
import { deliverTicket } from "../services/delivery.js";
import { audit } from "../audit.js";

export const paymentRouter = Router();

// Backend creates the session; amount comes from the DB booking, never the client.
paymentRouter.post("/checkout", requireAuth, asyncH(async (req, res) => {
  if (!monimeConfigured()) return res.status(503).json({ error: "Online payments are not configured" });
  const { reference } = z.object({ reference: z.string().regex(/^BK[A-Z0-9]{8}$/) }).parse(req.body);
  const tid0 = await tenantOfBooking(reference);
  const b = tid0 ? await withTenant(tid0, (tx) => tx.booking.findFirst({ where: { reference, tenantId: tid0 }, select: { id: true, tenantId: true, userId: true, status: true, totalMinor: true, currency: true } })) : null;
  if (!b || b.userId !== req.auth!.userId) return res.status(404).json({ error: "Booking not found" }); // IDOR-safe
  if (b.status !== "PENDING") return res.status(409).json({ error: "Booking is not payable" });
  const out = await withTenant(b.tenantId, async (tx) => {
    const live = await tx.tripSeat.count({ where: { tenantId: b.tenantId, bookingId: b.id, status: "HELD", holdUntil: { gt: new Date() } } });
    if (!live) return null;
    const existing = await tx.payment.findFirst({ where: { tenantId: b.tenantId, bookingId: b.id, method: "MONIME", status: "PENDING" } });
    if (existing) return existing;
    return tx.payment.create({ data: { tenantId: b.tenantId, bookingId: b.id, method: "MONIME", provider: "MONIME", idempotencyKey: randomUUID(), amountMinor: b.totalMinor, currency: b.currency } });
  });
  if (!out) return res.status(409).json({ error: "Seat hold expired" });
  const s = await createCheckoutSession({ idempotencyKey: out.idempotencyKey, name: `Ticket ${reference}`, reference, currency: b.currency, amountMinor: out.amountMinor,
    successUrl: `${config.APP_ORIGIN}/booking/${reference}?paid=pending`, cancelUrl: `${config.APP_ORIGIN}/booking/${reference}?cancelled=1`, metadata: { paymentId: out.id } });
  await prisma.providerSession.upsert({ where: { providerRef: s.id }, create: { providerRef: s.id, tenantId: b.tenantId, paymentId: out.id }, update: {} });
  await withTenant(b.tenantId, (tx) => tx.payment.update({ where: { id: out.id }, data: { providerRef: s.id } })).catch(() => null);
  res.json({ redirectUrl: s.redirectUrl });
}));

// Status is read from our DB only; the browser returning from checkout confirms nothing.
paymentRouter.get("/status/:reference", requireAuth, asyncH(async (req, res) => {
  const ref = String(req.params.reference), tid0 = await tenantOfBooking(ref);
  const b = tid0 ? await withTenant(tid0, (tx) => tx.booking.findFirst({ where: { reference: ref, tenantId: tid0 }, select: { userId: true, status: true, tripId: true, tickets: { select: { number: true, verifyToken: true } } } })) : null;
  if (!b || b.userId !== req.auth!.userId) return res.status(404).json({ error: "Not found" });
  res.json({ status: b.status, tripId: b.tripId, tickets: b.status === "CONFIRMED" ? b.tickets : [] });
}));

/** Mounted with express.raw() BEFORE express.json(): HMAC needs the exact bytes. */
export async function monimeWebhook(req: Request, res: Response) {
  const raw = req.body as Buffer;
  if (!Buffer.isBuffer(raw) || !verifyWebhook(raw, req.headers["monime-signature"] as string | undefined)) {
    await audit("payment.webhook.rejected", { ip: req.ip });
    return res.status(401).json({ error: "Invalid signature" });
  }
  let ev: any;
  try { ev = JSON.parse(raw.toString("utf8")); } catch { return res.status(400).json({ error: "Bad payload" }); }
  const id = ev?.event?.id, name = ev?.event?.name;
  if (typeof id !== "string" || typeof name !== "string") return res.status(400).json({ error: "Bad payload" });
  try {
    await prisma.paymentEvent.create({ data: { providerEventId: id, type: name, payload: ev } });
  } catch { // duplicate delivery
    const prior = await prisma.paymentEvent.findUnique({ where: { providerEventId: id } });
    if (prior?.processedAt) return res.json({ ok: true, duplicate: true });
  }
  try {
    if (name === "checkout_session.completed") await settleCheckout(String(ev.data?.id ?? ev.object?.id), req.ip);
    await prisma.paymentEvent.update({ where: { providerEventId: id }, data: { processedAt: new Date() } });
    res.json({ ok: true });
  } catch (e: any) {
    console.error("webhook processing failed", e?.message);
    res.status(500).json({ error: "Retry" }); // non-2xx → Monime retries; processing is idempotent
  }
}

export async function settleCheckout(sessionId: string, ip?: string) {
  const ps = await prisma.providerSession.findUnique({ where: { providerRef: sessionId } });
  if (!ps) { await audit("payment.webhook.unknown_session", { ip }); return; } // never invent a payment
  const live = await getCheckoutSession(sessionId); // independent verification
  const confirmed = await withTenant(ps.tenantId, async (tx) => {
    const p = await tx.payment.findFirst({ where: { id: ps.paymentId, tenantId: ps.tenantId }, include: { booking: true } });
    if (!p || p.status === "SUCCESSFUL") return null; // idempotent
    const itemValue = live?.lineItems?.data?.[0]?.price?.value;
    const mismatch = live?.status !== "completed" || live?.reference !== p.booking.reference || (itemValue !== undefined && BigInt(itemValue) !== p.amountMinor);
    if (mismatch) { await audit("payment.verification_mismatch", { tenantId: p.tenantId, resource: p.id }); return null; } // flagged, NOT marked paid
    const done = await tx.payment.updateMany({ where: { id: p.id, status: { in: ["PENDING", "PROCESSING"] } }, data: { status: "SUCCESSFUL" } });
    if (done.count !== 1) return null;
    await tx.ledgerEntry.create({ data: { tenantId: p.tenantId, reference: `SALE-${p.id}`, kind: "SALE", amountMinor: p.amountMinor, currency: p.currency, bookingId: p.bookingId, tripId: p.booking.tripId } });
    try { await confirmAndIssueTickets(tx, p.tenantId, p.bookingId); }
    catch (e: any) { await audit("payment.paid_but_unconfirmed", { tenantId: p.tenantId, resource: p.id, meta: { reason: e?.code } }); return null; } // e.g. hold expired → finance must refund/reconcile
    const u = p.booking.userId ? await tx.user.findUnique({ where: { id: p.booking.userId }, select: { email: true, phoneE164: true } }) : null;
    return { tenantId: p.tenantId, bookingId: p.bookingId, phone: p.booking.contactPhone ?? u?.phoneE164, email: p.booking.contactEmail ?? u?.email };
  });
  if (confirmed) await deliverTicket(confirmed.tenantId, confirmed.bookingId, confirmed).catch(() => null); // delivery failure never affects the payment
}
