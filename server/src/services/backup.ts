import { PrismaClient } from "@prisma/client";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { Readable, type Transform } from "node:stream";
import { createGzip, createGunzip } from "node:zlib";
import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { store } from "./storage.js";
import { encryptStream, decryptStream, parseKey, tee, sha256Hasher } from "./backupCrypto.js";

/** Backups go to Cloudflare R2 (S3-compatible), independent of the Neon account that holds the data. */
export interface BackupTarget {
  configured(): boolean;
  put(key: string, body: Readable | Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<AsyncIterable<Buffer>>;
  exists(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}
class R2Target implements BackupTarget {
  private c?: S3Client;
  configured() { return !!(process.env.R2_ENDPOINT && process.env.R2_BUCKET && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY); }
  private client() { return (this.c ??= new S3Client({ region: "auto", endpoint: process.env.R2_ENDPOINT, credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID!, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY! } })); }
  async put(key: string, body: Readable | Buffer, contentType: string) {
    if (Buffer.isBuffer(body)) await this.client().send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key, Body: body, ContentType: contentType }));
    else await new Upload({ client: this.client(), params: { Bucket: process.env.R2_BUCKET, Key: key, Body: body, ContentType: contentType }, queueSize: 2, partSize: 8 * 1024 * 1024 }).done();
  }
  async get(key: string) { const r = await this.client().send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key })); return r.Body as unknown as AsyncIterable<Buffer>; }
  async exists(key: string) { try { await this.client().send(new HeadObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key })); return true; } catch { return false; } }
  async remove(key: string) { await this.client().send(new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key })); }
  async list(prefix: string) { const out: string[] = []; let t: string | undefined; do { const r = await this.client().send(new ListObjectsV2Command({ Bucket: process.env.R2_BUCKET, Prefix: prefix, ContinuationToken: t })); r.Contents?.forEach((o) => o.Key && out.push(o.Key)); t = r.NextContinuationToken; } while (t); return out; }
}
export let target: BackupTarget = new R2Target();
export const setBackupTarget = (t: BackupTarget) => { target = t; };
export const backupConfigured = () => target.configured() && !!parseKey(process.env.BACKUP_ENCRYPTION_KEY);

/** Backups read EVERY tenant's rows, so they use the owner connection (BYPASSRLS), never the app role. */
const adminDb = () => new PrismaClient({ datasourceUrl: process.env.BACKUP_DATABASE_URL || process.env.DIRECT_URL });
/** .pipe() does not forward source errors: without this a failure upstream (bad tag, DB error) would hang or go unhandled. */
const pipeSafe = (src: Readable, dst: Transform) => { src.on("error", (e) => dst.destroy(e)); return src.pipe(dst); };
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
const EXCLUDE = new Set(["_prisma_migrations"]);

