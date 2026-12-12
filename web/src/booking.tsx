import { Loading } from "./ui/kit";
import { useState } from "react";
import { Skeleton } from "./ui/kit";
import { AuthLayout, GoogleButton } from "./ui/Auth";
import { Button, InlineAlert } from "./ui/kit";
import { PasswordField, TextField } from "./ui/forms";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, setCsrf } from "./api";

type Seat = { label: string; status: "AVAILABLE" | "HELD" | "BOOKED" | "UNAVAILABLE" };
const style: Record<Seat["status"], string> = {
  AVAILABLE: "bg-white border-blue-300 hover:bg-blue-50 text-slate-900",
  HELD: "bg-amber-100 border-amber-300 text-amber-800 cursor-not-allowed",
  BOOKED: "bg-slate-300 border-slate-300 text-muted cursor-not-allowed",
  UNAVAILABLE: "bg-slate-100 border-dashed text-slate-300 cursor-not-allowed",
};

export function SeatPicker() {
  const { id } = useParams();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [picked, setPicked] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [err, setErr] = useState(() => GOOGLE_ERRORS[new URLSearchParams(location.search).get("error") ?? ""] ?? "");
  // Server is authoritative: refetch often and drop selections that are no longer available.
  const seats = useQuery({ queryKey: ["seats", id], queryFn: () => api<Seat[]>(`/bookings/trips/${id}/seats`), refetchInterval: 8000 });
  const info = useQuery({ queryKey: ["tripinfo", id], queryFn: () => api<{ park: string; brandColor: string; tagline: string | null; logoUrl: string | null }>(`/public/trips/${id}`) });
  const brand = info.data?.brandColor ?? "#1d4ed8";
  const layout = useQuery({ queryKey: ["layout", id], queryFn: () => api<{ cols: number; cells: (string | null)[] }>(`/bookings/trips/${id}/layout`) });
  const free = new Set(seats.data?.filter((s) => s.status === "AVAILABLE").map((s) => s.label));
  const valid = picked.filter((l) => free.has(l));

  const book = useMutation({
    mutationFn: async () => {
      const b = await api<{ reference: string }>("/bookings", { method: "POST", body: JSON.stringify({ tripId: id, seats: valid, passengers: valid.map((l) => names[l] ?? "") }) });
      const p = await api<{ redirectUrl: string }>("/payments/checkout", { method: "POST", body: JSON.stringify({ reference: b.reference }) });
      window.location.href = p.redirectUrl; // hosted Monime checkout
    },
    onError: (e: any) => { setErr(e.status === 401 ? "Please sign in to continue." : e.message); qc.invalidateQueries({ queryKey: ["seats", id] }); if (e.status === 401) nav("/login"); },
  });

  return (
    <div className="mx-auto max-w-2xl p-6">
      {info.data && <div className="mb-3 flex items-center gap-3 border-b-4 pb-3" style={{ borderColor: brand }}>{info.data.logoUrl && <img src={info.data.logoUrl} alt="" className="h-12 w-auto max-w-[8rem] object-contain" />}<div><p className="font-semibold" style={{ color: brand }}>{info.data.park}</p>{info.data.tagline && <p className="text-xs text-muted">{info.data.tagline}</p>}</div></div>}
      <h1 className="text-2xl font-bold">Choose your seats</h1>
      <div className="mt-2 flex flex-wrap gap-3 text-xs">{(["AVAILABLE", "HELD", "BOOKED"] as const).map((s) => <span key={s} className={`rounded border px-2 py-1 ${style[s]}`}>{s.toLowerCase()}</span>)}</div>
      {seats.isLoading && <p className="mt-6">Loading seats…</p>}
      <div className="mt-6 grid gap-3 rounded-2xl bg-white p-5 shadow-sm" style={{ gridTemplateColumns: `repeat(${layout.data?.cols ?? 4}, minmax(0, 1fr))` }} role="group" aria-label="Seat map">
        {(layout.data?.cells ?? seats.data?.map((s) => s.label) ?? []).map((cell, i) => {
          if (cell === null) return <div key={`gap${i}`} aria-hidden />;
          const s = seats.data?.find((x) => x.label === cell); if (!s) return <div key={cell} className="h-12 rounded-lg border bg-slate-50" />;
          const on = valid.includes(s.label);
          return <button key={s.label} type="button" disabled={s.status !== "AVAILABLE"} aria-pressed={on}
            onClick={() => setPicked(on ? picked.filter((x) => x !== s.label) : picked.length < 8 ? [...picked, s.label] : picked)}
            className={`h-12 rounded-lg border font-semibold transition focus:outline-none focus:ring-2 focus:ring-blue-500 ${on ? "bg-[#1d4ed8] text-white border-[#1d4ed8]" : style[s.status]}`}>{s.label}</button>;
        })}
      </div>
      {valid.length > 0 && (
        <form className="mt-6 grid gap-3" onSubmit={(e) => { e.preventDefault(); setErr(""); book.mutate(); }}>
          {valid.map((l) => <input key={l} required minLength={2} maxLength={100} placeholder={`Passenger name — seat ${l}`} className=""
            value={names[l] ?? ""} onChange={(e) => setNames({ ...names, [l]: e.target.value })} />)}
          <button disabled={book.isPending} style={{ background: brand }} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-60">{book.isPending ? "Reserving…" : `Reserve ${valid.length} seat(s) & pay`}</button>
          <p className="text-xs text-muted">Seats are held for 10 minutes. Your booking is confirmed only after payment is verified.</p>
        </form>)}
      {err && <p role="alert" className="mt-3 text-sm text-danger">{err} <Link to="/login" className="">Sign in</Link></p>}
    </div>
  );
}

