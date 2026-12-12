import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../db.js";
import { config, isProd } from "../config.js";
import { asyncH, limiter } from "../middleware/security.js";
import { createSession } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { safeEqual } from "../crypto.js";

/** "Continue with Google": OpenID Connect authorization-code flow with PKCE, state and nonce. Mounted at /api/v1/auth/google. */
export const googleRouter = Router();
export const googleEnabled = () => !!(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
const redirectUri = () => `${config.APP_ORIGIN}/api/v1/auth/google/callback`;
const b64u = (b: Buffer) => b.toString("base64url");
const COOKIE = "g_oauth"; // Lax so it survives the top-level redirect back from Google; HttpOnly + short-lived
const ck = { httpOnly: true, secure: isProd, sameSite: "lax" as const, path: "/api/v1/auth/google", maxAge: 10 * 60_000 };
const fail = (res: any, code: string) => { res.clearCookie(COOKIE, { path: ck.path }); res.redirect(`/login?error=${code}`); };

googleRouter.get("/start", limiter(60_000, 20), asyncH(async (req, res) => {
  if (!googleEnabled()) return res.redirect("/login?error=google_off");
  const state = b64u(randomBytes(24)), nonce = b64u(randomBytes(24)), verifier = b64u(randomBytes(48));
  const next = typeof req.query.next === "string" && /^\/(?!\/)[\w\-./?=&%]*$/.test(req.query.next) ? req.query.next : "/";
  res.cookie(COOKIE, JSON.stringify({ state, nonce, verifier, next }), ck);
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({ client_id: config.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(), response_type: "code", scope: "openid email profile", state, nonce, code_challenge: b64u(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", prompt: "select_account" }).toString();
  res.redirect(u.toString());
}));

googleRouter.get("/callback", limiter(60_000, 30), asyncH(async (req, res) => {
  if (!googleEnabled()) return fail(res, "google_off");
  let c: { state: string; nonce: string; verifier: string; next: string };
  try { c = JSON.parse(req.cookies?.[COOKIE] ?? ""); } catch { return fail(res, "google_failed"); }
  const code = String(req.query.code ?? ""), state = String(req.query.state ?? "");
  if (req.query.error || !code || !c?.state || !safeEqual(state, c.state)) return fail(res, "google_failed");
  const tr = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code, client_id: config.GOOGLE_CLIENT_ID, client_secret: config.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(), grant_type: "authorization_code", code_verifier: c.verifier }) }).catch(() => null);
  if (!tr?.ok) return fail(res, "google_failed");
  const idt = (await tr.json().catch(() => ({}))) as { id_token?: string };
  // The id_token came straight from Google's token endpoint over TLS, so its claims are trusted after these checks (OIDC Core 3.1.3.7).
  let p: any; try { p = JSON.parse(Buffer.from(String(idt.id_token).split(".")[1], "base64url").toString()); } catch { return fail(res, "google_failed"); }
  const okIss = p.iss === "https://accounts.google.com" || p.iss === "accounts.google.com";
  if (!okIss || p.aud !== config.GOOGLE_CLIENT_ID || p.exp * 1000 < Date.now() || p.nonce !== c.nonce || p.email_verified !== true || typeof p.email !== "string") return fail(res, "google_failed");
  const email = p.email.toLowerCase();
  let user = await prisma.user.findUnique({ where: { email }, include: { mfaMethods: { select: { verifiedAt: true } } } });
  if (user) {
    if (user.isPlatform) { await audit("auth.google.denied", { actorId: user.id, ip: req.ip, meta: { reason: "platform" } }); return fail(res, "google_denied"); }
    if (user.status !== "ACTIVE") return fail(res, "google_denied");
    // Never let Google bypass a second factor the user turned on.
    if (user.mfaMethods.some((m) => m.verifiedAt)) return fail(res, "google_mfa");
    if (!user.emailVerified) await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
  } else {
    user = await prisma.user.create({ data: { fullName: String(p.name ?? email.split("@")[0]).slice(0, 120), email, emailVerified: new Date() }, include: { mfaMethods: { select: { verifiedAt: true } } } });
    await audit("auth.register.google", { actorId: user.id, ip: req.ip });
  }
  await createSession(res, user.id, req); // the SPA recovers its CSRF token from /auth/me on load
  await audit("auth.login.google", { actorId: user.id, ip: req.ip });
  res.clearCookie(COOKIE, { path: ck.path });
  res.redirect(c.next || "/welcome");
}));
