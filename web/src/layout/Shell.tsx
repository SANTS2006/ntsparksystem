import type * as React from "react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Bell, CheckCheck, CheckCircle2, ChevronRight, ChevronsLeft, ChevronsRight, Globe, LogOut, Menu, Search, type LucideIcon } from "lucide-react";
import { api } from "../api";
import { Dropdown, Logo, MenuItem, cn } from "../ui/kit";
import { ThemeToggle } from "../ui/theme";

export type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };
export type NavGroup = { title?: string; items: NavItem[] };
export type ShellUser = { name: string; role: string; email?: string | null; phone?: string | null; avatar?: string | null };
export type Note = { id: string; title: string; body: string; link: string | null; kind: string; readAt: string | null; createdAt: string };

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("") || "?";
export const Avatar = ({ name, src, className }: { name: string; src?: string | null; className?: string }) => src
  ? <img src={src} alt="" className={cn("h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-white/20", className)} />
  : <span aria-hidden className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-brand-800 text-xs font-bold text-white", className)}>{initials(name)}</span>;
export const ago = (iso: string) => { const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); if (s < 60) return "just now"; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`; return `${Math.floor(s / 86400)} d ago`; };

/** A park's own mark: its uploaded logo, or the initials of its name. Never the system logo. */
export function Mark({ url, name, className = "h-10 w-10" }: { url?: string | null; name: string; className?: string }) {
  const ini = name.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "P";
  return url ? <span className={cn("grid shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-1", className)}><img src={url} alt="" className="h-full w-full object-contain" /></span>
    : <span aria-hidden className={cn("brand-gradient grid shrink-0 place-items-center rounded-xl text-sm font-extrabold tracking-wide text-white", className)}>{ini}</span>;
}

/** Notification bell: unread badge, 5 most recent, link to the full page. `base` is the API path (user vs platform-admin inbox). */
function Bell_({ base, page, alerts }: { base: string; page: string; alerts?: { text: string; to: string }[] }) {
  const qc = useQueryClient(), nav = useNavigate();
  const q = useQuery({ queryKey: ["notes", base], queryFn: () => api<{ items: Note[]; unread: number }>(`${base}?size=5`), refetchInterval: 45_000, retry: false });
  const all = useMutation({ mutationFn: () => api(`${base}/read-all`, { method: "POST" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["notes", base] }) });
  const unread = (q.data?.unread ?? 0) + (alerts?.length ?? 0);
  return <Dropdown label={`Notifications (${unread} unread)`} trigger={<span className="relative grid h-10 w-10 place-items-center rounded-xl text-body hover:bg-slate-100"><Bell className="h-5 w-5" />{unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[10px] font-bold leading-[18px] text-white"><span className="absolute inset-0 animate-[ping-soft_1.8s_ease-out_infinite] rounded-full bg-danger" /><span className="relative">{unread > 9 ? "9+" : unread}</span></span>}</span>}>
    {(close) => <div className="w-[22rem] max-w-[calc(100vw-2rem)]">
      <div className="flex items-center justify-between border-b border-line px-4 py-3"><p className="text-sm font-semibold text-ink">Notifications</p>{(q.data?.unread ?? 0) > 0 && <button onClick={() => all.mutate()} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>}</div>
      {alerts && alerts.length > 0 && <div className="border-b border-line bg-amber-50/60 py-1"><p className="px-4 pt-2 text-[11px] font-semibold uppercase tracking-wider text-amber-800">Needs attention</p>{alerts.map((a) => <button key={a.text} role="menuitem" onClick={() => { close(); nav(a.to); }} className="block w-full px-4 py-2 text-left text-sm text-body hover:bg-amber-50">{a.text}</button>)}</div>}
      <ul className="max-h-80 overflow-y-auto">{q.data?.items.length === 0 && <li className="flex items-center gap-2 px-4 py-8 text-sm text-muted"><CheckCircle2 className="h-4 w-4 text-ok" />You're all caught up.</li>}
        {q.data?.items.map((n) => <li key={n.id}><button role="menuitem" onClick={() => { close(); nav(`${page}/${n.id}`); }} className="flex w-full gap-3 border-b border-line px-4 py-3 text-left last:border-0 hover:bg-slate-50">
          <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brand-600")} /><span className="min-w-0"><span className={cn("block truncate text-sm", n.readAt ? "text-body" : "font-semibold text-ink")}>{n.title}</span><span className="line-clamp-2 text-xs text-muted">{n.body}</span><span className="mt-0.5 block text-[11px] text-muted">{ago(n.createdAt)}</span></span></button></li>)}</ul>
      <Link to={page} onClick={close} className="block border-t border-line px-4 py-3 text-center text-sm font-semibold text-brand-600 hover:bg-slate-50">View all notifications</Link></div>}</Dropdown>;
}

/** Application frame: collapsible sidebar (drawer on mobile), top bar with breadcrumbs, search, theme, notifications and profile menu. Content spans 90% of the page. */
export function Shell({ brand, groups, user, onLogout, crumbRoot, profileLinks, children, tag, alerts, searchPark, notifBase, notifPage, siteLink = true, mark, sidebarExtra }: { mark?: { url?: string | null; name: string }; sidebarExtra?: React.ReactNode; brand: string; groups: NavGroup[]; user: ShellUser; onLogout: () => void; crumbRoot?: { label: string; to: string }; profileLinks?: NavItem[]; children?: ReactNode; tag?: string; alerts?: { text: string; to: string }[]; searchPark?: string; notifBase?: string; notifPage?: string; siteLink?: boolean }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sb-collapsed") === "1");
  const [drawer, setDrawer] = useState(false), [q, setQ] = useState(""), [top, setTop] = useState(false);
  const loc = useLocation(), nav = useNavigate();
  useEffect(() => localStorage.setItem("sb-collapsed", collapsed ? "1" : "0"), [collapsed]);
  useEffect(() => { setDrawer(false); document.getElementById("main")?.scrollTo({ top: 0 }); }, [loc.pathname]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const current = [...flat].sort((a, b) => b.to.length - a.to.length).find((i) => loc.pathname === i.to || loc.pathname.startsWith(i.to + "/"));
  const [dq, setDq] = useState(""); useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const found = useQuery({ queryKey: ["search", searchPark, dq], enabled: !!searchPark && dq.length >= 2, retry: false, staleTime: 20_000, queryFn: () => api<{ type: string; label: string; sub: string; to: string }[]>(`/parks/${searchPark}/search?q=${encodeURIComponent(dq)}`) });
  const hits = q ? flat.filter((i) => i.label.toLowerCase().includes(q.toLowerCase())).slice(0, 6) : [];
  const crumb = current?.label ?? (notifPage && loc.pathname.startsWith(notifPage) ? "Notifications" : loc.pathname.includes("/profile") ? "Profile & settings" : loc.pathname.includes("/feedback") ? "Feedback" : "…");
  const Side = ({ mobile }: { mobile?: boolean }) => { const slim = collapsed && !mobile; return (
    <aside aria-label="Main navigation" className={cn("on-dark side-bg scroll-dark flex h-full flex-col transition-[width] duration-300", slim ? "w-[76px]" : "w-64")}>
      <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-white/10 px-3">{mark ? <Mark {...mark} /> : <Logo chip className="h-10 w-[72px] shrink-0" />}{!slim && <div className="min-w-0"><p className="truncate text-sm font-bold text-white">{brand}</p>{tag && <p className="truncate text-[11px] text-slate-400">{tag}</p>}</div>}</div>
      {!slim && sidebarExtra}
      <nav className="scroll-dark min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4">{groups.map((g, gi) => <div key={gi} className="mb-4">
        {g.title && (slim ? <hr className="mx-2 mb-2 border-white/10" /> : <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{g.title}</p>)}
        <ul className="grid gap-0.5">{g.items.map((it) => <li key={it.to}><NavLink to={it.to} end={it.end} title={slim ? it.label : undefined} aria-label={slim ? it.label : undefined}
          className={({ isActive }) => cn("group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors", slim && "justify-center", isActive ? "bg-white/10 text-white" : "hover:bg-white/5 hover:text-white")}>
          {({ isActive }) => <>{isActive && <span className="absolute bottom-2 left-0 top-2 w-1 rounded-r bg-[#4ade80]" />}<it.icon className="h-[18px] w-[18px] shrink-0 transition-transform group-hover:scale-110" aria-hidden />{!slim && <span className="truncate">{it.label}</span>}
            {slim && <span role="tooltip" className="pointer-events-none absolute left-full z-50 ml-3 hidden whitespace-nowrap rounded-lg bg-[#06284d] px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus-visible:block">{it.label}</span>}</>}</NavLink></li>)}</ul></div>)}</nav>
      <div className="shrink-0 border-t border-white/10 p-3"><div className={cn("flex items-center gap-3 rounded-xl p-2", slim && "justify-center")}><Avatar name={user.name} src={user.avatar} className="h-10 w-10" />{!slim && <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-white">{user.name}</p><p className="truncate text-xs text-slate-300">{user.role}</p>{user.email && <p className="truncate text-[11px] text-slate-400">{user.email}</p>}</div>}{!slim && <button aria-label="Sign out" title="Sign out" onClick={onLogout} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" /></button>}</div></div>
    </aside>); };
  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[300] focus:m-2 focus:rounded-lg focus:bg-white focus:p-2">Skip to content</a>
      <div className="hidden lg:block"><Side /></div>
      {drawer && <div className="fixed inset-0 z-[90] flex lg:hidden"><div className="absolute inset-0 animate-fade-in modal-backdrop" onClick={() => setDrawer(false)} /><div className="relative h-full"><Side mobile /></div></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-30 flex h-16 shrink-0 items-center gap-2 border-b border-line bg-white/90 px-4 backdrop-blur sm:gap-3 sm:px-6">
          <button aria-label="Open menu" className="rounded-lg p-2 text-body hover:bg-slate-100 lg:hidden" onClick={() => setDrawer(true)}><Menu className="h-5 w-5" /></button>
          <button aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed} className="hidden rounded-lg p-2 text-body hover:bg-slate-100 lg:block" onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronsRight className="h-5 w-5" /> : <ChevronsLeft className="h-5 w-5" />}</button>
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">{crumbRoot && <><Link to={crumbRoot.to} className="truncate text-muted hover:text-ink">{crumbRoot.label}</Link><ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" /></>}<span aria-current="page" className="truncate font-semibold text-ink">{crumb}</span></nav>
          <span className="truncate text-sm font-semibold text-ink sm:hidden">{crumb}</span><span className="flex-1 md:hidden" />
          <div className="relative ml-auto hidden w-64 md:block lg:w-80"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { nav(hits[0].to); setQ(""); } if (e.key === "Escape") setQ(""); }} placeholder={searchPark ? "Search bookings, tickets, vehicles, staff…" : "Jump to page…"} aria-label="Search" className="w-full !rounded-full bg-slate-50! !pl-9" />
            {q && <ul className="absolute right-0 z-50 mt-1.5 max-h-[70vh] w-[26rem] max-w-[90vw] animate-scale-in overflow-y-auto rounded-xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]">
              {hits.length > 0 && <li className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Pages</li>}
              {hits.map((h) => <li key={h.to}><Link to={h.to} onClick={() => setQ("")} className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-brand-50"><h.icon className="h-4 w-4 text-muted" />{h.label}</Link></li>)}
              {searchPark && dq.length >= 2 && <li className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Records</li>}
              {found.isFetching && <li className="px-3 py-2 text-sm text-muted">Searching…</li>}
              {found.data?.map((r, i) => <li key={r.to + r.label + i}><Link to={r.to} onClick={() => setQ("")} className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-brand-50"><span className="min-w-0"><span className="block truncate font-medium text-ink">{r.label}</span><span className="block truncate text-xs text-muted">{r.sub}</span></span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-body">{r.type}</span></Link></li>)}
              {!found.isFetching && hits.length === 0 && !found.data?.length && <li className="px-3 py-3 text-sm text-muted">{searchPark && dq.length < 2 ? "Keep typing…" : "No results"}</li>}</ul>}</div>
          {siteLink && <Link to="/" aria-label="Visit website" title="Visit website" className="inline-flex h-10 items-center gap-2 rounded-xl border border-line-strong px-2.5 text-sm font-semibold text-ink hover:bg-slate-100 sm:px-3"><Globe className="h-4 w-4" /><span className="hidden sm:inline">Website</span></Link>}
          <ThemeToggle />
          {notifBase && notifPage && <Bell_ base={notifBase} page={notifPage} alerts={alerts} />}
          <Dropdown label="Account menu" trigger={<span className="flex items-center gap-2.5 rounded-xl p-1 pr-2 hover:bg-slate-100"><Avatar name={user.name} src={user.avatar} /><span className="hidden text-left sm:block"><span className="block max-w-36 truncate text-sm font-semibold leading-tight text-ink">{user.name}</span><span className="block text-xs leading-tight text-muted">{user.role}</span></span></span>}>
            {(close) => <div className="w-72 max-w-[calc(100vw-2rem)]"><div className="flex items-center gap-3 border-b border-line px-4 py-3"><Avatar name={user.name} src={user.avatar} className="h-11 w-11" /><div className="min-w-0"><p className="truncate text-sm font-semibold text-ink">{user.name}</p>{user.email && <p className="truncate text-xs text-muted">{user.email}</p>}{user.phone && <p className="truncate text-xs text-muted">{user.phone}</p>}<p className="text-[11px] font-semibold uppercase tracking-wide text-brand-600">{user.role}</p></div></div>
              {profileLinks?.map((l) => <MenuItem key={l.to} icon={l.icon} onClick={() => { close(); nav(l.to); }}>{l.label}</MenuItem>)}{siteLink && <MenuItem icon={Globe} onClick={() => { close(); nav("/"); }}>Visit website</MenuItem>}<MenuItem icon={LogOut} danger onClick={() => { close(); onLogout(); }}>Sign out</MenuItem></div>}</Dropdown>
        </header>
        <main id="main" tabIndex={-1} className="flex-1 overflow-y-auto scroll-smooth" onScroll={(e) => setTop((e.target as HTMLElement).scrollTop > 400)}>
          <div key={loc.pathname} className="mx-auto w-[90%] animate-fade-up py-6 lg:py-8">{children ?? <Outlet />}</div>
          {top && <button aria-label="Back to top" onClick={() => document.getElementById("main")?.scrollTo({ top: 0, behavior: "smooth" })} className="fixed bottom-5 right-5 z-40 grid h-11 w-11 animate-fade-in place-items-center rounded-full bg-brand-600 text-white shadow-lg hover:bg-brand-700"><ArrowUp className="h-5 w-5" /></button>}
        </main>
      </div>
    </div>);
}
