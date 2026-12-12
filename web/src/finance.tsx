import { useState } from "react";
import { Plus, Star } from "lucide-react";
import { Badge, Button, Modal, PageHeader, StatusBadge, useToast } from "./ui/kit";
import { CurrencyField, DateField, Select, TextField } from "./ui/forms";
import { DataTable } from "./ui/DataTable";
import { ask, askText } from "./ui/kit";
import { InlineAlert } from "./ui/kit";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { fmt, toMinor } from "./money";

export function Expenses() {
  const { slug } = useParams(); const qc = useQueryClient(); const toast = useToast();
  const blank = { category: "Fuel", description: "", amount: "", incurredOn: new Date().toISOString().slice(0, 10) }; const [f, setF] = useState(blank); const [open, setOpen] = useState(false); const [err, setErr] = useState("");
  const list = useQuery({ queryKey: ["exp", slug], queryFn: () => api<any[]>(`/parks/${slug}/expenses`) });
  const add = useMutation({ mutationFn: () => { const m = toMinor(f.amount); if (!m || m === "0") throw new Error("Enter a positive amount"); return api(`/parks/${slug}/expenses`, { method: "POST", body: JSON.stringify({ category: f.category, description: f.description, amountMinor: m, incurredOn: f.incurredOn }) }); },
    onSuccess: () => { toast.success("Expense recorded"); setOpen(false); setErr(""); setF(blank); qc.invalidateQueries({ queryKey: ["exp", slug] }); }, onError: (e: any) => setErr(e.message) });
  const rev = useMutation({ mutationFn: async (id: string) => { const reason = await askText("Why is this expense being reversed? (kept in the audit log)", { title: "Reverse expense", confirmLabel: "Reverse" }); if (!reason) throw new Error("Reason required"); return api(`/parks/${slug}/expenses/${id}/reverse`, { method: "POST", body: JSON.stringify({ reason }) }); }, onSuccess: () => { toast.success("Expense reversed"); qc.invalidateQueries({ queryKey: ["exp", slug] }); }, onError: (e: any) => e.message !== "Reason required" && toast.error(e.message) });
  if (list.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>;
  return <>
    <PageHeader title="Expenses" description="Record what the park spends. Entries are never edited: mistakes are reversed with a reason." actions={<Button icon={Plus} onClick={() => { setErr(""); setOpen(true); }}>Record expense</Button>} />
    <DataTable title="Expenses" rows={list.data} loading={list.isLoading} rowKey={(e) => e.id} filters={[{ label: "Category", get: (e) => e.category }]} empty={{ title: "No expenses recorded" }}
      cols={[{ key: "incurredOn", header: "Date", sort: (e) => e.incurredOn, text: (e) => e.incurredOn.slice(0, 10) }, { key: "category", header: "Category", sort: (e) => e.category }, { key: "description", header: "Description" },
        { key: "amountMinor", header: "Amount", sort: (e) => Number(e.amountMinor), text: (e) => fmt(e.amountMinor), className: "text-right tabular-nums" }]}
      actions={(e) => (!e.reversesId && !e.description.startsWith("REVERSAL") ? <Button size="sm" variant="secondary" className="text-danger!" onClick={() => rev.mutate(e.id)}>Reverse</Button> : <Badge tone="neutral">Reversal</Badge>)} />
    <Modal open={open} onClose={() => setOpen(false)} title="Record an expense" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button form="exp-form" type="submit" loading={add.isPending}>Save expense</Button></>}>
      <form id="exp-form" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setErr(""); add.mutate(); }}>
        <Select label="Category" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={["Fuel", "Maintenance", "Salaries", "Utilities", "Licences & fees", "Cleaning", "Other"].map((v) => ({ value: v, label: v }))} />
        <DateField required label="Date" value={f.incurredOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setF({ ...f, incurredOn: e.target.value })} />
        <TextField required label="Description" wrapperClass="sm:col-span-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <CurrencyField required label="Amount" wrapperClass="sm:col-span-2" value={f.amount} onValue={(v) => setF({ ...f, amount: v })} />
        {err && <div className="sm:col-span-2"><InlineAlert tone="danger">{err}</InlineAlert></div>}</form></Modal>
  </>;
}

export function MyBookings() {
  const q = useQuery({ queryKey: ["mine"], queryFn: () => api<any[]>("/bookings/mine") });
  const rev = useQuery({ queryKey: ["fb-mine"], queryFn: () => api<string[]>("/feedback/mine"), enabled: q.isSuccess });
  if (q.isError) return <InlineAlert tone="warn">Please <Link className="font-semibold text-brand-600" to="/login?next=/my-bookings">sign in</Link> to see your bookings.</InlineAlert>;
  return <>
    <PageHeader title="My bookings" description="Your tickets and past trips. Rate a trip after you travel." />
    <DataTable title="My bookings" rows={q.data} loading={q.isLoading} rowKey={(b) => b.reference} filters={[{ label: "Status", get: (b) => b.status }, { label: "Park", get: (b) => b.park }]} empty={{ title: "No bookings yet", action: <Link to="/"><Button>Find a trip</Button></Link> }}
      cols={[{ key: "route", header: "Trip", sort: (b) => b.departsAt, text: (b) => `${b.from} → ${b.to}`, render: (b) => <span><span className="font-semibold text-ink">{b.from} → {b.to}</span><span className="block text-xs text-muted">{b.park}</span></span> },
        { key: "departsAt", header: "Departs", sort: (b) => b.departsAt, text: (b) => new Date(b.departsAt).toLocaleString() }, { key: "reference", header: "Reference" }, { key: "status", header: "Status", render: (b) => <StatusBadge status={b.status} /> },
        { key: "total", header: "Total", text: (b) => fmt(b.totalMinor, b.currency), className: "text-right tabular-nums" },
        { key: "tickets", header: "Tickets", noExport: true, render: (b) => <span className="flex flex-wrap gap-2">{b.tickets.map((t: any) => <a key={t.number} className="text-sm font-medium text-brand-600" href={`/api/v1/tickets/pdf/${t.verifyToken}`}>{t.number}</a>)}</span> }]}
      actions={(b) => b.status === "CONFIRMED" && new Date(b.departsAt) < new Date() ? ((rev.data ?? []).includes(b.reference) ? <Badge tone="ok">Reviewed</Badge> : <Link to={`/feedback?booking=${b.reference}`}><Button size="sm" variant="secondary" icon={Star}>Rate trip</Button></Link>) : null} />
  </>;
}