async function tablesOf(db: PrismaClient, schema = "public") {
  const rows = await db.$queryRawUnsafe<{ t: string }[]>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema=$1 AND table_type='BASE TABLE' ORDER BY 1`, schema);
  return rows.map((r) => r.t).filter((t) => !EXCLUDE.has(t));
}
async function pkOrders(db: PrismaClient, schema: string): Promise<Map<string, string>> {
  const r = await db.$queryRawUnsafe<{ t: string; cols: string[] }[]>(`SELECT c.relname AS t, array_agg(a.attname ORDER BY array_position(i.indkey::int2[], a.attnum)) AS cols FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey) WHERE i.indisprimary AND n.nspname=$1 GROUP BY c.relname`, schema);
  return new Map(r.map((x) => [x.t, x.cols.map(q).join(",")]));
}

export type Manifest = { version: 1; id: string; createdAt: string; tables: Record<string, number>; rows: number; files: { total: number; copied: number }; sha256: string; bytes: number; key: string };
const BATCH = 2000;

/** One consistent snapshot (REPEATABLE READ) of every table as NDJSON lines "Table<TAB>row-json". Rows stay TEXT end to end, so bigint money never passes through a JS number. */
async function* snapshot(db: PrismaClient, counts: Record<string, number>, schema = "public"): AsyncGenerator<Buffer> {
  const tables = await tablesOf(db, schema), pks = await pkOrders(db, schema);
  const chunks: Buffer[] = [];
  const run = db.$transaction(async (tx) => {
    for (const t of tables) {
      const order = pks.get(t) ?? "ctid"; counts[t] = 0;
      for (let off = 0; ; off += BATCH) {
        const rows = await tx.$queryRawUnsafe<{ j: string }[]>(`SELECT row_to_json(x)::text AS j FROM ${q(schema)}.${q(t)} x ORDER BY ${order} LIMIT ${BATCH} OFFSET ${off}`);
        if (!rows.length) break;
        counts[t] += rows.length; chunks.push(Buffer.from(rows.map((r) => `${t}\t${r.j}\n`).join("")));
        if (rows.length < BATCH) break;
      }
    }
  }, { isolationLevel: "RepeatableRead", timeout: 30 * 60_000, maxWait: 60_000 });
  // The transaction callback fills `chunks`; drain them after it completes (backups are small relative to memory; swap for a cursor if a DB grows to many GB).
  await run;
  for (const c of chunks) yield c;
}

async function copyFiles(): Promise<{ total: number; copied: number }> {
  if (!store.configured()) return { total: 0, copied: 0 };
  const rows = await prisma.uploadedFile.findMany({ where: { status: "ACTIVE" }, select: { key: true, mime: true }, take: 5000 });
  let copied = 0;
  for (const f of rows) {
    if (copied >= 500) break; // keep one run bounded; the rest follows on the next run
    const k = `files/${f.key}`; if (await target.exists(k)) continue;
    await target.put(k, await store.get(f.key), f.mime); copied++; // object keys are immutable (uuid names), so existence means identical
  }
  return { total: rows.length, copied };
}

export async function runBackup(kind: "MANUAL" | "SCHEDULED", createdBy: string | null): Promise<{ id: string; ok: boolean; error?: string }> {
  const key = parseKey(process.env.BACKUP_ENCRYPTION_KEY);
  if (!backupConfigured() || !key) return { id: "", ok: false, error: "Backups are not configured (R2 credentials / BACKUP_ENCRYPTION_KEY)" };
  const running = await prisma.backupRun.findFirst({ where: { status: "RUNNING", startedAt: { gt: new Date(Date.now() - 2 * 3600_000) } } });
  if (running) return { id: running.id, ok: false, error: "A backup is already running" };
  const id = randomUUID(), startedAt = new Date(), d = startedAt.toISOString();
  const objKey = `backups/${d.slice(0, 4)}/${d.slice(5, 7)}/${d.replace(/[:.]/g, "-")}-${id.slice(0, 8)}.ndjson.gz.enc`;
  try { await prisma.backupRun.create({ data: { id, kind, status: "RUNNING", key: objKey, createdBy, startedAt } }); }
  catch { return { id, ok: false, error: "A backup is already running" }; } // partial unique index: one RUNNING row
  const db = adminDb();
  try {
    const counts: Record<string, number> = {}, h = sha256Hasher();
    const header = Buffer.from(JSON.stringify({ v: 1, id, createdAt: d }) + "\n");
    async function* plain() { yield header; yield* snapshot(db, counts); }
    const body = Readable.from(tee(encryptStream(pipeSafe(Readable.from(plain()), createGzip()), key), h.update));
    await target.put(objKey, body, "application/octet-stream");
    const files = await copyFiles();
    const { sha256, bytes } = h.digest(), rows = Object.values(counts).reduce((a, b) => a + b, 0);
    const manifest: Manifest = { version: 1, id, createdAt: d, tables: counts, rows, files, sha256, bytes, key: objKey };
    await target.put(objKey + ".manifest.json", Buffer.from(JSON.stringify(manifest)), "application/json");
    await prisma.backupRun.update({ where: { id }, data: { status: "SUCCEEDED", finishedAt: new Date(), bytes: BigInt(bytes), sha256, rows, tables: counts, filesCopied: files.copied, filesTotal: files.total } });
    return { id, ok: true };
  } catch (e: any) {
    const msg = String(e?.message ?? e).replace(/postgres(ql)?:\/\/[^\s"']+/g, "***").slice(0, 300);
    await prisma.backupRun.update({ where: { id }, data: { status: "FAILED", finishedAt: new Date(), error: msg } }).catch(() => null);
    await target.remove(objKey).catch(() => null);
    return { id, ok: false, error: msg };
  } finally { await db.$disconnect(); }
}

async function* lines(src: AsyncIterable<Buffer>): AsyncGenerator<string> {
  let buf = "";
  for await (const c of pipeSafe(Readable.from(src), createGunzip())) { buf += (c as Buffer).toString("utf8"); let i; while ((i = buf.indexOf("\n")) >= 0) { yield buf.slice(0, i); buf = buf.slice(i + 1); } }
  if (buf) yield buf;
}

/** Download, authenticate (GCM tag), check the manifest hash and row counts. Writes nothing to the database. */
export async function verifyBackup(objKey: string): Promise<{ ok: boolean; rows: number; error?: string }> {
  const key = parseKey(process.env.BACKUP_ENCRYPTION_KEY); if (!key) return { ok: false, rows: 0, error: "BACKUP_ENCRYPTION_KEY missing or invalid" };
  try {
    const manifest: Manifest = JSON.parse(Buffer.concat(await collect(await target.get(objKey + ".manifest.json"))).toString());
    const h = sha256Hasher(), counts: Record<string, number> = {};
    for await (const l of lines(decryptStream(tee(await target.get(objKey), h.update), key))) { const t = l.indexOf("\t"); if (t > 0) counts[l.slice(0, t)] = (counts[l.slice(0, t)] ?? 0) + 1; }
    if (h.digest().sha256 !== manifest.sha256) return { ok: false, rows: 0, error: "Checksum differs from the manifest" };
    for (const [t, n] of Object.entries(manifest.tables)) if ((counts[t] ?? 0) !== n) return { ok: false, rows: 0, error: `Row count mismatch in ${t}` };
    return { ok: true, rows: manifest.rows };
  } catch (e: any) { return { ok: false, rows: 0, error: String(e?.message ?? e).slice(0, 200) }; }
}
const collect = async (it: AsyncIterable<Buffer>) => { const o: Buffer[] = []; for await (const c of it) o.push(Buffer.from(c)); return o; };

/**
 * Restore into `schema` (default public). Refuses unless every target table is EMPTY: it never overwrites live data.
 * Run via `npm run restore` (CLI). Tables are loaded in foreign-key order inside ONE transaction: all or nothing.
 */
export async function restoreBackup(objKey: string, opts: { schema?: string } = {}): Promise<{ rows: number; tables: number }> {
  const key = parseKey(process.env.BACKUP_ENCRYPTION_KEY); if (!key) throw new Error("BACKUP_ENCRYPTION_KEY missing or invalid");
  const schema = opts.schema ?? "public", v = await verifyBackup(objKey);
  if (!v.ok) throw new Error("Backup failed verification: " + v.error);
  const db = adminDb();
  try {
    const tables = await tablesOf(db, schema);
    const probe = tables.map((t) => `SELECT '${t.replace(/'/g, "''")}' AS t WHERE EXISTS (SELECT 1 FROM ${q(schema)}.${q(t)})`).join(" UNION ALL ");
    const used = probe ? await db.$queryRawUnsafe<{ t: string }[]>(probe) : [];
    if (used.length) throw new Error(`Target table ${used[0].t} is not empty: restore only into an empty database/schema`);
    const deps = await db.$queryRawUnsafe<{ a: string; b: string }[]>(`SELECT c.conrelid::regclass::text a, c.confrelid::regclass::text b FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE c.contype='f' AND n.nspname=$1`, schema);
    const strip = (s: string) => s.replace(/^"?[^".]+"?\./, "").replace(/"/g, ""), order: string[] = [], left = new Set(tables);
    const edges = deps.map((d) => [strip(d.a), strip(d.b)]).filter(([a, b]) => a !== b);
    while (left.size) { const next = [...left].filter((t) => !edges.some(([a, b]) => a === t && left.has(b))); if (!next.length) throw new Error("Cyclic foreign keys: cannot order the restore"); next.sort().forEach((t) => { order.push(t); left.delete(t); }); }
    const pending = new Map<string, string[]>(); let total = 0;
    await db.$transaction(async (tx) => {
      const flush = async (t: string) => { const rows = pending.get(t); if (!rows?.length) return; await tx.$executeRawUnsafe(`INSERT INTO ${q(schema)}.${q(t)} SELECT r.* FROM json_array_elements($1::json) e, json_populate_record(NULL::${q(schema)}.${q(t)}, e) r`, "[" + rows.join(",") + "]"); total += rows.length; pending.set(t, []); };
      const byTable = new Map<string, string[]>();
      for await (const l of lines(decryptStream(await target.get(objKey), key))) { const i = l.indexOf("\t"); if (i < 0) continue; const t = l.slice(0, i); if (!byTable.has(t)) byTable.set(t, []); byTable.get(t)!.push(l.slice(i + 1)); }
      for (const t of order) { const all = byTable.get(t) ?? []; for (let o = 0; o < all.length; o += 500) { pending.set(t, all.slice(o, o + 500)); await flush(t); } }
    }, { timeout: 30 * 60_000, maxWait: 60_000 });
    return { rows: total, tables: order.length };
  } finally { await db.$disconnect(); }
}

