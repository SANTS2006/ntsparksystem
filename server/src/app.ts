import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { ZodError } from "zod";
import { config, isProd } from "./config.js";
import { limiter, originCheck } from "./middleware/security.js";
import { authRouter } from "./routes/auth.js";
import { publicRouter } from "./routes/public.js";
import { parkRouter } from "./routes/park.js";
import { bookingRouter } from "./routes/bookings.js";
import { ticketRouter, redeemRouter } from "./routes/tickets.js";
import { paymentRouter, monimeWebhook } from "./routes/payments.js";
import { posRouter } from "./routes/pos.js";
import { manifestRouter, clearanceRouter } from "./routes/manifest.js";
import { reportsRouter } from "./routes/reports.js";
import { expenseRouter } from "./routes/finance.js";
import { staffRouter } from "./routes/staff.js";
import { legalRouter, contactRouter } from "./routes/content.js";
import { publicFilesRouter, contactUploadRouter, parkFilesRouter } from "./routes/files.js";
import { fleetRouter } from "./routes/fleet.js";
import { reconciliationRouter } from "./routes/reconciliation.js";
import { brandingRouter, publicParkRouter } from "./routes/branding.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { searchRouter } from "./routes/search.js";
import { notificationRouter } from "./routes/notifications.js";
import { feedbackRouter, parkFeedbackRouter } from "./routes/feedback.js";
import { accountRouter } from "./routes/account.js";
import { googleRouter, googleEnabled } from "./routes/googleAuth.js";
import path from "node:path";
import { requireAuth } from "./middleware/auth.js";
import fs from "node:fs";
import { platformAdminRouter } from "./routes/platformAdmin.js";

export function buildApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:", "blob:", "https:"], fontSrc: ["'self'", "data:"], connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"], ...(isProd ? { upgradeInsecureRequests: [] } : {}) } },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" }, crossOriginOpenerPolicy: { policy: "same-origin" }, crossOriginResourcePolicy: { policy: "same-origin" },
    hsts: isProd ? { maxAge: 63072000, includeSubDomains: true, preload: true } : false, frameguard: { action: "deny" },
  }));
  app.use((_req, res, next) => { res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()"); next(); });
  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  if (isProd) app.use((req, res, next) => (req.secure || req.path === "/healthz" ? next() : res.redirect(308, `${config.APP_ORIGIN}${req.originalUrl}`)));
  app.use(cors({ origin: [config.APP_ORIGIN], credentials: true }));
  // NOTE: /api/v1/webhooks/monime must be mounted BEFORE express.json() with express.raw() so the HMAC is computed over raw bytes.
  app.post("/api/v1/webhooks/monime", express.raw({ type: "*/*", limit: "256kb" }), monimeWebhook);
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(limiter(60_000, 300));
  app.use(originCheck);

  app.get("/api/v1/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/v1/notifications", notificationRouter);
  app.use("/api/v1/feedback", feedbackRouter);
  app.use("/api/v1/account", requireAuth, accountRouter);
  app.use("/api/v1/parks/:parkSlug/feedback", parkFeedbackRouter);
  app.use("/api/v1/auth/google", googleRouter);
  app.get("/api/v1/auth/providers", (_req, res) => res.json({ google: googleEnabled() }));
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/public/legal", legalRouter);
  app.use("/api/v1/public", publicRouter);
  app.use("/api/v1/contact/attachment", contactUploadRouter);
  app.use("/api/v1/contact", contactRouter);
  app.use("/api/v1/files", publicFilesRouter);
  app.use("/api/v1/parks/:parkSlug/files", parkFilesRouter);
  app.use("/api/v1/parks/:parkSlug", parkRouter);
  app.use("/api/v1/parks/:parkSlug/pos", posRouter);
  app.use("/api/v1/parks/:parkSlug/reports", reportsRouter);
  app.use("/api/v1/parks/:parkSlug/staff", staffRouter);
  app.use("/api/v1/parks/:parkSlug/fleet", fleetRouter);
  app.use("/api/v1/parks/:parkSlug/branding", brandingRouter);
  app.use("/api/v1/parks/:parkSlug/reconciliation", reconciliationRouter);
  app.use("/api/v1/parks/:parkSlug/dashboard", dashboardRouter);
  app.use("/api/v1/parks/:parkSlug/search", searchRouter);
  app.use("/api/v1/public/parks", publicParkRouter);
  app.use("/api/v1/parks/:parkSlug/expenses", expenseRouter);
  app.use("/api/v1/parks/:parkSlug/trips", manifestRouter);
  app.use("/api/v1/parks/:parkSlug", clearanceRouter);
  app.use("/api/v1/tickets", ticketRouter);
  app.use("/api/v1/parks/:parkSlug", redeemRouter);
  app.use("/api/v1/payments", paymentRouter);
  app.use("/api/v1/bookings", bookingRouter);
  app.use("/api/v1/platform-admin", platformAdminRouter);

  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
  // Frontend: the built SPA is served by this same server (same origin → no CORS, cookies stay first-party).
  const dist = path.resolve(process.cwd(), config.WEB_DIST);
  if (fs.existsSync(path.join(dist, "index.html"))) {
    app.use("/assets", express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y", index: false }));
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get("*", (_req, res) => { res.setHeader("Cache-Control", "no-store"); res.sendFile(path.join(dist, "index.html")); });
  }
  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.code === "LIMIT_FILE_SIZE" || err?.code === "LIMIT_UNEXPECTED_FILE" || err?.name === "MulterError") return res.status(413).json({ error: "Upload rejected (size or format)" });
    if (err instanceof ZodError) return res.status(422).json({ error: "Validation failed", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    console.error(err?.message ?? err); // never log bodies
    res.status(500).json({ error: "Internal error" });
  });
  return app;
}
