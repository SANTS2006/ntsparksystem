import { describe, it, expect } from "vitest";
process.env.SESSION_SECRET = "x".repeat(32); process.env.OTP_PEPPER = "y".repeat(32);
const { looksLikeBot } = await import("../src/routes/content.js");
const { LEGAL_DEFAULTS, LEGAL_SLUGS } = await import("../src/services/legalDefaults.js");
describe("contact spam checks", () => {
  it("honeypot filled → bot", () => expect(looksLikeBot({ website: "http://spam" })).toBe(true));
  it("instant submit → bot", () => expect(looksLikeBot({ startedAt: 1000 }, 2000)).toBe(true));
  it("human-paced submit passes", () => expect(looksLikeBot({ startedAt: 1000 }, 9000)).toBe(false));
});
describe("legal defaults", () => {
  it("covers every required page", () => { for (const s of ["privacy-policy", "terms-and-conditions", "refund-policy", "cancellation-policy", "payment-policy", "cookie-policy", "about"]) expect(LEGAL_SLUGS).toContain(s); });
  it("slugs are unique and bodies non-trivial", () => { expect(new Set(LEGAL_SLUGS).size).toBe(LEGAL_SLUGS.length); LEGAL_DEFAULTS.forEach((d) => expect(d.body.length).toBeGreaterThan(80)); });
});
