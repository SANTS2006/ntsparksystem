import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Shield } from "lucide-react";
import { api } from "./api";
import { useMe } from "./layout/Frames";
import { Badge, Button, InlineAlert, Modal, PageHeader, StatusBadge, ask, useToast } from "./ui/kit";
import { Select, TextField, PhoneField } from "./ui/forms";
import { DataTable } from "./ui/DataTable";

const ROLES: [string, string][] = [["PARK_ADMIN", "Park administrator (owner only)"], ["MANAGER", "Manager — oversees operations"], ["FLEET_MANAGER", "Fleet manager — vehicles"], ["MANIFEST_OFFICER", "Manifest officer — manifests & cargo"], ["BOOKING_OFFICER", "Booking officer"], ["CASHIER", "Cashier"], ["DRIVER", "Driver"], ["CONDUCTOR", "Conductor"], ["ACCOUNTANT", "Accountant"], ["SUPPORT_STAFF", "Support staff"]];
const nice = (r: string) => r.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
type S = { userId: string; name: string; email?: string; phone?: string; role: string; membership: string; account: string };

export function StaffAdmin() {
  const { slug } = useParams(); const qc = useQueryClient(); const toast = useToast();
  const blank = { fullName: "", role: "MANAGER", email: "", phone: "" }; const me = useMe(); const myRole = me.data?.activeSpace?.split(":")[2]; const roleOpts = ROLES.filter(([r]) => (r !== "PARK_ADMIN" || myRole === "PARK_OWNER") && (myRole !== "MANAGER" || !["MANAGER", "PARK_ADMIN"].includes(r)));
  const [f, setF] = useState(blank); const [open, setOpen] = useState(false); const [err, setErr] = useState("");
  const list = useQuery({ queryKey: ["staff", slug], queryFn: () => api<S[]>(`/parks/${slug}/staff`) });
  const add = useMutation({ mutationFn: () => api<{ activationSent: boolean }>(`/parks/${slug}/staff`, { method: "POST", body: JSON.stringify({ ...f, email: f.email || undefined, phone: f.phone || undefined }) }),
    onSuccess: (r) => { toast.success(r.activationSent ? "Invitation sent: they will receive their login email, role and workspace link." : "Existing user added with the new role and notified."); setOpen(false); setF(blank); setErr(""); qc.invalidateQueries({ queryKey: ["staff", slug] }); }, onError: (e: any) => setErr(e.message) });
  const suspend = useMutation({ mutationFn: (id: string) => api(`/parks/${slug}/staff/${id}/suspend`, { method: "POST" }), onSuccess: () => { toast.success("Access suspended"); qc.invalidateQueries({ queryKey: ["staff", slug] }); }, onError: (e: any) => toast.error(e.message) });
  const resend = useMutation({ mutationFn: (id: string) => api(`/parks/${slug}/staff/${id}/resend-activation`, { method: "POST" }), onSuccess: () => toast.success("Invitation re-sent"), onError: (e: any) => toast.error(e.message) });
  const people = useMemo(() => { const m = new Map<string, { userId: string; name: string; contact: string; roles: string[]; status: string; pending: boolean }>(); for (const s of list.data ?? []) { const e = m.get(s.userId) ?? { userId: s.userId, name: s.name, contact: s.email ?? s.phone ?? "", roles: [], status: s.membership, pending: s.account === "PENDING" }; e.roles.push(s.role); if (s.membership === "ACTIVE") e.status = "ACTIVE"; m.set(s.userId, e); } return [...m.values()]; }, [list.data]);
  const [rolesFor, setRolesFor] = useState<{ userId: string; name: string; roles: string[] } | null>(null); const [rolesErr, setRolesErr] = useState("");
  const live = rolesFor ? people.find((p) => p.userId === rolesFor.userId) : null; if (rolesFor && live && live.roles.join() !== rolesFor.roles.join()) setRolesFor(live);
  const toggle = useMutation({ mutationFn: (a: { r: string; on: boolean }) => a.on ? api(`/parks/${slug}/staff/${rolesFor!.userId}/roles`, { method: "POST", body: JSON.stringify({ role: a.r }) }) : api(`/parks/${slug}/staff/${rolesFor!.userId}/roles/${a.r}`, { method: "DELETE" }), onSuccess: () => { setRolesErr(""); qc.invalidateQueries({ queryKey: ["staff", slug] }); }, onError: (e: any) => setRolesErr(e.message) });
  if (list.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>;
  return <>
    <PageHeader title="Staff & roles" description="People who run this park: fleet managers add vehicles, manifest officers manage manifests, managers control trips, cashiers sell tickets." actions={<Button icon={Plus} onClick={() => { setErr(""); setOpen(true); }}>Add staff member</Button>} />
    <DataTable title="Staff" rows={people} loading={list.isLoading} rowKey={(p) => p.userId} filters={[{ label: "Role", get: (p) => p.roles.map(nice).join(", ") }, { label: "Status", get: (p) => p.status }]} empty={{ title: "No staff yet", action: <Button icon={Plus} onClick={() => setOpen(true)}>Add the first member</Button> }}
      cols={[{ key: "name", header: "Name", sort: (p) => p.name, render: (p) => <span className="font-semibold text-ink">{p.name}</span> }, { key: "roles", header: "Roles", text: (p) => p.roles.map(nice).join(", "), render: (p) => <span className="flex gap-1.5">{p.roles.map((r) => <Badge key={r} tone="brand">{nice(r)}</Badge>)}</span> },
        { key: "contact", header: "Contact", text: (p) => p.contact }, { key: "status", header: "Status", text: (p) => p.status + (p.pending ? " (invited)" : ""), render: (p) => <span className="inline-flex items-center gap-2"><StatusBadge status={p.status} />{p.pending && <span className="text-xs text-muted">invited</span>}</span> }]}
      actions={(p) => <span className="inline-flex gap-1.5"><Button size="sm" variant="secondary" icon={Shield} onClick={() => setRolesFor(p)}>Roles</Button><Link to={`/park/${slug}/staff/${p.userId}`}><Button size="sm" variant="secondary">Details</Button></Link>{p.pending && <Button size="sm" variant="secondary" loading={resend.isPending} onClick={() => resend.mutate(p.userId)}>Resend invite</Button>}
        {p.status === "ACTIVE" && <Button size="sm" variant="secondary" className="!text-danger" onClick={async () => (await ask("Suspend this person's access to the park?", { title: "Suspend access", confirmLabel: "Suspend" })) && suspend.mutate(p.userId)}>Suspend</Button>}</span>} />
    <Modal open={!!rolesFor} onClose={() => setRolesFor(null)} title={`Roles — ${rolesFor?.name ?? ""}`} size="sm" footer={<Button onClick={() => setRolesFor(null)}>Done</Button>}>
      <p className="mb-4 text-sm text-muted">A person can hold several roles and switch between them from the sidebar. Each role only gives the permissions of that role.</p>
      <ul className="grid gap-2">{roleOpts.map(([r, l]) => { const on = !!rolesFor?.roles.includes(r); const busy = toggle.isPending && toggle.variables?.r === r; return <li key={r}><label className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${on ? "border-brand-500 bg-brand-50" : "border-line"}`}><input type="checkbox" className="mt-1" checked={on} disabled={busy} onChange={() => toggle.mutate({ r, on: !on })} /><span><span className="block text-sm font-semibold text-ink">{nice(r)}</span><span className="text-xs text-muted">{l.split("—")[1]?.trim() ?? ""}</span></span></label></li>; })}</ul>
      {rolesErr && <div className="mt-3"><InlineAlert tone="danger">{rolesErr}</InlineAlert></div>}</Modal>
    <Modal open={open} onClose={() => setOpen(false)} title="Add a staff member" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button form="staff-form" type="submit" loading={add.isPending}>Add & send invitation</Button></>}>
      <form id="staff-form" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setErr(""); if (!f.email && !f.phone) return setErr("Enter an email address or a phone number"); add.mutate(); }}>
        <TextField required minLength={2} label="Full name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
        <Select label="Role in this park" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={roleOpts.map(([value, label]) => ({ value, label }))} />
        <div className="grid gap-4 sm:grid-cols-2"><TextField type="email" label="Email address" placeholder="name@example.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /><PhoneField label="Phone number" placeholder="+232 76 000000" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        <InlineAlert tone="info">They receive an email with their login, their role, a link to set their own password and a link to this park's workspace. Passwords are never sent by email.</InlineAlert>
        {err && <InlineAlert tone="danger">{err}</InlineAlert>}</form></Modal>
  </>;
}
