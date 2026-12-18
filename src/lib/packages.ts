import { buildChallenges, challengeCorrect, exerciseChallenges, strategies, validateExercise, type Challenge, type ExerciseContent, type ExerciseProgress, type Strategy, type SynonymMode, type WordMark } from "./exercises";

/**
 * A practice package walks students through one passage in a fixed order:
 * two reads (the first with discussion), three strategies with the original
 * passage available, the same three strategies again without it, then a summary
 * where any round can be retried for 100%.
 */
export const STRATEGY_COUNT = 3;
export const MAX_DISCUSSION = 8;
export const MAX_DISCUSSION_LENGTH = 300;

/** One gamification of the package passage. Fields mirror a single practice's game settings. */
export interface PackageStrategy {
  strategy: Strategy;
  targetWords?: string[];
  priorityWords?: string[];
  marks?: WordMark[];
  sentenceMarks?: number[];
  wordCount?: number;
  synonymMode?: SynonymMode;
  /** Saved manifest: assigned packages keep these puzzles even if selection rules change. */
  challenges?: Challenge[];
}
export interface PracticePackage { discussion: string[]; strategies: PackageStrategy[] }

export type ReadKey = "read1"|"read2";
export type RoundKey = "s1"|"s2"|"s3"|"r1"|"r2"|"r3";
export type StepKey = ReadKey|RoundKey|"summary";
export interface PackageStep { key: StepKey; kind: "read"|"strategy"|"recall"|"summary"; strategy?: number; title: string; detail: string }
export const packageSteps: PackageStep[] = [
  {key:"read1",kind:"read",title:"First read",detail:"Read along and talk it over"},
  {key:"read2",kind:"read",title:"Second read",detail:"Read it again on your own"},
  {key:"s1",kind:"strategy",strategy:0,title:"Strategy 1",detail:"Original passage available"},
  {key:"s2",kind:"strategy",strategy:1,title:"Strategy 2",detail:"Original passage available"},
  {key:"s3",kind:"strategy",strategy:2,title:"Strategy 3",detail:"Original passage available"},
  {key:"r1",kind:"recall",strategy:0,title:"Recall 1",detail:"Strategy 1 from memory"},
  {key:"r2",kind:"recall",strategy:1,title:"Recall 2",detail:"Strategy 2 from memory"},
  {key:"r3",kind:"recall",strategy:2,title:"Recall 3",detail:"Strategy 3 from memory"},
  {key:"summary",kind:"summary",title:"Finish",detail:"Check scores, retry for 100%"},
];
export const roundKeys: RoundKey[] = ["s1","s2","s3","r1","r2","r3"];
export const stepIndex = (key: StepKey) => packageSteps.findIndex(step=>step.key===key);

export const isPackage = (content: ExerciseContent): content is ExerciseContent & {package: PracticePackage} => Boolean(content.package);

/** The single-game content for one strategy of a package, used by the player, studio and narration. */
export function strategyContent(content: ExerciseContent, index: number): ExerciseContent {
  const strategy = content.package!.strategies[index];
  const { package: _package, marks: _m, sentenceMarks: _s, wordCount: _w, synonymMode: _y, priorityWords: _p, challenges: _c, ...base } = content;
  const round: ExerciseContent = { ...base, targetWords: strategy.targetWords ?? [], strategy: strategy.strategy };
  if (strategy.marks?.length) round.marks = strategy.marks;
  if (strategy.sentenceMarks?.length) round.sentenceMarks = strategy.sentenceMarks;
  if (strategy.wordCount !== undefined) round.wordCount = strategy.wordCount;
  if (strategy.synonymMode) round.synonymMode = strategy.synonymMode;
  if (strategy.priorityWords?.length) round.priorityWords = strategy.priorityWords;
  round.challenges = strategy.challenges ?? buildChallenges(round);
  return round;
}
/** Settings a studio round hands back, stored as one strategy of the package. */
export function strategyFrom(content: ExerciseContent): PackageStrategy {
  const result: PackageStrategy = { strategy: content.strategy };
  if (content.targetWords.length) result.targetWords = content.targetWords;
  if (content.priorityWords?.length) result.priorityWords = content.priorityWords;
  if (content.marks?.length) result.marks = content.marks;
  if (content.sentenceMarks?.length) result.sentenceMarks = content.sentenceMarks;
  if (content.wordCount !== undefined) result.wordCount = content.wordCount;
  if (content.strategy === "synonym") result.synonymMode = content.synonymMode ?? "clue";
  return result;
}
/** Adds saved puzzle manifests to every strategy; the package's own `strategy`/`challenges` mirror strategy 1 for older readers. */
export function finalizePackage(content: ExerciseContent): ExerciseContent {
  const pkg = content.package!;
  const withManifest = pkg.strategies.map((strategy, index) => {
    const round = strategyContent({ ...content, package: { ...pkg, strategies: pkg.strategies.map((s, i) => i === index ? { ...s, challenges: undefined } : s) } }, index);
    return { ...strategy, challenges: buildChallenges(round) };
  });
  const discussion = pkg.discussion.map(question => question.trim()).filter(Boolean);
  const { marks: _m, sentenceMarks: _s, wordCount: _w, synonymMode: _y, priorityWords: _p, ...base } = content;
  return { ...base, strategy: withManifest[0].strategy, targetWords: [], package: { discussion, strategies: withManifest }, challenges: withManifest[0].challenges };
}
export function validatePackage(content: ExerciseContent): string {
  const pkg = content.package;
  if (!pkg) return "This is not a practice package.";
  if (!content.title.trim() || content.title.length > 120) return "Give the package a title of up to 120 characters.";
  if (content.passage.trim().length < 40 || content.passage.length > 20000) return "Enter a passage between 40 and 20,000 characters.";
  if (pkg.discussion.length > MAX_DISCUSSION) return `Use up to ${MAX_DISCUSSION} discussion questions.`;
  if (pkg.discussion.some(question => question.trim().length > MAX_DISCUSSION_LENGTH)) return `Keep each discussion question under ${MAX_DISCUSSION_LENGTH} characters.`;
  if (pkg.strategies.length !== STRATEGY_COUNT) return `A package needs exactly ${STRATEGY_COUNT} strategies.`;
  const games = pkg.strategies.map(strategy => strategy.strategy);
  if (new Set(games).size !== games.length) return "Each strategy must use a different game.";
  for (let index = 0; index < STRATEGY_COUNT; index++) {
    const round = strategyContent({ ...content, package: { ...pkg, strategies: pkg.strategies.map(s => ({ ...s, challenges: undefined })) } }, index);
    const problem = validateExercise(round);
    if (problem) return `Strategy ${index + 1} (${strategies[round.strategy].name}): ${problem}`;
  }
  return "";
}

