import { Router } from "express";
import { parkBrand, notify } from "../services/notify.js";
import { config } from "../config.js";
import { z } from "zod";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { prisma } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { createAuthToken, link, notifyUser } from "../services/authTokens.js";
import { audit } from "../audit.js";

/** Mounted at /api/v1/parks/:parkSlug/staff. Privileged accounts are created ONLY here, by an authorised park admin. */
export const staffRouter = Router({ mergeParams: true });
staffRouter.use(requireAuth, requirePerm("staff.manage"));
const T = (r: any): string => r.tenantId, U = (r: any): string => r.auth.userId, ROLE = (r: any): string => r.role;

export const ASSIGNABLE = ["PARK_ADMIN", "MANAGER", "CASHIER", "BOOKING_OFFICER", "FLEET_MANAGER", "MANIFEST_OFFICER", "DRIVER", "CONDUCTOR", "ACCOUNTANT", "SUPPORT_STAFF"] as const;
/** Only the owner may create park administrators; nobody can grant ownership or platform roles here. */
export const canAssign = (actorRole: string, target: string) => (ASSIGNABLE as readonly string[]).includes(target) && (target !== "PARK_ADMIN" || actorRole === "PARK_OWNER") && (actorRole !== "MANAGER" || !["MANAGER", "PARK_ADMIN"].includes(target));

staffRouter.post("/", asyncH(async (req, res) => {
  const v = z.object({ fullName: z.string().trim().min(2).max(100), role: z.enum(ASSIGNABLE), email: z.string().trim().toLowerCase().email().optional(), country: z.string().length(2).toUpperCase().optional(), phone: z.string().trim().max(20).optional() }).refine((x) => x.email || x.phone, "Email or phone required").parse(req.body);
  if (!canAssign(ROLE(req), v.role)) return res.status(403).json({ error: "You cannot assign that role" });
  const phone = v.phone ? parsePhoneNumberFromString(v.phone, (v.country ?? "SL") as CountryCode) : undefined;
  if (v.phone && !phone?.isValid()) return res.status(422).json({ error: "Invalid phone number" });
  const e164 = phone?.number;
  let user = await prisma.user.findFirst({ where: { OR: [...(v.email ? [{ email: v.email }] : []), ...(e164 ? [{ phoneE164: e164 }] : [])] } });
  if (user?.isPlatform) return res.status(409).json({ error: "Account cannot be added" });
  const created = !user;
  const tn = await prisma.tenant.findUnique({ where: { id: T(req) }, select: { name: true, slug: true } }); const parkName = tn?.name ?? "the park", slug = tn?.slug ?? "";
  const roleLabel = (r: string) => r.toLowerCase().replace(/_/g, " ");
  if (!user) user = await prisma.user.create({ data: { fullName: v.fullName, email: v.email, phoneE164: e164, status: "PENDING", customerActive: false } });
  const m = await prisma.membership.create({ data: { tenantId: T(req), userId: user.id, role: v.role } }).catch(() => null);
  if (!m) return res.status(409).json({ error: "Already has this role in the park" });
  if (created) { const raw = await createAuthToken(user.id, "ACTIVATE"); await notifyUser({ ...user, emailVerified: user.email ? new Date() : null, phoneVerified: user.email ? null : new Date() }, "Activate your staff account", `You have been added to ${parkName} as ${roleLabel(v.role)}.\n\nYour login: ${v.email ?? "your phone number"}\nSet your password (link valid 72 hours): ${link("activate", raw)}\nYour park workspace: ${config.APP_ORIGIN}/park/${slug}\n\nFor your security no password is sent by email: you choose your own when you activate.`, undefined, await parkBrand(T(req))).catch(() => null); }
  if (!created && user) { await notify([user.id], { kind: "STAFF", tenantId: T(req), title: `New role: ${roleLabel(v.role)}`, body: `You were given the ${roleLabel(v.role)} role at ${parkName}.`, link: `/park/${slug}` }); notifyUser(user, `Your new role at ${parkName}`, `You now have the ${roleLabel(v.role)} role at ${parkName}. Open your workspace: ${config.APP_ORIGIN}/park/${slug}`).catch(() => null); }
  await audit("staff.added", { tenantId: T(req), actorId: U(req), resource: user.id, ip: req.ip, meta: { role: v.role, newAccount: created } });
  res.status(201).json({ userId: user.id, role: v.role, activationSent: created });
}));

