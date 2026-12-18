import { useEffect, useMemo, useRef, useState } from "react";
import { challengeCorrect, splitPassage, strategies, type ExerciseContent, type ExerciseProgress } from "../lib/exercises";
import { emptyRound, firstTryScore, isRecall, nextStep, packageProgressOf, packageReady, packageSteps, roundChallenges, roundKeys, roundScores, roundSolved, roundStrategy, stepIndex,
  strategyContent, type PackageEvent, type PackageProgress, type ReadKey, type RoundKey, type RoundProgress, type StepKey } from "../lib/packages";
import { ExercisePlayer, type PlayerAction } from "./ExercisePlayer";
import { ReadAloud } from "./ReadAloud";

interface Props {
  content: ExerciseContent;
  initialProgress?: ExerciseProgress;
  completed?: boolean;
  preview?: boolean;
  assignmentId?: string;
  onSave?: (progress: ExerciseProgress, events: PackageEvent[], finish: boolean) => Promise<void>;
}
const phases = [
  { title: "Read", steps: ["read1", "read2"] },
  { title: "Play with the original", steps: ["s1", "s2", "s3"] },
  { title: "Play from memory", steps: ["r1", "r2", "r3"] },
  { title: "Finish", steps: ["summary"] },
] as const;
const percent = (score: { correct: number; total: number }) => score.total ? Math.round(score.correct / score.total * 100) : 0;
const toProgress = (pkg: PackageProgress): ExerciseProgress => ({ answers: {}, hints: [], package: pkg });
const stepTitle = (content: ExerciseContent, key: StepKey) => {
  const step = packageSteps[stepIndex(key)];
  return step.strategy === undefined ? step.title : `${step.title}: ${strategies[content.package!.strategies[step.strategy].strategy].name}`;
};

/** The original passage, read aloud with word tracking. */
function PlainReading({ content, assignmentId }: { content: ExerciseContent; assignmentId?: string }) {
  const parts = useMemo(() => splitPassage(content.passage).map((text, index) => ({ text, index })), [content.passage]);
  const [spoken, setSpoken] = useState<number | null>(null);
  const [listenFrom, setListenFrom] = useState<{ index: number; requestId: number }>();
  const plain = useMemo(() => { const { package: _p, ...rest } = content; return { ...rest, challenges: [] }; }, [content]);
  return <>
    <ReadAloud content={plain} assignmentId={assignmentId} parts={parts} onWord={setSpoken} listenFrom={listenFrom} />
    <div className="reading-passage plain-passage package-passage">{parts.map(part => part.text.trim()
      ? <span key={part.index} className={`reading-token is-listenable${spoken === part.index ? " is-spoken" : ""}`} title="Listen from here"
        onClick={() => setListenFrom(current => ({ index: part.index, requestId: (current?.requestId ?? 0) + 1 }))}>{part.text}</span>
      : <span key={part.index} className="reading-token">{part.text}</span>)}</div>
  </>;
}

/** Where the student is in the package: four phases, nine steps, with scores on finished rounds. */
function Journey({ content, progress, completed }: { content: ExerciseContent; progress: PackageProgress; completed: boolean }) {
  const current = stepIndex(progress.step);
  return <ol className="package-journey" aria-label="Package steps">{phases.map(phase => <li key={phase.title} className="package-phase">
    <span className="package-phase-title">{phase.title}</span>
    <ol>{phase.steps.map(key => {
      const index = stepIndex(key);
      const round = (roundKeys as string[]).includes(key) ? progress.rounds[key as RoundKey] : undefined;
      const scores = roundScores(round);
      const done = completed || index < current || (key === "read1" || key === "read2" ? Boolean(progress.reads[key]) : false);
      const state = index === current && !completed ? "current" : done ? "done" : "upcoming";
      return <li key={key} className={`package-node is-${state} kind-${packageSteps[index].kind}`} aria-current={state === "current" ? "step" : undefined}>
        <span className="package-node-dot" aria-hidden="true">{state === "done" ? "✓" : index + 1}</span>
        <span className="package-node-text"><strong>{packageSteps[index].title}</strong>
          <small>{packageSteps[index].strategy !== undefined ? strategies[content.package!.strategies[packageSteps[index].strategy!].strategy].name : packageSteps[index].detail}</small>
          {scores.best !== undefined && <small className="package-node-score">Best {scores.best}%</small>}</span>
      </li>;
    })}</ol></li>)}</ol>;
}

