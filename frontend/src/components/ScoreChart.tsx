import { useMemo, useState } from "react";
import { motion } from "motion/react";
import type { ScoreHistory } from "../lib/types";

/*
 * Everyone's running score, question by question: one line per player on one score axis.
 * The top five get the categorical palette (validated: CVD-safe; below 3:1 on white, so every colored line is also
 * named at its end in the text color, and there's a table view); everyone else is a thin gray context line.
 */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"];
const TOP = SERIES.length;

function niceTicks(min: number, max: number, count = 5) {
  const span = Math.max(1, max - min);
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

export function ScoreChart({ history, size = "md", interactive = true }: {
  history: ScoreHistory; size?: "md" | "lg"; interactive?: boolean;
}) {
  const W = 1000, H = size === "lg" ? 430 : 440;
  const pad = { l: 64, r: 210, t: 16, b: 44 };
  const steps = history.labels.length;
  const all = history.series;
  const top = all.slice(0, TOP);
  const rest = all.slice(TOP);
  const values = all.flatMap((s) => s.points);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const yMin = ticks[0], yMax = ticks[ticks.length - 1];
  const x = (i: number) => pad.l + (steps ? (i / steps) * (W - pad.l - pad.r) : 0);
  const y = (v: number) => pad.t + (1 - (v - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b);
  const path = (pts: number[]) => pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join("");

  // end labels for the colored lines, nudged apart so they never overlap
  const labels = useMemo(() => {
    const gap = size === "lg" ? 30 : 26;
    const items = top.map((s, i) => ({ s, i, y: y(s.points[s.points.length - 1]) })).sort((a, b) => a.y - b.y);
    for (let k = 1; k < items.length; k++) items[k].y = Math.max(items[k].y, items[k - 1].y + gap);
    const over = items.length ? items[items.length - 1].y - (H - pad.b) : 0;
    if (over > 0) items.forEach((it) => (it.y -= over));
    for (let k = items.length - 2; k >= 0; k--) items[k].y = Math.min(items[k].y, items[k + 1].y - gap);
    return items;
  }, [history, size]);

  // hover layer (host): crosshair on the nearest question + tooltip
  const [hover, setHover] = useState<number | null>(null);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * steps);
    setHover(i >= 0 && i <= steps ? i : null);
  };
  const every = Math.max(1, Math.ceil(steps / 15));
  const fs = size === "lg" ? 17 : 14;

  return (
    <div className={`score-chart sc-${size}`}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" onPointerMove={interactive ? onMove : undefined} onPointerLeave={() => setHover(null)}
        aria-label={`Scores after each of ${steps} questions. Leader: ${top[0]?.name ?? "nobody"} with ${top[0]?.points.at(-1) ?? 0} points.`}>
        {/* recessive grid and axes */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? "sc-zero" : "sc-grid"} />
            <text x={pad.l - 10} y={y(t)} dy="0.35em" textAnchor="end" className="sc-tick" fontSize={fs}>{t.toLocaleString()}</text>
          </g>
        ))}
        {Array.from({ length: steps + 1 }, (_, i) => i).filter((i) => i % every === 0 || i === steps).map((i) => (
          <text key={i} x={x(i)} y={H - pad.b + 24} textAnchor="middle" className="sc-tick" fontSize={fs}>{i === 0 ? "Start" : i}</text>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 4} textAnchor="middle" className="sc-axis" fontSize={fs - 1}>Question</text>

        {/* context: everyone outside the top five */}
        {rest.map((s) => <path key={s.id} d={path(s.points)} className="sc-rest" />)}
        {/* the top five, drawn on top, leader last */}
        {[...top].reverse().map((s) => {
          const i = top.indexOf(s);
          const end = s.points.length - 1;
          return (
            <g key={s.id}>
              <motion.path d={path(s.points)} className="sc-line" stroke={SERIES[i]}
                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.6, delay: 0.15 * (TOP - i), ease: "easeInOut" }} />
              <motion.circle cx={x(end)} cy={y(s.points[end])} r={size === "lg" ? 7 : 6} fill={SERIES[i]} className="sc-end"
                initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 1.6 + 0.15 * (TOP - i) }} />
            </g>
          );
        })}
        {/* direct labels at the line ends (text color; the colored marker carries identity) */}
        {labels.map(({ s, i, y: ly }) => (
          <motion.g key={s.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 1.7 + 0.15 * (TOP - i) }}>
            <path d={`M${x(steps) + 9} ${y(s.points[s.points.length - 1])} C${W - pad.r + 14} ${y(s.points[s.points.length - 1])} ${W - pad.r + 6} ${ly} ${W - pad.r + 20} ${ly}`}
              fill="none" stroke={SERIES[i]} strokeWidth={2} />
            <text x={W - pad.r + 26} y={ly} dy="0.35em" className="sc-label" fontSize={fs}>
              {s.avatar} {s.name.length > 13 ? s.name.slice(0, 12) + "…" : s.name} <tspan className="sc-label-score">{s.points.at(-1)!.toLocaleString()}</tspan>
            </text>
          </motion.g>
        ))}

        {interactive && hover !== null && (
          <g className="sc-hover">
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} />
            {top.map((s, i) => <circle key={s.id} cx={x(hover)} cy={y(s.points[hover])} r={6} fill={SERIES[i]} stroke="#fff" strokeWidth={2} />)}
          </g>
        )}
      </svg>
      {interactive && hover !== null && (
        <div className="sc-tooltip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{hover === 0 ? "Start" : `After Q${hover}${history.labels[hover - 1] && !/^Q\d+$/.test(history.labels[hover - 1]) ? ` · ${history.labels[hover - 1]}` : ""}`}</b>
          {[...top].map((s, i) => ({ s, i })).sort((a, b) => b.s.points[hover] - a.s.points[hover]).map(({ s, i }) => (
            <span key={s.id}><i style={{ background: SERIES[i] }} /> {s.name} <b>{s.points[hover].toLocaleString()}</b></span>
          ))}
        </div>
      )}
      {/* table view: the same data as text */}
      <details className="sc-table">
        <summary>Show as a table</summary>
        <div className="sc-table-scroll">
          <table>
            <thead><tr><th>Player</th>{history.labels.map((l, i) => <th key={i} title={l}>Q{i + 1}</th>)}</tr></thead>
            <tbody>
              {all.map((s) => (
                <tr key={s.id}><td>{s.avatar} {s.name}</td>{s.points.slice(1).map((v, i) => <td key={i}>{v.toLocaleString()}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
