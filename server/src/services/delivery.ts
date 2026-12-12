import { readBrand } from "./branding.js";
import { parkBrand } from "./notify.js";
import { prisma, withTenant } from "../db.js";
import { encrypt, decrypt } from "../crypto.js";
import { sendEmail, sendSms } from "./notify.js";
import { config } from "../config.js";

const MAX_ATTEMPTS = 5;
const mask = (v: string) => (v.includes("@") ? v.replace(/^(.).*(@.*)$/, "$1***$2") : v.slice(0, 4) + "***");
export const backoffMs = (attempt: number) => Math.min(3_600_000, 60_000 * 2 ** attempt);

async function compose(tenantId: string, bookingId: string) {
  return withTenant(tenantId, async (tx) => {
    const b = await tx.booking.findFirst({ where: { id: bookingId, tenantId }, include: { tickets: true, trip: { include: { tenant: { select: { name: true, settings: true } } } } } });
    if (!b || b.status !== "CONFIRMED" || !b.tickets.length) return null; // never send before payment is confirmed
    const links = b.tickets.map((t) => `${config.APP_ORIGIN}/t/${t.verifyToken}`);
    const when = b.trip.departsAt.toISOString().replace("T", " ").slice(0, 16) + " UTC";
    const park = b.trip.tenant.name;
    return {
      sms: `${park}: ticket ${b.tickets[0].number}, ref ${b.reference}, departs ${when}. Ticket: ${links[0]}`,
      subject: `Your ticket - ${park} (${b.reference})`,
      html: `<h2 style="color:${readBrand(b.trip.tenant.settings).brandColor}">${park}</h2><p>Booking <b>${b.reference}</b> is confirmed. Departure: ${when}.</p><ul>${b.tickets.map((t, i) => `<li>${t.number} (seat ${t.seatLabel ?? "-"}) - <a href="${links[i]}">view / verify</a> · <a href="${config.APP_ORIGIN}/api/v1/tickets/pdf/${t.verifyToken}">PDF</a></li>`).join("")}</ul><p>Total paid: ${b.currency} ${(Number(b.totalMinor) / 100).toFixed(2)}</p>`,
    };
  });
}

async function attempt(id: string) {
  const d = await prisma.notificationDelivery.findUnique({ where: { id } });
  if (!d || d.status === "SENT" || d.status === "GAVE_UP") return;
  // Claim: only one worker may attempt at a time.
  const claim = await prisma.notificationDelivery.updateMany({ where: { id, status: { in: ["PENDING", "FAILED"] }, nextTryAt: { lte: new Date() } }, data: { attempts: { increment: 1 }, nextTryAt: new Date(Date.now() + 120_000) } });
  if (claim.count !== 1) return;
  try {
    const m = await compose(d.tenantId, d.bookingId);
    if (!m) throw new Error("booking not confirmed");
    const to = decrypt(d.toEnc);
    if (d.channel === "SMS") await sendSms(to, m.sms); else await sendEmail(to, m.subject, m.html, undefined, await parkBrand(d.tenantId));
    await prisma.notificationDelivery.update({ where: { id }, data: { status: "SENT", sentAt: new Date(), lastError: null } });
  } catch (e: any) {
    const attempts = d.attempts + 1;
    await prisma.notificationDelivery.update({ where: { id }, data: { status: attempts >= MAX_ATTEMPTS ? "GAVE_UP" : "FAILED", lastError: String(e?.message ?? e).slice(0, 200), nextTryAt: new Date(Date.now() + backoffMs(attempts)) } });
  }
}

/** Creates at most one delivery per (booking, channel) — webhook retries or resends can't duplicate. Tickets are never re-issued here. */
export async function deliverTicket(tenantId: string, bookingId: string, contact: { phone?: string | null; email?: string | null }) {
  for (const [channel, to] of [["SMS", contact.phone], ["EMAIL", contact.email]] as const) {
    if (!to) continue;
    const row = await prisma.notificationDelivery.create({ data: { tenantId, bookingId, channel, dedupeKey: `ticket:${bookingId}:${channel}`, toMasked: mask(to), toEnc: encrypt(to) } }).catch(() => null);
    if (row) await attempt(row.id);
  }
}

/** Staff resend: resets a delivery for another controlled attempt (still one row, no new ticket). */
export async function resendDelivery(tenantId: string, bookingId: string) {
  const rows = await prisma.notificationDelivery.findMany({ where: { tenantId, bookingId } });
  for (const r of rows) { await prisma.notificationDelivery.update({ where: { id: r.id }, data: { status: "FAILED", attempts: 0, nextTryAt: new Date() } }); await attempt(r.id); }
  return rows.length;
}

export async function retryDueDeliveries() {
  const due = await prisma.notificationDelivery.findMany({ where: { status: "FAILED", nextTryAt: { lte: new Date() } }, take: 50, select: { id: true } });
  for (const d of due) await attempt(d.id);
  return due.length;
}
