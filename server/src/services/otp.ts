import { prisma } from "../db.js";
import { generateOtp, hmac, safeEqual } from "../crypto.js";
import { sendEmail, sendSms } from "./notify.js";

export const OTP_TTL_MS = 10 * 60_000;
export const RESEND_COOLDOWN_MS = 60_000;
const MAX_PER_HOUR = 5;

type Channel = "EMAIL" | "SMS";
const h = (dest: string, purpose: string, code: string) => hmac(`${purpose}|${dest}|${code}`);

export async function issueOtp(channel: Channel, destination: string, purpose: string): Promise<{ sent: boolean; retryAfterMs?: number }> {
  const last = await prisma.verificationCode.findFirst({ where: { destination, purpose }, orderBy: { createdAt: "desc" } });
  if (last && Date.now() - last.createdAt.getTime() < RESEND_COOLDOWN_MS)
    return { sent: false, retryAfterMs: RESEND_COOLDOWN_MS - (Date.now() - last.createdAt.getTime()) };
  const hourly = await prisma.verificationCode.count({ where: { destination, purpose, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
  if (hourly >= MAX_PER_HOUR) return { sent: false, retryAfterMs: 3_600_000 };

  // Invalidate earlier unconsumed codes so only the newest is valid.
  await prisma.verificationCode.updateMany({ where: { destination, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
  const code = generateOtp();
  await prisma.verificationCode.create({ data: { channel, destination, purpose, codeHash: h(destination, purpose, code), expiresAt: new Date(Date.now() + OTP_TTL_MS) } });
  const msg = `Your verification code is ${code}. It expires in 10 minutes. Never share it.`;
  if (channel === "SMS") await sendSms(destination, msg);
  else await sendEmail(destination, "Your verification code", `<p>${msg}</p>`);
  return { sent: true };
}

/** One-time consumption; attempts counted atomically; wrong/expired/used all return the same false. */
export async function verifyOtp(destination: string, purpose: string, code: string): Promise<boolean> {
  const rec = await prisma.verificationCode.findFirst({ where: { destination, purpose, consumedAt: null }, orderBy: { createdAt: "desc" } });
  if (!rec || rec.expiresAt < new Date() || rec.attempts >= rec.maxAttempts) return false;
  const bumped = await prisma.verificationCode.updateMany({ where: { id: rec.id, attempts: { lt: rec.maxAttempts }, consumedAt: null }, data: { attempts: { increment: 1 } } });
  if (bumped.count !== 1) return false;
  if (!safeEqual(rec.codeHash, h(destination, purpose, code.toUpperCase()))) return false;
  const used = await prisma.verificationCode.updateMany({ where: { id: rec.id, consumedAt: null }, data: { consumedAt: new Date() } });
  return used.count === 1; // a concurrent winner makes this false → no reuse
}
