/** Scheduled report periods (UTC). Runs fire at 06:00 UTC and cover the previous full period. */
export type Freq = "DAILY" | "WEEKLY" | "MONTHLY";
const DAY = 86_400_000;
const sod = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

export function periodFor(freq: Freq, runAt: Date): { from: Date; to: Date } {
  const to = sod(runAt);
  if (freq === "DAILY") return { from: new Date(to.getTime() - DAY), to };
  if (freq === "WEEKLY") return { from: new Date(to.getTime() - 7 * DAY), to };
  const first = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  return { from: new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1)), to: first };
}
export function firstRun(freq: Freq, now: Date): Date {
  const t = sod(now);
  const base = freq === "MONTHLY" ? new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)) : new Date(t.getTime() + DAY);
  return new Date(base.getTime() + 6 * 3_600_000);
}
export function nextRun(freq: Freq, prev: Date): Date {
  if (freq === "DAILY") return new Date(prev.getTime() + DAY);
  if (freq === "WEEKLY") return new Date(prev.getTime() + 7 * DAY);
  return new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1, 6));
}
