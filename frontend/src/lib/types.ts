export type QuestionType = "multiple_choice" | "true_false" | "free_text" | "numeric" | "poll";
export type Phase = "lobby" | "board" | "question" | "locked" | "reveal" | "leaderboard" | "final";
export type Role = "host" | "display" | "player";

/** A question as stored in a set (designer / JSON files). */
export interface Question {
  id: string;
  type: QuestionType;
  prompt: string;
  choices?: string[];
  correct?: number[];
  accepted?: string[];
  fuzzy?: boolean;
  answer?: number;
  tolerance?: number;
  unit?: string;
  explanation?: string;
  category?: string;
  difficulty?: string;
  image?: string;
  source?: string;
  timeLimit?: number;
  points?: number;
  settings?: Partial<Record<string, number | boolean>>;
}

export type SetFormat = "sequence" | "board";

export interface QuestionSet {
  id: string;
  title: string;
  description?: string;
  format?: SetFormat;
  settings?: Partial<Settings>;
  questions: Question[];
  builtIn?: boolean;
  updated?: number;
}

export interface Settings {
  timeLimit: number;
  points: number;
  speedBonus: boolean;
  allowAnswerChange: boolean;
  shuffleChoices: boolean;
  closestWins: boolean;
  showResponsesOnDisplay: boolean;
  autoReveal: boolean;
  allAnsweredSeconds: number;
  leaderboardEvery: number;
  showQuestionOnPhones: boolean;
  showJoinOnDisplay: boolean;
  allowLateJoin: boolean;
  maxPlayers: number;
  boardPicker: "host" | "player";
  autoAdvanceSeconds: number;
  wrongPenalty: boolean;
  holidayTheme: boolean;
  snowfall: boolean;
}

export interface TimerView {
  deadline: number;
  remaining: number;
  paused: boolean;
  total: number;
  allIn: boolean;
}

export interface LiveQuestion {
  index: number;
  count: number;
  id: string;
  type: QuestionType;
  prompt: string;
  category?: string;
  image?: string;
  unit?: string;
  points: number;
  timeLimit: number;
  allowAnswerChange: boolean;
  closestWins?: boolean;
  skipped: boolean;
  choices?: string[];
  // after reveal (always for host)
  explanation?: string;
  correct?: number[];
  correctChanged?: boolean;
  originalCorrect?: number[];
  accepted?: string[];
  answerText?: string;
  answer?: number;
  tolerance?: number;
  closest?: { value: number; names: string[]; count: number };
}

export interface Breakdown {
  answered: number;
  counts?: number[];
  groups?: { key: string; text: string; count: number; correct?: boolean }[];
  groupCount?: number;
  values?: number[];
  median?: number;
  min?: number;
  max?: number;
}

/** A finished game as kept in the host's history (see GET /api/rooms/{code}/summary). */
export interface GameSummary {
  id: string;
  code: string;
  title: string;
  setId: string;
  format: "sequence" | "board";
  startedAt: number;
  endedAt: number;
  finished: boolean;
  players: { id: string; name: string; avatar: string; score: number; rank: number; bot: boolean; adjust: number }[];
  questions: {
    index: number;
    type: QuestionType;
    prompt: string;
    category?: string;
    points: number;
    skipped: boolean;
    answered: number;
    answerText: string;
    choices?: string[];
    correct?: number[];
    counts?: number[];
    correctCount: number;
    /** playerId -> answer label, correct, points */
    answers: Record<string, { a: string; c: boolean; p: number }>;
  }[];
}

export interface LeaderRow {
  id: string;
  name: string;
  avatar: string;
  score: number;
  rank: number;
  prevRank?: number;
  delta: number;
  streak: number;
}

export interface BoardTile {
  index: number;
  points: number;
  state: "open" | "played" | "skipped";
}

export interface BoardColumn {
  name: string;
  tiles: BoardTile[];
}

export interface PlayerSummary {
  id: string;
  name: string;
  avatar: string;
  connected: boolean;
  bot?: boolean;
  score?: number;
  adjust?: number;
  rank?: number;
  streak?: number;
  answered?: boolean;
  answer?: number | string;
  answeredIn?: number;
  result?: { correct: boolean; points: number };
}

export interface GameState {
  type: "state";
  role: Role;
  now: number;
  code: string;
  title: string;
  phase: Phase;
  qIndex: number;
  qCount: number;
  playerCount: number;
  activeCount: number;
  answeredCount: number;
  showQuestionOnPhones: boolean;
  showJoin?: boolean;
  timer?: TimerView;
  /** Board format: countdown back to the board after a reveal/leaderboard. */
  autoAdvance?: { deadline: number | null; paused: boolean; remaining: number; total: number };
  /** Board format: the open tile the host is pointing at. */
  hover?: number;
  /** A finished question the host is showing everyone again (display: with results; player: with their answer). */
  recap?: {
    question: LiveQuestion;
    breakdown?: Breakdown;
    answer?: number | string | null;
    result?: { correct: boolean; points: number } | null;
  };
  /** Host: index of the question currently being shown again. */
  recapIndex?: number;
  question?: LiveQuestion;
  format?: SetFormat;
  board?: BoardColumn[];
  picker?: { id: string; name: string; avatar: string } | null;
  /** Board games, from the reveal on: the fastest correct player, who picks the next tile. */
  fastest?: { id: string; name: string; avatar: string };
  /** Final results: the host is showing the score chart on the big screen. */
  scoreChart?: boolean;
  scoreHistory?: ScoreHistory;
  // player
  me?: {
    id: string;
    name: string;
    avatar: string;
    score: number;
    rank?: number;
    streak: number;
    answer?: number | string;
    result?: { correct: boolean; points: number; missed?: boolean };
    ahead?: { name: string; gap: number };
  };
  avatars?: string[];
  avatarGroups?: AvatarGroup[];
  look?: { holiday: boolean; snow: boolean };
  // display / host
  players?: PlayerSummary[];
  showResponses?: boolean;
  breakdown?: Breakdown;
  leaderboard?: LeaderRow[];
  // host
  settings?: Settings;
  questions?: { index: number; type: QuestionType; prompt: string; category?: string; status: string }[];
  nextQuestion?: { index: number; type: QuestionType; prompt: string };
  leaderboardDue?: boolean;
  graded?: boolean;
  overrides?: Record<string, boolean>;
}

export interface AvatarGroup {
  id: string;
  label: string;
  avatars: string[];
}

export interface ScoreHistory {
  labels: string[];
  series: { id: string; name: string; avatar: string; bot: boolean; rank: number; points: number[] }[];
}
