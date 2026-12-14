import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { celebrate, WinterScene } from "../components/WinterScene";
import {
  ArrowRightFilled, CheckmarkCircleFilled, CheckmarkFilled, DismissCircleFilled, EditRegular, HourglassHalfRegular,
  PeopleRegular, SendFilled, DismissRegular, TrophyRegular,
  SearchRegular, HandWaveRegular, TimerRegular, TargetArrowRegular, ClockRegular, PollRegular, NextRegular, FireFilled,
  CrownRegular,
} from "@fluentui/react-icons";
import { useAdvanceRemaining, useGameSocket, useRemaining } from "../lib/socket";
import { store } from "../lib/storage";
import { setLook } from "../lib/theme";
import { choiceColor, fmtNumber, LETTERS, ordinal } from "../lib/meta";
import type { GameState, LeaderRow, LiveQuestion } from "../lib/types";
import { Wordmark } from "../components/Brand";
import { TimerRing } from "../components/Timer";
import { BoardGrid } from "../components/Board";
import { ConnectionBanner, Toast } from "../components/Controls";
import { Num } from "../components/AnimatedNumber";
import { AvatarPicker, defaultAvatar, orderedGroups } from "../components/AvatarPicker";

export function CodeInput({ value, onChange, id, autoFocus }: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="code-input">
      <input id={id} value={value} autoFocus={autoFocus} autoComplete="off" autoCapitalize="characters"
        spellCheck={false} inputMode="text" maxLength={4} aria-label="4-letter game code"
        onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))} />
      <div className="code-boxes" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`code-box ${i === value.length ? "cursor" : ""} ${value[i] ? "filled" : ""}`}>
            {value[i] ?? ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function vibrate(ms = 30) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}

export function Play({ code }: { code: string }) {
  const nav = useNavigate();
  const game = useGameSocket(code, "player");
  const { state, status } = game;
  // Each game's host decides whether its screens get the holiday look and the falling snow.
  useEffect(() => setLook(state?.look), [state?.look?.holiday, state?.look?.snow]);

  if (status === "gone")
    return (
      <PhoneShell>
        <div className="phone-center">
          <div className="big-icon"><SearchRegular /></div>
          <h1>Game not found</h1>
          <p className="muted">The code <b>{code}</b> doesn't match a running game. It may have ended.</p>
          <button className="btn btn-primary btn-lg" onClick={() => nav("/")}>Enter another code</button>
        </div>
      </PhoneShell>
    );
  if (status === "kicked")
    return (
      <PhoneShell>
        <div className="phone-center">
          <div className="big-icon"><HandWaveRegular /></div>
          <h1>You've been removed</h1>
          <p className="muted">The host removed you from this game.</p>
          <button className="btn btn-primary btn-lg" onClick={() => location.reload()}>Join again</button>
        </div>
      </PhoneShell>
    );
  if (!state)
    return (
      <PhoneShell>
        <div className="phone-center"><div className="spinner" /><p className="muted">Connecting to {code}…</p></div>
      </PhoneShell>
    );
  if (game.needJoin || !state.me) return <JoinForm game={game} code={code} />;
  return <PlayerGame game={game} />;
}

function PhoneShell({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) {
  return (
    <div className="page phone">
      {header ?? <header className="phone-header"><Wordmark size="sm" /></header>}
      <main className="phone-main">{children}</main>
    </div>
  );
}

function JoinForm({ game, code }: { game: ReturnType<typeof useGameSocket>; code: string }) {
  const groups = useMemo(() => orderedGroups(game.state?.avatarGroups, game.state?.avatars), [game.state?.avatarGroups, game.state?.avatars]);
  const [name, setName] = useState(store.lastName());
  const [avatar, setAvatar] = useState(() => {
    const last = store.lastAvatar();
    return last && groups.some((g) => g.avatars.includes(last)) ? last : defaultAvatar(groups);
  });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (game.error) setBusy(false);
  }, [game.error]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    store.setLastName(name.trim());
    store.setLastAvatar(avatar);
    setBusy(true);
    game.clearError();
    game.send({ type: "join", name: name.trim(), avatar });
  };

  return (
    <PhoneShell>
      <form className="join-form" onSubmit={submit}>
        <div className="join-title">
          <span className="chip">{code}</span>
          <h1>{game.state?.title}</h1>
        </div>
        <div className="join-avatar">{avatar}</div>
        <label className="field">
          <span className="field-label">Your name</span>
          <input className="input-xl" value={name} maxLength={20} autoFocus placeholder="e.g. Marie C."
            autoComplete="nickname" enterKeyHint="go" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="field">
          <span className="field-label">Pick an avatar</span>
          <AvatarPicker groups={groups} value={avatar} onPick={setAvatar} />
        </div>
        {game.error && <p className="form-error">{game.error.message}</p>}
        <button className="btn btn-primary btn-xl" disabled={!name.trim() || busy || game.status !== "open"}>
          Let's go <ArrowRightFilled />
        </button>
      </form>
      <ConnectionBanner status={game.status} />
    </PhoneShell>
  );
}

