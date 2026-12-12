import { Loading } from "./ui/kit";
import { PhoneField, Select, TextField } from "./ui/forms";
import { Mark } from "./layout/Shell";
import { roleCan, useMe } from "./layout/Frames";
import { useEffect, useState } from "react";
import { Banknote, Bus, CalendarClock, ScanLine, Ticket, Users2, Wallet } from "lucide-react";
import { Button, Card, EmptyState, InlineAlert, PageHeader, Skeleton, StatCard, StatusBadge } from "./ui/kit";
import { Donut } from "./ui/charts";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { FileUpload } from "./FileUpload";
import { fmt } from "./money";

const inp = "rounded border p-2 w-full";
const btn = "rounded bg-[#1d4ed8] p-2 font-semibold text-white disabled:opacity-60";

type Layout = { cols: number; cells: (string | null)[] };
const renumber = (l: Layout): Layout => { let n = 0; return { ...l, cells: l.cells.map((c) => (c === null ? null : String(++n))) }; };
const grid = (cols: number, rows: number, aisleAt?: number): Layout => { let n = 0; return { cols, cells: Array.from({ length: cols * rows }, (_, i) => (aisleAt !== undefined && i % cols === aisleAt ? null : String(++n))) }; };

/** Seat-layout editor: each cell is a seat label; leave it empty for an aisle/gap. Saving also sets the vehicle's capacity. */
export function LayoutEditor({ slug, id, locked }: { slug: string; id: string; locked: boolean }) {
  const qc = useQueryClient(); const [l, setL] = useState<Layout | null>(null); const [msg, setMsg] = useState(""); const [rows, setRows] = useState(5);
  const q = useQuery({ queryKey: ["vl", id], queryFn: () => api<Layout>(`/parks/${slug}/fleet/vehicles/${id}/layout`) });
  useEffect(() => { if (q.data) { setL(q.data); setRows(q.data.cells.length / q.data.cols); } }, [q.data]);
  const save = useMutation({ mutationFn: () => api<{ capacity: number }>(`/parks/${slug}/fleet/vehicles/${id}/layout`, { method: "PUT", body: JSON.stringify(l) }), onSuccess: (r) => { setMsg(`Saved — ${r.capacity} seats.`); qc.invalidateQueries({ queryKey: ["fleet"] }); qc.invalidateQueries({ queryKey: ["vl", id] }); }, onError: (e: any) => setMsg(e.message) });
  if (!l) return null;
  const labels = l.cells.filter(Boolean) as string[]; const dup = labels.length !== new Set(labels.map((x) => x.toUpperCase())).size;
  const resize = (cols: number, r: number) => { const cells = Array.from({ length: cols * r }, (_, i) => { const row = Math.floor(i / l.cols), col = i % l.cols; return col < l.cols && cols >= 0 && row < l.cells.length / l.cols && col < cols ? l.cells[row * l.cols + col] : null; }); setL({ cols, cells }); setRows(r); };
  return (
    <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Seat layout</h2>
      <p className="text-xs text-muted">Type a seat label in each cell; leave a cell empty for an aisle. Existing trips keep their current layout; new trips use this one. {locked && "Locked: this vehicle has open trips."}</p>
      <div className="mt-2 flex flex-wrap items-end gap-2 text-sm">
        <label>Columns<select className="ml-1" value={l.cols} onChange={(e) => resize(Number(e.target.value), rows)}>{[2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>Rows<input type="number" min={1} max={30} className="ml-1 w-16" value={rows} onChange={(e) => resize(l.cols, Math.max(1, Math.min(30, Number(e.target.value) || 1)))} /></label>
        <button type="button" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition min-h-9! !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={() => setL(grid(4, Math.ceil(labels.length / 4) || 5))}>4 across</button>
        <button type="button" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition min-h-9! !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={() => setL(grid(5, rows, 2))}>2 + aisle + 2</button>
        <button type="button" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition min-h-9! !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={() => setL(renumber(l))}>Renumber 1…n</button>
        <span className="ml-auto font-semibold">{labels.length} seats</span></div>
      <div className="mt-3 grid max-w-md gap-1.5 rounded-lg bg-slate-50 p-3" style={{ gridTemplateColumns: `repeat(${l.cols}, minmax(0, 1fr))` }}>
        {l.cells.map((c, i) => <input key={i} aria-label={`Row ${Math.floor(i / l.cols) + 1}, column ${(i % l.cols) + 1}`} maxLength={4} disabled={locked} value={c ?? ""} placeholder="·" className={`h-10 rounded border text-center text-sm font-semibold uppercase ${c ? "border-blue-300 bg-white" : "border-dashed bg-transparent"}`}
          onChange={(e) => setL({ ...l, cells: l.cells.map((x, j) => (j === i ? (e.target.value.trim() === "" ? null : e.target.value.replace(/[^A-Za-z0-9]/g, "")) : x)) })} />)}</div>
      {dup && <InlineAlert tone="danger">Seat labels must be unique.</InlineAlert>}
      <button className={btn + " mt-2"} disabled={locked || dup || labels.length < 1 || save.isPending} onClick={() => { setMsg(""); save.mutate(); }}>Save layout</button>{msg && <span role="status" className="ml-2 text-sm">{msg}</span>}
    </section>);
}

export function BrandingSettings() {
  const { slug } = useParams(); const qc = useQueryClient();
  const q = useQuery({ queryKey: ["brand", slug], queryFn: () => api<{ id: string; name: string; logoId: string | null; tagline: string | null; brandColor: string | null; contactPhone: string | null; contactEmail: string | null; address: string | null; receiptFooter: string | null; timezone: string }>(`/parks/${slug}/branding`) });
  const [e, setE] = useState<Record<string, string>>({}); const [msg, setMsg] = useState("");
  const save = useMutation({ mutationFn: () => api(`/parks/${slug}/branding`, { method: "PUT", body: JSON.stringify(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v.trim() === "" ? null : v]))) }), onSuccess: () => { setE({}); setMsg("Saved."); qc.invalidateQueries({ queryKey: ["brand", slug] }); }, onError: (x: any) => setMsg(x.message) });
  if (q.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>; if (!q.data) return <Loading />;
  const d = q.data; const g = (k: keyof typeof d) => e[k] ?? (d[k] as string | null) ?? ""; const set = (k: string) => (ev: React.ChangeEvent<HTMLInputElement>) => setE({ ...e, [k]: ev.target.value });
  const col = /^#[0-9a-f]{6}$/i.test(g("brandColor")) ? g("brandColor") : "#0b5aa6";
  const tz = ["Africa/Freetown", "Africa/Monrovia", "Africa/Conakry", "Africa/Accra", "Africa/Lagos", "Africa/Nairobi", "UTC"].map((v) => ({ value: v, label: v }));
  return <>
    <PageHeader title="Park settings" description={`Branding and contact details for ${d.name}. They appear on receipts, tickets and emails.`} />
    <div className="grid gap-6 xl:grid-cols-[360px_1fr]">
      <Card title="Park logo" description="Shown in your sidebar and on tickets. Without one, your park's initials are used.">
        <div className="flex items-center gap-4"><Mark url={d.logoId ? `/api/v1/files/public/${d.logoId}` : null} name={d.name} className="h-24 w-24 !text-2xl" /></div>
        <div className="mt-4"><FileUpload path={`/parks/${slug}/files`} fields={{ purpose: "PARK_LOGO", entityId: d.id }} maxMb={2} accept="image/jpeg,image/png,image/webp" label="Upload a new logo (JPG, PNG or WebP, max 2 MB)" onDone={() => qc.invalidateQueries({ queryKey: ["brand", slug] })} /></div></Card>
      <Card title="Details"><form className="grid gap-5 sm:grid-cols-2" onSubmit={(ev) => { ev.preventDefault(); setMsg(""); save.mutate(); }}>
        <TextField label="Tagline" maxLength={120} wrapperClass="sm:col-span-2" value={g("tagline")} onChange={set("tagline")} hint="A short line shown under your park name" />
        <div><span className="mb-1.5 block text-sm font-medium text-ink">Brand colour</span><div className="flex items-center gap-3"><label className="relative h-11 w-14 shrink-0 cursor-pointer overflow-hidden rounded-xl border border-line-strong" style={{ background: col }}><input type="color" aria-label="Pick colour" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={col} onChange={set("brandColor")} /></label><TextField aria-label="Colour code" placeholder="#0b5aa6" pattern="#[0-9a-fA-F]{6}" title="Use a #RRGGBB colour" wrapperClass="flex-1" value={g("brandColor")} onChange={set("brandColor")} /></div></div>
        <PhoneField label="Contact phone" value={g("contactPhone")} onChange={set("contactPhone")} />
        <TextField label="Contact email" type="email" value={g("contactEmail")} onChange={set("contactEmail")} />
        <TextField label="Address" value={g("address")} onChange={set("address")} />
        <Select label="Time zone" hint="Used for “today” on the dashboard" wrapperClass="sm:col-span-2" searchable value={g("timezone")} onChange={(v: string) => setE({ ...e, timezone: v })} options={tz} />
        <TextField label="Receipt footer" maxLength={200} wrapperClass="sm:col-span-2" value={g("receiptFooter")} onChange={set("receiptFooter")} hint="Printed at the bottom of every receipt" />
        {msg && <InlineAlert tone="ok">{msg}</InlineAlert>}
        <div className="sm:col-span-2"><Button type="submit" size="lg" disabled={!Object.keys(e).length} loading={save.isPending}>Save changes</Button></div></form></Card></div>
  </>;
}

