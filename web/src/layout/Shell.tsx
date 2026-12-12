import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bell, CheckCircle2, ChevronRight, ChevronsLeft, ChevronsRight, LogOut, Menu, Search, ArrowUp, Bus, type LucideIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Dropdown, MenuItem, cn } from "../ui/kit";

export type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean };
export type NavGroup = { title?: string; items: NavItem[] };
export type ShellUser = { name: string; role: string; avatar?: string };

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("") || "?";
export const Avatar = ({ name, className }: { name: string; className?: string }) => <span aria-hidden className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-brand-800 text-xs font-bold text-white", className)}>{initials(name)}</span>;

/** Application frame: collapsible sidebar (drawer on mobile), top bar with breadcrumbs, quick "jump to" search, profile menu. Content is rendered via <Outlet/> or children. */
export function Shell({ brand, groups, user, onLogout, crumbRoot, profileLinks, children, tag, alerts, searchPark }: { brand: string; groups: NavGroup[]; user: ShellUser; onLogout: () => void; crumbRoot?: { label: string; to: string }; profileLinks?: NavItem[]; children?: ReactNode; tag?: string; alerts?: { text: string; to: string }[]; searchPark?: string }) {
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
  const Side = ({ mobile }: { mobile?: boolean }) => { const slim = collapsed && !mobile; return (
    <aside aria-label="Main navigation" className={cn("scroll-dark flex h-full flex-col bg-brand-900 text-slate-300 transition-[width] duration-300", slim ? "w-[72px]" : "w-64")}>
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-4"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-white"><Bus className="h-5 w-5" aria-hidden /></span>{!slim && <div className="min-w-0"><p className="truncate text-sm font-bold text-white">{brand}</p>{tag && <p className="truncate text-[11px] text-slate-400">{tag}</p>}</div>}</div>
      <nav className="scroll-dark flex-1 overflow-y-auto px-3 py-4">{groups.map((g, gi) => <div key={gi} className="mb-4">
        {g.title && (slim ? <hr className="mx-2 mb-2 border-white/10" /> : <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{g.title}</p>)}
        <ul className="grid gap-0.5">{g.items.map((it) => <li key={it.to}><NavLink to={it.to} end={it.end} title={slim ? it.label : undefined} aria-label={slim ? it.label : undefined}
          className={({ isActive }) => cn("group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors", slim && "justify-center", isActive ? "bg-white/10 text-white" : "hover:bg-white/5 hover:text-white")}>
          {({ isActive }) => <>{isActive && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-sky-400" />}<it.icon className="h-[18px] w-[18px] shrink-0 transition-transform group-hover:scale-110" aria-hidden />{!slim && <span className="truncate">{it.label}</span>}
            {slim && <span role="tooltip" className="pointer-events-none absolute left-full z-50 ml-3 hidden whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus-visible:block">{it.label}</span>}</>}</NavLink></li>)}</ul></div>)}</nav>
      <div className="shrink-0 border-t border-white/10 p-3"><div className={cn("flex items-center gap-3 rounded-xl p-2", slim && "justify-center")}><Avatar name={user.name} />{!slim && <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-white">{user.name}</p><p className="truncate text-xs text-slate-400">{user.role}</p></div>}{!slim && <button aria-label="Sign out" title="Sign out" onClick={onLogout} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" /></button>}</div></div>
    </aside>); };
  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[300] focus:m-2 focus:rounded-lg focus:bg-white focus:p-2">Skip to content</a>
      <div className="hidden lg:block"><Side /></div>
      {drawer && <div className="fixed inset-0 z-[90] flex lg:hidden"><div className="absolute inset-0 animate-fade-in bg-ink/50" onClick={() => setDrawer(false)} /><div className="relative h-full"><Side mobile /></div></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-30 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-white/90 px-4 backdrop-blur sm:px-6">
          <button aria-label="Open menu" className="rounded-lg p-2 text-body hover:bg-slate-100 lg:hidden" onClick={() => setDrawer(true)}><Menu className="h-5 w-5" /></button>
          <button aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed} className="hidden rounded-lg p-2 text-body hover:bg-slate-100 lg:block" onClick={() => setCollapsed(!collapsed)}>{collapsed ? <ChevronsRight className="h-5 w-5" /> : <ChevronsLeft className="h-5 w-5" />}</button>
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">{crumbRoot && <><Link to={crumbRoot.to} className="truncate text-muted hover:text-ink">{crumbRoot.label}</Link><ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" /></>}<span aria-current="page" className="truncate font-semibold text-ink">{current?.label ?? "…"}</span></nav>
          <span className="truncate text-sm font-semibold text-ink sm:hidden">{current?.label}</span>
          <div className="relative ml-auto hidden w-64 md:block lg:w-80"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { nav(hits[0].to); setQ(""); } if (e.key === "Escape") setQ(""); }} placeholder={searchPark ? "Search bookings, tickets, vehicles, staff…" : "Jump to page…"} aria-label="Search" className="w-full !rounded-full !bg-slate-50 !pl-9" />
            {q && <ul className="absolute right-0 z-50 mt-1.5 max-h-[70vh] w-[26rem] max-w-[90vw] animate-scale-in overflow-y-auto rounded-xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]">
              {hits.length > 0 && <li className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Pages</li>}
              {hits.map((h) => <li key={h.to}><Link to={h.to} onClick={() => setQ("")} className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-brand-50"><h.icon className="h-4 w-4 text-muted" />{h.label}</Link></li>)}
              {searchPark && dq.length >= 2 && <li className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Records</li>}
              {found.isFetching && <li className="px-3 py-2 text-sm text-muted">Searching…</li>}
              {found.data?.map((r, i) => <li key={r.to + r.label + i}><Link to={r.to} onClick={() => setQ("")} className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-brand-50"><span className="min-w-0"><span className="block truncate font-medium text-ink">{r.label}</span><span className="block truncate text-xs text-muted">{r.sub}</span></span><span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-body">{r.type}</span></Link></li>)}
              {!found.isFetching && hits.length === 0 && !found.data?.length && <li className="px-3 py-3 text-sm text-muted">{searchPark && dq.length < 2 ? "Keep typing…" : "No results"}</li>}</ul>}</div>
          {alerts && <Dropdown label={`Notifications (${alerts.length})`} trigger={<span className="relative grid h-10 w-10 place-items-center rounded-xl text-body hover:bg-slate-100"><Bell className="h-5 w-5" />{alerts.length > 0 && <span className="absolute right-2 top-2 flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-[ping-soft_1.6s_ease-out_infinite] rounded-full bg-danger" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-danger" /></span>}</span>}>
            {(close) => <div className="w-80 max-w-[calc(100vw-2rem)]"><p className="border-b border-line px-4 py-3 text-sm font-semibold text-ink">Needs attention</p>
              {alerts.length === 0 ? <p className="flex items-center gap-2 px-4 py-6 text-sm text-muted"><CheckCircle2 className="h-4 w-4 text-ok" />You're all caught up.</p> : alerts.map((a) => <button key={a.text} role="menuitem" onClick={() => { close(); nav(a.to); }} className="block w-full border-b border-line px-4 py-3 text-left text-sm text-body last:border-0 hover:bg-slate-50">{a.text}</button>)}</div>}</Dropdown>}
          <div className="md:ml-2"><Dropdown label="Account menu" trigger={<span className="flex items-center gap-2.5 rounded-xl p-1 pr-2 hover:bg-slate-100"><Avatar name={user.name} /><span className="hidden text-left sm:block"><span className="block max-w-36 truncate text-sm font-semibold leading-tight text-ink">{user.name}</span><span className="block text-xs leading-tight text-muted">{user.role}</span></span></span>}>
            {(close) => <><div className="border-b border-line px-4 py-3"><p className="text-sm font-semibold text-ink">{user.name}</p><p className="text-xs text-muted">{user.role}</p></div>
              {profileLinks?.map((l) => <MenuItem key={l.to} icon={l.icon} onClick={() => { close(); nav(l.to); }}>{l.label}</MenuItem>)}<MenuItem icon={LogOut} danger onClick={() => { close(); onLogout(); }}>Sign out</MenuItem></>}</Dropdown></div>
        </header>
        <main id="main" tabIndex={-1} className="flex-1 overflow-y-auto scroll-smooth" onScroll={(e) => setTop((e.target as HTMLElement).scrollTop > 400)}>
          <div key={loc.pathname} className="mx-auto w-full max-w-7xl animate-fade-up p-4 sm:p-6 lg:p-8">{children ?? <Outlet />}</div>
          {top && <button aria-label="Back to top" onClick={() => document.getElementById("main")?.scrollTo({ top: 0, behavior: "smooth" })} className="fixed bottom-5 right-5 z-40 grid h-11 w-11 animate-fade-in place-items-center rounded-full bg-brand-600 text-white shadow-lg hover:bg-brand-700"><ArrowUp className="h-5 w-5" /></button>}
        </main>
      </div>
    </div>);
}
