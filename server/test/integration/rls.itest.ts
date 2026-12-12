// Live-database test: run with `npm run test:db` (needs DATABASE_URL = non-owner app role, DIRECT_URL = owner). Creates and removes its own rows.
import { describe, it, expect, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { prisma, withTenant } from "../../src/db.js";

const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL }); // owner/admin connection: setup + cleanup only
const tag = "rlstest-" + Date.now();
let a = "", b = "";
afterAll(async () => {
  for (const t of [a, b]) if (t) { await owner.$executeRawUnsafe(`DELETE FROM "LedgerEntry" WHERE "tenantId"='${t}'`); await owner.$executeRawUnsafe(`DELETE FROM "Location" WHERE "tenantId"='${t}'`); }
  await owner.tenant.deleteMany({ where: { slug: { startsWith: tag } } });
  await owner.$disconnect(); await prisma.$disconnect();
});

describe("row-level security on the real database", () => {
  it("runtime connection is a non-bypass role", async () => {
    const [r] = await prisma.$queryRaw<{ u: string; bypass: boolean; su: boolean }[]>`SELECT current_user AS u, r.rolbypassrls AS bypass, r.rolsuper AS su FROM pg_roles r WHERE r.rolname=current_user`;
    expect(r.bypass).toBe(false); expect(r.su).toBe(false);
  });
  it("tenants only see their own rows; no context sees nothing; cross-tenant writes are rejected", async () => {
    a = (await owner.tenant.create({ data: { slug: tag + "-a", name: "A" } })).id; b = (await owner.tenant.create({ data: { slug: tag + "-b", name: "B" } })).id;
    const L = (t: string, ref: string) => withTenant(t, (tx) => tx.ledgerEntry.create({ data: { tenantId: t, reference: ref, kind: "ADJUSTMENT", amountMinor: 1n, currency: "SLE" } }));
    await L(a, tag + "-A1"); await L(b, tag + "-B1");
    const seen = (t: string) => withTenant(t, (tx) => tx.ledgerEntry.findMany({ where: { reference: { startsWith: tag } } })).then((r) => r.map((x) => x.reference));
    expect(await seen(a)).toEqual([tag + "-A1"]); expect(await seen(b)).toEqual([tag + "-B1"]);
    expect(await prisma.ledgerEntry.count({ where: { reference: { startsWith: tag } } })).toBe(0); // no tenant context: denied, not leaked
    await expect(withTenant(b, (tx) => tx.location.create({ data: { tenantId: a, name: "Injected" } }))).rejects.toThrow(); // WITH CHECK
  });
  it("the ledger is append-only for the app role", async () => {
    const e = await withTenant(a, (tx) => tx.ledgerEntry.create({ data: { tenantId: a, reference: tag + "-L1", kind: "ADJUSTMENT", amountMinor: 100n, currency: "SLE" } }));
    await expect(withTenant(a, (tx) => tx.ledgerEntry.update({ where: { id: e.id }, data: { amountMinor: 1n } }))).rejects.toThrow();
    await expect(withTenant(a, (tx) => tx.ledgerEntry.delete({ where: { id: e.id } }))).rejects.toThrow();
  });
});