function PlayerGame({ game }: { game: ReturnType<typeof useGameSocket> }) {
  const state = game.state!;
  const me = state.me!;
  const remaining = useRemaining(state, game.offset);
  const [standings, setStandings] = useState(false);
  // A past question the host is showing again; players can close it (it comes back if the host shows another).
  const [closedRecap, setClosedRecap] = useState<number | null>(null);
  const recap = state.recap && state.recap.question.index !== closedRecap ? state.recap : null;
  const header = (
    <header className="phone-header">
      <span className="me-chip"><span className="me-avatar">{me.avatar}</span><span className="me-name">{me.name}</span></span>
      <button className="score-pill" onClick={() => setStandings(true)} aria-label="Show the leaderboard" title="Show the leaderboard">
        <TrophyRegular className="score-pill-icon" /><Num value={me.score} duration={900} /> <small>pts</small>
      </button>
    </header>
  );

  let body: React.ReactNode;
  const q = state.question;
  switch (state.phase) {
    case "lobby":
      body = <Lobby state={state} game={game} />;
      break;
    case "board":
      body = <BoardTurn state={state} game={game} />;
      break;
    case "question":
      body = q ? <Answering key={q.index} state={state} q={q} game={game} remaining={remaining} /> : null;
      break;
    case "locked":
      body = <Waiting icon={<TimerRegular />} title="Time's up!" text="Waiting for the reveal…" answer={q && answerLabel(q, me.answer)}
        recap={q && <QuestionRecap q={q} />} />;
      break;
    case "reveal":
      body = q ? <Result key={q.index} state={state} q={q} /> : null;
      break;
    case "leaderboard":
      body = <Standing state={state} />;
      break;
    case "final":
      body = <Final state={state} />;
      break;
  }
  return (
    <PhoneShell header={header}>
      <AnimatePresence mode="wait">
        <motion.div key={`${state.phase}-${state.qIndex}`} className="phone-stage"
          initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.22 }}>
          {body}
        </motion.div>
      </AnimatePresence>
      {(state.phase === "reveal" || state.phase === "leaderboard") && <ContinueBar state={state} offset={game.offset} />}
      <AnimatePresence>
        {standings && <StandingsSheet state={state} onClose={() => setStandings(false)} />}
      </AnimatePresence>
      <AnimatePresence>
        {recap && <RecapCard key={recap.question.index} recap={recap} onClose={() => setClosedRecap(recap.question.index)} />}
      </AnimatePresence>
      <ConnectionBanner status={game.status} />
      <Toast message={game.error?.message ?? null} onDone={game.clearError} />
    </PhoneShell>
  );
}

/** Board games move on by themselves after the reveal: show players how long until the next tile. */
function ContinueBar({ state, offset }: { state: GameState; offset: number }) {
  const adv = state.autoAdvance;
  const left = useAdvanceRemaining(state, offset);
  if (!adv) return null;
  return (
    <div className={`continue-bar ${adv.paused ? "paused" : ""}`} role="status">
      <span>{adv.paused ? "Paused by the host"
        : state.fastest?.id === state.me?.id && state.phase === "reveal" && !state.leaderboardDue
          ? <>Your pick in <b>{Math.ceil(left / 1000)}</b></>
          : <>Continuing in <b>{Math.ceil(left / 1000)}</b></>}</span>
      <div className="continue-track"><div style={{ transform: `scaleX(${adv.total ? left / adv.total : 0})` }} /></div>
    </div>
  );
}

