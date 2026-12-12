import { createPortal } from "react-dom";
import { Footer } from "./Footer";
import { useEffect, useState } from "react";
import { Link, Navigate, Outlet, matchPath, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Menu, X, Bell, Check, ChevronsUpDown, Repeat, UserPlus, Bus, CalendarClock, ClipboardList, FileBarChart, Landmark, LayoutDashboard, LayoutGrid, LogOut, MessageSquareHeart, Receipt, ScanLine, Settings, ShieldCheck, Ticket, Undo2, UserCog, UserRound } from "lucide-react";
import { api, setCsrf } from "../api";
import { FiveClickZone } from "../FiveClick";

import { Avatar, Mark, Shell, type NavGroup } from "./Shell";
import { Button, Dropdown, Logo, MenuItem, PageHeader, PageLoader } from "../ui/kit";
import { ThemeToggle } from "../ui/theme";

export type Space = { slug: string; name: string; role: string; logoUrl: string | null };
export type Me = { id: string; fullName: string; email: string | null; phoneE164: string | null; avatarUrl: string | null; hasPassword: boolean; emailVerified: string | null; phoneVerified: string | null; memberships: { role: string; tenant: { slug: string; name: string } }[]; spaces: { customer: boolean; parks: Space[] }; activeSpace: string | null };
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: async () => { const m = await api<Me & { csrfToken?: string }>("/auth/me"); if (m.csrfToken) setCsrf(m.csrfToken); return m; }, retry: false, staleTime: 60_000 });
const label = (r: string) => r.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
/** Where this user should be after signing in: staff → their space, customers → the website. */
export const homeFor = (me: Me) => { const sp = me.activeSpace; if (sp?.startsWith("park:")) return `/park/${sp.split(":")[1]}`; if (sp === "customer") return "/"; return me.spaces.parks[0] ? `/park/${me.spaces.parks[0].slug}` : "/"; };

/** Full-screen "signing out" activity screen: park logo/initials inside a park, the system logo elsewhere. */
export function LogoutScreen({ mark }: { mark: { url?: string | null; name: string } | null }) {
  return createPortal(<div role="alert" aria-live="assertive" className="auth-bg fixed inset-0 z-[1000] grid h-screen w-screen place-items-center text-white"><div className="animate-fade-in text-center">
    {mark ? <Mark url={mark.url} name={mark.name} className="logo-pulse mx-auto h-20 w-20 !text-2xl" /> : <Logo chip className="logo-pulse mx-auto h-20 w-36" />}
    <p className="mt-5 text-lg font-bold text-white">Signing you out…</p><p className="mt-1 text-sm text-blue-100/80">Ending your session securely</p>
    <div className="mx-auto mt-5 h-1 w-40 overflow-hidden rounded-full bg-white/15"><div className="brand-gradient h-full w-1/2 animate-[shimmer_1.1s_linear_infinite] rounded-full" style={{ backgroundSize: "200% 100%" }} /></div></div></div>, document.body);
}

/** Sign-out with a branded activity screen (park logo/initials inside a park, system logo elsewhere). Ends the server session, clears all cached data. */
function useSignOut(mark: { url?: string | null; name: string } | null, to: string) {
  const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  const signOut = () => {
    setBusy(true);
    const end = async () => { // /auth/me rotates the CSRF token, so fetch a fresh one first, then end the server session (retry once, then sign out everywhere as a fallback)
      for (let i = 0; i < 2; i++) { try { const m = await api<{ csrfToken?: string }>("/auth/me"); if (m.csrfToken) setCsrf(m.csrfToken); await api("/auth/logout", { method: "POST" }); return; } catch (e: any) { if (e?.status === 401) return; } }
      await api("/auth/logout-all", { method: "POST" }).catch(() => null);
    };
    Promise.all([end(), new Promise((r) => setTimeout(r, 1100))]).finally(() => { setCsrf(""); qc.clear(); window.location.replace(to); });
  };
  return { signOut, overlay: busy ? <LogoutScreen mark={mark} /> : null };
}

