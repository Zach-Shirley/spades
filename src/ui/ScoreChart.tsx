/** Running score after each hand, one line per side, with the target as a dashed line. */
export interface ScoreSeries {
  label: string;
  /** Total after each finished hand (the chart adds the 0 start). */
  totals: number[];
  you?: boolean;
  /** Line colour; defaults to gold, blue, pink in order. */
  color?: string;
}

const COLORS = ["var(--gold)", "#8fb4ff", "#e98bd0"];

export function ScoreChart({ series, target, floor }: { series: ScoreSeries[]; target: number; floor?: number }) {
  const hands = series[0]?.totals.length ?? 0;
  if (hands === 0) return null;
  // A narrower drawing on phones keeps the labels readable once it's scaled to fit.
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;
  const W = narrow ? 340 : 560;
  const H = narrow ? 170 : 180;
  const pad = { l: 40, r: 14, t: 12, b: 24 };
  const all = series.flatMap((s) => s.totals);
  const top = Math.max(target, ...all);
  const low = Math.min(0, floor ?? 0, ...all);
  const x = (i: number) => pad.l + (i / Math.max(1, hands)) * (W - pad.l - pad.r);
  const step = niceStep((top - low) / 4);
  // Round a negative floor down to a whole step so the lowest scores get a labelled line.
  const bottom = Math.floor(low / step) * step;
  const y = (v: number) => pad.t + ((top - v) / Math.max(1, top - bottom)) * (H - pad.t - pad.b);
  const ticks: number[] = [];
  for (let v = Math.ceil(bottom / step) * step; v <= top; v += step) ticks.push(v);
  const maxTicks = narrow ? 6 : 12;
  const handTicks = hands <= maxTicks ? Array.from({ length: hands }, (_, i) => i + 1) : Array.from({ length: hands }, (_, i) => i + 1).filter((h) => h % Math.ceil(hands / maxTicks) === 0);
  return (
    <figure className="score-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Running score: ${series.map((s) => `${s.label} ${s.totals[hands - 1]}`).join(", ")}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? "chart-zero" : "chart-grid"} />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="chart-label">{v}</text>
          </g>
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} className="chart-target" />
        <text x={W - pad.r} y={y(target) - 4} textAnchor="end" className="chart-label chart-target-label">{target} wins</text>
        {handTicks.map((h) => (
          <text key={h} x={x(h)} y={H - 6} textAnchor="middle" className="chart-label">{h}</text>
        ))}
        {series.map((s, i) => {
          const pts = [0, ...s.totals].map((v, j) => `${x(j).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
          const last = s.totals[hands - 1];
          return (
            <g key={s.label} style={{ color: s.color ?? COLORS[i % COLORS.length] }}>
              <polyline points={pts} className={`chart-line ${s.you ? "is-you" : ""}`} />
              {s.totals.map((v, j) => (
                <circle key={j} cx={x(j + 1)} cy={y(v)} r={s.you ? 3.2 : 2.6} className="chart-dot" />
              ))}
              <title>{`${s.label}: ${last}`}</title>
            </g>
          );
        })}
      </svg>
      <figcaption className="chart-legend">
        {series.map((s, i) => (
          <span key={s.label} style={{ color: s.color ?? COLORS[i % COLORS.length] }}>
            <i aria-hidden="true" /> <b>{s.label}</b> {s.totals[hands - 1]}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

function niceStep(raw: number) {
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}
