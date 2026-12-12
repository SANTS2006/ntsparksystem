import { Router } from "express";
import argon2 from "argon2";
import { z } from "zod";
import { parsePhoneNumberFromString, getCountries, type CountryCode } from "libphonenumber-js";
import { prisma } from "../db.js";
import { asyncH, limiter } from "../middleware/security.js";
import { spacesOf } from "../services/spaces.js";
import { createSession, requireAuth, cookieOpts } from "../middleware/auth.js";
import { issueOtp, verifyOtp } from "../services/otp.js";
import { audit } from "../audit.js";
import { authenticator } from "otplib";
import { createAuthToken, consumeAuthToken, link, notifyUser } from "../services/authTokens.js";
import { encrypt, decrypt, randomToken, sha256 } from "../crypto.js";
import { verifySecondFactor, verifyTotp, generateRecoveryCodes } from "../services/mfa.js";
import { verifyOtp as verifyOtp2 } from "../services/otp.js";

export const authRouter = Router();
const countries = new Set<string>(getCountries());

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  method: z.enum(["EMAIL", "PHONE", "BOTH"]),
  email: z.string().trim().toLowerCase().email().optional(),
  country: z.string().length(2).toUpperCase().optional(),
  phone: z.string().trim().max(20).optional(),
  password: z.string().min(10).max(128),
}).superRefine((v, c) => {
  if (v.method !== "PHONE" && !v.email) c.addIssue({ code: "custom", path: ["email"], message: "Email required" });
  if (v.method !== "EMAIL" && (!v.phone || !v.country)) c.addIssue({ code: "custom", path: ["phone"], message: "Country and phone required" });
});

function normalizePhone(country: string, phone: string): string | null {
  if (!countries.has(country)) return null; // no arbitrary country codes
  const p = parsePhoneNumberFromString(phone, country as CountryCode);
  return p && p.isValid() ? p.number : null; // E.164
}

// Generic response → no account enumeration. Existing contacts silently get no new account.
authRouter.post("/register", limiter(3_600_000, 20), asyncH(async (req, res) => {
  const v = registerSchema.parse(req.body);
  const phoneE164 = v.method !== "EMAIL" ? normalizePhone(v.country!, v.phone!) : null;
  if (v.method !== "EMAIL" && !phoneE164) return res.status(422).json({ error: "Invalid phone number" });
  const email = v.method !== "PHONE" ? v.email! : null;

  const taken = await prisma.user.findFirst({ where: { OR: [...(email ? [{ email }] : []), ...(phoneE164 ? [{ phoneE164 }] : [])] } });
  const pending = await prisma.pendingRegistration.create({ data: {
    fullName: v.fullName, email, phoneE164, passwordHash: await argon2.hash(v.password, { type: argon2.argon2id }),
    emailOk: !email, phoneOk: !phoneE164, expiresAt: new Date(Date.now() + 30 * 60_000) } });
  if (!taken) {
    if (email) await issueOtp("EMAIL", email, "REGISTER");
    if (phoneE164) await issueOtp("SMS", phoneE164, "REGISTER");
  } // if taken: no code is sent; verification will simply fail identically
  await audit("auth.register.started", { ip: req.ip });
  res.status(202).json({ pendingId: pending.id, requires: { email: !!email, phone: !!phoneE164 } });
}));

const confirmSchema = z.object({ pendingId: z.string().uuid(), channel: z.enum(["EMAIL", "SMS"]), code: z.string().trim().length(6) });
authRouter.post("/verify", limiter(900_000, 30), asyncH(async (req, res) => {
  const v = confirmSchema.parse(req.body);
  const p = await prisma.pendingRegistration.findUnique({ where: { id: v.pendingId } });
  const dest = p && (v.channel === "EMAIL" ? p.email : p.phoneE164);
  if (!p || p.expiresAt < new Date() || !dest || !(await verifyOtp(dest, "REGISTER", v.code)))
    return res.status(400).json({ error: "Invalid or expired code" });
  const upd = await prisma.pendingRegistration.update({ where: { id: p.id }, data: v.channel === "EMAIL" ? { emailOk: true } : { phoneOk: true } });
  if (!(upd.emailOk && upd.phoneOk)) return res.json({ complete: false, requires: { email: !upd.emailOk, phone: !upd.phoneOk } });

  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({ data: { fullName: p.fullName, email: p.email, emailVerified: p.email ? new Date() : null, phoneE164: p.phoneE164, phoneVerified: p.phoneE164 ? new Date() : null, passwordHash: p.passwordHash } });
    await tx.pendingRegistration.delete({ where: { id: p.id } });
    return u;
  }).catch(() => null); // unique violation (race / taken) → generic failure
  if (!user) return res.status(400).json({ error: "Invalid or expired code" });
  await audit("auth.register.completed", { actorId: user.id, ip: req.ip });
  res.status(201).json({ complete: true });
}));

