import { useEffect, useRef, useState } from "react";
import { ask, askText } from "./ui/kit";
import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, setCsrf } from "./api";
import { fmt } from "./money";
import { DataTable } from "./ui/DataTable";
import { Shell } from "./layout/Shell";
import { Skeleton, StatCard, PageHeader } from "./ui/kit";
import { Banknote, Building2, DatabaseBackup, LayoutDashboard, Mail, Plug, Scale, ScrollText, ShieldCheck, UserCog, Users2, Building, Wallet2, CalendarCheck, Undo2, Ticket } from "lucide-react";

const card = "mx-auto mt-16 grid max-w-sm animate-fade-up gap-4 rounded-2xl border border-line bg-white p-8 shadow-[var(--shadow-pop)]";
const inp = "w-full";
const btn = "h-11 rounded-[10px] bg-brand-600 px-4 font-semibold text-white hover:bg-brand-700 disabled:opacity-60";
const useA = () => { const { code } = useParams(); return { code: code!, p: (path: string) => `/platform-admin/${code}${path}` }; };

// ───── Login (password + authenticator code OR recovery code) ─────
export function AdminLogin() {
  const { code, p } = useA(); const nav = useNavigate();
  const [f, setF] = useState({ email: "", password: "", totp: "", recoveryCode: "" }); const [useRec, setUseRec] = useState(false); const [msg, setMsg] = useState("");
  const m = useMutation({ mutationFn: () => api<{ csrfToken: string }>(p("/login"), { method: "POST", body: JSON.stringify({ email: f.email, password: f.password, ...(useRec ? (f.recoveryCode ? { recoveryCode: f.recoveryCode } : {}) : (f.totp ? { totp: f.totp } : {})) }) }),
    onSuccess: (r) => { setCsrf(r.csrfToken); nav(`/${code}/dashboard`); }, onError: () => setMsg("Invalid credentials or expired access link.") });
  return (
    <form onSubmit={(e) => { e.preventDefault(); setMsg(""); m.mutate(); }} className={card}>
      <h1 className="text-xl font-bold">Platform access</h1>
      <input required type="email" placeholder="Email" autoComplete="username" className={inp} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <input required type="password" placeholder="Password" autoComplete="current-password" className={inp} onChange={(e) => setF({ ...f, password: e.target.value })} />
      {useRec ? <input placeholder="Recovery code (XXXXX-XXXXX)" className={inp} onChange={(e) => setF({ ...f, recoveryCode: e.target.value })} />
        : <input inputMode="numeric" pattern="\d{6}" maxLength={6} placeholder="Authenticator code (blank if MFA is off)" className={inp} onChange={(e) => setF({ ...f, totp: e.target.value })} />}
      <button className={btn} disabled={m.isPending}>Sign in</button>
      <button type="button" className="text-left text-sm font-medium text-brand-600 hover:underline" onClick={() => setUseRec(!useRec)}>{useRec ? "Use authenticator code" : "Use a recovery code"}</button>
      <p className="text-sm"><Link className="font-medium text-brand-600 hover:underline" to={`/${code}/forgot`}>Forgot password</Link> · <Link className="font-medium text-brand-600 hover:underline" to={`/${code}/accept-invite`}>Accept invitation</Link></p>
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}
    </form>);
}

