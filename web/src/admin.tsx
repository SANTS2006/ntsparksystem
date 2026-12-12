import { PasswordInput } from "./ui/forms";
import { Loading } from "./ui/kit";
import { useEffect, useRef, useState } from "react";
import { AuthLayout } from "./ui/Auth";
import { LogoutScreen } from "./layout/Frames";
import { Button, InlineAlert } from "./ui/kit";
import { PasswordField, TextField } from "./ui/forms";
import { ask, askText } from "./ui/kit";
import { Link, Navigate, NavLink, Outlet, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, setCsrf } from "./api";
import { fmt } from "./money";
import { DataTable } from "./ui/DataTable";
import { Shell } from "./layout/Shell";
import { Skeleton, StatCard, PageHeader, Modal, ConfirmDialog, StatusBadge, Badge, useToast } from "./ui/kit";
import { FormSection, Select } from "./ui/forms";
import { Banknote, Building2, UserRound, DatabaseBackup, LayoutDashboard, Mail, Plug, Scale, ScrollText, ShieldCheck, UserCog, Users2, Building, Plus, MessageSquareHeart, Bell, Wallet2, CalendarCheck, Undo2, Ticket } from "lucide-react";

const card = "grid gap-4";
const inp = "w-full";
const btn = "inline-flex h-11 items-center justify-center rounded-[10px] bg-brand-600 px-4 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-60";
const useA = () => { const { code } = useParams(); return { code: code!, p: (path: string) => `/platform-admin/${code}${path}` }; };