authRouter.post("/resend", limiter(900_000, 10), asyncH(async (req, res) => {
  const v = z.object({ pendingId: z.string().uuid(), channel: z.enum(["EMAIL", "SMS"]) }).parse(req.body);
  const p = await prisma.pendingRegistration.findUnique({ where: { id: v.pendingId } });
  const dest = p && (v.channel === "EMAIL" ? p.email : p.phoneE164);
  if (p && dest && !(await prisma.user.findFirst({ where: { OR: [{ email: dest }, { phoneE164: dest }] } }))) await issueOtp(v.channel, dest, "REGISTER");
  res.status(202).json({ ok: true }); // always the same answer
}));

const DUMMY = await argon2.hash("dummy-password-for-timing", { type: argon2.argon2id });
authRouter.post("/login", limiter(900_000, 30), asyncH(async (req, res) => {
  const v = z.object({ identifier: z.string().trim().max(120), password: z.string().max(128), totp: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().max(20).optional() }).parse(req.body);
  const id = v.identifier.toLowerCase();
  const user = await prisma.user.findFirst({ where: { OR: [{ email: id, emailVerified: { not: null } }, { phoneE164: v.identifier, phoneVerified: { not: null } }] } });
  const locked = user?.lockedUntil && user.lockedUntil > new Date();
  const ok = user?.passwordHash ? await argon2.verify(user.passwordHash, v.password) : (await argon2.verify(DUMMY, v.password), false);
  if (!user || locked || !ok || user.status !== "ACTIVE" || user.isPlatform) {
    if (user && !ok) {
      const n = user.failedLogins + 1; // progressive lockout: 5 fails → 2^(n-5) minutes (cap 60)
      await prisma.user.update({ where: { id: user.id }, data: { failedLogins: n, lockedUntil: n >= 5 ? new Date(Date.now() + Math.min(60, 2 ** (n - 5)) * 60_000) : null } });
    }
    await audit("auth.login.failed", { ip: req.ip });
    return res.status(401).json({ error: "Invalid credentials" });
  }
  const factor = await verifySecondFactor(user.id, v.totp, v.recoveryCode);
  if (factor === "needed") return res.json({ mfaRequired: true }); // password was correct; no session yet
  if (factor === "fail") {
    const n = user.failedLogins + 1;
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: n, lockedUntil: n >= 5 ? new Date(Date.now() + Math.min(60, 2 ** (n - 5)) * 60_000) : null } });
    await audit("auth.mfa.failed", { actorId: user.id, ip: req.ip });
    return res.status(401).json({ error: "Invalid credentials" });
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
  // Suspicious-login notice: user has history, but never from this IP + device.
  const ua = req.headers["user-agent"]?.slice(0, 200);
  const [hist, known] = await Promise.all([prisma.session.count({ where: { userId: user.id } }), prisma.session.count({ where: { userId: user.id, ip: req.ip, userAgent: ua } })]);
  if (hist > 0 && known === 0) notifyUser(user, "New sign-in to your account", "We noticed a sign-in from a new device or location. If this was not you, reset your password and sign out of all devices.").catch(() => null);
  const csrf = await createSession(res, user.id, req);
  await audit("auth.login.success", { actorId: user.id, ip: req.ip });
  res.json({ csrfToken: csrf, user: { id: user.id, fullName: user.fullName } });
}));

authRouter.get("/me", requireAuth, asyncH(async (req, res) => {
  const csrfToken = randomToken(16); // rotated on each page load so the SPA can recover its in-memory token after a refresh
  await prisma.session.update({ where: { id: req.auth!.sessionId }, data: { csrfHash: sha256(csrfToken) } });
  const u = await prisma.user.findUnique({ where: { id: req.auth!.userId }, select: { id: true, fullName: true, email: true, phoneE164: true, emailVerified: true, phoneVerified: true, avatarFileId: true, passwordHash: true, memberships: { where: { status: "ACTIVE" }, select: { role: true, tenant: { select: { slug: true, name: true } } } } } });
  const { avatarFileId, passwordHash, ...rest } = u!;
  const spaces = await spacesOf(req.auth!.userId);
  res.json({ ...rest, spaces, activeSpace: req.auth!.activeSpace, avatarUrl: avatarFileId ? `/api/v1/account/avatar?v=${avatarFileId}` : null, hasPassword: !!passwordHash, csrfToken });
}));

