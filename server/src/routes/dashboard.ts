import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma, withTenant } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { daysUntil } from "./fleet.js";
import { dayBoundsUtc, readBrand } from "../services/branding.js";

/** Mounted at /api/v1/parks/:parkSlug/dashboard — live operational snapshot for the park's local "today". */
export const dashboardRouter = Router({ mergeParams: true });
dashboardRouter.use(requireAuth);
dashboardRouter.get("/", requirePerm("report.view"), asyncH(async (req, res) => {
  const t = (req as any).tenantId as string;
  const tz = readBrand((await prisma.tenant.findUnique({ where: { id: t }, select: { settings: true } }))?.settings).timezone;
  const { start, end } = dayBoundsUtc(tz);
  const out = await withTenant(t, async (tx) => {
    const [sales] = await tx.$queryRaw<{ online: string; cash: string; count: number }[]>(Prisma.sql`SELECT
      COALESCE(SUM("amountMinor") FILTER (WHERE method='MONIME'),0)::text AS online, COALESCE(SUM("amountMinor") FILTER (WHERE method='CASH'),0)::text AS cash, COUNT(*)::int AS count
      FROM "Payment" WHERE "tenantId"=${t}::uuid AND status='SUCCEEDED' AND "createdAt">=${start} AND "createdAt"<${end}`);
    const [bk] = await tx.$queryRaw<{ confirmed: number; pending: number }[]>(Prisma.sql`SELECT COUNT(*) FILTER (WHERE status='CONFIRMED')::int AS confirmed, COUNT(*) FILTER (WHERE status='PENDING')::int AS pending FROM "Booking" WHERE "tenantId"=${t}::uuid AND "createdAt">=${start} AND "createdAt"<${end}`);
    const trips = await tx.trip.findMany({ where: { tenantId: t, departsAt: { gte: new Date(Date.now() - 3 * 3600_000), lt: new Date(Date.now() + 24 * 3600_000) }, status: { notIn: ["CANCELLED", "COMPLETED"] } }, orderBy: { departsAt: "asc" }, take: 12, select: { id: true, departsAt: true, status: true, capacity: true, fareMinor: true } });
    const booked = await tx.tripSeat.groupBy({ by: ["tripId"], where: { tenantId: t, tripId: { in: trips.map((x) => x.id) }, status: { in: ["BOOKED", "HELD"] } }, _count: true });
    const vs = await tx.vehicle.findMany({ where: { tenantId: t }, select: { status: true, insuranceExpiry: true, roadworthyExpiry: true, registrationExpiry: true } });
    const byStatus: Record<string, number> = {}; let expiring = 0;
    for (const v of vs) { byStatus[v.status] = (byStatus[v.status] ?? 0) + 1; if ([v.insuranceExpiry, v.roadworthyExpiry, v.registrationExpiry].some((d) => { const x = daysUntil(d); return x !== null && x <= 30; })) expiring++; }
    const shifts = await tx.cashierShift.count({ where: { tenantId: t, status: "OPEN" } });
    const review = await tx.cashierShift.count({ where: { tenantId: t, status: "NEEDS_REVIEW" } });
    const refunds = await tx.refund.count({ where: { tenantId: t, status: "PENDING_PROVIDER" } });
    return { sales, bookings: bk, trips: trips.map((x) => ({ id: x.id, departsAt: x.departsAt, status: x.status, capacity: x.capacity, fareMinor: x.fareMinor.toString(), taken: booked.find((b) => b.tripId === x.id)?._count ?? 0 })), fleet: { total: vs.length, byStatus, expiringDocs: expiring }, attention: { openShifts: shifts, shiftsNeedingReview: review, refundsAwaitingProvider: refunds } };
  });
  res.json({ ...out, timezone: tz });
}));