export function PackagePlayer({ content, initialProgress, completed = false, preview = false, assignmentId, onSave }: Props) {
  const [pkg, setPkg] = useState<PackageProgress>(() => packageProgressOf(initialProgress));
  const pkgRef = useRef(pkg);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const [finished, setFinished] = useState(completed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [originalOpen, setOriginalOpen] = useState(false);
  const openedAt = useRef<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const step = pkg.step;
  const roundKey = (roundKeys as string[]).includes(step) ? step as RoundKey : undefined;
  const round = roundKey ? pkg.rounds[roundKey] ?? emptyRound() : undefined;
  const recall = roundKey ? isRecall(roundKey) : false;

  /** Saves one change at a time, always from the latest state, so attempts are logged in order. */
  function commit(update: (current: PackageProgress) => PackageProgress, events: PackageEvent[], finish = false) {
    const run = async () => {
      const next = update(pkgRef.current);
      if (onSave) await onSave(toProgress(next), events, finish);
      pkgRef.current = next; setPkg(next);
      if (finish) setFinished(true);
    };
    const task = queue.current.then(run, run);
    queue.current = task.catch(() => undefined);
    return task;
  }
  async function guarded(task: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await task(); } catch { setError("Your progress could not be saved. Check your connection and try again."); } finally { setBusy(false); }
  }
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current !== step) { heading.current?.focus(); window.scrollTo?.({ top: 0, behavior: "instant" }); }
    previousStep.current = step;
  }, [step]);

  // The original passage: every open and close is logged, with how long it stayed open.
  function openOriginal() {
    if (!roundKey || recall || originalOpen) return;
    openedAt.current = Date.now(); setOriginalOpen(true);
    const attempt = round!.try;
    void commit(current => ({ ...current, rounds: { ...current.rounds, [roundKey]: { ...(current.rounds[roundKey] ?? emptyRound()), originalViews: (current.rounds[roundKey]?.originalViews ?? 0) + 1 } } }),
      [{ round: roundKey, kind: "original_open", try: attempt }]).catch(() => setError("Your progress could not be saved. Check your connection and try again."));
  }
  function closeOriginal() {
    if (!originalOpen || !roundKey) return;
    const durationMs = Math.min(Math.max(Date.now() - (openedAt.current ?? Date.now()), 0), 86400000);
    openedAt.current = null; setOriginalOpen(false);
    const attempt = round!.try;
    void commit(current => ({ ...current, rounds: { ...current.rounds, [roundKey]: { ...(current.rounds[roundKey] ?? emptyRound()), originalMs: (current.rounds[roundKey]?.originalMs ?? 0) + durationMs } } }),
      [{ round: roundKey, kind: "original_close", try: attempt, durationMs }]).catch(() => setError("Your progress could not be saved. Check your connection and try again."));
  }
  useEffect(() => { if (!roundKey || roundSolved(content, roundKey, pkg.rounds[roundKey])) closeOriginal(); }, [step, pkg]);
  useEffect(() => {
    if (!originalOpen) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeOriginal(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [originalOpen]);

  function completeRead(key: ReadKey, notes?: string[]) {
    void guarded(() => commit(current => ({ ...current, reads: { ...current.reads, [key]: current.reads[key] ?? new Date().toISOString() }, discussion: notes ?? current.discussion, step: nextStep(key) }),
      [{ round: key, kind: "step_complete" }]));
  }
  /** Saves one answer or hint inside a round. The player shows its own errors, so this rethrows. */
  async function saveRound(key: RoundKey, played: ExerciseProgress, finish: boolean, action?: PlayerAction) {
    const challenges = roundChallenges(content, key);
    await commit(current => {
      const saved = current.rounds[key] ?? emptyRound();
      const firstTry = { ...saved.firstTry };
      if (action?.kind === "answer" && firstTry[action.index] === undefined) {
        const challenge = challenges.find(c => c.index === action.index);
        firstTry[action.index] = Boolean(challenge && challengeCorrect(challenge, action.answer));
      }
      // A hint before the first answer means the word was not solved unaided.
      if (action?.kind === "hint" && firstTry[action.index] === undefined) firstTry[action.index] = false;
      const next: RoundProgress = { ...saved, answers: played.answers, hints: played.hints, firstTry };
      if (finish || challenges.every(c => challengeCorrect(c, played.answers[c.index]))) next.scores = [...saved.scores, firstTryScore(content, key, next)];
      return { ...current, rounds: { ...current.rounds, [key]: next } };
    }, action ? [action.kind === "answer" ? { round: key, kind: "answer", index: action.index, answer: action.answer, try: (pkgRef.current.rounds[key] ?? emptyRound()).try }
      : { round: key, kind: "hint", index: action.index, try: (pkgRef.current.rounds[key] ?? emptyRound()).try }] : []);
  }
  function continueFrom(key: RoundKey) {
    void guarded(() => commit(current => ({ ...current, step: current.returnTo ?? nextStep(key), returnTo: undefined }),
      [{ round: key, kind: "step_complete", try: pkgRef.current.rounds[key]?.try ?? 1 }]));
  }
  function retry(key: RoundKey) {
    const attempt = (pkgRef.current.rounds[key]?.try ?? 1) + 1;
    void guarded(() => commit(current => {
      const saved = current.rounds[key] ?? emptyRound();
      return { ...current, step: key, returnTo: current.step === "summary" ? "summary" : current.returnTo,
        rounds: { ...current.rounds, [key]: { ...emptyRound(attempt), scores: saved.scores, originalViews: saved.originalViews, originalMs: saved.originalMs } } };
    }, [{ round: key, kind: "retry", try: attempt }]));
  }
  function finishPackage() {
    void guarded(() => commit(current => current, [], true));
  }

  const position = stepIndex(step) + 1;
  return <section className="package-player" aria-label="Practice package">
    <div className="package-heading">
      <div><p className="eyebrow">{preview ? "Teacher preview · practice package" : "Practice package"}</p>
        <h2 ref={heading} tabIndex={-1}>{content.title}</h2></div>
      <span className="exercise-count">{finished ? "Complete" : `Step ${position} of ${packageSteps.length}`}</span>
    </div>
    <Journey content={content} progress={pkg} completed={finished} />
    {error && <p role="alert" className="error-message">{error}</p>}

    {!finished && (step === "read1" || step === "read2") && <ReadStep key={step} content={content} step={step} assignmentId={assignmentId} busy={busy}
      notes={pkg.discussion} onDone={notes => completeRead(step, notes)} />}

    {!finished && roundKey && round && <div className="package-round">
      <div className={`package-round-banner ${recall ? "is-recall" : "is-open"}`}>
        <div><strong>{stepTitle(content, roundKey)}{round.try > 1 ? ` · try ${round.try}` : ""}</strong>
          <p>{recall ? "From memory: the original passage stays hidden, and hints are off. Do your best, then retry for 100% if you want."
            : "The original passage is available. Open it whenever you need to check a word; each look is recorded for your teacher."}</p></div>
        {!recall && !roundSolved(content, roundKey, round) && <button type="button" className="secondary-button original-button" aria-expanded={originalOpen} aria-controls="original-passage"
          onClick={() => originalOpen ? closeOriginal() : openOriginal()}>{originalOpen ? "Hide the original" : "Look at the original"}</button>}
      </div>
      {roundSolved(content, roundKey, round)
        ? <RoundResult content={content} roundKey={roundKey} round={round} busy={busy} returning={pkg.returnTo === "summary"} onRetry={() => retry(roundKey)} onContinue={() => continueFrom(roundKey)} />
        : <ExercisePlayer key={`${roundKey}-${round.try}`} content={strategyContent(content, roundStrategy(roundKey))} preview={preview} assignmentId={assignmentId}
          eyebrow={recall ? "From memory" : "With the original"} allowHints={!recall} passageAudio={false} narrationRound={roundStrategy(roundKey)} finishedMessage=""
          initialProgress={{ answers: round.answers, hints: round.hints }} onSave={(played, finish, action) => saveRound(roundKey, played, finish, action)} />}
    </div>}

    {(finished || step === "summary") && <Summary content={content} progress={pkg} finished={finished} busy={busy} onRetry={retry} onFinish={finishPackage} />}

    {originalOpen && <aside id="original-passage" className="original-drawer" role="dialog" aria-modal="false" aria-labelledby="original-heading">
      <div className="original-drawer-heading"><h3 id="original-heading">The original passage</h3>
        <button type="button" className="text-button" onClick={closeOriginal} autoFocus>Close</button></div>
      <p className="people-help">Check the words you need, then close this to keep playing.</p>
      <div className="plain-passage">{content.passage}</div>
    </aside>}
  </section>;
}

function ReadStep({ content, step, assignmentId, busy, notes, onDone }: { content: ExerciseContent; step: ReadKey; assignmentId?: string; busy: boolean; notes: string[]; onDone: (notes?: string[]) => void }) {
  const questions = content.package!.discussion;
  const [draft, setDraft] = useState<string[]>(() => questions.map((_, i) => notes[i] ?? ""));
  const first = step === "read1";
  return <div className="package-read">
    <div className="package-round-banner is-read"><div><strong>{first ? "First read" : "Second read"}</strong>
      <p>{first ? "Listen and follow along. Select any word to hear the passage from there." : "Read it again, on your own or with the audio. Look for details you missed the first time. The games start next."}</p></div></div>
    <PlainReading content={content} assignmentId={assignmentId} />
    {first && questions.length > 0 && <section className="package-discussion" aria-labelledby="discussion-heading">
      <h3 id="discussion-heading">Talk it over</h3>
      <p className="people-help">Discuss these with your class or a partner. Notes are optional and saved for your teacher.</p>
      <ol>{questions.map((question, i) => <li key={i}><label htmlFor={`discussion-${i}`}>{question}</label>
        <textarea id={`discussion-${i}`} rows={2} maxLength={500} value={draft[i]} disabled={busy} placeholder="Your thoughts (optional)"
          onChange={event => setDraft(current => current.map((value, j) => j === i ? event.target.value : value))} /></li>)}</ol>
    </section>}
    <div className="package-actions"><button type="button" className="primary-button" disabled={busy}
      onClick={() => onDone(first ? draft.map(note => note.trim().slice(0, 500)) : undefined)}>{busy ? "Saving…" : first ? "I finished the first read →" : "Start the games →"}</button></div>
  </div>;
}

function RoundResult({ content, roundKey, round, busy, returning, onRetry, onContinue }: { content: ExerciseContent; roundKey: RoundKey; round: RoundProgress; busy: boolean; returning: boolean; onRetry: () => void; onContinue: () => void }) {
  const score = round.scores.at(-1) ?? firstTryScore(content, roundKey, round);
  const value = percent(score);
  const next = packageSteps[stepIndex(roundKey) + 1];
  return <div className={`package-result ${value === 100 ? "is-perfect" : ""}`} role="status">
    <p className="eyebrow">{stepTitle(content, roundKey)}</p>
    <p className="package-score"><strong>{value}%</strong> <span>{score.correct} of {score.total} right on the first try</span></p>
    <p>{value === 100 ? "Perfect round!" : "Every word is solved. Try the round again to get them all right the first time, or keep going."}
      {!isRecall(roundKey) && round.originalViews ? ` You looked at the original ${round.originalViews} ${round.originalViews === 1 ? "time" : "times"}.` : ""}</p>
    <div className="package-actions">
      <button type="button" className="primary-button" disabled={busy} onClick={onContinue}>{returning ? "Back to the summary →" : `Continue to ${next.key === "summary" ? "the summary" : next.title} →`}</button>
      {value < 100 && <button type="button" className="secondary-button" disabled={busy} onClick={onRetry}>Try again for 100%</button>}
    </div>
  </div>;
}

function Summary({ content, progress, finished, busy, onRetry, onFinish }: { content: ExerciseContent; progress: PackageProgress; finished: boolean; busy: boolean; onRetry: (key: RoundKey) => void; onFinish: () => void }) {
  const ready = packageReady(content, progress);
  return <div className="package-summary">
    <h3>{finished ? "Package complete!" : "Your scores"}</h3>
    <p className="people-help">{finished ? "Great reading. Your teacher can see your scores." : "Scores count words right on the first try. Retry any round to reach 100%, or finish when you’re happy."}</p>
    <table className="package-score-table"><thead><tr><th scope="col">Round</th><th scope="col">Latest</th><th scope="col">Best</th><th scope="col">Tries</th><th scope="col">Looks at the original</th>{!finished && <th scope="col"><span className="sr-only">Retry</span></th>}</tr></thead>
      <tbody>{roundKeys.map(key => {
        const round = progress.rounds[key];
        const scores = roundScores(round);
        return <tr key={key}><th scope="row">{stepTitle(content, key)}</th><td>{scores.latest ?? "–"}{scores.latest !== undefined ? "%" : ""}</td>
          <td>{scores.best ?? "–"}{scores.best !== undefined ? "%" : ""}</td><td>{scores.tries}</td><td>{isRecall(key) ? "Hidden" : round?.originalViews ?? 0}</td>
          {!finished && <td>{scores.latest !== undefined && scores.latest < 100 && <button type="button" className="text-button" disabled={busy} onClick={() => onRetry(key)}>Try again</button>}</td>}</tr>;
      })}</tbody></table>
    {!finished && <div className="package-actions"><button type="button" className="primary-button" disabled={busy || !ready} onClick={onFinish}>{busy ? "Saving…" : "Finish package"}</button>
      {!ready && <span className="people-help">Finish every step to complete the package.</span>}</div>}
  </div>;
}
