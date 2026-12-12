import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma, withTenant } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { rangeFor, tzOf } from "../services/branding.js";
import { parseStatement, matchStatement } from "../services/reconcile.js";
import { settleCheckout } from "./payments.js";
import { monimeConfigured } from "../services/monime.js";

/** Mounted at /api/v1/parks/:parkSlug/reconciliation — ledger/payment integrity checks + provider statement matching. */
export const reconciliationRouter = Router({ mergeParams: true });
reconciliationRouter.use(requireAuth, requirePerm("reconcile.manage"));
const T = (r: any): string => r.tenantId, U = (r: any): string => r.auth.userId;
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1, fields: 6 } });
type F = { type: string; severity: "HIGH" | "MEDIUM" | "LOW"; ref: string; detail: string; amountMinor: string | null; paymentId?: string };

/** Live integrity checks over a park-local date range. Read-only: findings are for humans to resolve; nothing is auto-corrected. */
reconciliationRouter.get("/checks", asyncH(async (req, res) => {
  const q = z.object({ from: dateStr.optional(), to: dateStr.optional() }).parse(req.query), t = T(req);
  const p = rangeFor(await tzOf(t), q.from, q.to), now = Date.now();
  const out = await withTenant(t, async (tx) => {
    const f: F[] = [];
    const run = async (type: string, severity: F["severity"], detail: string, sql: Prisma.Sql) => { for (const r of await tx.$queryRaw<{ ref: string; amount: string | null; pid: string | null }[]>(sql)) f.push({ type, severity, ref: r.ref, detail, amountMinor: r.amount, paymentId: r.pid ?? undefined }); };
    await run("PAID_NOT_CONFIRMED", "HIGH", "Payment succeeded but the booking is not confirmed (seats may have expired): refund or fix manually", Prisma.sql`SELECT b.reference AS ref, p."amountMinor"::text AS amount, p.id::text AS pid FROM "Payment" p JOIN "Booking" b ON b.id=p."bookingId" AND b."tenantId"=p."tenantId" WHERE p."tenantId"=${t}::uuid AND p.status='SUCCESSFUL' AND b.status<>'CONFIRMED' AND p."createdAt">=${p.from} AND p."createdAt"<${p.to} LIMIT 200`);
    await run("CONFIRMED_NOT_PAID", "HIGH", "Booking is confirmed but has no successful payment", Prisma.sql`SELECT b.reference AS ref, b."totalMinor"::text AS amount, NULL AS pid FROM "Booking" b WHERE b."tenantId"=${t}::uuid AND b.status='CONFIRMED' AND b."totalMinor">0 AND b."createdAt">=${p.from} AND b."createdAt"<${p.to} AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."bookingId"=b.id AND p."tenantId"=b."tenantId" AND p.status IN ('SUCCESSFUL','REFUNDED')) LIMIT 200`);
    await run("MISSING_LEDGER_ENTRY", "HIGH", "Successful payment has no SALE ledger entry", Prisma.sql`SELECT b.reference AS ref, p."amountMinor"::text AS amount, p.id::text AS pid FROM "Payment" p JOIN "Booking" b ON b.id=p."bookingId" AND b."tenantId"=p."tenantId" WHERE p."tenantId"=${t}::uuid AND p.status IN ('SUCCESSFUL','REFUNDED') AND p."createdAt">=${p.from} AND p."createdAt"<${p.to} AND NOT EXISTS (SELECT 1 FROM "LedgerEntry" l WHERE l."tenantId"=p."tenantId" AND l.reference='SALE-'||p.id::text) LIMIT 200`);
    await run("LEDGER_AMOUNT_MISMATCH", "HIGH", "Ledger SALE amount differs from the payment amount", Prisma.sql`SELECT b.reference AS ref, p."amountMinor"::text AS amount, p.id::text AS pid FROM "Payment" p JOIN "Booking" b ON b.id=p."bookingId" AND b."tenantId"=p."tenantId" JOIN "LedgerEntry" l ON l."tenantId"=p."tenantId" AND l.reference='SALE-'||p.id::text WHERE p."tenantId"=${t}::uuid AND p."createdAt">=${p.from} AND p."createdAt"<${p.to} AND l."amountMinor"<>p."amountMinor" LIMIT 200`);
    await run("STUCK_PAYMENT", "MEDIUM", "Online payment still pending after 30+ minutes: re-check with the provider", Prisma.sql`SELECT b.reference AS ref, p."amountMinor"::text AS amount, p.id::text AS pid FROM "Payment" p JOIN "Booking" b ON b.id=p."bookingId" AND b."tenantId"=p."tenantId" WHERE p."tenantId"=${t}::uuid AND p.method='MONIME' AND p.status IN ('PENDING','PROCESSING') AND p."createdAt"<${new Date(now - 30 * 60_000)} AND p."createdAt">${new Date(now - 7 * 86_400_000)} LIMIT 200`);
    await run("REFUND_AWAITING_PAYOUT", "MEDIUM", "Provider refund pending for more than 3 days", Prisma.sql`SELECT r.reference AS ref, r."amountMinor"::text AS amount, r."paymentId"::text AS pid FROM "Refund" r WHERE r."tenantId"=${t}::uuid AND r.status='PENDING_PROVIDER' AND r."createdAt"<${new Date(now - 3 * 86_400_000)} LIMIT 200`);
    await run("SHIFT_DISCREPANCY", "MEDIUM", "Cashier shift closed with a cash discrepancy awaiting review", Prisma.sql`SELECT s.id::text AS ref, s."discrepancyMinor"::text AS amount, NULL AS pid FROM "CashierShift" s WHERE s."tenantId"=${t}::uuid AND s.status='NEEDS_REVIEW' AND s."openedAt">=${p.from} AND s."openedAt"<${p.to} LIMIT 200`);
    return f;
  });
  res.json({ range: p.label, clean: out.length === 0, counts: out.reduce<Record<string, number>>((a, x) => ((a[x.type] = (a[x.type] ?? 0) + 1), a), {}), findings: out });
}));

