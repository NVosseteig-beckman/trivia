import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import {
  AddRegular, ArrowDownloadRegular, ArrowRepeatAllRegular, CheckmarkCircleFilled, CircleRegular, CopyRegular,
  DismissCircleFilled, DismissRegular, EyeOffRegular, EyeRegular, LinkRegular, NextRegular, PauseRegular, PeopleRegular,
  PlayRegular, SettingsRegular, StopRegular, SubtractRegular, TimerRegular, TrophyRegular, WifiOffRegular, WindowNewRegular,
  ArrowRightFilled, CheckmarkRegular, ChevronRightRegular, ChevronLeftRegular, SlideTextRegular, QrCodeRegular, HistoryRegular,
  MoreHorizontalRegular, ShareRegular, BotRegular, DataLineRegular,
} from "@fluentui/react-icons";
import { useAdvanceRemaining, useGameSocket, useRemaining } from "../lib/socket";
import { ReviewModal } from "../components/ReviewModal";
import { CorrectEditor } from "../components/CorrectEditor";
import { store } from "../lib/storage";
import { setLook } from "../lib/theme";
import { choiceColor, fmtNumber, joinUrl, LETTERS, prettyHost, TYPE_INFO } from "../lib/meta";
import type { GameState, PlayerSummary } from "../lib/types";
import { Wordmark } from "../components/Brand";
import { fmtClock, TimerRing } from "../components/Timer";
import { ResponsesView } from "../components/Results";
import { Leaderboard, Podium } from "../components/Leaderboard";
import { BoardGrid } from "../components/Board";
import { ConnectionBanner, SettingsForm, Toggle, useToast } from "../components/Controls";
import { Num } from "../components/AnimatedNumber";
import { BigScreenHelp } from "../components/BigScreenHelp";
import { ScoreChart } from "../components/ScoreChart";
import { isHandheld } from "../lib/device";

function useHostToken(code: string) {
  return useMemo(() => {
    const m = location.hash.match(/t=([\w-]+)/);
    if (m) {
      store.setHostToken(code, m[1]);
      history.replaceState(null, "", location.pathname);
      return m[1];
    }
    return store.hostToken(code);
  }, [code]);
}

export function openDisplay(code: string) {
  window.open(`/display/${code}`, "trivia-display");
}

