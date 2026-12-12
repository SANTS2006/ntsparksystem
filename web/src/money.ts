// Decimal-safe: strings in, BigInt out. Never parseFloat for money.
export const toMinor = (s: string): string | null => { const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s.trim()); return m ? (BigInt(m[1]) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0")).toString() : null; };
export const fmt = (minor: string | number | bigint, cur = "SLE") => { const v = BigInt(minor); const neg = v < 0n; const a = neg ? -v : v; return `${neg ? "-" : ""}${cur} ${a / 100n}.${String(a % 100n).padStart(2, "0")}`; };
