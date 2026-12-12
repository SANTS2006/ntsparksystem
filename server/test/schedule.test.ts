import { describe, it, expect } from "vitest";
import { periodFor, nextRun, firstRun } from "../src/services/schedule.js";
const d = (s: string) => new Date(s);
describe("report schedule periods", () => {
  it("daily covers previous UTC day", () => { const p = periodFor("DAILY", d("2026-03-10T06:00:00Z")); expect(p.from.toISOString()).toBe("2026-03-09T00:00:00.000Z"); expect(p.to.toISOString()).toBe("2026-03-10T00:00:00.000Z"); });
  it("weekly covers previous 7 days", () => expect(periodFor("WEEKLY", d("2026-03-10T06:00:00Z")).from.toISOString()).toBe("2026-03-03T00:00:00.000Z"));
  it("monthly covers previous calendar month incl. year wrap", () => { const p = periodFor("MONTHLY", d("2026-01-01T06:00:00Z")); expect(p.from.toISOString()).toBe("2025-12-01T00:00:00.000Z"); expect(p.to.toISOString()).toBe("2026-01-01T00:00:00.000Z"); });
  it("next runs", () => { expect(nextRun("MONTHLY", d("2026-12-01T06:00:00Z")).toISOString()).toBe("2027-01-01T06:00:00.000Z"); expect(nextRun("DAILY", d("2026-03-10T06:00:00Z")).toISOString()).toBe("2026-03-11T06:00:00.000Z"); });
  it("first run is in the future at 06:00", () => expect(firstRun("DAILY", d("2026-03-10T15:00:00Z")).toISOString()).toBe("2026-03-11T06:00:00.000Z"));
});
