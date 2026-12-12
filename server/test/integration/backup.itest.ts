// Live database: backup → verify → restore into a throw-away schema, with an in-memory target. Needs BACKUP_ENCRYPTION_KEY (a random one is used if unset).
import { describe, it, expect, afterAll } from "vitest";
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { prisma, withTenant } from "../../src/db.js";
import { setBackupTarget, runBackup, verifyBackup, restoreBackup, type BackupTarget } from "../../src/services/backup.js";

process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const objs = new Map<string, Buffer>();
const mem: BackupTarget = {
  configured: () => true,
  put: async (k, b) => { objs.set(k, Buffer.isBuffer(b) ? b : Buffer.concat(await (async () => { const o: Buffer[] = []; for await (const c of b as Readable) o.push(Buffer.from(c)); return o; })())); },
  get: async (k) => { const b = objs.get(k); if (!b) throw new Error("missing"); return Readable.from([b]) as unknown as AsyncIterable<Buffer>; },
  exists: async (k) => objs.has(k), remove: async (k) => void objs.delete(k), list: async (p) => [...objs.keys()].filter((k) => k.startsWith(p)),
};
setBackupTarget(mem);
const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const tag = "bkptest-" + Date.now(), schema = "restore_" + Date.now(), BIG = 9007199254740993n; // > 2^53: breaks if money ever passes through a JS number
let tenant = "";
afterAll(async () => {
  await owner.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  if (tenant) { await owner.$executeRawUnsafe(`DELETE FROM "LedgerEntry" WHERE "tenantId"='${tenant}'`); await owner.tenant.deleteMany({ where: { id: tenant } }); }
  await owner.backupRun.deleteMany({ where: { key: { startsWith: "backups/" }, createdBy: null, kind: "MANUAL" } });
  await owner.$disconnect(); await prisma.$disconnect();
});

describe("backup and restore on the real database", () => {
  it("backs up, verifies, detects tampering, and restores exactly (incl. bigint money) into an empty schema", async () => {
    tenant = (await owner.tenant.create({ data: { slug: tag, name: "Backup Test Park" } })).id;
    await withTenant(tenant, (tx) => tx.ledgerEntry.create({ data: { tenantId: tenant, reference: tag + "-L", kind: "ADJUSTMENT", amountMinor: BIG, currency: "SLE" } }));
    const r = await runBackup("MANUAL", null); expect(r.error).toBeUndefined(); expect(r.ok).toBe(true);
    const key = [...objs.keys()].find((k) => k.endsWith(".enc"))!;
    expect(objs.get(key)!.includes(tag)).toBe(false); // nothing readable in the stored object
    expect((await verifyBackup(key)).ok).toBe(true);
    const bad = Buffer.from(objs.get(key)!); bad[bad.length - 40] ^= 1; objs.set(key + ".bad", bad); objs.set(key + ".bad.manifest.json", objs.get(key + ".manifest.json")!);
    expect((await verifyBackup(key + ".bad")).ok).toBe(false);

    // empty clone of every table's structure in a scratch schema, then restore into it
    await owner.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    const ts = await owner.$queryRawUnsafe<{ t: string }[]>(`SELECT table_name t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name<>'_prisma_migrations'`);
    for (const { t } of ts) await owner.$executeRawUnsafe(`CREATE TABLE "${schema}"."${t}" (LIKE public."${t}" INCLUDING DEFAULTS)`);
    const res = await restoreBackup(key, { schema });
    expect(res.rows).toBeGreaterThan(0);
    const got = await owner.$queryRawUnsafe<{ a: string }[]>(`SELECT "amountMinor"::text a FROM "${schema}"."LedgerEntry" WHERE reference='${tag}-L'`);
    expect(got[0].a).toBe(BIG.toString());
    const n = await owner.$queryRawUnsafe<{ a: number }[]>(`SELECT count(*)::int a FROM "${schema}"."Tenant" WHERE id='${tenant}'`); expect(n[0].a).toBe(1);
    await expect(restoreBackup(key, { schema })).rejects.toThrow(/not empty/); // never overwrites existing data
  });
});
