import { Fragment, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowDownloadRegular, ArrowLeftRegular, ArrowUploadRegular, CheckmarkCircleFilled, ChevronDownRegular,
  ChevronRightRegular, DeleteRegular, DismissCircleFilled, HistoryRegular, PeopleRegular, TrophyRegular,
} from "@fluentui/react-icons";
import { Wordmark } from "../components/Brand";
import { Toggle } from "../components/Controls";
import { choiceColor, LETTERS, ordinal } from "../lib/meta";
import { store } from "../lib/storage";
import type { GameSummary } from "../lib/types";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const minutes = (g: GameSummary) => Math.max(1, Math.round((g.endedAt - g.startedAt) / 60000));

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvFor(g: GameSummary) {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Rank", "Player", "Score", "Correct", "Host adjustments",
    ...g.questions.flatMap((q, i) => [`Q${i + 1}: ${q.prompt}`, `Q${i + 1} points`])];
  const rows = g.players.map((p) => {
    const correct = g.questions.filter((q) => q.answers[p.id]?.c).length;
    return [p.rank, p.name, p.score, correct, p.adjust,
      ...g.questions.flatMap((q) => [q.answers[p.id]?.a ?? "", q.answers[p.id]?.p ?? 0])];
  });
  return "﻿" + [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
}

/** Results of every game hosted in this browser (saved automatically when a game ends). */
export function History() {
  const { id } = useParams();
  const [games, setGames] = useState(store.history);
  const game = id ? games.find((g) => g.id === id) : undefined;
  return (
    <div className="page history">
      <header className="topbar">
        <Link to={id ? "/history" : "/host"} className="btn btn-ghost btn-icon" aria-label="Back"><ArrowLeftRegular /></Link>
        <Wordmark size="sm" />
        <span className="topbar-title">Game history</span>
        <span className="spacer" />
        <Link className="btn btn-ghost" to="/host">Host a game</Link>
      </header>
      <main className="history-main">
        {id ? (game ? <GameDetail game={game} onDelete={() => setGames(store.history())} />
          : <p className="muted center">That game isn't in this browser's history. <Link to="/history">See all games</Link></p>)
          : <GameList games={games} onChange={() => setGames(store.history())} />}
      </main>
    </div>
  );
}

