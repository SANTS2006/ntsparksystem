import { readBrand, logoPng, logoUrlFor } from "../services/branding.js";
import { Router } from "express";
import { z } from "zod";
import { prisma, tenantOfTicket } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { ticketPdf } from "../services/ticketDoc.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { withTenant } from "../db.js";

export const ticketRouter = Router();
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/);

async function load(token: string) {
  const tid0 = await tenantOfTicket(token); if (!tid0) return null;
  const t = await withTenant(tid0, (tx) => tx.ticket.findFirst({ where: { verifyToken: token, tenantId: tid0 }, include: { booking: { include: { trip: { include: { vehicle: true, tenant: { select: { name: true, settings: true } } } } } } } }));
  if (!t) return null;
  const locs = await prisma.location.findMany({ where: { tenantId: t.tenantId, id: { in: [t.booking.trip.fromId, t.booking.trip.toId] } } });
  const name = (id: string) => locs.find((l) => l.id === id)?.name ?? "";
  return { t, from: name(t.booking.trip.fromId), to: name(t.booking.trip.toId) };
}

// Public verification: validity facts only, no passenger name/contact.
ticketRouter.get("/verify/:token", asyncH(async (req, res) => {
  const r = await load(tokenSchema.parse(req.params.token));
  if (!r || r.t.booking.status !== "CONFIRMED") return res.status(404).json({ valid: false });
  res.json({ valid: true, redeemed: !!r.t.redeemedAt, ticketNumber: r.t.number, park: r.t.booking.trip.tenant.name, brandColor: readBrand(r.t.booking.trip.tenant.settings).brandColor, logoUrl: await logoUrlFor(r.t.tenantId), from: r.from, to: r.to, departsAt: r.t.booking.trip.departsAt, seat: r.t.seatLabel });
}));

// PDF: possession of the unguessable token is the credential.
ticketRouter.get("/pdf/:token", asyncH(async (req, res) => {
  const r = await load(tokenSchema.parse(req.params.token));
  if (!r || r.t.booking.status !== "CONFIRMED") return res.status(404).json({ error: "Not found" });
  const b = r.t.booking;
  const pdf = await ticketPdf({ number: r.t.number, verifyToken: r.t.verifyToken, passenger: r.t.passenger, seatLabel: r.t.seatLabel, park: b.trip.tenant.name, from: r.from, to: r.to, departsAt: b.trip.departsAt, vehicle: b.trip.vehicle.regNumber, fare: `${b.currency} ${(Number(b.trip.fareMinor) / 100).toFixed(2)}`, payment: "PAID", reference: b.reference }, { b: readBrand(b.trip.tenant.settings), logo: await logoPng(r.t.tenantId) });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${r.t.number}.pdf"`, "Cache-Control": "private, no-store" }).send(pdf);
}));

// Staff redemption: atomic, so a ticket can be redeemed exactly once.
export const redeemRouter = Router({ mergeParams: true });
redeemRouter.post("/tickets/:token/redeem", requireAuth, requirePerm("manifest.manage"), asyncH(async (req, res) => {
  const token = tokenSchema.parse(req.params.token), tenantId = (req as any).tenantId as string;
  const n = await withTenant(tenantId, (tx) => tx.ticket.updateMany({ where: { verifyToken: token, tenantId, redeemedAt: null, boardingStatus: "BOOKED", booking: { status: "CONFIRMED", trip: { status: { in: ["SCHEDULED", "BOARDING", "READY", "DELAYED"] } } } }, data: { redeemedAt: new Date(), boardingStatus: "BOARDED" } }));
  n.count === 1 ? res.json({ redeemed: true }) : res.status(409).json({ error: "Invalid or already redeemed" });
}));
