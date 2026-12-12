import { prisma } from "../db.js";
import { randomToken, sha256 } from "../crypto.js";
import { config } from "../config.js";
import { sendEmail, sendSms, emailButton, type EmailBrand } from "./notify.js";

export const TTL = { ACTIVATE: 72 * 3_600_000, RESET: 30 * 60_000, ADMIN_INVITE: 24 * 3_600_000, ADMIN_RESET: 15 * 60_000 } as const;
type Purpose = keyof typeof TTL;

export async function createAuthToken(userId: string, purpose: Purpose): Promise<string> {
  await prisma.authToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } }); // only the newest link works
  const raw = randomToken(32);
  await prisma.authToken.create({ data: { userId, purpose, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + TTL[purpose]) } });
  return raw;
}

/** Single-use: compare-and-set on usedAt, so two simultaneous submissions can't both win. */
export async function consumeAuthToken(raw: string, purpose: Purpose): Promise<string | null> {
  const rec = await prisma.authToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!rec || rec.purpose !== purpose) return null;
  const c = await prisma.authToken.updateMany({ where: { id: rec.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
  return c.count === 1 ? rec.userId : null;
}

export const link = (path: string, raw: string) => `${config.APP_ORIGIN}/${path}/${raw}`;

/** Prefers a verified email, falls back to SMS. Message bodies are never logged. */
const eh = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
/** Plain text → e-mail body: paragraphs, line breaks, links, and a call-to-action button for the first link. */
function textToHtml(subject: string, text: string, color?: string) {
  const url = text.match(/https?:\/\/[^\s<]+/)?.[0];
  const body = text.split(/\n\n+/).map((p) => `<p style="margin:0 0 14px">${eh(p).replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0b4f94;text-decoration:none">$1</a>')}</p>`).join("");
  const label = /password|activate|reset/i.test(subject) ? (/reset/i.test(subject) ? "Reset my password" : "Set my password & activate") : "Open my workspace";
  return body + (url && /\/(activate|reset|park)\b/.test(url) ? emailButton(url, label, color) : "");
}
/** Prefers a verified email, falls back to SMS. Message bodies are never logged. `brand` customises the e-mail with the sending park's identity. */
export async function notifyUser(u: { email: string | null; emailVerified: Date | null; phoneE164: string | null; phoneVerified: Date | null }, subject: string, text: string, force?: "email" | "phone", brand?: EmailBrand) {
  const useEmail = force === "email" || (!force && u.email && u.emailVerified);
  if (useEmail && u.email) return sendEmail(u.email, subject, textToHtml(subject, text, brand?.color), undefined, brand);
  if (u.phoneE164) return sendSms(u.phoneE164, text);
}
/** Look up a still-valid token WITHOUT consuming it (used when a second factor must be checked first). */
export async function peekAuthToken(raw: string, purpose: Purpose): Promise<string | null> {
  const rec = await prisma.authToken.findUnique({ where: { tokenHash: sha256(raw) } });
  return rec && rec.purpose === purpose && !rec.usedAt && rec.expiresAt > new Date() ? rec.userId : null;
}
