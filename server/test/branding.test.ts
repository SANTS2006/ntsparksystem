import { describe, it, expect } from "vitest";
import { dayBoundsUtc, readBrand, safeColor, isValidTz } from "../src/services/branding.js";
import { ticketPdf } from "../src/services/ticketDoc.js";
import sharp from "sharp";

describe("park-local day", () => {
  it("UTC+0 zone: matches UTC day", () => { const { start, end } = dayBoundsUtc("Africa/Freetown", new Date("2026-03-10T15:00:00Z")); expect(start.toISOString()).toBe("2026-03-10T00:00:00.000Z"); expect(end.toISOString()).toBe("2026-03-11T00:00:00.000Z"); });
  it("positive offset: a late-UTC instant belongs to the NEXT local day", () => { const { start, end } = dayBoundsUtc("Africa/Nairobi", new Date("2026-03-10T22:30:00Z")); expect(start.toISOString()).toBe("2026-03-10T21:00:00.000Z"); expect(end.toISOString()).toBe("2026-03-11T21:00:00.000Z"); });
  it("negative offset", () => { const { start } = dayBoundsUtc("America/New_York", new Date("2026-01-15T03:00:00Z")); expect(start.toISOString()).toBe("2026-01-14T05:00:00.000Z"); });
  it("DST day is 23 hours long", () => { const { start, end } = dayBoundsUtc("America/New_York", new Date("2026-03-08T18:00:00Z")); expect((end.getTime() - start.getTime()) / 3600_000).toBe(23); });
});
describe("brand reader", () => {
  it("defaults and sanitises", () => { const b = readBrand({ brandColor: "red;}</style>", timezone: "Mars/Base" }); expect(b.brandColor).toBe("#1d4ed8"); expect(b.timezone).toBe("Africa/Freetown"); expect(safeColor("#AbCdEf")).toBe("#AbCdEf"); expect(isValidTz("Africa/Freetown")).toBe(true); expect(isValidTz("nope")).toBe(false); });
});
describe("branded ticket pdf", () => {
  it("renders with logo, colour and footer", async () => {
    const logo = await sharp({ create: { width: 200, height: 80, channels: 3, background: "#c00" } }).png().toBuffer();
    const base = { number: "TK1", verifyToken: "x".repeat(24), passenger: "A B", seatLabel: "1", park: "P", from: "A", to: "B", departsAt: new Date(), vehicle: "V", fare: "SLE 10.00", payment: "PAID", reference: "BK1" };
    const pdf = await ticketPdf(base, { b: readBrand({ brandColor: "#336699", address: "Main St", receiptFooter: "Thanks" }), logo });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-"); expect(pdf.length).toBeGreaterThan((await ticketPdf(base)).length);
  });
});

import { rangeFor, periodForTz, addDays, localDate } from "../src/services/branding.js";
describe("park-local ranges", () => {
  it("rangeFor: inclusive local dates → [local midnight, next local midnight)", () => {
    const p = rangeFor("Africa/Nairobi", "2026-03-01", "2026-03-02");
    expect(p.from.toISOString()).toBe("2026-02-28T21:00:00.000Z"); expect(p.to.toISOString()).toBe("2026-03-02T21:00:00.000Z"); expect(p.toDate).toBe("2026-03-03"); expect(p.label).toBe("2026-03-01 to 2026-03-02");
  });
  it("default range ends with park-local today even when UTC is still yesterday", () => {
    const p = rangeFor("Pacific/Auckland", undefined, undefined, new Date("2026-03-10T20:00:00Z")); // 09:00 on the 11th in Auckland
    expect(p.label.endsWith("2026-03-11")).toBe(true);
  });
  it("scheduled periods are park-local previous day/week/month", () => {
    const run = new Date("2026-03-10T06:00:00Z");
    expect(periodForTz("DAILY", run, "Africa/Freetown").label).toBe("2026-03-09 to 2026-03-09");
    expect(periodForTz("DAILY", run, "Africa/Nairobi").from.toISOString()).toBe("2026-03-08T21:00:00.000Z");
    expect(periodForTz("WEEKLY", run, "UTC").label).toBe("2026-03-03 to 2026-03-09");
    expect(periodForTz("MONTHLY", new Date("2026-01-01T06:00:00Z"), "UTC").label).toBe("2025-12-01 to 2025-12-31");
  });
  it("date helpers", () => { expect(addDays("2026-02-28", 1)).toBe("2026-03-01"); expect(localDate(new Date("2026-03-10T23:30:00Z"), "Africa/Nairobi")).toBe("2026-03-11"); });
});