// ───── Public-within-route pages ─────
export function AdminForgot() {
  const { code, p } = useA(); const [email, setEmail] = useState(""); const [sent, setSent] = useState(false);
  const m = useMutation({ mutationFn: () => api(p("/forgot"), { method: "POST", body: JSON.stringify({ email }) }), onSuccess: () => setSent(true) });
  if (sent) return <div className={card}><p>If the account exists, a reset token was emailed (valid 15 minutes).</p><Link className="font-medium text-brand-600 hover:underline" to={`/${code}/reset`}>Enter token</Link></div>;
  return <form className={card} onSubmit={(e) => { e.preventDefault(); m.mutate(); }}><h1 className="text-xl font-bold">Reset password</h1><input required type="email" placeholder="Email" className={inp} onChange={(e) => setEmail(e.target.value)} /><button className={btn}>Email me a token</button></form>;
}
export function AdminReset() {
  const { code, p } = useA(); const [f, setF] = useState({ token: "", password: "", totp: "", recoveryCode: "" }); const [rec, setRec] = useState(false); const [msg, setMsg] = useState(""); const [ok, setOk] = useState(false);
  const m = useMutation({ mutationFn: () => api(p("/reset"), { method: "POST", body: JSON.stringify({ token: f.token, password: f.password, ...(rec ? { recoveryCode: f.recoveryCode } : { totp: f.totp }) }) }), onSuccess: () => setOk(true), onError: () => setMsg("Invalid or expired details.") });
  if (ok) return <div className={card}><p>Password changed. All sessions were signed out.</p><Link className="font-medium text-brand-600 hover:underline" to={`/${code}/login`}>Sign in</Link></div>;
  return (
    <form className={card} onSubmit={(e) => { e.preventDefault(); setMsg(""); m.mutate(); }}><h1 className="text-xl font-bold">Choose a new password</h1>
      <input required placeholder="Reset token from email" className={inp} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} />
      <input required type="password" minLength={12} autoComplete="new-password" placeholder="New password (min 12)" className={inp} onChange={(e) => setF({ ...f, password: e.target.value })} />
      {rec ? <input required placeholder="Recovery code" className={inp} onChange={(e) => setF({ ...f, recoveryCode: e.target.value })} /> : <input required inputMode="numeric" pattern="\d{6}" maxLength={6} placeholder="Authenticator code" className={inp} onChange={(e) => setF({ ...f, totp: e.target.value })} />}
      <button type="button" className="text-left text-sm font-medium text-brand-600 hover:underline" onClick={() => setRec(!rec)}>{rec ? "Use authenticator code" : "Use a recovery code"}</button>
      <button className={btn} disabled={m.isPending}>Change password</button>{msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</form>);
}
export function AcceptInvite() {
  const { code, p } = useA(); const [f, setF] = useState({ token: "", password: "" }); const [mfa, setMfa] = useState<{ secret: string } | null>(null); const [totp, setTotp] = useState(""); const [codes, setCodes] = useState<string[] | null>(null); const [msg, setMsg] = useState("");
  const begin = useMutation({ mutationFn: () => api<{ secret: string }>(p("/accept-invite/begin"), { method: "POST", body: JSON.stringify(f) }), onSuccess: setMfa, onError: () => setMsg("Invalid or expired invitation, or weak password (min 12).") });
  const fin = useMutation({ mutationFn: () => api<{ recoveryCodes: string[] }>(p("/accept-invite/finish"), { method: "POST", body: JSON.stringify({ ...f, code: totp }) }), onSuccess: (r) => setCodes(r.recoveryCodes), onError: () => setMsg("Invalid code.") });
  if (codes) return <div className={card}><h1 className="text-xl font-bold">Save your recovery codes</h1><p className="text-sm">Each works once if you lose your authenticator. They will not be shown again.</p><pre className="rounded bg-slate-100 p-3 text-sm">{codes.join("\n")}</pre><Link className={btn + " text-center"} to={`/${code}/login`}>Continue to sign in</Link></div>;
  if (mfa) return (
    <form className={card} onSubmit={(e) => { e.preventDefault(); setMsg(""); fin.mutate(); }}><h1 className="text-xl font-bold">Set up your authenticator</h1><p className="text-sm">Add this key to an authenticator app, then enter the 6-digit code.</p>
      <code className="break-all rounded bg-slate-100 p-2 text-xs">{mfa.secret}</code><input required inputMode="numeric" pattern="\d{6}" maxLength={6} className={inp} placeholder="123456" onChange={(e) => setTotp(e.target.value)} /><button className={btn}>Activate account</button>{msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</form>);
  return (
    <form className={card} onSubmit={(e) => { e.preventDefault(); setMsg(""); begin.mutate(); }}><h1 className="text-xl font-bold">Accept invitation</h1>
      <input required placeholder="Invitation token" className={inp} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} />
      <input required type="password" minLength={12} autoComplete="new-password" placeholder="Choose a password (min 12)" className={inp} onChange={(e) => setF({ ...f, password: e.target.value })} /><button className={btn}>Continue</button>{msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</form>);
}

// ───── Authenticated shell with inactivity logout ─────
export function AdminShell() {
  const { code, p } = useA(); const nav = useNavigate();
  const [ready, setReady] = useState(false); const [who, setWho] = useState<{ fullName: string; role: string } | null>(null);
  const idle = useRef(600);
  const timer = useRef<number>();
  const leave = () => { setCsrf(""); nav("/", { replace: true }); };
  useEffect(() => {
    if (!/^\d{6}$/.test(code)) { nav("/", { replace: true }); return; }
    api<{ fullName: string; role: string; csrfToken: string; idleTimeoutSeconds: number }>(p("/me")).then((r) => { setCsrf(r.csrfToken); idle.current = r.idleTimeoutSeconds; setWho(r); setReady(true); }).catch(() => nav(`/${code}/login`, { replace: true }));
  }, [code]);
  useEffect(() => { // client-side idle timer mirrors the server's (server remains authoritative)
    if (!ready) return;
    const reset = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { api(p("/logout"), { method: "POST" }).catch(() => null).finally(leave); }, Math.max(30, idle.current - 15) * 1000); };
    const ev = ["pointerdown", "keydown", "scroll"]; ev.forEach((e) => window.addEventListener(e, reset, { passive: true })); reset();
    return () => { ev.forEach((e) => window.removeEventListener(e, reset)); window.clearTimeout(timer.current); };
  }, [ready]);
  const stats = useQuery({ queryKey: ["adm", "stats", ""], queryFn: () => api<Record<string, any>>(p("/stats")), retry: false, enabled: ready });
  if (!ready) return <div className="grid h-screen place-items-center"><Skeleton className="h-10 w-48" /></div>;
  const I = [["dashboard", "Dashboard", LayoutDashboard, "Overview"], ["parks", "Parks", Building2, "Platform"], ["admins", "Administrators", UserCog, "Platform"], ["users", "Users", Users2, "Platform"], ["transactions", "Transactions", Banknote, "Finance"], ["audit", "Audit log", ScrollText, "Security"], ["settings", "Integrations", Plug, "Platform"], ["legal", "Legal pages", Scale, "Content"], ["messages", "Messages", Mail, "Content"], ["backups", "Backups", DatabaseBackup, "Security"], ["security", "My security", ShieldCheck, "Security"]] as const;
  const order = ["Overview", "Platform", "Finance", "Content", "Security"];
  const groups = order.map((t) => ({ title: t === "Overview" ? undefined : t, items: I.filter((x) => x[3] === t).map(([to, label, icon]) => ({ to: `/${code}/${to}`, label, icon })) }));
  return <Shell alerts={Number(stats.data?.pendingRefunds) > 0 ? [{ text: `${stats.data?.pendingRefunds} refund(s) awaiting payout`, to: `/${code}/transactions` }] : stats.data ? [] : undefined} brand="Platform admin" tag="Restricted area" groups={groups} user={{ name: who?.fullName ?? "", role: (who?.role ?? "").replace(/_/g, " ") }} crumbRoot={{ label: "Platform", to: `/${code}/dashboard` }}
    onLogout={() => api(p("/logout"), { method: "POST" }).catch(() => null).finally(leave)} profileLinks={[{ label: "My security", icon: ShieldCheck, to: `/${code}/security` }]} />;
}

