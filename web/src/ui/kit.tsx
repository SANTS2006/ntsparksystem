import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Info, X, XCircle, type LucideIcon } from "lucide-react";

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/* ── Buttons ── */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" | "lg"; loading?: boolean; icon?: LucideIcon };
const V = { primary: "bg-brand-600 text-white shadow-sm hover:bg-brand-700 focus-visible:outline-brand-500", secondary: "border border-line-strong bg-white text-ink hover:bg-slate-50", ghost: "text-body hover:bg-slate-100", danger: "bg-danger text-white hover:bg-red-700" };
const S = { sm: "h-8 px-3 text-xs", md: "h-10 px-4 text-sm", lg: "h-12 px-6 text-base" };
export function Button({ variant = "primary", size = "md", loading, icon: Icon, className, children, disabled, type = "button", ...p }: BtnProps) {
  return <button type={type} disabled={disabled || loading} className={cn("inline-flex items-center justify-center gap-2 rounded-[var(--radius-ctl)] font-semibold disabled:opacity-60", V[variant], S[size], className)} {...p}>
    {loading ? <Spinner size={18} /> : Icon && <Icon className="h-4 w-4" aria-hidden />}{children}</button>;
}

/* ── Badges ── */
const TONES = { neutral: "bg-slate-100 text-slate-700", brand: "bg-brand-50 text-brand-700", ok: "bg-emerald-50 text-emerald-700", warn: "bg-amber-50 text-amber-800", danger: "bg-red-50 text-red-700", info: "bg-sky-50 text-sky-700" };
export type Tone = keyof typeof TONES;
export const Badge = ({ tone = "neutral", children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) => <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", TONES[tone])}>{dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}{children}</span>;
const STATUS: Record<string, Tone> = { ACTIVE: "ok", AVAILABLE: "ok", CONFIRMED: "ok", SUCCEEDED: "ok", SUCCESSFUL: "ok", COMPLETED: "ok", RESOLVED: "ok", SENT: "ok", PAID: "ok", OPEN: "warn", PENDING: "warn", PENDING_PROVIDER: "warn", PROCESSING: "warn", MAINTENANCE: "warn", NEEDS_REVIEW: "warn", REFUND_PENDING: "warn", SCHEDULED: "info", BOARDING: "info", READY: "info", DEPARTED: "info", IN_TRANSIT: "info", ON_TRIP: "info", NEW: "info", FAILED: "danger", CANCELLED: "danger", EXPIRED: "danger", SUSPENDED: "danger", OUT_OF_SERVICE: "danger", INACTIVE: "neutral", REFUNDED: "neutral", IGNORED: "neutral", PRUNED: "neutral", READ: "neutral" };
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS[status] ?? "neutral"} dot>{status.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</Badge>;

/* ── Surfaces ── */
export const Card = ({ title, description, actions, children, className, pad = true }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) => (
  <section className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", className)}>
    {(title || actions) && <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5"><div><h2 className="text-sm font-semibold text-ink">{title}</h2>{description && <p className="text-xs text-muted">{description}</p>}</div>{actions}</header>}
    <div className={pad ? "p-5" : ""}>{children}</div></section>);
export const PageHeader = ({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-bold text-ink">{title}</h1>{description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}</div>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</div>);
export function StatCard({ label, value, hint, icon: Icon, tone = "brand", loading }: { label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; tone?: Tone; loading?: boolean }) {
  const t = { brand: "bg-brand-50 text-brand-600", ok: "bg-emerald-50 text-emerald-600", warn: "bg-amber-50 text-amber-600", danger: "bg-red-50 text-red-600", info: "bg-sky-50 text-sky-600", neutral: "bg-slate-100 text-slate-600" }[tone];
  return <div className="group rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)]">
    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>{loading ? <Skeleton className="mt-2 h-8 w-24" /> : <p className="mt-1 truncate text-2xl font-bold text-ink">{value}</p>}</div>{Icon && <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", t)}><Icon className="h-5 w-5" aria-hidden /></span>}</div>
    {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}</div>;
}
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("skeleton", className)} />;
export const EmptyState = ({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="grid place-items-center px-6 py-12 text-center">{Icon && <span className="mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600"><Icon className="h-7 w-7" aria-hidden /></span>}<p className="font-semibold text-ink">{title}</p>{children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}{action && <div className="mt-4">{action}</div>}</div>);
export const InlineAlert = ({ tone = "info", children }: { tone?: "info" | "warn" | "danger" | "ok"; children: ReactNode }) => {
  const c = { info: "border-sky-200 bg-sky-50 text-sky-900", warn: "border-amber-200 bg-amber-50 text-amber-900", danger: "border-red-200 bg-red-50 text-red-800", ok: "border-emerald-200 bg-emerald-50 text-emerald-900" }[tone];
  const I = { info: Info, warn: AlertTriangle, danger: XCircle, ok: CheckCircle2 }[tone];
  return <div role={tone === "danger" ? "alert" : "status"} className={cn("flex gap-2.5 rounded-xl border p-3 text-sm", c)}><I className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><div>{children}</div></div>;
};

/* ── Overlay: modal / drawer ── */
function useExit(open: boolean, ms = 160) { const [mounted, setMounted] = useState(open), [closing, setClosing] = useState(false); useEffect(() => { if (open) { setMounted(true); setClosing(false); } else if (mounted) { setClosing(true); const t = setTimeout(() => { setMounted(false); setClosing(false); }, ms); return () => clearTimeout(t); } }, [open]); return { mounted, closing }; }
export function Modal({ open, onClose, title, children, footer, size = "md", side }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg"; side?: boolean }) {
  const { mounted, closing } = useExit(open); const panel = useRef<HTMLDivElement>(null); const prev = useRef<Element | null>(null);
  useEffect(() => { if (!open) return; prev.current = document.activeElement; const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); if (e.key === "Tab" && panel.current) { const f = panel.current.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input:not(:disabled),select,textarea,[tabindex]:not([tabindex='-1'])"); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } };
    document.addEventListener("keydown", k); document.body.style.overflow = "hidden"; setTimeout(() => panel.current?.querySelector<HTMLElement>("[autofocus],input,select,textarea,button")?.focus(), 30);
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = ""; (prev.current as HTMLElement | null)?.focus?.(); }; }, [open]);
  if (!mounted) return null;
  const w = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-3xl" }[size];
  return createPortal(
    <div className={cn("modal-backdrop fixed inset-0 z-[100] flex", side ? "justify-end" : "items-center justify-center p-4", closing ? "opacity-0 transition-opacity duration-150" : "animate-fade-in")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} className={cn("flex max-h-full flex-col bg-white shadow-[var(--shadow-pop)]", side ? cn("h-full w-full max-w-md", closing ? "translate-x-full transition-transform duration-150" : "animate-slide-in") : cn("w-full rounded-2xl", w, closing ? "scale-95 opacity-0 transition duration-150" : "animate-scale-in"))}>
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4"><h2 className="text-base font-semibold text-ink">{title}</h2><button aria-label="Close" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-slate-100"><X className="h-5 w-5" /></button></header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-line bg-slate-50/60 px-5 py-3">{footer}</footer>}
      </div></div>, document.body);
}
export const ConfirmDialog = ({ open, title, message, confirmLabel = "Confirm", danger, loading, onConfirm, onClose }: { open: boolean; title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void }) => (
  <Modal open={open} onClose={onClose} title={title} size="sm" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={danger ? "danger" : "primary"} loading={loading} onClick={onConfirm}>{confirmLabel}</Button></>}><p className="text-sm text-body">{message}</p></Modal>);

/* ── Dropdown menu ── */
export function Dropdown({ trigger, children, align = "right", label }: { trigger: ReactNode; children: (close: () => void) => ReactNode; align?: "left" | "right"; label: string }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const d = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false); const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); document.addEventListener("mousedown", d); document.addEventListener("keydown", k); return () => { document.removeEventListener("mousedown", d); document.removeEventListener("keydown", k); }; }, [open]);
  return <div ref={ref} className="relative"><button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)} className="rounded-xl">{trigger}</button>
    {open && <div role="menu" className={cn("absolute z-50 mt-2 min-w-56 animate-scale-in overflow-hidden max-sm:fixed max-sm:left-1/2 max-sm:right-auto max-sm:top-[4.25rem] max-sm:w-max max-sm:max-w-[calc(100vw-1.5rem)] max-sm:-translate-x-1/2 rounded-xl border border-line bg-white shadow-[var(--shadow-pop)]", align === "right" ? "right-0 origin-top-right" : "left-0 origin-top-left")}>{children(() => setOpen(false))}</div>}</div>;
}
export const MenuItem = ({ icon: Icon, children, danger, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: LucideIcon; danger?: boolean }) => <button role="menuitem" type="button" className={cn("flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm hover:bg-slate-50", danger ? "text-danger" : "text-body")} {...p}>{Icon && <Icon className="h-4 w-4" aria-hidden />}{children}</button>;

