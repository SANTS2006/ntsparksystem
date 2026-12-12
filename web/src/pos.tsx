import { useState } from "react";
import { Lock, Play, Receipt } from "lucide-react";
import { Button, Card, ConfirmDialog, InlineAlert, PageHeader, Skeleton } from "./ui/kit";
import { Checkbox, CurrencyField, EmailField, PhoneField, Select, TextField } from "./ui/forms";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { fmt, toMinor } from "./money";

type PosTrip = { id: string; from: string; to: string; departsAt: string; fareMinor: string; currency: string; vehicle: { regNumber: string; category: string }; seats: { label: string; status: string }[] };
type Receipt = { logoUrl?: string | null; address?: string | null; contactPhone?: string | null; footer?: string | null; timezone?: string; park: string; receiptNo: string; reference: string; cashier?: string; method: string; currency: string; grossMinor: string; discountMinor: string; totalMinor: string; at: string; trip: { from: string; to: string; departsAt: string; vehicle: string }; tickets: { number: string; passenger: string; seat: string }[] };

export function Pos() {
  const { slug } = useParams();
  const base = `/parks/${slug}/pos`;
  const qc = useQueryClient();
  const shift = useQuery({ queryKey: ["shift", slug], queryFn: () => api<{ id: string; openingFloatMinor: string } | null>(`${base}/shifts/current`) });
  const trips = useQuery({ queryKey: ["postrips", slug], queryFn: () => api<PosTrip[]>(`${base}/trips`), enabled: !!shift.data, refetchInterval: 10000 });
  const [tripId, setTripId] = useState(""), [picked, setPicked] = useState<string[]>([]), [names, setNames] = useState<Record<string, string>>({});
  const [phone, setPhone] = useState(""), [email, setEmail] = useState(""), [disc, setDisc] = useState(""), [reason, setReason] = useState(""), [cash, setCash] = useState(false);
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID());
  const [float, setFloat] = useState(""), [counted, setCounted] = useState("");
  const [msg, setMsg] = useState(""), [receipt, setReceipt] = useState<Receipt | null>(null), [closeInfo, setCloseInfo] = useState("");
  const trip = trips.data?.find((t) => t.id === tripId);
  const free = new Set(trip?.seats.filter((s) => s.status === "AVAILABLE").map((s) => s.label));
  const seats = picked.filter((s) => free.has(s));
  const gross = trip ? BigInt(trip.fareMinor) * BigInt(seats.length) : 0n;
  const discMinor = disc ? toMinor(disc) : "0";
  const net = discMinor !== null ? gross - BigInt(discMinor) : gross;

  const open = useMutation({ mutationFn: () => { const m = toMinor(float); if (m === null) throw new Error("Enter a valid float"); return api(`${base}/shifts/open`, { method: "POST", body: JSON.stringify({ openingFloatMinor: m }) }); }, onSuccess: () => qc.invalidateQueries({ queryKey: ["shift", slug] }), onError: (e: any) => setMsg(e.message) });
  const close = useMutation({ mutationFn: () => { const m = toMinor(counted); if (m === null) throw new Error("Enter counted cash"); return api<{ status: string; expectedCashMinor: string; discrepancyMinor: string }>(`${base}/shifts/close`, { method: "POST", body: JSON.stringify({ actualCashMinor: m }) }); },
    onSuccess: (r) => { setCloseInfo(`Shift ${r.status}. Expected ${fmt(r.expectedCashMinor)}, discrepancy ${fmt(r.discrepancyMinor)}.`); qc.invalidateQueries({ queryKey: ["shift", slug] }); }, onError: (e: any) => setMsg(e.message) });

  const sell = useMutation({
    mutationFn: async () => {
      if (discMinor === null) throw new Error("Invalid discount");
      const body: any = { clientRef, tripId, seats, passengers: seats.map((s) => names[s] ?? ""), method: "CASH", cashReceivedConfirmed: true, phone: phone || undefined, country: "SL", email: email || undefined };
      if (discMinor !== "0") { body.discountMinor = discMinor; body.discountReason = reason; }
      const s = await api<{ paymentId: string }>(`${base}/sales`, { method: "POST", body: JSON.stringify(body) });
      return api<Receipt>(`${base}/receipts/${s.paymentId}`);
    },
    onSuccess: (r) => { setReceipt(r); setPicked([]); setNames({}); setPhone(""); setEmail(""); setDisc(""); setReason(""); setCash(false); setClientRef(crypto.randomUUID()); setMsg(""); qc.invalidateQueries({ queryKey: ["postrips", slug] }); },
    onError: (e: any) => { setMsg(e.message); qc.invalidateQueries({ queryKey: ["postrips", slug] }); }, // clientRef kept → a retry can't double-sell
  });

  const [confirmClose, setConfirmClose] = useState(false);
  if (shift.isLoading) return <div className="grid gap-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>;
  if (shift.isError) return <InlineAlert tone="danger">Please sign in with a staff account.</InlineAlert>;

  if (!shift.data) return (
    <div className="mx-auto max-w-md"><PageHeader title="Open your shift" description="Count the cash in your drawer and enter it as the opening float to start selling." />
      {closeInfo && <div className="mb-4"><InlineAlert tone="info">{closeInfo}</InlineAlert></div>}
      <Card><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); open.mutate(); }}>
        <CurrencyField required label="Opening cash float" value={float} onValue={setFloat} hint="Cash in the drawer at the start of your shift" />
        {msg && <InlineAlert tone="danger">{msg}</InlineAlert>}
        <Button type="submit" size="lg" loading={open.isPending} icon={Play}>Open shift</Button></form></Card></div>);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="print:hidden">
        <PageHeader title="Ticket sale" description="Cash sale at the counter. Pick a trip, choose seats, then take payment." />
        <Card title="1 · Trip">
          <Select label="Trip" value={tripId} onChange={(v) => { setTripId(v); setPicked([]); }} placeholder="Select a trip…" searchable
            options={(trips.data ?? []).map((t) => ({ value: t.id, label: `${t.from} → ${t.to}`, hint: `${new Date(t.departsAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })} · ${fmt(t.fareMinor, t.currency)} · ${t.vehicle.regNumber} · ${t.seats.filter((s) => s.status === "AVAILABLE").length} free` }))} loading={trips.isLoading} />
        </Card>
        {trip && <Card className="mt-5" title="2 · Seats" description={`${seats.length} selected · up to 8`} actions={<div className="flex gap-3 text-xs text-muted"><span className="flex items-center gap-1"><i className="h-3 w-3 rounded border bg-white" />Free</span><span className="flex items-center gap-1"><i className="h-3 w-3 rounded bg-brand-600" />Yours</span><span className="flex items-center gap-1"><i className="h-3 w-3 rounded bg-slate-200" />Taken</span></div>}>
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-8" role="group" aria-label="Seats">
            {trip.seats.map((s) => { const on = seats.includes(s.label); const ok = s.status === "AVAILABLE";
              return <button key={s.label} type="button" disabled={!ok} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== s.label) : picked.length < 8 ? [...picked, s.label] : picked)}
                className={`h-12 rounded-xl border text-sm font-semibold ${on ? "border-brand-600 bg-brand-600 text-white shadow-md" : ok ? "border-line-strong bg-white text-ink hover:border-brand-500 hover:bg-brand-50" : "border-transparent bg-slate-200 text-slate-400 line-through"}`}>{s.label}</button>; })}</div></Card>}
        {seats.length > 0 && trip && (
          <form className="mt-5" onSubmit={(e) => { e.preventDefault(); setMsg(""); sell.mutate(); }}>
            <Card title="3 · Passengers & payment">
              <div className="grid gap-4">
                <div className="grid gap-3 sm:grid-cols-2">{seats.map((s) => <TextField key={s} required minLength={2} label={`Seat ${s} passenger`} placeholder="Full name" value={names[s] ?? ""} onChange={(e) => setNames({ ...names, [s]: e.target.value })} />)}</div>
                <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
                  <PhoneField label="Phone (SMS ticket)" value={phone} onChange={(e) => setPhone(e.target.value)} />
                  <EmailField label="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} />
                  <CurrencyField currency={trip.currency} label="Discount (optional)" value={disc} onValue={setDisc} />
                  <TextField label="Discount reason" required={!!disc} placeholder="Why is a discount given?" value={reason} onChange={(e) => setReason(e.target.value)} />
                </div>
                <div className="flex items-center justify-between rounded-xl bg-brand-50 px-4 py-3"><span className="text-sm font-medium text-brand-800">Total to collect</span><span className="text-2xl font-bold text-ink">{fmt(net < 0n ? 0n : net, trip.currency)}</span></div>
                <Checkbox checked={cash} onChange={(e) => setCash(e.target.checked)} label="I have received this cash amount" />
                {msg && <InlineAlert tone="danger">{msg}</InlineAlert>}
                <Button type="submit" size="lg" disabled={!cash || net < 0n} loading={sell.isPending} icon={Receipt} className="!bg-emerald-600 hover:!bg-emerald-700">Complete sale &amp; issue tickets</Button></div></Card>
          </form>)}
        {msg && !(seats.length > 0 && trip) && <div className="mt-4"><InlineAlert tone="danger">{msg}</InlineAlert></div>}
      </section>

      <aside className="print:hidden"><Card title="Your shift" description={`Opened with float ${fmt(shift.data.openingFloatMinor)}`}>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); setConfirmClose(true); }}>
          <CurrencyField required label="Counted cash" value={counted} onValue={setCounted} hint="Count the drawer before closing" />
          <Button type="submit" variant="secondary" className="!border-red-300 !text-red-700 hover:!bg-red-50" icon={Lock}>Close shift</Button></form></Card></aside>
      <ConfirmDialog open={confirmClose} danger title="Close your shift?" message="This cannot be edited afterwards. Make sure the counted cash is correct." confirmLabel="Close shift" loading={close.isPending} onClose={() => setConfirmClose(false)} onConfirm={() => { close.mutate(undefined, { onSettled: () => setConfirmClose(false) }); }} />
      {receipt && <ReceiptView r={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function ReceiptView({ r, onClose }: { r: Receipt; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4 print:static print:bg-transparent print:p-0">
      <div className="max-h-full w-[80mm] max-w-full overflow-auto rounded bg-white p-4 font-mono text-xs shadow-xl print:shadow-none" id="receipt">
        {r.logoUrl && <img src={r.logoUrl} alt="" className="mx-auto mb-1 max-h-12 object-contain grayscale" />}<p className="text-center text-sm font-bold">{r.park}</p>{(r.address || r.contactPhone) && <p className="text-center">{[r.address, r.contactPhone].filter(Boolean).join(" · ")}</p>}<p className="text-center">RECEIPT {r.receiptNo}</p><hr className="my-2" />
        <p>Ref: {r.reference}</p><p>{new Date(r.at).toLocaleString()}</p><p>Cashier: {r.cashier}</p><hr className="my-2" />
        <p>{r.trip.from} → {r.trip.to}</p><p>Departs: {new Date(r.trip.departsAt).toLocaleString()}</p><p>Vehicle: {r.trip.vehicle}</p>
        {r.tickets.map((t) => <p key={t.number}>{t.number} · Seat {t.seat} · {t.passenger}</p>)}<hr className="my-2" />
        <p>Subtotal {fmt(r.grossMinor, r.currency)}</p>{r.discountMinor !== "0" && <p>Discount -{fmt(r.discountMinor, r.currency)}</p>}
        <p className="text-sm font-bold">TOTAL {fmt(r.totalMinor, r.currency)}</p><p>Paid by {r.method} — PAID</p>
        <div className="mt-3 flex gap-2 print:hidden"><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60 flex-1" onClick={() => window.print()}>Print</button><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50 flex-1" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
