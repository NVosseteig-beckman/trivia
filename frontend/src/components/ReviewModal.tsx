import { useEffect, useState } from "react";
import { CheckmarkCircleFilled, ChevronLeftRegular, ChevronRightRegular, DismissCircleFilled, DismissRegular, EyeOffRegular, MegaphoneRegular } from "@fluentui/react-icons";
import { choiceColor, fmtNumber, LETTERS, TYPE_INFO } from "../lib/meta";
import type { Breakdown, GameState, LiveQuestion } from "../lib/types";
import { ResponsesView } from "./Results";
import { CorrectEditor } from "./CorrectEditor";

interface ReviewRow {
  id: string; name: string; avatar: string; bot: boolean;
  answer?: number | string; answeredIn?: number;
  result?: { correct: boolean; points: number };
}
interface Review { question: LiveQuestion; breakdown: Breakdown; graded: boolean; players: ReviewRow[]; answeredCount: number }

/**
 * Host: look back at a question that's already been played (the game carries on underneath). The host can fix which
 * answers count (scores update) and show the question again on the big screen and every phone, where each player
 * also sees what they answered.
 */
export function ReviewModal({ code, token, index, played, state, send, onClose, onGo }: {
  code: string;
  token: string;
  index: number;
  /** Indexes of every played question, in play order, for the previous/next buttons. */
  played: number[];
  state: GameState;
  send: (msg: Record<string, unknown>) => boolean;
  onClose: () => void;
  onGo: (index: number) => void;
}) {
  const [data, setData] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Reload after a fix (and whenever scores move) so the breakdown and marks stay current.
  const scoresKey = (state.players ?? []).map((p) => p.score).join(",");
  const fix = (msg: Record<string, unknown>) => {
    send({ ...msg, round: index });
    window.setTimeout(() => setTick((t) => t + 1), 250);
  };
  const showing = state.recapIndex === index;
  useEffect(() => {
    let live = true;
    setError(null);
    fetch(`/api/rooms/${code}/review/${index}?token=${encodeURIComponent(token)}`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json()).detail ?? "Couldn't load it"))))
      .then((d) => live && setData(d))
      .catch((e) => live && setError(String(e.message ?? e)));
    return () => { live = false; };
  }, [code, token, index, tick, scoresKey]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const pos = played.indexOf(index);
  const q = data?.question;
  const describe = (a: ReviewRow["answer"]) => {
    if (a === undefined || !q) return "";
    if (typeof a === "number" && q.choices) return q.type === "true_false" ? q.choices[a] : `${LETTERS[a]}. ${q.choices[a]}`;
    return typeof a === "number" ? fmtNumber(a) : a;
  };
  const answerText = q && (q.answerText ?? (q.correct ?? []).map((i) => `${q.type === "true_false" ? "" : LETTERS[i] + ". "}${q.choices?.[i]}`).join(" / "));
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card review-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Look back at a question">
        <div className="modal-head">
          <button className="btn btn-ghost btn-icon" disabled={pos <= 0} onClick={() => onGo(played[pos - 1])} aria-label="Previous question"><ChevronLeftRegular /></button>
          <h2>Question {index + 1}</h2>
          <button className="btn btn-ghost btn-icon" disabled={pos < 0 || pos >= played.length - 1} onClick={() => onGo(played[pos + 1])} aria-label="Next question"><ChevronRightRegular /></button>
          {q && <span className="chip chip-soft">{TYPE_INFO[q.type].label}</span>}
          {q?.category && <span className="chip chip-soft">{q.category}</span>}
          {q?.skipped && <span className="chip">Skipped</span>}
          <span className="spacer" />
          {data?.graded && (
            <button className={`btn ${showing ? "btn-primary" : "btn-ghost"} btn-sm`} onClick={() => send({ type: "recap", index: showing ? null : index })}
              title="Show this question, its answer and the results on the big screen; each phone also shows what that player answered">
              {showing ? <><EyeOffRegular /> Stop showing</> : <><MegaphoneRegular /> Show everyone</>}
            </button>
          )}
          {!showing && <span className="muted small">Only you can see this</span>}
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><DismissRegular /></button>
        </div>
        <div className="modal-body">
          {error && <p className="muted">{error}</p>}
          {!data && !error && <div className="spinner" />}
          {data && q && (
            <>
              <h3 className="review-prompt">{q.prompt}</h3>
              {q.type !== "poll" && answerText && (
                <p className="sq-answer"><CheckmarkCircleFilled /> Answer: <b>{answerText}</b>
                  {q.correctChanged && <span className="chip chip-soft">changed by you</span>}</p>
              )}
              <ResponsesView q={q} breakdown={data.breakdown} revealed={data.graded} size="md" mark
                onToggle={data.graded && q.type === "free_text" ? (key, correct) => fix({ type: "override", key, correct }) : undefined} />
              {data.graded && (q.type === "multiple_choice" || q.type === "true_false") && (
                <CorrectEditor q={q} onSet={(indexes) => fix({ type: "set_correct", indexes })} />
              )}
              {data.graded && q.type === "free_text" && (
                <p className="muted small">Tap ✓ or ✗ on any answer to change whether it counts; scores update instantly.</p>
              )}
              {q.explanation && <p className="muted">{q.explanation}</p>}
              <h3>Players <span className="muted">{data.answeredCount} answered</span></h3>
              <ul className="player-list review-players">
                {data.players.map((p) => (
                  <li key={p.id} className="player-row">
                    <span className="pl-avatar">{p.avatar}</span>
                    <span className="pl-main">
                      <span className="pl-name"><span className="pl-name-text">{p.name}</span>{p.bot && <span className="bot-tag">bot</span>}</span>
                      <span className="pl-answer">{p.answer === undefined ? "No answer" : describe(p.answer)}</span>
                    </span>
                    {typeof p.answer === "number" && q.choices && (
                      <span className="ans-badge" style={{ background: choiceColor(q.type, p.answer).bg, color: choiceColor(q.type, p.answer).fg }}>
                        {q.type === "true_false" ? (p.answer === 0 ? "T" : "F") : LETTERS[p.answer]}
                      </span>
                    )}
                    {p.result && q.type !== "poll" && (
                      p.result.correct
                        ? <span className="pl-pts right"><CheckmarkCircleFilled /> +{p.result.points}</span>
                        : <span className="pl-pts wrong"><DismissCircleFilled />{p.result.points < 0 ? ` ${p.result.points}` : ""}</span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