/* ── Toasts ── */
type T = { id: number; tone: "ok" | "danger" | "warn" | "info"; text: string };
const ToastCtx = createContext<{ push: (tone: T["tone"], text: string) => void }>({ push: () => {} });
export const useToast = () => { const { push } = useContext(ToastCtx); return { success: (t: string) => push("ok", t), error: (t: string) => push("danger", t), warning: (t: string) => push("warn", t), info: (t: string) => push("info", t) }; };
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<T[]>([]); const n = useRef(0);
  const push = useCallback((tone: T["tone"], text: string) => { const id = ++n.current; setList((l) => [...l.slice(-3), { id, tone, text }]); setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), tone === "danger" ? 7000 : 4500); }, []);
  const I = { ok: CheckCircle2, danger: XCircle, warn: AlertTriangle, info: Info }; const C = { ok: "text-emerald-600", danger: "text-red-600", warn: "text-amber-600", info: "text-sky-600" };
  return <ToastCtx.Provider value={{ push }}>{children}<AskHost />
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[200] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">{list.map((t) => { const Ic = I[t.tone]; return <div key={t.id} role={t.tone === "danger" ? "alert" : "status"} className="pointer-events-auto flex animate-slide-in items-start gap-3 rounded-xl border border-line bg-white p-3.5 shadow-[var(--shadow-pop)]"><Ic className={cn("mt-0.5 h-5 w-5 shrink-0", C[t.tone])} aria-hidden /><p className="flex-1 text-sm text-ink">{t.text}</p><button aria-label="Dismiss" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))} className="text-muted hover:text-ink"><X className="h-4 w-4" /></button></div>; })}</div></ToastCtx.Provider>;
}

