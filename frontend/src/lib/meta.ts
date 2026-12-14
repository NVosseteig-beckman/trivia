import type { Question, QuestionSet, QuestionType, Settings } from "./types";

export const APP_NAME = "Trivia";

/**
 * Answer colors (tiles and result charts): the BCLS secondary palette (Industrial Design Style Guide, p. 8), in an
 * order checked with the dataviz palette validator: every neighbouring pair stays distinguishable for deutan/protan
 * color vision. Navy and plum sit below the chart lightness band, so every answer also carries its letter and label.
 */
export const CHOICE_COLORS = [
  { bg: "#0D426A", fg: "#FFFFFF" }, // A navy   PMS 7694 C
  { bg: "#008775", fg: "#FFFFFF" }, // B teal   PMS 327 C
  { bg: "#6F295B", fg: "#FFFFFF" }, // C plum   PMS 7651 C
  { bg: "#E28431", fg: "#1F2328" }, // D orange PMS 7413 C
  { bg: "#0098CE", fg: "#FFFFFF" }, // E blue   PMS 801 C
  { bg: "#73B744", fg: "#1F2328" }, // F green  PMS 360 C
];
export const TF_COLORS = [CHOICE_COLORS[1], CHOICE_COLORS[2]];
export const LETTERS = "ABCDEF";

export function choiceColor(type: QuestionType, i: number) {
  return type === "true_false" ? TF_COLORS[i] : CHOICE_COLORS[i % CHOICE_COLORS.length];
}

export const TYPE_INFO: Record<QuestionType, { label: string; short: string; hint: string }> = {
  multiple_choice: { label: "Multiple choice", short: "Choice", hint: "Pick one of 2–6 options" },
  true_false: { label: "True / false", short: "T/F", hint: "Two buttons, one right answer" },
  free_text: { label: "Free response", short: "Text", hint: "Players type a short answer; typos forgiven" },
  numeric: { label: "Number", short: "Number", hint: "Closest guess wins; great for estimates" },
  poll: { label: "Poll", short: "Poll", hint: "No right answer, no points: just for fun" },
};

export function blankQuestion(type: QuestionType, id: string): Question {
  switch (type) {
    case "multiple_choice":
      return { id, type, prompt: "", choices: ["", "", "", ""], correct: [0] };
    case "true_false":
      return { id, type, prompt: "", correct: [0] };
    case "free_text":
      return { id, type, prompt: "", accepted: [""] };
    case "numeric":
      return { id, type, prompt: "", answer: 0, tolerance: 0, unit: "" };
    case "poll":
      return { id, type, prompt: "", choices: ["", ""] };
  }
}

/** Convert a question between types, keeping what still makes sense. */
export function convertQuestion(q: Question, type: QuestionType): Question {
  const next = blankQuestion(type, q.id);
  const keep = { prompt: q.prompt, explanation: q.explanation, category: q.category, difficulty: q.difficulty,
    image: q.image, settings: q.settings, timeLimit: q.timeLimit, points: q.points };
  if ((type === "multiple_choice" || type === "poll") && q.choices && q.type !== "true_false") {
    next.choices = [...q.choices];
    if (type === "multiple_choice") next.correct = q.correct?.length ? [...q.correct] : [0];
  }
  return { ...next, ...keep };
}

export function questionProblems(q: Question): string[] {
  const out: string[] = [];
  if (!q.prompt.trim()) out.push("Write the question");
  if (q.type === "multiple_choice" || q.type === "poll") {
    const choices = q.choices ?? [];
    if (choices.length < 2) out.push("Add at least two choices");
    if (choices.some((c) => !c.trim())) out.push("Fill in every choice");
    if (q.type === "multiple_choice" && !(q.correct ?? []).length) out.push("Mark the right answer");
  }
  if (q.type === "free_text" && !(q.accepted ?? []).some((a) => a.trim())) out.push("Add an accepted answer");
  if (q.type === "numeric" && (q.answer === undefined || Number.isNaN(Number(q.answer)))) out.push("Enter the answer");
  return out;
}

export function setProblems(s: QuestionSet): string[] {
  const out: string[] = [];
  if (!s.questions.length) out.push("Add some questions");
  s.questions.forEach((q, i) => {
    const p = questionProblems(q);
    if (p.length) out.push(`Q${i + 1}: ${p[0]}`);
  });
  if (s.format === "board" && s.questions.some((q) => !q.category?.trim()))
    out.push("Board sets need a category on every question (it's the column)");
  return out;
}

/** Strip empty choices/answers before sending a set to the server. */
export function cleanSetForPlay(s: QuestionSet): QuestionSet {
  return {
    ...s,
    questions: s.questions.map((q) => ({
      ...q,
      accepted: q.accepted?.filter((a) => a.trim()),
    })),
  };
}

// ---------------------------------------------------------------- settings schema

