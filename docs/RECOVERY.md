# Backup and recovery runbook

**What is backed up:** every table in the PostgreSQL database (all parks, bookings, ledger, audit log, users), plus uploaded files (copied from Neon Object Storage into the same R2 bucket under `files/`).
**Where:** a Cloudflare R2 bucket (`backups/YYYY/MM/<timestamp>.ndjson.gz.enc`, with a `.manifest.json` beside each).
**How:** daily, automatically, from 02:00 UTC (one successful backup per 24 h; failures retry after 3 h). Super admins can also run one on demand (Platform admin → Backups). Backups older than `BACKUP_RETENTION_DAYS` (default 30) are pruned; the newest 3 are always kept.
**Protection:** compressed, then encrypted with AES-256-GCM using `BACKUP_ENCRYPTION_KEY` before leaving the server. Any change to a backup file is detected on verify/restore.

## Keep these safe (outside this system)
1. `BACKUP_ENCRYPTION_KEY`: **without it every backup is unreadable.** Store a copy in a password manager.
2. R2 access keys, and Neon connection strings.

## Verify a backup (safe, writes nothing)
In the admin Backups page press **Verify**, or: `npm run restore -- backups/2026/12/<file>.ndjson.gz.enc`
Do this regularly. An untested backup is not a backup.

## Restore after a disaster
1. Create a **new, empty** Neon branch/database. Run `npx prisma migrate deploy`, then `prisma/rls.sql` (needs the `tpms_app` role). Do **not** put data in it.
2. Point `DIRECT_URL` (or `BACKUP_DATABASE_URL`) at the empty database.
3. `npm run restore` lists backups. Pick one, then verify it: `npm run restore -- <key>`
4. Restore: `npm run restore -- <key> --confirm`. It refuses non-empty tables, loads in foreign-key order inside one transaction, and either completes fully or changes nothing.
5. Point `DATABASE_URL` (app role) at the restored database, restart the server, and spot-check bookings, the ledger and a recent ticket.
6. Files: objects under `files/` in R2 are copies of the Neon `uploads` bucket. Copy them back to the same keys if that bucket was lost.

Neon also offers point-in-time restore of the live database: prefer that for "undo the last hour". These R2 backups are the independent copy for when the Neon project itself is lost or damaged.

## Limits
Backups hold all data in memory while they run (fine for the current size; revisit when the database reaches several GB). Restore is one transaction and cannot merge into a database that already has data.
