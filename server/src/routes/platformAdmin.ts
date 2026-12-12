import { accountRouter } from "./account.js";
import { Router, type Request, type Response, type NextFunction } from "express";
import { parkBrand, notificationApi, notify } from "../services/notify.js";
import { shape } from "./feedback.js";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import argon2 from "argon2";
import { authenticator } from "otplib";
import { verifySecondFactor, verifyTotp, generateRecoveryCodes } from "../services/mfa.js";
import { createAuthToken, consumeAuthToken, peekAuthToken, notifyUser, link } from "../services/authTokens.js";
import { sendEmail } from "../services/notify.js";
import { withPlatform } from "../db.js";
import { LEGAL_DEFAULTS, LEGAL_SLUGS } from "../services/legalDefaults.js";
import { store } from "../services/storage.js";
import { backupConfigured, runBackup, verifyBackup } from "../services/backup.js";
import { encrypt } from "../crypto.js";
import { z } from "zod";
import { prisma } from "../db.js";
import { config, isProd } from "../config.js";
import { generateRouteCode, hmac, randomToken, sha256, safeEqual, decrypt } from "../crypto.js";
import { asyncH, limiter, noStore } from "../middleware/security.js";
import { audit } from "../audit.js";

/** Entry point (mounted at /api/v1/platform-admin). Five-click gesture hits POST /route-code. */
export const platformAdminRouter = Router();
platformAdminRouter.use(noStore);

const bindOpts = { httpOnly: true, secure: isProd, sameSite: "strict" as const, path: "/" };
const routeHash = (code: string) => hmac(`route|${code}`, config.SESSION_SECRET);

// Always issues a NEW code (rotates). It grants nothing by itself: login still needs credentials + TOTP.
platformAdminRouter.post("/route-code", limiter(60_000, 5), asyncH(async (req, res) => {
  const bind = randomToken();
  let code = "", created = null;
  for (let i = 0; i < 5 && !created; i++) {
    code = generateRouteCode();
    created = await prisma.platformAdminRouteCode.create({ data: { codeHash: routeHash(code), bindHash: sha256(bind), ip: req.ip, expiresAt: new Date(Date.now() + config.ADMIN_ROUTE_TTL_SECONDS * 1000) } }).catch(() => null);
  }
  if (!created) return res.status(503).json({ error: "Try again" });
  res.cookie("pa_bind", bind, { ...bindOpts, maxAge: config.ADMIN_ROUTE_TTL_SECONDS * 1000 });
  await audit("platform.routecode.issued", { ip: req.ip });
  res.json({ code, expiresInSeconds: config.ADMIN_ROUTE_TTL_SECONDS });
}));

async function validRoute(req: Request) {
  const code = req.params.code;
  const bind = req.cookies?.pa_bind;
  if (!/^\d{6}$/.test(code) || !bind) return null;
  const r = await prisma.platformAdminRouteCode.findUnique({ where: { codeHash: routeHash(code) } });
  if (!r || r.revokedAt || r.expiresAt < new Date() || !safeEqual(r.bindHash, sha256(bind))) return null;
  return r;
}
// Same 404 for wrong / expired / revoked / unbound codes → no enumeration signal.
const routeGuard = asyncH(async (req, res, next) => {
  const r = await validRoute(req);
  if (!r) { await audit("platform.routecode.rejected", { ip: req.ip }); return res.status(404).json({ error: "Not found" }); }
  (req as any).routeRec = r; next();
});

const scoped = Router({ mergeParams: true });
platformAdminRouter.use("/:code", limiter(60_000, 60), routeGuard, scoped);

async function revokeAll(sessionId: string, routeCodeId: string) {
  await prisma.$transaction([
    prisma.platformAdminSession.updateMany({ where: { id: sessionId }, data: { revokedAt: new Date() } }),
    prisma.platformAdminRouteCode.update({ where: { id: routeCodeId }, data: { revokedAt: new Date() } }),
  ]);
}

scoped.get("/probe", (_req, res) => res.json({ ok: true })); // lets the SPA check the route is live

