import type { Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";

export const limiter = (windowMs: number, max: number) =>
  rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error: "Too many requests" } });

/** Unsafe methods must originate from the allow-listed web origin (CSRF defence in depth; session CSRF token adds the rest). */
export function originCheck(req: Request, res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.path.startsWith("/api/v1/webhooks/")) return next(); // signature-verified instead
  const o = req.headers.origin;
  if (o !== config.APP_ORIGIN) return res.status(403).json({ error: "Forbidden origin" });
  next();
}

export const noStore = (_req: Request, res: Response, next: NextFunction) => {
  res.set({ "Cache-Control": "no-store", Pragma: "no-cache", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" });
  next();
};

export const asyncH = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res, next).catch(next); };
