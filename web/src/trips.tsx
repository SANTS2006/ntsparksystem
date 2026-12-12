import { useState } from "react";
import { CalendarClock, ClipboardList, Users2 } from "lucide-react";
import { Button, Card, EmptyState, InlineAlert, PageHeader, Skeleton, StatusBadge } from "./ui/kit";
import { DateField, Select } from "./ui/forms";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

type Trip = { id: string; from: string; to: string; departsAt: string; status: string; vehicle: string; capacity: number; booked: number; staff: { role: string; name: string }[] };
type Person = { userId: string; name: string; role: string };

export function TripList() {
  const { slug } = useParams();
  const qc = useQueryClient();
  const [date, setDate] = useState("");
  const [err, setErr] = useState("");
  const q = useQuery({ queryKey: ["trips", slug, date], queryFn: () => api<{ canManage: boolean; trips: Trip[] }>(`/parks/${slug}/trips${date ? `?date=${date}` : ""}`) });
  const dir = useQuery({ queryKey: ["dir", slug], queryFn: () => api<Person[]>(`/parks/${slug}/staff-directory`), enabled: !!q.data?.canManage });
  const assign = useMutation({ mutationFn: (a: { id: string; p: Person }) => api(`/parks/${slug}/trips/${a.id}/staff`, { method: "POST", body: JSON.stringify({ userId: a.p.userId, role: a.p.role }) }),
    onSuccess: () => { setErr(""); qc.invalidateQueries({ queryKey: ["trips", slug] }); }, onError: (e: any) => setErr(e.message) });

  if (q.isError) return <InlineAlert tone="danger">Not available. Please sign in with a staff account.</InlineAlert>;
  const staffOpts = (dir.data ?? []).map((p) => ({ value: p.userId, label: p.name, hint: p.role.toLowerCase() }));
  return (
    <>
      <PageHeader title="Trips" description="Departures, seat fill and crew assignments." actions={<div className="flex items-end gap-2"><DateField label="Filter by date" value={date} onChange={(e) => setDate(e.target.value)} />{date && <Button variant="ghost" onClick={() => setDate("")}>Clear</Button>}</div>} />
      {err && <div className="mb-4"><InlineAlert tone="danger">{err}</InlineAlert></div>}
      <div className="grid gap-4">
        {q.isLoading && [0, 1, 2].map((n) => <Skeleton key={n} className="h-28" />)}
        {q.data?.trips.length === 0 && <Card><EmptyState icon={CalendarClock} title="No trips found">{date ? "Nothing is scheduled on this date." : "No trips have been scheduled yet."}</EmptyState></Card>}
        {q.data?.trips.map((t) => { const pct = t.capacity ? Math.round((t.booked / t.capacity) * 100) : 0; return (
          <Card key={t.id} className="transition hover:shadow-[var(--shadow-pop)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-base font-semibold text-ink">{t.from} <span className="text-muted">→</span> {t.to}</p>
                <p className="mt-0.5 text-sm text-muted">{new Date(t.departsAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {t.vehicle}</p></div>
              <div className="flex items-center gap-2"><StatusBadge status={t.status} /><Link to={`/park/${slug}/trips/${t.id}/manifest`}><Button size="sm" variant="secondary" icon={ClipboardList}>Manifest</Button></Link></div></div>
            <div className="mt-4 flex items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={t.booked} aria-valuemax={t.capacity}><div className="h-full rounded-full bg-brand-600 transition-all duration-700" style={{ width: `${pct}%` }} /></div><span className="text-sm font-semibold text-ink">{t.booked}/{t.capacity}</span><span className="text-xs text-muted">seats</span></div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <p className="flex items-center gap-2 text-sm text-body"><Users2 className="h-4 w-4 text-muted" aria-hidden />{t.staff.length ? t.staff.map((x) => `${x.role.toLowerCase()}: ${x.name}`).join(" · ") : "No driver or conductor assigned"}</p>
              {q.data?.canManage && ["SCHEDULED", "DELAYED", "BOARDING"].includes(t.status) && dir.data && <div className="w-64"><Select aria-label="Assign staff" value="" placeholder="Assign driver / conductor…" options={staffOpts} onChange={(v) => { const p = dir.data!.find((x) => x.userId === v); if (p) assign.mutate({ id: t.id, p }); }} /></div>}</div>
          </Card>); })}</div>
    </>);
}
