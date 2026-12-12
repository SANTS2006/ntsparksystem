import { useState } from "react";
import { ask, askText } from "./ui/kit";
import { InlineAlert } from "./ui/kit";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const ROLES = ["PARK_ADMIN", "MANAGER", "CASHIER", "BOOKING_OFFICER", "FLEET_MANAGER", "MANIFEST_OFFICER", "DRIVER", "CONDUCTOR", "ACCOUNTANT", "SUPPORT_STAFF"];
type S = { userId: string; name: string; email?: string; phone?: string; role: string; membership: string; account: string };

export function StaffAdmin() {
  const { slug } = useParams(); const qc = useQueryClient();
  const [f, setF] = useState({ fullName: "", role: "CASHIER", email: "", phone: "" }); const [msg, setMsg] = useState("");
  const list = useQuery({ queryKey: ["staff", slug], queryFn: () => api<S[]>(`/parks/${slug}/staff`) });
  const add = useMutation({ mutationFn: () => api<{ activationSent: boolean }>(`/parks/${slug}/staff`, { method: "POST", body: JSON.stringify({ ...f, email: f.email || undefined, phone: f.phone || undefined }) }),
    onSuccess: (r) => { setMsg(r.activationSent ? "Activation link sent." : "Existing user added to this park."); qc.invalidateQueries({ queryKey: ["staff", slug] }); }, onError: (e: any) => setMsg(e.message) });
  const suspend = useMutation({ mutationFn: (id: string) => api(`/parks/${slug}/staff/${id}/suspend`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["staff", slug] }), onError: (e: any) => setMsg(e.message) });
  const resend = useMutation({ mutationFn: (id: string) => api(`/parks/${slug}/staff/${id}/resend-activation`, { method: "POST" }), onSuccess: () => setMsg("Activation link re-sent."), onError: (e: any) => setMsg(e.message) });
  if (list.isError) return <InlineAlert tone="danger">Not available for your role.</InlineAlert>;
  return (
    <div className="mx-auto max-w-5xl"><h1 className="text-2xl font-bold text-ink">Staff</h1>
      <form className="mt-3 grid gap-2 rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); setMsg(""); add.mutate(); }}>
        <input required placeholder="Full name" className="" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
        <select aria-label="Role" className="" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
        <input type="email" placeholder="Email" className="" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <input type="tel" placeholder="Phone (+232…)" className="" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60" disabled={add.isPending}>Add & invite</button></form>
      {msg && <p role="status" className="mt-2 text-sm">{msg}</p>}
      <div className="mt-3 overflow-x-auto rounded-[14px] border border-line bg-white shadow-[var(--shadow-card)]"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr>{["Name", "Role", "Contact", "Status", ""].map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{list.data?.map((s) => <tr key={s.userId + s.role} className="border-t"><td className="p-2">{s.name}</td><td>{s.role}</td><td>{s.email ?? s.phone}</td><td>{s.membership}{s.account === "PENDING" ? " (invited)" : ""}</td>
          <td className="space-x-1 p-2"><Link className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" to={`/park/${slug}/staff/${s.userId}`}>Details</Link>{s.account === "PENDING" && <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition !min-h-9 !px-3 border border-line-strong bg-white text-ink hover:bg-slate-50 disabled:opacity-50" onClick={async () => resend.mutate(s.userId)}>Resend</button>}{s.membership === "ACTIVE" && s.role !== "PARK_OWNER" && <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition border border-red-300 bg-white text-red-700 hover:bg-red-50" onClick={async () => (await ask("Suspend this person's access to the park?")) && suspend.mutate(s.userId)}>Suspend</button>}</td></tr>)}</tbody></table></div>
    </div>);
}
