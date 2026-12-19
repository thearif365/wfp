import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * Small charts for the Dashboard home page, in plain SVG with the theme's colours (--chart, --border, --muted).
 * One series per chart (so no legend: the card title names it). Columns for amounts per day, a line for a running balance.
 * Hover, or focus the chart and use the arrow keys, to read a day; the card's Table button shows every value.
 */
export interface ChartPoint { label: string; value: number; extra?: string }

const H = 190;
const PAD = { top: 14, right: 14, bottom: 24, left: 52 };

/** Clean axis steps: 0, 1,000, 2,000 … (or 10K, 20K … from 10,000 up). */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const lo = Math.min(0, min), hi = Math.max(0, max);
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.999; v += step) { out.push(Math.round(v * 1e6) / 1e6); if (v >= hi) break; }
  return out;
}

export const compact = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `${+(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${+(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
  return n.toLocaleString('en-US');
};

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(560);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { if (e && e.contentRect.width > 0) setW(Math.round(e.contentRect.width)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Columns (kind "columns") or a line with a light wash (kind "line"); `format` writes a value in full for the readout. */
export function Chart({ kind, points, format, name }: { kind: 'columns' | 'line'; points: ChartPoint[]; format: (n: number) => string; name: string }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const n = points.length;
  const values = points.map((p) => p.value);
  const ticks = niceTicks(Math.min(...values, 0), Math.max(...values, 0));
  const y0 = ticks[0]!, y1 = ticks[ticks.length - 1]!;
  const plotW = Math.max(40, width - PAD.left - PAD.right), plotH = H - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, n);
  const x = (i: number) => PAD.left + band * i + band / 2;
  const y = (v: number) => PAD.top + plotH - ((v - y0) / (y1 - y0 || 1)) * plotH;
  const barW = Math.max(2, Math.min(24, band - 2));
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))));

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - PAD.left) / band);
    setActive(i >= 0 && i < n ? i : null);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setActive((a) => Math.min(n - 1, Math.max(0, (a ?? (e.key === 'ArrowRight' ? -1 : n)) + (e.key === 'ArrowRight' ? 1 : -1))));
    } else if (e.key === 'Escape') setActive(null);
  };

  const bar = (v: number, i: number) => {
    const top = y(Math.max(v, 0)), base = y(Math.min(v, 0)), h = Math.max(0, base - top);
    if (h < 0.5) return null;
    const r = Math.min(4, h, barW / 2), l = x(i) - barW / 2, w = barW;
    // 4px rounded data end, square at the baseline (upside down for a value below zero).
    const d = v >= 0
      ? `M${l},${base} V${top + r} Q${l},${top} ${l + r},${top} H${l + w - r} Q${l + w},${top} ${l + w},${top + r} V${base} Z`
      : `M${l},${top} V${base - r} Q${l},${base} ${l + r},${base} H${l + w - r} Q${l + w},${base} ${l + w},${base - r} V${top} Z`;
    return <path key={i} d={d} className={`chart-bar${active === i ? ' on' : ''}`} />;
  };
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ');
  const last = points[n - 1];
  const a = active !== null ? points[active] : null;

  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={H} role="img" aria-label={`${name}: ${n} days. Use the arrow keys to read each day, or open the table.`} tabIndex={0}
        onPointerMove={pick} onPointerLeave={() => setActive(null)} onKeyDown={onKey} onBlur={() => setActive(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} className={t === 0 ? 'chart-base' : 'chart-grid'} />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="chart-tick">{compact(t)}</text>
          </g>
        ))}
        {points.map((p, i) => (i % labelEvery === 0 || i === n - 1) && (n - 1 - i >= labelEvery / 2 || i === n - 1)
          ? <text key={i} x={x(i)} y={H - 6} textAnchor="middle" className="chart-tick">{p.label}</text> : null)}
        {kind === 'columns' && points.map((p, i) => bar(p.value, i))}
        {kind === 'line' && n > 0 && (
          <>
            <path d={`${line} L${x(n - 1)},${y(Math.max(y0, 0))} L${x(0)},${y(Math.max(y0, 0))} Z`} className="chart-wash" />
            <path d={line} className="chart-line" />
            {last && <circle cx={x(n - 1)} cy={y(last.value)} r={4} className="chart-dot" />}
          </>
        )}
        {a && active !== null && (
          kind === 'line'
            ? <><line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} className="chart-cross" /><circle cx={x(active)} cy={y(a.value)} r={4} className="chart-dot" /></>
            : null
        )}
      </svg>
      {a && active !== null && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(active), 70), width - 70), top: Math.max(0, y(Math.max(a.value, 0)) - 8) }} role="status">
          <strong>{format(a.value)}</strong>
          <span>{a.label}</span>
          {a.extra && <span>{a.extra}</span>}
        </div>
      )}
    </div>
  );
}
