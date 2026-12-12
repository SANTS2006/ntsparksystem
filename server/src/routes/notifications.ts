import { Router } from "express";
import { z } from "zod";
import { asyncH } from "../middleware/security.js";
import { requireAuth } from "../middleware/auth.js";
import { notificationApi as N } from "../services/notify.js";

/** /api/v1/notifications — the signed-in user's own inbox. */
export const notificationRouter = Router();
notificationRouter.use(requireAuth);
const U = (r: any) => r.auth.userId as string;
notificationRouter.get("/", asyncH(async (req, res) => { const q = z.object({ page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(100).default(20) }).parse(req.query); res.json(await N.list(U(req), q.page, q.size)); }));
notificationRouter.post("/read-all", asyncH(async (req, res) => { await N.readAll(U(req)); res.json({ ok: true }); }));
notificationRouter.get("/:id", asyncH(async (req, res) => { const n = await N.one(U(req), z.string().uuid().parse(req.params.id)); n ? res.json(n) : res.status(404).json({ error: "Not found" }); }));
notificationRouter.delete("/:id", asyncH(async (req, res) => { await N.remove(U(req), z.string().uuid().parse(req.params.id)); res.json({ ok: true }); }));
