import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma, withTenant } from "../db.js";
import { asyncH, limiter } from "../middleware/security.js";
import { requireAuth, can } from "../middleware/auth.js";
import { PURPOSES, objectKey, MAX_UPLOAD_BYTES } from "../services/files.js";
import { processUpload } from "../services/uploadPipeline.js";
import { store } from "../services/storage.js";
import { audit } from "../audit.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 6 } });
const notConfigured = (res: Response) => res.status(503).json({ error: "File storage is not configured" });

async function save(o: { tenantId: string | null; uploaderId: string | null; purpose: string; buf: Buffer; entityType?: string; entityId?: string | null }): Promise<{ id: string; mime: string; size: number } | { error: string; status: 422 | 503 }> {
  const c = await processUpload(o.purpose, o.buf);
  if ("error" in c) { if (c.infected) await audit("file.infected", { tenantId: o.tenantId ?? undefined, actorId: o.uploaderId ?? undefined, meta: { purpose: o.purpose, signature: c.infected } }); return c; }
  const key = objectKey(o.tenantId, o.purpose, c.ext);
  await store.put(key, c.buf, c.mime);
  const row = await prisma.uploadedFile.create({ data: { tenantId: o.tenantId, uploaderId: o.uploaderId, purpose: o.purpose, key, mime: c.mime, size: c.size, sha256: c.sha256, scanStatus: c.scanStatus, isPublic: PURPOSES[o.purpose].isPublic, entityType: o.entityType, entityId: o.entityId ?? null } });
  return { id: row.id, mime: c.mime, size: c.size };
}

async function redirectTo(res: Response, f: { key: string; mime: string; id: string }, inline: boolean) {
  const ext = f.key.split(".").pop();
  const url = await store.signedGet(f.key, { contentType: f.mime, inline: inline && f.mime.startsWith("image/"), filename: `${f.id}.${ext}` });
  res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" }).redirect(302, url);
}

// ── Public (unauthenticated) ──
export const publicFilesRouter = Router(); // mounted at /api/v1/files
publicFilesRouter.get("/public/:id", asyncH(async (req, res) => {
  if (!store.configured()) return notConfigured(res);
  const f = await prisma.uploadedFile.findFirst({ where: { id: z.string().uuid().parse(req.params.id), isPublic: true, status: "ACTIVE" } });
  if (!f) return res.status(404).json({ error: "Not found" });
  await redirectTo(res, f, true);
}));

// Contact-form attachment (step 1; the contact message later claims it). Small, rate-limited, content-sniffed.
export const contactUploadRouter = Router(); // mounted at /api/v1/contact/attachment
contactUploadRouter.post("/", limiter(3_600_000, 5), upload.single("file"), asyncH(async (req, res) => {
  if (!store.configured()) return notConfigured(res);
  if (!req.file) return res.status(422).json({ error: "No file" });
  const r = await save({ tenantId: null, uploaderId: null, purpose: "CONTACT_ATTACHMENT", buf: req.file.buffer, entityType: "CONTACT" });
  "error" in r ? res.status(r.status).json({ error: r.error }) : res.status(201).json({ attachmentId: r.id });
}));

// ── Park (authenticated, tenant from verified membership, permission depends on purpose) ──
export const parkFilesRouter = Router({ mergeParams: true }); // mounted at /api/v1/parks/:parkSlug/files
parkFilesRouter.use(requireAuth);

type Mem = Awaited<ReturnType<typeof prisma.membership.findMany>>[number];
async function membershipFor(req: Request, perm: string | null): Promise<{ m: Mem; status?: undefined } | { m?: undefined; status: 403 | 404 }> {
  const ms = await prisma.membership.findMany({ where: { userId: req.auth!.userId, status: "ACTIVE", tenant: { slug: String(req.params.parkSlug), status: "ACTIVE" } } });
  if (!ms.length) return { status: 404 as const };
  const m = perm ? ms.find((x) => can(x.role, perm)) : ms[0];
  return m ? { m } : { status: 403 as const };
}

async function entityInTenant(tenantId: string, type: string, id: string): Promise<boolean> {
  if (type === "TENANT") return id === tenantId;
  if (type === "VEHICLE") return !!(await prisma.vehicle.findFirst({ where: { id, tenantId }, select: { id: true } }));
  if (type === "USER") return !!(await prisma.membership.findFirst({ where: { userId: id, tenantId }, select: { id: true } }));
  if (type === "EXPENSE") return !!(await withTenant(tenantId, (tx) => tx.expense.findFirst({ where: { id, tenantId }, select: { id: true } })));
  return false;
}

