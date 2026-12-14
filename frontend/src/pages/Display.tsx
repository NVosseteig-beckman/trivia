import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { motion, AnimatePresence } from "motion/react";
import {
  FullScreenMaximizeRegular, KeyboardRegular, NumberSymbolRegular, PeopleRegular, Speaker2Regular, SpeakerMuteRegular,
  LightbulbFilamentRegular, CheckmarkCircleFilled, PauseFilled,
} from "@fluentui/react-icons";
import { setLook } from "../lib/theme";
import { useGameSocket, useRemaining } from "../lib/socket";
import { fmtNumber, joinUrl, LETTERS, prettyHost } from "../lib/meta";
import { sfx } from "../lib/sound";
import type { GameState } from "../lib/types";
import { SilverBar, Wordmark } from "../components/Brand";
import { TimerRing } from "../components/Timer";
import { ResponsesView, ResultsChart } from "../components/Results";
import { Leaderboard, Podium } from "../components/Leaderboard";
import { celebrate, WinterScene } from "../components/WinterScene";
import { ScoreChart } from "../components/ScoreChart";
import { BoardGrid } from "../components/Board";
import { Num } from "../components/AnimatedNumber";

const W = 1920;
const H = 1080;

/** Scale a fixed 1920x1080 stage to whatever screen the projector has. */
function useStageScale() {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / W, window.innerHeight / H));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return scale;
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

