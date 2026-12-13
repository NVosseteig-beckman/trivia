import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AddRegular, ArrowDownloadRegular, ArrowLeftRegular, ArrowUploadRegular, BoardRegular, CopyRegular, DeleteRegular,
  DismissRegular, ListRegular, PlayFilled, ReOrderDotsVerticalRegular, ArrowUpRegular, ArrowDownRegular,
  CheckmarkCircleFilled, CircleRegular, WarningRegular, LibraryRegular, GlobeRegular, SearchRegular, CheckboxCheckedRegular,
  CheckboxUncheckedRegular,
} from "@fluentui/react-icons";
import { SilverBar, Wordmark } from "../components/Brand";
import { OverridesForm, SettingsForm, useToast } from "../components/Controls";
import { BoardGrid } from "../components/Board";
import {
  blankQuestion, choiceColor, convertQuestion, DEFAULT_SETTINGS, LETTERS, questionProblems, setProblems, TYPE_INFO,
} from "../lib/meta";
import { store, uid } from "../lib/storage";
import type { Question, QuestionSet, QuestionType, Settings } from "../lib/types";
import { SetCard, useBuiltinSets } from "./HostSetup";

const TYPES = Object.keys(TYPE_INFO) as QuestionType[];

function newSet(format: "sequence" | "board"): QuestionSet {
  return {
    id: uid("set-"),
    title: format === "board" ? "My category board" : "My trivia set",
    description: "",
    format,
    questions: [{ ...blankQuestion("multiple_choice", uid("q-")), ...(format === "board" ? { category: "Category 1" } : {}) }],
  };
}

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function Designer() {
  const { setId } = useParams();
  const nav = useNavigate();
  const { sets: builtin } = useBuiltinSets();
  const [mine, setMine] = useState<QuestionSet[]>(() => store.sets());
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const current = mine.find((s) => s.id === setId) ?? builtin?.find((s) => s.id === setId);

  const save = (s: QuestionSet) => {
    store.saveSet(s);
    setMine(store.sets());
  };
  const create = (format: "sequence" | "board") => {
    const s = newSet(format);
    save(s);
    nav(`/designer/${s.id}`);
  };
  const duplicate = (s: QuestionSet) => {
    const copy: QuestionSet = { ...structuredClone(s), id: uid("set-"), title: `${s.title} (copy)`, builtIn: false };
    save(copy);
    nav(`/designer/${copy.id}`);
    toast.show("Copied. This one is yours to edit.");
  };
  const importFile = async (file: File) => {
    try {
      const raw = JSON.parse(await file.text());
      const list: QuestionSet[] = Array.isArray(raw) ? raw : [raw];
      for (const s of list) {
        if (!Array.isArray(s.questions)) throw new Error("No questions in file");
        save({ ...s, id: uid("set-"), title: s.title || file.name.replace(/\.json$/i, ""),
          questions: s.questions.map((q) => ({ ...q, id: q.id || uid("q-") })) });
      }
      toast.show(`Imported ${list.length === 1 ? `"${list[0].title}"` : `${list.length} sets`}`);
      if (list.length === 1) nav(`/designer/${store.sets()[0].id}`);
    } catch (e) {
      toast.show(`Couldn't import: ${(e as Error).message}`, "error");
    }
  };

  return (
    <div className="page designer">
      <header className="topbar">
        <Link to={current ? "/designer" : "/"} className="btn btn-ghost btn-icon" aria-label="Back"><ArrowLeftRegular /></Link>
        <Wordmark size="sm" />
        <span className="topbar-title">Question designer</span>
        <span className="spacer" />
        <Link to="/host" className="btn btn-ghost"><PlayFilled /> Host a game</Link>
      </header>
      {current ? (
        current.builtIn ? (
          <BuiltinView s={current} onCopy={() => duplicate(current)} />
        ) : (
          <SetEditor key={current.id} initial={current} builtin={builtin ?? []} onSave={save} toast={toast.show}
            onDelete={() => {
              if (!confirm(`Delete "${current.title}"? This can't be undone (export it first if unsure).`)) return;
              store.deleteSet(current.id);
              setMine(store.sets());
              nav("/designer");
            }}
            onDuplicate={() => duplicate(current)} />
        )
      ) : (
        <main className="designer-home">
          <section>
            <div className="section-head">
              <h2>My sets</h2>
              <span className="spacer" />
              <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}><ArrowUploadRegular /> Import JSON</button>
              <button className="btn btn-ghost" onClick={() => create("board")}><BoardRegular /> New board</button>
              <button className="btn btn-primary" onClick={() => create("sequence")}><AddRegular /> New set</button>
              <input ref={fileRef} type="file" accept=".json,application/json" hidden
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ""; }} />
            </div>
            <p className="muted small">Your sets are saved in this browser. Export them to share or to move to another computer.</p>
            <div className="set-grid">
              {mine.map((s) => (
                <SetCard key={s.id} s={s} onClick={() => nav(`/designer/${s.id}`)} actions={
                  <>
                    <button className="btn btn-ghost btn-sm" onClick={() => duplicate(s)}><CopyRegular /> Duplicate</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => download(`${s.title}.json`, JSON.stringify(s, null, 2))}><ArrowDownloadRegular /> Export</button>
                  </>
                } />
              ))}
              {!mine.length && (
                <div className="empty-card">
                  <p><b>No sets yet.</b> Start from scratch, or copy a built-in set below and make it your own.</p>
                </div>
              )}
            </div>
          </section>
          <section>
            <h2>Built-in sets</h2>
            <div className="set-grid">
              {(builtin ?? []).map((s) => (
                <SetCard key={s.id} s={s} onClick={() => nav(`/designer/${s.id}`)} actions={
                  <button className="btn btn-ghost btn-sm" onClick={() => duplicate(s)}><CopyRegular /> Copy &amp; edit</button>
                } />
              ))}
            </div>
          </section>
        </main>
      )}
      <SilverBar />
      {toast.node}
    </div>
  );
}

