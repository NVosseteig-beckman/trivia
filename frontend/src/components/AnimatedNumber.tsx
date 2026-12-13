import { useEffect, useRef, useState } from "react";

const reduceMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * A number that counts smoothly to its new value whenever it changes (percentages, counts, scores).
 * `fromZero` also counts up on first appearance, for reveal moments; otherwise the first value shows as-is.
 */
export function Num({ value, duration = 650, fromZero = false, format = (n: number) => n.toLocaleString(), className }: {
  value: number;
  duration?: number;
  fromZero?: boolean;
  format?: (n: number) => string;
  className?: string;
}) {
  const [shown, setShown] = useState(fromZero && !reduceMotion() ? 0 : value);
  const shownRef = useRef(shown);
  const [bump, setBump] = useState(0);
  useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    if (reduceMotion()) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    setBump((b) => b + 1);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const n = Math.round(from + (value - from) * easeOut(t));
      shownRef.current = n;
      setShown(n);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  // Re-keying restarts a short CSS "tick" so a change is visible even when the digits barely move.
  return <span key={bump} className={`num ${bump ? "num-tick" : ""} ${className ?? ""}`}>{format(shown)}</span>;
}
