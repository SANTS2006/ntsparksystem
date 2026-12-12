import { describe, it, expect } from "vitest";
import { layoutSchema, defaultLayout, labelsOf, parseLayout, normalise } from "../src/services/layout.js";
import { brandingSchema } from "../src/routes/branding.js";
describe("seat layout", () => {
  it("default layout matches legacy numbering", () => { const l = defaultLayout(10); expect(labelsOf(l)).toEqual(["1","2","3","4","5","6","7","8","9","10"]); expect(l.cells.length % l.cols).toBe(0); });
  it("accepts aisles and normalises case", () => { const l = layoutSchema.parse({ cols: 5, cells: ["a1","a2",null,"a3","a4","b1","b2",null,"b3","b4"] }); expect(labelsOf(normalise(l))).toContain("A1"); });
  it("rejects duplicates (case-insensitive), partial rows, bad labels, no seats", () => {
    expect(layoutSchema.safeParse({ cols: 2, cells: ["a", "A"] }).success).toBe(false);
    expect(layoutSchema.safeParse({ cols: 3, cells: ["1", "2"] }).success).toBe(false);
    expect(layoutSchema.safeParse({ cols: 2, cells: ["<b>", "2"] }).success).toBe(false);
    expect(layoutSchema.safeParse({ cols: 2, cells: [null, null] }).success).toBe(false);
  });
  it("invalid stored JSON falls back to default", () => { expect(labelsOf(parseLayout({ junk: 1 }, 6)).length).toBe(6); });
});
describe("branding validation", () => {
  it("accepts valid and rejects bad colour/unknown keys/email", () => {
    expect(brandingSchema.safeParse({ brandColor: "#1d4ed8", contactEmail: "A@B.com" }).success).toBe(true);
    expect(brandingSchema.safeParse({ brandColor: "red" }).success).toBe(false);
    expect(brandingSchema.safeParse({ contactEmail: "nope" }).success).toBe(false);
    expect(brandingSchema.safeParse({ currency: "USD" }).success).toBe(false); // cannot overwrite arbitrary settings
  });
});