function BuiltinView({ s, onCopy }: { s: QuestionSet; onCopy: () => void }) {
  return (
    <main className="designer-home">
      <div className="section-head">
        <div>
          <h2>{s.title}</h2>
          <p className="muted">{s.description}</p>
        </div>
        <span className="spacer" />
        <Link className="btn btn-ghost" to={`/host?set=${s.id}`}><PlayFilled /> Play it</Link>
        <button className="btn btn-primary" onClick={onCopy}><CopyRegular /> Copy &amp; edit</button>
      </div>
      <p className="muted small">Built-in sets are read-only. Copy one to change it.</p>
      <ol className="preview-list">
        {s.questions.map((q) => (
          <li key={q.id} className="card">
            <QuestionPreview q={q} />
          </li>
        ))}
      </ol>
    </main>
  );
}

function QuestionPreview({ q }: { q: Question }) {
  return (
    <div className="qp">
      <div className="qp-meta">
        <span className="chip chip-soft">{TYPE_INFO[q.type].label}</span>
        {q.category && <span className="chip chip-soft">{q.category}</span>}
        {(q.points ?? q.settings?.points) !== undefined && <span className="chip chip-red">{q.points ?? q.settings?.points}</span>}
      </div>
      <p className="qp-prompt">{q.prompt}</p>
      {q.choices && q.type !== "true_false" && (
        <ul className="qp-choices">
          {q.choices.map((c, i) => <li key={i} className={q.correct?.includes(i) ? "right" : ""}>{LETTERS[i]}. {c}</li>)}
        </ul>
      )}
      {q.type === "true_false" && <p className="qp-answer">{q.correct?.[0] === 0 ? "True" : "False"}</p>}
      {q.type === "free_text" && <p className="qp-answer">{q.accepted?.join(" · ")}</p>}
      {q.type === "numeric" && <p className="qp-answer">{q.answer}{q.unit ? ` ${q.unit}` : ""}{q.tolerance ? ` (± ${q.tolerance})` : ""}</p>}
      {q.explanation && <p className="muted small">💡 {q.explanation}</p>}
    </div>
  );
}

