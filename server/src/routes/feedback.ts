import { Router } from "express";
import { z } from "zod";
import { prisma, withTenant, withPlatform, tenantOfBooking } from "../db.js";
import { asyncH, limiter } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { sha256, safeEqual } from "../crypto.js";
import { audit } from "../audit.js";
import { notify, parkManagers, platformStaff } from "../services/notify.js";

/** Public/user feedback: /api/v1/feedback. Park inbox: /api/v1/parks/:parkSlug/feedback (see parkFeedbackRouter). */
export const feedbackRouter = Router();
const score = z.number().int().min(1).max(5);
const body = z.object({
  kind: z.enum(["TRIP", "CONCERN", "GENERAL"]),
  category: z.string().trim().max(40).optional(),
  bookingRef: z.string().trim().max(30).optional(),
  parkSlug: z.string().trim().max(60).optional(),
  rating: score.optional(),
  ratings: z.object({ punctuality: score.optional(), cleanliness: score.optional(), driver: score.optional(), comfort: score.optional(), safety: score.optional() }).optional(),
  message: z.string().trim().max(2000).default(""),
});
/** Identity is attached only when the session AND its CSRF token check out; otherwise the submission is anonymous. */
async function softUser(req: any): Promise<string | null> {
  const t = req.cookies?.sid, c = req.headers["x-csrf-token"]; if (!t || typeof c !== "string") return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: sha256(t) } });
  return s && !s.revokedAt && s.expiresAt > new Date() && safeEqual(sha256(c), s.csrfHash) ? s.userId : null;
}
feedbackRouter.get("/parks", asyncH(async (_req, res) => res.json(await prisma.tenant.findMany({ where: { status: "ACTIVE" }, select: { slug: true, name: true }, orderBy: { name: "asc" }, take: 300 }))));
feedbackRouter.get("/mine", requireAuth, asyncH(async (req, res) => res.json((await withPlatform((tx) => tx.feedback.findMany({ where: { userId: req.auth!.userId, kind: "TRIP" }, select: { bookingRef: true } }))).map((f) => f.bookingRef))));
feedbackRouter.post("/", limiter(3_600_000, 15), asyncH(async (req, res) => {
  const v = body.parse(req.body); const userId = await softUser(req);
  if (v.kind !== "TRIP" && v.message.length < 5) return res.status(422).json({ error: "Please describe your feedback (at least 5 characters)" });
  let tenantId: string | null = null, tripId: string | null = null, label = "the platform";
  if (v.kind === "TRIP") {
    if (!userId) return res.status(401).json({ error: "Sign in to rate a trip" });
    if (!v.bookingRef || !v.rating) return res.status(422).json({ error: "Choose a booking and a rating" });
    tenantId = await tenantOfBooking(v.bookingRef);
    const b = tenantId ? await withTenant(tenantId, (tx) => tx.booking.findFirst({ where: { reference: v.bookingRef, tenantId: tenantId!, userId }, include: { trip: { select: { id: true, departsAt: true } } } })) : null;
    if (!b || b.status !== "CONFIRMED") return res.status(404).json({ error: "Booking not found" });
    if (b.trip.departsAt > new Date()) return res.status(422).json({ error: "You can rate a trip after it has departed" });
    if (await withPlatform((tx) => tx.feedback.findFirst({ where: { userId, kind: "TRIP", bookingRef: v.bookingRef } }))) return res.status(409).json({ error: "You already reviewed this trip" });
    tripId = b.trip.id;
  } else if (v.parkSlug) {
    const t = await prisma.tenant.findFirst({ where: { slug: v.parkSlug, status: "ACTIVE" }, select: { id: true } });
    if (!t) return res.status(404).json({ error: "Park not found" }); tenantId = t.id;
  } else if (v.kind === "CONCERN") return res.status(422).json({ error: "Choose the park your concern is about" });
  await withPlatform(async (tx) => { await tx.feedback.createMany({ data: [{ tenantId, userId, kind: v.kind, category: v.category ?? null, bookingRef: v.bookingRef ?? null, tripId, rating: v.rating ?? null, ratings: v.ratings ?? undefined, message: v.message }] }); });
  if (tenantId) { const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, slug: true } }); label = t?.name ?? label;
    await notify(await parkManagers(tenantId), { kind: "FEEDBACK", tenantId, title: v.kind === "CONCERN" ? "New concern reported" : v.kind === "TRIP" ? `New trip rating (${v.rating}★)` : "New feedback", body: (v.message || "A passenger rated their trip.").slice(0, 200), link: `/park/${t?.slug}/feedback` }); }
  else await notify(await platformStaff(), { kind: "FEEDBACK", title: "New website feedback", body: v.message.slice(0, 200) });
  await audit("feedback.created", { actorId: userId ?? undefined, tenantId: tenantId ?? undefined, ip: req.ip, meta: { kind: v.kind } });
  res.status(201).json({ ok: true, about: label });
}));

export const parkFeedbackRouter = Router({ mergeParams: true });
parkFeedbackRouter.use(requireAuth, requirePerm("report.view"));
const T = (r: any) => r.tenantId as string;
export const shape = (f: any) => ({ id: f.id, kind: f.kind, category: f.category, bookingRef: f.bookingRef, rating: f.rating, ratings: f.ratings, message: f.message, status: f.status, createdAt: f.createdAt, anonymous: !f.userId });
parkFeedbackRouter.get("/", asyncH(async (req, res) => res.json((await withTenant(T(req), (tx) => tx.feedback.findMany({ where: { tenantId: T(req) }, orderBy: { createdAt: "desc" }, take: 500 }))).map(shape))));
parkFeedbackRouter.post("/:id/status", asyncH(async (req, res) => {
  const v = z.object({ status: z.enum(["NEW", "REVIEWED", "RESOLVED"]) }).parse(req.body);
  const n = await withTenant(T(req), (tx) => tx.feedback.updateMany({ where: { id: z.string().uuid().parse(req.params.id), tenantId: T(req) }, data: { status: v.status } }));
  n.count ? res.json({ ok: true }) : res.status(404).json({ error: "Not found" });
}));