/** The host is showing a past question again: what it was, the answer, and what this player said. */
function RecapCard({ recap, onClose }: { recap: NonNullable<GameState["recap"]>; onClose: () => void }) {
  const q = recap.question;
  const answer = recap.answer ?? undefined;
  const correctText = q.answerText
    ?? (q.correct ?? []).map((i) => `${q.type === "true_false" ? "" : LETTERS[i] + ". "}${q.choices?.[i]}`).join(" / ");
  const res = recap.result;
  return (
    <motion.div className="sheet-backdrop" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="sheet recap-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Looking back"
        initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", stiffness: 380, damping: 36 }}>
        <div className="sheet-head">
          <h2>Looking back · Q{q.index + 1}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><DismissRegular /></button>
        </div>
        <div className="recap-body">
          <p className="recap-prompt">{q.prompt}</p>
          {q.type !== "poll" && correctText && <p className="result-answer">Answer: <b>{correctText}</b></p>}
          {answer === undefined ? (
            <p className="recap-you muted">You didn't answer this one</p>
          ) : (
            <p className={`recap-you ${q.type === "poll" ? "" : res?.correct ? "right" : "wrong"}`}>
              {q.type !== "poll" && (res?.correct ? <CheckmarkCircleFilled /> : <DismissCircleFilled />)}
              <span>You said: <b>{answerLabel(q, answer)}</b></span>
              {res && res.points !== 0 && <b className="recap-pts">{res.points > 0 ? "+" : ""}{res.points}</b>}
            </p>
          )}
          {q.explanation && <p className="result-explain">{q.explanation}</p>}
        </div>
      </motion.div>
    </motion.div>
  );
}

/** The full leaderboard, pulled up by tapping your score. Refreshes as the game moves on. */
function StandingsSheet({ state, onClose }: { state: GameState; onClose: () => void }) {
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const meRef = useRef<HTMLLIElement | null>(null);
  const myId = state.me?.id;
  useEffect(() => {
    let live = true;
    fetch(`/api/rooms/${state.code}/leaderboard`).then((r) => r.json()).then((d) => live && setRows(d.rows)).catch(() => {});
    return () => { live = false; };
  }, [state.code, state.phase, state.qIndex, state.me?.score]);
  useEffect(() => { meRef.current?.scrollIntoView({ block: "center" }); }, [rows === null]);
  return (
    <motion.div className="sheet-backdrop" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Leaderboard"
        initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", stiffness: 380, damping: 36 }}>
        <div className="sheet-head">
          <h2><TrophyRegular /> Leaderboard</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><DismissRegular /></button>
        </div>
        {!rows ? <div className="spinner" /> : (
          <ol className="sheet-list">
            {rows.map((r) => (
              <motion.li key={r.id} layout ref={r.id === myId ? meRef : undefined} className={r.id === myId ? "me" : ""}>
                <span className="sl-rank">{r.rank}</span>
                <span className="sl-avatar">{r.avatar}</span>
                <span className="sl-name">{r.name}{r.id === myId && <small> (you)</small>}</span>
                <b className="sl-score"><Num value={r.score} /></b>
              </motion.li>
            ))}
          </ol>
        )}
      </motion.div>
    </motion.div>
  );
}

function answerLabel(q: LiveQuestion, answer: number | string | undefined): string | undefined {
  if (answer === undefined) return undefined;
  if (typeof answer === "number" && q.choices) return `${q.type === "true_false" ? "" : LETTERS[answer] + ". "}${q.choices[answer]}`;
  if (typeof answer === "number") return fmtNumber(answer) + (q.unit ? ` ${q.unit}` : "");
  return String(answer);
}