// ───── Login (password + authenticator code OR recovery code) ─────
export function AdminLogin() {
  const { code, p } = useA(); const nav = useNavigate();
  const [f, setF] = useState({ email: "", password: "", totp: "", recoveryCode: "" }); const [step, setStep] = useState<"creds" | "code">("creds"); const [useRec, setUseRec] = useState(false); const [msg, setMsg] = useState("");
  const done = (r: { csrfToken: string }) => { setCsrf(r.csrfToken); nav(`/${code}/dashboard`); };
  const body = (withFactor: boolean) => JSON.stringify({ email: f.email, password: f.password, ...(withFactor ? (useRec ? { recoveryCode: f.recoveryCode } : { totp: f.totp }) : {}) });
  const login = useMutation({ mutationFn: () => api<{ csrfToken: string }>(p("/login"), { method: "POST", body: body(step === "code") }), onSuccess: done, onError: () => setMsg(step === "code" ? "That code is not valid. Check your authenticator app and try again." : "Invalid credentials or expired access link.") });
  const check = useMutation({ mutationFn: () => api<{ mfaRequired: boolean }>(p("/login/check"), { method: "POST", body: body(false) }), onSuccess: (r) => (r.mfaRequired ? setStep("code") : login.mutate()), onError: () => setMsg("Invalid credentials or expired access link.") });
  return step === "creds" ? (
    <AuthLayout title="Platform sign in" subtitle="Step 1 of 2 · enter your administrator email and password.">
      <form onSubmit={(e) => { e.preventDefault(); setMsg(""); check.mutate(); }} className="grid gap-5">
        <TextField required type="email" label="Email" placeholder="you@company.com" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <PasswordField required label="Password" placeholder="Your password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        {msg && <InlineAlert tone="danger">{msg}</InlineAlert>}
        <Button type="submit" size="lg" loading={check.isPending || login.isPending}>Continue</Button>
        <p className="text-center text-sm"><Link className="font-medium text-brand-600" to={`/${code}/forgot`}>Forgot password</Link> · <Link className="font-medium text-brand-600" to={`/${code}/accept-invite`}>Accept invitation</Link></p>
      </form></AuthLayout>) : (
    <AuthLayout title="Two-step verification" subtitle="Step 2 of 2 · enter the 6-digit code from your authenticator app.">
      <form onSubmit={(e) => { e.preventDefault(); setMsg(""); login.mutate(); }} className="grid gap-5">
        {useRec ? <TextField required autoFocus label="Recovery code" placeholder="XXXXX-XXXXX" value={f.recoveryCode} onChange={(e) => setF({ ...f, recoveryCode: e.target.value })} />
          : <TextField required autoFocus label="Authenticator code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="123456" autoComplete="one-time-code" title="Enter the 6 digits shown in your app" value={f.totp} onChange={(e) => setF({ ...f, totp: e.target.value })} />}
        {msg && <InlineAlert tone="danger">{msg}</InlineAlert>}
        <Button type="submit" size="lg" loading={login.isPending}>Verify and sign in</Button>
        <div className="flex justify-between text-sm"><button type="button" className="font-medium text-brand-600" onClick={() => { setUseRec(!useRec); setMsg(""); }}>{useRec ? "Use authenticator code" : "Use a recovery code"}</button><button type="button" className="font-medium text-brand-600" onClick={() => { setStep("creds"); setMsg(""); }}>Back</button></div>
      </form></AuthLayout>);
}

// ───── Public-within-route pages ─────
export function AdminForgot() {
  const { code, p } = useA(); const [email, setEmail] = useState(""); const [sent, setSent] = useState(false);
  const m = useMutation({ mutationFn: () => api(p("/forgot"), { method: "POST", body: JSON.stringify({ email }) }), onSuccess: () => setSent(true) });
  if (sent) return <div className={card}><p>If the account exists, a reset token was emailed (valid 15 minutes).</p><Link className="font-medium text-brand-600" to={`/${code}/reset`}>Enter token</Link></div>;
  return <form className={card} onSubmit={(e) => { e.preventDefault(); m.mutate(); }}><h1 className="text-xl font-bold">Reset password</h1><input required type="email" placeholder="Email" className={inp} onChange={(e) => setEmail(e.target.value)} /><button className={btn}>Email me a token</button></form>;
}
export function AdminReset() {
  const { code, p } = useA(); const [f, setF] = useState({ token: "", password: "", totp: "", recoveryCode: "" }); const [rec, setRec] = useState(false); const [msg, setMsg] = useState(""); const [ok, setOk] = useState(false);
  const m = useMutation({ mutationFn: () => api(p("/reset"), { method: "POST", body: JSON.stringify({ token: f.token, password: f.password, ...(rec ? { recoveryCode: f.recoveryCode } : { totp: f.totp }) }) }), onSuccess: () => setOk(true), onError: () => setMsg("Invalid or expired details.") });
  if (ok) return <Navigate to={`/${code}/login`} replace state={{ msg: "Password changed. Sign in with your new password." }} />;
  return (
    <form className={card} onSubmit={(e) => { e.preventDefault(); setMsg(""); m.mutate(); }}><h1 className="text-xl font-bold">Choose a new password</h1>
      <input required placeholder="Reset token from email" className={inp} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} />
      <input required type="password" minLength={12} autoComplete="new-password" placeholder="New password (min 12)" className={inp} onChange={(e) => setF({ ...f, password: e.target.value })} />
      {rec ? <input required placeholder="Recovery code" className={inp} onChange={(e) => setF({ ...f, recoveryCode: e.target.value })} /> : <input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="Authenticator code" className={inp} onChange={(e) => setF({ ...f, totp: e.target.value })} />}
      <button type="button" className="text-left text-sm font-medium text-brand-600" onClick={() => setRec(!rec)}>{rec ? "Use authenticator code" : "Use a recovery code"}</button>
      <button className={btn} disabled={m.isPending}>Change password</button>{msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</form>);
}
/** Recovery codes are shown once: the admin must confirm they saved them, then is sent straight to sign in. */
function RecoveryCodes({ codes, to }: { codes: string[]; to: string }) {
  const [saved, setSaved] = useState(false); const [go, setGo] = useState(false);
  if (go) return <Navigate to={to} replace state={{ msg: "Account activated. Sign in with your email, password and authenticator code." }} />;
  return <div className="grid gap-4"><h1 className="text-xl font-bold">Save your recovery codes</h1><p className="text-sm">Each works once if you lose your authenticator. They are shown only now.</p>
    <pre className="rounded-lg border border-white/20 bg-white/10 p-3 text-sm text-white">{codes.join("\n")}</pre>
    <button type="button" className="text-sm font-semibold text-brand-600" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>Copy codes</button>
    <label className="flex cursor-pointer items-start gap-3 text-sm"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[#15803d]" /><span>I have saved these recovery codes somewhere safe.</span></label>
    <Button size="lg" disabled={!saved} onClick={() => setGo(true)}>Continue to sign in</Button></div>;
}
export function AcceptInvite() {
  const { code, p } = useA(); const [f, setF] = useState({ token: "", password: "" }); const [mfa, setMfa] = useState<{ secret: string } | null>(null); const [totp, setTotp] = useState(""); const [codes, setCodes] = useState<string[] | null>(null); const [msg, setMsg] = useState("");
  const begin = useMutation({ mutationFn: () => api<{ secret: string }>(p("/accept-invite/begin"), { method: "POST", body: JSON.stringify(f) }), onSuccess: setMfa, onError: () => setMsg("Invalid or expired invitation, or weak password (min 12).") });
  const fin = useMutation({ mutationFn: () => api<{ recoveryCodes: string[] }>(p("/accept-invite/finish"), { method: "POST", body: JSON.stringify({ ...f, code: totp }) }), onSuccess: (r) => setCodes(r.recoveryCodes), onError: () => setMsg("Invalid code.") });
  if (codes) return <RecoveryCodes codes={codes} to={`/${code}/login`} />;
  if (mfa) return (
    <form className={card} onSubmit={(e) => { e.preventDefault(); setMsg(""); fin.mutate(); }}><h1 className="text-xl font-bold">Set up your authenticator</h1><p className="text-sm">Add this key to an authenticator app, then enter the 6-digit code.</p>
      <code className="break-all rounded bg-slate-100 p-2 text-xs">{mfa.secret}</code><input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} className={inp} placeholder="123456" onChange={(e) => setTotp(e.target.value)} /><button className={btn}>Activate account</button>{msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</form>);
  return (
    <form className={card} onSubmit={(e) => { e.preventDefault(); setMsg(""); begin.mutate(); }}><h1 className="text-xl font-bold">Accept invitation</h1>
      <input required placeholder="Invitation token" className={inp} onChange={(e) => setF({ ...f, token: e.target.value.trim() })} />
      <input required type="password" minLength={12} autoComplete="new-password" placeholder="Choose a password (min 12)" className={inp} onChange={(e) => setF({ ...f, password: e.target.value })} /><button className={btn}>Continue</button>{msg && <p role="alert" className="text-sm text-red-600">{msg}</p>}</form>);
}

// ───── Authenticated shell with inactivity logout ─────
export function AdminShell() {
  const { code, p } = useA(); const nav = useNavigate();
  const [ready, setReady] = useState(false); const [who, setWho] = useState<{ fullName: string; role: string; email?: string; phone?: string; avatarV?: string } | null>(null); const [leaving, setLeaving] = useState(false);
  const idle = useRef(600);
  const timer = useRef<number>();
  const leave = () => { setCsrf(""); window.location.replace("/"); };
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
  if (!ready) return <div className="grid h-screen place-items-center"><Loading /></div>;
  const I = [["dashboard", "Dashboard", LayoutDashboard, "Overview"], ["parks", "Parks", Building2, "Platform"], ["admins", "Administrators", UserCog, "Platform"], ["users", "Users", Users2, "Platform"], ["transactions", "Transactions", Banknote, "Finance"], ["audit", "Audit log", ScrollText, "Security"], ["settings", "Integrations", Plug, "Platform"], ["legal", "Legal pages", Scale, "Content"], ["messages", "Messages", Mail, "Content"], ["backups", "Backups", DatabaseBackup, "Security"], ["security", "My security", ShieldCheck, "Security"], ["feedback", "Feedback", MessageSquareHeart, "Content"], ["notifications", "Notifications", Bell, "Overview"], ["profile", "Profile & settings", UserRound, "Security"]] as const;
  const order = ["Overview", "Platform", "Finance", "Content", "Security"];
  const groups = order.map((t) => ({ title: t === "Overview" ? undefined : t, items: I.filter((x) => x[3] === t).map(([to, label, icon]) => ({ to: `/${code}/${to}`, label, icon })) }));
  return <Shell notifBase={p("/notifications")} notifPage={`/${code}/notifications`} alerts={Number(stats.data?.pendingRefunds) > 0 ? [{ text: `${stats.data?.pendingRefunds} refund(s) awaiting payout`, to: `/${code}/transactions` }] : stats.data ? [] : undefined} brand="Platform admin" tag="Restricted area" groups={groups} user={{ name: who?.fullName ?? "", role: (who?.role ?? "").replace(/_/g, " "), email: who?.email, phone: who?.phone, avatar: who?.avatarV ? `/api/v1${p("/account/avatar")}?v=${who.avatarV}` : null }} crumbRoot={{ label: "Platform", to: `/${code}/dashboard` }}
    onLogout={() => { setLeaving(true); Promise.all([api(p("/logout"), { method: "POST" }).catch(() => null), new Promise((r) => setTimeout(r, 1100))]).finally(leave); }} profileLinks={[{ label: "Profile & settings", icon: UserRound, to: `/${code}/profile` }, { label: "My security", icon: ShieldCheck, to: `/${code}/security` }]}>{leaving && <LogoutScreen mark={null} />}<Outlet /></Shell>;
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
  const { p } = useA(); const qc = useQueryClient(); const toast = useToast(); const q = useAdminQuery<any[]>("parks", "/parks");
  const blank = { name: "", slug: "", adminName: "", adminEmail: "", adminPhone: "", country: "SL" }; const [f, setF] = useState(blank); const [open, setOpen] = useState(false); const [err, setErr] = useState("");
  const [target, setTarget] = useState<{ id: string; name: string; status: string } | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: ["adm", "parks"] });
  const add = useMutation({ mutationFn: () => api(p("/parks"), { method: "POST", body: JSON.stringify({ ...f, adminPhone: f.adminPhone || undefined }) }), onSuccess: () => { toast.success("Park created. The administrator was emailed a link to set their password and open their workspace."); setOpen(false); setF(blank); setErr(""); done(); }, onError: (e: any) => setErr(e.status === 409 ? "That slug or administrator account cannot be used" : e.status === 403 ? "Not permitted" : e.message || "Check the details") });
  const st = useMutation({ mutationFn: (a: { id: string; status: string }) => api(p(`/parks/${a.id}/status`), { method: "POST", body: JSON.stringify({ status: a.status }) }), onSuccess: () => { toast.success("Park status updated"); setTarget(null); done(); }, onError: () => toast.error("Not permitted") });
  if (q.isError) return <Denied />;
  const slugify = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return <>
    <PageHeader title="Parks" description="Every transport park on the platform, and who administers it." actions={<Button icon={Plus} onClick={() => { setErr(""); setOpen(true); }}>Add park</Button>} />
    <DataTable title="Parks" rows={q.data} loading={q.isLoading} rowKey={(t) => t.id} filters={[{ label: "Status", get: (t) => t.status }]} empty={{ title: "No parks yet", action: <Button icon={Plus} onClick={() => setOpen(true)}>Add the first park</Button> }}
      cols={[{ key: "name", header: "Park", sort: (t) => t.name, render: (t) => <span className="font-semibold text-ink">{t.name}</span> }, { key: "slug", header: "Workspace link", text: (t) => `/park/${t.slug}`, render: (t) => <code className="text-xs text-muted">/park/{t.slug}</code> },
        { key: "status", header: "Status", text: (t) => t.status, render: (t) => <StatusBadge status={t.status} /> }, { key: "createdAt", header: "Created", sort: (t) => t.createdAt, text: (t) => new Date(t.createdAt).toLocaleDateString() }]}
      actions={(t) => <span className="inline-flex gap-1.5">{["ACTIVE", "SUSPENDED", "INACTIVE"].filter((s) => s !== t.status).map((s) => <Button key={s} size="sm" variant="secondary" onClick={() => setTarget({ id: t.id, name: t.name, status: s })}>{s.charAt(0) + s.slice(1).toLowerCase()}</Button>)}</span>} />
    <Modal open={open} onClose={() => setOpen(false)} size="lg" title="Add a transport park" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button form="park-form" type="submit" loading={add.isPending}>Create park & invite administrator</Button></>}>
      <form id="park-form" className="grid gap-6" onSubmit={(e) => { e.preventDefault(); setErr(""); add.mutate(); }}>
        <FormSection title="Park" description="How the park appears across the platform."><TextField required minLength={2} label="Park name" placeholder="Bo Transport Park" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: f.slug === slugify(f.name) || !f.slug ? slugify(e.target.value) : f.slug })} />
          <TextField required label="Workspace slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Lowercase letters, numbers and hyphens" hint={`Workspace link: /park/${f.slug || "your-park"}`} value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></FormSection>
        <FormSection title="Park administrator" description="Oversees all operations at this park. They get an email to set a password — no password is ever emailed."><TextField required minLength={2} label="Full name" value={f.adminName} onChange={(e) => setF({ ...f, adminName: e.target.value })} />
          <TextField required type="email" label="Email address" autoComplete="off" value={f.adminEmail} onChange={(e) => setF({ ...f, adminEmail: e.target.value })} />
          <TextField label="Phone number (optional)" type="tel" placeholder="076 000000" hint="Local format for the country below" value={f.adminPhone} onChange={(e) => setF({ ...f, adminPhone: e.target.value })} />
          <Select label="Phone country" value={f.country} onChange={(v) => setF({ ...f, country: v })} options={[["SL", "Sierra Leone"], ["GN", "Guinea"], ["LR", "Liberia"], ["GH", "Ghana"], ["NG", "Nigeria"], ["GB", "United Kingdom"]].map(([value, label]) => ({ value, label }))} /></FormSection>
        {err && <InlineAlert tone="danger">{err}</InlineAlert>}</form></Modal>
    <ConfirmDialog open={!!target} danger={target?.status !== "ACTIVE"} title="Change park status" message={`Set ${target?.name} to ${target?.status.toLowerCase()}?${target?.status === "ACTIVE" ? "" : " Staff will lose access while it is not active."}`} confirmLabel="Change status" loading={st.isPending} onClose={() => setTarget(null)} onConfirm={() => target && st.mutate({ id: target.id, status: target.status })} />
  </>;
}