function SetEditor({ initial, builtin, onSave, onDelete, onDuplicate, toast }: {
  initial: QuestionSet;
  builtin: QuestionSet[];
  onSave: (s: QuestionSet) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  toast: (m: string, tone?: "error" | "info") => void;
}) {
  const [set, setSet] = useState<QuestionSet>(initial);
  const [sel, setSel] = useState(initial.questions[0]?.id ?? null);
  const [picker, setPicker] = useState(false);
  const [showDefaults, setShowDefaults] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = window.setTimeout(() => onSave(set), 300);
    return () => window.clearTimeout(t);
  }, [set]);

  const qs = set.questions;
  const selIndex = qs.findIndex((q) => q.id === sel);
  const selected = qs[selIndex];
  const problems = setProblems(set);
  const board = set.format === "board";

  const update = (patch: Partial<QuestionSet>) => setSet((s) => ({ ...s, ...patch }));
  const updateQ = (q: Question) => update({ questions: qs.map((x) => (x.id === q.id ? q : x)) });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= qs.length || from === to) return;
    const next = [...qs];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    update({ questions: next });
  };
  const add = (type: QuestionType) => {
    const q = blankQuestion(type, uid("q-"));
    if (board) q.category = selected?.category ?? "Category 1";
    const at = selIndex >= 0 ? selIndex + 1 : qs.length;
    update({ questions: [...qs.slice(0, at), q, ...qs.slice(at)] });
    setSel(q.id);
  };
  const remove = (id: string) => {
    const i = qs.findIndex((q) => q.id === id);
    const next = qs.filter((q) => q.id !== id);
    update({ questions: next });
    setSel(next[Math.min(i, next.length - 1)]?.id ?? null);
  };
  const addMany = (items: Question[]) => {
    const fresh = items.map((q) => ({ ...structuredClone(q), id: uid("q-") }));
    update({ questions: [...qs, ...fresh] });
    if (fresh[0]) setSel(fresh[0].id);
    toast(`Added ${fresh.length} question${fresh.length === 1 ? "" : "s"}`);
  };

  const boardPreview = useMemo(() => {
    if (!board) return null;
    const cols = new Map<string, { index: number; points: number; state: "open" }[]>();
    qs.forEach((q, i) => {
      const name = q.category?.trim() || "Misc";
      const col = cols.get(name) ?? [];
      col.push({ index: i, points: Number(q.points ?? q.settings?.points ?? 100 * (col.length + 1)), state: "open" });
      cols.set(name, col);
    });
    return [...cols].map(([name, tiles]) => ({ name, tiles: tiles.sort((a, b) => a.points - b.points) }));
  }, [qs, board]);

  return (
    <main className="editor">
      <div className="editor-head">
        <div className="editor-titles">
          <input className="title-input" value={set.title} onChange={(e) => update({ title: e.target.value })} aria-label="Set title" />
          <input className="desc-input" value={set.description ?? ""} placeholder="Add a short description"
            onChange={(e) => update({ description: e.target.value })} aria-label="Set description" />
        </div>
        <div className="seg" role="radiogroup" aria-label="Format">
          <button className={!board ? "on" : ""} onClick={() => update({ format: "sequence" })}><ListRegular /> Classic</button>
          <button className={board ? "on" : ""} onClick={() => update({ format: "board" })}><BoardRegular /> Board</button>
        </div>
        <button className={`btn btn-ghost ${showDefaults ? "active" : ""}`} onClick={() => setShowDefaults(!showDefaults)}>Game options</button>
        <button className="btn btn-ghost btn-icon" title="Export JSON" onClick={() => download(`${set.title}.json`, JSON.stringify(set, null, 2))}><ArrowDownloadRegular /></button>
        <button className="btn btn-ghost btn-icon" title="Duplicate set" onClick={onDuplicate}><CopyRegular /></button>
        <button className="btn btn-ghost btn-icon danger" title="Delete set" onClick={onDelete}><DeleteRegular /></button>
        <Link className={`btn btn-primary ${problems.length ? "disabled" : ""}`} to={problems.length ? "#" : `/host?set=${set.id}`}
          onClick={(e) => { if (problems.length) { e.preventDefault(); toast(problems[0], "error"); } else onSave(set); }}>
          <PlayFilled /> Play
        </Link>
      </div>
      {showDefaults && (
        <div className="card defaults-card">
          <p className="muted small">Defaults the host starts with when they pick this set. They can still change them before starting.</p>
          <SettingsForm value={{ ...DEFAULT_SETTINGS, ...(set.settings ?? {}) } as Settings} format={set.format ?? "sequence"}
            onChange={(s) => update({ settings: s })} compact />
        </div>
      )}
      {board && boardPreview && (
        <div className="card board-preview">
          <span className="muted small">Board preview: each category is a column; tiles are sorted by points.</span>
          <BoardGrid board={boardPreview} size="sm" onPick={(i) => setSel(qs[i].id)} active={selIndex} />
        </div>
      )}

      <div className="editor-body">
        <div className="q-list-wrap">
          <ol className="q-list">
            {qs.map((q, i) => {
              const bad = questionProblems(q).length > 0 || (board && !q.category?.trim());
              return (
                <li key={q.id} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
                  onDragOver={(e) => { e.preventDefault(); if (drag !== null && drag !== i) { move(drag, i); setDrag(i); } }}
                  className={`q-item ${q.id === sel ? "on" : ""} ${drag === i ? "dragging" : ""}`} onClick={() => setSel(q.id)}>
                  <ReOrderDotsVerticalRegular className="q-grip" />
                  <span className="q-num">{i + 1}</span>
                  <span className="q-item-main">
                    <span className="q-item-prompt">{q.prompt || <i className="muted">New question</i>}</span>
                    <span className="q-item-meta">
                      {TYPE_INFO[q.type].short}
                      {q.category && ` · ${q.category}`}
                      {board && ` · ${q.points ?? q.settings?.points ?? "auto"}`}
                    </span>
                  </span>
                  {bad ? <WarningRegular className="q-bad" title={questionProblems(q)[0] ?? "Needs a category"} /> : null}
                </li>
              );
            })}
          </ol>
          <div className="q-add">
            <span className="muted small">Add a question</span>
            <div className="q-add-types">
              {TYPES.map((t) => (
                <button key={t} className="btn btn-ghost btn-sm" onClick={() => add(t)} title={TYPE_INFO[t].hint}>
                  <AddRegular /> {TYPE_INFO[t].label}
                </button>
              ))}
            </div>
            <button className="btn btn-ghost" onClick={() => setPicker(true)}><LibraryRegular /> Add from question bank…</button>
          </div>
        </div>

        <div className="q-editor-wrap">
          {selected ? (
            <QuestionEditor key={selected.id} q={selected} index={selIndex} count={qs.length} board={board}
              categories={[...new Set(qs.map((q) => q.category).filter(Boolean) as string[])]}
              onChange={updateQ} onRemove={() => remove(selected.id)}
              onMove={(d) => move(selIndex, selIndex + d)}
              onDuplicate={() => {
                const copy = { ...structuredClone(selected), id: uid("q-") };
                update({ questions: [...qs.slice(0, selIndex + 1), copy, ...qs.slice(selIndex + 1)] });
                setSel(copy.id);
              }} />
          ) : (
            <div className="empty-card"><p>No questions yet. Add one on the left.</p></div>
          )}
        </div>
      </div>
      {problems.length > 0 && (
        <div className="problems"><WarningRegular /> {problems.length} thing{problems.length === 1 ? "" : "s"} to fix before playing: {problems[0]}</div>
      )}
      {picker && <BankPicker builtin={builtin} onClose={() => setPicker(false)} onAdd={(items) => { addMany(items); setPicker(false); }} />}
    </main>
  );
}

