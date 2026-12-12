// Dependency-free SVG bar chart (grouped). Values are plotted in major units for scale only; exact figures live in the table.
type Series = { key: string; label: string; color: string };
export function BarChart({ rows, xKey, series, minor = false }: { rows: Record<string, any>[]; xKey: string; series: Series[]; minor?: boolean }) {
  if (!rows.length) return null;
  const W = 720, H = 220, P = { l: 48, r: 8, t: 12, b: 36 };
  const val = (r: Record<string, any>, k: string) => Math.max(0, Number(r[k] ?? 0) / (minor ? 100 : 1));
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => val(r, s.key))));
  const gw = (W - P.l - P.r) / rows.length, bw = Math.max(2, Math.min(28, (gw * 0.8) / series.length));
  const y = (v: number) => P.t + (H - P.t - P.b) * (1 - v / max);
  const step = Math.ceil(rows.length / 12);
  return (
    <figure className="rounded-xl bg-white p-3 shadow-sm">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Chart" className="w-full">
        {[0, 0.5, 1].map((t) => <g key={t}><line x1={P.l} x2={W - P.r} y1={y(max * t)} y2={y(max * t)} stroke="#e2e8f0" /><text x={P.l - 6} y={y(max * t) + 4} fontSize="10" textAnchor="end" fill="#64748b">{Math.round(max * t).toLocaleString()}</text></g>)}
        {rows.map((r, i) => (
          <g key={i} transform={`translate(${P.l + i * gw + (gw - bw * series.length) / 2},0)`}>
            {series.map((s, si) => <rect key={s.key} x={si * bw} y={y(val(r, s.key))} width={bw - 1} height={H - P.b - y(val(r, s.key))} rx="2" fill={s.color}><title>{`${r[xKey]} · ${s.label}: ${val(r, s.key).toLocaleString()}`}</title></rect>)}
            {i % step === 0 && <text x={(bw * series.length) / 2} y={H - 18} fontSize="10" textAnchor="middle" fill="#64748b">{String(r[xKey]).slice(-10, 40)}</text>}
          </g>))}
      </svg>
      <figcaption className="flex gap-4 text-xs text-slate-600">{series.map((s) => <span key={s.key}><i className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}</figcaption>
    </figure>
  );
}
