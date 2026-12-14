import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CheckmarkRegular, CopyRegular, DismissRegular } from "@fluentui/react-icons";
import type { Question, QuestionSet } from "../lib/types";

const LETTERS = "ABCDEFGH";

/** The right answer to a question as plain text. */
export function answerText(q: Question): string {
  switch (q.type) {
    case "multiple_choice":
      return (q.correct ?? []).map((i) => `${LETTERS[i]}. ${q.choices?.[i] ?? ""}`).join(" / ") || "(not set)";
    case "true_false":
      return (q.correct ?? [])[0] === 0 ? "True" : "False";
    case "free_text": {
      const [first, ...rest] = q.accepted ?? [];
      return first ? (rest.length ? `${first} (also accepted: ${rest.join(", ")})` : first) : "(not set)";
    }
    case "numeric":
      return `${q.answer ?? "?"}${q.unit ? ` ${q.unit}` : ""}${q.tolerance ? ` (within ${q.tolerance})` : ""}`;
    case "poll":
      return "Poll: no right answer";
    default:
      return "";
  }
}

/** Sections of the answer key: a board's categories (by points), or the set in play order. */
function sections(set: QuestionSet): { title?: string; qs: Question[] }[] {
  if (set.format !== "board") return [{ qs: set.questions }];
  const by = new Map<string, Question[]>();
  for (const q of set.questions) {
    const k = q.category || "Other";
    by.set(k, [...(by.get(k) ?? []), q]);
  }
  return [...by].map(([title, qs]) => ({ title, qs: [...qs].sort((a, b) => (a.points ?? 0) - (b.points ?? 0)) }));
}

function plain(set: QuestionSet) {
  const lines = [set.title, ""];
  let n = 0;
  for (const s of sections(set)) {
    if (s.title) lines.push(s.title.toUpperCase());
    for (const q of s.qs) {
      n += 1;
      lines.push(`${n}. ${q.points ? `[${q.points}] ` : ""}${q.prompt}`);
      if (q.type === "multiple_choice") lines.push(`   Choices: ${(q.choices ?? []).map((c, i) => `${LETTERS[i]}. ${c}`).join("   ")}`);
      lines.push(`   Answer: ${answerText(q)}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

/** Host setup: every question and answer in a set, as plain text, for checking it over before a game. */
export function AnswerKey({ set, onClose }: { set: QuestionSet; onClose: () => void }) {
  const text = useMemo(() => plain(set), [set]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  const copy = () => navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  // rendered on <body> so it sits above everything (the options panel would otherwise trap it under the snow)
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card answer-key" role="dialog" aria-label={`Answer key: ${set.title}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 style={{ margin: 0, flex: 1 }}>Answer key <span className="muted small">{set.title} · {set.questions.length} questions</span></h2>
          <button className="btn btn-ghost btn-sm" onClick={copy}>{copied ? <><CheckmarkRegular /> Copied</> : <><CopyRegular /> Copy</>}</button>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><DismissRegular /></button>
        </div>
        <pre className="modal-body answer-key-text">{text}</pre>
      </div>
    </div>,
    document.body,
  );
}
