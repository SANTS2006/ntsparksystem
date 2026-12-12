import { Footer } from "./Footer";
import { useEffect } from "react";
import { Link, Outlet, matchPath, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bus, CalendarClock, ClipboardList, FileBarChart, Landmark, LayoutDashboard, LayoutGrid, LogOut, MessageSquareHeart, Receipt, ScanLine, Settings, ShieldCheck, Ticket, Undo2, UserCog, UserRound } from "lucide-react";
import { api, setCsrf } from "../api";
import { FiveClickZone } from "../FiveClick";

import { Avatar, Shell, type NavGroup } from "./Shell";
import { Button, Dropdown, Logo, MenuItem, PageHeader, PageLoader } from "../ui/kit";
import { ThemeToggle } from "../ui/theme";

export type Me = { id: string; fullName: string; email: string | null; phoneE164: string | null; avatarUrl: string | null; hasPassword: boolean; emailVerified: string | null; phoneVerified: string | null; memberships: { role: string; tenant: { slug: string; name: string } }[] };
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me"), retry: false, staleTime: 60_000 });
const label = (r: string) => r.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Which sidebar entries to show per role. This only tidies the menu: every endpoint still enforces permissions on the server. */
const ACCESS: Record<string, string[]> = {
  PARK_OWNER: ["*"], PARK_ADMIN: ["*"],
  MANAGER: ["dash", "pos", "trips", "fleet", "staff", "reports", "refunds", "expenses", "feedback"],
  CASHIER: ["pos"], BOOKING_OFFICER: ["pos"], FLEET_MANAGER: ["fleet", "trips"], MANIFEST_OFFICER: ["trips"],
  ACCOUNTANT: ["dash", "reports", "refunds", "reconciliation", "expenses", "feedback"], DRIVER: ["trips"], CONDUCTOR: ["trips"], SUPPORT_STAFF: ["trips"],
};

export function ParkFrame() {
  const { slug } = useParams(); const nav = useNavigate(); const loc = useLocation();
  const me = useMe();
  useEffect(() => { if (me.isError) nav(`/login?next=${encodeURIComponent(loc.pathname)}`, { replace: true }); }, [me.isError]);
  const dash = useQuery({ queryKey: ["dash", slug], queryFn: () => api<any>(`/parks/${slug}/dashboard`), retry: false, refetchInterval: 60_000, enabled: !!me.data });
  if (!me.data) return <PageLoader />;
  const m = me.data.memberships.find((x) => x.tenant.slug === slug);
  const allow = ACCESS[m?.role ?? ""] ?? [], ok = (k: string) => allow.includes("*") || allow.includes(k), b = `/park/${slug}`;
  const g = (items: [string, string, any, string, boolean?][]): NavGroup["items"] => items.filter(([k]) => ok(k)).map(([, l, icon, to, end]) => ({ label: l, icon, to: b + to, end }));
  const groups: NavGroup[] = [
    { title: "Operations", items: g([["dash", "Dashboard", LayoutDashboard, "", true], ["pos", "Cashier POS", ScanLine, "/pos"], ["trips", "Trips", CalendarClock, "/trips"], ["fleet", "Fleet", Bus, "/fleet"]]) },
    { title: "Finance", items: g([["reports", "Reports", FileBarChart, "/reports"], ["refunds", "Refunds", Undo2, "/refunds"], ["reconciliation", "Reconciliation", Landmark, "/reconciliation"], ["expenses", "Expenses", Receipt, "/expenses"]]) },
    { title: "Administration", items: g([["staff", "Staff & roles", UserCog, "/staff"], ["feedback", "Feedback", MessageSquareHeart, "/feedback"], ["settings", "Park settings", Settings, "/settings"]]) },
  ].filter((x) => x.items.length);
  const logout = () => api("/auth/logout", { method: "POST" }).catch(() => null).finally(() => { setCsrf(""); nav("/login", { replace: true }); });
  const alerts = dash.data ? ([[dash.data.attention.shiftsNeedingReview, "shift(s) with a cash discrepancy need review", "/reconciliation"], [dash.data.attention.refundsAwaitingProvider, "refund(s) waiting for provider confirmation", "/refunds"], [dash.data.fleet.expiringDocs, "vehicle(s) with documents expiring or expired", "/fleet"]] as [number, string, string][]).filter(([n]) => n > 0).map(([n, t, to]) => ({ text: `${n} ${t}`, to: b + to })) : undefined;
  return <Shell searchPark={m ? slug : undefined} alerts={alerts} notifBase="/notifications" notifPage="/notifications" brand={m?.tenant.name ?? "Transport Park"} tag="Park workspace" groups={groups}
    user={{ name: me.data.fullName, role: m ? label(m.role) : "No access to this park", email: me.data.email, phone: me.data.phoneE164, avatar: me.data.avatarUrl }} onLogout={logout} crumbRoot={{ label: m?.tenant.name ?? "Park", to: b }}
    profileLinks={[{ label: "Profile & settings", icon: UserRound, to: "/account/profile" }, { label: "Two-step verification", icon: ShieldCheck, to: "/account/security" }, { label: "My bookings", icon: Ticket, to: "/my-bookings" }]}>
    {m ? <Outlet /> : <PageHeader title="No access" description="Your account is not a member of this park." actions={<Link to="/"><Button variant="secondary" icon={LogOut}>Back to website</Button></Link>} />}
  </Shell>;
}

