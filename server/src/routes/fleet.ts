import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma, withTenant } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { layoutSchema, normalise, labelsOf, parseLayout } from "../services/layout.js";

/** Mounted at /api/v1/parks/:parkSlug/fleet — vehicles, maintenance, driver/staff profiles. Tenant from verified membership. */
export const fleetRouter = Router({ mergeParams: true });
fleetRouter.use(requireAuth);
const T = (r: any): string => r.tenantId, U = (r: any): string => r.auth.userId;
const uuid = z.string().uuid();
const OPEN = ["SCHEDULED", "DELAYED", "BOARDING", "READY", "DEPARTED", "IN_TRANSIT"];
export const MANUAL_STATUSES = ["AVAILABLE", "MAINTENANCE", "OUT_OF_SERVICE", "SUSPENDED", "INACTIVE"] as const;
/** Days until a date (negative = expired). null when unknown. */
export const daysUntil = (d: Date | null, now = new Date()) => (d ? Math.ceil((d.getTime() - now.getTime()) / 86_400_000) : null);

fleetRouter.get("/vehicles", requirePerm("trip.view"), asyncH(async (req, res) => {
  const vs = await withTenant(T(req), (tx) => tx.vehicle.findMany({ where: { tenantId: T(req) }, orderBy: { regNumber: "asc" }, take: 300 }));
  const photos = await prisma.uploadedFile.findMany({ where: { tenantId: T(req), purpose: "VEHICLE_PHOTO", status: "ACTIVE", entityId: { in: vs.map((v) => v.id) } }, orderBy: { createdAt: "desc" }, select: { id: true, entityId: true } });
  res.json(vs.map((v) => ({ ...v, cargoKg: v.cargoKg?.toString() ?? null, photoId: photos.find((p) => p.entityId === v.id)?.id ?? null,
    alerts: (["insuranceExpiry", "roadworthyExpiry", "registrationExpiry"] as const).flatMap((k) => { const d = daysUntil(v[k]); return d !== null && d <= 30 ? [{ field: k, days: d }] : []; }) })));
}));

fleetRouter.patch("/vehicles/:id", requirePerm("vehicle.manage"), asyncH(async (req, res) => {
  const v = z.object({ category: z.string().trim().max(40), capacity: z.number().int().min(1).max(100), cargoKg: z.number().min(0).nullable(), status: z.enum(MANUAL_STATUSES), make: z.string().trim().max(50).nullable(), model: z.string().trim().max(50).nullable(), year: z.number().int().min(1950).max(2100).nullable(), ownerName: z.string().trim().max(100).nullable(),
    insuranceExpiry: z.coerce.date().nullable(), roadworthyExpiry: z.coerce.date().nullable(), registrationExpiry: z.coerce.date().nullable() }).partial().parse(req.body);
  const r = await withTenant(T(req), async (tx) => {
    const cur = await tx.vehicle.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) } });
    if (!cur) return "NF" as const;
    if (["ON_TRIP", "PENDING_CLEARANCE"].includes(cur.status) && v.status) return "BUSY" as const; // these change only through the trip lifecycle / clearance
    const open = await tx.trip.count({ where: { tenantId: T(req), vehicleId: cur.id, status: { in: OPEN } } });
    if (open && ((v.status && v.status !== "AVAILABLE") || (v.capacity !== undefined && v.capacity !== cur.capacity))) return "OPEN" as const; // cannot pull a vehicle or change seats under live trips
    return tx.vehicle.update({ where: { id: cur.id }, data: { ...v, cargoKg: v.cargoKg === undefined ? undefined : v.cargoKg } });
  });
  if (r === "NF") return res.status(404).json({ error: "Not found" });
  if (r === "BUSY") return res.status(409).json({ error: "Vehicle is on a trip or awaiting clearance" });
  if (r === "OPEN") return res.status(409).json({ error: "Reassign or cancel its open trips first" });
  await audit("vehicle.updated", { tenantId: T(req), actorId: U(req), resource: r.id, ip: req.ip, meta: { fields: Object.keys(v) } });
  res.json({ ok: true });
}));

fleetRouter.get("/vehicles/:id/maintenance", requirePerm("trip.view"), asyncH(async (req, res) => {
  const rows = await withTenant(T(req), (tx) => tx.vehicleMaintenance.findMany({ where: { tenantId: T(req), vehicleId: uuid.parse(req.params.id) }, orderBy: { performedOn: "desc" }, take: 200 }));
  res.json(rows.map((m) => ({ ...m, costMinor: m.costMinor.toString() })));
}));
fleetRouter.post("/vehicles/:id/maintenance", requirePerm("vehicle.manage"), asyncH(async (req, res) => {
  const v = z.object({ performedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().trim().min(3).max(500), costMinor: z.coerce.bigint().refine((x) => x >= 0n, "Must not be negative"), performedBy: z.string().trim().max(100).optional() }).parse(req.body);
  const m = await withTenant(T(req), async (tx) => (await tx.vehicle.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) } })) ? tx.vehicleMaintenance.create({ data: { tenantId: T(req), vehicleId: String(req.params.id), performedOn: new Date(v.performedOn), description: v.description, costMinor: v.costMinor, performedBy: v.performedBy, recordedBy: U(req) } }) : null);
  if (!m) return res.status(404).json({ error: "Not found" });
  await audit("vehicle.maintenance", { tenantId: T(req), actorId: U(req), resource: m.id, ip: req.ip });
  res.status(201).json({ id: m.id });
}));

