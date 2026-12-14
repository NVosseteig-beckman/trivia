import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AddRegular, ArrowLeftRegular, BoardRegular, DocumentTextRegular, EditRegular, ListRegular, PlayFilled, HistoryRegular, TrophyRegular, SettingsRegular } from "@fluentui/react-icons";
import { Wordmark } from "../components/Brand";
import { AnswerKey } from "../components/AnswerKey";
import { SettingsForm, Toggle } from "../components/Controls";
import { cleanSetForPlay, DEFAULT_SETTINGS, setProblems, TYPE_INFO } from "../lib/meta";
import { store } from "../lib/storage";
import { isHandheld } from "../lib/device";
import { setLook } from "../lib/theme";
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
  const [showKey, setShowKey] = useState(false);
  const selected = all.find((s) => s.id === selectedId) ?? (builtin ? builtin[0] : undefined);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS, ...rememberedPrefs() });
  // A phone can't drive the projector in a second window: it gets instructions in the game instead.
  const handheld = useMemo(isHandheld, []);
  const [openDisplay, setOpenDisplay] = useState(!handheld);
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

  // The holiday switches preview right here, before the game exists.
  useEffect(() => setLook({ holiday: settings.holidayTheme, snow: settings.snowfall }), [settings.holidayTheme, settings.snowfall]);

  const problems = selected ? setProblems(selected) : [];

  const create = async () => {
    if (!selected) return;
    setBusy(true);
    setErr("");
    // Open the window inside the click so popup blockers allow it; point it at the game once it exists.
    const win = openDisplay && !handheld ? window.open("about:blank", "trivia-display") : null;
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
      nav(`/host/${body.code}`, { state: { bigScreenHelp: handheld } });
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
        <Link className="btn btn-ghost" to="/history" aria-label="Game history"><TrophyRegular /> <span className="tb-label">Game history</span></Link>
        <Link className="btn btn-ghost" to="/designer" aria-label="Question designer"><EditRegular /> <span className="tb-label">Question designer</span></Link>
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
        <aside className="setup-side card" id="game-options">
          <div className="setup-side-scroll">
          <h2>2. Game options</h2>
          {selected && (
            <p className="muted small">
              <b>{selected.title}</b> · {selected.questions.length} questions ·{" "}
              {selected.format === "board" ? "category board: tiles are picked one at a time" : "played in order"}
              {" · "}<button type="button" className="link-btn" onClick={() => setShowKey(true)}><DocumentTextRegular /> Answer key</button>
            </p>
          )}
          {showKey && selected && <AnswerKey set={selected} onClose={() => setShowKey(false)} />}
          <SettingsForm value={settings} onChange={setSettings} format={selected?.format ?? "sequence"} />
          {handheld ? (
            <p className="muted small">You're on a phone, so it'll be your remote control. Once the lobby is open we'll show
              you how to put the game on the projector.</p>
          ) : (
            <Toggle checked={openDisplay} onChange={setOpenDisplay} label="Open the big-screen display in a new window"
              help="Drag it to the projector and press F for full screen" />
          )}
          {problems.length > 0 && <p className="form-error">This set needs fixing first: {problems[0]}</p>}
          {err && <p className="form-error">{err}</p>}
          </div>
          <button className="btn btn-primary btn-xl setup-side-go" disabled={!selected || busy || problems.length > 0} onClick={create}>
            <PlayFilled /> Open the lobby
          </button>
        </aside>
      </main>
      <div className="setup-go">
        <div className="setup-go-text">
          <span className="muted small">Ready to play</span>
          <b>{selected?.title ?? "Pick a set"}</b>
        </div>
        <a className="btn btn-ghost btn-icon" href="#game-options" aria-label="Game options"
          onClick={(e) => { e.preventDefault(); document.getElementById("game-options")?.scrollIntoView({ behavior: "smooth" }); }}>
          <SettingsRegular />
        </a>
        <button className="btn btn-primary btn-lg" disabled={!selected || busy || problems.length > 0} onClick={create}>
          <PlayFilled /> <span className="setup-go-label">Open lobby</span>
        </button>
      </div>
    </div>
  );
}

/** Remember the host's room-level preferences, but not scoring/timing values, which sets may define themselves. */
const REMEMBERED: (keyof Settings)[] = ["showResponsesOnDisplay", "showQuestionOnPhones", "allowLateJoin", "autoReveal", "holidayTheme", "snowfall"];
/** Saved host preferences, limited to the ones we still remember (older saves may hold options whose default changed). */
const rememberedPrefs = () => Object.fromEntries(Object.entries(store.hostPrefs()).filter(([k]) => (REMEMBERED as string[]).includes(k))) as Partial<Settings>;
function splitPrefs(s: Settings) {
  return { tunables: Object.fromEntries(REMEMBERED.map((k) => [k, s[k]])) };
}
