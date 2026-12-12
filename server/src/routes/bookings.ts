import { parseLayout } from "../services/layout.js";
import { Router } from "express";
import { z } from "zod";
import { prisma, withTenant, tenantsOfUserBookings } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth } from "../middleware/auth.js";
import { BookingError, createBooking } from "../services/booking.js";

export const bookingRouter = Router();

// Public seat map: statuses only, no passenger data. Expired holds read as available.
bookingRouter.get("/trips/:id/layout", asyncH(async (req, res) => {
  const t = await prisma.trip.findUnique({ where: { id: z.string().uuid().parse(req.params.id) }, select: { seatLayout: true, capacity: true } });
  if (!t) return res.status(404).json({ error: "Not found" });
  res.json(parseLayout(t.seatLayout, t.capacity));
}));
bookingRouter.get("/trips/:id/seats", asyncH(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const now = new Date();
  const seats = await prisma.tripSeat.findMany({ where: { tripId: id }, select: { label: true, status: true, holdUntil: true }, orderBy: { id: "asc" } });
  res.json(seats.map((s) => ({ label: s.label, status: s.status === "HELD" && (!s.holdUntil || s.holdUntil < now) ? "AVAILABLE" : s.status })));
}));

// PENDING booking + temporary hold. Confirmation happens only after verified payment (Monime phase).
bookingRouter.post("/", requireAuth, asyncH(async (req, res) => {
  const v = z.object({ tripId: z.string().uuid(), seats: z.array(z.string().max(6)).min(1).max(8), passengers: z.array(z.string().trim().min(2).max(100)).min(1).max(8) }).parse(req.body);
  const trip = await prisma.trip.findUnique({ where: { id: v.tripId }, select: { tenantId: true } });
  if (!trip) return res.status(404).json({ error: "Trip not found" });
  try {
    const r = await withTenant(trip.tenantId, (tx) => createBooking(tx, { tenantId: trip.tenantId, tripId: v.tripId, userId: req.auth!.userId, source: "ONLINE", labels: v.seats, passengers: v.passengers }));
    res.status(201).json({ reference: r.booking.reference, totalMinor: r.booking.totalMinor.toString(), currency: r.booking.currency, holdMinutes: 10 });
  } catch (e) {
    if (e instanceof BookingError) return res.status(e.status).json({ error: e.message, code: e.code });
    throw e;
  }
}));

// A passenger's own history across all parks (global identity, per-park isolation preserved: only their own rows).
bookingRouter.get('/mine', requireAuth, asyncH(async (req, res) => {
  const sel = { reference: true, status: true, totalMinor: true, currency: true, createdAt: true, trip: { select: { departsAt: true, fromId: true, toId: true, tenant: { select: { name: true } } } }, tickets: { select: { number: true, seatLabel: true, verifyToken: true } } } as const;
  const tenants = await tenantsOfUserBookings(req.auth!.userId); // RLS: read each park's rows inside that park's context, only this user's
  const bs = (await Promise.all(tenants.map((tid) => withTenant(tid, (tx) => tx.booking.findMany({ where: { tenantId: tid, userId: req.auth!.userId }, orderBy: { createdAt: 'desc' }, take: 100, select: sel }))))).flat().sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime()).slice(0, 100);
  const ids = [...new Set(bs.flatMap((b) => [b.trip.fromId, b.trip.toId]))];
  const locs = await prisma.location.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const nm = (id: string) => locs.find((l) => l.id === id)?.name ?? '';
  res.json(bs.map((b) => ({ reference: b.reference, status: b.status, park: b.trip.tenant.name, from: nm(b.trip.fromId), to: nm(b.trip.toId), departsAt: b.trip.departsAt, totalMinor: b.totalMinor.toString(), currency: b.currency, tickets: b.status === 'CONFIRMED' ? b.tickets : [] })));
}));
