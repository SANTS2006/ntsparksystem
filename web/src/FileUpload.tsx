import { useRef, useState } from "react";
import { uploadFile } from "./api";

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";
/** Reusable uploader: client-side size/type pre-check (the server re-validates by content), progress bar, error state. */
export function FileUpload<T = { id: string }>({ path, fields, maxMb, accept = ACCEPT, label = "Attach file", onDone }: { path: string; fields?: Record<string, string>; maxMb: number; accept?: string; label?: string; onDone: (r: T, f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null); const [pct, setPct] = useState<number | null>(null); const [err, setErr] = useState(""); const [name, setName] = useState("");
  const pick = async (f?: File) => {
    if (!f) return; setErr("");
    if (f.size > maxMb * 1024 * 1024) return setErr(`File is too large (max ${maxMb} MB).`);
    if (!accept.split(",").includes(f.type)) return setErr("Only JPG, PNG, WebP or PDF files are allowed.");
    setPct(0);
    try { const r = await uploadFile<T>(path, f, fields, setPct); setName(f.name); onDone(r, f); } catch (e: any) { setErr(e.message); } finally { setPct(null); if (ref.current) ref.current.value = ""; }
  };
  return (
    <div className="grid gap-1 text-sm"><label className="font-medium">{label}</label>
      <input ref={ref} type="file" accept={accept} disabled={pct !== null} onChange={(e) => pick(e.target.files?.[0])} className="rounded border p-1.5 file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1" />
      {pct !== null && <div role="progressbar" aria-valuenow={pct} className="h-2 overflow-hidden rounded bg-slate-200"><div className="h-full bg-[#1d4ed8] transition-all" style={{ width: `${pct}%` }} /></div>}
      {name && pct === null && !err && <p className="text-green-700">Attached: {name}</p>}{err && <p role="alert" className="text-danger">{err}</p>}</div>);
}