function GameList({ games, onChange }: { games: GameSummary[]; onChange: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  const importFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      const n = store.importGames(Array.isArray(data) ? data : [data]);
      onChange();
      setNote(`Imported. ${n} games in history.`);
    } catch {
      setNote("That file isn't a game history export.");
    }
  };
  return (
    <>
      <div className="history-head">
        <div>
          <h1><HistoryRegular /> Game history</h1>
          <p className="muted">Every game hosted in this browser is saved here when it ends. It stays on this device;
            use Export to keep a copy or move it to another computer.</p>
        </div>
        <span className="spacer" />
        <button className="btn btn-ghost" disabled={!games.length}
          onClick={() => download(`trivia-history-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(games), "application/json")}>
          <ArrowDownloadRegular /> Export
        </button>
        <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}><ArrowUploadRegular /> Import</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ""; }} />
      </div>
      {note && <p className="muted">{note}</p>}
      {!games.length && (
        <div className="card history-empty">
          <TrophyRegular />
          <p>No games yet. Results show up here as soon as a game you host reaches its final scores.</p>
          <Link className="btn btn-primary" to="/host">Host a game</Link>
        </div>
      )}
      <div className="history-list">
        {games.map((g) => {
          const people = g.players.filter((p) => !p.bot);
          const winner = (people.length ? people : g.players)[0];
          return (
            <Link key={g.id} to={`/history/${encodeURIComponent(g.id)}`} className="card history-card">
              <div className="hc-top">
                <b className="hc-title">{g.title}</b>
                {!g.finished && <span className="chip chip-soft">Ended early</span>}
                <span className="spacer" />
                <span className="muted small">{fmtDate(g.endedAt)}</span>
              </div>
              <div className="hc-winner">
                {winner ? <><TrophyRegular /> <span>{winner.avatar} <b>{winner.name}</b> · {winner.score.toLocaleString()} pts</span></>
                  : <span className="muted">No players</span>}
              </div>
              <div className="hc-meta muted small">
                <span><PeopleRegular /> {people.length} player{people.length === 1 ? "" : "s"}{g.players.length > people.length ? ` + ${g.players.length - people.length} bots` : ""}</span>
                <span>{g.questions.length} questions</span>
                <span>{minutes(g)} min</span>
                <span>Game {g.code}</span>
              </div>
            </Link>
          );
        })}
      </div>
    </>
  );
}

function GameDetail({ game: g, onDelete }: { game: GameSummary; onDelete: () => void }) {
  const nav = useNavigate();
  const hasBots = g.players.some((p) => p.bot) && g.players.some((p) => !p.bot);
  const [hideBots, setHideBots] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const players = useMemo(() => (hasBots && hideBots ? g.players.filter((p) => !p.bot) : g.players), [g, hasBots, hideBots]);
  const correctOf = (pid: string) => g.questions.filter((q) => q.answers[pid]?.c).length;
  const scored = g.questions.filter((q) => q.type !== "poll" && !q.skipped);
  return (
    <>
      <div className="history-head">
        <div>
          <h1>{g.title}</h1>
          <p className="muted">{fmtDate(g.startedAt)} · {minutes(g)} min · game {g.code} · {g.players.length} players · {g.questions.length} questions
            {!g.finished && " · ended early"}</p>
        </div>
        <span className="spacer" />
        <button className="btn btn-ghost" onClick={() => download(`trivia-${g.code}-results.csv`, csvFor(g), "text/csv;charset=utf-8")}>
          <ArrowDownloadRegular /> CSV
        </button>
        <button className="btn btn-ghost danger" onClick={() => {
          if (confirm(`Delete "${g.title}" from ${fmtDate(g.endedAt)} from the history?`)) { store.deleteGame(g.id); onDelete(); nav("/history"); }
        }}><DeleteRegular /> Delete</button>
      </div>

      <section className="card history-section">
        <div className="side-head">
          <h2><TrophyRegular /> Final standings</h2>
          {hasBots && <Toggle checked={hideBots} onChange={setHideBots} label="Hide test bots" />}
        </div>
        <table className="history-table">
          <thead><tr><th>Rank</th><th>Player</th><th className="ht-num">Correct</th><th className="ht-num">Score</th></tr></thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id} className={p.rank <= 3 ? `top top-${p.rank}` : ""}>
                <td>{ordinal(p.rank)}</td>
                <td><span className="ht-avatar">{p.avatar}</span> {p.name}{p.bot && <span className="bot-tag">bot</span>}
                  {!!p.adjust && <span className={`pl-adjust ${p.adjust < 0 ? "neg" : ""}`}> {p.adjust > 0 ? "+" : ""}{p.adjust} from host</span>}</td>
                <td className="ht-num">{correctOf(p.id)} / {scored.length}</td>
                <td className="ht-num"><b>{p.score.toLocaleString()}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card history-section">
        <h2>Questions</h2>
        <table className="history-table questions">
          <thead><tr><th>#</th><th>Question</th><th>Answer</th><th className="ht-num">Got it</th><th /></tr></thead>
          <tbody>
            {g.questions.map((q, i) => {
              const pct = q.answered ? Math.round((q.correctCount / q.answered) * 100) : 0;
              const isOpen = open === i;
              return (
                <Fragment key={i}>
                  <tr className="hq-row" onClick={() => setOpen(isOpen ? null : i)}>
                    <td>{i + 1}</td>
                    <td>{q.prompt}{q.category && <span className="muted small"> · {q.category}{g.format === "board" ? ` ${q.points}` : ""}</span>}</td>
                    <td>{q.skipped ? <span className="muted">Skipped</span> : q.type === "poll" ? <span className="muted">Poll</span> : q.answerText}</td>
                    <td className="ht-num">{q.type === "poll" || q.skipped ? "–" : <>{pct}% <span className="muted small">({q.correctCount}/{q.answered})</span></>}</td>
                    <td>{isOpen ? <ChevronDownRegular /> : <ChevronRightRegular />}</td>
                  </tr>
                  {isOpen && (
                    <tr className="hq-detail"><td colSpan={5}>
                      {q.choices && q.counts && (
                        <div className="hq-choices">
                          {q.choices.map((c, ci) => {
                            const col = choiceColor(q.type, ci);
                            const share = q.answered ? Math.round((q.counts![ci] / q.answered) * 100) : 0;
                            return (
                              <div key={ci} className={`hq-choice ${q.correct?.includes(ci) ? "right" : ""}`}>
                                <span className="ans-badge" style={{ background: col.bg, color: col.fg }}>{q.type === "true_false" ? (ci === 0 ? "T" : "F") : LETTERS[ci]}</span>
                                <span className="hq-ctext">{c}</span>
                                <span className="hq-bar"><span style={{ width: `${share}%`, background: col.bg }} /></span>
                                <span className="ht-num">{share}% <span className="muted small">({q.counts![ci]})</span></span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <ul className="hq-answers">
                        {players.map((p) => {
                          const a = q.answers[p.id];
                          return (
                            <li key={p.id}>
                              <span>{p.avatar} {p.name}</span>
                              <span className={a ? "" : "muted"}>{a ? a.a : "No answer"}</span>
                              {a && q.type !== "poll" && (a.c ? <CheckmarkCircleFilled className="ok" /> : <DismissCircleFilled className="no" />)}
                              <span className="ht-num">{a?.p ? (a.p > 0 ? `+${a.p}` : a.p) : ""}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}
