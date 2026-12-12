import { useMemo, useState } from "react";

/** Dependency-free SVG charts. Values are plain numbers for drawing only; labels are supplied by the caller (exact money formatting stays in the caller). */
export function AreaChart({ data, height = 200, format }: { data: { label: string; value: number }[]; height?: number; format?: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null); const W = 640, H = height, P = { l: 8, r: 8, t: 12, b: 24 };
  const max = Math.max(1, ...data.map((d) => d.value)), x = (i: number) => P.l + (data.length < 2 ? (W - P.l - P.r) / 2 : (i * (W - P.l - P.r)) / (data.length - 1)), y = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" "), area = data.length ? `${line} L${x(data.length - 1)},${H - P.b} L${x(0)},${H - P.b} Z` : "";
  const step = Math.ceil(data.length / 6);
  return <div className="relative"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Trend chart" className="h-auto w-full" onMouseLeave={() => setHover(null)}>
    <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2f5fe0" stopOpacity=".28" /><stop offset="1" stopColor="#2f5fe0" stopOpacity="0" /></linearGradient></defs>
    {[0, .5, 1].map((t) => <line key={t} x1={P.l} x2={W - P.r} y1={y(max * t)} y2={y(max * t)} stroke="#e3e8f2" strokeDasharray="3 4" />)}
    {area && <path d={area} fill="url(#ag)" />}{line && <path d={line} fill="none" stroke="#1d4ed8" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
    {data.map((d, i) => <g key={i}><rect x={x(i) - 14} y={0} width={28} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />{(hover === i || data.length === 1) && <circle cx={x(i)} cy={y(d.value)} r="4.5" fill="#fff" stroke="#1d4ed8" strokeWidth="2.5" />}{i % step === 0 && <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="#64748b">{d.label}</text>}</g>)}</svg>
    {hover !== null && data[hover] && <div className="pointer-events-none absolute -top-1 rounded-lg bg-[#06284d] px-2.5 py-1.5 text-xs text-white shadow-lg" style={{ left: `${(x(hover) / W) * 100}%`, transform: "translateX(-50%)" }}><b>{format ? format(data[hover].value) : data[hover].value}</b> · {data[hover].label}</div>}</div>;
}
export function BarsChart({ data, height = 200, format }: { data: { label: string; value: number }[]; height?: number; format?: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value)); const [h, setH] = useState<number | null>(null);
  return <div className="relative"><div className="flex items-end gap-1.5" style={{ height }} role="img" aria-label="Bar chart">{data.map((d, i) => <div key={i} className="group flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setH(i)} onMouseLeave={() => setH(null)}><div className="w-full rounded-t-md bg-brand-500/85 transition-all group-hover:bg-brand-600" style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value ? 3 : 0 }} /></div>)}</div>
    <div className="mt-1 flex gap-1.5 text-[10px] text-muted">{data.map((d, i) => <span key={i} className="flex-1 truncate text-center">{i % Math.ceil(data.length / 8) === 0 ? d.label : ""}</span>)}</div>
    {h !== null && <div className="pointer-events-none absolute -top-2 rounded-lg bg-[#06284d] px-2.5 py-1.5 text-xs text-white shadow-lg" style={{ left: `${((h + .5) / data.length) * 100}%`, transform: "translateX(-50%)" }}><b>{format ? format(data[h].value) : data[h].value}</b> · {data[h].label}</div>}</div>;
}
const PALETTE = ["#1d4ed8", "#0ea5e9", "#059669", "#d97706", "#dc2626", "#7c3aed", "#64748b"];
export function Donut({ data, size = 150, centre }: { data: { label: string; value: number }[]; size?: number; centre?: string }) {
  const total = data.reduce((a, d) => a + d.value, 0), r = 52, c = 2 * Math.PI * r;
  const arcs = useMemo(() => { let acc = 0; return data.map((d, i) => { const len = total ? (d.value / total) * c : 0, o = { ...d, len, off: -acc, color: PALETTE[i % PALETTE.length] }; acc += len; return o; }); }, [data, total]);
  return <div className="flex flex-wrap items-center gap-5"><svg width={size} height={size} viewBox="0 0 140 140" role="img" aria-label="Distribution chart"><circle cx="70" cy="70" r={r} fill="none" stroke="#eef2f8" strokeWidth="18" />
    {arcs.map((a, i) => a.len > 0 && <circle key={i} cx="70" cy="70" r={r} fill="none" stroke={a.color} strokeWidth="18" strokeDasharray={`${a.len} ${c - a.len}`} strokeDashoffset={a.off} transform="rotate(-90 70 70)" />)}
    <text x="70" y="68" textAnchor="middle" className="fill-ink" fontSize="22" fontWeight="700">{centre ?? total}</text><text x="70" y="84" textAnchor="middle" fontSize="10" fill="#64748b">total</text></svg>
    <ul className="grid gap-1.5 text-sm">{arcs.map((a, i) => <li key={i} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />{a.label}<b className="ml-auto pl-4 text-ink">{a.value}</b></li>)}</ul></div>;
}
