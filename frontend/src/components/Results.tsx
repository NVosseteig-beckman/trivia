import { CheckmarkCircleFilled, DismissCircleFilled, CheckmarkFilled, DismissFilled } from "@fluentui/react-icons";
import { choiceColor, fmtNumber, LETTERS } from "../lib/meta";
import type { Breakdown, LiveQuestion } from "../lib/types";
import { Num } from "./AnimatedNumber";

function pct(n: number, total: number) {
  return total > 0 ? Math.round((n / total) * 100) : 0;
}

/** Answer choices as colored tiles, optionally with live response bars and the correct answer highlighted. */
export function ChoiceGrid({ q, breakdown, revealed, size = "lg", mark }: {
  q: LiveQuestion;
  breakdown?: Breakdown;
  revealed: boolean;
  size?: "lg" | "md";
  /** Tick the correct choice without dimming the others (the host's private view). */
  mark?: boolean;
}) {
  const choices = q.choices ?? [];
  const counts = breakdown?.counts;
  const total = breakdown?.answered ?? 0;
  const correct = new Set(q.correct ?? []);
  const showCorrect = revealed && q.type !== "poll";
  return (
    <div className={`choice-grid choice-grid-${size} n${choices.length} ${q.type} ${counts ? "with-bars" : ""}`}>
      {choices.map((text, i) => {
        const color = choiceColor(q.type, i);
        const isRight = correct.has(i);
        const dim = showCorrect && !isRight;
        const share = counts ? pct(counts[i], total) : 0;
        return (
          <div key={i} className={`choice-tile ${counts ? "bars" : ""} ${dim ? "dim" : ""} ${showCorrect && isRight ? "right" : ""}`}
            style={{ ["--c" as string]: color.bg, ["--fg" as string]: color.fg }}
            title={counts ? `${LETTERS[i]}. ${text}: ${counts[i]} of ${total} (${share}%)` : undefined}>
            {counts && <div className="choice-fill" style={{ transform: `scaleX(${share / 100})` }} />}
            <span className="choice-letter">{q.type === "true_false" ? (i === 0 ? "T" : "F") : LETTERS[i]}</span>
            <span className="choice-text">{text}</span>
            {counts && (
              <span className="choice-count">
                <b><Num value={share} format={(n) => `${n}%`} /></b>
                <small><Num value={counts[i]} /></small>
              </span>
            )}
            {(showCorrect || (mark && q.type !== "poll")) && isRight && <CheckmarkCircleFilled className="choice-check" />}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The reveal graphic for choice questions: one column per answer, height = share of the votes. Each column carries
 * its letter and answer text (identity never by color alone), values sit above the bars in text ink, and the correct
 * answer gets a check and a "Correct" label.
 */
export function ResultsChart({ q, breakdown }: { q: LiveQuestion; breakdown?: Breakdown }) {
  const choices = q.choices ?? [];
  const counts = breakdown?.counts ?? choices.map(() => 0);
  const total = breakdown?.answered ?? 0;
  const max = Math.max(1, ...counts);
  const poll = q.type === "poll";
  const correct = new Set(q.correct ?? []);
  const summary = choices.map((c, i) => `${LETTERS[i]} ${c}: ${pct(counts[i], total)}%`).join(", ");
  return (
    <figure className={`results-chart n${choices.length}`} aria-label={`Responses: ${summary}`}>
      <div className="rc-plot" style={{ gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }}>
        {choices.map((text, i) => {
          const color = choiceColor(q.type, i);
          const right = !poll && correct.has(i);
          return (
            <div key={i} className={`rc-col ${right ? "right" : ""} ${!poll && !right ? "dim" : ""}`}
              title={`${LETTERS[i]}. ${text}: ${counts[i]} of ${total} (${pct(counts[i], total)}%)`}>
              <div className="rc-value">
                <b><Num value={pct(counts[i], total)} fromZero duration={1100} format={(n) => `${n}%`} /></b>
                <small><Num value={counts[i]} fromZero duration={1100} /> {counts[i] === 1 ? "vote" : "votes"}</small>
              </div>
              <div className="rc-bar" style={{ ["--c" as string]: color.bg, ["--h" as string]: counts[i] / max, ["--d" as string]: `${i * 90}ms` }} />
            </div>
          );
        })}
      </div>
      <div className="rc-labels" style={{ gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }}>
        {choices.map((text, i) => {
          const color = choiceColor(q.type, i);
          const right = !poll && correct.has(i);
          return (
            <div key={i} className={`rc-label ${!poll && !right ? "dim" : ""}`}>
              <span className="choice-letter" style={{ background: color.bg, color: color.fg }}>
                {q.type === "true_false" ? (i === 0 ? "T" : "F") : LETTERS[i]}
              </span>
              <span className="rc-text">{text}</span>
              {right && <span className="rc-correct"><CheckmarkCircleFilled /> Correct</span>}
            </div>
          );
        })}
      </div>
    </figure>
  );
}

export function FreeTextGroups({ breakdown, revealed, onToggle, limit = 24 }: {
  breakdown?: Breakdown;
  revealed: boolean;
  onToggle?: (key: string, correct: boolean) => void;
  limit?: number;
}) {
  const groups = breakdown?.groups ?? [];
  if (!groups.length) return <p className="muted center">No answers yet</p>;
  const max = Math.max(...groups.map((g) => g.count));
  return (
    <div className="ft-groups">
      {groups.slice(0, limit).map((g) => (
        <div key={g.key} className={`ft-group ${revealed ? (g.correct ? "right" : "wrong") : ""}`}
          style={{ ["--w" as string]: `${(g.count / max) * 100}%` }}>
          <span className="ft-text">{g.text}</span>
          <span className="ft-count"><Num value={g.count} /></span>
          {revealed && !onToggle && (g.correct ? <CheckmarkCircleFilled className="ft-mark" /> : <DismissCircleFilled className="ft-mark" />)}
          {onToggle && revealed && (
            <span className="ft-toggle" role="group" aria-label="Mark answer">
              <button className={g.correct ? "on right" : ""} onClick={() => onToggle(g.key, true)} title="Count as correct">
                <CheckmarkFilled />
              </button>
              <button className={!g.correct ? "on wrong" : ""} onClick={() => onToggle(g.key, false)} title="Count as wrong">
                <DismissFilled />
              </button>
            </span>
          )}
        </div>
      ))}
      {(breakdown?.groupCount ?? 0) > limit && <p className="muted small">+{(breakdown!.groupCount ?? 0) - limit} more</p>}
    </div>
  );
}

/** Every numeric guess as a dot on a line, with the answer marked once revealed. */
export function NumberStrip({ q, breakdown, revealed }: { q: LiveQuestion; breakdown?: Breakdown; revealed: boolean }) {
  const values = breakdown?.values ?? [];
  if (!values.length) return <p className="muted center">No guesses yet</p>;
  const points = revealed && q.answer !== undefined ? [...values, q.answer] : values;
  // Trim wild outliers so the interesting part of the distribution stays readable.
  const sorted = [...points].sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.05)];
  const hi = sorted[Math.ceil(sorted.length * 0.95) - 1];
  let min = Math.min(lo, revealed && q.answer !== undefined ? q.answer : lo);
  let max = Math.max(hi, revealed && q.answer !== undefined ? q.answer : hi);
  if (min === max) { min -= 1; max += 1; }
  const pad = (max - min) * 0.08;
  min -= pad; max += pad;
  const x = (v: number) => `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100))}%`;
  const closest = new Set(q.closest ? [q.closest.value] : []);
  return (
    <div className="num-strip">
      <div className="num-line">
        {values.map((v, i) => (
          <span key={i} className={`num-dot ${revealed && closest.has(v) ? "closest" : ""}`}
            style={{ left: x(v), top: `${30 + ((i * 37) % 40)}%` }} title={fmtNumber(v)} />
        ))}
        {revealed && q.answer !== undefined && (
          <span className="num-answer" style={{ left: x(q.answer) }}>
            <span>{q.answerText}</span>
          </span>
        )}
      </div>
      <div className="num-scale">
        <span>{fmtNumber(Math.round(min))}</span>
        {breakdown?.median !== undefined && <span>median guess <b>{fmtNumber(breakdown.median)}</b></span>}
        <span>{fmtNumber(Math.round(max))}</span>
      </div>
    </div>
  );
}

export function ResponsesView({ q, breakdown, revealed, onToggle, size, mark }: {
  q: LiveQuestion;
  breakdown?: Breakdown;
  revealed: boolean;
  onToggle?: (key: string, correct: boolean) => void;
  size?: "lg" | "md";
  mark?: boolean;
}) {
  if (q.type === "free_text") return <FreeTextGroups breakdown={breakdown} revealed={revealed} onToggle={onToggle} />;
  if (q.type === "numeric") return <NumberStrip q={q} breakdown={breakdown} revealed={revealed} />;
  return <ChoiceGrid q={q} breakdown={breakdown} revealed={revealed} size={size} mark={mark} />;
}
