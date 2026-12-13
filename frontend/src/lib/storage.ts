import type { GameSummary, QuestionSet } from "./types";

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

  /** Results of every game hosted in this browser, newest first. */
  history: (): GameSummary[] => get<GameSummary[]>("history", []),
  saveGame(summary: GameSummary) {
    let all = [summary, ...store.history().filter((g) => g.id !== summary.id)].slice(0, 100);
    // Browsers allow ~5 MB here: if it's full, drop the oldest games until it fits.
    while (all.length) {
      try {
        localStorage.setItem(P + "history", JSON.stringify(all));
        return true;
      } catch {
        if (all.length === 1) return false;
        all = all.slice(0, -1);
      }
    }
    return false;
  },
  deleteGame(id: string) {
    set("history", store.history().filter((g) => g.id !== id));
  },
  importGames(games: GameSummary[]) {
    const byId = new Map(store.history().map((g) => [g.id, g]));
    for (const g of games) if (g && g.id && Array.isArray(g.players)) byId.set(g.id, g);
    const all = [...byId.values()].sort((a, b) => b.endedAt - a.endedAt);
    set("history", all);
    return all.length;
  },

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