function useAdminQuery<T>(key: string, path: string, qs = "") {
  const { p } = useA(); const nav = useNavigate(); const { code } = useParams();
  return useQuery({ queryKey: ["adm", key, qs], queryFn: () => api<T>(p(path + qs)).catch((e) => { if (e.status === 401) nav(`/${code}/login`); throw e; }), retry: false });
}
const Table = ({ head, rows }: { head: string[]; rows: (string | number | JSX.Element)[][] }) => (
  <DataTable rows={rows} rowKey={(r) => String(rows.indexOf(r))} cols={head.map((h, i) => ({ key: String(i), header: h, render: (r: (string | number | JSX.Element)[]) => r[i] }))}
    searchText={(r) => r.filter((c) => typeof c === "string" || typeof c === "number").join(" ")} />);
const Denied = () => <p className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">Your role does not permit this view.</p>;

export function Dashboard() {
  const s = useAdminQuery<Record<string, any>>("stats", "/stats");
  if (s.isError) return <Denied />; if (!s.data) return <p>Loading…</p>;
  const d = s.data; const full = d.collected30d !== undefined;
  return <><PageHeader title="Platform overview" description="Live figures across every park on the platform." />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="Active parks" value={d.parks.ACTIVE ?? 0} icon={Building} tone="ok" /><StatCard label="Suspended parks" value={d.parks.SUSPENDED ?? 0} icon={Building2} tone="warn" /><StatCard label="Registered users" value={d.users} icon={Users2} tone="info" />
      {full && <><StatCard label="Bookings today" value={d.bookingsToday} icon={Ticket} /><StatCard label="Confirmed (30 days)" value={d.confirmed30d} icon={CalendarCheck} tone="ok" /><StatCard label="Collected (30 days)" value={fmt(d.collected30d)} icon={Wallet2} tone="brand" /><StatCard label="Refunds awaiting payout" value={d.pendingRefunds} icon={Undo2} tone={Number(d.pendingRefunds) > 0 ? "warn" : "neutral"} /></>}</div></>;
}

