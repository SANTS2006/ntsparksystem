import { useState } from "react";
import { InlineAlert } from "./ui/kit";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, uploadFile } from "./api";
import { fmt } from "./money";

const inp = "rounded border p-2", btn = "rounded bg-[#1d4ed8] px-3 py-2 font-semibold text-white disabled:opacity-60";
const sev: Record<string, string> = { HIGH: "bg-red-100 text-red-700", MEDIUM: "bg-amber-100 text-amber-800", LOW: "bg-slate-100 text-slate-700" };
type Finding = { type: string; severity: string; ref: string; detail: string; amountMinor: string | null; paymentId?: string };
type Run = { id: string; label: string; rowCount: number; matchedCount: number; findingCount: number; parseErrors: number; createdAt: string };
type Item = { id: string; type: string; ref: string; providerAmountMinor: string | null; platformAmountMinor: string | null; detail: string; resolution: string; note: string | null };
const today = () => new Date().toISOString().slice(0, 10), ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);

export function Reconciliation() {
  const { slug } = useParams(); const [tab, setTab] = useState<"checks" | "statements">("checks");
  return (
    <div className="mx-auto max-w-5xl"><div className="flex items-center justify-between"><h1 className="text-2xl font-bold text-ink">Reconciliation</h1><Link className="font-medium text-brand-600 hover:underline" to={`/park/${slug}`}>← Dashboard</Link></div>
      <div role="tablist" className="mt-3 flex gap-2">{(["checks", "statements"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded px-3 py-1 ${tab === t ? "bg-[#1d4ed8] text-white" : "border bg-white"}`}>{t === "checks" ? "Integrity checks" : "Provider statements"}</button>)}</div>
      {tab === "checks" ? <Checks slug={slug!} /> : <Statements slug={slug!} />}
    </div>);
}

function Checks({ slug }: { slug: string }) {
  const qc = useQueryClient(); const [from, setFrom] = useState(ago(30)), [to, setTo] = useState(today()); const [msg, setMsg] = useState("");
  const q = useQuery({ queryKey: ["rc-checks", slug, from, to], queryFn: () => api<{ range: string; clean: boolean; counts: Record<string, number>; findings: Finding[] }>(`/parks/${slug}/reconciliation/checks?from=${from}&to=${to}`) });
  const recheck = useMutation({ mutationFn: (id: string) => api<{ status: string }>(`/parks/${slug}/reconciliation/payments/${id}/recheck`, { method: "POST" }), onSuccess: (r) => { setMsg(`Provider re-checked: payment is now ${r.status}.`); qc.invalidateQueries({ queryKey: ["rc-checks"] }); }, onError: (e: any) => setMsg(e.message) });
  if (q.isError) return <p className="mt-4 text-danger">Not available for your role.</p>;
  return (<section className="mt-3">
    <div className="flex flex-wrap items-end gap-2 text-sm"><label>From<input type="date" className={inp + " ml-1"} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label><label>To<input type="date" className={inp + " ml-1"} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label></div>
    {q.isLoading && <p className="mt-3">Checking…</p>}{msg && <p role="status" className="mt-2 text-sm">{msg}</p>}
    {q.data?.clean && <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">All checks passed for {q.data.range}.</p>}
    {q.data && !q.data.clean && <>
      <p className="mt-3 text-sm text-body">{Object.entries(q.data.counts).map(([k, n]) => `${k.replace(/_/g, " ").toLowerCase()}: ${n}`).join(" · ")}</p>
      <ul className="mt-2 grid gap-2">{q.data.findings.map((f, i) => <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-3 text-sm shadow-sm">
        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${sev[f.severity]}`}>{f.severity}</span><b>{f.type.replace(/_/g, " ")}</b><span className="font-mono">{f.ref}</span>{f.amountMinor && <span>{fmt(f.amountMinor)}</span>}
        <span className="basis-full text-body">{f.detail}</span>
        {f.type === "STUCK_PAYMENT" && f.paymentId && <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" disabled={recheck.isPending} onClick={() => { setMsg(""); recheck.mutate(f.paymentId!); }}>Re-check with provider</button>}</li>)}</ul></>}
    <p className="mt-3 text-xs text-muted">Checks are read-only. Nothing is changed automatically; money differences must be investigated and corrected through the normal refund / adjustment process.</p>
  </section>);
}

function Statements({ slug }: { slug: string }) {
  const qc = useQueryClient(); const [from, setFrom] = useState(ago(7)), [to, setTo] = useState(today()), [unit, setUnit] = useState("major"); const [msg, setMsg] = useState(""); const [open, setOpen] = useState<string | null>(null);
  const runs = useQuery({ queryKey: ["rc-runs", slug], queryFn: () => api<Run[]>(`/parks/${slug}/reconciliation/runs`) });
  const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  const submit = async () => { if (!file) return; setBusy(true); setMsg(""); try { const r = await uploadFile<{ id: string; rows: number; matched: number; findings: number; skippedLines: string[] }>(`/parks/${slug}/reconciliation/statements`, file, { from, to, amountUnit: unit }); setMsg(`${r.rows} rows read: ${r.matched} matched, ${r.findings} to review${r.skippedLines.length ? `, ${r.skippedLines.length} line(s) skipped (${r.skippedLines[0]})` : ""}.`); setOpen(r.id); qc.invalidateQueries({ queryKey: ["rc-runs"] }); } catch (e: any) { setMsg(e.message); } finally { setBusy(false); } };
  return (<section className="mt-3 grid gap-3">
    <form className="grid gap-2 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <label className="text-xs text-muted">Statement from<input type="date" required className={inp + " w-full"} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label className="text-xs text-muted">to<input type="date" required className={inp + " w-full"} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <label className="text-xs text-muted">Amounts are in<select className={inp + " w-full"} value={unit} onChange={(e) => setUnit(e.target.value)}><option value="major">Whole currency (150.00)</option><option value="minor">Minor units (15000)</option></select></label>
      <label className="text-xs text-muted">CSV file (max 1 MB)<input required type="file" accept=".csv,text/csv" className="w-full text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      <button className={btn + " sm:col-span-4"} disabled={busy || !file}>{busy ? "Matching…" : "Upload & reconcile"}</button>
      <p className="text-xs text-muted sm:col-span-4">Needs a reference column (checkout session id or booking reference like BK…) and an amount column; status and date are optional. Only Monime payments are compared.</p></form>
    {msg && <p role="status" className="text-sm">{msg}</p>}
    <ul className="grid gap-2">{runs.data?.map((r) => <li key={r.id} className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><button className="flex w-full flex-wrap justify-between gap-2 text-left text-sm" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}><b>{r.label}</b><span>{r.rowCount} rows · {r.matchedCount} matched · <span className={r.findingCount ? "font-semibold text-amber-700" : "text-green-700"}>{r.findingCount} to review</span> · {new Date(r.createdAt).toLocaleDateString()}</span></button>{open === r.id && <Items slug={slug} id={r.id} />}</li>)}</ul>
    {runs.data?.length === 0 && <p className="text-sm text-muted">No statements uploaded yet.</p>}
  </section>);
}

function Items({ slug, id }: { slug: string; id: string }) {
  const qc = useQueryClient(); const q = useQuery({ queryKey: ["rc-items", id], queryFn: () => api<{ items: Item[] }>(`/parks/${slug}/reconciliation/runs/${id}`) });
  const [note, setNote] = useState<Record<string, string>>({}); const [err, setErr] = useState("");
  const resolve = useMutation({ mutationFn: (v: { id: string; resolution: string }) => api(`/parks/${slug}/reconciliation/items/${v.id}/resolve`, { method: "POST", body: JSON.stringify({ resolution: v.resolution, note: note[v.id] ?? "" }) }), onSuccess: () => { setErr(""); qc.invalidateQueries({ queryKey: ["rc-items", id] }); }, onError: (e: any) => setErr(e.status === 422 ? "Add a note (at least 3 characters) explaining the outcome." : e.message) });
  return (<div className="mt-2 border-t pt-2">{err && <InlineAlert tone="danger">{err}</InlineAlert>}
    {q.data?.items.length === 0 && <p className="text-sm text-green-700">Everything matched.</p>}
    <ul className="grid gap-2">{q.data?.items.map((i) => <li key={i.id} className="rounded border p-2 text-sm"><div className="flex flex-wrap items-center gap-2"><b>{i.type.replace(/_/g, " ")}</b><span className="font-mono">{i.ref}</span>
      <span>provider {i.providerAmountMinor ? fmt(i.providerAmountMinor) : "—"} · platform {i.platformAmountMinor ? fmt(i.platformAmountMinor) : "—"}</span><span className={`ml-auto rounded px-2 text-xs ${i.resolution === "OPEN" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"}`}>{i.resolution}</span></div>
      <p className="text-body">{i.detail}</p>{i.note && <p className="text-slate-800">Note: {i.note}</p>}
      {i.resolution === "OPEN" && <div className="mt-1 flex flex-wrap gap-2"><input aria-label="Resolution note" placeholder="What was done / why ignored" className={inp + " min-w-0 flex-1"} value={note[i.id] ?? ""} onChange={(e) => setNote({ ...note, [i.id]: e.target.value })} /><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={() => resolve.mutate({ id: i.id, resolution: "RESOLVED" })}>Resolved</button><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={() => resolve.mutate({ id: i.id, resolution: "IGNORED" })}>Ignore</button></div>}</li>)}</ul></div>);
}