function Lobby({ state, game }: { state: GameState; game: ReturnType<typeof useGameSocket> }) {
  const me = state.me!;
  const [picking, setPicking] = useState(false);
  return (
    <div className="phone-center">
      <button className="lobby-avatar" onClick={() => setPicking(!picking)} aria-label="Change avatar">
        {me.avatar}
        <span className="lobby-avatar-edit"><EditRegular /></span>
      </button>
      {picking && (
        <AvatarPicker small groups={orderedGroups(state.avatarGroups, state.avatars)} value={me.avatar}
          onPick={(a) => { game.send({ type: "profile", avatar: a }); store.setLastAvatar(a); setPicking(false); }} />
      )}
      <h1>You're in, {me.name}!</h1>
      <p className="lead">Eyes on the big screen. We'll start soon.</p>
      <p className="muted"><PeopleRegular /> {state.playerCount} {state.playerCount === 1 ? "player" : "players"} joined</p>
      <div className="dots"><span /><span /><span /></div>
    </div>
  );
}

function BoardTurn({ state, game }: { state: GameState; game: ReturnType<typeof useGameSocket> }) {
  const mine = state.picker?.id === state.me?.id;
  if (mine && state.board)
    return (
      <div className="board-turn">
        <h1 className="center">Your pick!</h1>
        <p className="muted center">You answered fastest. Choose the next tile.</p>
        <BoardGrid board={state.board} size="sm" onPick={(index) => { vibrate(); game.send({ type: "pick", index }); }} />
      </div>
    );
  return (
    <Waiting icon={state.picker ? state.picker.avatar : <TargetArrowRegular />}
      title={state.picker ? `${state.picker.name} is choosing…` : "Choosing the next category…"}
      text="Watch the board on the big screen" />
  );
}

/** The question the player just answered, kept on screen after time is up so the result has context. */
function QuestionRecap({ q }: { q: LiveQuestion }) {
  return (
    <div className="q-recap">
      <div className="q-recap-meta">Q{q.index + 1}{q.category ? ` · ${q.category}` : ""}</div>
      <p>{q.prompt}</p>
    </div>
  );
}

function Waiting({ icon, title, text, answer, recap }: {
  icon: React.ReactNode; title: string; text: string; answer?: string; recap?: React.ReactNode;
}) {
  return (
    <div className="phone-center">
      {recap}
      {typeof icon === "string" ? <div className="big-emoji bob">{icon}</div> : <div className="big-icon bob">{icon}</div>}
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      {answer && <p className="your-answer">Your answer: <b>{answer}</b></p>}
    </div>
  );
}

function Answering({ state, q, game, remaining }: {
  state: GameState;
  q: LiveQuestion;
  game: ReturnType<typeof useGameSocket>;
  remaining: number;
}) {
  const me = state.me!;
  const timer = state.timer!;
  const answered = me.answer !== undefined;
  const [pending, setPending] = useState<number | string | null>(null);
  const locked = answered && !q.allowAnswerChange;
  const total = Math.max(state.activeCount, state.answeredCount);

  useEffect(() => {
    if (pending !== null && me.answer === pending) setPending(null);
  }, [me.answer, pending]);
  useEffect(() => {
    if (game.error) setPending(null);
  }, [game.error]);

  const submit = (value: number | string) => {
    if (locked) return;
    vibrate();
    setPending(value);
    game.clearError();
    game.send({ type: "answer", qIndex: q.index, value });
  };

  const selected = pending ?? me.answer;
  return (
    <div className="answering">
      <div className="q-top">
        <div className="q-meta">
          <span className="chip">{state.format === "board" ? q.category : `Q${q.index + 1} of ${q.count}`}</span>
          {state.format === "board" ? <span className="chip chip-red">{q.points} pts</span> : q.category && <span className="chip chip-soft">{q.category}</span>}
        </div>
        <TimerRing remaining={remaining} total={timer.total} paused={timer.paused} size={64} />
      </div>
      {state.showQuestionOnPhones ? <h2 className="q-prompt-phone">{q.prompt}</h2> : <p className="muted">Read the question on the big screen</p>}

      {q.choices ? (
        <div className={`phone-choices n${q.choices.length} ${q.type}`}>
          {q.choices.map((c, i) => {
            const color = choiceColor(q.type, i);
            const on = selected === i;
            return (
              <button key={i} className={`phone-choice ${on ? "on" : ""} ${selected !== undefined && !on ? "off" : ""}`}
                style={{ ["--c" as string]: color.bg, ["--fg" as string]: color.fg }}
                disabled={locked && !on} onClick={() => submit(i)}>
                <span className="choice-letter">{q.type === "true_false" ? (i === 0 ? "T" : "F") : LETTERS[i]}</span>
                <span className="choice-text">{state.showQuestionOnPhones || q.type === "true_false" ? c : ""}</span>
                {on && <CheckmarkCircleFilled className="phone-choice-check" />}
              </button>
            );
          })}
        </div>
      ) : (
        <TextAnswer q={q} current={me.answer} pending={pending !== null} locked={locked} onSubmit={submit} />
      )}

      <div className={`answer-status ${answered ? "done" : ""} ${timer.allIn && answered ? "all-in" : ""}`}>
        {timer.allIn && answered ? (
          <span><CheckmarkFilled /> Everyone's in! Wrapping up…</span>
        ) : answered ? (
          <span><CheckmarkFilled /> {locked || !q.allowAnswerChange ? "Answer locked in" : "Answer in! You can still change it"}</span>
        ) : pending !== null ? (
          <span>Sending…</span>
        ) : (
          <span>{q.type === "free_text" ? "Type your answer" : q.type === "numeric" ? "Enter your best guess" : "Tap your answer"}</span>
        )}
      </div>
      <div className="answer-progress">
        <span><PeopleRegular /> <b><Num value={state.answeredCount} /></b> of {total} answered</span>
        <span><HourglassHalfRegular /> {timer.paused ? "Paused" : `${Math.ceil(remaining / 1000)}s left`}</span>
      </div>
    </div>
  );
}

