import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Inbox, Search } from "lucide-react";
import { Skeleton, EmptyState, cn } from "./kit";

export type Col<T> = { key: string; header: string; render?: (r: T) => ReactNode; sort?: (r: T) => string | number; className?: string; hideOnMobile?: boolean };
/** Client-side table: search, sortable columns, pagination, loading skeleton, empty state. Horizontally scrollable on small screens (sticky header). */
export function DataTable<T>({ cols, rows, rowKey, loading, searchText, toolbar, pageSize = 10, empty, actions }: { cols: Col<T>[]; rows: T[] | undefined; rowKey: (r: T) => string; loading?: boolean; searchText?: (r: T) => string; toolbar?: ReactNode; pageSize?: number; empty?: { title: string; body?: string; action?: ReactNode }; actions?: (r: T) => ReactNode }) {
  const [q, setQ] = useState(""), [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null), [page, setPage] = useState(0);
  useEffect(() => setPage(0), [q, sort, rows?.length]);
  const view = useMemo(() => {
    let r = rows ?? []; if (q && searchText) { const s = q.toLowerCase(); r = r.filter((x) => searchText(x).toLowerCase().includes(s)); }
    const c = sort && cols.find((x) => x.key === sort.k); if (c?.sort) r = [...r].sort((a, b) => { const x = c.sort!(a), y = c.sort!(b); return (x < y ? -1 : x > y ? 1 : 0) * sort!.dir; });
    return r;
  }, [rows, q, sort]);
  const pages = Math.max(1, Math.ceil(view.length / pageSize)), cur = Math.min(page, pages - 1), slice = view.slice(cur * pageSize, cur * pageSize + pageSize);
  return <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
    {(searchText || toolbar) && <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">{searchText && <div className="relative min-w-48 flex-1 sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" aria-label="Search table" className="w-full !pl-9" /></div>}{toolbar}</div>}
    <div className="max-h-[70vh] overflow-auto"><table className="w-full text-sm">
      <thead className="sticky top-0 z-10"><tr>{cols.map((c) => <th key={c.key} scope="col" aria-sort={sort?.k === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={cn(c.hideOnMobile && "hidden md:table-cell", c.className)}>
        {c.sort ? <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-ink" onClick={() => setSort(sort?.k === c.key ? (sort.dir === 1 ? { k: c.key, dir: -1 } : null) : { k: c.key, dir: 1 })}>{c.header}{sort?.k === c.key ? (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ChevronsUpDown className="h-3 w-3 opacity-40" />}</button> : c.header}</th>)}{actions && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
      <tbody>{loading ? Array.from({ length: 5 }, (_, i) => <tr key={i}>{cols.map((c) => <td key={c.key} className={cn(c.hideOnMobile && "hidden md:table-cell")}><Skeleton className="h-4 w-full max-w-40" /></td>)}{actions && <td />}</tr>)
        : slice.map((r) => <tr key={rowKey(r)} className="animate-fade-in">{cols.map((c) => <td key={c.key} className={cn(c.hideOnMobile && "hidden md:table-cell", c.className)}>{c.render ? c.render(r) : String((r as any)[c.key] ?? "—")}</td>)}{actions && <td className="whitespace-nowrap text-right">{actions(r)}</td>}</tr>)}</tbody></table>
      {!loading && view.length === 0 && <EmptyState icon={Inbox} title={q ? "No matching records" : empty?.title ?? "Nothing here yet"} action={q ? undefined : empty?.action}>{q ? "Try a different search." : empty?.body}</EmptyState>}</div>
    {!loading && view.length > pageSize && <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs text-muted"><span>{cur * pageSize + 1}–{Math.min(view.length, cur * pageSize + pageSize)} of {view.length}</span>
      <div className="flex items-center gap-1"><button aria-label="Previous page" disabled={cur === 0} onClick={() => setPage(cur - 1)} className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button><span className="px-2">Page {cur + 1} / {pages}</span><button aria-label="Next page" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button></div></div>}
  </div>;
}