export function Parks() {
  const { p } = useA(); const qc = useQueryClient(); const q = useAdminQuery<any[]>("parks", "/parks"); const [f, setF] = useState({ name: "", slug: "" }); const [err, setErr] = useState("");
  const done = () => { setErr(""); qc.invalidateQueries({ queryKey: ["adm", "parks"] }); };
  const add = useMutation({ mutationFn: () => api(p("/parks"), { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setF({ name: "", slug: "" }); done(); }, onError: (e: any) => setErr(e.status === 409 ? "Slug already in use" : e.status === 403 ? "Not permitted" : "Check the name and slug (lowercase, hyphens)") });
  const st = useMutation({ mutationFn: (a: { id: string; status: string }) => api(p(`/parks/${a.id}/status`), { method: "POST", body: JSON.stringify({ status: a.status }) }), onSuccess: done, onError: () => setErr("Not permitted") });
  if (q.isError) return <Denied />;
  return (<div className="grid gap-3">
    <form className="flex flex-wrap gap-2 rounded-xl bg-white p-3 shadow-sm" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}><input required placeholder="Park name" className={inp} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /><input required placeholder="slug-e.g. bo-transport-park" pattern="[a-z0-9]+(-[a-z0-9]+)*" className={inp} value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /><button className={btn + " px-4"}>Create park</button></form>
    {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    <Table head={["Park", "Login route", "Status", ""]} rows={(q.data ?? []).map((t) => [t.name, `/${t.slug}/login`, t.status, <span className="space-x-1">{["ACTIVE", "SUSPENDED", "INACTIVE"].filter((s) => s !== t.status).map((s) => <button key={s} className="rounded border px-2" onClick={async () => (await ask(`Set ${t.name} to ${s}?`)) && st.mutate({ id: t.id, status: s })}>{s.toLowerCase()}</button>)}</span>])} /></div>);
}

export function Admins() {
  const { p } = useA(); const qc = useQueryClient(); const q = useAdminQuery<any[]>("admins", "/admins"); const [f, setF] = useState({ fullName: "", email: "", role: "PLATFORM_ADMIN" }); const [msg, setMsg] = useState("");
  const inv = useMutation({ mutationFn: () => api(p("/admins"), { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { setMsg("Invitation emailed (valid 24h)."); qc.invalidateQueries({ queryKey: ["adm", "admins"] }); }, onError: (e: any) => setMsg(e.status === 403 ? "Only a super administrator can invite." : e.status === 409 ? "That email already has an account." : "Check the details.") });
  const sus = useMutation({ mutationFn: (id: string) => api(p(`/admins/${id}/suspend`), { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["adm", "admins"] }), onError: () => setMsg("Not permitted") });
  if (q.isError) return <Denied />;
  return (<div className="grid gap-3">
    <form className="flex flex-wrap gap-2 rounded-xl bg-white p-3 shadow-sm" onSubmit={(e) => { e.preventDefault(); setMsg(""); inv.mutate(); }}><input required placeholder="Full name" className={inp} onChange={(e) => setF({ ...f, fullName: e.target.value })} /><input required type="email" placeholder="Email" className={inp} onChange={(e) => setF({ ...f, email: e.target.value })} />
      <select aria-label="Role" className={inp} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{["PLATFORM_ADMIN", "FINANCE", "SUPPORT", "AUDITOR"].map((r) => <option key={r}>{r}</option>)}</select><button className={btn + " px-4"}>Invite</button></form>
    {msg && <p role="status" className="text-sm">{msg}</p>}
    <Table head={["Name", "Email", "Role", "Status", "MFA", ""]} rows={(q.data ?? []).map((a) => [a.fullName, a.email, a.role, a.status, a.mfa ? "On" : "Off", a.role !== "SUPER_ADMIN" && a.status === "ACTIVE" ? <button className="rounded border border-red-300 px-2 text-red-700" onClick={async () => (await ask("Suspend this administrator and end their sessions?")) && sus.mutate(a.id)}>Suspend</button> : ""])} /></div>);
}

export function Users() {
  const [q, setQ] = useState(""); const r = useAdminQuery<any[]>("users", "/users", q ? `?q=${encodeURIComponent(q)}` : "");
  if (r.isError) return <Denied />;
  return (<div className="grid gap-3"><input placeholder="Search name, exact email or phone (+232…)" className={inp} value={q} onChange={(e) => setQ(e.target.value)} />
    <Table head={["Name", "Email", "Phone", "Status", "Parks"]} rows={(r.data ?? []).map((u) => [u.fullName, u.email ?? "—", u.phone ?? "—", u.status, u.parks.join(", ") || "Passenger"])} /></div>);
}

export function Transactions() {
  const r = useAdminQuery<any[]>("txn", "/transactions"); if (r.isError) return <Denied />;
  return <Table head={["When", "Park", "Booking", "Method", "Status", "Amount"]} rows={(r.data ?? []).map((t) => [new Date(t.at).toLocaleString(), t.park ?? "", t.reference, t.method, t.status, fmt(t.amountMinor, t.currency)])} />;
}

export function AuditLog() {
  const [a, setA] = useState(""); const r = useAdminQuery<any[]>("audit", "/audit", a ? `?action=${encodeURIComponent(a)}` : ""); if (r.isError) return <Denied />;
  return (<div className="grid gap-3"><input placeholder="Filter by action prefix, e.g. platform. or payment." className={inp} value={a} onChange={(e) => setA(e.target.value)} />
    <Table head={["When", "Action", "Actor", "Park", "IP", "Details"]} rows={(r.data ?? []).map((l) => [new Date(l.createdAt).toLocaleString(), l.action, l.actorId?.slice(0, 8) ?? "—", l.tenantId?.slice(0, 8) ?? "—", l.ip ?? "", l.meta ? JSON.stringify(l.meta) : ""])} /></div>);
}

export function Integrations() {
  const r = useAdminQuery<Record<string, any>>("integ", "/integrations"); if (r.isError) return <Denied />;
  const row = (n: string, v: any) => [n, v === true ? "Configured" : v === false ? "Missing credentials" : String(v)];
  return r.data ? <Table head={["Integration", "State"]} rows={[row("Monime payments", r.data.monime), row("Brevo email", r.data.brevo), row("SMS gateway", r.data.sms), row("File storage (R2/S3)", r.data.storage), ["Legal pages reviewed by a lawyer", `${r.data.legalReviewed} of ${r.data.legalTotal}`], ["Monime environment", r.data.environment]]} /> : <p>Loading…</p>;
}

// ───── Own MFA (admins may switch it off; always password + current factor) ─────
export function AdminSecurity() {
  const { code, p } = useA(); const nav = useNavigate();
  const st = useAdminQuery<{ enabled: boolean }>("mfa", "/mfa/status"); const qc = useQueryClient();
  const [f, setF] = useState({ password: "", totp: "", recoveryCode: "" }); const [useRec, setUseRec] = useState(false); const [setup, setSetup] = useState<{ secret: string } | null>(null); const [codes, setCodes] = useState<string[] | null>(null); const [code6, setCode6] = useState(""); const [msg, setMsg] = useState("");
  const off = useMutation({ mutationFn: () => api(p("/mfa/disable"), { method: "POST", body: JSON.stringify({ password: f.password, ...(useRec ? { recoveryCode: f.recoveryCode } : { totp: f.totp }) }) }), onSuccess: () => { setCsrf(""); nav(`/${code}/login`); }, onError: () => setMsg("Invalid password or code.") });
  const begin = useMutation({ mutationFn: () => api<{ secret: string }>(p("/mfa/setup"), { method: "POST" }), onSuccess: setSetup, onError: (e: any) => setMsg(e.message) });
  const verify = useMutation({ mutationFn: () => api<{ recoveryCodes: string[] }>(p("/mfa/verify"), { method: "POST", body: JSON.stringify({ code: code6 }) }), onSuccess: (r) => { setSetup(null); setCodes(r.recoveryCodes); qc.invalidateQueries({ queryKey: ["adm", "mfa"] }); }, onError: () => setMsg("Invalid code.") });
  if (!st.data) return <p>Loading…</p>;
  return (
    <div className="mx-auto grid max-w-md gap-3 rounded-xl bg-white p-5 shadow-sm"><h2 className="text-lg font-semibold">Two-step verification: {st.data.enabled ? "On" : "Off"}</h2>
      {codes && <div><p className="text-sm font-semibold">Save these recovery codes now; they are not shown again.</p><pre className="rounded bg-slate-100 p-3 text-sm">{codes.join("\n")}</pre></div>}
      {st.data.enabled ? (
        <form className="grid gap-2" onSubmit={async (e) => { e.preventDefault(); setMsg(""); if ((await ask("Turn off two-step verification? All your sessions will be signed out and future sign-ins need only your password."))) off.mutate(); }}>
          <p className="text-sm text-amber-700">Turning this off lowers the protection of an account with platform-wide access.</p>
          <input required type="password" placeholder="Current password" autoComplete="current-password" className={inp} onChange={(e) => setF({ ...f, password: e.target.value })} />
          {useRec ? <input required placeholder="Recovery code" className={inp} onChange={(e) => setF({ ...f, recoveryCode: e.target.value })} /> : <input required inputMode="numeric" pattern="\d{6}" maxLength={6} placeholder="Authenticator code" className={inp} onChange={(e) => setF({ ...f, totp: e.target.value })} />}
          <button type="button" className="text-left text-sm font-medium text-brand-600 hover:underline" onClick={() => setUseRec(!useRec)}>{useRec ? "Use authenticator code" : "Use a recovery code"}</button>
          <button className="rounded border border-red-300 p-2 text-red-700" disabled={off.isPending}>Turn off two-step verification</button></form>
      ) : setup ? (
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); setMsg(""); verify.mutate(); }}><p className="text-sm">Add this key to an authenticator app and enter the code.</p><code className="break-all rounded bg-slate-100 p-2 text-xs">{setup.secret}</code>
          <input required inputMode="numeric" pattern="\d{6}" maxLength={6} className={inp} placeholder="123456" onChange={(e) => setCode6(e.target.value)} /><button className={btn}>Turn on</button></form>
      ) : <button className={btn} onClick={() => begin.mutate()}>Turn on two-step verification</button>}
      {msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</div>);
}

// ───── Legal page editor + contact inbox ─────
export function LegalAdmin() {
  const { p } = useA(); const qc = useQueryClient(); const q = useAdminQuery<{ slug: string; title: string; body: string; version: number; draft: boolean; reviewedBy?: string | null }[]>("legal", "/legal");
  const [sel, setSel] = useState(""); const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [msg, setMsg] = useState(""); const [rev, setRev] = useState(false); const [reviewer, setReviewer] = useState(""); const [juris, setJuris] = useState("");
  useEffect(() => { const d = q.data?.find((x) => x.slug === sel); if (d) { setTitle(d.title); setBody(d.body); } }, [sel, q.data]);
  const save = useMutation({ mutationFn: () => api(p(`/legal/${sel}`), { method: "PUT", body: JSON.stringify({ title, body, ...(rev ? { reviewedBy: reviewer, jurisdiction: juris } : {}) }) }), onSuccess: () => { setMsg(rev ? "Published as lawyer-reviewed." : "Published (will show 'pending legal review' to the public)."); qc.invalidateQueries({ queryKey: ["adm", "legal"] }); }, onError: () => setMsg("Could not save (min 20 characters).") });
  if (q.isError) return <Denied />;
  return (
    <div className="grid gap-3"><select aria-label="Page" className={inp} value={sel} onChange={(e) => { setSel(e.target.value); setMsg(""); }}><option value="">Choose a page to edit…</option>{q.data?.map((d) => <option key={d.slug} value={d.slug}>{d.title} — {d.draft ? "pending legal review" : `v${d.version} reviewed by ${d.reviewedBy}`}</option>)}</select>
      {sel && <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); setMsg(""); save.mutate(); }}><input required className={inp} value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea required rows={16} className={inp + " font-mono text-sm"} value={body} onChange={(e) => setBody(e.target.value)} /><p className="text-xs text-slate-500">Use "# Heading" lines and blank lines between paragraphs. Have a lawyer review before publishing.</p>
        <fieldset className="rounded border p-3 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={rev} onChange={(e) => setRev(e.target.checked)} /> A qualified lawyer has reviewed exactly this text</label>{rev && <div className="mt-2 grid gap-2 sm:grid-cols-2"><input required placeholder="Reviewer name / firm" className={inp} value={reviewer} onChange={(e) => setReviewer(e.target.value)} /><input required placeholder="Jurisdiction (e.g. Sierra Leone)" className={inp} value={juris} onChange={(e) => setJuris(e.target.value)} /></div>}<p className="mt-1 text-xs text-slate-500">Any edit clears the previous review. This records who attested; it does not replace legal advice.</p></fieldset>
        <button className={btn}>Publish new version</button></form>}{msg && <p role="status" className="text-sm">{msg}</p>}</div>);
}