staffRouter.get("/", asyncH(async (req, res) => {
  const ms = await prisma.membership.findMany({ where: { tenantId: T(req) }, include: { user: { select: { id: true, fullName: true, email: true, phoneE164: true, status: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
  res.json(ms.map((m) => ({ userId: m.user.id, name: m.user.fullName, email: m.user.email, phone: m.user.phoneE164, role: m.role, membership: m.status, account: m.user.status })));
}));

staffRouter.post("/:userId/resend-activation", asyncH(async (req, res) => {
  const uid = z.string().uuid().parse(req.params.userId);
  const m = await prisma.membership.findFirst({ where: { tenantId: T(req), userId: uid }, include: { user: true } });
  if (!m || m.user.status !== "PENDING") return res.status(404).json({ error: "No pending account" });
  const raw = await createAuthToken(uid, "ACTIVATE");
  await notifyUser({ ...m.user, emailVerified: m.user.email ? new Date() : null, phoneVerified: m.user.email ? null : new Date() }, "Activate your staff account", `Activate (valid 72h): ${link("activate", raw)}`, undefined, await parkBrand(T(req))).catch(() => null);
  res.json({ ok: true });
}));

// Multiple roles per person: add / remove one role (a user holds several memberships in the same park and switches between them).
staffRouter.post("/:userId/roles", asyncH(async (req, res) => {
  const uid = z.string().uuid().parse(req.params.userId); const v = z.object({ role: z.enum(ASSIGNABLE) }).parse(req.body);
  if (!canAssign(ROLE(req), v.role)) return res.status(403).json({ error: "You cannot assign that role" });
  const has = await prisma.membership.findFirst({ where: { tenantId: T(req), userId: uid, status: "ACTIVE" } });
  if (!has) return res.status(404).json({ error: "Not a member of this park" });
  const m = await prisma.membership.upsert({ where: { tenantId_userId_role: { tenantId: T(req), userId: uid, role: v.role } }, update: { status: "ACTIVE" }, create: { tenantId: T(req), userId: uid, role: v.role } });
  const tn = await prisma.tenant.findUnique({ where: { id: T(req) }, select: { name: true, slug: true } });
  await notify([uid], { kind: "STAFF", tenantId: T(req), title: `New role: ${v.role.toLowerCase().replace(/_/g, " ")}`, body: `You were given an additional role at ${tn?.name}. Use the role switcher in the sidebar.`, link: `/park/${tn?.slug}` });
  await audit("staff.role.added", { tenantId: T(req), actorId: U(req), resource: uid, ip: req.ip, meta: { role: v.role } });
  res.status(201).json({ id: m.id });
}));
staffRouter.delete("/:userId/roles/:role", asyncH(async (req, res) => {
  const uid = z.string().uuid().parse(req.params.userId); const role = z.enum(ASSIGNABLE).parse(req.params.role);
  if (uid === U(req)) return res.status(409).json({ error: "You cannot change your own roles" });
  if (!canAssign(ROLE(req), role)) return res.status(403).json({ error: "You cannot remove that role" });
  const left = await prisma.membership.count({ where: { tenantId: T(req), userId: uid, role: { not: role }, status: "ACTIVE" } });
  if (!left) return res.status(409).json({ error: "A person must keep at least one role. Suspend them instead." });
  const r = await prisma.membership.deleteMany({ where: { tenantId: T(req), userId: uid, role } });
  if (!r.count) return res.status(404).json({ error: "Not found" });
  await audit("staff.role.removed", { tenantId: T(req), actorId: U(req), resource: uid, ip: req.ip, meta: { role } });
  res.json({ ok: true });
}));

// Suspend this park's membership only (account and other parks untouched); history is kept. Cannot suspend yourself or an owner.
staffRouter.post("/:userId/suspend", asyncH(async (req, res) => {
  const uid = z.string().uuid().parse(req.params.userId);
  if (uid === U(req)) return res.status(409).json({ error: "You cannot suspend yourself" });
  const r = await prisma.membership.updateMany({ where: { tenantId: T(req), userId: uid, role: { not: "PARK_OWNER" }, ...(ROLE(req) === "PARK_OWNER" ? {} : { role: { notIn: ["PARK_OWNER", "PARK_ADMIN"] } }) }, data: { status: "SUSPENDED" } });
  if (!r.count) return res.status(404).json({ error: "Not found or not permitted" });
  await prisma.session.updateMany({ where: { userId: uid, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit("staff.suspended", { tenantId: T(req), actorId: U(req), resource: uid, ip: req.ip });
  res.json({ ok: true });
}));
