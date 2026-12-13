import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AddRegular, ArrowLeftRegular, BoardRegular, EditRegular, ListRegular, PlayFilled, HistoryRegular, TrophyRegular } from "@fluentui/react-icons";
import { Wordmark } from "../components/Brand";
import { SettingsForm, Toggle } from "../components/Controls";
import { cleanSetForPlay, DEFAULT_SETTINGS, setProblems, TYPE_INFO } from "../lib/meta";
import { store } from "../lib/storage";
import type { QuestionSet, Settings } from "../lib/types";

export function useBuiltinSets() {
  const [sets, setSets] = useState<QuestionSet[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/sets")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))))
      .then(setSets)
      .catch(() => { setSets([]); setError("Couldn't load the built-in question sets."); });
  }, []);
  return { sets, error };
}

export function SetCard({ s, selected, onClick, actions }: {
  s: QuestionSet;
  selected?: boolean;
  onClick?: () => void;
  actions?: React.ReactNode;
}) {
  const counts = s.questions.reduce<Record<string, number>>((acc, q) => ((acc[q.type] = (acc[q.type] ?? 0) + 1), acc), {});
  const cats = [...new Set(s.questions.map((q) => q.category).filter(Boolean))];
  return (
    <div className={`set-card ${selected ? "selected" : ""} ${onClick ? "clickable" : ""}`} onClick={onClick}
      role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => { if (onClick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); } }}>
      <div className="set-card-top">
        <span className={`format-badge ${s.format === "board" ? "board" : ""}`}>
          {s.format === "board" ? <><BoardRegular /> Board</> : <><ListRegular /> Classic</>}
        </span>
        {!s.builtIn && <span className="chip chip-soft">My set</span>}
      </div>
      <h3>{s.title}</h3>
      {s.description && <p className="muted small">{s.description}</p>}
      {s.format === "board" && cats.length > 0 && (
        <div className="set-cats">{cats.slice(0, 6).map((c) => <span key={c} className="chip chip-soft">{c}</span>)}</div>
      )}
      <div className="set-card-foot">
        <span><b>{s.questions.length}</b> questions</span>
        <span className="muted small">{Object.entries(counts).map(([t, n]) => `${n} ${TYPE_INFO[t as keyof typeof TYPE_INFO].short}`).join(" · ")}</span>
      </div>
      {actions && <div className="set-card-actions" onClick={(e) => e.stopPropagation()}>{actions}</div>}
    </div>
  );
}

export function HostSetup() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { sets: builtin, error } = useBuiltinSets();
  const mine = useMemo(() => store.sets(), []);
  const all = useMemo(() => [...mine, ...(builtin ?? [])], [mine, builtin]);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("set"));
  const selected = all.find((s) => s.id === selectedId) ?? (builtin ? builtin[0] : undefined);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS, ...rememberedPrefs() });
  const [openDisplay, setOpenDisplay] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const last = store.lastGame();
  const [lastAlive, setLastAlive] = useState(false);

  useEffect(() => {
    if (!last || Date.now() - last.at > 6 * 3600e3) return;
    fetch(`/api/rooms/${last.code}`).then((r) => setLastAlive(r.ok)).catch(() => {});
  }, [last?.code]);

  useEffect(() => {
    if (selected) setSettings({ ...DEFAULT_SETTINGS, ...rememberedPrefs(), ...(selected.settings ?? {}) });
  }, [selected?.id]);

  const problems = selected ? setProblems(selected) : [];

  const create = async () => {
    if (!selected) return;
    setBusy(true);
    setErr("");
    // Open the window inside the click so popup blockers allow it; point it at the game once it exists.
    const win = openDisplay ? window.open("about:blank", "trivia-display") : null;
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ set: cleanSetForPlay(selected), settings }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail ?? "Couldn't create the game");
      const { tunables } = splitPrefs(settings);
      store.setHostPrefs(tunables);
      store.setHostToken(body.code, body.hostToken);
      store.setLastGame(body.code);
      if (win) win.location.href = `/display/${body.code}`;
      nav(`/host/${body.code}`);
    } catch (e) {
      win?.close();
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="page setup">
      <header className="topbar">
        <Link to="/" className="btn btn-ghost btn-icon" aria-label="Home"><ArrowLeftRegular /></Link>
        <Wordmark size="sm" />
        <span className="topbar-title">Host a game</span>
        <span className="spacer" />
        {lastAlive && last && <Link className="btn btn-ghost" to={`/host/${last.code}`}><HistoryRegular /> Back to game {last.code}</Link>}
        <Link className="btn btn-ghost" to="/history"><TrophyRegular /> Game history</Link>
        <Link className="btn btn-ghost" to="/designer"><EditRegular /> Question designer</Link>
      </header>
      <main className="setup-main">
        <section className="setup-sets">
          <h2>1. Pick your questions</h2>
          {error && <p className="form-error">{error}</p>}
          {!builtin && <div className="spinner" />}
          <div className="set-grid">
            {all.map((s) => (
              <SetCard key={s.id} s={s} selected={s.id === selected?.id} onClick={() => setSelectedId(s.id)} />
            ))}
            <Link to="/designer" className="set-card new-set"><AddRegular /> Design your own set</Link>
          </div>
        </section>
        <aside className="setup-side card">
          <h2>2. Game options</h2>
          {selected && (
            <p className="muted small">
              <b>{selected.title}</b> · {selected.questions.length} questions ·{" "}
              {selected.format === "board" ? "category board: tiles are picked one at a time" : "played in order"}
            </p>
          )}
          <SettingsForm value={settings} onChange={setSettings} format={selected?.format ?? "sequence"} />
          <Toggle checked={openDisplay} onChange={setOpenDisplay} label="Open the big-screen display in a new window"
            help="Drag it to the projector and press F for full screen" />
          {problems.length > 0 && <p className="form-error">This set needs fixing first: {problems[0]}</p>}
          {err && <p className="form-error">{err}</p>}
          <button className="btn btn-primary btn-xl" disabled={!selected || busy || problems.length > 0} onClick={create}>
            <PlayFilled /> Open the lobby
          </button>
        </aside>
      </main>
    </div>
  );
}

/** Remember the host's room-level preferences, but not scoring/timing values, which sets may define themselves. */
const REMEMBERED: (keyof Settings)[] = ["showResponsesOnDisplay", "showQuestionOnPhones", "allowLateJoin", "autoReveal"];
/** Saved host preferences, limited to the ones we still remember (older saves may hold options whose default changed). */
const rememberedPrefs = () => Object.fromEntries(Object.entries(store.hostPrefs()).filter(([k]) => (REMEMBERED as string[]).includes(k))) as Partial<Settings>;
function splitPrefs(s: Settings) {
  return { tunables: Object.fromEntries(REMEMBERED.map((k) => [k, s[k]])) };
}
