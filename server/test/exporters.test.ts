import { describe, it, expect } from "vitest";
import { minorToStr, safeCell, toCsv, toXlsx, toPdf } from "../src/services/exporters.js";
const rep = { title: "T", columns: [{ key: "n", label: "Name" }, { key: "m", label: "Amt", money: true }], rows: [{ n: "=HYPERLINK(\"x\")", m: "123456" }, { n: "A \"q\", b", m: "-5" }] };
describe("exporters", () => {
  it("money is exact", () => { expect(minorToStr("123456")).toBe("1234.56"); expect(minorToStr("-5")).toBe("-0.05"); expect(minorToStr(0n)).toBe("0.00"); });
  it("neutralises formula injection but keeps negative numbers", () => { expect(safeCell("=1+1")).toBe("'=1+1"); expect(safeCell("@x")).toBe("'@x"); expect(safeCell("-12.5")).toBe("-12.5"); });
  it("csv escapes quotes and injection", () => { const c = toCsv(rep); expect(c).toContain("\"'=HYPERLINK(\"\"x\"\")\""); expect(c).toContain("\"A \"\"q\"\", b\",\"-0.05\""); });
  it("xlsx and pdf produce files", async () => { expect((await toXlsx(rep)).subarray(0, 2).toString()).toBe("PK"); expect((await toPdf(rep)).subarray(0, 4).toString()).toBe("%PDF"); });
});
