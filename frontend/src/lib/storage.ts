import type { QuestionSet } from "./types";

const P = "trivia:";

function get<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(P + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function set(key: string, value: unknown) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(P + key);
    else localStorage.setItem(P + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked (private mode): the game still works, it just won't remember */
  }
}

export const store = {
  playerToken: (code: string) => get<string | null>(`player:${code.toUpperCase()}`, null),
  setPlayerToken: (code: string, token: string | null) => set(`player:${code.toUpperCase()}`, token),
  hostToken: (code: string) => get<string | null>(`host:${code.toUpperCase()}`, null),
  setHostToken: (code: string, token: string) => set(`host:${code.toUpperCase()}`, token),
  lastName: () => get<string>("name", ""),
  setLastName: (name: string) => set("name", name),
  lastAvatar: () => get<string>("avatar", ""),
  setLastAvatar: (a: string) => set("avatar", a),
  lastGame: () => get<{ code: string; at: number } | null>("lastHostGame", null),
  setLastGame: (code: string) => set("lastHostGame", { code, at: Date.now() }),
  hostPrefs: () => get<Record<string, unknown>>("hostPrefs", {}),
  setHostPrefs: (p: Record<string, unknown>) => set("hostPrefs", p),
  presenter: () => get<boolean>("presenter", false),
  setPresenter: (v: boolean) => set("presenter", v),
  muted: () => get<boolean>("muted", false),
  setMuted: (m: boolean) => set("muted", m),

  sets: (): QuestionSet[] => get<QuestionSet[]>("sets", []),
  saveSet(s: QuestionSet) {
    const all = store.sets().filter((x) => x.id !== s.id);
    all.unshift({ ...s, builtIn: false, updated: Date.now() });
    set("sets", all);
  },
  deleteSet(id: string) {
    set("sets", store.sets().filter((x) => x.id !== id));
  },
};

export function uid(prefix = "") {
  return prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}
