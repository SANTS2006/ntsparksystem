import { useEffect, useState, type ReactNode } from "react";
import { Bus, ShieldCheck, Ticket, Wallet } from "lucide-react";

/** Split-screen layout shared by every sign-in / recovery page. */
export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return <div className="grid min-h-[calc(100vh-4rem)] lg:grid-cols-[1.05fr_1fr]">
    <aside className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col lg:justify-between" aria-hidden>
      <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600/30 blur-3xl" /><div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-sky-500/20 blur-3xl" />
      <div className="relative flex items-center gap-3 text-lg font-bold"><span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600"><Bus className="h-5 w-5" /></span>Transport Park Platform</div>
      <div className="relative max-w-md"><h2 className="text-3xl font-bold leading-tight !text-white">Run every park, seat and shilling from one place.</h2>
        <ul className="mt-8 grid gap-4 text-sm text-blue-100">{[[Ticket, "Live seats, tickets and QR boarding"], [Wallet, "Cashier shifts, refunds and reconciliation"], [ShieldCheck, "Isolated park data with role-based access"]].map(([I, t]: any) => <li key={t} className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-lg bg-white/10"><I className="h-4 w-4" /></span>{t}</li>)}</ul></div>
      <p className="relative text-xs text-blue-200">Secure sessions · Audit-logged · Encrypted backups</p></aside>
    <div className="grid place-items-center bg-canvas p-6"><div className="w-full max-w-sm animate-fade-up">
      <h1 className="text-2xl font-bold">{title}</h1>{subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      <div className="mt-6">{children}</div>{footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}</div></div></div>;
}

/** "Continue with Google" — rendered only when the server has Google configured. */
export function GoogleButton() {
  const [on, setOn] = useState(false);
  useEffect(() => { fetch("/api/v1/auth/providers").then((r) => r.json()).then((d) => setOn(!!d.google)).catch(() => null); }, []);
  if (!on) return null;
  return <>
    <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
    <a href="/api/v1/auth/google/start" className="inline-flex h-11 items-center justify-center gap-3 rounded-[10px] border border-line-strong bg-white text-sm font-semibold text-ink transition hover:bg-slate-50">
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
      Continue with Google</a></>;
}
