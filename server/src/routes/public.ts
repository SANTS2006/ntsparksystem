import { readBrand, logoUrlFor, localDate } from "../services/branding.js";
import { Router } from "express";
import { z } from "zod";
import { getCountries, getCountryCallingCode } from "libphonenumber-js";
import { prisma } from "../db.js";
import { asyncH } from "../middleware/security.js";

export const publicRouter = Router();

// Live availability from the database; exposes no passenger data. Held seats count as free once holdUntil has passed.
publicRouter.get("/trips/:id", asyncH(async (req, res) => {
  const t = await prisma.trip.findFirst({ where: { id: z.string().uuid().parse(req.params.id), tenant: { status: "ACTIVE" } }, include: { tenant: { select: { name: true, settings: true } } } });
  if (!t) return res.status(404).json({ error: "Not found" });
  const b = readBrand(t.tenant.settings);
  res.set("Cache-Control", "public, max-age=60").json({ park: t.tenant.name, brandColor: b.brandColor, tagline: b.tagline, contactPhone: b.contactPhone, logoUrl: await logoUrlFor(t.tenantId), departsAt: t.departsAt, timezone: b.timezone });
}));
publicRouter.get("/trips", asyncH(async (req, res) => {
  const q = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().max(80).optional(), from: z.string().max(80).optional() }).parse(req.query);
  // Each park's own time zone decides which calendar day a departure belongs to (a passenger searching "10 March" means the date printed on the departure board).
  // Fetch a window wide enough for any offset (±14h), then keep trips whose park-local date matches. Without a date: the next 24 hours.
  const now0 = new Date();
  const start = q.date ? new Date(Date.parse(`${q.date}T00:00:00Z`) - 14 * 3600_000) : now0;
  const end = q.date ? new Date(Date.parse(`${q.date}T00:00:00Z`) + 86_400_000 + 14 * 3600_000) : new Date(now0.getTime() + 86_400_000);
  const candidates = await prisma.trip.findMany({
    where: { departsAt: { gte: start, lt: end }, status: { in: ["SCHEDULED", "BOARDING"] }, tenant: { status: "ACTIVE" } },
    include: { tenant: { select: { name: true, slug: true, settings: true } }, vehicle: { select: { category: true, capacity: true } } },
    orderBy: { departsAt: "asc" }, take: 300,
  });
  const trips = (q.date ? candidates.filter((t) => localDate(t.departsAt, readBrand(t.tenant.settings).timezone) === q.date) : candidates).slice(0, 100);
  const now = new Date();
  const imgs = await prisma.uploadedFile.findMany({ where: { purpose: "VEHICLE_PHOTO", status: "ACTIVE", entityId: { in: trips.map((t) => t.vehicleId) } }, orderBy: { createdAt: "desc" }, select: { id: true, entityId: true } });
  const lf = await prisma.uploadedFile.findMany({ where: { purpose: "PARK_LOGO", status: "ACTIVE", tenantId: { in: [...new Set(trips.map((t) => t.tenantId))] } }, orderBy: { createdAt: "asc" }, select: { id: true, tenantId: true } });
  const logos = new Map(lf.map((f) => [f.tenantId!, `/api/v1/files/public/${f.id}`])); // newest wins (asc order, later overwrites)
  const out = await Promise.all(trips.map(async (t) => {
    const taken = await prisma.tripSeat.count({ where: { tripId: t.id, OR: [{ status: "BOOKED" }, { status: "UNAVAILABLE" }, { status: "HELD", holdUntil: { gt: now } }] } });
    return { id: t.id, park: { name: t.tenant.name, slug: t.tenant.slug, brandColor: readBrand(t.tenant.settings).brandColor, logoUrl: logos.get(t.tenantId) ?? null }, departsAt: t.departsAt, fareMinor: t.fareMinor.toString(), currency: t.currency, vehicleCategory: t.vehicle.category, vehicleImage: ((i) => (i ? `/api/v1/files/public/${i.id}` : null))(imgs.find((x) => x.entityId === t.vehicleId)), capacity: t.capacity, availableSeats: Math.max(0, t.capacity - taken), status: t.status };
  }));
  res.json(out);
}));

// Country list with calling codes for the registration form (server is the source of truth for validation).
const names = new Intl.DisplayNames(["en"], { type: "region" });
const countryList = getCountries().map((c) => ({ code: c, name: names.of(c) ?? c, dial: "+" + getCountryCallingCode(c) })).sort((a, b) => a.name.localeCompare(b.name));
publicRouter.get("/countries", (_req, res) => res.set("Cache-Control", "public, max-age=86400").json(countryList));