// Step 1 of 2: password only. Never creates a session; tells the SPA whether to ask for the authenticator code. Shares the lockout counters with /login.
scoped.post("/login/check", limiter(900_000, 10), asyncH(async (req, res) => {
  const v = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().max(128) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: v.email } });
  const locked = user?.lockedUntil && user.lockedUntil > new Date();
  const pwOk = !!user?.passwordHash && (await argon2.verify(user.passwordHash, v.password));
  if (!user || !user.isPlatform || user.status !== "ACTIVE" || locked || !pwOk) {
    if (user?.isPlatform) await prisma.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 }, lockedUntil: user.failedLogins + 1 >= 5 ? new Date(Date.now() + 15 * 60_000) : null } });
    await audit("platform.login.failed", { ip: req.ip });
    return res.status(401).json({ error: "Invalid credentials" });
  }
  res.json({ mfaRequired: (await verifySecondFactor(user.id)) !== "none" });
}));

const loginSchema = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().max(128), totp: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().max(20).optional() });
scoped.post("/login", limiter(900_000, 10), asyncH(async (req, res) => {
  const v = loginSchema.parse(req.body);
  const route = (req as any).routeRec;
  const user = await prisma.user.findUnique({ where: { email: v.email }, });
  const locked = user?.lockedUntil && user.lockedUntil > new Date();
  const pwOk = !!user?.passwordHash && (await argon2.verify(user.passwordHash, v.password));
  // Second factor is evaluated only after the password is right, so a TOTP step / recovery code is never burned by a guesser.
  const factor = user && pwOk ? await verifySecondFactor(user.id, v.totp, v.recoveryCode) : "fail";
  const totpOk = factor === "ok" || factor === "none"; // "none" = this admin deliberately switched their own MFA off (audited)
  if (!user || !user.isPlatform || user.status !== "ACTIVE" || locked || !pwOk || !totpOk) {
    if (user?.isPlatform) await prisma.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 }, lockedUntil: user.failedLogins + 1 >= 5 ? new Date(Date.now() + 15 * 60_000) : null } });
    await audit("platform.login.failed", { ip: req.ip });
    return res.status(401).json({ error: "Invalid credentials" });
  }
  // Concurrent session control: one active admin session per user.
  await prisma.platformAdminSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  const token = randomToken(), csrf = randomToken(16);
  await prisma.platformAdminSession.create({ data: { userId: user.id, routeCodeId: route.id, tokenHash: sha256(token), csrfHash: sha256(csrf), expiresAt: new Date(Date.now() + config.ADMIN_MAX_SESSION_SECONDS * 1000) } });
  await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  res.cookie("pa_sid", token, { ...bindOpts, maxAge: config.ADMIN_MAX_SESSION_SECONDS * 1000 });
  await audit("platform.login.success", { actorId: user.id, ip: req.ip });
  res.json({ csrfToken: csrf, role: user.platformRole });
}));

// ---- Everything below needs: valid route code + valid admin session bound to THIS route code ----
const adminAuth = (perm: string) => asyncH(async (req: Request, res: Response, next: NextFunction) => {
  const route = (req as any).routeRec, token = req.cookies?.pa_sid;
  const s = token && await prisma.platformAdminSession.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!s || s.revokedAt || s.routeCodeId !== route.id) return res.status(401).json({ error: "Unauthenticated" });
  const now = Date.now();
  if (s.expiresAt.getTime() < now || now - s.lastSeenAt.getTime() > config.ADMIN_IDLE_TIMEOUT_SECONDS * 1000) {
    await revokeAll(s.id, route.id); // inactivity → kill session AND the route namespace
    await audit("platform.session.idle_expired", { actorId: s.userId, ip: req.ip });
    return res.status(401).json({ error: "Session expired" });
  }
  if (!["GET", "HEAD"].includes(req.method)) {
    const c = req.headers["x-csrf-token"];
    if (typeof c !== "string" || !safeEqual(sha256(c), s.csrfHash)) return res.status(403).json({ error: "Bad CSRF token" });
  }
  if (!platformCan(s.user.platformRole, perm)) return res.status(403).json({ error: "Forbidden" });
  await prisma.platformAdminSession.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
  (req as any).admin = s.user; (req as any).adminSessionId = s.id; next();
});

const PLATFORM_PERMS: Record<string, string[]> = {
  SUPER_ADMIN: ["*"],
  PLATFORM_ADMIN: ["park.read", "park.write", "user.read", "txn.read", "audit.read", "legal.write", "support.manage"],
  FINANCE: ["park.read", "txn.read"],
  SUPPORT: ["park.read", "user.read", "support.manage"],
  AUDITOR: ["park.read", "audit.read", "txn.read"],
};
const platformCan = (role: string | null, perm: string) => { const p = role ? PLATFORM_PERMS[role] ?? [] : []; return p.includes("*") || p.includes(perm); };

