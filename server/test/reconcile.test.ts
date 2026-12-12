import { describe, it, expect } from "vitest";
import { parseStatement, matchStatement, type PlatPay } from "../src/services/reconcile.js";

describe("statement parsing", () => {
  it("reads headers flexibly, exact money, quotes, BOM, currency prefix and thousands separators", () => {
    const { rows, errors } = parseStatement('\uFEFFSession ID,Amount,Status,Date\r\nses_1,"1,250.50",Completed,2026-03-01\nses_2,SLE 10,failed,\nBKAAAAAAAA,0.1,,\n', "major");
    expect(errors).toEqual([]); expect(rows.map((r) => [r.ref, r.amountMinor, r.status])).toEqual([["ses_1", 125050n, "PAID"], ["ses_2", 1000n, "FAILED"], ["BKAAAAAAAA", 10n, "PAID"]]);
  });
  it("minor unit mode", () => { expect(parseStatement("ref,amount\na,15000", "minor").rows[0].amountMinor).toBe(15000n); expect(parseStatement("ref,amount\na,150.00", "minor").errors.length).toBe(1); });
  it("reports bad lines without trusting them; rejects missing columns", () => {
    const r = parseStatement("ref,amount,status\n,5,ok\nx,abc,paid\ny,5,weird\nz,5,paid", "major"); expect(r.rows.map((x) => x.ref)).toEqual(["z"]); expect(r.errors.length).toBe(3);
    expect(parseStatement("foo,bar\n1,2", "major").errors[0]).toMatch(/reference/);
  });
  it("row cap", () => { expect(parseStatement("ref,amount\n" + Array.from({ length: 5001 }, (_, i) => `r${i},1`).join("\n"), "major").errors[0]).toMatch(/Too many/); });
});

const P = (o: Partial<PlatPay> & { id: string }): PlatPay => ({ providerRef: null, bookingRef: "BK" + o.id, amountMinor: 1000n, status: "SUCCESSFUL", ...o });
describe("matching", () => {
  it("matches by provider session id or booking reference", () => {
    const m = matchStatement(parseStatement("ref,amount\nses_a,10.00\nBKb,10.00", "major").rows, [P({ id: "a", providerRef: "ses_a" }), P({ id: "b", bookingRef: "BKb" })]);
    expect(m.matched).toBe(2); expect(m.findings).toEqual([]);
  });
  it("flags amount mismatch, missing on both sides, status mismatch, duplicates", () => {
    const rows = parseStatement("ref,amount,status\nses_a,9.00,paid\nses_x,5.00,paid\nses_c,10.00,paid\nses_d,10.00,failed\nses_a,9.00,paid", "major").rows;
    const f = matchStatement(rows, [P({ id: "a", providerRef: "ses_a" }), P({ id: "c", providerRef: "ses_c", status: "PENDING" }), P({ id: "d", providerRef: "ses_d" }), P({ id: "z", providerRef: "ses_z" })]).findings;
    const t = f.map((x) => x.type).sort();
    expect(t).toEqual(["AMOUNT_MISMATCH", "DUPLICATE_IN_STATEMENT", "MISSING_AT_PROVIDER", "MISSING_IN_PLATFORM", "STATUS_MISMATCH", "STATUS_MISMATCH"]);
    expect(f.find((x) => x.type === "AMOUNT_MISMATCH")).toMatchObject({ providerAmountMinor: 900n, platformAmountMinor: 1000n });
  });
  it("provider refund while platform still paid is flagged; failed unknown refs are ignored", () => {
    const f = matchStatement(parseStatement("ref,amount,status\nses_a,10,refunded\nses_q,5,failed", "major").rows, [P({ id: "a", providerRef: "ses_a" })]).findings;
    expect(f.map((x) => x.type)).toEqual(["STATUS_MISMATCH"]);
  });
  it("platform payments that were never successful are not 'missing at provider'", () => { expect(matchStatement([], [P({ id: "a", status: "PENDING" }), P({ id: "b", status: "FAILED" })]).findings).toEqual([]); });
});