export function Admins() {
  const { p } = useA(); const qc = useQueryClient(); const toast = useToast(); const q = useAdminQuery<any[]>("admins", "/admins"); const [f, setF] = useState({ fullName: "", email: "", role: "PLATFORM_ADMIN" }); const [open, setOpen] = useState(false); const [err, setErr] = useState(""); const [sel, setSel] = useState<any | null>(null);
  const inv = useMutation({ mutationFn: () => api(p("/admins"), { method: "POST", body: JSON.stringify(f) }), onSuccess: () => { toast.success("Invitation emailed (valid 24 hours)"); setOpen(false); setF({ fullName: "", email: "", role: "PLATFORM_ADMIN" }); qc.invalidateQueries({ queryKey: ["adm", "admins"] }); }, onError: (e: any) => setErr(e.status === 403 ? "Only a super administrator can invite." : e.status === 409 ? "That email already has an account." : "Check the details.") });
  const sus = useMutation({ mutationFn: (id: string) => api(p(`/admins/${id}/suspend`), { method: "POST" }), onSuccess: () => { toast.success("Administrator suspended"); setSel(null); qc.invalidateQueries({ queryKey: ["adm", "admins"] }); }, onError: () => toast.error("Not permitted") });
  if (q.isError) return <Denied />;
  return <>
    <PageHeader title="Administrators" description="Platform staff with access to this console." actions={<Button icon={Plus} onClick={() => { setErr(""); setOpen(true); }}>Invite administrator</Button>} />
    <DataTable title="Administrators" rows={q.data} loading={q.isLoading} rowKey={(a) => a.id ?? a.email} filters={[{ label: "Role", get: (a) => a.role }, { label: "Status", get: (a) => a.status }]}
      cols={[{ key: "fullName", header: "Name", sort: (a) => a.fullName, render: (a) => <span className="font-semibold text-ink">{a.fullName}</span> }, { key: "email", header: "Email" }, { key: "role", header: "Role", text: (a) => a.role.replace(/_/g, " ") }, { key: "status", header: "Status", render: (a) => <StatusBadge status={a.status} /> }, { key: "mfa", header: "2-step", text: (a) => (a.mfa ? "On" : "Off"), render: (a) => <Badge tone={a.mfa ? "ok" : "warn"} dot>{a.mfa ? "On" : "Off"}</Badge> }]}
      actions={(a) => a.role !== "SUPER_ADMIN" && a.status === "ACTIVE" ? <Button size="sm" variant="secondary" className="text-danger!" onClick={() => setSel(a)}>Suspend</Button> : null} />
    <Modal open={open} onClose={() => setOpen(false)} title="Invite an administrator" size="sm" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button form="adm-form" type="submit" loading={inv.isPending}>Send invitation</Button></>}>
      <form id="adm-form" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setErr(""); inv.mutate(); }}><TextField required minLength={2} label="Full name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /><TextField required type="email" label="Email address" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Select label="Role" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={["PLATFORM_ADMIN", "FINANCE", "SUPPORT", "AUDITOR"].map((r) => ({ value: r, label: r.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) }))} />{err && <InlineAlert tone="danger">{err}</InlineAlert>}</form></Modal>
    <ConfirmDialog open={!!sel} danger title="Suspend administrator" message={`Suspend ${sel?.fullName} and end all their sessions?`} confirmLabel="Suspend" loading={sus.isPending} onClose={() => setSel(null)} onConfirm={() => sus.mutate(sel.id)} />
  </>;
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
          {useRec ? <input required placeholder="Recovery code" className={inp} onChange={(e) => setF({ ...f, recoveryCode: e.target.value })} /> : <input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="Authenticator code" className={inp} onChange={(e) => setF({ ...f, totp: e.target.value })} />}
          <button type="button" className="text-left text-sm font-medium text-brand-600" onClick={() => setUseRec(!useRec)}>{useRec ? "Use authenticator code" : "Use a recovery code"}</button>
          <button className="rounded border border-red-300 p-2 text-red-700" disabled={off.isPending}>Turn off two-step verification</button></form>
      ) : setup ? (
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); setMsg(""); verify.mutate(); }}><p className="text-sm">Add this key to an authenticator app and enter the code.</p><code className="break-all rounded bg-slate-100 p-2 text-xs">{setup.secret}</code>
          <input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} className={inp} placeholder="123456" onChange={(e) => setCode6(e.target.value)} /><button className={btn}>Turn on</button></form>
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
        {m.attachment && <a className="mt-1 inline-block text-sm font-medium text-brand-600" href={`/api/v1/platform-admin/${code}/messages/${m.id}/attachment`}>Download attachment ({Math.ceil(m.attachment.size / 1024)} KB)</a>}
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
