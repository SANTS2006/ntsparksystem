import { createCipheriv, createDecipheriv, createHash, randomBytes, type DecipherGCM } from "node:crypto";

const MAGIC = Buffer.from("TPB1"); // format/version marker
export const parseKey = (hex: string | undefined): Buffer | null => (hex && /^[0-9a-fA-F]{64}$/.test(hex) ? Buffer.from(hex, "hex") : null);

/** AES-256-GCM streaming encryption: MAGIC | IV(12) | ciphertext | AUTH TAG(16). A fresh random IV per backup. */
export async function* encryptStream(src: AsyncIterable<Buffer>, key: Buffer): AsyncGenerator<Buffer> {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  yield Buffer.concat([MAGIC, iv]);
  for await (const ch of src) { const o = c.update(ch); if (o.length) yield o; }
  const f = c.final(); if (f.length) yield f;
  yield c.getAuthTag();
}

/** Decrypts and authenticates. The tag is checked at the end: callers must treat ALL output as untrusted until the generator completes without throwing. */
export async function* decryptStream(src: AsyncIterable<Buffer>, key: Buffer): AsyncGenerator<Buffer> {
  let head = Buffer.alloc(0), d: DecipherGCM | null = null, tail = Buffer.alloc(0);
  for await (const ch of src) {
    if (!d) {
      head = Buffer.concat([head, ch]); if (head.length < 16) continue;
      if (!head.subarray(0, 4).equals(MAGIC)) throw new Error("Not a backup file (bad header)");
      d = createDecipheriv("aes-256-gcm", key, head.subarray(4, 16)); tail = head.subarray(16); head = Buffer.alloc(0);
    } else tail = Buffer.concat([tail, ch]);
    if (tail.length > 16) { const out = d.update(tail.subarray(0, tail.length - 16)); tail = tail.subarray(tail.length - 16); if (out.length) yield out; }
  }
  if (!d || tail.length !== 16) throw new Error("Backup file is truncated");
  d.setAuthTag(tail);
  try { const f = d.final(); if (f.length) yield f; } catch { throw new Error("Backup failed authentication: wrong key or the file was modified"); }
}

export async function* tee(src: AsyncIterable<Buffer>, on: (b: Buffer) => void): AsyncGenerator<Buffer> { for await (const c of src) { on(c); yield c; } }
export const sha256Hasher = () => { const h = createHash("sha256"); let bytes = 0; return { update: (b: Buffer) => { h.update(b); bytes += b.length; }, digest: () => ({ sha256: h.digest("hex"), bytes }) }; };
