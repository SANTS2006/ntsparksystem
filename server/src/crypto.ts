import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";

// Uppercase alphanumerics without look-alikes (0/O, 1/I). 32 symbols → ~30 bits per 6-char code;
// security relies on attempt limits + short expiry, not code entropy alone.
const OTP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const generateOtp = (len = 6): string =>
  Array.from({ length: len }, () => OTP_ALPHABET[randomInt(OTP_ALPHABET.length)]).join("");

export const generateRouteCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

export const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");

export const hmac = (v: string, key = config.OTP_PEPPER): string => createHmac("sha256", key).update(v).digest("hex");

export const safeEqual = (a: string, b: string): boolean => {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
};

const encKey = () => createHash("sha256").update(config.SESSION_SECRET).digest();
export const encrypt = (plain: string): string => {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encKey(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString("base64")).join(".");
};
export const decrypt = (blob: string): string => {
  const [iv, tag, ct] = blob.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", encKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
};