function TextAnswer({ q, current, pending, locked, onSubmit }: {
  q: LiveQuestion;
  current: number | string | undefined;
  pending: boolean;
  locked: boolean;
  onSubmit: (v: number | string) => void;
}) {
  const numeric = q.type === "numeric";
  const [text, setText] = useState(current !== undefined ? String(current) : "");
  const [editing, setEditing] = useState(current === undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (current !== undefined && !pending) setEditing(false);
  }, [current, pending]);

  if (!editing && current !== undefined)
    return (
      <div className="text-submitted">
        <span className="muted small">Your answer</span>
        <span className="text-submitted-value">{numeric ? fmtNumber(Number(current)) : current}{numeric && q.unit ? ` ${q.unit}` : ""}</span>
        {!locked && (
          <button className="btn btn-ghost" onClick={() => { setEditing(true); setTimeout(() => inputRef.current?.focus(), 30); }}>
            <EditRegular /> Change
          </button>
        )}
      </div>
    );
  const valid = numeric ? text.trim() !== "" && Number.isFinite(Number(text.replace(/,/g, ""))) : text.trim() !== "";
  return (
    <form className="text-answer" onSubmit={(e) => {
      e.preventDefault();
      if (valid) onSubmit(numeric ? Number(text.replace(/,/g, "")) : text.trim());
    }}>
      <span className="input-unit">
        <input ref={inputRef} className="input-xl" value={text} autoFocus maxLength={numeric ? 24 : 80}
          inputMode={numeric ? "decimal" : "text"} enterKeyHint="send" autoComplete="off" autoCorrect="off"
          placeholder={numeric ? "Your guess" : "Your answer"} onChange={(e) => setText(e.target.value)} />
        {numeric && q.unit && <span>{q.unit}</span>}
      </span>
      <button className="btn btn-primary btn-xl" disabled={!valid || pending}><SendFilled /> Submit</button>
    </form>
  );
}

