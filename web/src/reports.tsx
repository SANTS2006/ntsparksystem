import { useState } from "react";
import { InlineAlert, PageHeader, Skeleton, StatCard } from "./ui/kit";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { fmt } from "./money";
import { BarChart } from "./Chart";
import { useMutation, useQueryClient } from "@tanstack/react-query";

type Rep = { title: string; columns: { key: string; label: string; money?: boolean }[]; rows: Record<string, any>[] };
const today = () => new Date().toISOString().slice(0, 10);

export function Reports() {
  const { slug } = useParams();
  const [key, setKey] = useState("daily-sales");
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)), [to, setTo] = useState(today());
  const list = useQuery({ queryKey: ["replist", slug], queryFn: () => api<{ key: string; title: string }[]>(`/parks/${slug}/reports`) });
  const ov = useQuery({ queryKey: ["ov", slug, from, to], queryFn: () => api<Record<string, string>>(`/parks/${slug}/reports/overview?from=${from}&to=${to}`) });
  const rep = useQuery({ queryKey: ["rep", slug, key, from, to], queryFn: () => api<Rep>(`/parks/${slug}/reports/${key}?from=${from}&to=${to}`) });
  const qs = `from=${from}&to=${to}`;
  if (list.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>;
  const kpi: [string, string][] = ov.data ? [["Ticket sales", fmt(ov.data.ticketSalesMinor)], ["Cargo sales", fmt(ov.data.cargoSalesMinor)], ["Refunds", fmt(ov.data.refundsMinor)], ["Cash (POS)", fmt(ov.data.cashMinor)], ["Online", fmt(ov.data.onlineMinor)],
    ["Vehicles", `${ov.data.available}/${ov.data.vehicles} available`], ["Upcoming trips", ov.data.upcomingTrips], ["Refunds awaiting payout", ov.data.pendingProviderRefunds]] : [];
  const max = Math.max(1, ...(rep.data?.rows.map((r) => Number(r[rep.data!.columns.find((c) => c.money)?.key ?? ""] ?? 0)) ?? [1]));
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Reports" description="Sales, refunds and operations for the selected dates. Export to CSV, Excel or PDF." />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Report" className="" value={key} onChange={(e) => setKey(e.target.value)}>{list.data?.map((r) => <option key={r.key} value={r.key}>{r.title}</option>)}</select>
        <input type="date" aria-label="From" className="" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /><input type="date" aria-label="To" className="" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        {(["csv", "xlsx", "pdf"] as const).map((f) => <a key={f} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" href={`/api/v1/parks/${slug}/reports/${key}?${qs}&format=${f}`}>{f}</a>)}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{ov.isLoading ? [0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-24" />) : kpi.map(([k, v]) => <StatCard key={k} label={k} value={v} />)}</div>
      {rep.data && rep.data.rows.length > 0 && (() => { const cols = rep.data.columns; const x = cols[0].key; const nums = cols.filter((c) => c.key !== x && rep.data!.rows.every((r) => /^-?\d+$/.test(String(r[c.key] ?? "0"))));
        const series = key === "daily-sales" ? nums.filter((c) => c.key !== "net") : nums.slice(0, 1); const colors = ["#1d4ed8", "#0ea5e9", "#f59e0b"];
        return series.length ? <div className="mt-4"><BarChart rows={rep.data.rows} xKey={x} minor={series[0].money} series={series.map((c, i) => ({ key: c.key, label: c.label, color: key === "daily-sales" && c.key === "refunds" ? "#ef4444" : colors[i % 3] }))} /></div> : null; })()}
      <div className="mt-4 overflow-x-auto rounded-[14px] border border-line bg-white shadow-[var(--shadow-card)]">
        <table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{rep.data?.columns.map((c) => <th key={c.key} className="p-2">{c.label}</th>)}</tr></thead>
          <tbody>{rep.data?.rows.map((r, i) => <tr key={i} className="border-t">{rep.data!.columns.map((c, ci) => <td key={c.key} className="p-2">{c.money ? <span className="relative inline-block min-w-24"><span className="absolute inset-y-0 left-0 rounded bg-blue-100" style={{ width: `${Math.max(0, Math.min(100, (Number(r[c.key]) / max) * 100))}%` }} /><span className="relative">{fmt(r[c.key] ?? 0)}</span></span> : String(r[c.key] ?? "")}</td>)}</tr>)}</tbody></table>
        {rep.isLoading && <Skeleton className="my-3 h-24" />}{rep.data?.rows.length === 0 && <p className="p-3 text-muted">No data in this range.</p>}
      </div>
      <Schedules slug={slug!} reportKey={key} />
    </div>);
}

function Schedules({ slug, reportKey }: { slug: string; reportKey: string }) {
  const qc = useQueryClient(); const [freq, setFreq] = useState("WEEKLY"); const [fmtSel, setFmt] = useState("pdf"); const [to, setTo] = useState(""); const [err, setErr] = useState("");
  const list = useQuery({ queryKey: ["sched", slug], queryFn: () => api<any[]>(`/parks/${slug}/reports/schedules/list`) });
  const add = useMutation({ mutationFn: () => api(`/parks/${slug}/reports/schedules`, { method: "POST", body: JSON.stringify({ reportKey, frequency: freq, format: fmtSel, recipients: to.split(/[ ,;]+/).filter(Boolean) }) }), onSuccess: () => { setErr(""); setTo(""); qc.invalidateQueries({ queryKey: ["sched", slug] }); }, onError: () => setErr("Check the email addresses (max 5)") });
  const del = useMutation({ mutationFn: (id: string) => api(`/parks/${slug}/reports/schedules/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["sched", slug] }) });
  return (<section className="mt-6 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Email this report on a schedule</h2>
    <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
      <select aria-label="Frequency" className="" value={freq} onChange={(e) => setFreq(e.target.value)}><option>DAILY</option><option>WEEKLY</option><option>MONTHLY</option></select>
      <select aria-label="Format" className="" value={fmtSel} onChange={(e) => setFmt(e.target.value)}><option value="pdf">PDF</option><option value="xlsx">Excel</option><option value="csv">CSV</option></select>
      <input required placeholder="recipient@example.com, …" className="min-w-64 flex-1" value={to} onChange={(e) => setTo(e.target.value)} /><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60">Schedule</button></form>
    {err && <InlineAlert tone="danger">{err}</InlineAlert>}
    <ul className="mt-2 text-sm">{list.data?.map((s) => <li key={s.id} className="flex justify-between border-t py-1"><span>{s.reportKey} · {s.frequency} · {s.format} · {s.recipients.join(", ")} {s.lastError && <b className="text-danger">(last run failed)</b>}</span><button className="font-medium text-danger hover:underline" onClick={() => del.mutate(s.id)}>Remove</button></li>)}</ul></section>);
}
