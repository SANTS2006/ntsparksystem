import { Router } from "express";
import { prisma, withTenant } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, can } from "../middleware/auth.js";

/** Mounted at /api/v1/parks/:parkSlug/search — one box over bookings, tickets, trips, vehicles and staff. Each section is returned only if the caller's role may use that module. */
export const searchRouter = Router({ mergeParams: true });
searchRouter.use(requireAuth);
searchRouter.get("/", asyncH(async (req, res) => {
  const q = String(req.query.q ?? "").trim().slice(0, 60);
  if (q.length < 2) return res.json([]);
  const m = await prisma.membership.findFirst({ where: { userId: req.auth!.userId, status: "ACTIVE", tenant: { slug: req.params.parkSlug, status: "ACTIVE" } } });
  if (!m) return res.status(404).json({ error: "Not found" });
  const t = m.tenantId, r = m.role, b = `/park/${req.params.parkSlug}`;
  const has = (...p: string[]) => p.some((x) => can(r, x));
  const ci = { contains: q, mode: "insensitive" as const };
  const out = await withTenant(t, async (tx) => {
    const res: { type: string; label: string; sub: string; to: string }[] = [];
    if (has("pos.sell", "booking.view", "manifest.view", "refund.view")) {
      const bk = await tx.booking.findMany({ where: { tenantId: t, OR: [{ reference: ci }, { contactPhone: ci }, { contactEmail: ci }] }, take: 5, orderBy: { createdAt: "desc" }, select: { reference: true, status: true, tripId: true } });
      bk.forEach((x) => res.push({ type: "Booking", label: x.reference, sub: x.status, to: `${b}/trips/${x.tripId}/manifest` }));
      const tk = await tx.ticket.findMany({ where: { tenantId: t, OR: [{ number: ci }, { passenger: ci }] }, take: 5, select: { number: true, passenger: true, seatLabel: true, booking: { select: { tripId: true } } } });
      tk.forEach((x) => res.push({ type: "Ticket", label: x.number, sub: `${x.passenger}${x.seatLabel ? " · seat " + x.seatLabel : ""}`, to: `${b}/trips/${x.booking.tripId}/manifest` }));
    }
    if (has("trip.manage", "trip.view", "pos.sell")) {
      const locs = (await tx.location.findMany({ where: { tenantId: t, name: ci }, select: { id: true, name: true }, take: 10 }));
      if (locs.length) {
        const names = new Map(locs.map((l) => [l.id, l.name])); const ids = [...names.keys()];
        const tr = await tx.trip.findMany({ where: { tenantId: t, OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] }, take: 5, orderBy: { departsAt: "desc" }, select: { id: true, departsAt: true, status: true, fromId: true, toId: true } });
        tr.forEach((x) => res.push({ type: "Trip", label: `${names.get(x.fromId) ?? "…"} → ${names.get(x.toId) ?? "…"}`, sub: `${x.departsAt.toISOString().slice(0, 16).replace("T", " ")} UTC · ${x.status}`, to: `${b}/trips/${x.id}/manifest` }));
      }
    }
    if (has("vehicle.manage")) {
      const v = await tx.vehicle.findMany({ where: { tenantId: t, OR: [{ regNumber: ci }, { make: ci }, { model: ci }] }, take: 5, select: { id: true, regNumber: true, category: true, status: true } });
      v.forEach((x) => res.push({ type: "Vehicle", label: x.regNumber, sub: `${x.category} · ${x.status}`, to: `${b}/fleet/${x.id}` }));
    }
    return res;
  });
  if (has("staff.manage")) {
    const ms = await prisma.membership.findMany({ where: { tenantId: t, user: { fullName: ci } }, take: 5, select: { role: true, userId: true, user: { select: { fullName: true } } } });
    ms.forEach((x) => out.push({ type: "Staff", label: x.user.fullName, sub: x.role.replace(/_/g, " ").toLowerCase(), to: `${b}/staff/${x.userId}` }));
  }
  res.json(out);
}));