function Result({ state, q }: { state: GameState; q: LiveQuestion }) {
  const me = state.me!;
  const res = me.result;
  const poll = q.type === "poll";
  const kind = q.skipped ? "skip" : poll ? "poll" : res?.missed ? "missed" : res?.correct ? "right" : "wrong";
  useEffect(() => {
    if (kind === "right") vibrate(80);
  }, [kind]);
  const correctText = q.answerText
    ?? (q.correct ?? []).map((i) => `${q.type === "true_false" ? "" : LETTERS[i] + ". "}${q.choices?.[i]}`).join(" / ");
  const title = {
    right: ["Correct!", null], wrong: ["Not quite", null], missed: ["Missed that one", <ClockRegular />],
    poll: ["Vote counted", <PollRegular />], skip: ["Question skipped", <NextRegular />],
  }[kind] as [string, React.ReactNode];
  return (
    <div className={`result result-${kind}`}>
      <QuestionRecap q={q} />
      <motion.div className="result-icon" initial={{ scale: 0.3, rotate: -20 }} animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 14 }}>
        {kind === "right" ? <CheckmarkCircleFilled /> : kind === "wrong" ? <DismissCircleFilled /> : <span className="big-icon">{title[1]}</span>}
      </motion.div>
      <h1>{title[0]}</h1>
      <FastestNote state={state} />
      {res && res.points !== 0 && <div className={`result-points ${res.points < 0 ? "neg" : ""}`}>{res.points > 0 ? "+" : ""}<Num value={res.points} fromZero duration={900} /></div>}
      {kind === "right" && me.streak >= 2 && <div className="streak"><FireFilled /> {me.streak} in a row</div>}
      {!poll && !q.skipped && correctText && (
        <p className="result-answer">Answer: <b>{correctText}</b></p>
      )}
      {me.answer !== undefined && kind === "wrong" && <p className="muted small">You said: {answerLabel(q, me.answer)}</p>}
      <RankLine state={state} />
      {q.explanation && <p className="result-explain">{q.explanation}</p>}
    </div>
  );
}

/** Board games: the fastest correct answer earns the next pick. Make sure the winner knows it's coming. */
function FastestNote({ state }: { state: GameState }) {
  const f = state.fastest;
  if (!f) return null;
  if (f.id === state.me?.id)
    return (
      <motion.div className="fastest-banner" role="status" initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.35, type: "spring", stiffness: 320, damping: 18 }}>
        <TargetArrowRegular />
        <span><b>You were fastest!</b> You choose the next tile, so get ready.</span>
      </motion.div>
    );
  return <p className="fastest-other"><span>{f.avatar}</span> <b>{f.name}</b> was fastest and picks next</p>;
}

function RankLine({ state }: { state: GameState }) {
  const me = state.me!;
  if (!me.rank) return null;
  return (
    <p className="rank-line">
      You're <b>{ordinal(me.rank)}</b> of {state.playerCount}
      {me.ahead && <> · <b>{me.ahead.gap.toLocaleString()}</b> behind {me.ahead.name}</>}
    </p>
  );
}

function Standing({ state }: { state: GameState }) {
  const me = state.me!;
  return (
    <div className="phone-center standing">
      <FastestNote state={state} />
      <span className="muted">Current standing</span>
      <div className="standing-rank">{me.rank ? ordinal(me.rank) : "–"}</div>
      <div className="standing-score"><Num value={me.score} duration={900} /> pts</div>
      {me.ahead ? <p className="lead">{me.ahead.gap.toLocaleString()} points behind <b>{me.ahead.name}</b>. You've got this!</p>
        : <p className="lead lead-crown"><CrownRegular /> You're in the lead!</p>}
    </div>
  );
}

function Final({ state }: { state: GameState }) {
  const me = state.me!;
  const place = me.rank ?? 99;
  const fired = useRef(false);
  useEffect(() => {
    if (place <= 3 && !fired.current) {
      fired.current = true;
      celebrate({ particleCount: 140, spread: 80, origin: { y: 0.7 } });
      setTimeout(() => celebrate({ particleCount: 100, spread: 120, origin: { y: 0.6 } }), 600);
    }
  }, [place]);
  const msg = useMemo(() => {
    if (place === 1) return "Champion!";
    if (place === 2) return "So close!";
    if (place === 3) return "On the podium!";
    return "Thanks for playing!";
  }, [place]);
  return (
    <div className="phone-center final">
      <div className="big-emoji">{me.avatar}</div>
      <h1>{msg}</h1>
      <div className="standing-rank">{ordinal(place)}</div>
      <div className="standing-score">{me.score.toLocaleString()} pts</div>
      <p className="muted">out of {state.playerCount} players</p>
      <WinterScene variant="phone" />
    </div>
  );
}
