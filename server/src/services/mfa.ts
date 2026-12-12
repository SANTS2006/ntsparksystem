import { authenticator } from "otplib";
import { prisma } from "../db.js";
import { decrypt, hmac, safeEqual } from "../crypto.js";
import { randomInt } from "node:crypto";

const STEP_MS = 30_000;
/** Returns the TOTP time-step that matches (±1 step tolerance) or null. Pure, so it is unit-testable. */
export function matchStep(secret: string, code: string, now = Date.now()): number | null {
  const cur = Math.floor(now / STEP_MS);
  for (const d of [0, -1, 1]) {
    const step = cur + d;
    if (safeEqual(authenticator.clone({ epoch: step * STEP_MS }).generate(secret), code)) return step;
  }
  return null;
}

/** Accepts a TOTP code once: the step is claimed by compare-and-set, so replay (even concurrent) fails. */
export async function verifyTotp(mfa: { id: string; secretEnc: string }, code: string): Promise<boolean> {
  const step = matchStep(decrypt(mfa.secretEnc), code);
  if (step === null) return false;
  const c = await prisma.mfaMethod.updateMany({ where: { id: mfa.id, OR: [{ lastStep: null }, { lastStep: { lt: step } }] }, data: { lastStep: step } });
  return c.count === 1;
}

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const norm = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, "");
const rhash = (c: string) => hmac("recovery|" + norm(c));
export const makeRecoveryCode = () => { const r = () => Array.from({ length: 5 }, () => ALPHA[randomInt(ALPHA.length)]).join(""); return r() + "-" + r(); };

/** Replaces all previous codes. Plaintext is returned ONCE and never stored. */
export async function generateRecoveryCodes(userId: string, n = 10): Promise<string[]> {
  const codes = Array.from({ length: n }, makeRecoveryCode);
  await prisma.$transaction([prisma.recoveryCode.deleteMany({ where: { userId } }), prisma.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: rhash(c) })) })]);
  return codes;
}
export async function consumeRecovery(userId: string, code: string): Promise<boolean> {
  const c = await prisma.recoveryCode.updateMany({ where: { userId, codeHash: rhash(code), usedAt: null }, data: { usedAt: new Date() } });
  return c.count === 1;
}

/** Second factor for login. Returns "none" when the user has no MFA enrolled. */
export async function verifySecondFactor(userId: string, totp?: string, recovery?: string): Promise<"none" | "ok" | "fail" | "needed"> {
  const mfa = await prisma.mfaMethod.findFirst({ where: { userId, verifiedAt: { not: null } } });
  if (!mfa) return "none";
  if (!totp && !recovery) return "needed";
  if (totp && (await verifyTotp(mfa, totp))) return "ok";
  if (recovery && (await consumeRecovery(userId, recovery))) return "ok";
  return "fail";
}
