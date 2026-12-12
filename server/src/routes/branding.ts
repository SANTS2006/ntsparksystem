import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { readBrand, isValidTz, logoUrlFor } from "../services/branding.js";

export const brandingSchema = z.object({
  tagline: z.string().trim().max(120).nullable(),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a #RRGGBB colour").nullable(),
  contactPhone: z.string().trim().max(25).nullable(),
  contactEmail: z.string().trim().toLowerCase().email().max(200).nullable(),
  address: z.string().trim().max(200).nullable(),
  receiptFooter: z.string().trim().max(200).nullable(),
  timezone: z.string().trim().refine(isValidTz, "Unknown time zone (use e.g. Africa/Freetown)"),
}).partial().strict();

const pick = (s: any) => readBrand(s);
const logoOf = async (tenantId: string) => (await prisma.uploadedFile.findFirst({ where: { tenantId, purpose: "PARK_LOGO", status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true } }))?.id ?? null;

/** Mounted at /api/v1/parks/:parkSlug/branding */
export const brandingRouter = Router({ mergeParams: true });
brandingRouter.use(requireAuth);
brandingRouter.get("/", requirePerm("park.settings"), asyncH(async (req, res) => {
  const t = await prisma.tenant.findUnique({ where: { id: (req as any).tenantId } });
  res.json({ id: t!.id, name: t!.name, slug: t!.slug, ...pick(t!.settings), logoId: await logoOf(t!.id) });
}));
brandingRouter.put("/", requirePerm("park.settings"), asyncH(async (req, res) => {
  const v = brandingSchema.parse(req.body); const id = (req as any).tenantId as string;
  const t = await prisma.tenant.findUnique({ where: { id } });
  await prisma.tenant.update({ where: { id }, data: { settings: { ...(t!.settings as object), ...v } } }); // merge: other settings are preserved
  await audit("park.branding.updated", { tenantId: id, actorId: req.auth!.userId, ip: req.ip, meta: { fields: Object.keys(v) } });
  res.json({ ok: true });
}));

/** Public, cacheable: shown on the passenger site. Only branding fields are exposed. */
export const publicParkRouter = Router(); // /api/v1/public/parks
publicParkRouter.get("/:slug", asyncH(async (req, res) => {
  const t = await prisma.tenant.findFirst({ where: { slug: String(req.params.slug), status: "ACTIVE" } });
  if (!t) return res.status(404).json({ error: "Not found" });
  const l = await logoOf(t.id);
  res.set("Cache-Control", "public, max-age=300").json({ name: t.name, slug: t.slug, ...pick(t.settings), logoUrl: l ? `/api/v1/files/public/${l}` : null });
}));
