import { backupIfDue } from "./services/backup.js";
import { periodForTz, tzOf } from "./services/branding.js";
import { prisma, withTenant, dueScheduleRefs } from "./db.js";
import { retryDueDeliveries } from "./services/delivery.js";
import { runReport } from "./routes/reports.js";
import { periodFor, nextRun, type Freq } from "./services/schedule.js";
import { toCsv, toXlsx, toPdf } from "./services/exporters.js";
import { sendEmail } from "./services/notify.js";
import { cleanupOrphanContactFiles } from "./routes/files.js";
import { releaseExpiredHolds } from "./services/booking.js";

// Idempotent; safe to run on any schedule and from several instances. Runs per tenant so RLS context is set.
export async function runHoldRelease(): Promise<number> {
  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  let n = 0;
  for (const t of tenants) {
    n += await withTenant(t.id, async (tx) => {
      const c = await releaseExpiredHolds(tx);
      await tx.booking.updateMany({ where: { tenantId: t.id, status: "PENDING", createdAt: { lt: new Date(Date.now() - 30 * 60_000) }, payments: { none: { status: { in: ["PROCESSING", "SUCCESSFUL"] } } } }, data: { status: "EXPIRED" } });
      return c;
    });
  }
  return n;
}
/** Idempotent: a due schedule is claimed by compare-and-set on nextRunAt, so concurrent instances can't double-send. */
export async function runDueSchedules(now = new Date()): Promise<number> {
  const refs = await dueScheduleRefs(now); // cross-tenant discovery via SECURITY DEFINER helper; everything else runs inside the schedule's own tenant context
  let n = 0;
  for (const ref of refs) {
    const s = await withTenant(ref.tenantId, (tx) => tx.reportSchedule.findFirst({ where: { id: ref.id, tenantId: ref.tenantId } }));
    if (!s) continue;
    const claim = await withTenant(s.tenantId, (tx) => tx.reportSchedule.updateMany({ where: { id: s.id, tenantId: s.tenantId, nextRunAt: s.nextRunAt }, data: { nextRunAt: nextRun(s.frequency as Freq, s.nextRunAt), lastRunAt: now } }));
    if (claim.count !== 1) continue;
    try {
      const tz = await tzOf(s.tenantId);
      const per = periodForTz(s.frequency as Freq, s.nextRunAt, tz), label = per.label; // park-local previous day/week/month
      const rep = await runReport(s.tenantId, s.reportKey, per, label, tz);
      if (!rep) throw new Error('unknown report');
      const content = s.format === 'csv' ? Buffer.from(toCsv(rep)) : s.format === 'xlsx' ? await toXlsx(rep) : await toPdf(rep);
      for (const r of s.recipients) await sendEmail(r, `Scheduled report: ${rep.title} (${label})`, `<p>Your scheduled report is attached.</p>`, [{ name: `${s.reportKey}-${label.replace(/ /g, '')}.${s.format}`, content }]);
      await withTenant(s.tenantId, (tx) => tx.reportSchedule.update({ where: { id: s.id }, data: { lastError: null } })); n++;
    } catch (e: any) { await withTenant(s.tenantId, (tx) => tx.reportSchedule.update({ where: { id: s.id }, data: { lastError: String(e?.message ?? e).slice(0, 200) } })).catch(() => null); }
  }
  return n;
}
export function startJobs() {
  const tick = () => runHoldRelease().then(() => retryDueDeliveries()).then(() => runDueSchedules()).then(() => backupIfDue()).then(() => (Date.now() % 3_600_000 < 60_000 ? cleanupOrphanContactFiles() : 0)).catch((e) => console.error("hold-release failed", e?.message));
  setInterval(tick, 60_000).unref();
}
