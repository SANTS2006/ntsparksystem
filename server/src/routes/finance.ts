import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../db.js";
import { asyncH } from "../middleware/security.js";
import { requireAuth, requirePerm } from "../middleware/auth.js";
import { audit } from "../audit.js";

/** Mounted at /api/v1/parks/:parkSlug/expenses. Expenses are append-only; corrections are reversal rows. */
export const expenseRouter = Router({ mergeParams: true });
expenseRouter.use(requireAuth, requirePerm("expense.manage"));
const T = (r: any): string => r.tenantId, U = (r: any): string => r.auth.userId;
const ser = (e: any) => ({ ...e, amountMinor: e.amountMinor.toString() });

expenseRouter.post("/", asyncH(async (req, res) => {
  const v = z.object({ category: z.string().trim().min(2).max(40), description: z.string().trim().min(2).max(300), amountMinor: z.coerce.bigint().refine((x) => x > 0n, "Must be positive"), incurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), vehicleId: z.string().uuid().optional() }).parse(req.body);
  const e = await withTenant(T(req), async (tx) => {
    if (v.vehicleId && !(await tx.vehicle.findFirst({ where: { id: v.vehicleId, tenantId: T(req) } }))) return null;
    const row = await tx.expense.create({ data: { tenantId: T(req), category: v.category, description: v.description, amountMinor: v.amountMinor, currency: "SLE", incurredOn: new Date(v.incurredOn), vehicleId: v.vehicleId, recordedBy: U(req) } });
    await tx.ledgerEntry.create({ data: { tenantId: T(req), reference: `EXP-${row.id}`, kind: "EXPENSE", amountMinor: -row.amountMinor, currency: row.currency } });
    return row;
  });
  if (!e) return res.status(422).json({ error: "Unknown vehicle" });
  await audit("expense.recorded", { tenantId: T(req), actorId: U(req), resource: e.id, ip: req.ip });
  res.status(201).json(ser(e));
}));

expenseRouter.get("/", asyncH(async (req, res) => res.json((await withTenant(T(req), (tx) => tx.expense.findMany({ where: { tenantId: T(req) }, orderBy: { incurredOn: "desc" }, take: 200 }))).map(ser))));

expenseRouter.post("/:id/reverse", asyncH(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
  const r = await withTenant(T(req), async (tx) => {
    const o = await tx.expense.findFirst({ where: { id: z.string().uuid().parse(req.params.id), tenantId: T(req), reversesId: null } });
    if (!o) return null;
    const rev = await tx.expense.create({ data: { tenantId: T(req), category: o.category, description: `REVERSAL: ${reason}`, amountMinor: -o.amountMinor, currency: o.currency, incurredOn: o.incurredOn, vehicleId: o.vehicleId, recordedBy: U(req), reversesId: o.id } }).catch(() => "DUP" as const); // unique reversesId → only once
    if (rev === "DUP") return rev;
    await tx.ledgerEntry.create({ data: { tenantId: T(req), reference: `EXPREV-${rev.id}`, kind: "REVERSAL", amountMinor: o.amountMinor, currency: o.currency } });
    return rev;
  });
  if (r === null) return res.status(404).json({ error: "Expense not found" });
  if (r === "DUP") return res.status(409).json({ error: "Already reversed" });
  await audit("expense.reversed", { tenantId: T(req), actorId: U(req), resource: String(req.params.id), ip: req.ip });
  res.status(201).json(ser(r));
}));
