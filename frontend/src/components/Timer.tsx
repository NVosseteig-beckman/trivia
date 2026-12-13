import { PauseFilled } from "@fluentui/react-icons";

export function TimerRing({ remaining, total, paused, size = 120 }: {
  remaining: number;
  total: number;
  paused?: boolean;
  size?: number;
}) {
  const secs = Math.ceil(remaining / 1000);
  const frac = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  const r = 44;
  const c = 2 * Math.PI * r;
  const urgent = secs <= 5 && !paused && remaining > 0;
  return (
    <div className={`timer-ring ${urgent ? "urgent" : ""} ${paused ? "paused" : ""}`} style={{ width: size, height: size }}
      role="timer" aria-label={`${secs} seconds left`}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} className="track" />
        <circle cx="50" cy="50" r={r} className="bar" strokeDasharray={c} strokeDashoffset={c * (1 - frac)}
          transform="rotate(-90 50 50)" />
      </svg>
      <span className="timer-num" style={{ fontSize: size * 0.36 }}>
        {paused ? <PauseFilled /> : secs}
      </span>
    </div>
  );
}

export function TimerBar({ remaining, total, paused }: { remaining: number; total: number; paused?: boolean }) {
  const frac = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  const secs = Math.ceil(remaining / 1000);
  return (
    <div className={`timer-bar ${secs <= 5 && !paused ? "urgent" : ""}`}>
      <div className="timer-bar-fill" style={{ transform: `scaleX(${frac})` }} />
    </div>
  );
}

export function fmtClock(ms: number) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
