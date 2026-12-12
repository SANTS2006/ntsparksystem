import { useState } from "react";
import { ask, askText } from "./ui/kit";
import { InlineAlert } from "./ui/kit";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { fmt, toMinor } from "./money";

export function Expenses() {
  const { slug } = useParams(); const qc = useQueryClient();
  const [f, setF] = useState({ category: "Fuel", description: "", amount: "", incurredOn: new Date().toISOString().slice(0, 10) }); const [err, setErr] = useState("");
  const list = useQuery({ queryKey: ["exp", slug], queryFn: () => api<any[]>(`/parks/${slug}/expenses`) });
  const add = useMutation({ mutationFn: () => { const m = toMinor(f.amount); if (!m || m === "0") throw new Error("Enter a positive amount"); return api(`/parks/${slug}/expenses`, { method: "POST", body: JSON.stringify({ category: f.category, description: f.description, amountMinor: m, incurredOn: f.incurredOn }) }); },
    onSuccess: () => { setErr(""); setF({ ...f, description: "", amount: "" }); qc.invalidateQueries({ queryKey: ["exp", slug] }); }, onError: (e: any) => setErr(e.message) });
  const rev = useMutation({ mutationFn: async (id: string) => { const reason = (await askText("Reason for reversal:")); if (!reason) throw new Error("Reason required"); return api(`/parks/${slug}/expenses/${id}/reverse`, { method: "POST", body: JSON.stringify({ reason }) }); }, onSuccess: () => qc.invalidateQueries({ queryKey: ["exp", slug] }), onError: (e: any) => setErr(e.message) });
  if (list.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>;
  return (
    <div className="mx-auto max-w-4xl p-4"><h1 className="text-2xl font-bold text-ink">Expenses</h1>
      <form className="mt-3 grid gap-2 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <input required placeholder="Category" className="" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
        <input required placeholder="Description" className="sm:col-span-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <input required inputMode="decimal" placeholder="Amount" className="" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <input required type="date" className="" value={f.incurredOn} onChange={(e) => setF({ ...f, incurredOn: e.target.value })} />
        <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60 sm:col-span-5" disabled={add.isPending}>Record expense</button></form>
      {err && <InlineAlert tone="danger">{err}</InlineAlert>}
      <ul className="mt-3 grid gap-2">{list.data?.map((e) => <li key={e.id} className="flex items-center justify-between rounded bg-white p-2 text-sm shadow-sm"><span>{e.incurredOn.slice(0, 10)} · {e.category} · {e.description}</span><span>{fmt(e.amountMinor)}{!e.reversesId && !e.description.startsWith("REVERSAL") && <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50 ml-2" onClick={() => rev.mutate(e.id)}>Reverse</button>}</span></li>)}</ul>
    </div>);
}

export function MyBookings() {
  const q = useQuery({ queryKey: ["mine"], queryFn: () => api<any[]>("/bookings/mine") });
  if (q.isError) return <p className="p-6">Please sign in to see your bookings.</p>;
  return (
    <div className="mx-auto max-w-3xl"><h1 className="text-2xl font-bold text-ink">My bookings</h1>
      <ul className="mt-3 grid gap-3">{q.data?.map((b) => <li key={b.reference} className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><p className="font-semibold">{b.park}: {b.from} → {b.to}</p>
        <p className="text-sm text-muted">{new Date(b.departsAt).toLocaleString()} · {b.reference} · {b.status} · {fmt(b.totalMinor, b.currency)}</p>
        {b.tickets.map((t: any) => <a key={t.number} className="mr-3 text-sm font-medium text-brand-600 hover:underline" href={`/api/v1/tickets/pdf/${t.verifyToken}`}>Ticket {t.number}</a>)}</li>)}</ul>
      {q.data?.length === 0 && <p className="mt-3 text-muted">No bookings yet.</p>}</div>);
}
