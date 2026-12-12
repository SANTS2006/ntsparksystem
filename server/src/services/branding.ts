import sharp from "sharp";
import { prisma } from "../db.js";
import { store } from "./storage.js";

export const DEFAULT_COLOR = "#1d4ed8", DEFAULT_TZ = "Africa/Freetown";
export type Brand = { tagline: string | null; brandColor: string; contactPhone: string | null; contactEmail: string | null; address: string | null; receiptFooter: string | null; timezone: string };

export const isValidTz = (tz: string) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz.length < 60; } catch { return false; } };
/** Colours reach PDFs/HTML/CSS, so only a strict #RRGGBB is ever emitted. */
export const safeColor = (c: unknown) => (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c : DEFAULT_COLOR);
export const readBrand = (s: any): Brand => ({ tagline: s?.tagline ?? null, brandColor: safeColor(s?.brandColor), contactPhone: s?.contactPhone ?? null, contactEmail: s?.contactEmail ?? null, address: s?.address ?? null, receiptFooter: s?.receiptFooter ?? null, timezone: typeof s?.timezone === "string" && isValidTz(s.timezone) ? s.timezone : DEFAULT_TZ });

const ymd = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
/** offset (local − UTC) in ms at instant d */
const offset = (d: Date, tz: string) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(d.getTime() / 1000) * 1000; };
const midnightUtc = (date: string, tz: string) => { const naive = Date.parse(`${date}T00:00:00Z`); let t = naive - offset(new Date(naive), tz); t = naive - offset(new Date(t), tz); return new Date(t); }; // 2 passes settle DST edges
/** [start, end) of the park-local calendar day containing `now`, as UTC instants (day may be 23/25h across DST). */
export function dayBoundsUtc(tz: string, now = new Date()): { start: Date; end: Date } {
  const today = ymd(now, tz);
  const next = ymd(new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000), "UTC");
  return { start: midnightUtc(today, tz), end: midnightUtc(next, tz) };
}

const cache = new Map<string, Buffer>(); // logo PNGs for PDFs, keyed by file id (files are immutable)
/** Park logo as a PNG buffer for pdfkit (it cannot embed WebP). Never throws: a missing/unreadable logo just means no logo. */
export async function logoPng(tenantId: string): Promise<Buffer | null> {
  try {
    if (!store.configured()) return null;
    const f = await prisma.uploadedFile.findFirst({ where: { tenantId, purpose: "PARK_LOGO", status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true, key: true } });
    if (!f) return null;
    const hit = cache.get(f.id); if (hit) return hit;
    const png = await sharp(await store.get(f.key)).resize({ width: 240, height: 120, fit: "inside" }).png().toBuffer();
    if (cache.size > 50) cache.clear(); cache.set(f.id, png);
    return png;
  } catch { return null; }
}
export const logoUrlFor = async (tenantId: string) => { const f = await prisma.uploadedFile.findFirst({ where: { tenantId, purpose: "PARK_LOGO", status: "ACTIVE" }, orderBy: { createdAt: "desc" }, select: { id: true } }); return f ? `/api/v1/files/public/${f.id}` : null; };

// ── park-local calendar helpers (dates are 'YYYY-MM-DD' strings; arithmetic is done on noon-UTC to avoid DST/offset surprises) ──
export const localDate = (d: Date, tz: string) => ymd(d, tz);
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export type Period = { from: Date; to: Date; fromDate: string; toDate: string; label: string }; // [from,to) as UTC instants; toDate is EXCLUSIVE
const period = (tz: string, fromDate: string, toDate: string): Period => ({ from: midnightUtc(fromDate, tz), to: midnightUtc(toDate, tz), fromDate, toDate, label: `${fromDate} to ${addDays(toDate, -1)}` });
/** Report range from inclusive local dates; defaults to the last 31 park-local days including today. */
export function rangeFor(tz: string, fromStr?: string, toStr?: string, now = new Date()): Period {
  const toDate = addDays(toStr ?? localDate(now, tz), 1);
  return period(tz, fromStr ?? addDays(toDate, -31), toDate);
}
/** Scheduled-report period: the previous full park-local day/week/month relative to the run time. */
export function periodForTz(freq: "DAILY" | "WEEKLY" | "MONTHLY", runAt: Date, tz: string): Period {
  const today = localDate(runAt, tz);
  if (freq === "DAILY") return period(tz, addDays(today, -1), today);
  if (freq === "WEEKLY") return period(tz, addDays(today, -7), today);
  const first = today.slice(0, 8) + "01"; const prev = new Date(Date.parse(`${first}T12:00:00Z`)); prev.setUTCMonth(prev.getUTCMonth() - 1);
  return period(tz, prev.toISOString().slice(0, 8) + "01", first);
}
export const tzOf = async (tenantId: string) => readBrand((await prisma.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }))?.settings).timezone;
