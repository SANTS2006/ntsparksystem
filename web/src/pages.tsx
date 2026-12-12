import { PasswordInput } from "./ui/forms";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, setCsrf } from "./api";
import { Bus } from "lucide-react";
import { Card, EmptyState, InlineAlert, Skeleton } from "./ui/kit";

type Trip = { vehicleImage?: string | null; id: string; park: { name: string; brandColor?: string; logoUrl?: string | null }; departsAt: string; fareMinor: string; currency: string; vehicleCategory: string; availableSeats: number; capacity: number };

export function Home() {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const q = useQuery({ queryKey: ["trips", date], queryFn: () => api<Trip[]>(`/public/trips?date=${date}`), refetchInterval: 15000 });
  const now = new Date().toISOString().slice(0, 10);
  return (
    <div className="w-full px-4 py-6 sm:px-6">
      <section className="relative overflow-hidden rounded-3xl bg-brand-900 p-8 text-white sm:p-12">
        <div className="absolute -right-20 -top-20 h-80 w-80 rounded-full bg-brand-600/40 blur-3xl" aria-hidden /><div className="absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-sky-500/20 blur-3xl" aria-hidden />
        <div className="relative max-w-xl"><h1 style={{ color: "#fff" }} className="text-3xl font-bold sm:text-4xl">Know before you go.</h1>
          <p style={{ color: "#fff" }} className="mt-3">Live seats, fares and departures from transport parks.</p>
          <div className="mt-6 max-w-xs"><label htmlFor="d" className="mb-1.5 block text-sm font-medium text-blue-100">Travel date</label><input id="d" type="date" min={now} value={date} onChange={(e) => setDate(e.target.value)} className="w-full" /></div></div></section>
      <div className="mt-8 flex items-center justify-between"><h2 className="text-lg font-semibold">Departures</h2>{q.data && <span className="text-sm text-muted">{q.data.length} trip{q.data.length === 1 ? "" : "s"}</span>}</div>
      <div className="mt-4 grid gap-3">
        {q.isLoading && [0, 1, 2].map((n) => <Skeleton key={n} className="h-24" />)}
        {q.isError && <InlineAlert tone="danger">Could not load trips. Please try again shortly.</InlineAlert>}
        {q.data?.length === 0 && <Card><EmptyState icon={Bus} title="No trips on this date">Try another day. Parks publish departures as they are scheduled.</EmptyState></Card>}
        {q.data?.map((t, n) => (
          <Link to={`/trip/${t.id}`} key={t.id} style={{ animationDelay: `${Math.min(n, 8) * 40}ms` }} className="group flex animate-fade-up flex-wrap items-center justify-between gap-4 rounded-[var(--radius-card)] border border-line bg-white p-4 shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-[var(--shadow-pop)]">
            <div className="flex items-center gap-3">{t.vehicleImage && <img src={t.vehicleImage} alt="" loading="lazy" className="h-12 w-16 rounded object-cover" />}{t.park.logoUrl && <img src={t.park.logoUrl} alt="" loading="lazy" className="h-8 w-8 rounded object-contain" />}<div><h2 className="font-semibold" style={{ color: t.park.brandColor }}>{t.park.name}</h2><p className="text-sm text-slate-500">{t.vehicleCategory} · {new Date(t.departsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p></div></div>
            <div className="text-right"><p className="text-lg font-bold text-ink">{t.currency} {(Number(t.fareMinor) / 100).toFixed(2)}</p><p className="text-sm text-muted"><span className={t.availableSeats <= 3 ? "font-semibold text-warn" : ""}>{t.availableSeats}</span>/{t.capacity} seats left</p></div>
          </Link>))}
      </div>
    </div>
  );
}

export function AdminLogin() {
  const { code } = useParams();
  const [f, setF] = useState({ email: "", password: "", totp: "" });
  const [msg, setMsg] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg("");
    try { const r = await api<{ csrfToken: string }>(`/platform-admin/${code}/login`, { method: "POST", body: JSON.stringify(f) }); setCsrf(r.csrfToken); setMsg("Signed in. Dashboard UI pending (see DEVELOPMENT_STATUS.md)."); }
    catch { setMsg("Invalid credentials or expired access link."); }
  };
  return (
    <form onSubmit={submit} className="mx-auto mt-24 grid max-w-sm gap-3 rounded-2xl bg-white p-6 shadow">
      <h1 className="text-xl font-bold">Platform access</h1>
      <input required type="email" placeholder="Email" autoComplete="username" className="rounded border p-2" onChange={(e) => setF({ ...f, email: e.target.value })} />
      <input required type="password" placeholder="Password" autoComplete="current-password" className="rounded border p-2" onChange={(e) => setF({ ...f, password: e.target.value })} />
      <input required inputMode="numeric" pattern="[0-9]{6}" placeholder="Authenticator code" className="rounded border p-2" onChange={(e) => setF({ ...f, totp: e.target.value })} />
      <button className="rounded bg-[#1d4ed8] p-2 font-semibold text-white">Sign in</button>
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </form>
  );
}