type Dash = { sales: { online: string; cash: string; count: number }; bookings: { confirmed: number; pending: number }; trips: { id: string; departsAt: string; status: string; capacity: number; taken: number }[]; fleet: { total: number; byStatus: Record<string, number>; expiringDocs: number }; attention: { openShifts: number; shiftsNeedingReview: number; refundsAwaitingProvider: number } };
export function ParkDashboard() {
  const { slug } = useParams(); const role = useMe().data?.activeSpace?.split(":")[2];
  const q = useQuery({ queryKey: ["dash", slug], queryFn: () => api<Dash>(`/parks/${slug}/dashboard`), refetchInterval: 30_000 });
  const nav = [["pos", "Cashier POS"], ["trips", "Trips"], ["fleet", "Fleet"], ["staff", "Staff"], ["reports", "Reports"], ["refunds", "Refunds"], ["reconciliation", "Reconciliation"], ["expenses", "Expenses"], ["settings", "Settings"]];
  const d = q.data; const tot = d ? BigInt(d.sales.online) + BigInt(d.sales.cash) : 0n;
  const alerts = d ? [[d.attention.shiftsNeedingReview, "shift(s) with a cash discrepancy need review"], [d.attention.refundsAwaitingProvider, "refund(s) waiting for provider confirmation"], [d.fleet.expiringDocs, "vehicle(s) with documents expiring or expired"]].filter(([n]) => Number(n) > 0) : [];
  const L = q.isLoading;
  return (
    <>
      <PageHeader title="Today at the park" description="Figures cover today in the park's time zone and refresh every 30 seconds." actions={<>{roleCan(role, "pos") && <Link to={`/park/${slug}/pos`}><Button icon={ScanLine}>Open cashier POS</Button></Link>}{roleCan(role, "trips") && <Link to={`/park/${slug}/trips`}><Button variant="secondary" icon={CalendarClock}>Manage trips</Button></Link>}</>} />
      {q.isError && <InlineAlert tone="warn">The dashboard is available to managers and owners.</InlineAlert>}
      {alerts.length > 0 && <div className="mb-5 grid gap-2">{alerts.map(([n, t]) => <InlineAlert key={String(t)} tone="warn"><b>{n}</b> {t}.</InlineAlert>)}</div>}
      {!q.isError && <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard loading={L} label="Sales today" value={d ? fmt(tot.toString()) : ""} icon={Wallet} tone="brand" hint={d && `${d.sales.count} transaction${d.sales.count === 1 ? "" : "s"}`} />
          <StatCard loading={L} label="Online / Cash" value={d ? `${fmt(d.sales.online)} / ${fmt(d.sales.cash)}` : ""} icon={Banknote} tone="info" />
          <StatCard loading={L} label="Confirmed bookings" value={d?.bookings.confirmed ?? ""} icon={Ticket} tone="ok" hint={d && `${d.bookings.pending} awaiting payment`} />
          <StatCard loading={L} label="Open cashier shifts" value={d?.attention.openShifts ?? ""} icon={Users2} tone="neutral" hint={d && `${d.fleet.total} vehicle${d.fleet.total === 1 ? "" : "s"} in fleet`} />
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2" title="Departures — next 24 hours" description="Seat fill per trip" pad={false}>
            {L ? <div className="grid gap-3 p-5">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-10" />)}</div> : d && d.trips.length === 0 ? <EmptyState icon={CalendarClock} title="No departures in this window" action={<Link to={`/park/${slug}/trips`}><Button size="sm">Schedule a trip</Button></Link>} /> :
              <ul>{d?.trips.map((t) => <li key={t.id} className="flex flex-wrap items-center gap-4 border-t border-line px-5 py-3 first:border-0 hover:bg-slate-50">
                <Link className="w-44 font-medium text-brand-600" to={`/park/${slug}/trips/${t.id}/manifest`}>{new Date(t.departsAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}</Link>
                <StatusBadge status={t.status} />
                <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={t.taken} aria-valuemax={t.capacity}><div className="h-full rounded-full bg-brand-600 transition-all duration-700" style={{ width: `${t.capacity ? (t.taken / t.capacity) * 100 : 0}%` }} /></div>
                <span className="w-16 text-right text-sm font-semibold text-ink">{t.taken}/{t.capacity}</span></li>)}</ul>}
          </Card>
          <Card title="Fleet status" description="Vehicles by state">{L ? <Loading /> : d && d.fleet.total === 0 ? <EmptyState icon={Bus} title="No vehicles yet" /> : <Donut data={Object.entries(d?.fleet.byStatus ?? {}).map(([label, value]) => ({ label: label.replace(/_/g, " ").toLowerCase(), value }))} />}</Card>
        </div></>}
    </>);
}