/* ── Scroll reveal ── */
export function useReveal<T extends HTMLElement>() { const ref = useRef<T>(null); useEffect(() => { const el = ref.current; if (!el) return; if (!("IntersectionObserver" in window)) { el.classList.add("in"); return; } const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add("in"); io.disconnect(); } }, { threshold: 0.1 }); io.observe(el); return () => io.disconnect(); }, []); return ref; }
export const Reveal = ({ children, className }: { children: ReactNode; className?: string }) => { const r = useReveal<HTMLDivElement>(); return <div ref={r} className={cn("reveal", className)}>{children}</div>; };

/* ── Promise-based dialogs: replace window.confirm / window.prompt. `await ask("…")` → boolean, `await askText("…")` → string | null ── */
type AskReq = { kind: "confirm" | "text"; message: string; title?: string; confirmLabel?: string; danger?: boolean; resolve: (v: any) => void };
let openAsk: ((r: AskReq) => void) | null = null;
type AskOpts = { title?: string; confirmLabel?: string; danger?: boolean };
export const ask = (message: string, o: AskOpts = {}) => new Promise<boolean>((resolve) => (openAsk ? openAsk({ kind: "confirm", message, resolve, danger: true, ...o }) : resolve(false)));
export const askText = (message: string, o: AskOpts = {}) => new Promise<string | null>((resolve) => (openAsk ? openAsk({ kind: "text", message, resolve, ...o }) : resolve(null)));
export function AskHost() {
  const [req, setReq] = useState<AskReq | null>(null), [text, setText] = useState(""), [open, setOpen] = useState(false);
  useEffect(() => { openAsk = (r) => { setText(""); setReq(r); setOpen(true); }; return () => { openAsk = null; }; }, []);
  const done = (v: any) => { setOpen(false); req?.resolve(v); };
  if (!req) return null;
  const isText = req.kind === "text";
  return <Modal open={open} onClose={() => done(isText ? null : false)} size="sm" title={req.title ?? (isText ? "Please provide a reason" : "Are you sure?")}
    footer={<><Button variant="secondary" onClick={() => done(isText ? null : false)}>Cancel</Button><Button form="ask-form" type="submit" variant={req.danger ? "danger" : "primary"}>{req.confirmLabel ?? "Confirm"}</Button></>}>
    <form id="ask-form" onSubmit={(e) => { e.preventDefault(); if (isText && !text.trim()) return; done(isText ? text.trim() : true); }}>
      <p className="text-sm text-body">{req.message}</p>
      {isText && <textarea autoFocus required aria-label={req.message} value={text} onChange={(e) => setText(e.target.value)} className="mt-3 w-full" />}</form></Modal>;
}

/* ── Brand mark + logo-based loading indicators ── */
export const Logo = ({ className, chip }: { className?: string; chip?: boolean }) => <img src="/logo-sm.webp" alt="NTS Transport Park Platform" width="140" height="70" decoding="async" className={cn("object-contain", chip && "logo-chip p-1", className)} />;
/** Pulsing logo: used inside buttons (size ≈ 18), components, tables and pages. */
export const Spinner = ({ size = 20, className }: { size?: number; className?: string }) => <span role="status" aria-label="Loading" className={cn("inline-grid place-items-center", className)}><img src="/logo-sm.webp" alt="" width={size * 2} height={size} style={{ width: size * 2, height: size }} className="logo-pulse logo-chip object-contain" /></span>;
export const Loading = ({ label = "Loading…", className }: { label?: string; className?: string }) => <div role="status" aria-live="polite" className={cn("grid place-items-center gap-3 py-12 text-sm text-muted", className)}><Spinner size={34} /><span>{label}</span></div>;
export const PageLoader = () => <div className="grid min-h-[60vh] place-items-center"><Loading /></div>;
