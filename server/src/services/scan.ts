import net from "node:net";

export type ScanResult = { status: "CLEAN" } | { status: "INFECTED"; signature: string } | { status: "UNAVAILABLE"; reason: string };
export interface Scanner { configured(): boolean; scan(buf: Buffer): Promise<ScanResult>; }

/** ClamAV daemon (clamd) over TCP using the INSTREAM protocol. Configure CLAMAV_HOST / CLAMAV_PORT (default 3310). */
export function clamdScan(host: string, port: number, buf: Buffer, timeoutMs = 15_000): Promise<ScanResult> {
  return new Promise((resolve) => {
    const s = net.createConnection({ host, port });
    let out = "", settled = false;
    const done = (r: ScanResult) => { if (!settled) { settled = true; s.destroy(); resolve(r); } };
    s.setTimeout(timeoutMs, () => done({ status: "UNAVAILABLE", reason: "timeout" }));
    s.on("error", (e) => done({ status: "UNAVAILABLE", reason: e.message }));
    s.on("data", (d) => { out += d.toString("latin1"); });
    s.on("end", () => {
      const m = out.replace(/\0/g, "").trim();
      if (/OK$/.test(m)) return done({ status: "CLEAN" });
      const f = /stream:\s*(.+)\s+FOUND$/.exec(m);
      done(f ? { status: "INFECTED", signature: f[1] } : { status: "UNAVAILABLE", reason: "unexpected reply" }); // anything unclear is NEVER treated as clean
    });
    s.on("connect", () => {
      s.write("zINSTREAM\0");
      for (let i = 0; i < buf.length; i += 64 * 1024) { const c = buf.subarray(i, i + 64 * 1024); const len = Buffer.alloc(4); len.writeUInt32BE(c.length); s.write(len); s.write(c); }
      s.write(Buffer.alloc(4)); // zero-length chunk ends the stream
    });
  });
}

export const defaultScanner: Scanner = {
  configured: () => !!process.env.CLAMAV_HOST,
  scan: (b) => clamdScan(process.env.CLAMAV_HOST!, Number(process.env.CLAMAV_PORT ?? 3310), b),
};
