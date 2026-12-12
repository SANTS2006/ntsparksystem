import sharp from "sharp";
import { createHash } from "node:crypto";
import { checkUpload, PURPOSES, type Checked } from "./files.js";
import { defaultScanner, type Scanner } from "./scan.js";

export type Processed = { buf: Buffer; mime: string; ext: string; size: number; sha256: string; scanStatus: "CLEAN" | "UNSCANNED" };
export type Rejected = { error: string; status: 422 | 503; infected?: string };

/** UPLOAD_SCAN=required → fail closed when no scanner answers (recommended in production). optional (default) → accept as UNSCANNED. */
const mode = () => (process.env.UPLOAD_SCAN ?? "optional") as "required" | "optional" | "off";
const MAX_PIXELS = 40_000_000; // decompression-bomb guard

/**
 * 1) magic-byte/size/type check  2) images are decoded and RE-ENCODED (drops EXIF/GPS, embedded payloads and polyglot tricks;
 * auto-rotates; caps dimensions)  3) antivirus scan of the exact bytes that will be stored.  PDFs cannot be safely re-encoded, so they rely on the scan.
 */
export async function processUpload(purpose: string, input: Buffer, scanner: Scanner = defaultScanner): Promise<Processed | Rejected> {
  const c = checkUpload(purpose, input);
  if ("error" in c) return { error: c.error, status: 422 };
  let out: Buffer = input, meta: Checked = c;
  if (c.mime.startsWith("image/")) {
    try {
      const img = sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error" }).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true });
      out = c.mime === "image/png" ? await img.png().toBuffer() : c.mime === "image/webp" ? await img.webp({ quality: 85 }).toBuffer() : await img.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
      meta = { ...c, size: out.length, sha256: createHash("sha256").update(out).digest("hex") };
    } catch { return { error: "Image is corrupt or unsupported", status: 422 }; }
    if (out.length > PURPOSES[purpose].maxBytes) return { error: "File too large after processing", status: 422 };
  }
  let scanStatus: "CLEAN" | "UNSCANNED" = "UNSCANNED";
  if (mode() !== "off" && scanner.configured()) {
    const r = await scanner.scan(out);
    if (r.status === "INFECTED") return { error: "File rejected by virus scan", status: 422, infected: r.signature };
    if (r.status === "UNAVAILABLE") { if (mode() === "required") return { error: "Virus scanning is temporarily unavailable. Please try again later.", status: 503 }; }
    else scanStatus = "CLEAN";
  } else if (mode() === "required") return { error: "Virus scanning is not configured", status: 503 };
  return { buf: out, mime: meta.mime, ext: meta.ext, size: meta.size, sha256: meta.sha256, scanStatus };
}
