import { describe, it, expect } from "vitest";
process.env.SESSION_SECRET = "x".repeat(32); process.env.OTP_PEPPER = "y".repeat(32);
const { verifyWebhook, signForTest } = await import("../src/services/monime.js");
const S = "s".repeat(40), now = 1_760_000_000_000, t = now / 1000;
const body = JSON.stringify({ event: { id: "wke-1", name: "checkout_session.completed" }, data: { id: "sps-1" } });
describe("monime webhook signature", () => {
  it("accepts valid", () => expect(verifyWebhook(Buffer.from(body), signForTest(body, t, S), S, now)).toBe(true));
  it("rejects tampered body", () => expect(verifyWebhook(Buffer.from(body + " "), signForTest(body, t, S), S, now)).toBe(false));
  it("rejects wrong secret", () => expect(verifyWebhook(Buffer.from(body), signForTest(body, t, "z".repeat(40)), S, now)).toBe(false));
  it("rejects replay (>300s old)", () => expect(verifyWebhook(Buffer.from(body), signForTest(body, t - 301, S), S, now)).toBe(false));
  it("rejects far-future timestamp", () => expect(verifyWebhook(Buffer.from(body), signForTest(body, t + 61, S), S, now)).toBe(false));
  it("rejects missing header", () => expect(verifyWebhook(Buffer.from(body), undefined, S, now)).toBe(false));
});
