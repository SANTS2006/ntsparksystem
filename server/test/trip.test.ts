import { describe, it, expect } from "vitest";
import { canTransition, manifestLocked } from "../src/services/trip.js";
describe("trip lifecycle", () => {
  it("allows the happy path", () => { for (const [a, b] of [["SCHEDULED", "BOARDING"], ["BOARDING", "READY"], ["READY", "DEPARTED"], ["DEPARTED", "ARRIVED"], ["ARRIVED", "COMPLETED"]]) expect(canTransition(a, b)).toBe(true); });
  it("blocks skipping departure control and reopening", () => { expect(canTransition("SCHEDULED", "DEPARTED")).toBe(false); expect(canTransition("BOARDING", "DEPARTED")).toBe(false); expect(canTransition("COMPLETED", "SCHEDULED")).toBe(false); expect(canTransition("DEPARTED", "CANCELLED")).toBe(false); });
  it("locks manifest from departure", () => { expect(manifestLocked("READY")).toBe(false); expect(manifestLocked("DEPARTED")).toBe(true); expect(manifestLocked("COMPLETED")).toBe(true); });
});
