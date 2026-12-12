import type { Request, Response, NextFunction } from "express";
import { prisma } from "../db.js";
import { randomToken, sha256, safeEqual } from "../crypto.js";
import { isProd } from "../config.js";
import { defaultSpace } from "../services/spaces.js";

const IDLE_MS = 7 * 86_400_000, MAX_MS = 30 * 86_400_000;
export const cookieOpts = { httpOnly: true, secure: isProd, sameSite: "strict" as const, path: "/" };

declare module "express-serve-static-core" {
  interface Request { auth?: { userId: string; sessionId: string; activeSpace: string | null }; }
}

export async function createSession(res: Response, userId: string, req: Request) {
  const token = randomToken(), csrf = randomToken(16);
  await prisma.session.create({ data: { userId, tokenHash: sha256(token), csrfHash: sha256(csrf), ip: req.ip, userAgent: req.headers["user-agent"]?.slice(0, 200), expiresAt: new Date(Date.now() + MAX_MS), activeSpace: await defaultSpace(userId) } });
  res.cookie("sid", token, { ...cookieOpts, maxAge: MAX_MS });
  return csrf; // returned to the SPA to send as X-CSRF-Token (kept in memory, not localStorage)
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.sid;
  if (!token) return res.status(401).json({ error: "Unauthenticated" });
  const s = await prisma.session.findUnique({ where: { tokenHash: sha256(token) } });
  const now = Date.now();
  if (!s || s.revokedAt || s.expiresAt.getTime() < now || now - s.lastSeenAt.getTime() > IDLE_MS) return res.status(401).json({ error: "Unauthenticated" });
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const c = req.headers["x-csrf-token"];
    if (typeof c !== "string" || !safeEqual(sha256(c), s.csrfHash)) return res.status(403).json({ error: "Bad CSRF token" });
  }
  await prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
  req.auth = { userId: s.userId, sessionId: s.id, activeSpace: s.activeSpace };
  next();
}

// ---- RBAC: explicit permission map, enforced server-side ----
export const PERMISSIONS: Record<string, string[]> = {
  PARK_OWNER: ["*"],
  PARK_ADMIN: ["refund.view", "reconcile.manage", "park.settings", "staff.manage", "vehicle.manage", "trip.manage", "report.view", "pos.sell", "refund.approve", "manifest.manage", "discount.apply", "ledger.view", "manifest.correct", "cargo.manage", "manifest.view", "trip.view", "expense.manage", "shift.own", "receipt.issue", "txn.view.own"],
  MANAGER: ["refund.view", "vehicle.manage", "trip.manage", "report.view", "pos.sell", "refund.approve", "shift.review", "manifest.manage", "discount.apply", "manifest.correct", "cargo.manage", "manifest.view", "trip.view", "expense.manage", "shift.own", "receipt.issue", "txn.view.own", "staff.manage"],
  CASHIER: ["pos.sell", "discount.apply", "cargo.manage", "shift.own", "receipt.issue", "txn.view.own"],
  BOOKING_OFFICER: ["pos.sell", "manifest.view"],
  FLEET_MANAGER: ["vehicle.manage", "trip.view"],
  MANIFEST_OFFICER: ["manifest.manage", "manifest.view", "cargo.manage"],
  DRIVER: ["trip.view.assigned", "manifest.view.assigned", "incident.report"],
  CONDUCTOR: ["trip.view.assigned", "manifest.view.assigned", "boarding.confirm"],
  ACCOUNTANT: ["refund.view", "reconcile.manage", "report.view", "ledger.view", "expense.manage"],
  SUPPORT_STAFF: ["booking.view", "notification.resend"],
  PASSENGER: ["booking.own"],
};
export const can = (role: string, perm: string) => { const p = PERMISSIONS[role] ?? []; return p.includes("*") || p.includes(perm); };

/**
 * Resolves the active tenant from a VERIFIED membership (by park slug in the URL), never a client-sent tenant id.
 * Missing membership → 404 (no tenant existence oracle).
 */
export const requirePerm = (perm: string) => async (req: Request, res: Response, next: NextFunction) => {
  const slug = req.params.parkSlug;
  const all = await prisma.membership.findMany({ where: { userId: req.auth!.userId, status: "ACTIVE", tenant: { slug, status: "ACTIVE" } } });
  if (!all.length) return res.status(404).json({ error: "Not found" });
  // Role switching: only the role the session is currently acting as is honoured — nothing from another role leaks through.
  const sp = req.auth!.activeSpace; let m = all[0];
  if (sp?.startsWith("park:")) { const [, s, role] = sp.split(":"); const hit = s === slug ? all.find((x) => x.role === role) : undefined; if (!hit) return res.status(403).json({ error: "Switch to this role first", code: "WRONG_SPACE" }); m = hit; }
  else if (sp === "customer") return res.status(403).json({ error: "Switch to your staff role first", code: "WRONG_SPACE" });
  if (!can(m.role, perm)) return res.status(403).json({ error: "Forbidden" });
  (req as any).tenantId = m.tenantId; (req as any).role = m.role;
  next();
};
