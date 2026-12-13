import { CheckmarkCircleFilled, CircleRegular } from "@fluentui/react-icons";
import { LETTERS } from "../lib/meta";
import type { LiveQuestion } from "../lib/types";

/** After a choice question closes: change which choices count as correct (scores update instantly). */
export function CorrectEditor({ q, onSet }: { q: LiveQuestion; onSet: (indexes: number[]) => void }) {
  const choices = q.choices ?? [];
  const correct = new Set(q.correct ?? []);
  const toggle = (i: number) => {
    const next = new Set(correct);
    if (next.has(i)) next.delete(i); else next.add(i);
    if (next.size) onSet([...next].sort());
  };
  return (
    <div className="correct-editor">
      <span className="muted small">Counts as correct</span>
      <div className="correct-chips">
        {choices.map((c, i) => (
          <button key={i} className={`correct-chip ${correct.has(i) ? "on" : ""}`} onClick={() => toggle(i)}
            title={correct.has(i) ? `Stop accepting ${c}` : `Also accept ${c}`}>
            {correct.has(i) ? <CheckmarkCircleFilled /> : <CircleRegular />}
            {q.type === "true_false" ? c : LETTERS[i]}
          </button>
        ))}
      </div>
      {q.type === "multiple_choice" && correct.size < choices.length && (
        <button className="btn btn-ghost btn-sm" onClick={() => onSet(choices.map((_, i) => i))}
          title="Throw the question out in everyone's favour: every answer scores">Accept every answer</button>
      )}
      {q.correctChanged && q.originalCorrect && (
        <button className="btn btn-ghost btn-sm" onClick={() => onSet(q.originalCorrect!)}>Reset</button>
      )}
    </div>
  );
}
