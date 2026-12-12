import { useState } from "react";
import { ask, askText } from "./ui/kit";
import { InlineAlert } from "./ui/kit";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { fmt } from "./money";

const inp = "rounded border p-2", btn = "rounded bg-[#1d4ed8] px-3 py-2 font-semibold text-white disabled:opacity-60";
type Look = { reference: string; status: string; departsAt: string; tripStatus: string; tickets: { number: string; passenger: string; seatLabel: string | null }[]; payments: { id: string; method: string; status: string; amountMinor: string; currency: string; refund: { status: string; reference: string } | null; providerRefundable: boolean }[] };
type R = { id: string; reference: string; bookingReference?: string; amountMinor: string; status: string; reason: string; providerRef: string | null; createdAt: string; contact: string | null; canConfirm: boolean };

export function RefundDesk() {
  const { slug } = useParams(); const qc = useQueryClient(); const base = `/parks/${slug}/pos`;
  const [ref, setRef] = useState(""), [look, setLook] = useState<Look | null>(null), [reason, setReason] = useState(""), [msg, setMsg] = useState(""), [lookErr, setLookErr] = useState("");
  const list = useQuery({ queryKey: ["refunds", slug], queryFn: () => api<R[]>(`${base}/refunds`) });
  const find = useMutation({ mutationFn: () => api<Look>(`${base}/refunds/lookup?reference=${encodeURIComponent(ref.trim().toUpperCase())}`), onSuccess: (d) => { setLook(d); setLookErr(""); }, onError: (e: any) => { setLook(null); setLookErr(e.status === 404 ? "No booking with that reference." : e.status === 403 ? "You can't request refunds." : "Enter a booking reference like BK1A2B3C4D."); } });
  const request = useMutation({ mutationFn: (paymentId: string) => api(`${base}/refunds/provider`, { method: "POST", body: JSON.stringify({ paymentId, reason }) }), onSuccess: () => { setMsg("Refund requested. The seats were released; pay the customer back, then confirm below."); setLook(null); setRef(""); setReason(""); qc.invalidateQueries({ queryKey: ["refunds"] }); }, onError: (e: any) => setMsg(e.message) });
  const pending = list.data?.filter((r) => r.status === "PENDING_PROVIDER") ?? [], done = list.data?.filter((r) => r.status === "COMPLETED") ?? [];
  if (list.isError) return <InlineAlert tone="danger">The refund desk is available to managers, admins and accountants.</InlineAlert>;
  return (
    <div className="mx-auto grid max-w-4xl gap-4 p-4"><div className="flex justify-between"><h1 className="text-2xl font-bold text-ink">Online refunds</h1><Link className="font-medium text-brand-600 hover:underline" to={`/park/${slug}`}>← Dashboard</Link></div>
      <p className="rounded bg-blue-50 p-2 text-sm text-blue-900">Monime has no refund API. Requesting a refund here releases the seats and records the debt. Pay the customer back yourself (Monime dashboard or another channel), then enter the provider reference to confirm. Nothing is marked refunded until you confirm.</p>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Request a refund</h2>
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setMsg(""); find.mutate(); }}><input required placeholder="Booking reference (BK…)" className={inp + " w-56 font-mono uppercase"} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={10} /><button className={btn} disabled={find.isPending}>Find booking</button></form>
        {lookErr && <InlineAlert tone="danger">{lookErr}</InlineAlert>}
        {look && <div className="mt-3 text-sm"><p><b>{look.reference}</b> · booking {look.status} · departs {new Date(look.departsAt).toLocaleString()} ({look.tripStatus})</p><p className="text-body">{look.tickets.map((t) => `${t.passenger} (${t.seatLabel ?? "-"})`).join(", ")}</p>
          <ul className="mt-2 grid gap-2">{look.payments.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-2 rounded border p-2"><span>{p.method}</span><span>{fmt(p.amountMinor, p.currency)}</span><span className="text-xs text-muted">{p.status}</span>
            {p.refund ? <span className="text-xs text-amber-700">Refund {p.refund.reference}: {p.refund.status}</span> : p.method !== "MONIME" ? <span className="text-xs text-muted">Cash refunds are done at the POS by the cashier on shift.</span> : !p.providerRefundable ? <span className="text-xs text-muted">Not refundable</span> : (
              <form className="ml-auto flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if ((await ask(`Refund ${fmt(p.amountMinor, p.currency)} for ${look.reference}? The booking is cancelled and seats are released.`))) request.mutate(p.id); }}>
                <input required minLength={3} maxLength={300} placeholder="Reason" className={inp} value={reason} onChange={(e) => setReason(e.target.value)} /><button className={btn} disabled={request.isPending}>Request refund</button></form>)}</li>)}</ul></div>}</section>
      <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Awaiting payout ({pending.length})</h2>
        {pending.length === 0 && <p className="text-sm text-muted">Nothing waiting.</p>}<ul className="mt-2 grid gap-2">{pending.map((r) => <Pending key={r.id} r={r} base={base} />)}</ul></section>
      <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Completed</h2><ul className="mt-2 text-sm">{done.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 border-t py-1"><span><b>{r.bookingReference}</b> · {fmt(r.amountMinor)} · {r.reason}</span><span className="font-mono text-xs">{r.providerRef} · {new Date(r.createdAt).toLocaleDateString()}</span></li>)}</ul></section>
    </div>);
}

function Pending({ r, base }: { r: R; base: string }) {
  const qc = useQueryClient(); const [pr, setPr] = useState(""), [amt, setAmt] = useState(""), [err, setErr] = useState("");
  const age = Math.floor((Date.now() - new Date(r.createdAt).getTime()) / 86_400_000);
  const confirmIt = useMutation({ mutationFn: () => { const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amt.trim()); if (!m) throw new Error("Enter the amount you paid, e.g. 150.00"); return api(`${base}/refunds/${r.id}/confirm`, { method: "POST", body: JSON.stringify({ providerRef: pr, amountMinor: String(BigInt(m[1]) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0")) }) }); }, onSuccess: () => qc.invalidateQueries({ queryKey: ["refunds"] }), onError: (e: any) => setErr(e.status === 403 ? "A different person from the requester must confirm this payout." : e.status === 422 ? "The amount doesn't match this refund." : e.status === 409 ? "That provider reference was already used." : e.message) });
  return (<li className="rounded border p-2 text-sm"><div className="flex flex-wrap items-center gap-2"><b>{r.bookingReference}</b><span>{fmt(r.amountMinor)}</span><span className="text-body">{r.reason}</span>{r.contact && <span className="text-muted">Customer: {r.contact}</span>}{age >= 3 && <span className="rounded bg-red-100 px-2 text-xs text-red-700">{age} days waiting</span>}</div>
    {r.canConfirm ? <form className="mt-2 flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); setErr(""); if ((await ask(`Confirm you have paid ${amt} back to the customer?`))) confirmIt.mutate(); }}>
      <input required placeholder="Provider payout reference" className={inp + " min-w-0 flex-1"} minLength={3} value={pr} onChange={(e) => setPr(e.target.value)} /><input required inputMode="decimal" placeholder="Amount paid" className={inp + " w-32"} value={amt} onChange={(e) => setAmt(e.target.value)} /><button className={btn} disabled={confirmIt.isPending}>Confirm payout</button></form>
      : <p className="mt-1 text-xs text-muted">Waiting for another authorised person to confirm (you requested this refund).</p>}{err && <p role="alert" className="mt-1 text-danger">{err}</p>}</li>);
}
