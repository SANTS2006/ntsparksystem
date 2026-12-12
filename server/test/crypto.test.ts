import { describe, it, expect } from "vitest";
process.env.SESSION_SECRET = "x".repeat(32); process.env.OTP_PEPPER = "y".repeat(32);
const c = await import("../src/crypto.js");

describe("crypto", () => {
  it("OTP is 6 uppercase alphanumerics", () => { for (let i = 0; i < 200; i++) expect(c.generateOtp()).toMatch(/^[A-Z0-9]{6}$/); });
  it("route code is 6 digits and varies", () => {
    const s = new Set(Array.from({ length: 50 }, c.generateRouteCode));
    s.forEach((x) => expect(x).toMatch(/^\d{6}$/)); expect(s.size).toBeGreaterThan(40);
  });
  it("encrypt/decrypt roundtrip and tamper detection", () => {
    const e = c.encrypt("secret"); expect(c.decrypt(e)).toBe("secret");
    expect(() => c.decrypt(e.slice(0, -2) + "AA")).toThrow();
  });
  it("safeEqual", () => { expect(c.safeEqual("a", "a")).toBe(true); expect(c.safeEqual("a", "b")).toBe(false); expect(c.safeEqual("a", "ab")).toBe(false); });
});
