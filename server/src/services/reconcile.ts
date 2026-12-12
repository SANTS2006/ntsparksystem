/** Pure reconciliation logic: provider statement parsing + matching against platform payments. No I/O. */
export type StmtRow = { ref: string; amountMinor: bigint; status: "PAID" | "FAILED" | "REFUNDED"; at: string | null };
export type PlatPay = { id: string; providerRef: string | null; bookingRef: string; amountMinor: bigint; status: string };
export type FindingType = "AMOUNT_MISMATCH" | "STATUS_MISMATCH" | "MISSING_IN_PLATFORM" | "MISSING_AT_PROVIDER" | "DUPLICATE_IN_STATEMENT";
export type Finding = { type: FindingType; ref: string; providerAmountMinor: bigint | null; platformAmountMinor: bigint | null; paymentId: string | null; detail: string };
export const MAX_ROWS = 5000;

function splitCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === "," || c === ";") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim() !== "")) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}
const toMinorStrict = (s: string, unit: "major" | "minor"): bigint | null => {
  const t = s.replace(/[\s,]/g, "").replace(/^[A-Za-z]{3}/, ""); // strip thousands separators and a leading currency code
  if (unit === "minor") return /^\d+$/.test(t) ? BigInt(t) : null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t); return m ? BigInt(m[1]) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0") : null; // exact: no floats
};
const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z]/g, "");
const REF = ["reference", "ref", "id", "sessionid", "transactionid", "transactionreference", "orderid", "ordernumber"], AMT = ["amount", "value", "amountminor", "total", "gross"], STA = ["status", "state"], DAT = ["date", "createdat", "created", "timestamp", "time"];
export function normaliseStatus(s: string): StmtRow["status"] | null {
  const n = norm(s); if (n === "") return "PAID";
  if (["completed", "complete", "success", "successful", "paid", "settled", "succeeded"].includes(n)) return "PAID";
  if (["failed", "cancelled", "canceled", "expired", "declined", "rejected"].includes(n)) return "FAILED";
  if (["refunded", "reversed", "refund"].includes(n)) return "REFUNDED";
  return null;
}
export function parseStatement(text: string, unit: "major" | "minor"): { rows: StmtRow[]; errors: string[] } {
  const table = splitCsv(text.replace(/^\uFEFF/, "")), errors: string[] = [], rows: StmtRow[] = [];
  if (table.length < 2) return { rows, errors: ["The file needs a header row and at least one data row"] };
  if (table.length - 1 > MAX_ROWS) return { rows, errors: [`Too many rows (max ${MAX_ROWS}); split the statement by period`] };
  const h = table[0].map(norm), col = (names: string[]) => h.findIndex((x) => names.includes(x));
  const ci = col(REF), ai = col(AMT), si = col(STA), di = col(DAT);
  if (ci < 0 || ai < 0) return { rows, errors: ["Could not find a reference column (reference/id/session) and an amount column (amount/value)"] };
  table.slice(1).forEach((r, i) => {
    const line = i + 2, ref = (r[ci] ?? "").trim(), amt = toMinorStrict(r[ai] ?? "", unit), st = si >= 0 ? normaliseStatus(r[si] ?? "") : "PAID";
    if (!ref || ref.length > 100) return void errors.push(`Line ${line}: missing or invalid reference`);
    if (amt === null) return void errors.push(`Line ${line}: invalid amount "${(r[ai] ?? "").slice(0, 20)}"`);
    if (st === null) return void errors.push(`Line ${line}: unknown status "${(r[si] ?? "").slice(0, 20)}"`);
    rows.push({ ref, amountMinor: amt, status: st, at: di >= 0 ? (r[di] ?? "").trim().slice(0, 40) || null : null });
  });
  return { rows, errors: errors.slice(0, 50) };
}

export function matchStatement(rows: StmtRow[], pays: PlatPay[]): { findings: Finding[]; matched: number } {
  const byRef = new Map<string, PlatPay>(); for (const p of pays) { byRef.set(p.bookingRef, p); if (p.providerRef) byRef.set(p.providerRef, p); } // provider session id wins over booking ref on collision
  for (const p of pays) if (p.providerRef) byRef.set(p.providerRef, p);
  const seen = new Set<string>(), used = new Set<string>(), findings: Finding[] = []; let matched = 0;
  const add = (type: FindingType, r: StmtRow | null, p: PlatPay | null, detail: string) => findings.push({ type, ref: r?.ref ?? p!.providerRef ?? p!.bookingRef, providerAmountMinor: r?.amountMinor ?? null, platformAmountMinor: p?.amountMinor ?? null, paymentId: p?.id ?? null, detail });
  for (const r of rows) {
    if (seen.has(r.ref)) { add("DUPLICATE_IN_STATEMENT", r, null, "Reference appears more than once in the statement"); continue; }
    seen.add(r.ref);
    const p = byRef.get(r.ref);
    if (!p) { if (r.status === "PAID") add("MISSING_IN_PLATFORM", r, null, "Provider shows money received but the platform has no matching payment"); continue; }
    used.add(p.id);
    const paid = p.status === "SUCCESSFUL" || p.status === "REFUNDED";
    if (r.status === "PAID") {
      if (!paid) add("STATUS_MISMATCH", r, p, `Provider shows paid, platform status is ${p.status}`);
      else if (r.amountMinor !== p.amountMinor) add("AMOUNT_MISMATCH", r, p, "Provider and platform amounts differ");
      else matched++;
    } else if (r.status === "FAILED") { if (p.status === "SUCCESSFUL") add("STATUS_MISMATCH", r, p, "Provider shows failed/cancelled but the platform recorded it as paid"); else matched++; }
    else if (p.status === "SUCCESSFUL") add("STATUS_MISMATCH", r, p, "Provider shows refunded but the platform still shows paid");
    else matched++;
  }
  for (const p of pays) if (!used.has(p.id) && p.status === "SUCCESSFUL") add("MISSING_AT_PROVIDER", null, p, "Platform recorded this as paid but it is not on the provider statement for the period");
  return { findings, matched };
}