export function Display() {
  const { code: raw = "" } = useParams();
  const code = raw.toUpperCase();
  const game = useGameSocket(code, "display");
  const { state, status } = game;
  // Each game's host decides whether its screens get the holiday look and the falling snow.
  useEffect(() => setLook(state?.look), [state?.look?.holiday, state?.look?.snow]);
  const scale = useStageScale();
  const remaining = useRemaining(state, game.offset);
  const muted = useSyncExternalStore(sfx.subscribe, sfx.isMuted);
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    document.title = `[Big screen] ${code}`;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "f" || e.key === "F") toggleFullscreen();
      if (e.key === "m" || e.key === "M") sfx.setMuted(!sfx.isMuted());
    };
    let t: number | undefined;
    const onMove = () => {
      setIdle(false);
      window.clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 2500);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("pointerdown", sfx.unlock);
    onMove();
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("pointerdown", sfx.unlock);
    };
  }, [code]);

  useDisplaySounds(state, remaining);

  let body: React.ReactNode;
  if (status === "gone") body = <Message title="Game over" text={`Game ${code} has ended.`} />;
  else if (!state) body = <Message title="Connecting…" text={`Looking for game ${code}`} />;
  else body = <Scene state={state} remaining={remaining} />;

  return (
    <div className={`display-root ${idle ? "idle" : ""}`}>
      <div className="display-stage" style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})` }}>
        <AnimatePresence mode="wait">
          <motion.div key={state ? `${state.phase}-${state.phase === "board" ? "" : state.qIndex}` : status}
            className={`display-scene ${state?.showJoin && state.phase !== "lobby" ? "with-join" : ""}`} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            {body}
          </motion.div>
        </AnimatePresence>
        <AnimatePresence>
          {state?.recap && <RecapScene key={state.recap.question.index} recap={state.recap} />}
        </AnimatePresence>
        <AnimatePresence>
          {state && state.showJoin && state.phase !== "lobby" && (
            <motion.div className="d-join-card" initial={{ opacity: 0, scale: 0.8, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8, y: 20 }} transition={{ type: "spring", stiffness: 300, damping: 24 }}>
              <QRCodeSVG value={joinUrl(state.code)} size={230} marginSize={1} />
              <div className="d-join-text">
                <span>Join at <b>{prettyHost()}</b></span>
                <span className="d-join-code">{state.code}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <SilverBar>
          <Wordmark size="sm" />
          {state && state.phase !== "lobby" && (
            <span className="bar-join">Join: <b>{prettyHost()}</b> · code <b>{state.code}</b></span>
          )}
          {status === "reconnecting" && <span className="bar-warn">Reconnecting…</span>}
        </SilverBar>
      </div>
      <div className="display-tools">
        <button onClick={() => sfx.setMuted(!muted)} title="Sound (M)">{muted ? <SpeakerMuteRegular /> : <Speaker2Regular />}</button>
        <button onClick={toggleFullscreen} title="Full screen (F)"><FullScreenMaximizeRegular /></button>
      </div>
    </div>
  );
}

function useDisplaySounds(state: GameState | null, remaining: number) {
  const prev = useRef<{ phase?: string; q?: number; players?: number; allIn?: boolean; sec?: number }>({});
  useEffect(() => {
    if (!state) return;
    const p = prev.current;
    if (state.phase === "lobby" && p.players !== undefined && state.playerCount > p.players) sfx.join();
    if (state.phase !== p.phase || state.qIndex !== p.q) {
      if (state.phase === "question") sfx.start();
      if (state.phase === "locked" || (state.phase === "reveal" && p.phase === "question")) sfx.timeUp();
      if (state.phase === "reveal") setTimeout(sfx.reveal, p.phase === "question" ? 500 : 0);
      if (state.phase === "final") setTimeout(sfx.fanfare, 400);
    }
    if (state.timer?.allIn && !p.allIn && state.phase === "question") sfx.allIn();
    p.phase = state.phase;
    p.q = state.qIndex;
    p.players = state.playerCount;
    p.allIn = state.timer?.allIn;
  }, [state]);
  useEffect(() => {
    const sec = Math.ceil(remaining / 1000);
    if (state?.phase === "question" && !state.timer?.paused && sec <= 5 && sec > 0 && sec !== prev.current.sec) sfx.tick();
    prev.current.sec = sec;
  }, [remaining, state?.phase, state?.timer?.paused]);
}

/** A finished question the host is showing again: the question, its answer and how the room voted. */
function RecapScene({ recap }: { recap: NonNullable<GameState["recap"]> }) {
  const q = recap.question;
  const choice = !!q.choices;
  const answerText = q.answerText ?? (q.correct ?? []).map((i) => `${q.type === "true_false" ? "" : LETTERS[i] + ". "}${q.choices?.[i]}`).join(" / ");
  return (
    <motion.div className="display-scene d-recap" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }}
      transition={{ type: "spring", stiffness: 220, damping: 28 }}>
      <div className="d-question">
        <div className="d-q-head">
          <span className="d-chip">Looking back · Question {q.index + 1}</span>
          {q.category && <span className="d-chip soft">{q.category}</span>}
        </div>
        <h1 className={`d-prompt ${q.prompt.length > 90 ? "long" : ""}`}>{q.prompt}</h1>
        <div className="d-q-body">
          {q.type !== "poll" && !choice && answerText && (
            <div className="d-answer-big"><CheckmarkCircleFilled /> {answerText}</div>
          )}
          <div className={choice ? "d-choices" : "d-text-responses"}>
            {choice ? <ResultsChart q={q} breakdown={recap.breakdown} /> : <ResponsesView q={q} breakdown={recap.breakdown} revealed size="lg" />}
          </div>
        </div>
        {q.explanation && (
          <div className="d-q-foot"><div className="d-explain"><LightbulbFilamentRegular /> <span>{q.explanation}</span></div></div>
        )}
      </div>
    </motion.div>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="d-message">
      <Wordmark size="xl" />
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

function Scene({ state, remaining }: { state: GameState; remaining: number }) {
  switch (state.phase) {
    case "lobby":
      return <LobbyScene state={state} />;
    case "board":
      return <BoardScene state={state} />;
    case "question":
    case "locked":
    case "reveal":
      return <QuestionScene state={state} remaining={remaining} />;
    case "leaderboard":
      return (
        <div className="d-leader">
          <h1 className="d-title">Leaderboard</h1>
          <Leaderboard rows={state.leaderboard ?? []} limit={8} />
        </div>
      );
    case "final":
      return <FinalScene state={state} />;
  }
}

function LobbyScene({ state }: { state: GameState }) {
  const players = state.players ?? [];
  return (
    <div className="d-lobby">
      <div className="d-join">
        <div className="d-join-qr">
          <QRCodeSVG value={joinUrl(state.code)} size={420} marginSize={1} />
        </div>
        <div className="d-join-text">
          <span className="d-kicker">Scan to join, or go to</span>
          <span className="d-url">{prettyHost()}</span>
          <span className="d-kicker">and enter</span>
          <span className="d-code">{state.code.split("").map((c, i) => <span key={i}>{c}</span>)}</span>
        </div>
      </div>
      <div className="d-lobby-right">
        <span className="d-kicker">Up next</span>
        <h1 className="d-set-title">{state.title}</h1>
        <div className="d-count"><PeopleRegular /> <b>{players.length}</b> {players.length === 1 ? "player" : "players"}</div>
        <div className="d-players">
          <AnimatePresence>
            {players.slice(-60).map((p) => (
              <motion.span key={p.id} className="d-player" layout
                initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }}
                transition={{ type: "spring", stiffness: 400, damping: 18 }}>
                <span>{p.avatar}</span>{p.name}
              </motion.span>
            ))}
          </AnimatePresence>
          {!players.length && <p className="d-waiting">Waiting for the first brave soul…</p>}
        </div>
      </div>
    </div>
  );
}

function BoardScene({ state }: { state: GameState }) {
  const top = (state.leaderboard ?? []).slice(0, 5);
  return (
    <div className="d-board">
      <div className="d-board-head">
        <h1 className="d-title">{state.title}</h1>
        {state.picker ? (
          <span className="d-picker"><span>{state.picker.avatar}</span> <b>{state.picker.name}</b> picks next</span>
        ) : <span className="d-picker">Choosing the next tile…</span>}
      </div>
      <BoardGrid board={state.board ?? []} size="lg" spotlight={state.hover ?? null} />
      {top.length > 0 && (
        <div className="d-mini-scores">
          {top.map((r) => (
            <span key={r.id}><b>{r.rank}</b> {r.avatar} {r.name} <em>{r.score.toLocaleString()}</em></span>
          ))}
        </div>
      )}
    </div>
  );
}

function QuestionScene({ state, remaining }: { state: GameState; remaining: number }) {
  const q = state.question!;
  const timer = state.timer!;
  const revealed = state.phase === "reveal";
  const open = state.phase === "question";
  const total = Math.max(state.activeCount, state.answeredCount);
  const showResponses = !!state.showResponses;
  const textual = q.type === "free_text" || q.type === "numeric";
  const longPrompt = q.prompt.length > 110;
  return (
    <div className={`d-question ${state.phase}`}>
      <div className="d-q-head">
        {state.format === "board" ? (
          <>
            <span className="d-chip">{q.category}</span>
            <span className="d-chip red">{q.points}</span>
          </>
        ) : (
          <>
            <span className="d-chip">Question {q.index + 1} <small>of {q.count}</small></span>
            {q.category && <span className="d-chip soft">{q.category}</span>}
          </>
        )}
        {q.type === "poll" && <span className="d-chip soft">Poll: no wrong answers</span>}
        <span className="spacer" />
        {open ? (
          <TimerRing remaining={remaining} total={timer.total} paused={timer.paused} size={150} />
        ) : (
          <span className="d-timesup">{revealed ? "" : "Time's up!"}</span>
        )}
      </div>
      <h1 className={`d-prompt ${longPrompt ? "long" : ""}`}>{q.prompt}</h1>
      {q.image && <img className="d-image" src={q.image} alt="" />}

      <div className="d-q-body">
        {textual && revealed && (
          <motion.div className="d-answer-big" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 200, damping: 15 }}>
            <CheckmarkCircleFilled /> {q.answerText}
          </motion.div>
        )}
        {textual && !showResponses && !revealed ? (
          <div className="d-type-hint">
            {q.type === "numeric" ? <NumberSymbolRegular /> : <KeyboardRegular />}
            {q.type === "numeric" ? `Enter a number on your phone${q.unit ? ` (${q.unit})` : ""}. ${q.closestWins ? "Closest guess wins!" : "Get close to score!"}` : "Type your answer on your phone"}
          </div>
        ) : (
          (showResponses || !textual) && (
            <div className={textual ? "d-text-responses" : "d-choices"}>
              {revealed && !textual ? (
                <ResultsChart q={q} breakdown={state.breakdown} />
              ) : (
                <ResponsesView q={q} breakdown={showResponses ? state.breakdown : undefined} revealed={revealed} size="lg" />
              )}
            </div>
          )
        )}
        {revealed && state.fastest && (
          <motion.p className="d-fastest" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.9 }}>
            <span>{state.fastest.avatar}</span> <b>{state.fastest.name}</b> was fastest and picks the next tile
          </motion.p>
        )}
        {revealed && q.type === "numeric" && q.closest && (
          <p className="d-closest">Closest guess: <b>{q.closest.names.join(", ")}</b>{q.closest.count > q.closest.names.length ? ` +${q.closest.count - q.closest.names.length}` : ""} with {fmtNumber(q.closest.value)}</p>
        )}
      </div>

      <div className="d-q-foot">
        {revealed && q.explanation ? (
          <motion.div className="d-explain" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.6 }}>
            <LightbulbFilamentRegular /> <span>{q.explanation}</span>
          </motion.div>
        ) : open && timer.allIn ? (
          <motion.div className="d-allin" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
            Everyone's in! {Math.ceil(remaining / 1000)} seconds to change your mind…
          </motion.div>
        ) : timer.paused && open ? (
          <div className="d-allin paused"><PauseFilled /> Paused</div>
        ) : (
          <span />
        )}
        <div className="d-answered">
          <div className="d-answered-num"><b><Num value={state.answeredCount} /></b><span>/{total}</span></div>
          <span>answered</span>
        </div>
      </div>
      {revealed && !textual && q.type !== "poll" && (
        <div className="sr-only">Correct answer: {(q.correct ?? []).map((i) => LETTERS[i]).join(", ")}</div>
      )}
    </div>
  );
}

function FinalScene({ state }: { state: GameState }) {
  const rows = state.leaderboard ?? [];
  useEffect(() => {
    const end = Date.now() + 4500;
    const t0 = window.setTimeout(function frame() {
      celebrate({ particleCount: 6, angle: 60, spread: 70, origin: { x: 0, y: 0.7 } });
      celebrate({ particleCount: 6, angle: 120, spread: 70, origin: { x: 1, y: 0.7 } });
      if (Date.now() < end) window.setTimeout(frame, 40);
    }, 2400);
    return () => window.clearTimeout(t0);
  }, []);
  if (state.scoreChart && state.scoreHistory?.labels.length)
    return (
      <motion.div className="d-final d-final-chart" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <h1 className="d-title">How the game unfolded</h1>
        <ScoreChart history={state.scoreHistory} size="lg" interactive={false} />
      </motion.div>
    );
  return (
    <div className="d-final">
      <WinterScene />
      <h1 className="d-title rainbow-text">And the winners are…</h1>
      <Podium rows={rows} />
      {rows.length > 3 && (
        <div className="d-final-rest">
          {rows.slice(3, 10).map((r) => (
            <span key={r.id}><b>{r.rank}</b> {r.avatar} {r.name} <em>{r.score.toLocaleString()}</em></span>
          ))}
        </div>
      )}
    </div>
  );
}
