import "dotenv/config";
import { target, backupConfigured, verifyBackup, restoreBackup } from "../services/backup.js";

/** npm run restore                     → lists backups in R2
 *  npm run restore -- <key>            → verifies the backup only (no writes)
 *  npm run restore -- <key> --confirm  → restores into the EMPTY database that BACKUP_DATABASE_URL / DIRECT_URL points to */
const [key, flag] = process.argv.slice(2);
if (!backupConfigured()) { console.error("R2_* variables and BACKUP_ENCRYPTION_KEY must be set."); process.exit(1); }
if (!key) { for (const k of (await target.list("backups/")).filter((x) => x.endsWith(".enc")).sort()) console.log(k); process.exit(0); }
const v = await verifyBackup(key);
console.log(v.ok ? `Verified: authentic, checksum and row counts match (${v.rows} rows).` : `VERIFICATION FAILED: ${v.error}`);
if (!v.ok) process.exit(2);
if (flag !== "--confirm") { console.log("Nothing was written. Re-run with --confirm to restore into an EMPTY database."); process.exit(0); }
const host = (() => { try { return new URL(process.env.BACKUP_DATABASE_URL || process.env.DIRECT_URL || "").host; } catch { return "(unknown)"; } })();
console.log(`Restoring into database host ${host} ...`);
const r = await restoreBackup(key);
console.log(`Restored ${r.rows} rows across ${r.tables} tables.`);
