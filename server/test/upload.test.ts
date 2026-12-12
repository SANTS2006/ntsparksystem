import { describe, it, expect } from "vitest";
import net from "node:net";
import sharp from "sharp";
import { processUpload } from "../src/services/uploadPipeline.js";
import { clamdScan, type Scanner } from "../src/services/scan.js";
import { daysUntil } from "../src/routes/fleet.js";

const fake = (r: "CLEAN" | "INFECTED" | "UNAVAILABLE", on = true): Scanner => ({ configured: () => on, scan: async () => (r === "CLEAN" ? { status: "CLEAN" } : r === "INFECTED" ? { status: "INFECTED", signature: "Eicar-Test" } : { status: "UNAVAILABLE", reason: "down" }) });
const pdf = Buffer.from("%PDF-1.7\n" + "x".repeat(80));
async function jpegWithExif() { return sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#336" } }).withMetadata({ exif: { IFD0: { Copyright: "SECRET-GPS-OWNER" } } }).jpeg().toBuffer(); }

describe("upload pipeline", () => {
  it("re-encodes images: strips metadata, caps dimensions", async () => {
    const src = await jpegWithExif(); expect(src.toString("latin1")).toContain("SECRET-GPS-OWNER");
    const r = await processUpload("VEHICLE_PHOTO", src, fake("CLEAN"));
    if ("error" in r) throw new Error(r.error);
    expect(r.buf.toString("latin1")).not.toContain("SECRET-GPS-OWNER");
    const m = await sharp(r.buf).metadata(); expect(Math.max(m.width!, m.height!)).toBeLessThanOrEqual(2400); expect(r.scanStatus).toBe("CLEAN");
  });
  it("rejects a file that only pretends to be an image", async () => { const r = await processUpload("VEHICLE_PHOTO", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("<script>alert(1)</script>")]), fake("CLEAN")); expect(r).toHaveProperty("error"); });
  it("infected files are rejected", async () => { const r: any = await processUpload("VEHICLE_DOCUMENT", pdf, fake("INFECTED")); expect(r.error).toMatch(/virus/i); expect(r.infected).toBe("Eicar-Test"); });
  it("fails closed when scanning is required but unavailable", async () => { process.env.UPLOAD_SCAN = "required"; const a: any = await processUpload("VEHICLE_DOCUMENT", pdf, fake("UNAVAILABLE")); const b: any = await processUpload("VEHICLE_DOCUMENT", pdf, fake("CLEAN", false)); expect(a.status).toBe(503); expect(b.status).toBe(503); delete process.env.UPLOAD_SCAN; });
  it("optional mode accepts as UNSCANNED when scanner is down", async () => { const r: any = await processUpload("VEHICLE_DOCUMENT", pdf, fake("UNAVAILABLE")); expect(r.scanStatus).toBe("UNSCANNED"); });
});

describe("clamd INSTREAM client", () => {
  const server = (reply: string) => new Promise<{ port: number; got: () => Buffer; close: () => void }>((res) => {
    const chunks: Buffer[] = []; const s = net.createServer((c) => { c.on("data", (d) => { chunks.push(d); if (d.subarray(-4).equals(Buffer.alloc(4))) { c.write(reply + "\0"); c.end(); } }); });
    s.listen(0, "127.0.0.1", () => res({ port: (s.address() as net.AddressInfo).port, got: () => Buffer.concat(chunks), close: () => s.close() }));
  });
  it("clean", async () => { const s = await server("stream: OK"); const r = await clamdScan("127.0.0.1", s.port, Buffer.from("hello")); s.close(); expect(r.status).toBe("CLEAN"); expect(s.got().subarray(0, 10).toString()).toBe("zINSTREAM\0"); });
  it("infected", async () => { const s = await server("stream: Eicar-Test-Signature FOUND"); const r: any = await clamdScan("127.0.0.1", s.port, Buffer.from("x")); s.close(); expect(r.status).toBe("INFECTED"); expect(r.signature).toBe("Eicar-Test-Signature"); });
  it("garbage reply is never treated as clean", async () => { const s = await server("stream: ERROR"); const r = await clamdScan("127.0.0.1", s.port, Buffer.from("x")); s.close(); expect(r.status).toBe("UNAVAILABLE"); });
  it("unreachable scanner", async () => { expect((await clamdScan("127.0.0.1", 1, Buffer.from("x"), 2000)).status).toBe("UNAVAILABLE"); });
});
describe("expiry maths", () => { it("days until", () => { const n = new Date("2026-01-01T00:00:00Z"); expect(daysUntil(new Date("2026-01-31T00:00:00Z"), n)).toBe(30); expect(daysUntil(new Date("2025-12-30T00:00:00Z"), n)).toBeLessThan(0); expect(daysUntil(null, n)).toBeNull(); }); });