export interface SettingDef {
  key: keyof Settings;
  label: string;
  help?: string;
  kind: "bool" | "number" | "select";
  options?: [number | string, string][];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  group: "Timing" | "Scoring" | "Big screen" | "Players" | "Board" | "Holiday look";
  /** Only shown while the seasonal (winter) theme is available. */
  seasonal?: boolean;
  /** Can be overridden per question in the designer. */
  perQuestion?: boolean;
  formats?: ("sequence" | "board")[];
}

/**
 * Every game option, described once. The host setup screen, the live settings drawer and the designer's
 * per-question overrides are all rendered from this list, so a new option is one entry here plus its handling in the
 * backend (game.py DEFAULT_SETTINGS).
 */
export const SETTINGS: SettingDef[] = [
  { key: "timeLimit", label: "Time per question", kind: "number", min: 5, max: 600, step: 5, unit: "s", group: "Timing", perQuestion: true },
  {
    key: "allAnsweredSeconds", label: "When everyone has answered", kind: "select", group: "Timing",
    options: [[0, "End right away"], [5, "Wrap up in 5 seconds"], [10, "Wrap up in 10 seconds"], [15, "Wrap up in 15 seconds"], [-1, "Keep the full timer"]],
  },
  { key: "autoReveal", label: "Reveal the answer when time's up", help: "Off: wait for you to press Reveal", kind: "bool", group: "Timing" },
  { key: "points", label: "Points per question", kind: "number", min: 0, max: 100000, step: 100, group: "Scoring", perQuestion: true, formats: ["sequence"] },
  { key: "speedBonus", label: "Speed bonus", help: "Correct answers score 50–100% depending on speed", kind: "bool", group: "Scoring", perQuestion: true },
  { key: "wrongPenalty", label: "Wrong answers lose points", help: "Classic board rules: a wrong answer costs its value", kind: "bool", group: "Scoring" },
  { key: "closestWins", label: "Closest number guess always scores", help: "Number questions: the nearest guess counts as correct even outside the allowed margin", kind: "bool", group: "Scoring", perQuestion: true },
  { key: "allowAnswerChange", label: "Players can change their answer", help: "Until time is up", kind: "bool", group: "Players", perQuestion: true },
  { key: "shuffleChoices", label: "Shuffle answer choices", kind: "bool", group: "Players", perQuestion: true },
  { key: "showQuestionOnPhones", label: "Show the question on phones", kind: "bool", group: "Players" },
  { key: "allowLateJoin", label: "Allow joining mid-game", kind: "bool", group: "Players" },
  { key: "showJoinOnDisplay", label: "Keep the join QR code on the big screen", help: "For late joiners; also a quick toggle on the host screen", kind: "bool", group: "Big screen" },
  { key: "showResponsesOnDisplay", label: "Always show live responses on the big screen", help: "Off: you can still show them per question", kind: "bool", group: "Big screen" },
  {
    key: "leaderboardEvery", label: "Show the leaderboard", kind: "select", group: "Big screen",
    options: [[1, "After every question"], [2, "Every 2 questions"], [3, "Every 3 questions"], [5, "Every 5 questions"], [10, "Every 10 questions"], [0, "Only at the end"]],
  },
  {
    key: "autoAdvanceSeconds", label: "Back to the board automatically", kind: "select", group: "Board", formats: ["board"],
    help: "After the answer (and leaderboard). You can pause it each time",
    options: [[7, "After 7 seconds"], [5, "After 5 seconds"], [10, "After 10 seconds"], [15, "After 15 seconds"], [0, "Off: wait for me"]],
  },
  {
    key: "boardPicker", label: "Who picks the next tile", kind: "select", group: "Board", formats: ["board"],
    options: [["host", "The host"], ["player", "Fastest correct player (on their phone)"]],
  },
  { key: "holidayTheme", label: "Holiday theme", help: "Winter colors and decorations on every screen", kind: "bool", group: "Holiday look", seasonal: true },
  { key: "snowfall", label: "Falling snowflakes", help: "Turn off to keep the theme without the animation", kind: "bool", group: "Holiday look", seasonal: true },
];

export const DEFAULT_SETTINGS: Settings = {
  timeLimit: 20,
  points: 1000,
  speedBonus: true,
  allowAnswerChange: true,
  shuffleChoices: false,
  closestWins: false,
  showResponsesOnDisplay: false,
  autoReveal: true,
  allAnsweredSeconds: 0,
  leaderboardEvery: 10,
  showQuestionOnPhones: true,
  allowLateJoin: true,
  showJoinOnDisplay: false,
  maxPlayers: 250,
  boardPicker: "host",
  autoAdvanceSeconds: 7,
  wrongPenalty: false,
  holidayTheme: true,
  snowfall: true,
};

export function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export function fmtNumber(n: number) {
  if (Number.isInteger(n) && Math.abs(n) >= 1000 && Math.abs(n) < 10000) return String(n); // years: 1969, not 1,969
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumSignificantDigits: 6 });
}

export function joinUrl(code: string) {
  return `${location.origin}/${code}`;
}

export function prettyHost() {
  return location.host.replace(/^www\./, "");
}
