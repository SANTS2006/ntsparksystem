import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { encryptStream, decryptStream, parseKey } from "../src/services/backupCrypto.js";

const key = randomBytes(32);
const enc = async (data: Buffer, chunk = 7) => { const parts: Buffer[] = []; async function* src() { for (let i = 0; i < data.length; i += chunk) yield data.subarray(i, i + chunk); } for await (const c of encryptStream(src(), key)) parts.push(c); return Buffer.concat(parts); };
const dec = async (blob: Buffer, k = key, chunk = 5) => { const out: Buffer[] = []; async function* src() { for (let i = 0; i < blob.length; i += chunk) yield blob.subarray(i, i + chunk); } for await (const c of decryptStream(src(), k)) out.push(c); return Buffer.concat(out); };

describe("backup encryption", () => {
  it("round-trips across arbitrary chunk boundaries", async () => { const d = Buffer.from("TripSeat\t" + JSON.stringify({ amount: 9007199254740993 }) + "\n".repeat(3) + "x".repeat(1000)); expect((await dec(await enc(d))).equals(d)).toBe(true); });
  it("empty plaintext works", async () => { expect((await dec(await enc(Buffer.alloc(0)))).length).toBe(0); });
  it("ciphertext hides content and IV differs per backup", async () => { const d = Buffer.from("secret passenger data"); const a = await enc(d), b = await enc(d); expect(a.includes("secret")).toBe(false); expect(a.equals(b)).toBe(false); });
  it("tampering, truncation and wrong key are all detected", async () => {
    const blob = await enc(Buffer.from("important ledger rows ".repeat(20)));
    const flipped = Buffer.from(blob); flipped[30] ^= 1;
    await expect(dec(flipped)).rejects.toThrow(/authentication/); await expect(dec(blob.subarray(0, blob.length - 3))).rejects.toThrow(); await expect(dec(blob, randomBytes(32))).rejects.toThrow(/authentication/);
    await expect(dec(Buffer.from("not a backup file at all"))).rejects.toThrow(/header/);
  });
  it("key parsing is strict", () => { expect(parseKey("ab".repeat(32))?.length).toBe(32); expect(parseKey("short")).toBeNull(); expect(parseKey(undefined)).toBeNull(); expect(parseKey("zz".repeat(32))).toBeNull(); });
});