/** Keep every backup newer than `days`, and always the newest 3 regardless of age. */
export async function pruneBackups(days = Number(process.env.BACKUP_RETENTION_DAYS ?? 30)): Promise<number> {
  const ok = await prisma.backupRun.findMany({ where: { status: "SUCCEEDED" }, orderBy: { startedAt: "desc" } });
  const old = ok.slice(3).filter((r) => r.startedAt.getTime() < Date.now() - days * 86_400_000);
  for (const r of old) { await target.remove(r.key).catch(() => null); await target.remove(r.key + ".manifest.json").catch(() => null); await prisma.backupRun.update({ where: { id: r.id }, data: { status: "PRUNED" } }); }
  return old.length;
}
/** Scheduled: one successful backup per 24h, attempted from 02:00 UTC. */
export async function backupIfDue(now = new Date()): Promise<boolean> {
  if (!backupConfigured() || now.getUTCHours() < 2) return false;
  const recent = await prisma.backupRun.findFirst({ where: { OR: [{ status: "SUCCEEDED" }, { status: "FAILED", startedAt: { gt: new Date(now.getTime() - 3 * 3600_000) } }], startedAt: { gt: new Date(now.getTime() - 22 * 3600_000) } } });
  if (recent) return false; // failures back off for 3h so a broken target does not retry every minute
  const r = await runBackup("SCHEDULED", null); if (r.ok) await pruneBackups(); return r.ok;
}
