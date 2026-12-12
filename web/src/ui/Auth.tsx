import { useEffect, useState, type ReactNode } from "react";

/** Heading + body + footer of an auth card. The backdrop, brand headline and glass card are provided by <AuthFrame/>. */
export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return <div><h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>{subtitle && <p className="mt-1.5 text-sm">{subtitle}</p>}
    <div className="mt-6">{children}</div>{footer && <div className="mt-6 text-center text-sm text-muted">{footer}</div>}</div>;
}

/** "Continue with Google" — rendered only when the server has Google configured. */
export function GoogleButton() {
  const [on, setOn] = useState(false);
  useEffect(() => { fetch("/api/v1/auth/providers").then((r) => r.json()).then((d) => setOn(!!d.google)).catch(() => null); }, []);
  if (!on) return null;
  return <>
    <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-white/20" />or<span className="h-px flex-1 bg-white/20" /></div>
    <a href="/api/v1/auth/google/start" className="inline-flex h-11 items-center justify-center gap-3 rounded-[10px] border border-line-strong bg-white text-sm font-semibold text-ink transition hover:bg-slate-50">
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
      Continue with Google</a></>;
}
