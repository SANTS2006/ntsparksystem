import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { api } from "./api";
import { useMe } from "./layout/Frames";
import { Button, InlineAlert, Modal, PageHeader, StatusBadge, ask, useToast } from "./ui/kit";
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
  if (list.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>;
  return <>
    <PageHeader title="Staff & roles" description="People who run this park: fleet managers add vehicles, manifest officers manage manifests, managers control trips, cashiers sell tickets." actions={<Button icon={Plus} onClick={() => { setErr(""); setOpen(true); }}>Add staff member</Button>} />
    <DataTable title="Staff" rows={list.data} loading={list.isLoading} rowKey={(s) => s.userId + s.role} filters={[{ label: "Role", get: (s) => nice(s.role) }, { label: "Status", get: (s) => s.membership }]} empty={{ title: "No staff yet", action: <Button icon={Plus} onClick={() => setOpen(true)}>Add the first member</Button> }}
      cols={[{ key: "name", header: "Name", sort: (s) => s.name, render: (s) => <span className="font-semibold text-ink">{s.name}</span> }, { key: "role", header: "Role", text: (s) => nice(s.role), sort: (s) => s.role },
        { key: "contact", header: "Contact", text: (s) => s.email ?? s.phone ?? "" }, { key: "membership", header: "Status", text: (s) => s.membership + (s.account === "PENDING" ? " (invited)" : ""), render: (s) => <span className="inline-flex items-center gap-2"><StatusBadge status={s.membership} />{s.account === "PENDING" && <span className="text-xs text-muted">invited</span>}</span> }]}
      actions={(s) => <span className="inline-flex gap-1.5"><Link to={`/park/${slug}/staff/${s.userId}`}><Button size="sm" variant="secondary">Details</Button></Link>{s.account === "PENDING" && <Button size="sm" variant="secondary" loading={resend.isPending} onClick={() => resend.mutate(s.userId)}>Resend invite</Button>}
        {s.membership === "ACTIVE" && <Button size="sm" variant="secondary" className="text-danger!" onClick={async () => (await ask("Suspend this person's access to the park?", { title: "Suspend access", confirmLabel: "Suspend" })) && suspend.mutate(s.userId)}>Suspend</Button>}</span>} />
    <Modal open={open} onClose={() => setOpen(false)} title="Add a staff member" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button form="staff-form" type="submit" loading={add.isPending}>Add & send invitation</Button></>}>
      <form id="staff-form" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setErr(""); if (!f.email && !f.phone) return setErr("Enter an email address or a phone number"); add.mutate(); }}>
        <TextField required minLength={2} label="Full name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
        <Select label="Role in this park" value={f.role} onChange={(v) => setF({ ...f, role: v })} options={roleOpts.map(([value, label]) => ({ value, label }))} />
        <div className="grid gap-4 sm:grid-cols-2"><TextField type="email" label="Email address" placeholder="name@example.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /><PhoneField label="Phone number" placeholder="+232 76 000000" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        <InlineAlert tone="info">They receive an email with their login, their role, a link to set their own password and a link to this park's workspace. Passwords are never sent by email.</InlineAlert>
        {err && <InlineAlert tone="danger">{err}</InlineAlert>}</form></Modal>
  </>;
}