// Profile for platform admins (same handlers as /account, authenticated by the admin session instead)
scoped.use("/account", adminAuth("park.read"), (req: any, _res: Response, next: NextFunction) => { req.auth = { userId: req.admin.id, sessionId: "00000000-0000-0000-0000-000000000000", activeSpace: null }; next(); }, accountRouter);
// Rotates the CSRF token on each load so the SPA can recover after a page refresh.
scoped.get("/me", adminAuth("park.read"), asyncH(async (req, res) => {
  const csrfToken = randomToken(16);
  await prisma.platformAdminSession.update({ where: { id: (req as any).adminSessionId }, data: { csrfHash: sha256(csrfToken) } });
  const a = (req as any).admin; res.json({ fullName: a.fullName, email: a.email, phone: a.phoneE164, avatarV: a.avatarFileId, role: a.platformRole, csrfToken, idleTimeoutSeconds: config.ADMIN_IDLE_TIMEOUT_SECONDS });
}));
scoped.post("/logout", adminAuth("park.read"), asyncH(async (req, res) => {
  await revokeAll((req as any).adminSessionId, (req as any).routeRec.id);
  res.clearCookie("pa_sid", bindOpts); res.json({ ok: true });
}));
scoped.get("/parks", adminAuth("park.read"), asyncH(async (_req, res) => {
  res.json(await prisma.tenant.findMany({ select: { id: true, slug: true, name: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 200 }));
}));
scoped.post("/parks", adminAuth("park.write"), asyncH(async (req, res) => {
  const v = z.object({ name: z.string().trim().min(2).max(100), slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
    adminName: z.string().trim().min(2).max(100), adminEmail: z.string().trim().toLowerCase().email(), adminPhone: z.string().trim().max(20).optional(), country: z.string().length(2).toUpperCase().default("SL") }).parse(req.body);
  const phone = v.adminPhone ? parsePhoneNumberFromString(v.adminPhone, v.country as CountryCode) : undefined;
  if (v.adminPhone && !phone?.isValid()) return res.status(422).json({ error: "Invalid phone number" });
  let user = await prisma.user.findFirst({ where: { OR: [{ email: v.adminEmail }, ...(phone ? [{ phoneE164: phone.number }] : [])] } });
  if (user?.isPlatform) return res.status(409).json({ error: "That account cannot administer a park" });
  const t = await prisma.tenant.create({ data: { name: v.name, slug: v.slug } }).catch(() => null);
  if (!t) return res.status(409).json({ error: "Slug already in use" });
  const created = !user;
  if (!user) user = await prisma.user.create({ data: { fullName: v.adminName, email: v.adminEmail, phoneE164: phone?.number, customerActive: false, status: "PENDING" } });
  await prisma.membership.create({ data: { tenantId: t.id, userId: user.id, role: "PARK_ADMIN" } });
  const space = config.APP_ORIGIN + "/park/" + t.slug;
  const raw = created ? await createAuthToken(user.id, "ACTIVATE") : null;
  await notifyUser({ ...user, emailVerified: new Date(), phoneVerified: null }, "You are the administrator of " + t.name,
    "You have been appointed administrator of " + t.name + " on the Transport Park Platform. You oversee all operations: staff, fleet, trips, finance and reports.\n\nYour login: " + v.adminEmail + "\n" + (raw ? "Set your password (link valid 72 hours): " + link("activate", raw) : "Sign in with your existing password.") + "\nYour park workspace: " + space + "\n\nFor your security no password is sent by e-mail.", "email", await parkBrand(t.id)).catch(() => null);
  await notify([user.id], { kind: "PARK", tenantId: t.id, title: "You administer " + t.name, body: "Your park workspace is ready.", link: "/park/" + t.slug });
  await audit("platform.park.created", { actorId: (req as any).admin.id, tenantId: t.id, ip: req.ip, meta: { adminUser: user.id, newAccount: created } });
  res.status(201).json({ ...t, adminInvited: true });
}));

// ---- Platform notifications & feedback ----
scoped.get("/notifications", adminAuth("park.read"), asyncH(async (req, res) => { const q = z.object({ page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(100).default(20) }).parse(req.query); res.json(await notificationApi.list((req as any).admin.id, q.page, q.size)); }));
scoped.post("/notifications/read-all", adminAuth("park.read"), asyncH(async (req, res) => { await notificationApi.readAll((req as any).admin.id); res.json({ ok: true }); }));
scoped.get("/notifications/:id", adminAuth("park.read"), asyncH(async (req, res) => { const n = await notificationApi.one((req as any).admin.id, z.string().uuid().parse(req.params.id)); n ? res.json(n) : res.status(404).json({ error: "Not found" }); }));
scoped.get("/feedback", adminAuth("support.manage"), asyncH(async (_req, res) => {
  const rows = await withPlatform((tx) => tx.feedback.findMany({ orderBy: { createdAt: "desc" }, take: 1000 }));
  const names = new Map((await prisma.tenant.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  res.json(rows.map((f) => ({ ...shape(f), park: f.tenantId ? names.get(f.tenantId) ?? "—" : "Platform / website" })));
}));
scoped.post("/feedback/:id/status", adminAuth("support.manage"), asyncH(async (req, res) => {
  const v = z.object({ status: z.enum(["NEW", "REVIEWED", "RESOLVED"]) }).parse(req.body);
  const n = await withPlatform((tx) => tx.feedback.updateMany({ where: { id: z.string().uuid().parse(req.params.id) }, data: { status: v.status } }));
  n.count ? res.json({ ok: true }) : res.status(404).json({ error: "Not found" });
}));

// ───────── Password reset for platform admins (needs the route code, the emailed token AND the second factor) ─────────
const strong = z.string().min(12).max(128);
scoped.post("/forgot", limiter(900_000, 5), asyncH(async (req, res) => {
  const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(req.body);
  const u = await prisma.user.findFirst({ where: { email, isPlatform: true, status: "ACTIVE" } });
  if (u?.email) { const raw = await createAuthToken(u.id, "ADMIN_RESET"); await sendEmail(u.email, "Platform password reset", "<p>Your reset token (valid 15 minutes): <b>" + raw + "</b></p><p>Open the platform reset page via the secure access gesture and enter it with your authenticator or a recovery code.</p>").catch(() => null); }
  await audit("platform.forgot.requested", { ip: req.ip });
  res.status(202).json({ ok: true });
}));
scoped.post("/reset", limiter(900_000, 10), asyncH(async (req, res) => {
  const v = z.object({ token: z.string().min(20).max(80), password: strong, totp: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().max(20).optional() }).parse(req.body);
  const uid = await peekAuthToken(v.token, "ADMIN_RESET");
  if (!uid || !["ok", "none"].includes(await verifySecondFactor(uid, v.totp, v.recoveryCode)) || (await consumeAuthToken(v.token, "ADMIN_RESET")) !== uid) { await audit("platform.reset.failed", { ip: req.ip }); return res.status(400).json({ error: "Invalid or expired" }); }
  await prisma.$transaction([
    prisma.user.update({ where: { id: uid }, data: { passwordHash: await argon2.hash(v.password, { type: argon2.argon2id }), failedLogins: 0, lockedUntil: null } }),
    prisma.platformAdminSession.updateMany({ where: { userId: uid, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.session.updateMany({ where: { userId: uid, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
  await audit("platform.password.reset", { actorId: uid, ip: req.ip });
  res.json({ ok: true });
}));

// ───────── Invite flow: SUPER_ADMIN invites; invitee sets password AND enrols MFA before the account activates ─────────
const INVITABLE = ["PLATFORM_ADMIN", "FINANCE", "SUPPORT", "AUDITOR"] as const; // SUPER_ADMIN can never be invited
scoped.post("/admins", adminAuth("admin.manage"), asyncH(async (req, res) => {
  const v = z.object({ fullName: z.string().trim().min(2).max(100), email: z.string().trim().toLowerCase().email(), role: z.enum(INVITABLE) }).parse(req.body);
  const u = await prisma.user.create({ data: { fullName: v.fullName, email: v.email, isPlatform: true, customerActive: false, platformRole: v.role, status: "PENDING" } }).catch(() => null);
  if (!u) return res.status(409).json({ error: "That email already has an account" });
  const raw = await createAuthToken(u.id, "ADMIN_INVITE");
  await sendEmail(v.email, "Platform administrator invitation", "<p>You were invited as " + v.role + ". Invitation token (valid 24h): <b>" + raw + "</b></p><p>Use the secure access gesture on the site, choose Accept invitation, and enter this token.</p>").catch(() => null);
  await audit("platform.admin.invited", { actorId: (req as any).admin.id, resource: u.id, ip: req.ip, meta: { role: v.role } });
  res.status(201).json({ id: u.id });
}));
const inviteBody = z.object({ token: z.string().min(20).max(80), password: strong });
scoped.post("/accept-invite/begin", limiter(900_000, 10), asyncH(async (req, res) => {
  const v = inviteBody.parse(req.body);
  const uid = await peekAuthToken(v.token, "ADMIN_INVITE");
  const u = uid ? await prisma.user.findUnique({ where: { id: uid } }) : null;
  if (!u || u.status !== "PENDING" || !u.isPlatform) return res.status(400).json({ error: "Invalid or expired invitation" });
  await prisma.mfaMethod.deleteMany({ where: { userId: u.id, verifiedAt: null } });
  const secret = authenticator.generateSecret();
  await prisma.mfaMethod.create({ data: { userId: u.id, secretEnc: encrypt(secret) } });
  res.json({ secret, otpauthUrl: authenticator.keyuri(u.email ?? u.id, "TransportPlatform", secret) });
}));
scoped.post("/accept-invite/finish", limiter(900_000, 10), asyncH(async (req, res) => {
  const v = inviteBody.extend({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const uid = await peekAuthToken(v.token, "ADMIN_INVITE");
  const m = uid ? await prisma.mfaMethod.findFirst({ where: { userId: uid, verifiedAt: null } }) : null;
  if (!uid || !m || !(await verifyTotp(m, v.code)) || (await consumeAuthToken(v.token, "ADMIN_INVITE")) !== uid) return res.status(400).json({ error: "Invalid or expired invitation" });
  await prisma.$transaction([
    prisma.user.update({ where: { id: uid }, data: { passwordHash: await argon2.hash(v.password, { type: argon2.argon2id }), status: "ACTIVE", emailVerified: new Date() } }),
    prisma.mfaMethod.update({ where: { id: m.id }, data: { verifiedAt: new Date() } }),
  ]);
  await audit("platform.admin.activated", { actorId: uid, ip: req.ip });
  res.json({ ok: true, recoveryCodes: await generateRecoveryCodes(uid) });
}));

scoped.get("/admins", adminAuth("user.read"), asyncH(async (_req, res) => {
  const us = await prisma.user.findMany({ where: { isPlatform: true }, select: { id: true, fullName: true, email: true, platformRole: true, status: true, mfaMethods: { where: { verifiedAt: { not: null } }, select: { id: true } } }, orderBy: { createdAt: "asc" } });
  res.json(us.map((u) => ({ id: u.id, fullName: u.fullName, email: u.email, role: u.platformRole, status: u.status, mfa: u.mfaMethods.length > 0 })));
}));
scoped.post("/admins/:id/suspend", adminAuth("admin.manage"), asyncH(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  if (id === (req as any).admin.id) return res.status(409).json({ error: "You cannot suspend yourself" });
  const r = await prisma.user.updateMany({ where: { id, isPlatform: true, platformRole: { not: "SUPER_ADMIN" } }, data: { status: "SUSPENDED" } });
  if (!r.count) return res.status(404).json({ error: "Not found" });
  await prisma.platformAdminSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit("platform.admin.suspended", { actorId: (req as any).admin.id, resource: id, ip: req.ip });
  res.json({ ok: true });
}));

// ───────── Oversight ─────────
scoped.post("/parks/:id/status", adminAuth("park.write"), asyncH(async (req, res) => {
  const v = z.object({ status: z.enum(["ACTIVE", "SUSPENDED", "INACTIVE"]) }).parse(req.body);
  const r = await prisma.tenant.updateMany({ where: { id: z.string().uuid().parse(req.params.id) }, data: { status: v.status } });
  if (!r.count) return res.status(404).json({ error: "Not found" });
  await audit("platform.park.status", { actorId: (req as any).admin.id, tenantId: String(req.params.id), ip: req.ip, meta: v });
  res.json({ ok: true });
}));
scoped.get("/audit", adminAuth("audit.read"), asyncH(async (req, res) => {
  const q = z.object({ action: z.string().max(60).optional(), tenantId: z.string().uuid().optional() }).parse(req.query);
  res.json(await prisma.auditLog.findMany({ where: { ...(q.action ? { action: { startsWith: q.action } } : {}), ...(q.tenantId ? { tenantId: q.tenantId } : {}) }, orderBy: { createdAt: "desc" }, take: 100 }));
}));
const mask = (v: string | null) => (v ? (v.includes("@") ? v.replace(/^(.{2}).*(@.*)$/, "$1***$2") : v.slice(0, 5) + "***" + v.slice(-2)) : null);
scoped.get("/users", adminAuth("user.read"), asyncH(async (req, res) => {
  const { q } = z.object({ q: z.string().trim().max(60).optional() }).parse(req.query);
  const us = await prisma.user.findMany({ where: { isPlatform: false, ...(q ? { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { email: q.toLowerCase() }, { phoneE164: q }] } : {}) }, select: { id: true, fullName: true, email: true, phoneE164: true, status: true, createdAt: true, memberships: { select: { role: true, tenant: { select: { name: true } } } } }, orderBy: { createdAt: "desc" }, take: 100 });
  res.json(us.map((u) => ({ id: u.id, fullName: u.fullName, email: mask(u.email), phone: mask(u.phoneE164), status: u.status, createdAt: u.createdAt, parks: u.memberships.map((m) => m.tenant.name + " (" + m.role + ")") })));
}));
scoped.get("/stats", adminAuth("park.read"), asyncH(async (req, res) => {
  const canTxn = platformCan((req as any).admin.platformRole, "txn.read");
  const since = new Date(Date.now() - 30 * 86_400_000), today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const [parks, users] = await Promise.all([prisma.tenant.groupBy({ by: ["status"], _count: true }), prisma.user.count({ where: { isPlatform: false } })]);
  const money = canTxn ? await withPlatform(async (tx) => ({
    bookingsToday: await tx.booking.count({ where: { createdAt: { gte: today } } }),
    confirmed30d: await tx.booking.count({ where: { status: "CONFIRMED", createdAt: { gte: since } } }),
    collected30d: (await tx.payment.aggregate({ _sum: { amountMinor: true }, where: { status: { in: ["SUCCESSFUL", "REFUNDED"] }, createdAt: { gte: since } } }))._sum.amountMinor ?? 0n,
    pendingRefunds: await tx.refund.count({ where: { status: "PENDING_PROVIDER" } }) })) : null;
  res.json({ parks: Object.fromEntries(parks.map((p) => [p.status, p._count])), users, ...(money ? Object.fromEntries(Object.entries(money).map(([k, v]) => [k, String(v)])) : {}) });
}));
scoped.get("/transactions", adminAuth("txn.read"), asyncH(async (_req, res) => {
  const rows = await withPlatform((tx) => tx.payment.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { booking: { select: { reference: true } } } }));
  const names = new Map((await prisma.tenant.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  res.json(rows.map((p) => ({ id: p.id, park: names.get(p.tenantId), method: p.method, status: p.status, amountMinor: p.amountMinor.toString(), currency: p.currency, reference: p.booking.reference, at: p.createdAt })));
}));
scoped.get("/integrations", adminAuth("park.read"), asyncH(async (_req, res) => res.json({ legalReviewed: await prisma.legalPage.count({ where: { reviewedAt: { not: null } } }), legalTotal: LEGAL_SLUGS.length,
  monime: !!(config.MONIME_ACCESS_TOKEN && config.MONIME_SPACE_ID && config.MONIME_WEBHOOK_SECRET), brevo: !!config.BREVO_API_KEY, sms: config.SMS_PROVIDER === "console" ? "console (dev only)" : config.SMS_PROVIDER === "http" ? !!config.SMS_API_URL : "custom",
  environment: config.MONIME_ENVIRONMENT, storage: store.configured(), backups: backupConfigured() }))); // booleans only, never secrets

// ───────── Own MFA management (any platform admin; always needs password + current factor) ─────────
scoped.get("/mfa/status", adminAuth("park.read"), asyncH(async (req, res) => {
  res.json({ enabled: !!(await prisma.mfaMethod.findFirst({ where: { userId: (req as any).admin.id, verifiedAt: { not: null } } })) });
}));
scoped.post("/mfa/disable", adminAuth("park.read"), limiter(900_000, 5), asyncH(async (req, res) => {
  const v = z.object({ password: z.string().max(128), totp: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().max(20).optional() }).parse(req.body);
  const u = (req as any).admin;
  const factor = await verifySecondFactor(u.id, v.totp, v.recoveryCode);
  if (!u.passwordHash || !(await argon2.verify(u.passwordHash, v.password)) || factor !== "ok") { await audit("platform.mfa.disable.failed", { actorId: u.id, ip: req.ip }); return res.status(400).json({ error: "Invalid credentials" }); }
  await prisma.$transaction([
    prisma.mfaMethod.deleteMany({ where: { userId: u.id } }), prisma.recoveryCode.deleteMany({ where: { userId: u.id } }),
    prisma.platformAdminSession.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } }), // everything signs out; next login is password-only
  ]);
  await audit("platform.mfa.disabled", { actorId: u.id, ip: req.ip });
  if (u.email) sendEmail(u.email, "Two-step verification turned off", "<p>Two-step verification was turned off on your platform administrator account. If this was not you, reset your password immediately.</p>").catch(() => null);
  res.clearCookie("pa_sid", bindOpts); res.json({ ok: true });
}));
scoped.post("/mfa/setup", adminAuth("park.read"), asyncH(async (req, res) => {
  const u = (req as any).admin;
  if (await prisma.mfaMethod.findFirst({ where: { userId: u.id, verifiedAt: { not: null } } })) return res.status(409).json({ error: "MFA already enabled" });
  await prisma.mfaMethod.deleteMany({ where: { userId: u.id, verifiedAt: null } });
  const secret = authenticator.generateSecret();
  await prisma.mfaMethod.create({ data: { userId: u.id, secretEnc: encrypt(secret) } });
  res.json({ secret, otpauthUrl: authenticator.keyuri(u.email ?? u.id, "TransportPlatform", secret) });
}));
scoped.post("/mfa/verify", adminAuth("park.read"), limiter(900_000, 10), asyncH(async (req, res) => {
  const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const u = (req as any).admin;
  const m = await prisma.mfaMethod.findFirst({ where: { userId: u.id, verifiedAt: null } });
  if (!m || !(await verifyTotp(m, code))) return res.status(400).json({ error: "Invalid code" });
  await prisma.mfaMethod.update({ where: { id: m.id }, data: { verifiedAt: new Date() } });
  await audit("platform.mfa.enabled", { actorId: u.id, ip: req.ip });
  res.json({ ok: true, recoveryCodes: await generateRecoveryCodes(u.id) });
}));

// ───────── Content: legal pages + contact inbox ─────────
scoped.get("/legal", adminAuth("legal.write"), asyncH(async (_req, res) => {
  const rows = await prisma.legalPage.findMany();
  res.json(LEGAL_DEFAULTS.map((d) => { const r = rows.find((x) => x.slug === d.slug); return { slug: d.slug, title: r?.title ?? d.title, body: r?.body ?? d.body, version: r?.version ?? 0, draft: !r?.reviewedAt, reviewedBy: r?.reviewedBy ?? null, jurisdiction: r?.jurisdiction ?? null }; }));
}));
scoped.put("/legal/:slug", adminAuth("legal.write"), asyncH(async (req, res) => {
  const slug = z.string().parse(req.params.slug);
  if (!LEGAL_SLUGS.includes(slug)) return res.status(404).json({ error: "Not found" });
  const v = z.object({ title: z.string().trim().min(2).max(120), body: z.string().trim().min(20).max(60000), reviewedBy: z.string().trim().min(2).max(100).optional(), jurisdiction: z.string().trim().min(2).max(100).optional() }).refine((x) => !x.reviewedBy || !!x.jurisdiction, "Jurisdiction required with a review attestation").parse(req.body);
  // Any content change clears the previous review: a new version is only 'reviewed' if the admin attests that a lawyer reviewed THIS text.
  const rev = v.reviewedBy ? { reviewedBy: v.reviewedBy, jurisdiction: v.jurisdiction, reviewedAt: new Date() } : { reviewedBy: null, jurisdiction: null, reviewedAt: null };
  const data = { title: v.title, body: v.body, ...rev, updatedBy: (req as any).admin.id };
  const r = await prisma.legalPage.upsert({ where: { slug }, create: { slug, ...data }, update: { ...data, version: { increment: 1 } } });
  await audit("platform.legal.updated", { actorId: (req as any).admin.id, resource: slug, ip: req.ip, meta: { version: r.version, reviewedBy: v.reviewedBy ?? null } });
  res.json({ version: r.version });
}));
scoped.get("/messages", adminAuth("support.manage"), asyncH(async (req, res) => {
  const { status } = z.object({ status: z.enum(["NEW", "READ", "RESOLVED"]).optional() }).parse(req.query);
  const msgs = await prisma.contactMessage.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: 100, include: { replies: { orderBy: { createdAt: "asc" }, select: { id: true, body: true, delivery: true, createdAt: true } } } });
  const files = await prisma.uploadedFile.findMany({ where: { purpose: "CONTACT_ATTACHMENT", status: "ACTIVE", entityId: { in: msgs.map((m) => m.id) } }, select: { id: true, entityId: true, mime: true, size: true } });
  res.json(msgs.map((m) => ({ ...m, attachment: files.find((f) => f.entityId === m.id) ?? null })));
}));
scoped.post("/messages/:id/status", adminAuth("support.manage"), asyncH(async (req, res) => {
  const v = z.object({ status: z.enum(["NEW", "READ", "RESOLVED"]) }).parse(req.body);
  const r = await prisma.contactMessage.updateMany({ where: { id: z.string().uuid().parse(req.params.id) }, data: { status: v.status } });
  if (!r.count) return res.status(404).json({ error: "Not found" });
  await audit("platform.message.status", { actorId: (req as any).admin.id, resource: String(req.params.id), ip: req.ip, meta: v });
  res.json({ ok: true });
}));

scoped.get("/messages/:id/attachment", adminAuth("support.manage"), asyncH(async (req, res) => {
  if (!store.configured()) return res.status(503).json({ error: "File storage is not configured" });
  const f = await prisma.uploadedFile.findFirst({ where: { purpose: "CONTACT_ATTACHMENT", entityId: z.string().uuid().parse(req.params.id), status: "ACTIVE" } });
  if (!f) return res.status(404).json({ error: "Not found" });
  await audit("platform.message.attachment", { actorId: (req as any).admin.id, resource: f.id, ip: req.ip });
  const url = await store.signedGet(f.key, { contentType: f.mime, inline: false, filename: f.id + "." + f.key.split(".").pop() });
  res.set("Referrer-Policy", "no-referrer").redirect(302, url);
}));

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
scoped.post("/messages/:id/reply", adminAuth("support.manage"), limiter(60_000, 20), asyncH(async (req, res) => {
  const v = z.object({ body: z.string().trim().min(3).max(5000) }).parse(req.body);
  const m = await prisma.contactMessage.findUnique({ where: { id: z.string().uuid().parse(req.params.id) } });
  if (!m) return res.status(404).json({ error: "Not found" }); // can only ever reply to the address the person gave us
  let delivery = "SENT";
  try { await sendEmail(m.email, "Re: " + m.subject, "<p>Hello " + esc(m.name) + ",</p><p>" + esc(v.body).replace(/\n/g, "<br>") + "</p><hr><p style='color:#666'>In reply to your message: " + esc(m.subject) + "</p>"); } catch { delivery = "FAILED"; }
  const r = await prisma.contactReply.create({ data: { messageId: m.id, adminId: (req as any).admin.id, body: v.body, delivery } });
  if (delivery === "SENT") await prisma.contactMessage.update({ where: { id: m.id }, data: { status: "RESOLVED" } });
  await audit("platform.message.replied", { actorId: (req as any).admin.id, resource: m.id, ip: req.ip, meta: { delivery } });
  res.status(delivery === "SENT" ? 201 : 502).json({ id: r.id, delivery });
}));

// ── Backups (Cloudflare R2). Restore is deliberately CLI-only (see docs/RECOVERY.md): it must never be one click away. ──
scoped.get("/backups", adminAuth("backup.manage"), asyncH(async (_req, res) => {
  const runs = await prisma.backupRun.findMany({ orderBy: { startedAt: "desc" }, take: 60 });
  res.json({ configured: backupConfigured(), runs: runs.map((r) => ({ id: r.id, kind: r.kind, status: r.status, bytes: r.bytes?.toString() ?? null, rows: r.rows, filesCopied: r.filesCopied, filesTotal: r.filesTotal, error: r.error, startedAt: r.startedAt, finishedAt: r.finishedAt })) });
}));
scoped.post("/backups", adminAuth("backup.manage"), limiter(3_600_000, 6), asyncH(async (req, res) => {
  const r = await runBackup("MANUAL", (req as any).admin.id);
  await audit("platform.backup.run", { actorId: (req as any).admin.id, resource: r.id || undefined, ip: req.ip, meta: { ok: r.ok } });
  res.status(r.ok ? 201 : r.error?.includes("already") ? 409 : 502).json(r);
}));
scoped.post("/backups/:id/verify", adminAuth("backup.manage"), limiter(3_600_000, 20), asyncH(async (req, res) => {
  const run = await prisma.backupRun.findFirst({ where: { id: z.string().uuid().parse(req.params.id), status: "SUCCEEDED" } });
  if (!run) return res.status(404).json({ error: "Not found" });
  const v = await verifyBackup(run.key);
  await audit("platform.backup.verify", { actorId: (req as any).admin.id, resource: run.id, ip: req.ip, meta: { ok: v.ok } });
  res.json(v);
}));