/** Signed-in pages that are not park-specific (notifications, profile, security). Uses the same shell with a minimal menu. */
export function AccountFrame() {
  const nav = useNavigate(); const loc = useLocation(); const me = useMe();
  useEffect(() => { if (me.isError) nav(`/login?next=${encodeURIComponent(loc.pathname)}`, { replace: true }); }, [me.isError]);
  if (!me.data) return <PageLoader />;
  const first = me.data.memberships[0];
  const groups: NavGroup[] = [{ items: [...(first ? [{ label: "Park workspace", icon: LayoutGrid, to: `/park/${first.tenant.slug}`, end: true }] : []), { label: "My bookings", icon: Ticket, to: "/my-bookings" }, { label: "Profile & settings", icon: UserRound, to: "/account/profile" }, { label: "Two-step verification", icon: ShieldCheck, to: "/account/security" }] }];
  const logout = () => api("/auth/logout", { method: "POST" }).catch(() => null).finally(() => { setCsrf(""); nav("/login", { replace: true }); });
  return <Shell notifBase="/notifications" notifPage="/notifications" brand="My account" tag="NTS Transport Park" groups={groups} user={{ name: me.data.fullName, role: first ? label(first.role) : "Passenger", email: me.data.email, phone: me.data.phoneE164, avatar: me.data.avatarUrl }} onLogout={logout}
    profileLinks={[{ label: "Profile & settings", icon: UserRound, to: "/account/profile" }]}><Outlet /></Shell>;
}

