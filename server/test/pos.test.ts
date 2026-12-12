import { describe, it, expect } from "vitest";
import { expectedCash, discrepancy, shiftStatusAfterClose } from "../src/services/pos.js";
describe("cash drawer", () => {
  it("expected = float + sales - refunds", () => expect(expectedCash(50_000n, 120_000n, 20_000n)).toBe(150_000n));
  it("short drawer is negative", () => expect(discrepancy(145_000n, 150_000n)).toBe(-5_000n));
  it("zero discrepancy closes cleanly, otherwise needs review", () => { expect(shiftStatusAfterClose(0n)).toBe("CLOSED"); expect(shiftStatusAfterClose(-1n)).toBe("NEEDS_REVIEW"); });
});
import { cappedDiscount } from "../src/services/pos.js";
describe("discount limits", () => {
  it("cashier max 10%", () => { expect(cappedDiscount(100_000n, 10_000n, "CASHIER")).toBe(true); expect(cappedDiscount(100_000n, 10_001n, "CASHIER")).toBe(false); });
  it("manager up to gross, never above or negative", () => { expect(cappedDiscount(100_000n, 100_000n, "MANAGER")).toBe(true); expect(cappedDiscount(100_000n, 100_001n, "MANAGER")).toBe(false); expect(cappedDiscount(100_000n, -1n, "MANAGER")).toBe(false); });
});
