import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertOctagon, CheckCircle2, Globe, Star, ThumbsUp } from "lucide-react";
import { api } from "./api";
import { useMe } from "./layout/Frames";
import { Badge, Button, Card, InlineAlert, PageHeader, StatusBadge, cn, useToast } from "./ui/kit";
import { Select, TextArea } from "./ui/forms";
import { DataTable } from "./ui/DataTable";
import { useParams } from "react-router-dom";

export function Stars({ value, onChange, label, size = 28 }: { value: number; onChange?: (v: number) => void; label: string; size?: number }) {
  return <div role={onChange ? "radiogroup" : "img"} aria-label={`${label}: ${value || "not rated"} of 5`} className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => onChange
    ? <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => onChange(n)} className="rounded p-0.5 transition hover:scale-110"><Star style={{ width: size, height: size }} className={n <= value ? "fill-amber-400 text-amber-400" : "text-slate-300"} /></button>
    : <Star key={n} style={{ width: size, height: size }} className={n <= value ? "fill-amber-400 text-amber-400" : "text-slate-300"} />)}</div>;
}
const CONCERN = ["Safety", "Harassment", "Cleanliness", "Overcharging", "Vehicle condition", "Staff conduct", "Other"].map((v) => ({ value: v, label: v }));
const GENERAL = ["Suggestion", "Bug or problem", "Praise", "Other"].map((v) => ({ value: v, label: v }));
const SUB = [["punctuality", "Punctuality"], ["cleanliness", "Cleanliness"], ["driver", "Driver & crew"], ["comfort", "Comfort"], ["safety", "Safety"]] as const;
type Kind = "TRIP" | "CONCERN" | "GENERAL";