export function Messages() {
  const { p, code } = useA(); const qc = useQueryClient(); const [st, setSt] = useState("NEW"); const q = useAdminQuery<any[]>("msgs", "/messages", `?status=${st}`);
  const mark = useMutation({ mutationFn: (a: { id: string; status: string }) => api(p(`/messages/${a.id}/status`), { method: "POST", body: JSON.stringify({ status: a.status }) }), onSuccess: () => qc.invalidateQueries({ queryKey: ["adm", "msgs"] }) });
  if (q.isError) return <Denied />;
  return (
    <div className="grid gap-3"><div className="flex gap-2">{["NEW", "READ", "RESOLVED"].map((s) => <button key={s} className={`rounded border px-3 py-1 ${st === s ? "bg-[#1d4ed8] text-white" : ""}`} onClick={() => setSt(s)}>{s}</button>)}</div>
      {q.data?.map((m) => <article key={m.id} className="rounded-xl bg-white p-3 shadow-sm"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{m.subject} <span className="rounded bg-slate-100 px-2 text-xs">{m.category}</span></h3><span className="text-xs text-slate-500">{new Date(m.createdAt).toLocaleString()}</span></div>
        <p className="text-sm text-slate-600">{m.name} · {m.email}{m.phone ? ` · ${m.phone}` : ""} · {m.country}</p><p className="mt-2 whitespace-pre-wrap text-sm">{m.message}</p>
        {m.attachment && <a className="mt-1 inline-block text-sm font-medium text-brand-600 hover:underline" href={`/api/v1/platform-admin/${code}/messages/${m.id}/attachment`}>Download attachment ({Math.ceil(m.attachment.size / 1024)} KB)</a>}
        {m.replies?.map((r: any) => <p key={r.id} className="mt-2 rounded bg-blue-50 p-2 text-sm"><b>Reply{r.delivery === "FAILED" ? " (email failed)" : ""}:</b> {r.body}</p>)}
        <ReplyBox id={m.id} />
        <div className="mt-2 space-x-2">{["READ", "RESOLVED"].filter((s) => s !== m.status).map((s) => <button key={s} className="rounded border px-2 text-sm" onClick={() => mark.mutate({ id: m.id, status: s })}>Mark {s.toLowerCase()}</button>)}</div></article>)}
      {q.data?.length === 0 && <p className="text-slate-500">No messages.</p>}</div>);
}