export function HostControl() {
  const footRef = useFootHeight();
  const { code: raw = "" } = useParams();
  const code = raw.toUpperCase();
  const token = useHostToken(code);
  const game = useGameSocket(code, "host", token);
  const { state, status } = game;
  // Each game's host decides whether its screens get the holiday look and the falling snow.
  useEffect(() => setLook(state?.look), [state?.look?.holiday, state?.look?.snow]);
  // Tag every host command with the phase and question it was meant for, so a double press can't skip a step.
  const send = useCallback((msg: Record<string, unknown>) => {
    const s = game.state;
    const untagged = ["settings", "kick", "add_bots", "remove_bots", "adjust", "recap"].includes(String(msg.type)) || "round" in msg;
    return game.send(s && !untagged ? { phase: s.phase, qIndex: s.qIndex, ...msg } : msg);
  }, [game.send, game.state]);
  const toast = useToast();
  const [showSettings, setShowSettings] = useState(false);
  // Presenter mode: the host screen is safe to show to the room (answers and players' picks hidden until the reveal).
  const [presenter, setPresenterState] = useState(store.presenter);
  const setPresenter = (v: boolean) => { setPresenterState(v); store.setPresenter(v); };
  // The player list starts open; the host can collapse it to make room.
  const [collapsed, setCollapsed] = useState(false);
  // Looking back at a question that's already been played (doesn't affect the game).
  const [reviewing, setReviewing] = useState<number | null>(null);
  const nav = useNavigate();
  // Phones can't usefully pop the big screen open in another window, so they get instructions instead (straight away
  // when the game was just created here).
  const routed = useLocation().state as { bigScreenHelp?: boolean } | null;
  const [bigHelp, setBigHelp] = useState(!!routed?.bigScreenHelp);
  const [menu, setMenu] = useState(false);
  const bigScreen = () => (isHandheld() ? setBigHelp(true) : openDisplay(code));

  useEffect(() => {
    if (game.error) {
      toast.show(game.error.message, "error");
      game.clearError();
    }
  }, [game.error]);

  // Keep the results of every finished game in this browser (the free server has no lasting storage).
  const scoresKey = (state?.players ?? []).map((p) => p.score).join(",");
  const [savedGame, setSavedGame] = useState<string | null>(null);
  useEffect(() => {
    if (state?.phase !== "final" || !token) return;
    let live = true;
    fetch(`/api/rooms/${code}/summary?token=${encodeURIComponent(token)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => { if (live && s && store.saveGame(s)) setSavedGame(s.id); })
      .catch(() => {});
    return () => { live = false; };
  }, [state?.phase, code, token, scoresKey]);

  const primary = state ? primaryAction(state) : null;
  const doPrimary = useCallback(() => {
    if (primary && !primary.disabled) send({ type: primary.type });
  }, [primary, send]);

  // Space or → advances, unless the host is typing somewhere. It never cuts a question short while players are still
  // answering (too easy to hit by accident); "End question now" is a deliberate click.
  const keyAdvances = !!state && state.phase !== "question";
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (reviewing !== null) return;
      if (e.key === " " || e.key === "ArrowRight") {
        e.preventDefault();
        if (keyAdvances) doPrimary();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doPrimary, keyAdvances, reviewing]);

  if (status === "denied" || (!token && status !== "gone"))
    return (
      <Centered>
        <h1>Host controls are locked</h1>
        <p className="muted">This browser didn't create game <b>{code}</b>. Open the remote-control link from the host's
          screen, or show the public display instead.</p>
        <div className="row">
          <Link className="btn btn-primary" to={`/display/${code}`}>Open the display</Link>
          <Link className="btn btn-ghost" to="/host">Host a new game</Link>
        </div>
      </Centered>
    );
  if (status === "gone")
    return (
      <Centered>
        <h1>That game has ended</h1>
        <p className="muted">Game <b>{code}</b> isn't running any more (games are kept in memory and close after a few idle
          hours or when the server restarts).</p>
        <Link className="btn btn-primary" to="/host">Host a new game</Link>
      </Centered>
    );
  if (!state) return <Centered><div className="spinner" /><p className="muted">Connecting…</p></Centered>;

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.show(`${what} copied`);
    } catch {
      toast.show(text);
    }
  };
  const remoteUrl = `${location.origin}/host/${code}#t=${token}`;
  const toggleJoin = () => send({ type: "settings", settings: { ...state.settings, showJoinOnDisplay: !state.showJoin } });
  const toggleSettings = () => { setShowSettings(!showSettings); if (!showSettings) setCollapsed(false); };
  const endGame = () => {
    if (confirm("End the game now and show the final results?")) send({ type: "finish" });
  };

  return (
    <div className="page host">
      <header className="topbar">
        <Wordmark size="sm" />
        <span className="topbar-title">{state.title}</span>
        <span className="code-chip" title="Game code">{state.code}</span>
        <span className="muted small hide-narrow">{prettyHost()}/{state.code}</span>
        <span className="spacer" />
        <button className="btn btn-ghost" aria-label="Big screen" title="Open the big-screen display" onClick={bigScreen}><WindowNewRegular /> <span className="tb-label">Big screen</span></button>
        <button className="btn btn-ghost wide-only" aria-label="Join link" title="Copy the join link" onClick={() => copy(joinUrl(code), "Join link")}><CopyRegular /> <span className="tb-label">Join link</span></button>
        <button className="btn btn-ghost wide-only" aria-label="Remote" title="Run the game from another device (e.g. your phone)"
          onClick={() => copy(remoteUrl, "Remote-control link")}>
          <LinkRegular /> <span className="tb-label">Remote</span>
        </button>
        <button className={`btn btn-ghost wide-only ${state.showJoin ? "active" : ""}`} aria-pressed={!!state.showJoin}
          aria-label="QR on screen" title="Show the join QR code and game code on the big screen during the game (for late joiners)"
          onClick={toggleJoin}>
          <QrCodeRegular /> <span className="tb-label">QR on screen</span>
        </button>
        <button className={`btn btn-ghost wide-only ${presenter ? "active" : ""}`} onClick={() => setPresenter(!presenter)}
          title="Presenter mode: safe to show to the room. Hides the answer until the reveal and hides what each player picked."
          aria-pressed={presenter}>
          <SlideTextRegular /> {presenter ? "Presenting" : "Presenter mode"}
        </button>
        <button className={`btn btn-ghost ${showSettings ? "active" : ""}`} aria-label="Options" onClick={toggleSettings}>
          <SettingsRegular /> <span className="opt-label">Options</span>
        </button>
        {state.phase !== "final" && state.phase !== "lobby" && (
          <button className="btn btn-ghost danger wide-only" onClick={endGame}><StopRegular /> End</button>
        )}
        <button className="btn btn-ghost btn-icon narrow-only" aria-label="More" aria-expanded={menu} onClick={() => setMenu(true)}><MoreHorizontalRegular /></button>
      </header>

      {presenter && <div className="presenter-banner">Presenter mode: answers stay hidden until you reveal them.
        <button className="btn btn-ghost btn-sm" onClick={() => setPresenter(false)}>Turn off</button></div>}
      <div className={`host-body ${collapsed && !showSettings ? "side-collapsed" : ""}`}>
        <main className="host-stage">
          <AnimatePresence mode="wait">
            <motion.div key={`${state.phase === "locked" || state.phase === "reveal" ? "question" : state.phase}-${state.qIndex}`}
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
              <Stage state={state} game={{ ...game, send }} presenter={presenter} onReview={setReviewing} />
            </motion.div>
          </AnimatePresence>
        </main>
        <aside className="host-side">
          {showSettings ? (
            <div className="card side-card options-card">
              <div className="side-head">
                <h3>Options</h3>
                <button className="btn btn-ghost btn-icon" onClick={() => setShowSettings(false)} aria-label="Close"><DismissRegular /></button>
              </div>
              <p className="muted small">Changes apply right away (time and points from the next question).</p>
              <SettingsForm value={state.settings!} format={state.format ?? "sequence"} compact
                onChange={(s) => send({ type: "settings", settings: s })} />
            </div>
          ) : collapsed ? (
            <CollapsedPlayers state={state} onOpen={() => setCollapsed(false)} />
          ) : (
            <PlayerList state={state} send={send} hideAnswers={presenter} onCollapse={() => setCollapsed(true)} onKick={(p) => {
              if (confirm(`Remove ${p.name} from the game?`)) send({ type: "kick", playerId: p.id });
            }} />
          )}
        </aside>
      </div>

      <footer className="host-foot" ref={footRef}>
        <Progress state={state} onReview={setReviewing} />
        <span className="spacer" />
        <AutoAdvance state={state} offset={game.offset} send={send} />
        {state.phase === "final" ? (
          <>
            <Link className="btn btn-ghost" to={savedGame ? `/history/${encodeURIComponent(savedGame)}` : "/history"} title={savedGame ? "These results are saved in this browser's game history" : undefined}>
              <HistoryRegular /> {savedGame ? "Saved to history" : "Game history"}
            </Link>
            <a className="btn btn-ghost" href={`/api/rooms/${code}/results.csv?token=${encodeURIComponent(token ?? "")}`}>
              <ArrowDownloadRegular /> Results (CSV)
            </a>
            <button className="btn btn-ghost" onClick={() => { if (confirm("Start over with the same players? Scores reset.")) send({ type: "play_again" }); }}>
              <ArrowRepeatAllRegular /> Play again
            </button>
            <button className="btn btn-primary btn-lg" onClick={() => nav("/host")}><AddRegular /> New game</button>
          </>
        ) : (
          <>
            {(state.phase === "question" || state.phase === "locked") && (
              <button className="btn btn-ghost" onClick={() => send({ type: "skip" })} title="Throw this question out (no points)">
                <NextRegular /> Skip<span className="wide-only">&nbsp;question</span>
              </button>
            )}
            {state.phase === "reveal" && !state.leaderboardDue && (
              <button className="btn btn-ghost" onClick={() => send({ type: "leaderboard" })}><TrophyRegular /> Leaderboard</button>
            )}
            {primary && (
              <button className="btn btn-primary btn-lg host-next" disabled={primary.disabled} onClick={doPrimary}>
                {primary.label} <ArrowRightFilled />
                {state.phase !== "question" && <kbd>Space</kbd>}
              </button>
            )}
          </>
        )}
      </footer>
      {reviewing !== null && token && (
        <ReviewModal code={code} token={token} index={reviewing} played={playedIndexes(state)} state={state} send={send}
          onClose={() => setReviewing(null)} onGo={setReviewing} />
      )}
      <AnimatePresence>
        {bigHelp && <BigScreenHelp code={code} onClose={() => setBigHelp(false)} onCopy={copy} />}
        {menu && (
          <HostMenu onClose={() => setMenu(false)} items={[
            { icon: <WindowNewRegular />, label: "Big screen", hint: "Put the game on the projector", run: bigScreen },
            { icon: <CopyRegular />, label: "Copy join link", hint: `${prettyHost()}/${code}`, run: () => copy(joinUrl(code), "Join link") },
            ...(navigator.share ? [{ icon: <ShareRegular />, label: "Share join link", hint: "Send it in a chat or email",
              run: () => { navigator.share({ title: `Join trivia game ${code}`, url: joinUrl(code) }).catch(() => {}); } }] : []),
            { icon: <LinkRegular />, label: "Copy remote-control link", hint: "Run the game from another device too", run: () => copy(remoteUrl, "Remote-control link") },
            { icon: <QrCodeRegular />, label: "Join QR on the big screen", hint: "For late joiners", on: !!state.showJoin, run: toggleJoin, stay: true },
            { icon: <SlideTextRegular />, label: "Presenter mode", hint: "Hide answers and picks until the reveal", on: presenter, run: () => setPresenter(!presenter), stay: true },
            { icon: <SettingsRegular />, label: "Options", hint: "Timing, scoring, big screen", run: () => { setShowSettings(true); setCollapsed(false); } },
            { icon: <HistoryRegular />, label: "Game history", hint: "Results of past games", run: () => nav("/history") },
            ...(state.phase !== "final" && state.phase !== "lobby"
              ? [{ icon: <StopRegular />, label: "End game", hint: "Show the final results now", danger: true, run: endGame }] : []),
          ]} />
        )}
      </AnimatePresence>
      <ConnectionBanner status={status} />
      {toast.node}
    </div>
  );
}

interface MenuItem { icon: React.ReactNode; label: string; hint?: string; run: () => void; on?: boolean; stay?: boolean; danger?: boolean }

/** Phone menu: everything that lives in the top bar on a big screen. */
function HostMenu({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return (
    <motion.div className="sheet-backdrop" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="sheet host-menu" onClick={(e) => e.stopPropagation()} role="menu" aria-label="Host menu"
        initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}>
        <div className="sheet-head">
          <h2>Host menu</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><DismissRegular /></button>
        </div>
        <div className="host-menu-list">
          {items.map((it) => (
            <button key={it.label} role={it.on === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={it.on}
              className={`host-menu-item ${it.danger ? "danger" : ""}`} onClick={() => { if (!it.stay) onClose(); it.run(); }}>
              <span className="hmi-icon">{it.icon}</span>
              <span className="hmi-text"><b>{it.label}</b>{it.hint && <span className="muted small">{it.hint}</span>}</span>
              {it.on !== undefined && <span className={`hmi-switch ${it.on ? "on" : ""}`} aria-hidden><span /></span>}
            </button>
          ))}
        </div>
      </motion.div>
    </motion.div>
  );
}

/** Questions that can be looked back at: everything already played, except one still being answered. */
function playedIndexes(s: GameState): number[] {
  const live = s.phase === "question" ? s.qIndex : -1;
  return (s.questions ?? []).filter((q) => q.status !== "todo" && q.index !== live).map((q) => q.index);
}

/** Board format: the countdown back to the board after a reveal, with a pause. */
function AutoAdvance({ state, offset, send }: { state: GameState; offset: number; send: (m: Record<string, unknown>) => boolean }) {
  const adv = state.autoAdvance;
  const left = useAdvanceRemaining(state, offset);
  if (!adv) return null;
  const where = state.phase === "reveal" && state.leaderboardDue ? "Leaderboard" : "Back to the board";
  return (
    <div className={`auto-adv ${adv.paused ? "paused" : ""}`}>
      <div className="auto-adv-bar"><div style={{ transform: `scaleX(${adv.total ? left / adv.total : 0})` }} /></div>
      <span>{adv.paused ? <>{where}: <b>paused</b></> : <>{where} in <b>{Math.ceil(left / 1000)}s</b></>}</span>
      <button className="btn btn-ghost btn-sm" onClick={() => send({ type: "advance", paused: !adv.paused })}>
        {adv.paused ? <><PlayRegular /> Resume</> : <><PauseRegular /> Pause</>}
      </button>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="page phone">
      <header className="phone-header"><Wordmark size="sm" /></header>
      <main className="phone-main"><div className="phone-center">{children}</div></main>
    </div>
  );
}

function hasMore(s: GameState) {
  if (s.format === "board") return (s.board ?? []).some((c) => c.tiles.some((t) => t.state === "open" && t.index !== s.qIndex));
  return !!s.nextQuestion;
}

function primaryAction(s: GameState): { type: string; label: string; disabled?: boolean } | null {
  const board = s.format === "board";
  switch (s.phase) {
    case "lobby":
      return { type: "start", label: board ? "Start: show the board" : "Start game", disabled: s.playerCount === 0 };
    case "board":
      return { type: "next", label: "Pick a tile", disabled: true };
    case "question":
      return { type: "next", label: "End question now" };
    case "locked":
      return { type: "reveal", label: "Reveal answer" };
    case "reveal":
      if (s.leaderboardDue) return { type: "next", label: "Show leaderboard" };
      return { type: "next", label: !hasMore(s) ? "Final results" : board ? "Back to the board" : "Next question" };
    case "leaderboard":
      return { type: "next", label: !hasMore(s) ? "Final results" : board ? "Back to the board" : "Next question" };
    default:
      return null;
  }
}

function Stage({ state, game, presenter, onReview }: {
  state: GameState; game: ReturnType<typeof useGameSocket>; presenter: boolean; onReview: (index: number) => void;
}) {
  const send = game.send;
  const remaining = useRemaining(state, game.offset);
  switch (state.phase) {
    case "lobby":
      return (
        <div className="stage-lobby">
          <div className="lobby-qr card">
            <QRCodeSVG value={joinUrl(state.code)} size={180} marginSize={1} />
          </div>
          <div>
            <h1 className="stage-title">Waiting for players</h1>
            <p className="lead">Players join at <b>{prettyHost()}</b> with code <b className="code-inline">{state.code}</b>,
              or by scanning the QR code on the big screen.</p>
            <p className="big-count"><PeopleRegular /> {state.playerCount} joined</p>
            <p className="muted small wide-only">Tip: open <b>Big screen</b>, drag it to the projector and press <kbd>F</kbd> for full
              screen. Press <kbd>Space</kbd> here to move the game along.</p>
            <p className="muted small narrow-only">Tip: tap <b>Big screen</b> at the top to see how to show the game on the
              projector. Start when everyone's in.</p>
          </div>
        </div>
      );
    case "board":
      return (
        <div className="stage-board">
          <h1 className="stage-title">
            {state.picker ? <>{state.picker.avatar} {state.picker.name} is picking</> : "Pick the next tile"}
          </h1>
          {state.picker && <p className="muted">They answered fastest. You can also pick for them.</p>}
          <BoardGrid board={state.board ?? []} size="md" onPick={(index) => send({ type: "pick", index })}
            onHover={(index) => send({ type: "hover", index })} onReview={onReview} />
          <p className="muted small wide-only">Pointing at a tile highlights it on the big screen. Click a played tile to look back at it.</p>
          <p className="muted small narrow-only">Tap a tile to play it. Tap a played tile to look back at it.</p>
        </div>
      );
    case "question":
    case "locked":
    case "reveal":
      return <QuestionStage state={state} send={send} remaining={remaining} presenter={presenter} />;
    case "leaderboard":
      return (
        <div>
          <h1 className="stage-title">Leaderboard</h1>
          <Leaderboard rows={state.leaderboard ?? []} limit={15} />
        </div>
      );
    case "final":
      return <FinalStage state={state} send={send} />;
  }
}

function FinalStage({ state, send }: { state: GameState; send: (m: Record<string, unknown>) => boolean }) {
  const [view, setView] = useState<"results" | "chart">("results");
  const hasChart = !!state.scoreHistory?.labels.length;
  return (
    <div className="stage-final">
      <div className="final-head">
        <h1 className="stage-title">Final results</h1>
        {hasChart && (
          <>
            <div className="seg" role="tablist">
              <button role="tab" aria-selected={view === "results"} className={view === "results" ? "on" : ""} onClick={() => setView("results")}>
                <TrophyRegular /> Results
              </button>
              <button role="tab" aria-selected={view === "chart"} className={view === "chart" ? "on" : ""} onClick={() => setView("chart")}>
                <DataLineRegular /> Score chart
              </button>
            </div>
            <Toggle checked={!!state.scoreChart} onChange={(v) => { send({ type: "score_chart", show: v }); if (v) setView("chart"); }}
              label={<>{state.scoreChart ? <EyeRegular /> : <EyeOffRegular />} Chart on big screen</>} />
          </>
        )}
      </div>
      {view === "chart" && hasChart ? (
        <div className="card final-chart">
          <p className="muted small">Everyone's score after each question. The top five are named; hover to see the scores at any point.</p>
          <ScoreChart history={state.scoreHistory!} />
        </div>
      ) : (
        <>
          <Podium rows={state.leaderboard ?? []} />
          <Leaderboard rows={state.leaderboard ?? []} limit={50} showDelta={false} />
        </>
      )}
    </div>
  );
}

function QuestionStage({ state, send, remaining, presenter }: {
  state: GameState; send: (m: Record<string, unknown>) => boolean; remaining: number; presenter: boolean;
}) {
  const q = state.question!;
  const timer = state.timer!;
  const open = state.phase === "question";
  const revealed = state.phase === "reveal";
  const hideAnswer = presenter && !revealed;
  const total = Math.max(state.activeCount, state.answeredCount);
  const answerText = q.answerText
    ?? (q.correct ?? []).map((i) => `${q.type === "true_false" ? "" : LETTERS[i] + ". "}${q.choices?.[i]}`).join(" / ");
  return (
    <div className="stage-question">
      <div className="sq-head">
        <span className="chip">{state.format === "board" ? `${q.category} · ${q.points}` : `Question ${q.index + 1} of ${q.count}`}</span>
        <span className="chip chip-soft">{TYPE_INFO[q.type].label}</span>
        {state.format !== "board" && q.category && <span className="chip chip-soft">{q.category}</span>}
        <span className="spacer" />
        <span className={`phase-pill ${state.phase}`}>{open ? (timer.paused ? "Paused" : "Answering") : revealed ? "Revealed" : "Time's up"}</span>
      </div>
      <h1 className="sq-prompt">{q.prompt}</h1>
      {q.type !== "poll" && hideAnswer && (
        <p className="sq-answer hidden-answer"><EyeOffRegular /> Answer hidden until the reveal</p>
      )}
      {q.type !== "poll" && !hideAnswer && (
        <p className="sq-answer"><CheckmarkCircleFilled /> Answer: <b>{answerText}</b>
          {q.correctChanged && <span className="chip chip-soft">changed by you</span>}
          {q.type === "free_text" && (q.accepted?.length ?? 0) > 1 && <span className="muted small"> (also accepts {q.accepted!.slice(1).join(", ")})</span>}
          {q.type === "numeric" && q.tolerance ? <span className="muted small"> ± {fmtNumber(q.tolerance)}</span> : null}
        </p>
      )}

      <div className="sq-grid">
        <div className="sq-responses card">
          <div className="side-head">
            <h3>Responses <span className="muted"><Num value={state.answeredCount} /> / {total}</span></h3>
            <Toggle checked={!!state.showResponses || revealed} disabled={revealed}
              onChange={(v) => send({ type: "show_display", show: v })}
              label={<>{state.showResponses || revealed ? <EyeRegular /> : <EyeOffRegular />} On big screen</>} />
          </div>
          <div className="progress"><div style={{ transform: `scaleX(${total ? state.answeredCount / total : 0})` }} /></div>
          <ResponsesView q={q} breakdown={state.breakdown} revealed={state.graded ?? false} size="md" mark={!hideAnswer}
            onToggle={state.graded ? (key, correct) => send({ type: "override", key, correct }) : undefined} />
          {(q.type === "multiple_choice" || q.type === "true_false") && state.graded && (
            <CorrectEditor q={q} onSet={(indexes) => send({ type: "set_correct", indexes })} />
          )}
          {q.type === "free_text" && state.graded && (
            <p className="muted small">Typos are forgiven automatically. Tap ✓ or ✗ to rule on any answer; scores update instantly.</p>
          )}
          {q.type === "numeric" && q.closest && revealed && (
            <p className="muted small">Closest: <b>{q.closest.names.join(", ")}</b> with {fmtNumber(q.closest.value)}</p>
          )}
        </div>

        <div className="sq-timer card">
          {open ? (
            <>
              <TimerRing remaining={remaining} total={timer.total} paused={timer.paused} size={132} />
              <div className="timer-clock">{fmtClock(remaining)}</div>
              {timer.allIn && <p className="all-in small">Everyone's in!</p>}
              <div className="timer-btns">
                <button className="btn btn-ghost" onClick={() => send({ type: "timer", action: "add", seconds: -10 })}><SubtractRegular /> 10s</button>
                <button className="btn btn-ghost" onClick={() => send({ type: "timer", action: "add", seconds: 10 })}><AddRegular /> 10s</button>
                <button className="btn btn-ghost" onClick={() => send({ type: "timer", action: "set", seconds: 10 })}><TimerRegular /> 10s left</button>
                {timer.paused ? (
                  <button className="btn btn-ghost" onClick={() => send({ type: "timer", action: "resume" })}><PlayRegular /> Resume</button>
                ) : (
                  <button className="btn btn-ghost" onClick={() => send({ type: "timer", action: "pause" })}><PauseRegular /> Pause</button>
                )}
              </div>
              <button className="btn btn-red" onClick={() => send({ type: "timer", action: "end" })}><StopRegular /> End now</button>
            </>
          ) : (
            <div className="sq-closed">
              <TimerRegular className="sq-closed-icon" />
              <b>{revealed ? "Answer revealed" : "Time's up"}</b>
              {revealed && state.fastest && (
                <span className="sq-fastest">{state.fastest.avatar} <b>{state.fastest.name}</b> was fastest and picks next</span>
              )}
              {!revealed && <button className="btn btn-primary" onClick={() => send({ type: "reveal" })}>Reveal answer</button>}
            </div>
          )}
          {q.explanation && !hideAnswer && (
            <div className="sq-explain">
              <span className="muted small">Shown at reveal</span>
              <p>{q.explanation}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CollapsedPlayers({ state, onOpen }: { state: GameState; onOpen: () => void }) {
  const players = state.players ?? [];
  const inQ = ["question", "locked", "reveal"].includes(state.phase);
  return (
    <button className="card side-collapsed-card" onClick={onOpen} title="Show players">
      <ChevronLeftRegular />
      <PeopleRegular className="scc-icon" />
      <b>{players.length}</b>
      <span className="muted small">players</span>
      {inQ && <><b className="scc-answered"><Num value={state.answeredCount} /></b><span className="muted small">answered</span></>}
    </button>
  );
}

/** Small colored letter (or T/F) badge for a choice answer, matching the answer colors used everywhere else. */
function AnswerBadge({ q, value }: { q: NonNullable<GameState["question"]>; value: number }) {
  const c = choiceColor(q.type, value);
  return (
    <span className="ans-badge" style={{ background: c.bg, color: c.fg }}>
      {q.type === "true_false" ? (value === 0 ? "T" : "F") : LETTERS[value]}
    </span>
  );
}

function PlayerList({ state, onKick, send, hideAnswers, onCollapse }: {
  state: GameState;
  onKick: (p: PlayerSummary) => void;
  send: (m: Record<string, unknown>) => boolean;
  hideAnswers: boolean;
  onCollapse: () => void;
}) {
  const players = state.players ?? [];
  const bots = players.filter((p) => p.bot).length;
  const inQ = ["question", "locked", "reveal"].includes(state.phase);
  const graded = !!state.graded;
  const q = state.question;
  const [filter, setFilter] = useState<"all" | "waiting">("all");
  const [adjusting, setAdjusting] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const give = (p: PlayerSummary, delta: number) => {
    if (Number.isFinite(delta) && delta !== 0) send({ type: "adjust", playerId: p.id, delta: Math.round(delta) });
  };
  const shown = filter === "waiting" ? players.filter((p) => !p.answered) : players;
  const describe = (p: PlayerSummary) => {
    if (p.answer === undefined || !q) return "";
    if (typeof p.answer === "number" && q.choices) return q.type === "true_false" ? q.choices[p.answer] : `${LETTERS[p.answer]}. ${q.choices[p.answer]}`;
    return typeof p.answer === "number" ? fmtNumber(p.answer) : p.answer;
  };
  return (
    <div className="card side-card players-card">
      <div className="side-head">
        <h3><PeopleRegular /> Players <span className="muted">{players.length}</span></h3>
        <span className="spacer" />
        {inQ && (
          <div className="seg">
            <button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>All</button>
            <button className={filter === "waiting" ? "on" : ""} onClick={() => setFilter("waiting")}>
              Waiting {players.filter((p) => !p.answered).length}
            </button>
          </div>
        )}
        <button className="btn btn-ghost btn-icon btn-sm" onClick={onCollapse} title="Collapse players" aria-label="Collapse players">
          <ChevronRightRegular />
        </button>
      </div>
      {!players.length && <p className="muted center">No one yet. Share the code!</p>}
      <ul className="player-list">
        {shown.map((p) => (
          <Fragment key={p.id}>
          <motion.li layout="position" transition={{ type: "spring", stiffness: 500, damping: 40 }}
            className={`player-row ${p.connected ? "" : "offline"} ${adjusting === p.id ? "adjusting" : ""}`}>
            <span className="pl-avatar">{p.avatar}</span>
            <span className="pl-main">
              <span className="pl-name"><span className="pl-name-text">{p.name}</span>{p.bot && <span className="bot-tag">bot</span>}</span>
              {inQ && p.answered && !hideAnswers && <span className="pl-answer" title={describe(p)}>{describe(p)}</span>}
              {!p.connected && <span className="pl-answer"><WifiOffRegular /> offline</span>}
              {!!p.adjust && (
                <span className={`pl-adjust ${p.adjust < 0 ? "neg" : ""}`}>{p.adjust > 0 ? "+" : ""}{p.adjust.toLocaleString()} from you</span>
              )}
            </span>
            {inQ && (
              <span className="pl-status">
                {graded && p.result ? (
                  <span className="pl-answered">
                  {!hideAnswers && typeof p.answer === "number" && q?.choices && <AnswerBadge q={q} value={p.answer} />}
                  {p.result.correct ? <span className="pl-pts right"><CheckmarkCircleFilled /> +{p.result.points}</span>
                    : q?.type === "poll" ? <CheckmarkRegular className="pl-ok" />
                    : <span className="pl-pts wrong"><DismissCircleFilled />{p.result.points < 0 ? ` ${p.result.points}` : ""}</span>}
                  </span>
                ) : p.answered ? (
                  <span className="pl-answered">
                    {!hideAnswers && typeof p.answer === "number" && q?.choices && <AnswerBadge q={q} value={p.answer} />}
                    <CheckmarkCircleFilled className="pl-ok" title="Answered" />
                  </span>
                ) : graded ? (
                  <span className="muted small">–</span>
                ) : (
                  <CircleRegular className="pl-wait" title="Waiting" />
                )}
              </span>
            )}
            <button className="pl-score" title={`Give or take points: ${p.name}`}
              onClick={() => { setAdjusting(adjusting === p.id ? null : p.id); setCustom(""); }}>
              <Num value={p.score ?? 0} />
            </button>
            <button className="pl-kick" onClick={() => onKick(p)} title={`Remove ${p.name}`} aria-label={`Remove ${p.name}`}>
              <DismissRegular />
            </button>
          </motion.li>
          {adjusting === p.id && (
            <li className="adjust-row">
              <span className="muted small">Points for {p.name}</span>
              <div className="adjust-btns">
                {[-100, 100, 250, 500].map((d) => (
                  <button key={d} className={`btn btn-ghost btn-sm ${d < 0 ? "danger" : ""}`} onClick={() => give(p, d)}>
                    {d > 0 ? "+" : "−"}{Math.abs(d)}
                  </button>
                ))}
              </div>
              <form className="adjust-custom" onSubmit={(e) => { e.preventDefault(); give(p, Number(custom)); setCustom(""); }}>
                <input type="number" value={custom} placeholder="e.g. 300 or -200" onChange={(e) => setCustom(e.target.value)} />
                <button className="btn btn-primary btn-sm" disabled={!custom || !Number(custom)}>Apply</button>
                {!!p.adjust && (
                  <button type="button" className="btn btn-ghost btn-sm" title="Undo everything you gave or took"
                    onClick={() => give(p, -(p.adjust ?? 0))}>Undo all</button>
                )}
              </form>
            </li>
          )}
          </Fragment>
        ))}
      </ul>
      <div className="bot-bar" title="Simulated players that join and answer at random, for testing">
        <span className="muted small bot-label"><BotRegular /> Test bots</span>
        {[1, 5, 10].map((n) => (
          <button key={n} className="btn btn-ghost btn-sm" onClick={() => send({ type: "add_bots", count: n })}>+{n}</button>
        ))}
        {bots > 0 && (
          <button className="btn btn-ghost btn-sm danger" onClick={() => send({ type: "remove_bots" })}>Remove {bots}</button>
        )}
      </div>
    </div>
  );
}

/**
 * On phones the host footer is fixed to the bottom of the window (a sticky one can sit under the browser's toolbar until
 * you scroll). This publishes its height as --foot-h so the page leaves room for it.
 */
function useFootHeight() {
  const ro = useRef<ResizeObserver | null>(null);
  useEffect(() => () => { ro.current?.disconnect(); document.documentElement.style.removeProperty("--foot-h"); }, []);
  // a callback ref: the footer only exists once the game state has arrived
  return useCallback((el: HTMLElement | null) => {
    ro.current?.disconnect();
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--foot-h", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set();
    ro.current = new ResizeObserver(set);
    ro.current.observe(el);
  }, []);
}

function Progress({ state, onReview }: { state: GameState; onReview: (index: number) => void }) {
  // On a phone the pills scroll sideways: each new question brings its pill into view (the host can still scroll
  // away to look at others; the next question brings it back).
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    const pill = el?.querySelector<HTMLElement>(".q-pill.current");
    if (!el || !pill || el.scrollWidth <= el.clientWidth) return;
    const left = pill.offsetLeft - el.offsetLeft - (el.clientWidth - pill.offsetWidth) / 2;
    el.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [state.qIndex, state.format]);
  if (state.format === "board") {
    const tiles = (state.board ?? []).flatMap((c) => c.tiles);
    const done = tiles.filter((t) => t.state !== "open").length;
    return <span className="muted"><b>{done}</b> of {tiles.length} tiles played</span>;
  }
  const qs = state.questions ?? [];
  return (
    <div className="q-pills" aria-label="Question progress" ref={strip}>
      {qs.map((q) => {
        const canReview = q.status !== "todo" && !(state.phase === "question" && q.index === state.qIndex);
        return canReview ? (
          <button key={q.index} className={`q-pill ${q.status} ${q.index === state.qIndex ? "current" : ""} reviewable`}
            title={`Look back at Q${q.index + 1}: ${q.prompt}`} onClick={() => onReview(q.index)}>{q.index + 1}</button>
        ) : (
          <span key={q.index} className={`q-pill ${q.status} ${q.index === state.qIndex ? "current" : ""}`}
            title={`Q${q.index + 1}: ${q.prompt}`}>{q.index + 1}</span>
        );
      })}
    </div>
  );
}

