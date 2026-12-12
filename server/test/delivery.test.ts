import { it, expect } from "vitest";
process.env.SESSION_SECRET = "x".repeat(32); process.env.OTP_PEPPER = "y".repeat(32);
it("retry backoff grows and is capped", async () => {
  const { backoffMs } = await import("../src/services/delivery.js");
  expect(backoffMs(1)).toBe(120_000); expect(backoffMs(2)).toBe(240_000); expect(backoffMs(20)).toBe(3_600_000);
});