authRouter.post("/logout", requireAuth, asyncH(async (req, res) => {
  await prisma.session.update({ where: { id: req.auth!.sessionId }, data: { revokedAt: new Date() } });
  res.clearCookie("sid", cookieOpts); res.json({ ok: true });
}));
authRouter.post("/logout-all", requireAuth, asyncH(async (req, res) => {
  await prisma.session.updateMany({ where: { userId: req.auth!.userId, revokedAt: null }, data: { revokedAt: new Date() } });
  res.clearCookie("sid", cookieOpts); res.json({ ok: true });
}));

// ---- Activation (staff invited by a park admin) ----
const pw = z.string().min(10).max(128);
authRouter.post('/activate', limiter(900_000, 20), asyncH(async (req, res) => {
  const v = z.object({ token: z.string().min(20).max(80), password: pw }).parse(req.body);
  const uid = await consumeAuthToken(v.token, 'ACTIVATE');
  const u = uid ? await prisma.user.findUnique({ where: { id: uid } }) : null;
  if (!u || u.status !== 'PENDING') return res.status(400).json({ error: 'Invalid or expired link' });
  const now = new Date();
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await argon2.hash(v.password, { type: argon2.argon2id }), status: 'ACTIVE', ...(u.email ? { emailVerified: now } : { phoneVerified: now }) } }); // verified via the channel the link was delivered on
  await audit('auth.staff.activated', { actorId: u.id, ip: req.ip });
  res.json({ ok: true });
}));

// ---- Password reset ----
authRouter.post('/forgot', limiter(900_000, 5), asyncH(async (req, res) => {
  const { identifier } = z.object({ identifier: z.string().trim().max(120) }).parse(req.body);
  const id = identifier.toLowerCase();
  const u = await prisma.user.findFirst({ where: { status: 'ACTIVE', isPlatform: false, OR: [{ email: id, emailVerified: { not: null } }, { phoneE164: identifier, phoneVerified: { not: null } }] } });
  if (u) { const raw = await createAuthToken(u.id, 'RESET'); await notifyUser(u, 'Reset your password', `Reset your password (valid 30 minutes): ${link('reset', raw)}`).catch(() => null); }
  await audit('auth.forgot.requested', { ip: req.ip });
  res.status(202).json({ ok: true }); // identical whether or not the account exists
}));
authRouter.post('/reset', limiter(900_000, 10), asyncH(async (req, res) => {
  const v = z.object({ token: z.string().min(20).max(80), password: pw }).parse(req.body);
  const uid = await consumeAuthToken(v.token, 'RESET');
  if (!uid) return res.status(400).json({ error: 'Invalid or expired link' });
  await prisma.$transaction([
    prisma.user.update({ where: { id: uid }, data: { passwordHash: await argon2.hash(v.password, { type: argon2.argon2id }), failedLogins: 0, lockedUntil: null } }),
    prisma.session.updateMany({ where: { userId: uid, revokedAt: null }, data: { revokedAt: new Date() } }), // sign out everywhere
  ]);
  const u = await prisma.user.findUnique({ where: { id: uid } });
  if (u) notifyUser(u, 'Your password was changed', 'Your password was just changed. If this was not you, contact support immediately.').catch(() => null);
  await audit('auth.password.reset', { actorId: uid, ip: req.ip });
  res.json({ ok: true });
}));

