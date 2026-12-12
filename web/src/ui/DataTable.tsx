import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Download, FileSpreadsheet, FileText, FileType2, Inbox, Search, X } from "lucide-react";
import { EmptyState, Dropdown, MenuItem, Loading, cn, useToast } from "./kit";
import { exportCsv, exportPdf, exportXlsx, type ExportCol } from "./exporters";

export type Col<T> = { key: string; header: string; render?: (r: T) => ReactNode; sort?: (r: T) => string | number; text?: (r: T) => string; className?: string; hideOnMobile?: boolean; noExport?: boolean };
export type Filter<T> = { label: string; get: (r: T) => string };
const plain = (v: unknown) => (v == null ? "" : typeof v === "string" || typeof v === "number" || typeof v === "bigint" ? String(v) : "");

/** Client-side table: search, per-column filters, sortable columns, pagination, loading state and CSV / Excel / PDF export of the rows currently filtered. */
export function DataTable<T>({ cols, rows, rowKey, loading, searchText, toolbar, pageSize = 10, empty, actions, title = "export", filters }: {
  cols: Col<T>[]; rows: T[] | undefined; rowKey: (r: T) => string; loading?: boolean; searchText?: (r: T) => string; toolbar?: ReactNode; pageSize?: number;
  empty?: { title: string; body?: string; action?: ReactNode }; actions?: (r: T) => ReactNode; title?: string; filters?: Filter<T>[];
}) {
  const [q, setQ] = useState(""), [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null), [page, setPage] = useState(0), [fv, setFv] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => setPage(0), [q, sort, rows?.length, fv]);
  const textOf = (c: Col<T>, r: T) => c.text ? c.text(r) : plain((r as any)[c.key]);
  const search = searchText ?? ((r: T) => cols.map((c) => textOf(c, r)).join(" "));
  const opts = useMemo(() => (filters ?? []).map((f) => [...new Set((rows ?? []).map(f.get).filter(Boolean))].sort().slice(0, 40)), [rows, filters]);
  const view = useMemo(() => {
    let r = rows ?? []; if (q) { const s = q.toLowerCase(); r = r.filter((x) => search(x).toLowerCase().includes(s)); }
    (filters ?? []).forEach((f) => { const v = fv[f.label]; if (v) r = r.filter((x) => f.get(x) === v); });
    const c = sort && cols.find((x) => x.key === sort.k); if (c?.sort) r = [...r].sort((a, b) => { const x = c.sort!(a), y = c.sort!(b); return (x < y ? -1 : x > y ? 1 : 0) * sort!.dir; });
    return r;
  }, [rows, q, sort, fv]);
  const pages = Math.max(1, Math.ceil(view.length / pageSize)), cur = Math.min(page, pages - 1), slice = view.slice(cur * pageSize, cur * pageSize + pageSize);
  const ecols: ExportCol[] = cols.filter((c) => !c.noExport && c.header).map((c) => ({ header: c.header, value: (r: T) => textOf(c, r) }));
  const run = async (f: () => unknown | Promise<unknown>) => { if (!view.length) return toast.warning("Nothing to export"); setBusy(true); try { await f(); } catch { toast.error("Export failed"); } finally { setBusy(false); } };
  const filtered = q || Object.values(fv).some(Boolean);
  return <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
    <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
      <div className="relative min-w-48 flex-1 sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" aria-label="Search table" className="w-full !pl-9" /></div>
      {(filters ?? []).map((f, i) => <select key={f.label} aria-label={`Filter by ${f.label}`} value={fv[f.label] ?? ""} onChange={(e) => setFv({ ...fv, [f.label]: e.target.value })} className="min-h-10! max-w-44"><option value="">{f.label}: all</option>{opts[i].map((o) => <option key={o} value={o}>{o}</option>)}</select>)}
      {filtered && <button type="button" onClick={() => { setQ(""); setFv({}); }} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600"><X className="h-3.5 w-3.5" />Clear</button>}
      <div className="ml-auto flex items-center gap-2">{toolbar}
        {ecols.length > 0 && <Dropdown label="Export" trigger={<span className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-surface px-3 text-sm font-semibold text-ink hover:bg-slate-50">{busy ? "Exporting…" : <><Download className="h-4 w-4" />Export</>}</span>}>
          {(close) => <><MenuItem icon={FileText} onClick={() => { close(); run(() => exportCsv(title, ecols, view)); }}>CSV</MenuItem><MenuItem icon={FileSpreadsheet} onClick={() => { close(); run(() => exportXlsx(title, ecols, view)); }}>Excel (.xlsx)</MenuItem><MenuItem icon={FileType2} onClick={() => { close(); run(() => exportPdf(title, ecols, view)); }}>PDF</MenuItem></>}</Dropdown>}</div></div>
    <div className="relative max-h-[70vh] overflow-auto"><table className="w-full text-sm">
      <thead className="sticky top-0 z-10"><tr>{cols.map((c) => <th key={c.key} scope="col" aria-sort={sort?.k === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={cn(c.hideOnMobile && "hidden md:table-cell", c.className)}>
        {c.sort ? <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-ink" onClick={() => setSort(sort?.k === c.key ? (sort.dir === 1 ? { k: c.key, dir: -1 } : null) : { k: c.key, dir: 1 })}>{c.header}{sort?.k === c.key ? (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ChevronsUpDown className="h-3 w-3 opacity-40" />}</button> : c.header}</th>)}{actions && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
      <tbody>{!loading && slice.map((r) => <tr key={rowKey(r)} className="animate-fade-in">{cols.map((c) => <td key={c.key} className={cn(c.hideOnMobile && "hidden md:table-cell", c.className)}>{c.render ? c.render(r) : textOf(c, r) || "—"}</td>)}{actions && <td className="whitespace-nowrap text-right">{actions(r)}</td>}</tr>)}</tbody></table>
      {loading && <Loading className="py-14" />}
      {!loading && view.length === 0 && <EmptyState icon={Inbox} title={filtered ? "No matching records" : empty?.title ?? "Nothing here yet"} action={filtered ? undefined : empty?.action}>{filtered ? "Try a different search or clear the filters." : empty?.body}</EmptyState>}</div>
    {!loading && view.length > pageSize && <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs text-muted"><span>{cur * pageSize + 1}–{Math.min(view.length, cur * pageSize + pageSize)} of {view.length}</span>
      <div className="flex items-center gap-1"><button aria-label="Previous page" disabled={cur === 0} onClick={() => setPage(cur - 1)} className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><span className="px-2">Page {cur + 1} / {pages}</span><button aria-label="Next page" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></div>}
  </div>;
}
