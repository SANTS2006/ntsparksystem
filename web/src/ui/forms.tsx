import { forwardRef, useEffect, useId, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Calendar, Check, ChevronDown, Clock, Eye, EyeOff, FileText, Loader2, Search, UploadCloud, X } from "lucide-react";
import { cn } from "./kit";

/* ── Field wrapper: label, helper, error (wired to the control with aria) ── */
export function Field({ label, required, error, hint, id, children, className }: { label?: ReactNode; required?: boolean; error?: string; hint?: ReactNode; id: string; children: ReactNode; className?: string }) {
  return <div className={cn("grid gap-1.5", className)}>
    {label && <label htmlFor={id} className="text-sm font-medium text-ink">{label}{required && <span className="ml-0.5 text-danger" aria-hidden>*</span>}</label>}
    {children}
    {error ? <p id={id + "-err"} role="alert" className="text-xs font-medium text-danger">{error}</p> : hint ? <p id={id + "-hint"} className="text-xs text-muted">{hint}</p> : null}</div>;
}
const invalid = (e?: string) => (e ? "!border-danger focus:!shadow-[0_0_0_3px_rgb(220_38_38/.15)]" : "");
type Base = { label?: ReactNode; error?: string; hint?: ReactNode; wrapperClass?: string };
const aria = (id: string, error?: string, hint?: ReactNode) => ({ id, "aria-invalid": !!error || undefined, "aria-describedby": error ? id + "-err" : hint ? id + "-hint" : undefined });

export const TextField = forwardRef<HTMLInputElement, Base & InputHTMLAttributes<HTMLInputElement>>(function TextField({ label, error, hint, wrapperClass, className, required, ...p }, ref) {
  const id = useId(); return <Field id={id} label={label} required={required} error={error} hint={hint} className={wrapperClass}><input ref={ref} required={required} className={cn("w-full", invalid(error), className)} {...aria(id, error, hint)} {...p} /></Field>;
});
export const EmailField = (p: Base & InputHTMLAttributes<HTMLInputElement>) => <TextField type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" {...p} />;
export function PasswordField({ label, error, hint, wrapperClass, className, required, ...p }: Base & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId(), [show, setShow] = useState(false);
  return <Field id={id} label={label} required={required} error={error} hint={hint} className={wrapperClass}><div className="relative"><input required={required} type={show ? "text" : "password"} className={cn("w-full !pr-11", invalid(error), className)} {...aria(id, error, hint)} {...p} />
    <button type="button" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={() => setShow(!show)} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted hover:text-ink">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></Field>;
}
/** Integer or decimal. Keeps the value as a string (never a float) and strips anything that isn't a digit / single decimal point. */
export function NumberField({ decimals = 0, onValue, value, ...p }: Base & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "type"> & { decimals?: number; value: string; onValue: (v: string) => void }) {
  const clean = (s: string) => { let t = s.replace(decimals ? /[^\d.]/g : /\D/g, ""); if (decimals) { const [a, ...b] = t.split("."); t = b.length ? a + "." + b.join("").slice(0, decimals) : a; } return t; };
  return <TextField inputMode={decimals ? "decimal" : "numeric"} value={value} onChange={(e) => onValue(clean(e.target.value))} {...p} />;
}
export function CurrencyField({ currency = "SLE", ...p }: Parameters<typeof NumberField>[0] & { currency?: string }) {
  const id = useId(); return <Field id={id} label={p.label} required={p.required} error={p.error} hint={p.hint} className={p.wrapperClass}><div className="relative"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted">{currency}</span><NumberField decimals={2} {...p} label={undefined} error={undefined} hint={undefined} wrapperClass={undefined} className={cn("!pl-14 text-right", p.className)} placeholder="0.00" /></div></Field>;
}
export const PhoneField = (p: Base & InputHTMLAttributes<HTMLInputElement>) => <TextField type="tel" inputMode="tel" autoComplete="tel" placeholder="+232 76 000000" hint="Include the country code" {...p} />;
export const TextArea = forwardRef<HTMLTextAreaElement, Base & TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({ label, error, hint, wrapperClass, className, required, ...p }, ref) {
  const id = useId(); return <Field id={id} label={label} required={required} error={error} hint={hint} className={wrapperClass}><textarea ref={ref} required={required} className={cn("w-full", invalid(error), className)} {...aria(id, error, hint)} {...p} /></Field>;
});

/* ── Date / time / date-time / date of birth (native pickers, styled, with range limits) ── */
export function DateField({ kind = "date", label, error, hint, wrapperClass, className, required, ...p }: Base & Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { kind?: "date" | "dob" | "time" | "datetime" }) {
  const id = useId(); const today = new Date().toISOString().slice(0, 10);
  const type = kind === "datetime" ? "datetime-local" : kind === "dob" ? "date" : kind; const Icon = kind === "time" ? Clock : Calendar;
  const lim = kind === "dob" ? { max: today, min: "1900-01-01" } : {};
  return <Field id={id} label={label} required={required} error={error} hint={hint ?? (kind === "dob" ? "Must be a past date" : undefined)} className={wrapperClass}><div className="relative"><input required={required} type={type} className={cn("w-full", invalid(error), className)} {...lim} {...aria(id, error, hint)} {...p} /><Icon className="pointer-events-none absolute right-3 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-muted" aria-hidden /></div></Field>;
}