// ---- Authenticator-app MFA (optional for all users; mandatory for platform admins) ----
authRouter.post('/mfa/setup', requireAuth, asyncH(async (req, res) => {
  const uid = req.auth!.userId;
  if (await prisma.mfaMethod.findFirst({ where: { userId: uid, verifiedAt: { not: null } } })) return res.status(409).json({ error: 'MFA already enabled' });
  await prisma.mfaMethod.deleteMany({ where: { userId: uid, verifiedAt: null } });
  const secret = authenticator.generateSecret();
  await prisma.mfaMethod.create({ data: { userId: uid, secretEnc: encrypt(secret) } });
  const u = await prisma.user.findUnique({ where: { id: uid } });
  res.json({ secret, otpauthUrl: authenticator.keyuri(u?.email ?? u?.phoneE164 ?? uid, 'TransportPlatform', secret) });
}));
authRouter.post('/mfa/verify', requireAuth, limiter(900_000, 10), asyncH(async (req, res) => {
  const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const m = await prisma.mfaMethod.findFirst({ where: { userId: req.auth!.userId, verifiedAt: null } });
  if (!m || !(await verifyTotp(m, code))) return res.status(400).json({ error: 'Invalid code' });
  await prisma.mfaMethod.update({ where: { id: m.id }, data: { verifiedAt: new Date() } });
  const recoveryCodes = await generateRecoveryCodes(req.auth!.userId); // shown once
  await audit('auth.mfa.enabled', { actorId: req.auth!.userId, ip: req.ip });
  res.json({ ok: true, recoveryCodes });
}));
authRouter.post('/mfa/disable', requireAuth, limiter(900_000, 5), asyncH(async (req, res) => {
  const v = z.object({ password: z.string().max(128), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const u = await prisma.user.findUnique({ where: { id: req.auth!.userId }, include: { mfaMethods: { where: { verifiedAt: { not: null } } } } });
  if (!u || u.isPlatform || !u.passwordHash || !(await argon2.verify(u.passwordHash, v.password)) || !u.mfaMethods[0] || !(await verifyTotp(u.mfaMethods[0], v.code))) return res.status(400).json({ error: 'Invalid credentials' });
  await prisma.mfaMethod.deleteMany({ where: { userId: u.id } });
  await prisma.recoveryCode.deleteMany({ where: { userId: u.id } });
  await audit('auth.mfa.disabled', { actorId: u.id, ip: req.ip });
  res.json({ ok: true });
}));

// ---- Recovery codes ----
authRouter.post('/mfa/recovery/regenerate', requireAuth, limiter(900_000, 5), asyncH(async (req, res) => {
  const v = z.object({ password: z.string().max(128), code: z.string().regex(/^\d{6}$/) }).parse(req.body);
  const u = await prisma.user.findUnique({ where: { id: req.auth!.userId }, include: { mfaMethods: { where: { verifiedAt: { not: null } } } } });
  if (!u?.passwordHash || !u.mfaMethods[0] || !(await argon2.verify(u.passwordHash, v.password)) || !(await verifyTotp(u.mfaMethods[0], v.code))) return res.status(400).json({ error: 'Invalid credentials' });
  await audit('auth.mfa.recovery.regenerated', { actorId: u.id, ip: req.ip });
  res.json({ recoveryCodes: await generateRecoveryCodes(u.id) });
}));

// ---- Change email / phone (re-auth + OTP to the NEW contact) ----
const contactSchema = z.object({ type: z.enum(['EMAIL', 'PHONE']), value: z.string().trim().max(120), country: z.string().length(2).toUpperCase().optional() });
function normContact(v: z.infer<typeof contactSchema>): string | null {
  if (v.type === 'EMAIL') return z.string().email().safeParse(v.value.toLowerCase()).success ? v.value.toLowerCase() : null;
  return v.country ? normalizePhone(v.country, v.value) : null;
}
authRouter.post('/contact/request', requireAuth, limiter(3_600_000, 10), asyncH(async (req, res) => {
  const v = contactSchema.extend({ password: z.string().max(128) }).parse(req.body);
  const u = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
  if (!u?.passwordHash || !(await argon2.verify(u.passwordHash, v.password))) return res.status(400).json({ error: 'Invalid credentials' });
  const dest = normContact(v);
  if (!dest) return res.status(422).json({ error: v.type === 'EMAIL' ? 'Invalid email' : 'Invalid phone number' });
  const taken = await prisma.user.findFirst({ where: v.type === 'EMAIL' ? { email: dest } : { phoneE164: dest } });
  if (!taken) await issueOtp(v.type === 'EMAIL' ? 'EMAIL' : 'SMS', dest, 'CHANGE_CONTACT');
  res.status(202).json({ ok: true }); // same answer if the contact already belongs to someone
}));
authRouter.post('/contact/confirm', requireAuth, limiter(900_000, 10), asyncH(async (req, res) => {
  const v = contactSchema.extend({ code: z.string().trim().length(6) }).parse(req.body);
  const dest = normContact(v);
  if (!dest || !(await verifyOtp2(dest, 'CHANGE_CONTACT', v.code))) return res.status(400).json({ error: 'Invalid or expired code' });
  const old = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
  const upd = await prisma.user.update({ where: { id: req.auth!.userId }, data: v.type === 'EMAIL' ? { email: dest, emailVerified: new Date() } : { phoneE164: dest, phoneVerified: new Date() } }).catch(() => null);
  if (!upd) return res.status(400).json({ error: 'Invalid or expired code' });
  await prisma.session.updateMany({ where: { userId: upd.id, revokedAt: null, NOT: { id: req.auth!.sessionId } }, data: { revokedAt: new Date() } }); // other devices signed out
  if (old) notifyUser(old, 'Your contact details changed', 'Your account ' + (v.type === 'EMAIL' ? 'email' : 'phone number') + ' was just changed. If this was not you, contact support immediately.').catch(() => null); // notice goes to the OLD contact
  await audit('auth.contact.changed', { actorId: upd.id, ip: req.ip, meta: { type: v.type } });
  res.json({ ok: true });
}));
