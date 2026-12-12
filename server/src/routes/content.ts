import { Router } from "express";
import { z } from "zod";
import { getCountries, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { prisma } from "../db.js";
import { asyncH, limiter } from "../middleware/security.js";
import { LEGAL_DEFAULTS, DRAFT_NOTICE, LEGAL_SLUGS } from "../services/legalDefaults.js";
import { audit } from "../audit.js";

export const legalRouter = Router(); // mounted at /api/v1/public/legal
legalRouter.get("/", asyncH(async (_req, res) => res.set("Cache-Control", "public, max-age=300").json(LEGAL_DEFAULTS.map((d) => ({ slug: d.slug, title: d.title })))));
legalRouter.get("/:slug", asyncH(async (req, res) => {
  const slug = z.string().max(60).parse(req.params.slug);
  const row = await prisma.legalPage.findUnique({ where: { slug } });
  const def = LEGAL_DEFAULTS.find((d) => d.slug === slug);
  if (!row && !def) return res.status(404).json({ error: "Not found" });
  res.set("Cache-Control", "public, max-age=300").json(row ? { slug, title: row.title, body: row.body, version: row.version, updatedAt: row.updatedAt, draft: !row.reviewedAt, notice: row.reviewedAt ? undefined : DRAFT_NOTICE } : { slug, title: def!.title, body: def!.body, version: 0, draft: true, notice: DRAFT_NOTICE });
}));

export const contactRouter = Router(); // mounted at /api/v1/contact
const countries = new Set<string>(getCountries());
export const CATEGORIES = ["GENERAL", "BOOKING", "PAYMENT", "REFUND", "PARK", "TECHNICAL", "OTHER"] as const;
const schema = z.object({
  name: z.string().trim().min(2).max(100), email: z.string().trim().toLowerCase().email().max(120),
  country: z.string().length(2).toUpperCase().refine((c) => countries.has(c), "Unknown country"), phone: z.string().trim().max(20).optional().or(z.literal("")),
  category: z.enum(CATEGORIES), subject: z.string().trim().min(3).max(150), message: z.string().trim().min(10).max(3000),
  website: z.string().max(200).optional(), // honeypot: real users never see or fill this
  attachmentId: z.string().uuid().optional(),
  startedAt: z.number().int().optional(), // client form-open time; bots that submit instantly are dropped
});
export const looksLikeBot = (v: { website?: string; startedAt?: number }, now = Date.now()) => !!v.website || (v.startedAt !== undefined && now - v.startedAt < 3000);

contactRouter.post("/", limiter(3_600_000, 5), asyncH(async (req, res) => {
  const v = schema.parse(req.body);
  if (looksLikeBot(v)) return res.status(202).json({ ok: true }); // same answer; nothing stored
  let phone: string | null = null, dial: string | null = null;
  if (v.phone) { const p = parsePhoneNumberFromString(v.phone, v.country as CountryCode); if (!p?.isValid()) return res.status(422).json({ error: "Invalid phone number" }); phone = p.number; dial = "+" + p.countryCallingCode; }
  const msg = await prisma.contactMessage.create({ data: { name: v.name, email: v.email, country: v.country, callingCode: dial, phone, category: v.category, subject: v.subject, message: v.message, ip: req.ip } });
  if (v.attachmentId) await prisma.uploadedFile.updateMany({ where: { id: v.attachmentId, purpose: "CONTACT_ATTACHMENT", entityId: null, status: "ACTIVE" }, data: { entityId: msg.id } }); // claim once; someone else's or reused id is silently ignored
  await audit("contact.received", { ip: req.ip });
  res.status(202).json({ ok: true });
}));
