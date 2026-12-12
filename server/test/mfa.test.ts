import { describe, it, expect } from "vitest";
import { authenticator } from "otplib";
process.env.SESSION_SECRET = "x".repeat(32); process.env.OTP_PEPPER = "y".repeat(32);
const { matchStep, makeRecoveryCode } = await import("../src/services/mfa.js");

describe("TOTP step matching (replay protection basis)", () => {
  const secret = authenticator.generateSecret(), now = 1_800_000_000_000;
  const codeAt = (ms: number) => authenticator.clone({ epoch: ms }).generate(secret);
  it("returns the step for the current code", () => expect(matchStep(secret, codeAt(now), now)).toBe(Math.floor(now / 30000)));
  it("tolerates one step of drift and reports that earlier step", () => expect(matchStep(secret, codeAt(now - 30000), now)).toBe(Math.floor(now / 30000) - 1));
  it("rejects codes two steps away and wrong codes", () => { expect(matchStep(secret, codeAt(now - 90000), now)).toBeNull(); expect(matchStep(secret, "000000", now)).toBeNull(); });
  it("same code maps to the same step each time (so a lastStep check blocks reuse)", () => { const c = codeAt(now); expect(matchStep(secret, c, now)).toBe(matchStep(secret, c, now + 5000)); });
});
describe("recovery codes", () => {
  it("format XXXXX-XXXXX from unambiguous alphabet", () => { for (let i = 0; i < 100; i++) expect(makeRecoveryCode()).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/); });
  it("codes are unique", () => expect(new Set(Array.from({ length: 200 }, makeRecoveryCode)).size).toBe(200));
});