/* ── Select: single / multi, searchable, clearable, loading, keyboard (↑ ↓ Enter Esc) ── */
export type Option = { value: string; label: string; hint?: string };
type SelectProps = Base & { options: Option[]; placeholder?: string; searchable?: boolean; clearable?: boolean; loading?: boolean; disabled?: boolean; required?: boolean } & ({ multiple?: false; value: string; onChange: (v: string) => void } | { multiple: true; value: string[]; onChange: (v: string[]) => void });
export function Select(props: SelectProps) {
  const { options, placeholder = "Select…", searchable = options.length > 7, clearable, loading, disabled, label, error, hint, required, wrapperClass } = props;
  const id = useId(), [open, setOpen] = useState(false), [q, setQ] = useState(""), [hi, setHi] = useState(0), box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const sel = props.multiple ? props.value : props.value ? [props.value] : [];
  const shown = useMemo(() => options.filter((o) => (o.label + " " + (o.hint ?? "")).toLowerCase().includes(q.toLowerCase())), [options, q]);
  useEffect(() => { if (!open) return; const d = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false); document.addEventListener("mousedown", d); return () => document.removeEventListener("mousedown", d); }, [open]);
  useEffect(() => { setHi(0); }, [q, open]);
  const pick = (v: string) => { if (props.multiple) props.onChange(sel.includes(v) ? sel.filter((x) => x !== v) : [...sel, v]); else { props.onChange(v); setOpen(false); setQ(""); } };
  const key = (e: React.KeyboardEvent) => { if (!open && ["ArrowDown", "Enter", " "].includes(e.key) && !(e.target as HTMLElement).matches("input")) { e.preventDefault(); setOpen(true); return; } if (e.key === "Escape") { setOpen(false); } else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, shown.length - 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); } else if (e.key === "Enter" && open) { e.preventDefault(); if (shown[hi]) pick(shown[hi].value); } };
  const text = sel.length === 0 ? "" : props.multiple ? `${sel.length} selected` : options.find((o) => o.value === sel[0])?.label ?? sel[0];
  return <Field id={id} label={label} required={required} error={error} hint={hint} className={wrapperClass}>
    <div ref={box} className="relative" onKeyDown={key}>
      <button type="button" id={id} disabled={disabled} role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-controls={id + "-list"} aria-invalid={!!error || undefined} onClick={() => { setOpen(!open); setTimeout(() => input.current?.focus(), 0); }} className={cn("flex h-10 w-full items-center justify-between gap-2 rounded-[var(--radius-ctl)] border border-line-strong bg-white px-3 text-left text-sm hover:border-[#9fb0cf] disabled:bg-slate-100", open && "border-brand-500 shadow-[0_0_0_3px_rgb(47_95_224/.16)]", error && "!border-danger")}>
        <span className={cn("truncate", !text && "text-slate-400")}>{text || placeholder}</span>
        <span className="flex items-center gap-1">{loading && <Loader2 className="h-4 w-4 animate-spin text-muted" />}{clearable && sel.length > 0 && !disabled && <span role="button" aria-label="Clear" tabIndex={-1} onClick={(e) => { e.stopPropagation(); props.multiple ? props.onChange([]) : props.onChange(""); }} className="rounded p-0.5 text-muted hover:text-ink"><X className="h-4 w-4" /></span>}<ChevronDown className={cn("h-4 w-4 text-muted transition", open && "rotate-180")} /></span></button>
      {open && <div className="absolute z-40 mt-1.5 w-full animate-scale-in overflow-hidden rounded-xl border border-line bg-white shadow-[var(--shadow-pop)]">
        {searchable && <div className="relative border-b border-line"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" aria-label="Search options" className="min-h-10! w-full !rounded-none !border-0 !pl-9 !shadow-none" /></div>}
        <ul id={id + "-list"} role="listbox" aria-multiselectable={props.multiple} className="max-h-60 overflow-y-auto py-1">
          {loading && <li className="px-3 py-3 text-sm text-muted">Loading…</li>}
          {!loading && shown.length === 0 && <li className="px-3 py-3 text-sm text-muted">No matches</li>}
          {shown.map((o, i) => { const on = sel.includes(o.value); return <li key={o.value} role="option" aria-selected={on} onMouseEnter={() => setHi(i)} onClick={() => pick(o.value)} className={cn("flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm", i === hi && "bg-brand-50", on && "font-semibold text-brand-700")}><span className="min-w-0"><span className="block truncate">{o.label}</span>{o.hint && <span className="block truncate text-xs font-normal text-muted">{o.hint}</span>}</span>{on && <Check className="h-4 w-4 shrink-0" />}</li>; })}</ul></div>}
    </div></Field>;
}