/** Role / space switcher shown in every sidebar: customer space, each park role, or activate the customer space. */
function SpaceSwitcher({ me, slug }: { me: Me; slug?: string }) {
  const qc = useQueryClient(), nav = useNavigate(); const [open, setOpen] = useState(false);
  const sp = me.activeSpace, cur = sp?.startsWith("park:") ? me.spaces.parks.find((p) => `park:${p.slug}:${p.role}` === sp) : null;
  const go = useMutation({ mutationFn: (b: any) => api("/account/switch", { method: "POST", body: JSON.stringify(b) }), onSuccess: async (_r, b: any) => { await qc.invalidateQueries(); setOpen(false); nav(b.space === "customer" ? "/me" : `/park/${b.slug}`); }, onError: () => null });
  const act = useMutation({ mutationFn: () => api("/account/customer/activate", { method: "POST" }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["me"] }); go.mutate({ space: "customer" }); } });
  const many = me.spaces.parks.length + (me.spaces.customer ? 1 : 0) > 1 || !me.spaces.customer;
  if (!many && !me.spaces.parks.length) return null;
  return <div className="relative border-b border-white/10 px-3 py-3">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2.5 rounded-xl bg-white/10 px-3 py-2 text-left text-sm font-semibold text-white hover:bg-white/15"><Repeat className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1"><span className="block text-[10px] font-semibold uppercase tracking-wider text-blue-100/80">Acting as</span><span className="block truncate">{sp === "customer" ? "Customer" : cur ? `${label(cur.role)}` : "Choose a role"}</span></span><ChevronsUpDown className="h-4 w-4 shrink-0 opacity-80" /></button>
    {open && <div className="absolute inset-x-3 top-full z-50 mt-1 animate-scale-in rounded-xl border border-white/15 bg-[#06284d] p-1.5 shadow-2xl">
      {me.spaces.customer && <button onClick={() => go.mutate({ space: "customer" })} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-white/10"><UserRound className="h-4 w-4" />Customer space{sp === "customer" && <Check className="ml-auto h-4 w-4 text-[#4ade80]" />}</button>}
      {me.spaces.parks.map((p) => { const on = sp === `park:${p.slug}:${p.role}`; return <button key={p.slug + p.role} onClick={() => go.mutate({ slug: p.slug, role: p.role })} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-white/10"><Mark url={p.logoUrl} name={p.name} className="h-6 w-6 !rounded-md !text-[10px]" /><span className="min-w-0 flex-1"><span className="block truncate">{label(p.role)}</span><span className="block truncate text-[11px] text-blue-100/75">{p.name}</span></span>{on && <Check className="h-4 w-4 text-[#4ade80]" />}</button>; })}
      {!me.spaces.customer && <button onClick={() => act.mutate()} disabled={act.isPending} className="mt-1 flex w-full items-center gap-2 rounded-lg border border-dashed border-white/30 px-3 py-2 text-left text-sm font-semibold text-[#9df0b4] hover:bg-white/10"><UserPlus className="h-4 w-4" />Activate customer account</button>}</div>}</div>;
}

/** Which sidebar entries to show per role. This only tidies the menu: every endpoint still enforces permissions on the server for the ACTIVE role. */
const ACCESS: Record<string, string[]> = {
  PARK_OWNER: ["*"], PARK_ADMIN: ["*"],
  MANAGER: ["dash", "pos", "trips", "fleet", "staff", "reports", "refunds", "expenses", "feedback"],
  CASHIER: ["pos"], BOOKING_OFFICER: ["pos"], FLEET_MANAGER: ["fleet", "trips"], MANIFEST_OFFICER: ["trips"],
  ACCOUNTANT: ["dash", "reports", "refunds", "reconciliation", "expenses", "feedback"], DRIVER: ["trips"], CONDUCTOR: ["trips"], SUPPORT_STAFF: ["trips"],
};
export const roleCan = (role: string | undefined, key: string) => { const a = ACCESS[role ?? ""] ?? []; return a.includes("*") || a.includes(key); };
const SEG: Record<string, string> = { "": "dash", pos: "pos", trips: "trips", fleet: "fleet", staff: "staff", reports: "reports", refunds: "refunds", reconciliation: "reconciliation", expenses: "expenses", feedback: "feedback", settings: "settings" };
const profileLinks = [{ label: "Profile & settings", icon: UserRound, to: "/account/profile" }, { label: "Two-step verification", icon: ShieldCheck, to: "/account/security" }];

/** The signed-in workspace. `slug` comes from the URL inside a park; elsewhere (notifications, profile, customer space) it follows the active role. */
export function SpaceFrame({ inPark }: { inPark?: boolean }) {
  const params = useParams(); const nav = useNavigate(); const loc = useLocation(); const me = useMe();
  useEffect(() => { if (me.isError) nav(`/login?next=${encodeURIComponent(loc.pathname)}`, { replace: true }); }, [me.isError]);
  const active = me.data?.activeSpace?.startsWith("park:") ? me.data.activeSpace.split(":") : null;
  const slug = inPark ? params.slug : active?.[1];
  const role = active && active[1] === slug ? active[2] : undefined;
  const pk = me.data?.spaces.parks.find((p) => p.slug === slug && p.role === role) ?? me.data?.spaces.parks.find((p) => p.slug === slug);
  const mark = slug && pk ? { url: pk.logoUrl, name: pk.name } : null;
  const dash = useQuery({ queryKey: ["dash", slug, role], queryFn: () => api<any>(`/parks/${slug}/dashboard`), retry: false, refetchInterval: 60_000, enabled: !!me.data && !!role && !!slug });
  const { signOut, overlay } = useSignOut(mark, "/");
  if (!me.data) return <PageLoader />;
  const u = me.data, extra = <SpaceSwitcher me={u} slug={slug} />;
  const shellUser = { name: u.fullName, role: role ? label(role) : slug ? "Not active" : "Customer", email: u.email, phone: u.phoneE164, avatar: u.avatarUrl };
  if (slug && !role) { // inside a park URL but acting as another role/space
    const mine = u.spaces.parks.filter((p) => p.slug === slug);
    return <Shell brand={mine[0]?.name ?? "Park"} mark={mine[0] ? { url: mine[0].logoUrl, name: mine[0].name } : undefined} tag="Park workspace" groups={[]} user={shellUser} onLogout={signOut} sidebarExtra={extra} notifBase="/notifications" notifPage="/notifications" profileLinks={profileLinks}>
      {mine.length ? <PageHeader title="Switch role to continue" description="You are currently acting as a different role. Choose the role you want to use in this park — only that role's permissions will apply." actions={<span className="flex flex-wrap gap-2">{mine.map((p) => <SwitchBtn key={p.role} p={p} />)}</span>} />
        : <PageHeader title="No access" description="Your account is not a member of this park." actions={<Link to="/"><Button variant="secondary" icon={LogOut}>Back to website</Button></Link>} />}{overlay}</Shell>;
  }
  if (slug && role) {
    const allow = ACCESS[role] ?? [], ok = (k: string) => allow.includes("*") || allow.includes(k), b = `/park/${slug}`;
    const g = (items: [string, string, any, string, boolean?][]): NavGroup["items"] => items.filter(([k]) => ok(k)).map(([, l, icon, to, end]) => ({ label: l, icon, to: b + to, end }));
    const groups: NavGroup[] = [
      { title: "Operations", items: g([["dash", "Dashboard", LayoutDashboard, "", true], ["pos", "Cashier POS", ScanLine, "/pos"], ["trips", "Trips", CalendarClock, "/trips"], ["fleet", "Fleet", Bus, "/fleet"]]) },
      { title: "Finance", items: g([["reports", "Reports", FileBarChart, "/reports"], ["refunds", "Refunds", Undo2, "/refunds"], ["reconciliation", "Reconciliation", Landmark, "/reconciliation"], ["expenses", "Expenses", Receipt, "/expenses"]]) },
      { title: "Administration", items: g([["staff", "Staff & roles", UserCog, "/staff"], ["feedback", "Feedback", MessageSquareHeart, "/feedback"], ["settings", "Park settings", Settings, "/settings"]]) },
    ].filter((x) => x.items.length);
    const alerts = dash.data ? ([[dash.data.attention.shiftsNeedingReview, "shift(s) with a cash discrepancy need review", "/reconciliation"], [dash.data.attention.refundsAwaitingProvider, "refund(s) waiting for provider confirmation", "/refunds"], [dash.data.fleet.expiringDocs, "vehicle(s) with documents expiring or expired", "/fleet"]] as [number, string, string][]).filter(([n]) => n > 0).map(([n, t, to]) => ({ text: `${n} ${t}`, to: b + to })) : undefined;
    return <Shell searchPark={slug} alerts={alerts} notifBase="/notifications" notifPage="/notifications" brand={pk?.name ?? "Park"} mark={mark ?? undefined} tag="Park workspace" groups={groups} user={shellUser} onLogout={signOut} sidebarExtra={extra} crumbRoot={{ label: pk?.name ?? "Park", to: b }} profileLinks={profileLinks}>{(() => { const key = SEG[loc.pathname.split("/")[3] ?? ""]; if (key === undefined || ok(key)) return <Outlet />; const home = groups[0]?.items[0]?.to; if (key === "dash" && home) return <Navigate to={home} replace />; return <PageHeader title="Not available for your role" description={`Your current role (${label(role)}) does not include this area. Switch role from the sidebar if you hold another one.`} />; })()}{overlay}</Shell>;
  }
  // customer space
  const groups: NavGroup[] = [{ title: "My space", items: [{ label: "Overview", icon: LayoutDashboard, to: "/me", end: true }, { label: "My bookings", icon: Ticket, to: "/me/bookings" }, { label: "Feedback", icon: MessageSquareHeart, to: "/me/feedback" }] }, { title: "Account", items: [{ label: "Notifications", icon: Bell, to: "/notifications" }, { label: "Profile & settings", icon: UserRound, to: "/account/profile" }, { label: "Two-step verification", icon: ShieldCheck, to: "/account/security" }] }];
  return <Shell brand="My space" tag="Customer" groups={groups} user={shellUser} onLogout={signOut} sidebarExtra={extra} notifBase="/notifications" notifPage="/notifications" crumbRoot={{ label: "My space", to: "/me" }} profileLinks={profileLinks}><Outlet />{overlay}</Shell>;
}
function SwitchBtn({ p }: { p: Space }) {
  const qc = useQueryClient(); const go = useMutation({ mutationFn: () => api("/account/switch", { method: "POST", body: JSON.stringify({ slug: p.slug, role: p.role }) }), onSuccess: () => qc.invalidateQueries() });
  return <Button loading={go.isPending} onClick={() => go.mutate()}>Act as {label(p.role)}</Button>;
}
export const ParkFrame = () => <SpaceFrame inPark />;
export const AccountFrame = () => <SpaceFrame />;

/** Landing after any sign-in (password or Google): staff go to their workspace, customers to the website. */
export function Welcome() {
  const me = useMe(); const nav = useNavigate(); const [sp] = useSearchParams();
  useEffect(() => { if (me.isError) nav("/login", { replace: true }); else if (me.data) nav(sp.get("next") || homeFor(me.data), { replace: true }); }, [me.data, me.isError]);
  return <PageLoader />;
}

/** Public pages: top bar (the five-click zone is the empty space right of the brand) + footer. Content spans 90% of the page. */
export function PublicFrame() {
  const me = useMe(); const nav = useNavigate(); const loc = useLocation();
  const first = me.data?.spaces.parks[0]; const sp = me.data?.activeSpace; const staffNow = !!sp?.startsWith("park:");
  const { signOut: logout, overlay } = useSignOut(null, "/"); const [menu, setMenu] = useState(false); useEffect(() => setMenu(false), [loc.pathname]);
  const sysTo = me.data ? (staffNow || (first && !me.data.spaces.customer) ? homeFor(me.data) : "/me") : "/"; const sysLabel = staffNow || (first && !me.data?.spaces.customer) ? "Go to system" : "My space";
  const links: [string, string][] = [["/", "Find a trip"], ["/how-it-works", "How it works"], ["/faq", "FAQ"], ["/feedback", "Feedback"], ["/contact", "Contact"]];
  return <div className="flex min-h-screen flex-col">
    <header className="sticky top-0 z-40 border-b border-line bg-white/90 backdrop-blur"><nav aria-label="Primary" className="mx-auto flex h-16 w-[90%] items-center gap-3">
      <Link to="/" aria-label="NTS Transport Park Platform — home" className="flex shrink-0 items-center"><Logo chip className="h-10 w-20" /></Link>
      <FiveClickZone />
      <div className="hidden items-center gap-1 lg:flex">{links.map(([to, l]) => <Link key={to} to={to} className={`rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-slate-100 ${loc.pathname === to ? "text-brand-600" : "text-body"}`}>{l}</Link>)}</div>
      <FiveClickZone />
      <div className="flex items-center gap-2"><ThemeToggle />
        {me.data && <Link to={sysTo}><Button size="sm" icon={ClipboardList}><span className="hidden sm:inline">{sysLabel}</span><span className="sm:hidden">{staffNow || (first && !me.data.spaces.customer) ? "System" : "Space"}</span></Button></Link>}
        {me.data ? <span className="hidden lg:block"><Dropdown label="Account" trigger={<span className="flex items-center gap-2 rounded-xl p-1 pr-2 hover:bg-slate-100"><Avatar name={me.data.fullName} src={me.data.avatarUrl} /><span className="hidden max-w-32 truncate text-sm font-semibold text-ink xl:block">{me.data.fullName}</span></span>}>
          {(close) => <div className="w-64"><div className="border-b border-line px-4 py-3"><p className="truncate text-sm font-semibold text-ink">{me.data!.fullName}</p><p className="truncate text-xs text-muted">{me.data!.email ?? me.data!.phoneE164}</p></div>
            <MenuItem icon={UserRound} onClick={() => { close(); nav("/account/profile"); }}>Profile & settings</MenuItem>{me.data!.spaces.customer && <MenuItem icon={Ticket} onClick={() => { close(); nav("/me/bookings"); }}>My bookings</MenuItem>}<MenuItem icon={LogOut} danger onClick={() => { close(); logout(); }}>Sign out</MenuItem></div>}</Dropdown></span>
          : <span className="hidden items-center gap-2 lg:flex"><Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link><Link to="/register"><Button size="sm">Create account</Button></Link></span>}
        <button type="button" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)} className="grid h-10 w-10 place-items-center rounded-xl text-body hover:bg-slate-100 lg:hidden"><Menu className="h-5 w-5" /></button></div></nav>
      {menu && createPortal(<div className="fixed inset-0 z-[200] lg:hidden"><div className="modal-backdrop absolute inset-0 animate-fade-in" onClick={() => setMenu(false)} />
        <aside role="dialog" aria-modal="true" aria-label="Menu" className="absolute right-0 top-0 flex h-full w-[min(20rem,88vw)] animate-slide-in flex-col overflow-y-auto overscroll-contain bg-white shadow-[var(--shadow-pop)]">
          <div className="flex h-16 items-center justify-between border-b border-line px-4"><span className="text-sm font-bold text-ink">Menu</span><button type="button" aria-label="Close menu" onClick={() => setMenu(false)} className="grid h-10 w-10 place-items-center rounded-xl hover:bg-slate-100"><X className="h-5 w-5" /></button></div>
          <div className="min-h-0 flex-1 p-3"><ul className="grid gap-1">{links.map(([to, l]) => <li key={to}><Link to={to} className={`block rounded-xl px-4 py-3 text-base font-semibold ${loc.pathname === to ? "bg-brand-50 text-brand-600" : "text-ink hover:bg-slate-100"}`}>{l}</Link></li>)}</ul></div>
          <div className="sticky bottom-0 grid gap-2 border-t border-line bg-white p-4">{me.data ? <>
            <Link to="/account/profile"><Button variant="secondary" className="w-full" icon={UserRound}>Profile & settings</Button></Link><Button variant="secondary" className="w-full !text-danger" icon={LogOut} onClick={logout}>Sign out</Button></>
            : <><Link to="/login"><Button variant="secondary" className="w-full">Sign in</Button></Link><Link to="/register"><Button className="w-full">Create account</Button></Link></>}</div></aside></div>, document.body)}</header>
    <div className="flex-1"><div key={loc.pathname} className="mx-auto w-[90%] animate-fade-up py-6"><Outlet /></div></div><Footer />{overlay}</div>;
}

/** Chooses the frame from the URL. Hidden admin routes (/123456/…) render their own shell, with no public chrome at all. */
const SEO: Record<string, [string, string]> = {
  "/": ["Find a bus or van trip — live seats & fares", "Search live departures, seats and fares from transport parks in Sierra Leone and book your trip online with QR tickets."],
  "/how-it-works": ["How it works", "Pick a trip, choose your seats, pay online or at the park, and board with a QR ticket. See how the NTS Transport Park Platform works."],
  "/faq": ["Frequently asked questions", "Answers about tickets, payments, refunds and boarding on the NTS Transport Park Platform."],
  "/contact": ["Contact us", "Questions about a booking or running a park on the platform? Send us a message."],
  "/feedback": ["Share your feedback", "Rate your trip, report a concern or tell us how to improve the NTS Transport Park Platform."],
  "/about": ["About", "The NTS Transport Park Platform connects passengers, drivers and park operators."],
};
function useSeo(pathname: string) {
  useEffect(() => {
    const pub = pathname in SEO || /^\/legal\//.test(pathname); const [t, d] = SEO[pathname] ?? ["NTS Transport Park Platform", "Live seats, fares and departures from transport parks."];
    document.title = pub ? `${t} | NTS Transport Park Platform` : "NTS Transport Park Platform";
    const set = (sel: string, attr: string, key: string, val: string) => { let el = document.head.querySelector<HTMLMetaElement | HTMLLinkElement>(sel); if (!el) { el = document.createElement(sel.startsWith("link") ? "link" : "meta") as any; el!.setAttribute(sel.startsWith("link") ? "rel" : attr, key); document.head.appendChild(el!); } el!.setAttribute(sel.startsWith("link") ? "href" : "content", val); };
    set('meta[name="description"]', "name", "description", d); set('meta[property="og:title"]', "property", "og:title", t); set('meta[property="og:description"]', "property", "og:description", d);
    set('meta[name="robots"]', "name", "robots", pub ? "index,follow" : "noindex,nofollow"); set('link[rel="canonical"]', "rel", "canonical", location.origin + (pub ? pathname : "/"));
  }, [pathname]);
}
export function Frame() {
  const { pathname } = useLocation(); useSeo(pathname);
  if (/^\/\d{6}\/(login|forgot|reset|accept-invite)$/.test(pathname)) return <AuthFrame admin />;
  if (/^\/\d{6}(\/|$)/.test(pathname)) return <Outlet />;
  if (/^\/[^/]+\/login$/.test(pathname)) return <AuthFrame />;
  if (matchPath("/park/:slug/*", pathname) && !/\/(login)$/.test(pathname)) return <ParkFrame />;
  if (/^\/(notifications|me(\/|$)|account\/(profile|security))/.test(pathname)) return <AccountFrame />;
  if (pathname === "/welcome") return <Welcome />;
  if (/^\/(login|register|forgot|reset|activate)/.test(pathname)) return <AuthFrame />;
  return <PublicFrame />;
}
/** Full-bleed auth layout: deep-navy backdrop, big brand headline on the left, glass card on the right (mobile: stacked). */
export function AuthFrame({ admin }: { admin?: boolean }) {
  return <div className="auth-bg relative min-h-screen overflow-hidden text-white">
    <div className="absolute right-4 top-4 z-10 flex items-center gap-2"><ThemeToggle className="text-white! hover:bg-white/10!" />{!admin && <Link to="/" className="rounded-xl border border-white/25 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10">Back to website</Link>}</div>
    <div className="mx-auto grid min-h-screen w-[90%] items-center gap-10 py-14 lg:grid-cols-[1fr_minmax(0,600px)] lg:gap-16">
      <div className="animate-fade-up"><Link to="/" aria-label="Home"><Logo chip className="h-16 w-32" /></Link>
        <h2 style={{ color: "#fff" }} className="mt-8 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl xl:text-6xl">{admin ? <>Platform<br />administration</> : <>Transport<br />parks made<br />easy.</>}</h2>
        <p className="mt-5 max-w-md text-base text-blue-100/90">{admin ? "Restricted area. Every action is audited and protected by two-step verification." : "Live seats, QR tickets, cashier desks, fleet and finance — in one secure platform."}</p></div>
      <div className="glass animate-fade-up w-full rounded-[28px] p-7 sm:p-11"><Outlet /></div></div></div>;
}
