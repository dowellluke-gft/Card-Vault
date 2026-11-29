import { useMemo, useRef, useState } from 'react';
import { dateLabel, money, moneyShort } from '../lib/format';

export interface Series {
  name: string;
  color: string;
  dashed?: boolean;
  /** Draw as steps (value holds until the next point), e.g. cumulative spending. */
  step?: boolean;
  points: { at: number; value: number }[];
}

/** Line chart of value over time: one $ axis, hover crosshair + tooltip, legend, table view. */
export function ValueChart({ series, height = 240 }: { series: Series[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const ref = useRef<SVGSVGElement>(null);
  const W = 1000;
  const H = height;
  const pad = { l: 64, r: 16, t: 12, b: 26 };

  const days = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p.at)))].sort((a, b) => a - b), [series]);
  if (days.length < 2) {
    return (
      <p className="muted small" style={{ margin: '6px 0' }}>
        The chart fills in as you refresh prices on different days — one point per day. {days.length === 1 && 'First snapshot saved today.'}
      </p>
    );
  }
  const allVals = series.flatMap((s) => s.points.map((p) => p.value));
  const step = niceStep(Math.max(1, ...allVals) / 4);
  const maxV = Math.ceil((Math.max(1, ...allVals) * 1.05) / step) * step;
  const x = (t: number) => pad.l + ((t - days[0]) / (days[days.length - 1] - days[0])) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / maxV) * (H - pad.t - pad.b);
  const ticks = Array.from({ length: Math.round(maxV / step) + 1 }, (_, i) => i * step);
  const xTicks = days.length <= 6 ? days : [0, 0.33, 0.66, 1].map((f) => days[Math.round(f * (days.length - 1))]);

  const valueAt = (s: Series, day: number) => {
    let v: number | undefined;
    for (const p of s.points) if (p.at <= day) v = p.value;
    return v;
  };

  const onMove = (e: React.PointerEvent) => {
    const svg = ref.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    days.forEach((d, i) => {
      if (Math.abs(x(d) - px) < Math.abs(x(days[best]) - px)) best = i;
    });
    setHover(best);
  };

  return (
    <div className="chart">
      <div className="row small" style={{ marginBottom: 6 }}>
        {series.length > 1 &&
          series.map((s) => (
            <span key={s.name} className="legend-item">
              <svg width="18" height="8" aria-hidden><line x1="1" y1="4" x2="17" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 3' : undefined} strokeLinecap="round" /></svg>
              {s.name}
            </span>
          ))}
        <div className="spacer" />
        <button className="btn small ghost" onClick={() => setAsTable(!asTable)}>{asTable ? 'Show chart' : 'Show as table'}</button>
      </div>
      {asTable ? (
        <div style={{ maxHeight: 220, overflow: 'auto' }}>
          <table className="table">
            <thead><tr><th>Date</th>{series.map((s) => <th key={s.name} className="num">{s.name}</th>)}</tr></thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d}><td>{dateLabel(d)}</td>{series.map((s) => <td key={s.name} className="num">{money(valueAt(s, d))}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <svg ref={ref} viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Collection value over time" onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ display: 'block', touchAction: 'pan-y' }}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#ebe8e1" />
                <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#7b8496">{step >= 1 ? '$' + Math.round(t).toLocaleString() : moneyShort(t)}</text>
              </g>
            ))}
            {xTicks.map((d, i) => (
              <text key={d} x={x(d)} y={H - 6} textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'} fontSize="11" fill="#7b8496">{new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</text>
            ))}
            {series.map((s) => {
              const pts = s.points.filter((p) => p.at >= days[0]);
              if (!pts.length) return null;
              const d = pts
                .map((p, i) => {
                  const X = x(p.at).toFixed(1), Y = y(p.value).toFixed(1);
                  if (!i) return `M${X},${Y}`;
                  return s.step ? `H${X} V${Y}` : `L${X},${Y}`;
                })
                .join(' ');
              return <path key={s.name} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? '5 4' : undefined} />;
            })}
            {hover != null && (
              <g>
                <line x1={x(days[hover])} x2={x(days[hover])} y1={pad.t} y2={H - pad.b} stroke="#9aa1af" strokeDasharray="3 3" />
                {series.map((s) => {
                  const v = valueAt(s, days[hover]);
                  return v == null ? null : <circle key={s.name} cx={x(days[hover])} cy={y(v)} r={4.5} fill={s.color} stroke="#fff" strokeWidth={2} />;
                })}
              </g>
            )}
          </svg>
          {hover != null && (
            <div className="tooltip" style={{ left: `${Math.min(82, Math.max(18, (x(days[hover]) / W) * 100))}%` }}>
              <b>{dateLabel(days[hover])}</b>
              {series.map((s) => (
                <div key={s.name} className="row" style={{ gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color, display: 'inline-block' }} />
                  {s.name}: <b>{money(valueAt(s, days[hover]))}</b>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function niceStep(raw: number) {
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}