const GOOGLE_ERRORS: Record<string, string> = { google_failed: "Google sign-in could not be completed. Please try again.", google_denied: "This account cannot sign in with Google.", google_mfa: "Two-step verification is on for this account. Sign in with your password and authenticator code.", google_off: "Google sign-in is not available right now." };
export function Login({ after }: { after?: string } = {}) {
  const nav = useNavigate();
  const [f, setF] = useState({ identifier: "", password: "", totp: "" });
  const [needMfa, setNeedMfa] = useState(false);
  const [err, setErr] = useState("");
  const m = useMutation({ mutationFn: () => api<{ csrfToken?: string; mfaRequired?: boolean }>("/auth/login", { method: "POST", body: JSON.stringify({ ...f, totp: f.totp || undefined }) }), onSuccess: (r) => { if (r.mfaRequired) { setNeedMfa(true); return; } setCsrf(r.csrfToken!); after ? nav(after) : nav("/welcome", { replace: true }); }, onError: () => setErr("Invalid credentials") });
  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to manage your bookings or your park." footer={<>New here? <a className="font-semibold text-brand-600" href="/register">Create an account</a></>}>
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="grid gap-4">
        {(useLocation().state as any)?.msg && <InlineAlert tone="ok">{(useLocation().state as any).msg}</InlineAlert>}
        <TextField required label="Email or phone" placeholder="name@example.com or +232…" autoComplete="username" autoFocus onChange={(e) => setF({ ...f, identifier: e.target.value })} />
        <PasswordField required label="Password" placeholder="Your password" autoComplete="current-password" onChange={(e) => setF({ ...f, password: e.target.value })} />
        {needMfa && <TextField required autoFocus label="Authenticator code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit code" hint="From your authenticator app" onChange={(e) => setF({ ...f, totp: e.target.value })} />}
        {err && <InlineAlert tone="danger">{err}</InlineAlert>}
        <Button type="submit" size="lg" loading={m.isPending}>Sign in</Button>
        <GoogleButton />
        <a className="text-center text-sm font-medium text-brand-600" href="/forgot">Forgot password?</a>
      </form>
    </AuthLayout>
  );
}

