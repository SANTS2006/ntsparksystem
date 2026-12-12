import { describe, it, expect } from "vitest";
import { checkUpload, objectKey, sniff } from "../src/services/files.js";
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);
const pdf = Buffer.from("%PDF-1.7\n" + "x".repeat(50));
describe("upload validation", () => {
  it("identifies by content", () => { expect(sniff(jpg)?.mime).toBe("image/jpeg"); expect(sniff(png)?.mime).toBe("image/png"); expect(sniff(pdf)?.mime).toBe("application/pdf"); });
  it("rejects SVG/HTML/script even if named like an image", () => { for (const b of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"), Buffer.from("<html><script>alert(1)</script>"), Buffer.from("MZ\x90\x00executable")]) expect(checkUpload("VEHICLE_PHOTO", b)).toHaveProperty("error"); });
  it("enforces per-purpose types: PDF not allowed as a vehicle photo, allowed as a document", () => { expect(checkUpload("VEHICLE_PHOTO", pdf)).toHaveProperty("error"); expect(checkUpload("VEHICLE_DOCUMENT", pdf)).toHaveProperty("mime", "application/pdf"); });
  it("enforces size limits", () => { const big = Buffer.concat([jpg, Buffer.alloc(3 * 1024 * 1024)]); expect(checkUpload("PARK_LOGO", big)).toHaveProperty("error"); expect(checkUpload("VEHICLE_PHOTO", big)).toHaveProperty("mime"); });
  it("rejects empty files and unknown purposes", () => { expect(checkUpload("VEHICLE_PHOTO", Buffer.alloc(0))).toHaveProperty("error"); expect(checkUpload("NOPE", jpg)).toHaveProperty("error"); });
  it("keys are server-generated and tenant-prefixed", () => { const k = objectKey("t1", "VEHICLE_PHOTO", "jpg"); expect(k).toMatch(/^t1\/vehicle_photo\/[0-9a-f-]{36}\.jpg$/); expect(objectKey(null, "CONTACT_ATTACHMENT", "pdf")).toMatch(/^platform\//); expect(objectKey("t1", "X", "jpg")).not.toBe(k); });
});