/** /feedback — rate a finished trip, report something that made you uncomfortable, or send general website feedback. */
export function FeedbackPage() {
  const [sp] = useSearchParams(); const me = useMe(); const qc = useQueryClient(); const toast = useToast();
  const [kind, setKind] = useState<Kind>(sp.get("booking") ? "TRIP" : "GENERAL");
  const [f, setF] = useState({ bookingRef: sp.get("booking") ?? "", parkSlug: "", category: "", message: "", rating: 0, ratings: {} as Record<string, number> });
  const [done, setDone] = useState<string | null>(null);
  const mine = useQuery({ queryKey: ["mine"], queryFn: () => api<any[]>("/bookings/mine"), enabled: !!me.data });
  const reviewed = useQuery({ queryKey: ["fb-mine"], queryFn: () => api<string[]>("/feedback/mine"), enabled: !!me.data });
  const parks = useQuery({ queryKey: ["fb-parks"], queryFn: () => api<{ slug: string; name: string }[]>("/feedback/parks"), staleTime: 300_000 });
  const eligible = (mine.data ?? []).filter((b) => b.status === "CONFIRMED" && new Date(b.departsAt) < new Date() && !(reviewed.data ?? []).includes(b.reference));
  const send = useMutation({ mutationFn: () => api<{ about: string }>("/feedback", { method: "POST", body: JSON.stringify({ kind, bookingRef: kind === "TRIP" ? f.bookingRef : undefined, parkSlug: kind === "CONCERN" || (kind === "GENERAL" && f.parkSlug) ? f.parkSlug : undefined, category: f.category || undefined, rating: kind === "TRIP" ? f.rating : undefined, ratings: kind === "TRIP" && Object.keys(f.ratings).length ? f.ratings : undefined, message: f.message }) }),
    onSuccess: (r) => { setDone(r.about); qc.invalidateQueries({ queryKey: ["fb-mine"] }); }, onError: (e: any) => toast.error(e.message) });
  if (done) return <Card className="mx-auto max-w-xl text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-ok" /><h2 className="mt-3 text-xl font-bold text-ink">Thank you!</h2><p className="mt-1 text-muted">Your feedback was sent to {done}. It helps make every journey better.</p><div className="mt-5 flex justify-center gap-2"><Button onClick={() => { setDone(null); setF({ ...f, message: "", rating: 0, ratings: {}, bookingRef: "" }); }}>Send more feedback</Button><Link to="/"><Button variant="secondary">Back to home</Button></Link></div></Card>;
  const T = ([k, I, t, d]: [Kind, any, string, string]) => <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={cn("flex items-start gap-3 rounded-2xl border p-4 text-left transition", kind === k ? "border-brand-500 bg-brand-50 shadow-sm" : "border-line bg-surface hover:border-line-strong")}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-600 text-white"><I className="h-5 w-5" /></span><span><span className="block font-semibold text-ink">{t}</span><span className="text-xs text-muted">{d}</span></span></button>;
  return <>
    <PageHeader title="Your feedback" description="Tell us how your journey went, flag anything that made you uncomfortable, or share ideas for the website." />
    <div className="grid gap-3 md:grid-cols-3">{T(["TRIP", ThumbsUp, "Rate a trip", "How was a journey you took?"])}{T(["CONCERN", AlertOctagon, "Report a concern", "Something you saw that wasn't right"])}{T(["GENERAL", Globe, "Website feedback", "Ideas, problems or praise"])}</div>
    <Card className="mt-6 max-w-3xl"><form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (kind === "TRIP" && !f.rating) return toast.warning("Please choose an overall star rating"); send.mutate(); }}>
      {kind === "TRIP" && (!me.data ? <InlineAlert tone="info">Please <Link className="font-semibold text-brand-600" to={`/login?next=/feedback`}>sign in</Link> to rate a trip you took.</InlineAlert> : <>
        <Select required label="Which trip?" value={f.bookingRef} onChange={(v) => setF({ ...f, bookingRef: v })} placeholder={eligible.length ? "Choose a completed trip" : "No trips waiting for a review"} options={eligible.map((b) => ({ value: b.reference, label: `${b.from} → ${b.to}`, hint: `${new Date(b.departsAt).toLocaleDateString()} · ${b.park} · ${b.reference}` }))} />
        <div><p className="mb-1.5 text-sm font-medium text-ink">Overall rating <span className="text-danger">*</span></p><Stars label="Overall" value={f.rating} onChange={(v) => setF({ ...f, rating: v })} /></div>
        <div className="grid gap-4 sm:grid-cols-2">{SUB.map(([k, l]) => <div key={k}><p className="mb-1 text-sm text-body">{l}</p><Stars size={22} label={l} value={f.ratings[k] ?? 0} onChange={(v) => setF({ ...f, ratings: { ...f.ratings, [k]: v } })} /></div>)}</div></>)}
      {kind === "CONCERN" && <><InlineAlert tone="warn">If someone is in immediate danger, contact the emergency services first.</InlineAlert>
        <Select required label="Which park?" searchable value={f.parkSlug} onChange={(v) => setF({ ...f, parkSlug: v })} options={(parks.data ?? []).map((p) => ({ value: p.slug, label: p.name }))} loading={parks.isLoading} />
        <Select required label="What kind of concern?" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={CONCERN} /></>}
      {kind === "GENERAL" && <Select label="Topic" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={GENERAL} clearable />}
      <TextArea required={kind !== "TRIP"} minLength={kind === "TRIP" ? undefined : 5} maxLength={2000} rows={5} label={kind === "TRIP" ? "Anything else? (optional)" : "Describe what happened or what you'd like to see"} placeholder={kind === "CONCERN" ? "Where, when and what you saw…" : "Your message…"} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} hint={`${f.message.length}/2000`} />
      {!me.data && kind !== "TRIP" && <p className="text-xs text-muted">You're sending this anonymously. <Link className="font-semibold text-brand-600" to="/login?next=/feedback">Sign in</Link> if you'd like us to follow up.</p>}
      <div><Button type="submit" size="lg" loading={send.isPending}>Send feedback</Button></div></form></Card></>;
}