function ReplyBox({ id }: { id: string }) {
  const { p } = useA(); const qc = useQueryClient(); const [t, setT] = useState(""); const [msg, setMsg] = useState("");
  const send = useMutation({ mutationFn: () => api(p(`/messages/${id}/reply`), { method: "POST", body: JSON.stringify({ body: t }) }), onSuccess: () => { setT(""); setMsg(""); qc.invalidateQueries({ queryKey: ["adm", "msgs"] }); }, onError: (e: any) => { setMsg(e.status === 502 ? "Saved, but the email could not be delivered." : "Could not send."); qc.invalidateQueries({ queryKey: ["adm", "msgs"] }); } });
  return <form className="mt-2 grid gap-1" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}><textarea required minLength={3} rows={2} placeholder="Write a reply (emailed to the sender)" className="rounded border p-2 text-sm" value={t} onChange={(e) => setT(e.target.value)} /><button className="justify-self-start rounded border px-3 py-1 text-sm" disabled={send.isPending}>{send.isPending ? "Sending…" : "Send reply & resolve"}</button>{msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</form>;
}

type BRun = { id: string; kind: string; status: string; bytes: string | null; rows: number | null; filesCopied: number | null; filesTotal: number | null; error: string | null; startedAt: string; finishedAt: string | null };
export function Backups() {
  const { p } = useA(); const qc = useQueryClient(); const [msg, setMsg] = useState(""); const [vr, setVr] = useState<Record<string, string>>({});
  const q = useAdminQuery<{ configured: boolean; runs: BRun[] }>("backups", "/backups");
  const run = useMutation({ mutationFn: () => api<{ ok: boolean; error?: string }>(p("/backups"), { method: "POST" }), onSuccess: () => { setMsg("Backup completed."); qc.invalidateQueries({ queryKey: ["adm", "backups"] }); }, onError: (e: any) => { setMsg(e.status === 409 ? "A backup is already running." : e.status === 403 ? "Only super admins can run backups." : "Backup failed: see the list for details."); qc.invalidateQueries({ queryKey: ["adm", "backups"] }); } });
  const verify = useMutation({ mutationFn: (id: string) => api<{ ok: boolean; rows: number; error?: string }>(p(`/backups/${id}/verify`), { method: "POST" }).then((r) => [id, r] as const), onSuccess: ([id, r]) => setVr({ ...vr, [id]: r.ok ? `Verified: authentic, ${r.rows} rows match.` : `FAILED: ${r.error}` }), onError: () => setMsg("Verification could not run.") });
  if (q.isError) return <p className="text-red-600">Only super admins can view backups.</p>;
  const mb = (b: string | null) => (b ? `${(Number(b) / 1048576).toFixed(2)} MB` : "-");
  return (<div className="grid gap-3"><div className="flex flex-wrap items-center gap-3"><h1 className="text-xl font-bold">Backups</h1><button className={btn} disabled={!q.data?.configured || run.isPending} onClick={() => { setMsg(""); run.mutate(); }}>{run.isPending ? "Backing up…" : "Back up now"}</button></div>
    {q.data && !q.data.configured && <p role="alert" className="rounded bg-amber-50 p-2 text-sm text-amber-800">Backups are not configured. Set the R2_* variables and BACKUP_ENCRYPTION_KEY on the server.</p>}
    <p className="text-sm text-slate-600">Encrypted copies of the whole database (and uploaded files) go to Cloudflare R2 every day. Restoring is done from the server command line only (see docs/RECOVERY.md). Verify regularly: an untested backup is not a backup.</p>
    {msg && <p role="status" className="text-sm">{msg}</p>}
    <ul className="grid gap-2">{q.data?.runs.map((r) => <li key={r.id} className="rounded-xl bg-white p-3 text-sm shadow-sm"><div className="flex flex-wrap items-center gap-2"><span className={`rounded px-2 py-0.5 text-xs font-semibold ${r.status === "SUCCEEDED" ? "bg-green-100 text-green-800" : r.status === "FAILED" ? "bg-red-100 text-red-700" : "bg-slate-100"}`}>{r.status}</span><span>{new Date(r.startedAt).toLocaleString()}</span><span className="text-slate-500">{r.kind.toLowerCase()}</span>{r.status === "SUCCEEDED" && <><span>{mb(r.bytes)} · {r.rows} rows · {r.filesTotal ?? 0} files ({r.filesCopied ?? 0} new)</span><button className="ml-auto rounded border px-2 py-1" disabled={verify.isPending} onClick={() => verify.mutate(r.id)}>Verify</button></>}</div>
      {r.error && <p className="mt-1 text-red-600">{r.error}</p>}{vr[r.id] && <p className={`mt-1 ${vr[r.id].startsWith("FAILED") ? "text-red-600" : "text-green-700"}`}>{vr[r.id]}</p>}</li>)}</ul>
    {q.data?.runs.length === 0 && <p className="text-slate-500">No backups yet.</p>}</div>);
}
