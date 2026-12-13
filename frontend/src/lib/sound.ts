import { store } from "./storage";

/** Tiny synthesized sound effects (no audio files). Off with one toggle, as the ID guide asks for optional sounds. */
let ctx: AudioContext | null = null;
let muted = store.muted();
const listeners = new Set<() => void>();

function audio(): AudioContext | null {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", gain = 0.15) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

export const sfx = {
  join: () => { tone(660, 0, 0.12, "triangle", 0.12); tone(990, 0.07, 0.16, "triangle", 0.1); },
  tick: () => tone(1200, 0, 0.05, "square", 0.04),
  start: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.08, 0.18, "triangle", 0.12)),
  allIn: () => { tone(880, 0, 0.1, "sine", 0.12); tone(1320, 0.1, 0.2, "sine", 0.1); },
  timeUp: () => { tone(392, 0, 0.25, "sawtooth", 0.06); tone(262, 0.18, 0.4, "sawtooth", 0.06); },
  reveal: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.06, 0.3, "sine", 0.1)),
  fanfare: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, i * 0.13, i === 5 ? 0.8 : 0.2, "triangle", 0.13)),
  isMuted: () => muted,
  unlocked: () => !!ctx && ctx.state === "running",
  unlock: () => { audio(); listeners.forEach((l) => l()); },
  setMuted(m: boolean) {
    muted = m;
    store.setMuted(m);
    if (!m) audio();
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