export function BookingResult() {
  const { ref } = useParams(); const [sp] = useSearchParams(); const nav = useNavigate();
  const cancelledReturn = sp.get("cancelled") === "1";
  const q = useQuery({ queryKey: ["bk", ref], queryFn: () => api<{ status: string; tripId: string; tickets: { number: string; verifyToken: string }[] }>(`/payments/status/${ref}`), retry: false, refetchInterval: (c) => (["PENDING"].includes(c.state.data?.status ?? "PENDING") && !cancelledReturn ? 4000 : false) });
  const [started] = useState(Date.now()); const [err, setErr] = useState("");
  const retry = useMutation({ mutationFn: async () => { const p = await api<{ redirectUrl: string }>("/payments/checkout", { method: "POST", body: JSON.stringify({ reference: ref }) }); window.location.href = p.redirectUrl; }, onError: (e: any) => setErr(e.status === 409 ? "Your seat hold has expired. Please choose your seats again." : "Could not restart the payment. Please try again.") });
  const s = q.data?.status; const slow = Date.now() - started > 120_000;
  const again = q.data && <Link className="font-medium text-brand-600" to={`/trip/${q.data.tripId}`}>Choose seats again</Link>;
  let body;
  if (q.isError) body = <p role="alert" className="mt-4 text-danger">We couldn't find this booking. {(q.error as any)?.status === 401 ? <>Please <Link to="/login" className="">sign in</Link> to view it.</> : "Check the reference or sign in with the account that made it."}</p>;
  else if (s === "CONFIRMED") body = <><p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">Payment received. Your booking is confirmed.</p><ul className="mt-3 grid gap-2">{q.data!.tickets.map((t) => <li key={t.number} className="flex justify-between rounded bg-white p-3 shadow-sm"><span>{t.number}</span><a className="font-medium text-brand-600" href={`/api/v1/tickets/pdf/${t.verifyToken}`}>Download ticket</a></li>)}</ul></>;
  else if (s === "PENDING" && cancelledReturn) body = <div className="mt-4 grid gap-2"><p className="rounded bg-amber-50 p-3 text-amber-800">You left the payment page without paying. Your seats are held for a short time.</p><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60" disabled={retry.isPending} onClick={() => { setErr(""); retry.mutate(); }}>{retry.isPending ? "Opening payment…" : "Pay now"}</button>{again}</div>;
  else if (s === "PENDING") body = <div className="mt-4 grid gap-2"><p className="text-body">Waiting for payment confirmation from the provider…</p>{slow && <p className="text-sm text-amber-700">This is taking longer than usual. If you have been charged, do not pay again: your ticket will appear here once the provider confirms it.</p>}{slow && <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition min-h-9! !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50 justify-self-start" onClick={() => q.refetch()}>Check again</button>}</div>;
  else if (s === "EXPIRED" || s === "CANCELLED" || s === "FAILED") body = <div className="mt-4 grid gap-2"><p role="alert" className="rounded bg-red-50 p-3 text-red-700">{s === "EXPIRED" ? "This booking expired before payment was completed." : "This booking was not completed."} No ticket was issued.</p>{again}</div>;
  else if (s === "REFUND_PENDING" || s === "REFUNDED") body = <p className="mt-4 rounded bg-slate-100 p-3">{s === "REFUNDED" ? "This booking has been refunded." : "A refund for this booking is being processed."}</p>;
  else body = <Loading />;
  return (
    <div className="mx-auto max-w-xl p-6"><h1 className="text-2xl font-bold">Booking {ref}</h1>{body}{err && <p role="alert" className="mt-2 text-sm text-danger">{err} {again}</p>}</div>
  );
}

export function TicketVerify() {
  const { token } = useParams();
  const q = useQuery({ queryKey: ["tv", token], queryFn: () => api<any>(`/tickets/verify/${token}`), retry: false });
  if (q.isError) return <div className="p-6 text-danger">Invalid ticket.</div>;
  return <div className="mx-auto max-w-md p-6">{q.data && <div className="rounded-xl bg-white p-5 shadow"><p className="font-bold text-green-700">{q.data.redeemed ? "Already used" : "Valid ticket"}</p><p>{q.data.park}: {q.data.from} → {q.data.to}</p><p>Seat {q.data.seat} · {new Date(q.data.departsAt).toLocaleString()}</p></div>}</div>;
}