/** One play-through of a gamified round. `firstTry` records whether each word's first answer in this try was right. */
export interface RoundProgress {
  answers: Record<string, string>;
  hints: number[];
  /** 1 for the first try; a retry starts the next number with empty answers. */
  try: number;
  firstTry: Record<string, boolean>;
  /** First-try scores of finished tries, oldest first. */
  scores: { correct: number; total: number }[];
  /** Times the original passage was opened during this round, and for how long in total. */
  originalViews?: number;
  originalMs?: number;
}
export interface PackageProgress {
  step: StepKey;
  /** Completion times of the two reads. */
  reads: Partial<Record<ReadKey, string>>;
  /** Optional notes for the first-read discussion questions, by question number. */
  discussion: string[];
  rounds: Partial<Record<RoundKey, RoundProgress>>;
  /** Where to go after a retry from the summary finishes. */
  returnTo?: StepKey;
}
export const emptyRound = (attempt = 1): RoundProgress => ({ answers: {}, hints: [], try: attempt, firstTry: {}, scores: [] });
export const emptyPackageProgress = (): PackageProgress => ({ step: "read1", reads: {}, discussion: [], rounds: {} });
export const packageProgressOf = (progress: ExerciseProgress | undefined): PackageProgress => {
  const saved = progress?.package;
  return saved ? { ...emptyPackageProgress(), ...saved } : emptyPackageProgress();
};
export const roundStrategy = (key: RoundKey) => Number(key[1]) - 1;
export const isRecall = (key: RoundKey) => key.startsWith("r");
/** The challenges of a round, from the assigned manifest. */
export const roundChallenges = (content: ExerciseContent, key: RoundKey) => exerciseChallenges(strategyContent(content, roundStrategy(key)));
export const roundSolved = (content: ExerciseContent, key: RoundKey, round: RoundProgress | undefined) =>
  Boolean(round) && roundChallenges(content, key).every(c => challengeCorrect(c, round!.answers[c.index]));
export function firstTryScore(content: ExerciseContent, key: RoundKey, round: RoundProgress) {
  const challenges = roundChallenges(content, key);
  return { correct: challenges.filter(c => round.firstTry[c.index] === true).length, total: challenges.length };
}
/** The latest and best finished first-try scores of a round. */
export function roundScores(round: RoundProgress | undefined) {
  const scores = round?.scores ?? [];
  const percent = (score: { correct: number; total: number }) => score.total ? Math.round(score.correct / score.total * 100) : 0;
  const latest = scores.at(-1);
  const best = scores.reduce<number | undefined>((top, score) => Math.max(top ?? 0, percent(score)), undefined);
  return { latest: latest ? percent(latest) : undefined, best, tries: scores.length };
}
export const nextStep = (key: StepKey): StepKey => packageSteps[Math.min(stepIndex(key) + 1, packageSteps.length - 1)].key;
/** Whether every round is solved and both reads are done, so the package can be finished. */
export const packageReady = (content: ExerciseContent, progress: PackageProgress) =>
  Boolean(progress.reads.read1 && progress.reads.read2) && roundKeys.every(key => roundSolved(content, key, progress.rounds[key]));
export const stepsDone = (progress: PackageProgress) => progress.step === "summary" ? packageSteps.length - 1 : stepIndex(progress.step);

/** Logged to the server with each save: every answer, hint, retry and look at the original. */
export type PackageEvent =
  | { round: RoundKey; kind: "answer"; index: number; answer: string; try: number }
  | { round: RoundKey; kind: "hint"; index: number; try: number }
  | { round: RoundKey; kind: "retry"; try: number }
  | { round: RoundKey; kind: "original_open"; try: number }
  | { round: RoundKey; kind: "original_close"; try: number; durationMs: number }
  | { round: ReadKey | RoundKey; kind: "step_complete"; try?: number };