/** Ask the provider about a stuck payment and settle it through the same verified path as the webhook (idempotent). */
reconciliationRouter.post("/payments/:id/recheck", asyncH(async (req, res) => {
  if (!monimeConfigured()) return res.status(503).json({ error: "Payment provider is not configured" });
  const id = z.string().uuid().parse(req.params.id), t = T(req);
  const p = await withTenant(t, (tx) => tx.payment.findFirst({ where: { id, tenantId: t, method: "MONIME", status: { in: ["PENDING", "PROCESSING"] } } }));
  if (!p?.providerRef) return res.status(404).json({ error: "No pending online payment with a provider session" });
  await settleCheckout(p.providerRef, req.ip);
  const after = await withTenant(t, (tx) => tx.payment.findFirst({ where: { id, tenantId: t }, select: { status: true } }));
  await audit("reconciliation.recheck", { tenantId: t, actorId: U(req), resource: id, ip: req.ip, meta: { status: after?.status } });
  res.json({ status: after?.status });
}));

/** Upload a provider statement (CSV). Creates a run; every discrepancy becomes an OPEN item to resolve. */
reconciliationRouter.post("/statements", upload.single("file"), asyncH(async (req, res) => {
  const v = z.object({ from: dateStr, to: dateStr, amountUnit: z.enum(["major", "minor"]).default("major") }).parse(req.body), t = T(req);
  if (!req.file) return res.status(422).json({ error: "No file" });
  const text = req.file.buffer.toString("utf8");
  if (text.includes("\0")) return res.status(422).json({ error: "Not a CSV text file" });
  const { rows, errors } = parseStatement(text, v.amountUnit);
  if (errors.length && rows.length === 0) return res.status(422).json({ error: errors[0], errors });
  const p = rangeFor(await tzOf(t), v.from, v.to);
  const run = await withTenant(t, async (tx) => {
    const pays = await tx.payment.findMany({ where: { tenantId: t, method: "MONIME", createdAt: { gte: p.from, lt: p.to } }, include: { booking: { select: { reference: true } } } });
    const { findings, matched } = matchStatement(rows, pays.map((x) => ({ id: x.id, providerRef: x.providerRef, bookingRef: x.booking.reference, amountMinor: x.amountMinor, status: x.status })));
    const r = await tx.reconciliationRun.create({ data: { tenantId: t, periodFrom: p.from, periodTo: p.to, label: p.label, rowCount: rows.length, matchedCount: matched, findingCount: findings.length, parseErrors: errors.length, createdBy: U(req) } });
    if (findings.length) await tx.reconciliationItem.createMany({ data: findings.slice(0, 2000).map((f) => ({ runId: r.id, tenantId: t, type: f.type, ref: f.ref, providerAmountMinor: f.providerAmountMinor, platformAmountMinor: f.platformAmountMinor, paymentId: f.paymentId, detail: f.detail })) });
    return r;
  });
  await audit("reconciliation.statement", { tenantId: t, actorId: U(req), resource: run.id, ip: req.ip, meta: { rows: rows.length, findings: run.findingCount } });
  res.status(201).json({ id: run.id, rows: rows.length, matched: run.matchedCount, findings: run.findingCount, skippedLines: errors });
}));

reconciliationRouter.get("/runs", asyncH(async (req, res) => {
  res.json(await withTenant(T(req), (tx) => tx.reconciliationRun.findMany({ where: { tenantId: T(req) }, orderBy: { createdAt: "desc" }, take: 50 })));
}));
reconciliationRouter.get("/runs/:id", asyncH(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const out = await withTenant(T(req), async (tx) => { const run = await tx.reconciliationRun.findFirst({ where: { id, tenantId: T(req) } }); return run ? { run, items: await tx.reconciliationItem.findMany({ where: { runId: id, tenantId: T(req) }, orderBy: [{ resolution: "asc" }, { type: "asc" }], take: 2000 }) } : null; });
  if (!out) return res.status(404).json({ error: "Not found" });
  res.json({ run: out.run, items: out.items.map((i) => ({ ...i, providerAmountMinor: i.providerAmountMinor?.toString() ?? null, platformAmountMinor: i.platformAmountMinor?.toString() ?? null })) });
}));
reconciliationRouter.post("/items/:id/resolve", asyncH(async (req, res) => {
  const v = z.object({ resolution: z.enum(["RESOLVED", "IGNORED"]), note: z.string().trim().min(3).max(500) }).parse(req.body);
  const id = z.string().uuid().parse(req.params.id);
  const done = await withTenant(T(req), (tx) => tx.reconciliationItem.updateMany({ where: { id, tenantId: T(req), resolution: "OPEN" }, data: { resolution: v.resolution, note: v.note, resolvedBy: U(req), resolvedAt: new Date() } })); // once only: closed items are not rewritten
  if (done.count !== 1) return res.status(409).json({ error: "Already resolved or not found" });
  await audit("reconciliation.item." + v.resolution.toLowerCase(), { tenantId: T(req), actorId: U(req), resource: id, ip: req.ip });
  res.json({ ok: true });
}));
