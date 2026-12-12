import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { parseLayout, labelsOf } from "../services/layout.js";
import { audit } from "../audit.js";

/** Mounted at /api/v1/parks/:parkSlug — tenant resolved from verified membership only. */
export const parkRouter = Router({ mergeParams: true });
parkRouter.use(requireAuth);
const tid = (r: any): string => r.tenantId;

parkRouter.post("/locations", requirePerm("trip.manage"), asyncH(async (req, res) => {
  const v = z.object({ name: z.string().trim().min(2).max(80) }).parse(req.body);
  const l = await withTenant(tid(req), (tx) => tx.location.create({ data: { tenantId: tid(req), name: v.name } })).catch(() => null);
  l ? res.status(201).json(l) : res.status(409).json({ error: "Location exists" });
}));

parkRouter.post("/vehicles", requirePerm("vehicle.manage"), asyncH(async (req, res) => {
  const v = z.object({ regNumber: z.string().trim().min(3).max(20), category: z.string().trim().max(40), capacity: z.number().int().min(1).max(100), cargoKg: z.number().min(0).optional(), make: z.string().trim().max(50).optional(), model: z.string().trim().max(50).optional(), year: z.number().int().min(1950).max(2100).optional(), ownerName: z.string().trim().max(100).optional(), insuranceExpiry: z.coerce.date().optional(), roadworthyExpiry: z.coerce.date().optional(), registrationExpiry: z.coerce.date().optional() }).parse(req.body);
  const veh = await withTenant(tid(req), (tx) => tx.vehicle.create({ data: { tenantId: tid(req), ...v } })).catch(() => null);
  if (!veh) return res.status(409).json({ error: "Registration number exists" });
  await audit("vehicle.created", { tenantId: tid(req), actorId: req.auth!.userId, resource: veh.id, ip: req.ip });
  res.status(201).json(veh);
}));

parkRouter.post("/trips", requirePerm("trip.manage"), asyncH(async (req, res) => {
  const v = z.object({ vehicleId: z.string().uuid(), fromId: z.string().uuid(), toId: z.string().uuid(), departsAt: z.coerce.date(), fareMinor: z.number().int().min(0) }).parse(req.body);
  if (v.fromId === v.toId || v.departsAt < new Date()) return res.status(422).json({ error: "Invalid route or departure time" });
  const out = await withTenant(tid(req), async (tx) => {
    const veh = await tx.vehicle.findFirst({ where: { id: v.vehicleId, tenantId: tid(req) } });
    const locs = await tx.location.count({ where: { tenantId: tid(req), id: { in: [v.fromId, v.toId] } } });
    if (!veh || veh.status !== "AVAILABLE" || locs !== 2) return null;
    const h6 = 6 * 3600_000; // a vehicle may not have another open trip within 6h
    const clash = await tx.trip.findFirst({ where: { tenantId: tid(req), vehicleId: veh.id, status: { notIn: ["COMPLETED", "CANCELLED"] }, departsAt: { gt: new Date(v.departsAt.getTime() - h6), lt: new Date(v.departsAt.getTime() + h6) } } });
    if (clash) return "CLASH" as const;
    const layout = parseLayout(veh.seatLayout, veh.capacity), labels = labelsOf(layout);
    const t = await tx.trip.create({ data: { tenantId: tid(req), vehicleId: veh.id, fromId: v.fromId, toId: v.toId, departsAt: v.departsAt, fareMinor: BigInt(v.fareMinor), capacity: labels.length, seatLayout: layout } });
    await tx.tripSeat.createMany({ data: labels.map((label) => ({ tenantId: tid(req), tripId: t.id, label })) });
    return t;
  });
  if (out === null) return res.status(422).json({ error: "Vehicle or locations invalid" });
  if (out === "CLASH") return res.status(409).json({ error: "Vehicle already assigned around that time" });
  await audit("trip.created", { tenantId: tid(req), actorId: req.auth!.userId, resource: out.id, ip: req.ip });
  res.status(201).json({ ...out, fareMinor: out.fareMinor.toString() });
}));
