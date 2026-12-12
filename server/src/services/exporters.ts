import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

export type Col = { key: string; label: string; money?: boolean };
export type Report = { title: string; subtitle?: string; columns: Col[]; rows: Record<string, unknown>[] };

/** minor-unit string/bigint → "123.45" using integer math only. */
export const minorToStr = (v: unknown): string => { if (v === null || v === undefined || v === "") return "0.00"; const b = BigInt(String(v)); const n = b < 0n; const a = n ? -b : b; return `${n ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`; };
const cell = (c: Col, v: unknown): string => (c.money ? minorToStr(v) : v instanceof Date ? v.toISOString() : v === null || v === undefined ? "" : String(v));

/** Neutralise spreadsheet formula injection (cells starting with = + - @ tab CR) — but leave real negative numbers alone. */
export const safeCell = (s: string): string => (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s);

export function toCsv(r: Report): string {
  const esc = (s: string) => `"${safeCell(s).replace(/"/g, '""')}"`;
  return [r.columns.map((c) => esc(c.label)).join(","), ...r.rows.map((row) => r.columns.map((c) => esc(cell(c, row[c.key]))).join(","))].join("\r\n");
}

export async function toXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet(r.title.slice(0, 30));
  ws.addRow(r.columns.map((c) => c.label)).font = { bold: true };
  for (const row of r.rows) ws.addRow(r.columns.map((c) => safeCell(cell(c, row[c.key]))));
  ws.columns.forEach((col) => { col.width = 18; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function toPdf(r: Report): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 });
  const chunks: Buffer[] = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  doc.fontSize(15).text(r.title); if (r.subtitle) doc.fontSize(9).fillColor("#555").text(r.subtitle).fillColor("#000");
  doc.moveDown(0.5);
  const w = (doc.page.width - 60) / r.columns.length;
  const line = (vals: string[], bold = false) => {
    if (doc.y > doc.page.height - 50) doc.addPage();
    const y = doc.y; doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(8);
    vals.forEach((v, i) => doc.text(v.slice(0, 40), 30 + i * w, y, { width: w - 4, lineBreak: false }));
    doc.y = y + 13; doc.x = 30;
  };
  line(r.columns.map((c) => c.label), true);
  r.rows.forEach((row) => line(r.columns.map((c) => cell(c, row[c.key]))));
  doc.end();
  return done;
}

export async function sendReport(res: import("express").Response, r: Report, format: string, filename: string) {
  res.set("Cache-Control", "private, no-store");
  if (format === "csv") return res.type("text/csv").set("Content-Disposition", `attachment; filename="${filename}.csv"`).send(toCsv(r));
  if (format === "xlsx") return res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").set("Content-Disposition", `attachment; filename="${filename}.xlsx"`).send(await toXlsx(r));
  if (format === "pdf") return res.type("application/pdf").set("Content-Disposition", `attachment; filename="${filename}.pdf"`).send(await toPdf(r));
  return res.json({ title: r.title, columns: r.columns, rows: r.rows.map((row) => Object.fromEntries(r.columns.map((c) => [c.key, c.money ? String(row[c.key] ?? "0") : row[c.key]]))) });
}