type Row = { id: string; kind: Kind; category: string | null; rating: number | null; ratings: Record<string, number> | null; message: string; status: string; createdAt: string; anonymous: boolean; bookingRef: string | null; park?: string };
/** Feedback inbox for a park (park console) or for the whole platform (admin). */
export function FeedbackInbox({ admin }: { admin?: boolean }) {
  const { slug, code } = useParams(); const qc = useQueryClient(); const toast = useToast();
  const path = admin ? `/platform-admin/${code}/feedback` : `/parks/${slug}/feedback`;
  const q = useQuery({ queryKey: ["fb-inbox", path], queryFn: () => api<Row[]>(path), retry: false });
  const set = useMutation({ mutationFn: (a: { id: string; status: string }) => api(`${path}/${a.id}/status`, { method: "POST", body: JSON.stringify({ status: a.status }) }), onSuccess: () => qc.invalidateQueries({ queryKey: ["fb-inbox", path] }), onError: (e: any) => toast.error(e.message) });
  const rated = (q.data ?? []).filter((r) => r.rating), avg = rated.length ? (rated.reduce((a, r) => a + (r.rating ?? 0), 0) / rated.length).toFixed(1) : "—";
  if (q.isError) return <InlineAlert tone="warn">Feedback is available to park managers and platform support.</InlineAlert>;
  const label = (k: string) => ({ TRIP: "Trip rating", CONCERN: "Concern", GENERAL: "General" }[k] ?? k);
  return <>
    <PageHeader title="Feedback" description={admin ? "Everything passengers and visitors have told the platform and its parks." : "What passengers say about your park's trips and service."} />
    <div className="mb-5 grid gap-4 sm:grid-cols-3"><Card><p className="text-xs font-medium uppercase tracking-wide text-muted">Average trip rating</p><p className="mt-1 flex items-center gap-2 text-3xl font-bold text-ink">{avg}<Star className="h-6 w-6 fill-amber-400 text-amber-400" /></p><p className="text-xs text-muted">{rated.length} rating(s)</p></Card>
      <Card><p className="text-xs font-medium uppercase tracking-wide text-muted">New</p><p className="mt-1 text-3xl font-bold text-ink">{(q.data ?? []).filter((r) => r.status === "NEW").length}</p></Card>
      <Card><p className="text-xs font-medium uppercase tracking-wide text-muted">Concerns raised</p><p className="mt-1 text-3xl font-bold text-ink">{(q.data ?? []).filter((r) => r.kind === "CONCERN").length}</p></Card></div>
    <DataTable title="Feedback" rows={q.data} loading={q.isLoading} rowKey={(r) => r.id} pageSize={12} empty={{ title: "No feedback yet" }}
      filters={[{ label: "Type", get: (r) => label(r.kind) }, { label: "Status", get: (r) => r.status.toLowerCase() }, ...(admin ? [{ label: "Park", get: (r: Row) => r.park ?? "" }] : [])]}
      cols={[{ key: "createdAt", header: "Date", sort: (r) => r.createdAt, text: (r) => new Date(r.createdAt).toLocaleString(), render: (r) => <span className="whitespace-nowrap text-muted">{new Date(r.createdAt).toLocaleDateString()}</span> },
        { key: "kind", header: "Type", text: (r) => `${label(r.kind)}${r.category ? " · " + r.category : ""}`, render: (r) => <span><Badge tone={r.kind === "CONCERN" ? "danger" : r.kind === "TRIP" ? "brand" : "neutral"}>{label(r.kind)}</Badge>{r.category && <span className="ml-2 text-xs text-muted">{r.category}</span>}</span> },
        ...(admin ? [{ key: "park", header: "About", text: (r: Row) => r.park ?? "", sort: (r: Row) => r.park ?? "" }] : []),
        { key: "rating", header: "Rating", sort: (r) => r.rating ?? 0, text: (r) => (r.rating ? `${r.rating}/5` : ""), render: (r) => (r.rating ? <Stars value={r.rating} label="Rating" size={14} /> : <span className="text-muted">—</span>) },
        { key: "message", header: "Message", text: (r) => [r.message, r.ratings ? Object.entries(r.ratings).map(([k, v]) => `${k}: ${v}/5`).join(", ") : ""].filter(Boolean).join(" | "), render: (r) => <div className="max-w-md"><p className="line-clamp-3 text-body">{r.message || <span className="text-muted">No comment</span>}</p>{r.ratings && <p className="mt-1 text-[11px] text-muted">{Object.entries(r.ratings).map(([k, v]) => `${k} ${v}/5`).join(" · ")}</p>}</div> },
        { key: "from", header: "From", text: (r) => (r.anonymous ? "Anonymous" : "Signed-in user"), hideOnMobile: true },
        { key: "status", header: "Status", text: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> }]}
      actions={(r) => <select aria-label="Set status" value={r.status} onChange={(e) => set.mutate({ id: r.id, status: e.target.value })} className="min-h-8! text-xs"><option value="NEW">New</option><option value="REVIEWED">Reviewed</option><option value="RESOLVED">Resolved</option></select>} />
  </>;
}