/* ── Choice controls ── */
export function Checkbox({ label, hint, ...p }: { label: ReactNode; hint?: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) { return <label className="flex cursor-pointer items-start gap-2.5 text-sm"><input type="checkbox" className="mt-0.5" {...p} /><span><span className="font-medium text-ink">{label}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span></label>; }
export function RadioGroup({ label, options, value, onChange, name, inline }: { label: ReactNode; options: Option[]; value: string; onChange: (v: string) => void; name: string; inline?: boolean }) {
  return <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-medium text-ink">{label}</legend><div className={cn("flex gap-3", inline ? "flex-wrap" : "flex-col")}>{options.map((o) => <label key={o.value} className={cn("flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm transition", value === o.value ? "border-brand-500 bg-brand-50 text-brand-800" : "border-line-strong hover:bg-slate-50")}><input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />{o.label}</label>)}</div></fieldset>;
}
export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return <div className="flex items-center justify-between gap-4"><span className="text-sm"><span className="font-medium text-ink">{label}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    <button type="button" role="switch" aria-checked={checked} aria-label={typeof label === "string" ? label : undefined} onClick={() => onChange(!checked)} className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-brand-600" : "bg-slate-300")}><span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} /></button></div>;
}

/* ── Drag-and-drop file field: type/size validation, image preview, progress, remove ── */
export function FileDrop({ label, accept = "image/jpeg,image/png,image/webp,application/pdf", maxMb, onFile, onRemove, progress, file, error, hint, busy }: { label?: ReactNode; accept?: string; maxMb: number; onFile: (f: File) => void; onRemove?: () => void; progress?: number | null; file?: File | null; error?: string; hint?: ReactNode; busy?: boolean }) {
  const id = useId(), ref = useRef<HTMLInputElement>(null), [drag, setDrag] = useState(false), [msg, setMsg] = useState(""), [url, setUrl] = useState("");
  const types = accept.split(",").map((s) => s.trim()), nice = types.map((t) => t.split("/")[1].toUpperCase().replace("JPEG", "JPG")).join(", ");
  useEffect(() => { if (file?.type.startsWith("image/")) { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); } setUrl(""); }, [file]);
  const take = (f?: File) => { if (!f) return; setMsg(""); if (!types.includes(f.type)) return setMsg(`Only ${nice} files are allowed.`); if (f.size > maxMb * 1048576) return setMsg(`File is too large (max ${maxMb} MB).`); onFile(f); };
  const size = (b: number) => (b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.ceil(b / 1024) + " KB"); const err = error || msg;
  return <Field id={id} label={label} error={err} hint={hint ?? `${nice} · up to ${maxMb} MB`}>
    {file && !err ? <div className="flex items-center gap-3 rounded-xl border border-line-strong bg-white p-3">
      {url ? <img src={url} alt="Preview" className="h-14 w-14 rounded-lg object-cover" /> : <span className="grid h-14 w-14 place-items-center rounded-lg bg-brand-50 text-brand-600"><FileText className="h-6 w-6" /></span>}
      <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-ink">{file.name}</p><p className="text-xs text-muted">{size(file.size)}</p>{progress != null && <div role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} /></div>}</div>
      {onRemove && !busy && <button type="button" aria-label="Remove file" onClick={onRemove} className="rounded-lg p-1.5 text-muted hover:bg-slate-100 hover:text-danger"><X className="h-4 w-4" /></button>}</div>
    : <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files?.[0]); }} onClick={() => ref.current?.click()} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), ref.current?.click())} role="button" tabIndex={0} aria-label="Choose a file or drop it here"
        className={cn("flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-6 text-center transition", drag ? "border-brand-500 bg-brand-50" : "border-line-strong hover:border-brand-500 hover:bg-slate-50", err && "border-danger")}>
        <UploadCloud className="h-7 w-7 text-brand-600" aria-hidden /><p className="text-sm"><span className="font-semibold text-brand-600">Click to upload</span> <span className="text-muted">or drag and drop</span></p></div>}
    <input ref={ref} id={id} type="file" accept={accept} className="sr-only" tabIndex={-1} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
  </Field>;
}

/* ── Form layout helpers ── */
export const FormSection = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => <fieldset className="grid gap-4 border-t border-line pt-5 first:border-0 first:pt-0 md:grid-cols-[220px_1fr] md:gap-8"><legend className="sr-only">{title}</legend><div><h3 className="text-sm font-semibold text-ink">{title}</h3>{description && <p className="mt-1 text-xs text-muted">{description}</p>}</div><div className="grid gap-4 sm:grid-cols-2">{children}</div></fieldset>;

/** Bare password input with a show/hide eye (for forms that don't use the labelled PasswordField). */
export function PasswordInput(p: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return <div className="relative"><input {...p} type={show ? "text" : "password"} className={(p.className ?? "") + " pr-11"} />
    <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-muted hover:text-ink">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div>;
}
