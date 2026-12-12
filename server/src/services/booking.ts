import type { Prisma } from "@prisma/client";
import { notify } from "./notify.js";
import { randomInt } from "node:crypto";
import { randomToken } from "../crypto.js";

export const HOLD_MS = 10 * 60_000;
export class BookingError extends Error { constructor(public code: string, msg: string, public status = 409) { super(msg); } }

export const seatLabels = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i + 1));
const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const rnd = (n: number) => Array.from({ length: n }, () => A[randomInt(A.length)]).join("");
export const bookingRef = () => "BK" + rnd(8);
export const ticketNo = () => "TK" + Date.now().toString(36).toUpperCase() + rnd(4);
/** Integer minor-unit math only (BigInt) — never floats. */
export const total = (fareMinor: bigint, qty: number): bigint => fareMinor * BigInt(qty);

/**
 * Atomically hold seats. The conditional UPDATE row-locks; a concurrent request for the same seat re-evaluates the
 * WHERE after the winner commits, gets count < requested, and the transaction rolls back. Expired holds are
 * immediately reusable (holdUntil < now), so correctness doesn't depend on a cron job.
 */
export async function holdSeats(tx: Prisma.TransactionClient, tenantId: string, tripId: string, labels: string[], bookingId: string) {
  const now = new Date();
  const r = await tx.tripSeat.updateMany({
    where: { tenantId, tripId, label: { in: labels }, OR: [{ status: "AVAILABLE" }, { status: "HELD", holdUntil: { lt: now } }] },
    data: { status: "HELD", holdUntil: new Date(now.getTime() + HOLD_MS), bookingId },
  });
  if (r.count !== labels.length) throw new BookingError("SEAT_UNAVAILABLE", "One or more seats are no longer available");
}

export async function createBooking(tx: Prisma.TransactionClient, o: { tenantId: string; tripId: string; userId?: string; source: "ONLINE" | "POS"; labels: string[]; passengers: string[] }) {
  if (o.labels.length < 1 || o.labels.length > 8 || new Set(o.labels).size !== o.labels.length || o.passengers.length !== o.labels.length)
    throw new BookingError("BAD_REQUEST", "Invalid seat selection", 422);
  const trip = await tx.trip.findFirst({ where: { id: o.tripId, tenantId: o.tenantId } });
  if (!trip || !["SCHEDULED", "BOARDING"].includes(trip.status) || trip.departsAt < new Date()) throw new BookingError("TRIP_CLOSED", "Trip is not open for booking");
  const booking = await tx.booking.create({ data: { tenantId: o.tenantId, tripId: trip.id, userId: o.userId, reference: bookingRef(), passengers: Object.fromEntries(o.labels.map((l, i) => [l, o.passengers[i]])), source: o.source, totalMinor: total(trip.fareMinor, o.labels.length), currency: trip.currency } }); // price from DB
  await holdSeats(tx, o.tenantId, trip.id, o.labels, booking.id);
  return { booking, passengers: o.passengers };
}

/** Idempotent. Call only after verified payment or authorised offline payment; repeat calls return the existing tickets. */
export async function confirmAndIssueTickets(tx: Prisma.TransactionClient, tenantId: string, bookingId: string) {
  const b = await tx.booking.findFirst({ where: { id: bookingId, tenantId }, include: { tickets: true } });
  if (!b) throw new BookingError("NOT_FOUND", "Booking not found", 404);
  if (b.tickets.length) return b.tickets;
  const seats = await tx.tripSeat.findMany({ where: { tenantId, bookingId, status: "HELD" }, orderBy: { label: "asc" } });
  if (!seats.length || seats.some((s) => s.holdUntil && s.holdUntil < new Date())) throw new BookingError("HOLD_EXPIRED", "Seat hold expired");
  await tx.tripSeat.updateMany({ where: { tenantId, bookingId }, data: { status: "BOOKED", holdUntil: null } });
  await tx.booking.update({ where: { id: b.id }, data: { status: "CONFIRMED" } });
  if (b.userId) void notify([b.userId], { kind: "BOOKING", tenantId, title: "Booking confirmed", body: `Your booking ${b.reference} is confirmed. Your tickets are ready.`, link: `/booking/${b.reference}` });
  await tx.ticket.createMany({ data: seats.map((s) => ({ tenantId, bookingId, number: ticketNo(), verifyToken: randomToken(24), passenger: (b.passengers as Record<string, string>)[s.label] ?? "Passenger", seatLabel: s.label })) });
  return tx.ticket.findMany({ where: { tenantId, bookingId } });
}

export async function releaseExpiredHolds(tx: Prisma.TransactionClient) {
  const r = await tx.tripSeat.updateMany({ where: { status: "HELD", holdUntil: { lt: new Date() } }, data: { status: "AVAILABLE", holdUntil: null, bookingId: null } });
  return r.count;
}