/** Public pages: top bar (the five-click zone is the empty space right of the brand) + footer. Content spans 90% of the page. */
export function PublicFrame() {
  const me = useMe(); const nav = useNavigate(); const loc = useLocation();
  const first = me.data?.memberships[0];
  const logout = () => api("/auth/logout", { method: "POST" }).catch(() => null).finally(() => { setCsrf(""); window.location.assign("/"); });
  const links: [string, string][] = [["/", "Find a trip"], ["/how-it-works", "How it works"], ["/faq", "FAQ"], ["/feedback", "Feedback"], ["/contact", "Contact"]];
  return <div className="flex min-h-screen flex-col">
    <header className="sticky top-0 z-40 border-b border-line bg-white/90 backdrop-blur"><nav aria-label="Primary" className="mx-auto flex h-16 w-[90%] items-center gap-5">
      <Link to="/" aria-label="NTS Transport Park Platform — home" className="flex items-center"><Logo chip className="h-10 w-20" /></Link>
      <div className="hidden items-center gap-1 lg:flex">{links.map(([to, l]) => <Link key={to} to={to} className={`rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-slate-100 ${loc.pathname === to ? "text-brand-600" : "text-body"}`}>{l}</Link>)}</div>
      <FiveClickZone />
      <ThemeToggle />
      {me.data ? <div className="flex items-center gap-2">
        <Link to={first ? `/park/${first.tenant.slug}` : "/my-bookings"}><Button size="sm" icon={ClipboardList}>{first ? "Go to system" : "My bookings"}</Button></Link>
        <Dropdown label="Account" trigger={<span className="flex items-center gap-2 rounded-xl p-1 pr-2 hover:bg-slate-100"><Avatar name={me.data.fullName} src={me.data.avatarUrl} /><span className="hidden max-w-32 truncate text-sm font-semibold text-ink sm:block">{me.data.fullName}</span></span>}>
          {(close) => <div className="w-64"><div className="border-b border-line px-4 py-3"><p className="truncate text-sm font-semibold text-ink">{me.data!.fullName}</p><p className="truncate text-xs text-muted">{me.data!.email ?? me.data!.phoneE164}</p></div>
            <MenuItem icon={UserRound} onClick={() => { close(); nav("/account/profile"); }}>Profile & settings</MenuItem><MenuItem icon={Ticket} onClick={() => { close(); nav("/my-bookings"); }}>My bookings</MenuItem><MenuItem icon={LogOut} danger onClick={() => { close(); logout(); }}>Sign out</MenuItem></div>}</Dropdown></div>
        : <div className="flex items-center gap-2"><Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link><Link to="/register"><Button size="sm">Create account</Button></Link></div>}</nav></header>
    <div className="flex-1"><div key={loc.pathname} className="mx-auto w-[90%] animate-fade-up py-6"><Outlet /></div></div><Footer /></div>;
}

/** Chooses the frame from the URL. Hidden admin routes (/123456/…) render their own shell, with no public chrome at all. */
export function Frame() {
  const { pathname } = useLocation();
  if (/^\/\d{6}\/(login|forgot|reset|accept-invite)$/.test(pathname)) return <AuthFrame admin />;
  if (/^\/\d{6}(\/|$)/.test(pathname)) return <Outlet />;
  if (/^\/[^/]+\/login$/.test(pathname)) return <AuthFrame />;
  if (matchPath("/park/:slug/*", pathname) && !/\/(login)$/.test(pathname)) return <ParkFrame />;
  if (/^\/(notifications|account\/(profile|security))/.test(pathname)) return <AccountFrame />;
  if (/^\/(login|register|forgot|reset|activate)/.test(pathname)) return <AuthFrame />;
  return <PublicFrame />;
}
/** Full-bleed auth layout: deep-navy backdrop, big brand headline on the left, glass card on the right (mobile: stacked). */
export function AuthFrame({ admin }: { admin?: boolean }) {
  return <div className="auth-bg relative min-h-screen overflow-hidden text-white">
    <div className="absolute right-4 top-4 z-10 flex items-center gap-2"><ThemeToggle className="text-white! hover:bg-white/10!" />{!admin && <Link to="/" className="rounded-xl border border-white/25 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10">Back to website</Link>}</div>
    <div className="mx-auto grid min-h-screen w-[90%] items-center gap-10 py-14 lg:grid-cols-[1fr_minmax(0,600px)] lg:gap-16">
      <div className="animate-fade-up"><Link to="/" aria-label="Home"><Logo chip className="h-16 w-32" /></Link>
        <h2 className="mt-8 text-4xl font-extrabold leading-[1.05] tracking-tight text-white! sm:text-5xl xl:text-6xl">{admin ? <>Platform<br />administration</> : <>Transport<br />parks made<br />easy.</>}</h2>
        <p className="mt-5 max-w-md text-base text-blue-100/90">{admin ? "Restricted area. Every action is audited and protected by two-step verification." : "Live seats, QR tickets, cashier desks, fleet and finance — in one secure platform."}</p></div>
      <div className="glass animate-fade-up w-full rounded-[28px] p-7 sm:p-11"><Outlet /></div></div></div>;
}
