import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { withTenant } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { sendReport, type Report } from "../services/exporters.js";
import { audit } from "../audit.js";
import { firstRun } from "../services/schedule.js";
import { prisma } from "../db.js";
import { rangeFor, tzOf, type Period } from "../services/branding.js";

/** Mounted at /api/v1/parks/:parkSlug/reports — tenant from verified membership; every query also filters tenantId (and RLS applies). */
export const reportsRouter = Router({ mergeParams: true });
reportsRouter.use(requireAuth, requirePerm("report.view"));

const rangeSchema = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), format: z.enum(["json", "csv", "xlsx", "pdf"]).default("json") });
const range = async (q: any, tenantId: string) => {
  const v = rangeSchema.parse(q); const tz = await tzOf(tenantId);
  return { ...rangeFor(tz, v.from, v.to), tz, format: v.format };
};
const tid = (r: any): string => r.tenantId;

// All money/count aggregates are cast to text/int in SQL: exact decimal-safe values, no float arithmetic.
type Ctx = { tz: string; d: { from: string; to: string } }; // park time zone + local date strings (to is exclusive)
type Def = { title: string; columns: Report["columns"]; query: (t: string, f: Date, to: Date, c: Ctx) => Prisma.Sql };
/** UTC-stored timestamp → park-local timestamp */
const loc = (col: string, tz: string) => Prisma.sql`(${Prisma.raw(col)} AT TIME ZONE 'UTC' AT TIME ZONE ${tz}::text)`;
export const REPORTS: Record<string, Def> = {
  "incidents": { title: "Incident report", columns: [{ key: "at", label: "When" }, { key: "trip", label: "Trip" }, { key: "vehicle", label: "Vehicle" }, { key: "type", label: "Type" }, { key: "reporter", label: "Reported by" }, { key: "description", label: "Details" }],
    query: (t, f, to, c) => Prisma.sql`SELECT to_char(${loc('i."createdAt"', c.tz)},'YYYY-MM-DD HH24:MI') AS at, to_char(${loc('tr."departsAt"', c.tz)},'YYYY-MM-DD HH24:MI') AS trip, v."regNumber" AS vehicle, i.type, u."fullName" AS reporter, i.description
      FROM "Incident" i JOIN "Trip" tr ON tr.id=i."tripId" JOIN "Vehicle" v ON v.id=tr."vehicleId" JOIN "User" u ON u.id=i."reporterId"
      WHERE i."tenantId"=${t}::uuid AND i."createdAt">=${f} AND i."createdAt"<${to} ORDER BY i."createdAt" DESC LIMIT 1000` },
  "driver-trips": { title: "Driver trip history", columns: [{ key: "driver", label: "Driver / conductor" }, { key: "role", label: "Role" }, { key: "assigned", label: "Assigned trips" }, { key: "completed", label: "Completed" }, { key: "incidents", label: "Incidents reported" }],
    query: (t, f, to, c) => Prisma.sql`SELECT u."fullName" AS driver, ts.role, COUNT(DISTINCT tr.id)::int AS assigned, COUNT(DISTINCT tr.id) FILTER (WHERE tr.status='COMPLETED')::int AS completed,
      (SELECT COUNT(*)::int FROM "Incident" i WHERE i."tenantId"=${t}::uuid AND i."reporterId"=u.id AND i."createdAt">=${f} AND i."createdAt"<${to}) AS incidents
      FROM "TripStaff" ts JOIN "User" u ON u.id=ts."userId" JOIN "Trip" tr ON tr.id=ts."tripId" AND tr."departsAt">=${f} AND tr."departsAt"<${to}
      WHERE ts."tenantId"=${t}::uuid GROUP BY u.id, ts.role ORDER BY 3 DESC` },
  "expenses": { title: "Expenses by category (net of reversals)", columns: [{ key: "category", label: "Category" }, { key: "entries", label: "Entries" }, { key: "total", label: "Net total", money: true }],
    query: (t, f, to, c) => Prisma.sql`SELECT category, COUNT(*)::int AS entries, COALESCE(SUM("amountMinor"),0)::text AS total FROM "Expense"
      WHERE "tenantId"=${t}::uuid AND "incurredOn">=${c.d.from}::date AND "incurredOn"<${c.d.to}::date GROUP BY category ORDER BY 3 DESC` },
  "destinations": { title: "Popular destinations", columns: [{ key: "destination", label: "Destination" }, { key: "passengers", label: "Passengers" }],
    query: (t, f, to, c) => Prisma.sql`SELECT lt.name AS destination, COUNT(tk.id)::int AS passengers FROM "Trip" tr JOIN "Location" lt ON lt.id=tr."toId"
      JOIN "Booking" b ON b."tripId"=tr.id AND b.status='CONFIRMED' JOIN "Ticket" tk ON tk."bookingId"=b.id
      WHERE tr."tenantId"=${t}::uuid AND tr."departsAt">=${f} AND tr."departsAt"<${to} GROUP BY 1 ORDER BY 2 DESC LIMIT 50` },
  "daily-sales": { title: "Daily sales", columns: [{ key: "day", label: "Day" }, { key: "tickets", label: "Ticket sales", money: true }, { key: "cargo", label: "Cargo sales", money: true }, { key: "refunds", label: "Refunds", money: true }, { key: "net", label: "Net", money: true }],
    query: (t, f, to, c) => Prisma.sql`SELECT to_char(date_trunc('day',${loc('"createdAt"', c.tz)}),'YYYY-MM-DD') AS day,
      COALESCE(SUM(CASE WHEN kind='SALE' THEN "amountMinor" END),0)::text AS tickets,
      COALESCE(SUM(CASE WHEN kind='CARGO_SALE' THEN "amountMinor" END),0)::text AS cargo,
      COALESCE(SUM(CASE WHEN kind='REFUND' THEN -"amountMinor" END),0)::text AS refunds,
      COALESCE(SUM(CASE WHEN kind IN ('SALE','CARGO_SALE','REFUND') THEN "amountMinor" END),0)::text AS net
      FROM "LedgerEntry" WHERE "tenantId"=${t}::uuid AND "createdAt">=${f} AND "createdAt"<${to} GROUP BY 1 ORDER BY 1` },
  "payment-methods": { title: "Payments by method", columns: [{ key: "method", label: "Method" }, { key: "count", label: "Transactions" }, { key: "total", label: "Collected", money: true }],
    query: (t, f, to, c) => Prisma.sql`SELECT method, COUNT(*)::int AS count, COALESCE(SUM("amountMinor"),0)::text AS total FROM "Payment"
      WHERE "tenantId"=${t}::uuid AND status IN ('SUCCESSFUL','REFUNDED') AND "createdAt">=${f} AND "createdAt"<${to} GROUP BY method ORDER BY 3 DESC` },
  "cashiers": { title: "Cashier performance and cash discrepancies", columns: [{ key: "cashier", label: "Cashier" }, { key: "sales", label: "Cash sales" }, { key: "collected", label: "Collected", money: true }, { key: "shifts", label: "Shifts" }, { key: "discrepancy", label: "Total discrepancy", money: true }],
    query: (t, f, to, c) => Prisma.sql`SELECT u."fullName" AS cashier,
      (SELECT COUNT(*)::int FROM "Payment" p WHERE p."tenantId"=${t}::uuid AND p."cashierId"=u.id AND p.status IN ('SUCCESSFUL','REFUNDED') AND p."createdAt">=${f} AND p."createdAt"<${to}) AS sales,
      (SELECT COALESCE(SUM(p."amountMinor"),0)::text FROM "Payment" p WHERE p."tenantId"=${t}::uuid AND p."cashierId"=u.id AND p.status IN ('SUCCESSFUL','REFUNDED') AND p."createdAt">=${f} AND p."createdAt"<${to}) AS collected,
      (SELECT COUNT(*)::int FROM "CashierShift" s WHERE s."tenantId"=${t}::uuid AND s."cashierId"=u.id AND s."openedAt">=${f} AND s."openedAt"<${to}) AS shifts,
      (SELECT COALESCE(SUM(s."discrepancyMinor"),0)::text FROM "CashierShift" s WHERE s."tenantId"=${t}::uuid AND s."cashierId"=u.id AND s."openedAt">=${f} AND s."openedAt"<${to}) AS discrepancy
      FROM "User" u WHERE u.id IN (SELECT DISTINCT "cashierId" FROM "Payment" WHERE "tenantId"=${t}::uuid AND "cashierId" IS NOT NULL UNION SELECT "cashierId" FROM "CashierShift" WHERE "tenantId"=${t}::uuid) ORDER BY 1` },
  "vehicles": { title: "Vehicle performance", columns: [{ key: "vehicle", label: "Vehicle" }, { key: "trips", label: "Trips" }, { key: "passengers", label: "Passengers" }, { key: "revenue", label: "Fare revenue (gross)", money: true }],
    query: (t, f, to, c) => Prisma.sql`SELECT v."regNumber" AS vehicle, COUNT(DISTINCT tr.id)::int AS trips, COUNT(tk.id)::int AS passengers, COALESCE(SUM(tr."fareMinor"),0)::text AS revenue
      FROM "Vehicle" v JOIN "Trip" tr ON tr."vehicleId"=v.id AND tr."tenantId"=v."tenantId" AND tr."departsAt">=${f} AND tr."departsAt"<${to}
      LEFT JOIN "Booking" b ON b."tripId"=tr.id AND b."tenantId"=tr."tenantId" AND b.status='CONFIRMED'
      LEFT JOIN "Ticket" tk ON tk."bookingId"=b.id AND tk."tenantId"=b."tenantId" AND tk."boardingStatus"<>'CANCELLED'
      WHERE v."tenantId"=${t}::uuid GROUP BY v.id ORDER BY 4 DESC` },
  "routes": { title: "Popular routes", columns: [{ key: "route", label: "Route" }, { key: "trips", label: "Trips" }, { key: "passengers", label: "Passengers" }],
    query: (t, f, to, c) => Prisma.sql`SELECT lf.name || ' → ' || lt.name AS route, COUNT(DISTINCT tr.id)::int AS trips, COUNT(tk.id)::int AS passengers
      FROM "Trip" tr JOIN "Location" lf ON lf.id=tr."fromId" AND lf."tenantId"=tr."tenantId" JOIN "Location" lt ON lt.id=tr."toId" AND lt."tenantId"=tr."tenantId"
      LEFT JOIN "Booking" b ON b."tripId"=tr.id AND b."tenantId"=tr."tenantId" AND b.status='CONFIRMED'
      LEFT JOIN "Ticket" tk ON tk."bookingId"=b.id AND tk."tenantId"=b."tenantId"
      WHERE tr."tenantId"=${t}::uuid AND tr."departsAt">=${f} AND tr."departsAt"<${to} GROUP BY 1 ORDER BY 3 DESC` },
  "trips": { title: "Trip history", columns: [{ key: "departs", label: "Departure" }, { key: "route", label: "Route" }, { key: "vehicle", label: "Vehicle" }, { key: "status", label: "Status" }, { key: "passengers", label: "Passengers" }, { key: "boarded", label: "Boarded" }, { key: "cargo", label: "Cargo items" }],
    query: (t, f, to, c) => Prisma.sql`SELECT to_char(${loc('tr."departsAt"', c.tz)},'YYYY-MM-DD HH24:MI') AS departs, lf.name || ' → ' || lt.name AS route, v."regNumber" AS vehicle, tr.status,
      (SELECT COUNT(*)::int FROM "Ticket" tk JOIN "Booking" b ON b.id=tk."bookingId" WHERE b."tripId"=tr.id AND tk."tenantId"=tr."tenantId" AND tk."boardingStatus"<>'CANCELLED' AND b.status='CONFIRMED') AS passengers,
      (SELECT COUNT(*)::int FROM "Ticket" tk JOIN "Booking" b ON b.id=tk."bookingId" WHERE b."tripId"=tr.id AND tk."tenantId"=tr."tenantId" AND tk."boardingStatus"='BOARDED') AS boarded,
      (SELECT COUNT(*)::int FROM "CargoItem" c WHERE c."tripId"=tr.id AND c."tenantId"=tr."tenantId") AS cargo
      FROM "Trip" tr JOIN "Vehicle" v ON v.id=tr."vehicleId" JOIN "Location" lf ON lf.id=tr."fromId" JOIN "Location" lt ON lt.id=tr."toId"
      WHERE tr."tenantId"=${t}::uuid AND tr."departsAt">=${f} AND tr."departsAt"<${to} ORDER BY tr."departsAt" DESC LIMIT 1000` },
};

