import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell, CheckCheck, ExternalLink, Trash2 } from "lucide-react";
import { api } from "./api";
import { ago, type Note } from "./layout/Shell";
import { Badge, Button, Card, EmptyState, Loading, PageHeader, useToast, type Tone } from "./ui/kit";
import { DataTable } from "./ui/DataTable";

const KIND: Record<string, { label: string; tone: Tone }> = { BOOKING: { label: "Booking", tone: "brand" }, FEEDBACK: { label: "Feedback", tone: "info" }, STAFF: { label: "Team", tone: "ok" }, PARK: { label: "Park", tone: "warn" }, SYSTEM: { label: "System", tone: "neutral" } };
const kindBadge = (k: string) => <Badge tone={(KIND[k] ?? KIND.SYSTEM).tone}>{(KIND[k] ?? KIND.SYSTEM).label}</Badge>;
/** The same pages serve the signed-in user (/notifications) and the platform admin (/<code>/notifications). */
const ctx = (code?: string) => (code ? { base: `/platform-admin/${code}/notifications`, page: `/${code}/notifications` } : { base: "/notifications", page: "/notifications" });

export function NotificationsPage({ admin }: { admin?: boolean }) {
  const { code } = useParams(); const { base, page } = ctx(admin ? code : undefined); const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notes-all", base], queryFn: () => api<{ items: Note[]; unread: number }>(`${base}?size=100`) });
  const all = useMutation({ mutationFn: () => api(`${base}/read-all`, { method: "POST" }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["notes-all", base] }); qc.invalidateQueries({ queryKey: ["notes", base] }); } });
  return <>
    <PageHeader title="Notifications" description="Everything that needs your attention, newest first." actions={<Button variant="secondary" icon={CheckCheck} disabled={!q.data?.unread} loading={all.isPending} onClick={() => all.mutate()}>Mark all as read</Button>} />
    <DataTable title="Notifications" rows={q.data?.items} loading={q.isLoading} rowKey={(n) => n.id} pageSize={15} empty={{ title: "No notifications yet", body: "New bookings, feedback and team updates will show up here." }}
      filters={[{ label: "Type", get: (n) => (KIND[n.kind] ?? KIND.SYSTEM).label }, { label: "Status", get: (n) => (n.readAt ? "Read" : "Unread") }]}
      cols={[{ key: "title", header: "Notification", sort: (n) => n.title, text: (n) => n.title, render: (n) => <Link to={`${page}/${n.id}`} className="flex items-start gap-3"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "" : "bg-brand-600"}`} /><span><span className={`block ${n.readAt ? "text-body" : "font-semibold text-ink"}`}>{n.title}</span><span className="line-clamp-1 text-xs text-muted">{n.body}</span></span></Link> },
        { key: "kind", header: "Type", text: (n) => (KIND[n.kind] ?? KIND.SYSTEM).label, render: (n) => kindBadge(n.kind), hideOnMobile: true },
        { key: "body", header: "Message", text: (n) => n.body, render: () => null, className: "hidden", noExport: false },
        { key: "createdAt", header: "Received", sort: (n) => n.createdAt, text: (n) => new Date(n.createdAt).toLocaleString(), render: (n) => <span className="text-muted">{ago(n.createdAt)}</span> },
        { key: "readAt", header: "Status", text: (n) => (n.readAt ? "Read" : "Unread"), render: (n) => <Badge tone={n.readAt ? "neutral" : "brand"} dot>{n.readAt ? "Read" : "Unread"}</Badge>, hideOnMobile: true }]} />
  </>;
}

export function NotificationDetail({ admin }: { admin?: boolean }) {
  const { code, id } = useParams(); const { base, page } = ctx(admin ? code : undefined); const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast();
  const q = useQuery({ queryKey: ["note", base, id], queryFn: () => api<Note>(`${base}/${id}`), retry: false });
  const del = useMutation({ mutationFn: () => api(`${base}/${id}`, { method: "DELETE" }), onSuccess: () => { toast.success("Notification deleted"); qc.invalidateQueries({ queryKey: ["notes"] }); qc.invalidateQueries({ queryKey: ["notes-all"] }); nav(page); } });
  useEffect(() => { if (q.data) qc.invalidateQueries({ queryKey: ["notes"] }); }, [q.data?.id]);
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <Card><EmptyState icon={Bell} title="Notification not found" action={<Link to={page}><Button variant="secondary" icon={ArrowLeft}>Back to notifications</Button></Link>}>It may have been deleted.</EmptyState></Card>;
  const n = q.data;
  return <>
    <PageHeader title="Notification" actions={<Link to={page}><Button variant="secondary" icon={ArrowLeft}>All notifications</Button></Link>} />
    <Card className="max-w-3xl"><div className="flex flex-wrap items-center gap-3">{kindBadge(n.kind)}<span className="text-sm text-muted">{new Date(n.createdAt).toLocaleString()}</span></div>
      <h2 className="mt-3 text-xl font-bold text-ink">{n.title}</h2><p className="mt-3 whitespace-pre-line text-body">{n.body}</p>
      <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-4">{n.link && <Link to={n.link}><Button icon={ExternalLink}>Open related page</Button></Link>}<Button variant="secondary" icon={Trash2} className="text-danger!" loading={del.isPending} onClick={() => del.mutate()}>Delete</Button></div></Card></>;
}
