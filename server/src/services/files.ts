import { createHash, randomUUID } from "node:crypto";

/** Content is identified by its magic bytes, never by the client-supplied name or MIME type. SVG/HTML/executables are not accepted. */
const SNIFF: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", ext: "webp", test: (b) => b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  { mime: "application/pdf", ext: "pdf", test: (b) => b.length > 5 && b.subarray(0, 5).toString("latin1") === "%PDF-" },
];
export const sniff = (b: Buffer) => SNIFF.find((s) => s.test(b)) ?? null;

const IMG = ["image/jpeg", "image/png", "image/webp"], DOC = [...IMG, "application/pdf"];
export type Purpose = { mimes: string[]; maxBytes: number; isPublic: boolean; perm: string | null; entity: "VEHICLE" | "USER" | "TENANT" | "EXPENSE" | "CONTACT" };
const MB = 1024 * 1024;
export const PURPOSES: Record<string, Purpose> = {
  VEHICLE_PHOTO: { mimes: IMG, maxBytes: 5 * MB, isPublic: true, perm: "vehicle.manage", entity: "VEHICLE" },
  VEHICLE_DOCUMENT: { mimes: DOC, maxBytes: 8 * MB, isPublic: false, perm: "vehicle.manage", entity: "VEHICLE" },
  DRIVER_PHOTO: { mimes: IMG, maxBytes: 3 * MB, isPublic: false, perm: "staff.manage", entity: "USER" },
  STAFF_PHOTO: { mimes: IMG, maxBytes: 3 * MB, isPublic: false, perm: "staff.manage", entity: "USER" },
  ID_DOCUMENT: { mimes: DOC, maxBytes: 8 * MB, isPublic: false, perm: "staff.manage", entity: "USER" },
  PARK_LOGO: { mimes: IMG, maxBytes: 2 * MB, isPublic: true, perm: "staff.manage", entity: "TENANT" },
  RECEIPT: { mimes: DOC, maxBytes: 5 * MB, isPublic: false, perm: "expense.manage", entity: "EXPENSE" },
  AVATAR: { mimes: IMG, maxBytes: 2 * MB, isPublic: false, perm: null, entity: "USER" },
  CONTACT_ATTACHMENT: { mimes: DOC, maxBytes: 3 * MB, isPublic: false, perm: null, entity: "CONTACT" },
};
export const MAX_UPLOAD_BYTES = 8 * MB;

export type Checked = { mime: string; ext: string; size: number; sha256: string };
export function checkUpload(purpose: string, buf: Buffer): Checked | { error: string } {
  const p = PURPOSES[purpose];
  if (!p) return { error: "Unknown purpose" };
  if (buf.length === 0) return { error: "Empty file" };
  if (buf.length > p.maxBytes) return { error: `File too large (max ${Math.floor(p.maxBytes / MB)} MB)` };
  const s = sniff(buf);
  if (!s || !p.mimes.includes(s.mime)) return { error: "Unsupported file type" };
  return { mime: s.mime, ext: s.ext, size: buf.length, sha256: createHash("sha256").update(buf).digest("hex") };
}
/** Storage keys are server-generated: no user-supplied path segments can ever reach the bucket. */
export const objectKey = (tenantId: string | null, purpose: string, ext: string) => `${tenantId ?? "platform"}/${purpose.toLowerCase()}/${randomUUID()}.${ext}`;