export async function runReport(tenantId: string, key: string, p: Pick<Period, "from" | "to" | "fromDate" | "toDate">, label: string, tz?: string): Promise<Report | null> {
  const def = REPORTS[key]; if (!def) return null;
  const zone = tz ?? (await tzOf(tenantId));
  const rows = await withTenant(tenantId, (tx) => tx.$queryRaw<Record<string, unknown>[]>(def.query(tenantId, p.from, p.to, { tz: zone, d: { from: p.fromDate, to: p.toDate } })));
  return { title: def.title, subtitle: label, columns: def.columns, rows };
}

reportsRouter.get("/", (_req, res) => res.json(Object.entries(REPORTS).map(([key, d]) => ({ key, title: d.title }))));

reportsRouter.get("/overview", asyncH(async (req, res) => {
  const { from, to } = await range(req.query, tid(req));
  const t = tid(req);
  const o = await withTenant(t, async (tx) => {
    const sum = async (kind: string) => (await tx.ledgerEntry.aggregate({ _sum: { amountMinor: true }, where: { tenantId: t, kind, createdAt: { gte: from, lt: to } } }))._sum.amountMinor ?? 0n;
    const [sales, cargo, refunds] = await Promise.all([sum("SALE"), sum("CARGO_SALE"), sum("REFUND")]);
    const pos = await tx.payment.aggregate({ _sum: { amountMinor: true }, where: { tenantId: t, method: "CASH", status: { in: ["SUCCESSFUL", "REFUNDED"] }, createdAt: { gte: from, lt: to } } });
    const online = await tx.payment.aggregate({ _sum: { amountMinor: true }, where: { tenantId: t, method: "MONIME", status: { in: ["SUCCESSFUL", "REFUNDED"] }, createdAt: { gte: from, lt: to } } });
    const [vehicles, available, upcoming, pending] = await Promise.all([tx.vehicle.count({ where: { tenantId: t } }), tx.vehicle.count({ where: { tenantId: t, status: "AVAILABLE" } }),
      tx.trip.count({ where: { tenantId: t, departsAt: { gt: new Date() }, status: { in: ["SCHEDULED", "BOARDING", "READY"] } } }), tx.refund.count({ where: { tenantId: t, status: "PENDING_PROVIDER" } })]);
    return { ticketSalesMinor: sales, cargoSalesMinor: cargo, refundsMinor: -refunds, cashMinor: pos._sum.amountMinor ?? 0n, onlineMinor: online._sum.amountMinor ?? 0n, vehicles, available, upcomingTrips: upcoming, pendingProviderRefunds: pending };
  });
  res.json(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])));
}));

