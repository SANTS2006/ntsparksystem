import { useState } from "react";
import { AuthLayout, GoogleButton } from "./ui/Auth";
import { Button, InlineAlert } from "./ui/kit";
import { EmailField, PasswordField, PhoneField, RadioGroup, Select, TextField } from "./ui/forms";
import { Link, Navigate } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api } from "./api";

type Country = { code: string; name: string; dial: string };

export function Register() {
  const countries = useQuery({ queryKey: ["countries"], queryFn: () => api<Country[]>("/public/countries"), staleTime: Infinity });
  const [f, setF] = useState({ fullName: "", method: "EMAIL" as "EMAIL" | "PHONE" | "BOTH", email: "", country: "SL", phone: "", password: "" });
  const [pending, setPending] = useState<{ id: string; need: { email: boolean; phone: boolean } } | null>(null);
  const [codes, setCodes] = useState({ EMAIL: "", SMS: "" });
  const [agree, setAgree] = useState(false), [done, setDone] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const dial = countries.data?.find((c) => c.code === f.country)?.dial ?? "";
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const reg = useMutation({
    mutationFn: () => api<{ pendingId: string; requires: { email: boolean; phone: boolean } }>("/auth/register", { method: "POST", body: JSON.stringify({ fullName: f.fullName, method: f.method, password: f.password, ...(f.method !== "PHONE" ? { email: f.email } : {}), ...(f.method !== "EMAIL" ? { country: f.country, phone: f.phone } : {}) }) }),
    onSuccess: (r) => { setPending({ id: r.pendingId, need: r.requires }); setErr(""); },
    onError: (e: any) => setErr(e.body?.issues?.[0]?.message ?? e.message),
  });
  const verify = useMutation({
    mutationFn: (channel: "EMAIL" | "SMS") => api<{ complete: boolean; requires?: { email: boolean; phone: boolean } }>("/auth/verify", { method: "POST", body: JSON.stringify({ pendingId: pending!.id, channel, code: codes[channel].toUpperCase() }) }),
    onSuccess: (r) => { setErr(""); r.complete ? setDone(true) : setPending({ ...pending!, need: r.requires! }); },
    onError: () => setErr("Invalid or expired code"),
  });
  const resend = (channel: "EMAIL" | "SMS") => api("/auth/resend", { method: "POST", body: JSON.stringify({ pendingId: pending!.id, channel }) }).then(() => setNote("If allowed, a new code was sent (60s cooldown)."));

  if (done) return <Navigate to="/login" replace state={{ msg: "Account created. Sign in to continue." }} />;

  if (pending) return (
    <div className="mx-auto mt-16 grid max-w-sm gap-4 rounded-2xl border border-line bg-white p-6 shadow-[var(--shadow-card)]">
      <h1 className="text-2xl font-bold text-ink">Verify your details</h1>
      {([["EMAIL", pending.need.email], ["SMS", pending.need.phone]] as const).filter(([, n]) => n).map(([ch]) => (
        <form key={ch} className="grid gap-2" onSubmit={(e) => { e.preventDefault(); verify.mutate(ch); }}>
          <label className="text-sm">{ch === "EMAIL" ? "Code sent to your email" : "Code sent by SMS"}</label>
          <input required maxLength={6} minLength={6} autoComplete="one-time-code" className="text-center font-mono text-lg uppercase tracking-widest" value={codes[ch]} onChange={(e) => setCodes({ ...codes, [ch]: e.target.value })} />
          <div className="flex gap-2"><button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60 flex-1" disabled={verify.isPending}>Verify</button><button type="button" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition min-h-9! !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={() => resend(ch)}>Resend</button></div>
        </form>))}
      {note && <p className="text-xs text-muted">{note}</p>}{err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </div>);

  return (
    <AuthLayout title="Create your account" subtitle="Book seats, get tickets and manage trips." footer={<>Have an account? <Link className="font-semibold text-brand-600" to="/login">Sign in</Link></>}>
    <form onSubmit={(e) => { e.preventDefault(); reg.mutate(); }} className="grid gap-4">
      <TextField required minLength={2} label="Full name" placeholder="As on your ID" autoComplete="name" value={f.fullName} onChange={set("fullName")} />
      <RadioGroup inline name="m" label="Verify with" value={f.method} onChange={(v) => setF({ ...f, method: v as typeof f.method })} options={[{ value: "EMAIL", label: "Email" }, { value: "PHONE", label: "Phone" }, { value: "BOTH", label: "Email + phone" }]} />
      {f.method !== "PHONE" && <EmailField required label="Email" value={f.email} onChange={set("email")} />}
      {f.method !== "EMAIL" && <div className="grid gap-4">
        <Select label="Country" value={f.country} onChange={(v) => setF({ ...f, country: v })} options={(countries.data ?? []).map((c) => ({ value: c.code, label: c.name, hint: c.dial }))} loading={countries.isLoading} />
        <PhoneField required label={`Phone number${dial ? " (" + dial + ")" : ""}`} autoComplete="tel-national" placeholder="76 000000" hint="Without the country code" value={f.phone} onChange={set("phone")} /></div>}
      <PasswordField required minLength={10} label="Password" placeholder="At least 10 characters" autoComplete="new-password" value={f.password} onChange={set("password")} />
      {err && <InlineAlert tone="danger">{err}</InlineAlert>}
      <label className="flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" required checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#15803d]" /><span>I agree to the <Link to="/legal/terms" target="_blank" className="font-semibold text-brand-600">Terms &amp; conditions</Link> and the <Link to="/legal/privacy" target="_blank" className="font-semibold text-brand-600">Privacy policy</Link>.</span></label>
      <Button type="submit" size="lg" loading={reg.isPending} disabled={!agree}>Create account</Button>
      <GoogleButton />
    </form></AuthLayout>);
}
