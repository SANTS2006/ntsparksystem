import { useEffect } from "react";
import { Link, Outlet, matchPath, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bus, CalendarClock, ClipboardList, FileBarChart, Landmark, LayoutDashboard, LogOut, Receipt, ScanLine, Settings, ShieldCheck, Ticket, Undo2, UserCog, Wallet } from "lucide-react";
import { api, setCsrf } from "../api";
import { FiveClickZone } from "../FiveClick";
import { Footer } from "../site";
import { Shell, type NavGroup } from "./Shell";
import { Button, PageHeader, Skeleton } from "../ui/kit";

type Me = { id: string; fullName: string; email?: string; memberships: { role: string; tenant: { slug: string; name: string } }[] };
const label = (r: string) => r.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Which sidebar entries to show per role. This only tidies the menu: every endpoint still enforces permissions on the server. */
const ACCESS: Record<string, string[]> = {
  PARK_OWNER: ["*"], PARK_ADMIN: ["*"],
  MANAGER: ["dash", "pos", "trips", "fleet", "staff", "reports", "refunds", "expenses"],
  CASHIER: ["pos"], BOOKING_OFFICER: ["pos"], FLEET_MANAGER: ["fleet", "trips"], MANIFEST_OFFICER: ["trips"],
  ACCOUNTANT: ["dash", "reports", "refunds", "reconciliation", "expenses"], DRIVER: ["trips"], CONDUCTOR: ["trips"], SUPPORT_STAFF: ["trips"],
};

export function ParkFrame() {
  const { slug } = useParams(); const nav = useNavigate(); const loc = useLocation();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me"), retry: false, staleTime: 60_000 });
  useEffect(() => { if (me.isError) nav(`/login?next=${encodeURIComponent(loc.pathname)}`, { replace: true }); }, [me.isError]);
  const dash = useQuery({ queryKey: ["dash", slug], queryFn: () => api<any>(`/parks/${slug}/dashboard`), retry: false, refetchInterval: 60_000, enabled: !!me.data });
  if (!me.data) return <div className="grid h-screen place-items-center"><Skeleton className="h-10 w-48" /></div>;
  const m = me.data.memberships.find((x) => x.tenant.slug === slug);
  const allow = ACCESS[m?.role ?? ""] ?? [], ok = (k: string) => allow.includes("*") || allow.includes(k), b = `/park/${slug}`;
  const g = (items: [string, string, any, string, boolean?][]): NavGroup["items"] => items.filter(([k]) => ok(k)).map(([, l, icon, to, end]) => ({ label: l, icon, to: b + to, end }));
  const groups: NavGroup[] = [
    { title: "Operations", items: g([["dash", "Dashboard", LayoutDashboard, "", true], ["pos", "Cashier POS", ScanLine, "/pos"], ["trips", "Trips", CalendarClock, "/trips"], ["fleet", "Fleet", Bus, "/fleet"]]) },
    { title: "Finance", items: g([["reports", "Reports", FileBarChart, "/reports"], ["refunds", "Refunds", Undo2, "/refunds"], ["reconciliation", "Reconciliation", Landmark, "/reconciliation"], ["expenses", "Expenses", Receipt, "/expenses"]]) },
    { title: "Administration", items: g([["staff", "Staff", UserCog, "/staff"], ["settings", "Settings", Settings, "/settings"]]) },
  ].filter((x) => x.items.length);
  const logout = () => api("/auth/logout", { method: "POST" }).catch(() => null).finally(() => { setCsrf(""); nav("/login", { replace: true }); });
  return <Shell searchPark={m ? slug : undefined} alerts={dash.data ? ([[dash.data.attention.shiftsNeedingReview, "shift(s) with a cash discrepancy need review", "/reconciliation"], [dash.data.attention.refundsAwaitingProvider, "refund(s) waiting for provider confirmation", "/refunds"], [dash.data.fleet.expiringDocs, "vehicle(s) with documents expiring or expired", "/fleet"]] as [number, string, string][]).filter(([n]) => n > 0).map(([n, t, to]) => ({ text: `${n} ${t}`, to: b + to })) : undefined} brand={m?.tenant.name ?? "Transport Park"} tag="Park console" groups={groups} user={{ name: me.data.fullName, role: m ? label(m.role) : "No access to this park" }} onLogout={logout} crumbRoot={{ label: m?.tenant.name ?? "Park", to: b }}
    profileLinks={[{ label: "My security", icon: ShieldCheck, to: "/account/security" }, { label: "My bookings", icon: Ticket, to: "/my-bookings" }, { label: "Public site", icon: Wallet, to: "/" }]}>
    {m ? <Outlet /> : <><PageHeader title="No access" description="Your account is not a member of this park." actions={<Link to="/"><Button variant="secondary" icon={LogOut}>Back to site</Button></Link>} /></>}
  </Shell>;
}

/** Public pages: slim top bar (the five-click zone is the empty space right of the brand) + footer. */
export function PublicFrame() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me"), retry: false, staleTime: 60_000 });
  return <div className="flex min-h-screen flex-col">
    <header className="sticky top-0 z-40 border-b border-line bg-white/90 backdrop-blur"><nav aria-label="Primary" className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
      <Link to="/" className="flex items-center gap-2.5 font-bold text-ink"><span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white"><Bus className="h-5 w-5" aria-hidden /></span><span className="hidden sm:inline">Transport Park Platform</span></Link>
      <FiveClickZone />
      <div className="flex items-center gap-2">{me.data ? <>
        {me.data.memberships[0] && <Link to={`/park/${me.data.memberships[0].tenant.slug}`}><Button variant="secondary" size="sm" icon={ClipboardList}>Park console</Button></Link>}
        <Link to="/my-bookings"><Button size="sm" icon={Ticket}>My bookings</Button></Link></> : <>
        <Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link><Link to="/register"><Button size="sm">Create account</Button></Link></>}</div></nav></header>
    <div className="flex-1"><div key={useLocation().pathname} className="animate-fade-up"><Outlet /></div></div><Footer /></div>;
}

/** Chooses the frame from the URL. Hidden admin routes (/123456/…) render their own shell, with no public chrome at all. */
export function Frame() {
  const { pathname } = useLocation();
  if (/^\/\d{6}(\/|$)/.test(pathname)) return <Outlet />;
  if (matchPath("/park/:slug/*", pathname) && !pathname.endsWith("/pos/")) return <ParkFrame />;
  return <PublicFrame />;
}
