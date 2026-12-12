export type ExportCol = { header: string; value: (row: any) => string };
const stamp = () => new Date().toISOString().slice(0, 10);
const download = (blob: Blob, name: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
/** CSV with formula-injection protection (cells starting with = + - @ are prefixed) and a BOM so Excel reads UTF-8. */
const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) ? "'" + s : s);
export function exportCsv(name: string, cols: ExportCol[], rows: any[]) {
  const q = (s: string) => `"${safe(s).replace(/"/g, '""')}"`;
  download(new Blob(["\ufeff" + [cols.map((c) => q(c.header)).join(","), ...rows.map((r) => cols.map((c) => q(c.value(r))).join(","))].join("\r\n")], { type: "text/csv;charset=utf-8" }), `${name}-${stamp()}.csv`);
}
export async function exportXlsx(name: string, cols: ExportCol[], rows: any[]) {
  const { default: writeXlsx } = await import("write-excel-file/browser");
  const head = cols.map((c) => ({ value: c.header, fontWeight: "bold" as const }));
  const data = [head, ...rows.map((r) => cols.map((c) => ({ value: safe(c.value(r)), type: String })))];
  await writeXlsx(data as any).toFile(`${name}-${stamp()}.xlsx`);
}
export async function exportPdf(title: string, cols: ExportCol[], rows: any[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: cols.length > 6 ? "landscape" : "portrait", unit: "pt", format: "a4" });
  doc.setFontSize(14); doc.text(title, 40, 40); doc.setFontSize(9); doc.setTextColor(120); doc.text(`Generated ${new Date().toLocaleString()} · ${rows.length} row(s)`, 40, 56);
  autoTable(doc, { startY: 70, head: [cols.map((c) => c.header)], body: rows.map((r) => cols.map((c) => c.value(r))), styles: { fontSize: 8, cellPadding: 4 }, headStyles: { fillColor: [11, 27, 58] }, alternateRowStyles: { fillColor: [244, 246, 251] } });
  doc.save(`${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${stamp()}.pdf`);
}