function QuestionEditor({ q, index, count, board, categories, onChange, onRemove, onMove, onDuplicate }: {
  q: Question;
  index: number;
  count: number;
  board: boolean;
  categories: string[];
  onChange: (q: Question) => void;
  onRemove: () => void;
  onMove: (d: number) => void;
  onDuplicate: () => void;
}) {
  const set = (patch: Partial<Question>) => onChange({ ...q, ...patch });
  const choices = q.choices ?? [];
  const correct = new Set(q.correct ?? []);
  const problems = questionProblems(q);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!q.prompt) promptRef.current?.focus();
  }, []);

  return (
    <div className="q-editor card">
      <div className="q-editor-head">
        <h3>Question {index + 1}</h3>
        <span className="spacer" />
        <button className="btn btn-ghost btn-icon" disabled={index === 0} onClick={() => onMove(-1)} title="Move up"><ArrowUpRegular /></button>
        <button className="btn btn-ghost btn-icon" disabled={index === count - 1} onClick={() => onMove(1)} title="Move down"><ArrowDownRegular /></button>
        <button className="btn btn-ghost btn-icon" onClick={onDuplicate} title="Duplicate"><CopyRegular /></button>
        <button className="btn btn-ghost btn-icon danger" onClick={onRemove} title="Delete"><DeleteRegular /></button>
      </div>

      <div className="seg type-seg" role="radiogroup" aria-label="Question type">
        {TYPES.map((t) => (
          <button key={t} className={q.type === t ? "on" : ""} onClick={() => q.type !== t && onChange(convertQuestion(q, t))} title={TYPE_INFO[t].hint}>
            {TYPE_INFO[t].label}
          </button>
        ))}
      </div>

      <label className="field">
        <span className="field-label">Question <span className="muted small">{q.prompt.length}/400{q.prompt.length > 140 ? " · long for a projector" : ""}</span></span>
        <textarea ref={promptRef} rows={3} maxLength={400} value={q.prompt} placeholder="What's the question?"
          onChange={(e) => set({ prompt: e.target.value })} />
      </label>

      {(q.type === "multiple_choice" || q.type === "poll") && (
        <div className="field">
          <span className="field-label">
            Choices {q.type === "multiple_choice" && <span className="muted small">click the circle to mark the right answer (Ctrl-click to accept several)</span>}
          </span>
          <div className="choice-editor">
            {choices.map((c, i) => {
              const color = choiceColor(q.type, i);
              return (
                <div key={i} className={`choice-edit ${correct.has(i) ? "right" : ""}`}>
                  <span className="choice-letter" style={{ background: color.bg, color: color.fg }}>{LETTERS[i]}</span>
                  <input value={c} maxLength={120} placeholder={`Choice ${LETTERS[i]}`}
                    onChange={(e) => set({ choices: choices.map((x, j) => (j === i ? e.target.value : x)) })} />
                  {q.type === "multiple_choice" && (
                    <button className="mark-right" title={correct.has(i) ? "Correct answer" : "Mark as correct (Ctrl-click to allow several)"}
                      onClick={(e) => {
                        if (!(e.ctrlKey || e.metaKey || e.shiftKey)) return set({ correct: [i] });
                        const next = new Set(correct);
                        if (next.has(i)) { if (next.size > 1) next.delete(i); } else next.add(i);
                        set({ correct: [...next].sort() });
                      }}>
                      {correct.has(i) ? <CheckmarkCircleFilled /> : <CircleRegular />}
                    </button>
                  )}
                  <button className="btn-icon-sm" disabled={choices.length <= 2} title="Remove choice"
                    onClick={() => set({
                      choices: choices.filter((_, j) => j !== i),
                      correct: (q.correct ?? []).filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
                    })}>
                    <DismissRegular />
                  </button>
                </div>
              );
            })}
            {choices.length < 6 && (
              <button className="btn btn-ghost btn-sm" onClick={() => set({ choices: [...choices, ""] })}><AddRegular /> Add choice</button>
            )}
          </div>
        </div>
      )}

      {q.type === "true_false" && (
        <div className="field">
          <span className="field-label">The statement is…</span>
          <div className="seg">
            <button className={q.correct?.[0] === 0 ? "on" : ""} onClick={() => set({ correct: [0] })}>True</button>
            <button className={q.correct?.[0] === 1 ? "on" : ""} onClick={() => set({ correct: [1] })}>False</button>
          </div>
        </div>
      )}

      {q.type === "free_text" && (
        <div className="field">
          <span className="field-label">Accepted answers <span className="muted small">the first one is shown as the answer; capitals, punctuation, "the" and small typos are ignored</span></span>
          <div className="accepted">
            {(q.accepted ?? [""]).map((a, i) => (
              <span key={i} className="accepted-item">
                <input value={a} maxLength={80} placeholder={i === 0 ? "Answer" : "Also accept…"}
                  onChange={(e) => set({ accepted: (q.accepted ?? []).map((x, j) => (j === i ? e.target.value : x)) })} />
                {(q.accepted?.length ?? 0) > 1 && (
                  <button className="btn-icon-sm" onClick={() => set({ accepted: q.accepted!.filter((_, j) => j !== i) })}><DismissRegular /></button>
                )}
              </span>
            ))}
            <button className="btn btn-ghost btn-sm" onClick={() => set({ accepted: [...(q.accepted ?? []), ""] })}><AddRegular /> Another spelling</button>
          </div>
          <label className="inline-check">
            <input type="checkbox" checked={q.fuzzy !== false} onChange={(e) => set({ fuzzy: e.target.checked })} /> Forgive small typos
          </label>
        </div>
      )}

      {q.type === "numeric" && (
        <div className="field-row">
          <label className="field">
            <span className="field-label">Answer</span>
            <input type="number" value={q.answer ?? ""} onChange={(e) => set({ answer: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
          <label className="field">
            <span className="field-label">Counts as right within ±</span>
            <input type="number" min={0} value={q.tolerance ?? 0} onChange={(e) => set({ tolerance: Math.abs(Number(e.target.value)) })} />
          </label>
          <label className="field">
            <span className="field-label">Unit (optional)</span>
            <input value={q.unit ?? ""} maxLength={30} placeholder="e.g. km" onChange={(e) => set({ unit: e.target.value })} />
          </label>
        </div>
      )}

      <div className="field-row">
        <label className="field">
          <span className="field-label">Category {board && <span className="muted small">= board column</span>}</span>
          <input value={q.category ?? ""} list="cat-list" maxLength={40} placeholder={board ? "Required for boards" : "Optional"}
            onChange={(e) => set({ category: e.target.value })} />
          <datalist id="cat-list">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        {board && (
          <label className="field">
            <span className="field-label">Tile value</span>
            <select value={String(q.points ?? q.settings?.points ?? "")}
              onChange={(e) => set({ points: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">Auto (by order)</option>
              {[100, 200, 300, 400, 500, 600, 800, 1000].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        )}
        <label className="field">
          <span className="field-label">Difficulty</span>
          <select value={q.difficulty ?? ""} onChange={(e) => set({ difficulty: e.target.value || undefined })}>
            <option value="">–</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
        </label>
      </div>

      <label className="field">
        <span className="field-label">Fun fact / explanation <span className="muted small">shown when the answer is revealed</span></span>
        <textarea rows={2} maxLength={600} value={q.explanation ?? ""} placeholder="Optional, but people love these"
          onChange={(e) => set({ explanation: e.target.value || undefined })} />
      </label>
      <label className="field">
        <span className="field-label">Image URL <span className="muted small">optional, https only, shown on the big screen</span></span>
        <input value={q.image ?? ""} placeholder="https://…" onChange={(e) => set({ image: e.target.value || undefined })} />
      </label>

      <details className="q-overrides">
        <summary>Options for this question {Object.keys(q.settings ?? {}).length + (q.timeLimit ? 1 : 0) > 0 && <span className="chip chip-soft">custom</span>}</summary>
        <OverridesForm value={{ ...(q.settings ?? {}), ...(q.timeLimit ? { timeLimit: q.timeLimit } : {}), ...(!board && q.points !== undefined ? { points: q.points } : {}) }}
          onChange={(v) => {
            const { timeLimit, points, ...rest } = v;
            set({ settings: Object.keys(rest).length ? rest : undefined, timeLimit: timeLimit as number | undefined,
              points: board ? q.points : (points as number | undefined) });
          }} />
      </details>

      {problems.length > 0 && <p className="form-error"><WarningRegular /> {problems.join(" · ")}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- question bank

interface OtdbCategory { id: number; name: string }

function BankPicker({ builtin, onClose, onAdd }: { builtin: QuestionSet[]; onClose: () => void; onAdd: (q: Question[]) => void }) {
  const [tab, setTab] = useState<"bank" | "otdb">("bank");
  const [picked, setPicked] = useState<Map<string, Question>>(new Map());
  const toggle = (q: Question) => setPicked((m) => {
    const n = new Map(m);
    if (n.has(q.id)) n.delete(q.id); else n.set(q.id, q);
    return n;
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add questions">
        <div className="modal-head">
          <h2>Add questions</h2>
          <div className="seg">
            <button className={tab === "bank" ? "on" : ""} onClick={() => setTab("bank")}><LibraryRegular /> Built-in bank</button>
            <button className={tab === "otdb" ? "on" : ""} onClick={() => setTab("otdb")}><GlobeRegular /> Open Trivia DB</button>
          </div>
          <span className="spacer" />
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><DismissRegular /></button>
        </div>
        <div className="modal-body">
          {tab === "bank" ? <BankTab builtin={builtin} picked={picked} toggle={toggle} /> : <OtdbTab picked={picked} toggle={toggle} />}
        </div>
        <div className="modal-foot">
          <span className="muted">{picked.size} selected</span>
          <span className="spacer" />
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!picked.size} onClick={() => onAdd([...picked.values()])}>
            <AddRegular /> Add {picked.size || ""} question{picked.size === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}

function PickRow({ q, on, toggle }: { q: Question; on: boolean; toggle: () => void }) {
  return (
    <li className={`pick-row ${on ? "on" : ""}`} onClick={toggle}>
      {on ? <CheckboxCheckedRegular className="pick-box" /> : <CheckboxUncheckedRegular className="pick-box" />}
      <QuestionPreview q={q} />
    </li>
  );
}

function BankTab({ builtin, picked, toggle }: { builtin: QuestionSet[]; picked: Map<string, Question>; toggle: (q: Question) => void }) {
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("");
  const [type, setType] = useState("");
  const all = useMemo(() => builtin.flatMap((s) => s.questions.map((q) => ({ ...q, source: s.title }))), [builtin]);
  const cats = useMemo(() => [...new Set(all.map((q) => q.category).filter(Boolean))].sort() as string[], [all]);
  const term = search.toLowerCase();
  const list = all.filter((q) => (!cat || q.category === cat) && (!type || q.type === type)
    && (!term || q.prompt.toLowerCase().includes(term) || q.choices?.some((c) => c.toLowerCase().includes(term))));
  return (
    <>
      <div className="filters">
        <span className="input-icon"><SearchRegular /><input value={search} placeholder="Search questions" onChange={(e) => setSearch(e.target.value)} /></span>
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option>
          {TYPES.map((t) => <option key={t} value={t}>{TYPE_INFO[t].label}</option>)}
        </select>
        <span className="muted small">{list.length} questions</span>
      </div>
      <ul className="pick-list">
        {list.map((q) => <PickRow key={q.id} q={q} on={picked.has(q.id)} toggle={() => toggle(q)} />)}
      </ul>
    </>
  );
}

const OTDB_FAVORITES = [9, 17, 18, 19, 30, 22, 23, 11, 12, 15];

function OtdbTab({ picked, toggle }: { picked: Map<string, Question>; toggle: (q: Question) => void }) {
  const [cats, setCats] = useState<OtdbCategory[]>([]);
  const [cat, setCat] = useState(17);
  const [difficulty, setDifficulty] = useState("");
  const [type, setType] = useState("");
  const [amount, setAmount] = useState(10);
  const [results, setResults] = useState<Question[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/opentdb/categories").then((r) => r.json()).then((c: OtdbCategory[]) => {
      if (Array.isArray(c)) setCats([...c].sort((a, b) => (OTDB_FAVORITES.includes(b.id) ? 1 : 0) - (OTDB_FAVORITES.includes(a.id) ? 1 : 0)));
    }).catch(() => setError("Open Trivia DB isn't reachable from the server right now."));
  }, []);

  const fetchQs = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/opentdb/questions?amount=${amount}&category=${cat}&difficulty=${difficulty}&type=${type}`);
      const body = await r.json();
      if (!r.ok) throw new Error(body.detail ?? "Request failed");
      setResults((prev) => [...body, ...prev.filter((q) => picked.has(q.id))]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="filters">
        <select value={cat} onChange={(e) => setCat(Number(e.target.value))}>
          <option value={0}>Any category</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name.replace("Entertainment: ", "").replace("Science: ", "Science: ")}</option>)}
        </select>
        <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
          <option value="">Any difficulty</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Any type</option><option value="multiple">Multiple choice</option><option value="boolean">True / false</option>
        </select>
        <select value={amount} onChange={(e) => setAmount(Number(e.target.value))}>
          {[5, 10, 20, 30, 50].map((n) => <option key={n} value={n}>{n} questions</option>)}
        </select>
        <button className="btn btn-primary" disabled={busy} onClick={fetchQs}>{busy ? "Fetching…" : "Fetch"}</button>
      </div>
      <p className="muted small">
        Community questions from <a href="https://opentdb.com" target="_blank" rel="noreferrer">opentdb.com</a> (CC BY-SA 4.0).
        Quality varies, so skim before adding. Imported questions keep their attribution. One fetch every 5 seconds.
      </p>
      {error && <p className="form-error">{error}</p>}
      <ul className="pick-list">
        {results.map((q) => <PickRow key={q.id} q={q} on={picked.has(q.id)} toggle={() => toggle(q)} />)}
      </ul>
    </>
  );
}
