import { Loading } from "./ui/kit";
import { useState } from "react";
import { ask, askText } from "./ui/kit";
import { Skeleton, InlineAlert, Button, Modal, PageHeader, StatusBadge, useToast } from "./ui/kit";
import { DataTable } from "./ui/DataTable";
import { DateField, FormSection, NumberField, Select, TextField } from "./ui/forms";
import { Plus } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { FileUpload } from "./FileUpload";
import { fmt, toMinor } from "./money";
import { LayoutEditor } from "./park";

const inp = "rounded border p-2";
const btn = "rounded bg-[#1d4ed8] p-2 font-semibold text-white disabled:opacity-60";
const thumb = (slug: string, id: string) => `/api/v1/parks/${slug}/files/${id}?inline=1`;
const STATUSES = ["AVAILABLE", "MAINTENANCE", "OUT_OF_SERVICE", "SUSPENDED", "INACTIVE"];
type Alert = { field: string; days: number };
type V = { id: string; regNumber: string; category: string; capacity: number; status: string; make?: string; model?: string; year?: number; photoId: string | null; alerts: Alert[]; cargoKg: string | null; ownerName?: string; insuranceExpiry?: string; roadworthyExpiry?: string; registrationExpiry?: string };
const label: Record<string, string> = { insuranceExpiry: "Insurance", roadworthyExpiry: "Roadworthiness", registrationExpiry: "Registration" };
const day = (s?: string | null) => (s ? s.slice(0, 10) : "");
const Alerts = ({ a }: { a: Alert[] }) => <>{a.map((x) => <span key={x.field} className={`mr-1 rounded px-1.5 py-0.5 text-xs ${x.days < 0 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{label[x.field]} {x.days < 0 ? "expired" : `in ${x.days}d`}</span>)}</>;

export function Fleet() {
  const { slug } = useParams(); const qc = useQueryClient(); const toast = useToast(); const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["fleet", slug], queryFn: () => api<V[]>(`/parks/${slug}/fleet/vehicles`) });
  const [f, setF] = useState({ regNumber: "", category: "Bus", capacity: "18", make: "", model: "", year: "", insuranceExpiry: "", roadworthyExpiry: "", registrationExpiry: "" }); const [err, setErr] = useState("");
  const add = useMutation({ mutationFn: () => api(`/parks/${slug}/vehicles`, { method: "POST", body: JSON.stringify({ regNumber: f.regNumber, category: f.category, capacity: Number(f.capacity), ...(f.make ? { make: f.make } : {}), ...(f.model ? { model: f.model } : {}), ...(f.year ? { year: Number(f.year) } : {}), ...(f.insuranceExpiry ? { insuranceExpiry: f.insuranceExpiry } : {}), ...(f.roadworthyExpiry ? { roadworthyExpiry: f.roadworthyExpiry } : {}), ...(f.registrationExpiry ? { registrationExpiry: f.registrationExpiry } : {}) }) }),
    onSuccess: () => { toast.success("Vehicle registered"); setOpen(false); setErr(""); setF({ ...f, regNumber: "" }); qc.invalidateQueries({ queryKey: ["fleet", slug] }); }, onError: (e: any) => setErr(e.status === 409 ? "That registration number already exists." : e.status === 403 ? "Not permitted." : e.message) });
  if (q.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>;
  return <>
    <PageHeader title="Fleet" description="Vehicles, documents and maintenance. Fleet managers add and maintain vehicles here." actions={<Button icon={Plus} onClick={() => { setErr(""); setOpen(true); }}>Register vehicle</Button>} />
    <DataTable title="Fleet" rows={q.data} loading={q.isLoading} rowKey={(v) => v.id} filters={[{ label: "Status", get: (v) => v.status.replace(/_/g, " ").toLowerCase() }, { label: "Category", get: (v) => v.category }]} empty={{ title: "No vehicles yet", action: <Button icon={Plus} onClick={() => setOpen(true)}>Register the first vehicle</Button> }}
      cols={[{ key: "regNumber", header: "Vehicle", sort: (v) => v.regNumber, text: (v) => v.regNumber, render: (v) => <Link to={`/park/${slug}/fleet/${v.id}`} className="flex items-center gap-3">{v.photoId ? <img src={thumb(slug!, v.photoId)} alt="" loading="lazy" className="h-10 w-14 rounded-lg object-cover" /> : <span className="grid h-10 w-14 place-items-center rounded-lg bg-slate-100 text-[10px] text-slate-400">No photo</span>}<span className="font-semibold text-ink">{v.regNumber}</span></Link> },
        { key: "category", header: "Category", sort: (v) => v.category }, { key: "model", header: "Make / model", text: (v) => [v.make, v.model, v.year].filter(Boolean).join(" ") }, { key: "capacity", header: "Seats", sort: (v) => v.capacity },
        { key: "status", header: "Status", text: (v) => v.status.replace(/_/g, " "), render: (v) => <StatusBadge status={v.status} /> }, { key: "alerts", header: "Documents", text: (v) => v.alerts.map((x) => `${label[x.field]} ${x.days < 0 ? "expired" : "in " + x.days + "d"}`).join(", "), render: (v) => (v.alerts.length ? <Alerts a={v.alerts} /> : <span className="text-xs text-muted">OK</span>) }]}
      actions={(v) => <Link to={`/park/${slug}/fleet/${v.id}`}><Button size="sm" variant="secondary">Manage</Button></Link>} />
    <Modal open={open} onClose={() => setOpen(false)} size="lg" title="Register a vehicle" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button form="veh-form" type="submit" loading={add.isPending}>Register vehicle</Button></>}>
      <form id="veh-form" className="grid gap-6" onSubmit={(e) => { e.preventDefault(); setErr(""); add.mutate(); }}>
        <FormSection title="Vehicle" description="Identification and capacity."><TextField required label="Registration number" value={f.regNumber} onChange={(e) => setF({ ...f, regNumber: e.target.value })} /><Select label="Category" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={["Bus", "Minibus", "Van", "Car", "Truck"].map((v) => ({ value: v, label: v }))} />
          <NumberField required label="Seats" value={f.capacity} onValue={(v) => setF({ ...f, capacity: v })} hint="1 – 100" /><TextField label="Make" value={f.make} onChange={(e) => setF({ ...f, make: e.target.value })} /><TextField label="Model" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /><NumberField label="Year" maxLength={4} value={f.year} onValue={(v) => setF({ ...f, year: v })} /></FormSection>
        <FormSection title="Compliance" description="Expiry dates trigger alerts on the dashboard.">{(["insuranceExpiry", "roadworthyExpiry", "registrationExpiry"] as const).map((k) => <DateField key={k} label={`${label[k]} expiry`} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />)}</FormSection>
        {err && <InlineAlert tone="danger">{err}</InlineAlert>}</form></Modal>
  </>;
}

export function VehicleDetail() {
  const { slug, id } = useParams(); const qc = useQueryClient(); const [msg, setMsg] = useState("");
  const list = useQuery({ queryKey: ["fleet", slug], queryFn: () => api<V[]>(`/parks/${slug}/fleet/vehicles`) });
  const v = list.data?.find((x) => x.id === id);
  const hist = useQuery({ queryKey: ["vh", id], queryFn: () => api<{ trips: number; passengers: number; revenue: string; maintenanceMinor: string; recent: { id: string; departsAt: string; status: string }[] }>(`/parks/${slug}/fleet/vehicles/${id}/history`) });
  const maint = useQuery({ queryKey: ["vm", id], queryFn: () => api<any[]>(`/parks/${slug}/fleet/vehicles/${id}/maintenance`) });
  const photos = useQuery({ queryKey: ["vp", id], queryFn: () => api<{ id: string }[]>(`/parks/${slug}/files?purpose=VEHICLE_PHOTO&entityId=${id}`) });
  const docs = useQuery({ queryKey: ["vd", id], queryFn: () => api<{ id: string; mime: string; size: number; createdAt: string; scanStatus: string }[]>(`/parks/${slug}/files?purpose=VEHICLE_DOCUMENT&entityId=${id}`) });
  const [edit, setEdit] = useState<Record<string, string>>({}); const [m, setM] = useState({ performedOn: new Date().toISOString().slice(0, 10), description: "", cost: "", performedBy: "" });
  const refresh = () => { for (const k of ["fleet", "vh", "vm", "vp", "vd"]) qc.invalidateQueries({ queryKey: [k] }); };
  const fail = (e: any) => setMsg(e.message);
  const save = useMutation({ mutationFn: () => api(`/parks/${slug}/fleet/vehicles/${id}`, { method: "PATCH", body: JSON.stringify(Object.fromEntries(Object.entries(edit).map(([k, val]) => [k, k === "capacity" || k === "year" ? Number(val) : k === "cargoKg" ? (val === "" ? null : Number(val)) : val === "" ? null : val]))) }), onSuccess: () => { setEdit({}); setMsg("Saved."); refresh(); }, onError: fail });
  const addM = useMutation({ mutationFn: () => { const c = toMinor(m.cost); if (c === null) throw new Error("Enter a valid cost (0 or more)"); return api(`/parks/${slug}/fleet/vehicles/${id}/maintenance`, { method: "POST", body: JSON.stringify({ performedOn: m.performedOn, description: m.description, costMinor: c, performedBy: m.performedBy || undefined }) }); }, onSuccess: () => { setM({ ...m, description: "", cost: "" }); setMsg(""); refresh(); }, onError: fail });
  const delFile = useMutation({ mutationFn: (fid: string) => api(`/parks/${slug}/files/${fid}`, { method: "DELETE" }), onSuccess: refresh, onError: fail });
  const clear = useMutation({ mutationFn: () => api(`/parks/${slug}/vehicles/${id}/clear`, { method: "POST" }), onSuccess: refresh, onError: fail });
  if (list.isError) return <InlineAlert tone="danger">Not available.</InlineAlert>; if (!v) return <Loading />;
  const val = (k: keyof V) => edit[k] ?? (k.toString().endsWith("Expiry") ? day(v[k] as string) : String((v[k] as any) ?? ""));
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEdit({ ...edit, [k]: e.target.value });
  const locked = ["ON_TRIP", "PENDING_CLEARANCE"].includes(v.status);
  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold text-ink">{v.regNumber}</h1><Link className="font-medium text-brand-600" to={`/park/${slug}/fleet`}>← Fleet</Link></div>
      <Alerts a={v.alerts} />
      <section className="grid gap-4 md:grid-cols-[220px_1fr]">
        <div className="grid gap-2 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]">
          {photos.data?.[0] ? <img src={thumb(slug!, photos.data[0].id)} alt={`${v.regNumber}`} className="aspect-[4/3] w-full rounded object-cover" /> : <div className="grid aspect-[4/3] place-items-center rounded bg-slate-100 text-sm text-slate-400">No photo</div>}
          <FileUpload path={`/parks/${slug}/files`} fields={{ purpose: "VEHICLE_PHOTO", entityId: id! }} maxMb={5} accept="image/jpeg,image/png,image/webp" label="Upload photo (shown to passengers)" onDone={refresh} />
        </div>
        <form className="grid gap-2 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); setMsg(""); save.mutate(); }}>
          <label className="text-xs text-muted">Category<input className={inp + " w-full"} value={val("category")} onChange={set("category")} /></label>
          <label className="text-xs text-muted">Seats<input type="number" min={1} max={100} className={inp + " w-full"} value={val("capacity")} onChange={set("capacity")} /></label>
          <label className="text-xs text-muted">Cargo capacity (kg)<input type="number" min={0} className={inp + " w-full"} value={val("cargoKg")} onChange={set("cargoKg")} /></label>
          <label className="text-xs text-muted">Make<input className={inp + " w-full"} value={val("make")} onChange={set("make")} /></label>
          <label className="text-xs text-muted">Model<input className={inp + " w-full"} value={val("model")} onChange={set("model")} /></label>
          <label className="text-xs text-muted">Year<input type="number" className={inp + " w-full"} value={val("year")} onChange={set("year")} /></label>
          <label className="text-xs text-muted">Owner<input className={inp + " w-full"} value={val("ownerName")} onChange={set("ownerName")} /></label>
          {(["insuranceExpiry", "roadworthyExpiry", "registrationExpiry"] as const).map((k) => <label key={k} className="text-xs text-muted">{label[k]} expiry<input type="date" className={inp + " w-full"} value={val(k)} onChange={set(k)} /></label>)}
          <label className="text-xs text-muted">Status{locked ? <p className="rounded bg-slate-100 p-2 text-sm">{v.status.replace("_", " ")}</p> : <select className={inp + " w-full"} value={edit.status ?? v.status} onChange={set("status")}>{STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>}</label>
          <button className={btn + " sm:col-span-3"} disabled={!Object.keys(edit).length || save.isPending}>Save changes</button>
          {v.status === "PENDING_CLEARANCE" && <button type="button" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition border border-emerald-400 bg-white text-emerald-700 hover:bg-emerald-50 sm:col-span-3" onClick={async () => (await ask("Confirm inspection is complete and clear this vehicle for new trips?")) && clear.mutate()}>Clear vehicle after inspection</button>}
        </form></section>
      {msg && <p role="status" className="text-sm">{msg}</p>}
      {hist.data && <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">{[["Trips", hist.data.trips], ["Passengers carried", hist.data.passengers], ["Gross fare revenue", fmt(hist.data.revenue)], ["Maintenance spend", fmt(hist.data.maintenanceMinor)]].map(([k, x]) => <div key={String(k)} className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><dt className="text-muted">{k}</dt><dd className="text-lg font-semibold">{x}</dd></div>)}</dl>}
      <LayoutEditor slug={slug!} id={id!} locked={locked} />
      <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Documents</h2>
        <ul className="mt-2 text-sm">{docs.data?.map((d) => <li key={d.id} className="flex items-center justify-between border-t py-1"><a className="font-medium text-brand-600" href={`/api/v1/parks/${slug}/files/${d.id}`}>{d.mime === "application/pdf" ? "PDF" : "Image"} · {Math.ceil(d.size / 1024)} KB · {new Date(d.createdAt).toLocaleDateString()}</a><span className="space-x-2"><span className="text-xs text-muted">{d.scanStatus === "CLEAN" ? "scanned" : "not scanned"}</span><button className="font-medium text-danger" onClick={async () => (await ask("Remove this document?")) && delFile.mutate(d.id)}>Remove</button></span></li>)}</ul>
        {docs.data?.length === 0 && <p className="text-sm text-muted">No documents.</p>}
        <div className="mt-2"><FileUpload path={`/parks/${slug}/files`} fields={{ purpose: "VEHICLE_DOCUMENT", entityId: id! }} maxMb={8} label="Upload insurance / registration / inspection (PDF or image)" onDone={refresh} /></div></section>
      <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Maintenance history</h2>
        <form className="mt-2 grid gap-2 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); setMsg(""); addM.mutate(); }}>
          <input required type="date" className={inp} value={m.performedOn} onChange={(e) => setM({ ...m, performedOn: e.target.value })} /><input required placeholder="What was done" className={inp + " sm:col-span-2"} value={m.description} onChange={(e) => setM({ ...m, description: e.target.value })} />
          <input required inputMode="decimal" placeholder="Cost" className={inp} value={m.cost} onChange={(e) => setM({ ...m, cost: e.target.value })} /><button className={btn} disabled={addM.isPending}>Add</button></form>
        <ul className="mt-2 text-sm">{maint.data?.map((x) => <li key={x.id} className="flex justify-between border-t py-1"><span>{day(x.performedOn)} · {x.description}{x.performedBy ? ` (${x.performedBy})` : ""}</span><span>{fmt(x.costMinor)}</span></li>)}</ul>
        <p className="mt-1 text-xs text-muted">Maintenance entries are permanent records.</p></section>
      <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Recent trips</h2><ul className="mt-1 text-sm">{hist.data?.recent.map((t) => <li key={t.id} className="flex justify-between border-t py-1"><Link className="font-medium text-brand-600" to={`/park/${slug}/trips/${t.id}/manifest`}>{new Date(t.departsAt).toLocaleString()}</Link><span>{t.status}</span></li>)}</ul></section>
    </div>);
}

export function StaffDetail() {
  const { slug, userId } = useParams(); const qc = useQueryClient(); const [msg, setMsg] = useState("");
  const q = useQuery({ queryKey: ["sp", userId], queryFn: () => api<{ name: string; email?: string; phone?: string; role: string; photoId: string | null; licenceDays: number | null; profile: { licenceNumber?: string; licenceExpiry?: string; emergencyName?: string; emergencyPhone?: string; notes?: string } | null }>(`/parks/${slug}/fleet/staff/${userId}/profile`) });
  const photoPurpose = q.data && ["DRIVER", "CONDUCTOR"].includes(q.data.role) ? "DRIVER_PHOTO" : "STAFF_PHOTO";
  const ids = useQuery({ queryKey: ["sid", userId], queryFn: () => api<{ id: string; mime: string; size: number; createdAt: string }[]>(`/parks/${slug}/files?purpose=ID_DOCUMENT&entityId=${userId}`) });
  const [e, setE] = useState<Record<string, string>>({});
  const refresh = () => { qc.invalidateQueries({ queryKey: ["sp"] }); qc.invalidateQueries({ queryKey: ["sid"] }); };
  const save = useMutation({ mutationFn: () => api(`/parks/${slug}/fleet/staff/${userId}/profile`, { method: "PUT", body: JSON.stringify(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v === "" ? null : v]))) }), onSuccess: () => { setE({}); setMsg("Saved."); refresh(); }, onError: (x: any) => setMsg(x.message) });
  const del = useMutation({ mutationFn: (fid: string) => api(`/parks/${slug}/files/${fid}`, { method: "DELETE" }), onSuccess: refresh });
  if (q.isError) return <InlineAlert tone="danger">Not available.</InlineAlert>; if (!q.data) return <Loading />;
  const p = q.data.profile; const g = (k: string, d?: string) => e[k] ?? d ?? "";
  const expiring = q.data.licenceDays !== null && q.data.licenceDays <= 30;
  return (
    <div className="mx-auto grid max-w-3xl gap-4 p-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold text-ink">{q.data.name} <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">{q.data.role}</span></h1><Link className="font-medium text-brand-600" to={`/park/${slug}/staff`}>← Staff</Link></div>
      {expiring && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Driving licence {q.data.licenceDays! < 0 ? "has expired" : `expires in ${q.data.licenceDays} days`}.</p>}
      <section className="grid gap-3 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:grid-cols-[160px_1fr]">
        <div className="grid gap-2">{q.data.photoId ? <img src={thumb(slug!, q.data.photoId)} alt="" className="aspect-square w-full rounded object-cover" /> : <div className="grid aspect-square place-items-center rounded bg-slate-100 text-sm text-slate-400">No photo</div>}
          <FileUpload path={`/parks/${slug}/files`} fields={{ purpose: photoPurpose, entityId: userId! }} maxMb={3} accept="image/jpeg,image/png,image/webp" label="Photo" onDone={refresh} /></div>
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={(ev) => { ev.preventDefault(); setMsg(""); save.mutate(); }}>
          <p className="text-sm text-body sm:col-span-2">{q.data.email ?? q.data.phone}</p>
          <label className="text-xs text-muted">Licence number<input className={inp + " w-full"} value={g("licenceNumber", p?.licenceNumber)} onChange={(ev) => setE({ ...e, licenceNumber: ev.target.value })} /></label>
          <label className="text-xs text-muted">Licence expiry<input type="date" className={inp + " w-full"} value={g("licenceExpiry", day(p?.licenceExpiry))} onChange={(ev) => setE({ ...e, licenceExpiry: ev.target.value })} /></label>
          <label className="text-xs text-muted">Emergency contact<input className={inp + " w-full"} value={g("emergencyName", p?.emergencyName)} onChange={(ev) => setE({ ...e, emergencyName: ev.target.value })} /></label>
          <label className="text-xs text-muted">Emergency phone<input type="tel" className={inp + " w-full"} value={g("emergencyPhone", p?.emergencyPhone)} onChange={(ev) => setE({ ...e, emergencyPhone: ev.target.value })} /></label>
          <label className="text-xs text-muted sm:col-span-2">Notes<textarea rows={2} className={inp + " w-full"} value={g("notes", p?.notes)} onChange={(ev) => setE({ ...e, notes: ev.target.value })} /></label>
          <button className={btn + " sm:col-span-2"} disabled={!Object.keys(e).length || save.isPending}>Save profile</button>{msg && <p role="status" className="text-sm sm:col-span-2">{msg}</p>}</form></section>
      <section className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><h2 className="font-semibold">Identification documents <span className="text-xs font-normal text-muted">(restricted)</span></h2>
        <ul className="mt-2 text-sm">{ids.data?.map((d) => <li key={d.id} className="flex justify-between border-t py-1"><a className="font-medium text-brand-600" href={`/api/v1/parks/${slug}/files/${d.id}`}>{d.mime === "application/pdf" ? "PDF" : "Image"} · {new Date(d.createdAt).toLocaleDateString()}</a><button className="font-medium text-danger" onClick={async () => (await ask("Remove this document?")) && del.mutate(d.id)}>Remove</button></li>)}</ul>
        <div className="mt-2"><FileUpload path={`/parks/${slug}/files`} fields={{ purpose: "ID_DOCUMENT", entityId: userId! }} maxMb={8} label="Upload ID / licence scan" onDone={refresh} /></div></section>
    </div>);
}
