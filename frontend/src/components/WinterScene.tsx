import confetti from "canvas-confetti";
import { motion } from "motion/react";

/** True while a seasonal (winter) theme is on. */
export const isWinter = () => typeof document !== "undefined" && !!document.documentElement.dataset.theme;

const PALETTES: Record<string, string[]> = {
  candy: ["#D62839", "#FFFFFF", "#1B8653", "#F2545B", "#23A064"],
  frost: ["#FFFFFF", "#BFE3FF", "#7FB7E8", "#2777BF", "#D9E8F5"],
  lodge: ["#A4243B", "#C9A227", "#256B51", "#F3D77A", "#FFF9F0"],
  alpine: ["#A4243B", "#FFFFFF", "#256B51", "#BFE3FF", "#7FB7E8"],
};
const RAINBOW = ["#BC7CF1", "#4E86F1", "#0ED9F1", "#12F170", "#EBF15C", "#F76D4C"]; // the BCLS "rainbow"

let flake: confetti.Shape | null = null;
function snowflakeShape() {
  // a six-pointed flake drawn as one path (no emoji)
  flake ??= confetti.shapeFromPath({
    path: "M10 0h1v8l5-4 .7.7-5.7 4.6v1.4l5.7 4.6-.7.7-5-4v8h-1v-8l-5 4-.7-.7 5.7-4.6V9.3L3.3 4.7 4 4l5 4V0zM0 10h21v1H0z",
  });
  return flake;
}

/** Celebration confetti: the brand rainbow normally, theme colors and snowflakes in winter. */
export function celebrate(opts: confetti.Options) {
  const theme = document.documentElement.dataset.theme;
  if (!theme) return confetti({ colors: RAINBOW, ...opts });
  const colors = PALETTES[theme] ?? PALETTES.candy;
  confetti({ colors, ...opts, particleCount: Math.ceil((opts.particleCount ?? 50) * 0.6) });
  if (document.documentElement.dataset.snow === "off") return;
  confetti({ colors: ["#FFFFFF", "#DCEBF7"], shapes: [snowflakeShape()], scalar: 1.6, ...opts,
    particleCount: Math.ceil((opts.particleCount ?? 50) * 0.4), gravity: 0.6, drift: 0.4 });
}

function Tree({ x, h, delay, lights }: { x: number; h: number; delay: number; lights: [number, number][] }) {
  const w = h * 0.62;
  const tiers = [0, 0.28, 0.52].map((t, i) => {
    const top = t * h, bottom = top + h * (0.42 + i * 0.04), half = w * (0.55 + i * 0.22) / 2;
    return `M${x} ${top + h * 0.06} L${x + half} ${bottom} L${x - half} ${bottom} Z`;
  });
  return (
    <motion.g initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, type: "spring", stiffness: 120, damping: 14 }}>
      <rect x={x - h * 0.05} y={h * 0.94} width={h * 0.1} height={h * 0.12} rx={2} className="ws-trunk" />
      {tiers.map((d, i) => <path key={i} d={d} className={`ws-tree ws-tree-${i}`} />)}
      {/* snow on the branch tips */}
      {tiers.map((_, i) => {
        const top = [0, 0.28, 0.52][i] * h, bottom = top + h * (0.42 + i * 0.04), half = w * (0.55 + i * 0.22) / 2;
        return <path key={`s${i}`} d={`M${x - half} ${bottom} q${half / 2} -${h * 0.05} ${half} 0 q${half / 2} -${h * 0.05} ${half} 0`} className="ws-snowline" />;
      })}
      {lights.map(([dx, dy], i) => (
        <circle key={i} cx={x + dx * w * 0.5} cy={dy * h} r={Math.max(2.5, h * 0.028)} className={`ws-light ws-light-${i % 3}`}
          style={{ animationDelay: `${(i * 0.37) % 1.6}s` }} />
      ))}
      <path className="ws-star" transform={`translate(${x} ${h * 0.04}) scale(${h / 220})`}
        d="M0 -14 L4 -4 L15 -4 L6 3 L9 14 L0 7 L-9 14 L-6 3 L-15 -4 L-4 -4 Z" />
    </motion.g>
  );
}

const LIGHTS: [number, number][] = [[-0.25, 0.3], [0.3, 0.42], [-0.45, 0.6], [0.1, 0.66], [0.55, 0.78], [-0.15, 0.86], [-0.7, 0.92]];

/** Snowy ground with Christmas trees either side, for the celebration screens. Purely decorative. */
export function WinterScene({ variant = "display" }: { variant?: "display" | "phone" }) {
  if (!isWinter()) return null;
  const H = variant === "display" ? 300 : 150;
  const W = variant === "display" ? 1920 : 400;
  const left = variant === "display"
    ? [{ x: 80, h: 260, d: 0.2 }, { x: 205, h: 180, d: 0.35 }, { x: 292, h: 120, d: 0.5 }]
    : [{ x: 34, h: 120, d: 0.2 }, { x: 88, h: 84, d: 0.35 }];
  const right = left.map((t) => ({ ...t, x: W - t.x, d: t.d + 0.1 }));
  return (
    <svg className={`winter-scene ws-${variant}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax meet" aria-hidden>
      <g transform={`translate(0 ${H - (variant === "display" ? 290 : 140)})`}>
        {[...left, ...right].sort((a, b) => b.h - a.h).map((t, i) => (
          <g key={i} transform={`translate(0 ${(variant === "display" ? 290 : 140) - t.h * 1.06 - 6})`}>
            <Tree x={t.x} h={t.h} delay={t.d} lights={LIGHTS} />
          </g>
        ))}
      </g>
      <path className="ws-ground" d={`M0 ${H - 18} Q${W * 0.15} ${H - 34} ${W * 0.3} ${H - 20} T${W * 0.6} ${H - 22} T${W} ${H - 26} V${H} H0 Z`} />
    </svg>
  );
}