const schedSchema = z.object({ reportKey: z.string().refine((k) => k in REPORTS), frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]), format: z.enum(["csv", "xlsx", "pdf"]), recipients: z.array(z.string().trim().toLowerCase().email()).min(1).max(5) });
reportsRouter.get("/schedules/list", asyncH(async (req, res) => res.json(await withTenant(tid(req), (tx) => tx.reportSchedule.findMany({ where: { tenantId: tid(req), active: true }, orderBy: { createdAt: "desc" } })))));
reportsRouter.post("/schedules", asyncH(async (req, res) => {
  const v = schedSchema.parse(req.body);
  const r = await withTenant(tid(req), (tx) => tx.reportSchedule.create({ data: { ...v, tenantId: tid(req), nextRunAt: firstRun(v.frequency, new Date()), createdBy: (req as any).auth.userId } }));
  await audit("report.schedule.created", { tenantId: tid(req), actorId: (req as any).auth.userId, resource: r.id, ip: req.ip });
  res.status(201).json(r);
}));
reportsRouter.delete("/schedules/:id", asyncH(async (req, res) => {
  const r = await withTenant(tid(req), (tx) => tx.reportSchedule.updateMany({ where: { id: z.string().uuid().parse(req.params.id), tenantId: tid(req) }, data: { active: false } }));
  r.count ? res.json({ ok: true }) : res.status(404).json({ error: "Not found" });
}));

reportsRouter.get("/:key", asyncH(async (req, res) => {
  const def = REPORTS[String(req.params.key)];
  if (!def) return res.status(404).json({ error: "Unknown report" });
  const { from, to, format, label, tz, fromDate, toDate } = await range(req.query, tid(req));
  const rows = await withTenant(tid(req), (tx) => tx.$queryRaw<Record<string, unknown>[]>(def.query(tid(req), from, to, { tz, d: { from: fromDate, to: toDate } })));
  if (format !== "json") await audit("report.export", { tenantId: tid(req), actorId: (req as any).auth.userId, resource: String(req.params.key), ip: req.ip, meta: { format } });
  await sendReport(res, { title: def.title, subtitle: label, columns: def.columns, rows }, format, `${req.params.key}-${label.replace(/ /g, "")}`);
}));
