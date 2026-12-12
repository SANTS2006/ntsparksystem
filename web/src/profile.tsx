import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Mail, Phone, ShieldCheck, Trash2 } from "lucide-react";
import { api, uploadFile } from "./api";
import { useMe } from "./layout/Frames";
import { Avatar } from "./layout/Shell";
import { Badge, Button, Card, ConfirmDialog, InlineAlert, Modal, PageHeader, Loading, useToast } from "./ui/kit";
import { PasswordField, PhoneField, Select, TextField } from "./ui/forms";
import { Link, useParams } from "react-router-dom";

/** Change e-mail / phone: password check → 6-character code sent to the NEW contact → confirm. Nothing changes until the code is verified. */
function ContactModal({ type, open, onClose }: { type: "EMAIL" | "PHONE"; open: boolean; onClose: () => void }) {
  const qc = useQueryClient(), toast = useToast();
  const [step, setStep] = useState<"form" | "code">("form"); const [f, setF] = useState({ value: "", country: "SL", password: "" }); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  const reset = () => { setStep("form"); setF({ value: "", country: "SL", password: "" }); setCode(""); setErr(""); onClose(); };
  const req = useMutation({ mutationFn: () => api("/auth/contact/request", { method: "POST", body: JSON.stringify({ type, ...f }) }), onSuccess: () => { setErr(""); setStep("code"); }, onError: (e: any) => setErr(e.message) });
  const conf = useMutation({ mutationFn: () => api("/auth/contact/confirm", { method: "POST", body: JSON.stringify({ type, value: f.value, country: f.country, code }) }), onSuccess: () => { toast.success(`${type === "EMAIL" ? "Email" : "Phone number"} updated. Other devices were signed out.`); qc.invalidateQueries({ queryKey: ["me"] }); reset(); }, onError: () => setErr("That code is invalid or has expired") });
  const isE = type === "EMAIL";
  return <Modal open={open} onClose={reset} title={isE ? "Change email address" : "Change phone number"} size="sm"
    footer={<><Button variant="secondary" onClick={reset}>Cancel</Button><Button form="contact-form" type="submit" loading={req.isPending || conf.isPending}>{step === "form" ? "Send verification code" : "Confirm change"}</Button></>}>
    <form id="contact-form" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setErr(""); step === "form" ? req.mutate() : conf.mutate(); }}>
      {step === "form" ? <>
        {isE ? <TextField required type="email" label="New email address" autoComplete="email" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /> : <><Select label="Country" value={f.country} onChange={(v) => setF({ ...f, country: v })} options={[["SL", "Sierra Leone (+232)"], ["GN", "Guinea (+224)"], ["LR", "Liberia (+231)"], ["GH", "Ghana (+233)"], ["NG", "Nigeria (+234)"], ["GB", "United Kingdom (+44)"], ["US", "United States (+1)"]].map(([value, label]) => ({ value, label }))} /><PhoneField required label="New phone number" hint="Without the country code" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></>}
        <PasswordField required label="Current password" autoComplete="current-password" hint="We ask for it to confirm it's really you" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></>
        : <><InlineAlert tone="info">We sent a 6-character code to your new {isE ? "email" : "phone"}. Enter it to finish. It expires in a few minutes.</InlineAlert>
          <TextField required autoFocus label="Verification code" maxLength={6} minLength={6} autoComplete="one-time-code" className="text-center font-mono text-lg uppercase tracking-[.4em]" value={code} onChange={(e) => setCode(e.target.value)} /></>}
      {err && <InlineAlert tone="danger">{err}</InlineAlert>}</form></Modal>;
}

