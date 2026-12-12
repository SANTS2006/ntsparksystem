import { Router } from "express";
import multer from "multer";
import argon2 from "argon2";
import { z } from "zod";
import { prisma } from "../db.js";
import { asyncH, limiter } from "../middleware/security.js";
import { spacesOf } from "../services/spaces.js";
import { processUpload } from "../services/uploadPipeline.js";
import { objectKey } from "../services/files.js";
import { store } from "../services/storage.js";
import { audit } from "../audit.js";
import { notifyUser } from "../services/authTokens.js";

/** /api/v1/account — the signed-in user's own profile. E-mail / phone changes go through /auth/contact/* (code-verified). */
export const accountRouter = Router();
const U = (r: any) => r.auth.userId as string;
const sendSpaces = async (req: any, res: any) => { const s = await spacesOf(U(req)); const ses = await prisma.session.findUnique({ where: { id: req.auth.sessionId }, select: { activeSpace: true } }); res.json({ ...s, active: ses?.activeSpace ?? null }); };
accountRouter.get("/spaces", asyncH(sendSpaces));
accountRouter.post("/switch", asyncH(async (req, res) => {
  const v = z.object({ space: z.literal("customer").optional(), slug: z.string().max(80).optional(), role: z.string().max(40).optional() }).parse(req.body);
  const s = await spacesOf(U(req)); let next: string | null = null;
  if (v.space === "customer" && s.customer) next = "customer";
  else if (v.slug && v.role && s.parks.some((p) => p.slug === v.slug && p.role === v.role)) next = `park:${v.slug}:${v.role}`;
  if (!next) return res.status(403).json({ error: "You do not hold that role" });
  await prisma.session.update({ where: { id: req.auth!.sessionId }, data: { activeSpace: next } });
  await audit("account.space.switched", { actorId: U(req), ip: req.ip, meta: { to: next } } as any);
  await sendSpaces(req, res);
}));
accountRouter.post("/customer/activate", asyncH(async (req, res) => { await prisma.user.update({ where: { id: U(req) }, data: { customerActive: true } }); await audit("account.customer.activated", { actorId: U(req), ip: req.ip }); await sendSpaces(req, res); }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1048576, files: 1, fields: 2 } });

accountRouter.patch("/", asyncH(async (req, res) => {
  const v = z.object({ fullName: z.string().trim().min(2).max(100) }).parse(req.body);
  await prisma.user.update({ where: { id: U(req) }, data: { fullName: v.fullName } });
  await audit("account.profile.updated", { actorId: U(req), ip: req.ip });
  res.json({ ok: true });
}));

accountRouter.post("/password", limiter(900_000, 8), asyncH(async (req, res) => {
  const v = z.object({ current: z.string().max(128).optional(), next: z.string().min(10).max(128) }).parse(req.body);
  const u = await prisma.user.findUnique({ where: { id: U(req) } });
  if (!u) return res.status(404).json({ error: "Not found" });
  if (u.passwordHash && !(v.current && (await argon2.verify(u.passwordHash, v.current)))) return res.status(400).json({ error: "Current password is incorrect" });
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await argon2.hash(v.next, { type: argon2.argon2id }), failedLogins: 0, lockedUntil: null } });
  await prisma.session.updateMany({ where: { userId: u.id, revokedAt: null, NOT: { id: req.auth!.sessionId } }, data: { revokedAt: new Date() } }); // other devices signed out
  notifyUser(u, "Your password was changed", "Your account password was just changed. If this was not you, reset it immediately and contact support.").catch(() => null);
  await audit("account.password.changed", { actorId: u.id, ip: req.ip });
  res.json({ ok: true });
}));

accountRouter.post("/avatar", limiter(3_600_000, 20), upload.single("file"), asyncH(async (req, res) => {
  if (!req.file) return res.status(422).json({ error: "Choose an image" });
  if (!store.configured()) return res.status(503).json({ error: "File storage is not configured" });
  const c = await processUpload("AVATAR", req.file.buffer);
  if ("error" in c) return res.status(422).json({ error: c.error });
  const key = objectKey(null, "AVATAR", c.ext);
  await store.put(key, c.buf, c.mime);
  const f = await prisma.uploadedFile.create({ data: { tenantId: null, uploaderId: U(req), purpose: "AVATAR", key, mime: c.mime, size: c.size, sha256: c.sha256, scanStatus: c.scanStatus, isPublic: false, entityType: "USER", entityId: U(req) } });
  const me = await prisma.user.findUnique({ where: { id: U(req) }, select: { avatarFileId: true } });
  await prisma.user.update({ where: { id: U(req) }, data: { avatarFileId: f.id } });
  if (me?.avatarFileId) await prisma.uploadedFile.update({ where: { id: me.avatarFileId }, data: { status: "DELETED" } }).catch(() => null);
  res.json({ avatarUrl: `/api/v1/account/avatar?v=${f.id}` });
}));
accountRouter.get("/avatar", asyncH(async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: U(req) }, select: { avatarFileId: true } });
  const f = u?.avatarFileId ? await prisma.uploadedFile.findFirst({ where: { id: u.avatarFileId, status: "ACTIVE" } }) : null;
  if (!f) return res.status(404).end();
  res.set({ "Content-Type": f.mime, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" }).send(await store.get(f.key));
}));
accountRouter.delete("/avatar", asyncH(async (req, res) => {
  const u = await prisma.user.findUnique({ where: { id: U(req) }, select: { avatarFileId: true } });
  if (u?.avatarFileId) { await prisma.uploadedFile.update({ where: { id: u.avatarFileId }, data: { status: "DELETED" } }).catch(() => null); await prisma.user.update({ where: { id: U(req) }, data: { avatarFileId: null } }); }
  res.json({ ok: true });
}));