parkFilesRouter.post("/", upload.single("file"), asyncH(async (req, res) => {
  if (!store.configured()) return notConfigured(res);
  const v = z.object({ purpose: z.string().refine((p) => p in PURPOSES && PURPOSES[p].perm !== null), entityId: z.string().uuid() }).parse(req.body);
  const p = PURPOSES[v.purpose];
  const a = await membershipFor(req, p.perm);
  if (!a.m) return res.status(a.status).json({ error: a.status === 404 ? "Not found" : "Forbidden" });
  if (!req.file) return res.status(422).json({ error: "No file" });
  if (!(await entityInTenant(a.m.tenantId, p.entity, v.entityId))) return res.status(422).json({ error: "Unknown target" }); // cannot attach to another park's records
  const r = await save({ tenantId: a.m.tenantId, uploaderId: req.auth!.userId, purpose: v.purpose, buf: req.file.buffer, entityType: p.entity, entityId: v.entityId });
  if ("error" in r) return res.status(r.status).json({ error: r.error });
  await audit("file.uploaded", { tenantId: a.m.tenantId, actorId: req.auth!.userId, resource: r.id, ip: req.ip, meta: { purpose: v.purpose, size: r.size } });
  res.status(201).json(r);
}));

parkFilesRouter.get("/", asyncH(async (req, res) => { // list files for a record
  const q = z.object({ purpose: z.string().refine((p) => p in PURPOSES), entityId: z.string().uuid() }).parse(req.query);
  const a = await membershipFor(req, PURPOSES[q.purpose].perm);
  if (!a.m) return res.status(a.status).json({ error: "Not found" });
  const rows = await prisma.uploadedFile.findMany({ where: { tenantId: a.m.tenantId, purpose: q.purpose, entityId: q.entityId, status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true, mime: true, size: true, createdAt: true, scanStatus: true } });
  res.json(rows);
}));

parkFilesRouter.get("/:id", asyncH(async (req, res) => {
  if (!store.configured()) return notConfigured(res);
  const f = await prisma.uploadedFile.findFirst({ where: { id: z.string().uuid().parse(req.params.id), status: "ACTIVE" } });
  const a = f?.tenantId ? await membershipFor(req, PURPOSES[f.purpose]?.perm ?? "staff.manage") : null;
  if (!f || !a || !a.m || a.m.tenantId !== f.tenantId) return res.status(404).json({ error: "Not found" }); // never reveals other parks' files
  const inline = req.query.inline === "1" && f.mime.startsWith("image/"); // thumbnails; documents are always downloads (and audited)
  if (!inline) await audit("file.downloaded", { tenantId: f.tenantId!, actorId: req.auth!.userId, resource: f.id, ip: req.ip });
  await redirectTo(res, f, inline);
}));

parkFilesRouter.delete("/:id", asyncH(async (req, res) => { // soft-delete: record kept, object removed from service
  const f = await prisma.uploadedFile.findFirst({ where: { id: z.string().uuid().parse(req.params.id), status: "ACTIVE" } });
  const a = f?.tenantId ? await membershipFor(req, PURPOSES[f.purpose]?.perm ?? "staff.manage") : null;
  if (!f || !a || !a.m || a.m.tenantId !== f.tenantId) return res.status(404).json({ error: "Not found" });
  await prisma.uploadedFile.update({ where: { id: f.id }, data: { status: "DELETED" } });
  await store.remove(f.key).catch(() => null);
  await audit("file.deleted", { tenantId: f.tenantId!, actorId: req.auth!.userId, resource: f.id, ip: req.ip });
  res.json({ ok: true });
}));

export async function cleanupOrphanContactFiles(): Promise<number> {
  const old = await prisma.uploadedFile.findMany({ where: { purpose: "CONTACT_ATTACHMENT", entityId: null, status: "ACTIVE", createdAt: { lt: new Date(Date.now() - 86_400_000) } }, take: 50 });
  for (const f of old) { await store.remove(f.key).catch(() => null); await prisma.uploadedFile.update({ where: { id: f.id }, data: { status: "DELETED" } }); }
  return old.length;
}