export function ProfilePage({ admin }: { admin?: boolean }) {
  const { code } = useParams(); const base = admin ? `/platform-admin/${code}/account` : "/account";
  const meQ = useMe(); const adm = useQuery({ queryKey: ["adm-me"], queryFn: () => api<any>(`/platform-admin/${code}/me`), enabled: !!admin });
  const me = admin ? { data: adm.data && { id: "admin", fullName: adm.data.fullName, email: adm.data.email ?? null, phoneE164: adm.data.phone ?? null, avatarUrl: adm.data.avatarV ? `/api/v1${base}/avatar?v=${adm.data.avatarV}` : null, hasPassword: true, emailVerified: "x", phoneVerified: "x" } } : meQ; const qc = useQueryClient(); const toast = useToast(); const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string | null>(null); const [pw, setPw] = useState({ current: "", next: "", again: "" }); const [pct, setPct] = useState<number | null>(null);
  const [contact, setContact] = useState<null | "EMAIL" | "PHONE">(null); const [rm, setRm] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["me"] }); qc.invalidateQueries({ queryKey: ["adm-me"] }); };
  const save = useMutation({ mutationFn: () => api(base + "", { method: "PATCH", body: JSON.stringify({ fullName: name }) }), onSuccess: () => { toast.success("Profile updated"); refresh(); }, onError: (e: any) => toast.error(e.message) });
  const pass = useMutation({ mutationFn: () => api(base + "/password", { method: "POST", body: JSON.stringify({ current: pw.current || undefined, next: pw.next }) }), onSuccess: () => { toast.success("Password changed. Other devices were signed out."); setPw({ current: "", next: "", again: "" }); refresh(); }, onError: (e: any) => toast.error(e.message) });
  const up = useMutation({ mutationFn: (f: File) => uploadFile(base + "/avatar", f, {}, setPct), onSuccess: () => { toast.success("Photo updated"); refresh(); }, onError: (e: any) => toast.error(e.message), onSettled: () => setPct(null) });
  const del = useMutation({ mutationFn: () => api(base + "/avatar", { method: "DELETE" }), onSuccess: () => { toast.success("Photo removed"); setRm(false); refresh(); } });
  if (!me.data) return <Loading />;
  const u = me.data, dirty = name !== null && name.trim() !== u.fullName;
  const pick = (f?: File) => { if (!f) return; if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) return toast.error("Use a JPG, PNG or WebP image"); if (f.size > 2 * 1048576) return toast.error("Image must be under 2 MB"); up.mutate(f); };
  return <>
    <PageHeader title="Profile & settings" description="Manage how you appear in the system and keep your sign-in details secure." />
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      <Card className="h-fit text-center"><div className="relative mx-auto w-fit"><Avatar name={u.fullName} src={u.avatarUrl} className="h-32! !w-32 text-3xl! ring-4 ring-line" />{pct !== null && <span className="absolute inset-0 grid place-items-center rounded-full bg-ink/60 text-sm font-bold text-white">{pct}%</span>}</div>
        <h2 className="mt-4 text-lg font-bold text-ink">{u.fullName}</h2><p className="text-sm text-muted">{u.email ?? u.phoneE164}</p>
        <div className="mt-5 flex justify-center gap-2"><input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          <Button icon={Camera} loading={up.isPending} onClick={() => file.current?.click()}>{u.avatarUrl ? "Change photo" : "Upload photo"}</Button>{u.avatarUrl && <Button variant="secondary" icon={Trash2} className="text-danger!" onClick={() => setRm(true)}>Remove</Button>}</div>
        <p className="mt-3 text-xs text-muted">JPG, PNG or WebP · up to 2 MB</p>
        <Link to={admin ? `/${code}/security` : "/account/security"} className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-brand-600"><ShieldCheck className="h-4 w-4" />Two-step verification</Link></Card>
      <div className="grid gap-6">
        <Card title="Personal information"><form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <TextField required minLength={2} maxLength={100} label="Full name" wrapperClass="sm:col-span-2" value={name ?? u.fullName} onChange={(e) => setName(e.target.value)} />
          <div className="sm:col-span-2"><Button type="submit" disabled={!dirty} loading={save.isPending}>Save changes</Button></div></form></Card>
        <Card title="Contact details" description="Changing these needs your password and a verification code sent to the new address or number.">
          <ul className="grid gap-4">{([["EMAIL", Mail, "Email address", u.email, u.emailVerified], ["PHONE", Phone, "Phone number", u.phoneE164, u.phoneVerified]] as const).map(([t, I, l, v, ver]) => <li key={t} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-4">
            <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-600"><I className="h-5 w-5" /></span><div><p className="text-xs text-muted">{l}</p><p className="font-medium text-ink">{v ?? "Not set"}</p></div>{v && <Badge tone={ver ? "ok" : "warn"} dot>{ver ? "Verified" : "Unverified"}</Badge>}</div>
            <Button variant="secondary" size="sm" onClick={() => setContact(t)} disabled={!u.hasPassword || !!admin} title={u.hasPassword ? undefined : "Set a password first"}>{v ? "Change" : "Add"}</Button></li>)}</ul>
          {!u.hasPassword && <div className="mt-3"><InlineAlert tone="info">You signed in with Google, so set a password below first to change your email or phone.</InlineAlert></div>}</Card>
        <Card title={u.hasPassword ? "Change password" : "Set a password"}><form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (pw.next !== pw.again) return toast.error("The new passwords do not match"); pass.mutate(); }}>
          {u.hasPassword && <PasswordField required label="Current password" autoComplete="current-password" wrapperClass="sm:col-span-2" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />}
          <PasswordField required minLength={10} label="New password" autoComplete="new-password" hint="At least 10 characters" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <PasswordField required minLength={10} label="Repeat new password" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} />
          <div className="sm:col-span-2"><Button type="submit" loading={pass.isPending}>{u.hasPassword ? "Update password" : "Set password"}</Button></div></form></Card></div></div>
    {contact && <ContactModal type={contact} open onClose={() => setContact(null)} />}
    <ConfirmDialog open={rm} danger title="Remove profile photo?" message="Your initials will be shown instead." confirmLabel="Remove" loading={del.isPending} onClose={() => setRm(false)} onConfirm={() => del.mutate()} />
  </>;
}