// Lifetime history: trips, passengers, gross fare revenue, maintenance spend. History is never deleted when a vehicle is deactivated.
fleetRouter.get("/vehicles/:id/history", requirePerm("trip.view"), asyncH(async (req, res) => {
  const id = uuid.parse(req.params.id), t = T(req);
  const out = await withTenant(t, async (tx) => {
    const [agg] = await tx.$queryRaw<{ trips: number; passengers: number; revenue: string }[]>(Prisma.sql`SELECT COUNT(DISTINCT tr.id)::int AS trips, COUNT(tk.id)::int AS passengers, COALESCE(SUM(tr."fareMinor"),0)::text AS revenue
      FROM "Trip" tr LEFT JOIN "Booking" b ON b."tripId"=tr.id AND b."tenantId"=tr."tenantId" AND b.status='CONFIRMED' LEFT JOIN "Ticket" tk ON tk."bookingId"=b.id AND tk."tenantId"=b."tenantId" AND tk."boardingStatus"<>'CANCELLED'
      WHERE tr."tenantId"=${t}::uuid AND tr."vehicleId"=${id}::uuid`);
    const spend = await tx.vehicleMaintenance.aggregate({ _sum: { costMinor: true }, where: { tenantId: t, vehicleId: id } });
    const recent = await tx.trip.findMany({ where: { tenantId: t, vehicleId: id }, orderBy: { departsAt: "desc" }, take: 10, select: { id: true, departsAt: true, status: true } });
    return { ...agg, maintenanceMinor: String(spend._sum.costMinor ?? 0n), recent };
  });
  res.json(out);
}));

// ── Staff / driver profiles ──
fleetRouter.get("/staff/:userId/profile", requirePerm("staff.manage"), asyncH(async (req, res) => {
  const uid = uuid.parse(req.params.userId);
  const m = await prisma.membership.findFirst({ where: { tenantId: T(req), userId: uid }, include: { user: { select: { fullName: true, email: true, phoneE164: true } } } });
  if (!m) return res.status(404).json({ error: "Not found" });
  const p = await withTenant(T(req), (tx) => tx.staffProfile.findUnique({ where: { tenantId_userId: { tenantId: T(req), userId: uid } } }));
  const photo = await prisma.uploadedFile.findFirst({ where: { tenantId: T(req), purpose: { in: ["DRIVER_PHOTO", "STAFF_PHOTO"] }, entityId: uid, status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true } });
  res.json({ name: m.user.fullName, email: m.user.email, phone: m.user.phoneE164, role: m.role, photoId: photo?.id ?? null, profile: p, licenceDays: daysUntil(p?.licenceExpiry ?? null) });
}));
fleetRouter.put("/staff/:userId/profile", requirePerm("staff.manage"), asyncH(async (req, res) => {
  const uid = uuid.parse(req.params.userId);
  const v = z.object({ licenceNumber: z.string().trim().max(40).nullable(), licenceExpiry: z.coerce.date().nullable(), emergencyName: z.string().trim().max(100).nullable(), emergencyPhone: z.string().trim().max(25).nullable(), notes: z.string().trim().max(1000).nullable() }).partial().parse(req.body);
  if (!(await prisma.membership.findFirst({ where: { tenantId: T(req), userId: uid }, select: { id: true } }))) return res.status(404).json({ error: "Not found" });
  await withTenant(T(req), (tx) => tx.staffProfile.upsert({ where: { tenantId_userId: { tenantId: T(req), userId: uid } }, create: { tenantId: T(req), userId: uid, ...v }, update: v }));
  await audit("staff.profile.updated", { tenantId: T(req), actorId: U(req), resource: uid, ip: req.ip, meta: { fields: Object.keys(v) } });
  res.json({ ok: true });
}));

fleetRouter.get("/vehicles/:id/layout", requirePerm("trip.view"), asyncH(async (req, res) => {
  const v = await withTenant(T(req), (tx) => tx.vehicle.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) } }));
  if (!v) return res.status(404).json({ error: "Not found" });
  res.json(parseLayout(v.seatLayout, v.capacity));
}));
// Saving a layout also sets the vehicle's seat capacity. Existing trips keep the layout they were created with.
fleetRouter.put("/vehicles/:id/layout", requirePerm("vehicle.manage"), asyncH(async (req, res) => {
  const l = normalise(layoutSchema.parse(req.body)), n = labelsOf(l).length;
  const r = await withTenant(T(req), async (tx) => {
    const cur = await tx.vehicle.findFirst({ where: { id: uuid.parse(req.params.id), tenantId: T(req) } });
    if (!cur) return "NF" as const;
    if ((await tx.trip.count({ where: { tenantId: T(req), vehicleId: cur.id, status: { in: OPEN } } })) > 0) return "OPEN" as const;
    return tx.vehicle.update({ where: { id: cur.id }, data: { seatLayout: l, capacity: n } });
  });
  if (r === "NF") return res.status(404).json({ error: "Not found" });
  if (r === "OPEN") return res.status(409).json({ error: "Reassign or cancel its open trips first" });
  await audit("vehicle.layout", { tenantId: T(req), actorId: U(req), resource: r.id, ip: req.ip, meta: { seats: n } });
  res.json({ ok: true, capacity: n });
}));
