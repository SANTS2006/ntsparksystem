import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, MessageSquareHeart, Search, Ticket } from "lucide-react";
import { api } from "./api";
import { useMe } from "./layout/Frames";
import { fmt } from "./money";
import { Badge, Button, Card, EmptyState, Loading, PageHeader, StatusBadge } from "./ui/kit";

/** Customer space home: what's next, quick actions, recent bookings. */
export function CustomerHome() {
  const me = useMe(); const q = useQuery({ queryKey: ["mine"], queryFn: () => api<any[]>("/bookings/mine") });
  const now = Date.now(), all = q.data ?? [];
  const upcoming = all.filter((b) => b.status === "CONFIRMED" && new Date(b.departsAt).getTime() > now).sort((a, b) => +new Date(a.departsAt) - +new Date(b.departsAt));
  const next = upcoming[0];
  const tiles: [string, string, any, string][] = [["Find a trip", "Search departures and book seats", Search, "/"], ["My bookings", "Tickets and past trips", Ticket, "/me/bookings"], ["Give feedback", "Rate a trip or report a concern", MessageSquareHeart, "/me/feedback"]];
  return <>
    <PageHeader title={`Welcome, ${me.data?.fullName.split(" ")[0] ?? ""}`} description="Your personal space for trips, tickets and feedback." />
    <div className="grid gap-4 md:grid-cols-3">{tiles.map(([t, d, I, to]) => <Link key={t} to={to} className="group flex items-center gap-4 rounded-2xl border border-line bg-white p-5 shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:border-brand-500"><span className="brand-gradient grid h-12 w-12 shrink-0 place-items-center rounded-xl text-white"><I className="h-6 w-6" /></span><span><span className="block font-bold text-ink">{t}</span><span className="text-sm text-muted">{d}</span></span></Link>)}</div>
    <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
      <Card title="Next trip">{q.isLoading ? <Loading /> : next ? <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-xl font-bold text-ink">{next.from} → {next.to}</p><p className="mt-1 flex items-center gap-2 text-sm text-muted"><CalendarClock className="h-4 w-4" />{new Date(next.departsAt).toLocaleString()} · {next.park}</p><p className="mt-1 text-sm text-muted">Ref {next.reference} · {fmt(next.totalMinor, next.currency)}</p></div><Link to="/me/bookings"><Button>View ticket</Button></Link></div>
        : <EmptyState icon={Ticket} title="No upcoming trips" action={<Link to="/"><Button>Find a trip</Button></Link>}>Book a seat and your tickets will show up here.</EmptyState>}</Card>
      <Card title="Recent bookings">{all.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : <ul className="grid gap-3">{all.slice(0, 5).map((b) => <li key={b.reference} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0"><span className="block truncate font-semibold text-ink">{b.from} → {b.to}</span><span className="text-xs text-muted">{new Date(b.departsAt).toLocaleDateString()} · {b.park}</span></span><StatusBadge status={b.status} /></li>)}</ul>}</Card></div>
  </>;
}
