import { useState } from "react";
import { ask, askText } from "./ui/kit";
import { InlineAlert } from "./ui/kit";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { fmt, toMinor } from "./money";

type Row = { ticketId: string; ticketNo: string; reference: string; passenger: string; seat: string; phone?: string; paid: boolean; source: string; boarding: string };
type M = { trip: { status: string; departsAt: string; vehicle: string; locked: boolean }; summary: Record<string, number | string>; rows: Row[] };
const NEXT: Record<string, string[]> = { SCHEDULED: ["BOARDING"], DELAYED: ["BOARDING"], BOARDING: ["READY"], READY: ["DEPARTED"], DEPARTED: ["ARRIVED"], IN_TRANSIT: ["ARRIVED"], ARRIVED: ["COMPLETED"] };

export function ManifestPage() {
  const { slug, id } = useParams();
  const base = `/parks/${slug}/trips/${id}`;
  const qc = useQueryClient();
  const [q, setQ] = useState(""), [err, setErr] = useState("");
  const m = useQuery({ queryKey: ["manifest", id], queryFn: () => api<M>(`${base}/manifest`), refetchInterval: 10000 });
  const cargo = useQuery({ queryKey: ["cargo", id], queryFn: () => api<any[]>(`${base}/cargo`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["manifest", id] }); qc.invalidateQueries({ queryKey: ["cargo", id] }); };
  const fail = (e: any) => setErr(e.message);
  const board = useMutation({ mutationFn: async (a: { t: string; status: string }) => { const locked = m.data!.trip.locked; const reason = locked ? (await askText("Reason for correction (audited):")) : undefined; if (locked && !reason) throw new Error("Reason required");
    return api(`${base}/manifest/tickets/${a.t}/${locked ? "correction" : "boarding"}`, { method: "POST", body: JSON.stringify({ status: a.status, reason }) }); }, onSuccess: refresh, onError: fail });
  const move = useMutation({ mutationFn: (to: string) => api(`${base}/status`, { method: "POST", body: JSON.stringify({ to }) }), onSuccess: refresh, onError: fail });
  const [c, setC] = useState({ description: "", category: "General", quantity: "1", weightKg: "", ownerName: "", ownerPhone: "", destination: "", fee: "" });
  const addCargo = useMutation({ mutationFn: () => { const fee = toMinor(c.fee); if (fee === null) throw new Error("Invalid fee");
    return api(`${base}/cargo`, { method: "POST", body: JSON.stringify({ ...c, quantity: Number(c.quantity), weightKg: Number(c.weightKg), feeMinor: Number(fee) }) }); }, onSuccess: () => { refresh(); setErr(""); }, onError: fail });
  const [inc, setInc] = useState({ type: "DELAY", description: "" });
  const report = useMutation({ mutationFn: () => api(`${base}/incidents`, { method: "POST", body: JSON.stringify(inc) }), onSuccess: () => { setInc({ ...inc, description: "" }); setErr("Incident reported."); }, onError: fail });
  const pay = useMutation({ mutationFn: (cid: string) => api(`${base}/cargo/${cid}/pay`, { method: "POST" }), onSuccess: refresh, onError: fail });

  if (!m.data) return <p className="p-6">{m.isError ? "Not available." : "Loading…"}</p>;
  const { trip, summary, rows } = m.data;
  const shown = rows.filter((r) => `${r.passenger} ${r.ticketNo} ${r.reference} ${r.seat}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h1 className="text-2xl font-bold text-ink">Manifest · {trip.vehicle} <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">{trip.status}</span>{trip.locked && <span className="ml-2 text-sm text-amber-700">locked</span>}</h1>
        <div className="flex gap-2">{(NEXT[trip.status] ?? []).map((s) => <button key={s} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60" onClick={async () => (await ask(`Set trip to ${s}?`)) && move.mutate(s)}>{s}</button>)}<button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={async () => window.print()}>Print</button>{["pdf", "xlsx", "csv"].map((f) => <a key={f} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" href={`/api/v1/parks/${slug}/trips/${id}/manifest.${f}`}>{f}</a>)}</div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm sm:grid-cols-6">{[["Capacity", summary.capacity], ["Booked", summary.booked], ["Boarded", summary.boarded], ["Available", summary.available], ["Paid", fmt(summary.paidMinor as string)], ["Unpaid", fmt(summary.unpaidMinor as string)]].map(([k, v]) => <div key={String(k)} className="rounded bg-white p-2 shadow-sm"><dt className="text-muted">{k}</dt><dd className="font-semibold">{String(v)}</dd></div>)}</dl>
      <input placeholder="Search passenger, ticket, seat…" className="mt-3 w-full print:hidden" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-3 overflow-x-auto rounded-[14px] border border-line bg-white shadow-[var(--shadow-card)]"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{["Seat", "Passenger", "Ticket", "Phone", "Source", "Paid", "Status", ""].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{shown.map((r) => <tr key={r.ticketId} className="border-t"><td className="p-2">{r.seat}</td><td>{r.passenger}</td><td className="font-mono text-xs">{r.ticketNo}</td><td>{r.phone ?? "—"}</td><td>{r.source}</td><td>{r.paid ? "Yes" : "No"}</td><td>{r.boarding}</td>
          <td className="space-x-1 p-2 print:hidden">{["BOARDED", "NO_SHOW"].filter((s) => s !== r.boarding).map((s) => <button key={s} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={() => board.mutate({ t: r.ticketId, status: s })}>{s === "BOARDED" ? "Board" : "No-show"}</button>)}</td></tr>)}</tbody></table></div>
      <form className="mt-4 flex flex-wrap gap-2 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)] print:hidden" onSubmit={(e) => { e.preventDefault(); report.mutate(); }}><select aria-label="Incident type" className="" value={inc.type} onChange={(e) => setInc({ ...inc, type: e.target.value })}>{["DELAY", "BREAKDOWN", "ACCIDENT", "OTHER"].map((t) => <option key={t}>{t}</option>)}</select><input required minLength={3} placeholder="Describe the incident" className="min-w-48 flex-1" value={inc.description} onChange={(e) => setInc({ ...inc, description: e.target.value })} /><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition border border-amber-400 bg-white text-amber-800 hover:bg-amber-50">Report incident</button></form>
      {err && <InlineAlert tone="danger">{err}</InlineAlert>}
      <h2 className="mt-8 text-lg font-bold">Cargo {["pdf", "xlsx"].map((f) => <a key={f} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50 ml-2" href={`/api/v1/parks/${slug}/trips/${id}/cargo.${f}`}>{f}</a>)} <span className="text-sm font-normal text-muted">({String(summary.cargoItems)} items)</span></h2>
      <ul className="mt-2 grid gap-2">{cargo.data?.map((x) => <li key={x.id} className="flex items-center justify-between rounded bg-white p-2 text-sm shadow-sm"><span>{x.reference} · {x.description} · {x.weightKg} kg · {x.ownerName}</span><span>{fmt(x.feeMinor, x.currency)} {x.paymentStatus === "PAID" ? "✓ paid" : <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50 ml-2" onClick={() => pay.mutate(x.id)}>Take cash</button>}</span></li>)}</ul>
      {!trip.locked && <form className="mt-3 grid gap-2 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:grid-cols-4 print:hidden" onSubmit={(e) => { e.preventDefault(); addCargo.mutate(); }}>
        {([["description", "Description"], ["category", "Category"], ["quantity", "Qty"], ["weightKg", "Weight kg"], ["ownerName", "Owner"], ["ownerPhone", "Owner phone"], ["destination", "Destination"], ["fee", "Fee"]] as const).map(([k, p]) =>
          <input key={k} required placeholder={p} inputMode={["quantity", "weightKg", "fee"].includes(k) ? "decimal" : undefined} className="" value={(c as any)[k]} onChange={(e) => setC({ ...c, [k]: e.target.value })} />)}
        <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 sm:col-span-4" disabled={addCargo.isPending}>Receive cargo</button></form>}
    </div>
  );
}
