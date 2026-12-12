import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { api } from "./api";

const card = "mx-auto my-12 grid max-w-sm animate-fade-up gap-4 rounded-2xl border border-line bg-white p-8 shadow-[var(--shadow-pop)]";
const inp = "rounded border p-2";
const btn = "rounded bg-[#1d4ed8] p-2 font-semibold text-white disabled:opacity-60";

export function Forgot() {
  const [id, setId] = useState(""); const [sent, setSent] = useState(false);
  const m = useMutation({ mutationFn: () => api("/auth/forgot", { method: "POST", body: JSON.stringify({ identifier: id }) }), onSuccess: () => setSent(true) });
  return sent ? <div className={card}><p>If an account exists, a reset link was sent. It expires in 30 minutes.</p></div> : (
    <form className={card} onSubmit={(e) => { e.preventDefault(); m.mutate(); }}><h1 className="text-2xl font-bold text-ink">Forgot password</h1>
      <input required className={inp} placeholder="Email or phone (+232…)" value={id} onChange={(e) => setId(e.target.value)} /><button className={btn} disabled={m.isPending}>Send reset link</button></form>);
}

function SetPassword({ endpoint, title }: { endpoint: "reset" | "activate"; title: string }) {
  const { token } = useParams(); const [p, setP] = useState(""); const [p2, setP2] = useState(""); const [err, setErr] = useState(""); const [ok, setOk] = useState(false);
  const m = useMutation({ mutationFn: () => api(`/auth/${endpoint}`, { method: "POST", body: JSON.stringify({ token, password: p }) }), onSuccess: () => setOk(true), onError: (e: any) => setErr(e.status === 422 ? "Password must be at least 10 characters" : "This link is invalid or has expired.") });
  if (ok) return <div className={card}><p>Done. You can now sign in.</p><Link className="font-medium text-brand-600 hover:underline" to="/login">Sign in</Link></div>;
  return (
    <form className={card} onSubmit={(e) => { e.preventDefault(); if (p !== p2) return setErr("Passwords do not match"); setErr(""); m.mutate(); }}><h1 className="text-2xl font-bold text-ink">{title}</h1>
      <input required type="password" minLength={10} autoComplete="new-password" placeholder="New password (min 10)" className={inp} value={p} onChange={(e) => setP(e.target.value)} />
      <input required type="password" minLength={10} autoComplete="new-password" placeholder="Repeat password" className={inp} value={p2} onChange={(e) => setP2(e.target.value)} />
      <button className={btn} disabled={m.isPending}>Save password</button>{err && <p role="alert" className="text-sm text-danger">{err}</p>}</form>);
}
export const ResetPassword = () => <SetPassword endpoint="reset" title="Choose a new password" />;
export const Activate = () => <SetPassword endpoint="activate" title="Activate your account" />;

export function MfaSettings() {
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null); const [code, setCode] = useState(""); const [msg, setMsg] = useState(""); const [rc, setRc] = useState<string[] | null>(null);
  const start = useMutation({ mutationFn: () => api<{ secret: string; otpauthUrl: string }>("/auth/mfa/setup", { method: "POST" }), onSuccess: setSetup, onError: (e: any) => setMsg(e.message) });
  const verify = useMutation({ mutationFn: () => api<{ recoveryCodes: string[] }>("/auth/mfa/verify", { method: "POST", body: JSON.stringify({ code }) }), onSuccess: (r) => { setSetup(null); setRc(r.recoveryCodes); setMsg("Two-step verification is on."); }, onError: () => setMsg("Invalid code") });
  return (
    <div className={card}><h1 className="text-2xl font-bold text-ink">Two-step verification</h1>
      {!setup && <button className={btn} onClick={() => start.mutate()}>Set up authenticator app</button>}
      {setup && <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); verify.mutate(); }}>
        <p className="text-sm">Add this key in your authenticator app, then enter the 6-digit code.</p>
        <code className="break-all rounded bg-slate-100 p-2 text-xs">{setup.secret}</code>
        <input required inputMode="numeric" pattern="\d{6}" maxLength={6} className={inp} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} /><button className={btn}>Confirm</button></form>}
      {rc && <div><p className="text-sm font-semibold">Save these recovery codes now — each works once and they are not shown again.</p><pre className="mt-1 rounded bg-slate-100 p-3 text-sm">{rc.join("\n")}</pre></div>}
      {msg && <p role="status" className="text-sm">{msg}</p>}
      <ChangeContact /></div>);
}

function ChangeContact() {
  const [f, setF] = useState({ type: "EMAIL", value: "", country: "SL", password: "" }); const [step, setStep] = useState<"form" | "code" | "done">("form"); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  const req = useMutation({ mutationFn: () => api("/auth/contact/request", { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setErr(""); setStep("code"); }, onError: (e: any) => setErr(e.message) });
  const conf = useMutation({ mutationFn: () => api("/auth/contact/confirm", { method: "POST", body: JSON.stringify({ type: f.type, value: f.value, country: f.country, code }) }), onSuccess: () => setStep("done"), onError: () => setErr("Invalid or expired code") });
  if (step === "done") return <p role="status" className="text-sm">Contact updated. Other devices were signed out.</p>;
  return (
    <form className="mt-4 grid gap-2 border-t pt-4" onSubmit={(e) => { e.preventDefault(); setErr(""); step === "form" ? req.mutate() : conf.mutate(); }}>
      <h2 className="font-semibold">Change email or phone</h2>
      {step === "form" ? <>
        <select aria-label="Type" className={inp} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="EMAIL">Email</option><option value="PHONE">Phone</option></select>
        <input required placeholder={f.type === "EMAIL" ? "New email" : "New phone number"} className={inp} onChange={(e) => setF({ ...f, value: e.target.value })} />
        {f.type === "PHONE" && <input required maxLength={2} placeholder="Country code (e.g. SL)" className={inp} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value.toUpperCase() })} />}
        <input required type="password" placeholder="Current password" autoComplete="current-password" className={inp} onChange={(e) => setF({ ...f, password: e.target.value })} /><button className={btn}>Send code to new contact</button></> :
        <><input required maxLength={6} minLength={6} placeholder="6-character code" className={inp + " text-center font-mono uppercase"} value={code} onChange={(e) => setCode(e.target.value)} /><button className={btn}>Confirm change</button></>}
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </form>);
}
