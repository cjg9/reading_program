import { useEffect, useMemo, useRef, useState } from "react";
import { buildChallenges, cleanWord, passageLibrary, reconcileMarks, reconcileSentenceMarks, splitPassage, strategies, validateExercise, type Exercise, type ExerciseContent, type Strategy } from "../lib/exercises";
import { MAX_DISCUSSION, MAX_DISCUSSION_LENGTH, STRATEGY_COUNT, finalizePackage, packageSteps, strategyContent, strategyFrom, validatePackage, type PackageStrategy } from "../lib/packages";
import { NARRATION_LIMIT, PracticeStudio, type StudioMode } from "./PracticeStudio";
import { DISCARD_MESSAGE } from "../lib/unsaved";

interface Props {
  initial: ExerciseContent;
  mode: StudioMode;
  library: Exercise[];
  busy: boolean;
  error: string;
  onSave: (content: ExerciseContent) => void;
  onPreview: (content: ExerciseContent) => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}
export const defaultStrategies = (): PackageStrategy[] => [
  { strategy: "scramble", wordCount: 10 },
  { strategy: "endings", wordCount: 10 },
  { strategy: "missing", wordCount: 10 },
];
export const blankPackage = (source?: ExerciseContent): ExerciseContent => ({
  title: source ? `${source.title} · Practice Package` : "", passage: source?.passage ?? "", strategy: "scramble", mode: "type", targetWords: [],
  vocabulary: source?.vocabulary ?? {}, ...(source ? { sourceTitle: source.sourceTitle ?? source.title, sourcePassage: source.sourcePassage ?? source.passage } : {}),
  package: { discussion: ["What is this passage mostly about?", "What was the most interesting detail, and why?"], strategies: defaultStrategies() },
});
/** Opens a saved or prebuilt package for editing: manifests are rebuilt on save. */
export function packageDraft(content: ExerciseContent): ExerciseContent {
  const draft = structuredClone(content);
  delete draft.challenges;
  draft.package = { discussion: [...draft.package!.discussion], strategies: draft.package!.strategies.map(({ challenges: _c, ...strategy }) => strategy) };
  return draft;
}
const flow = packageSteps.map(step => step.title);

export function PackageStudio({ initial, mode, library, busy, error, onSave, onPreview, onCancel, onDirtyChange }: Props) {
  const [draft, setDraft] = useState<ExerciseContent>(initial);
  const initialText = useRef(JSON.stringify(initial));
  const [designing, setDesigning] = useState<number | null>(null);
  const studioDirty = useRef(false);
  const [problem, setProblem] = useState("");
  const root = useRef<HTMLFormElement>(null);
  useEffect(() => { onDirtyChange?.(JSON.stringify(draft) !== initialText.current || studioDirty.current); }, [draft, onDirtyChange]);
  useEffect(() => { window.scrollTo?.({ top: 0, behavior: "instant" }); if (designing === null) root.current?.focus({ preventScroll: true }); }, [designing]);
  const pkg = draft.package!;
  const counts = useMemo(() => ({ words: splitPassage(draft.passage).filter(token => /\p{L}|\p{N}/u.test(token)).length, characters: draft.passage.length }), [draft.passage]);
  const update = (patch: Partial<ExerciseContent>) => setDraft(current => ({ ...current, ...patch }));
  const setStrategies = (change: (list: PackageStrategy[]) => PackageStrategy[]) => setDraft(current => ({ ...current, package: { ...current.package!, strategies: change(current.package!.strategies) } }));
  const setDiscussion = (change: (list: string[]) => string[]) => setDraft(current => ({ ...current, package: { ...current.package!, discussion: change(current.package!.discussion) } }));

  /** One strategy as single-game content; a prebuilt word list opens as hand-picked words so the studio shows exactly those. */
  function roundDraft(index: number): ExerciseContent {
    const round = strategyContent({ ...draft, package: { ...pkg, strategies: pkg.strategies.map(s => ({ ...s, challenges: undefined })) } }, index);
    delete round.challenges;
    if (round.targetWords.length && !round.marks?.length && !round.sentenceMarks?.length) {
      round.marks = buildChallenges(round).map(c => ({ index: c.index, word: cleanWord(splitPassage(round.passage)[c.index]) }));
      round.targetWords = [];
    }
    return round;
  }
  /** Per-strategy problems, shown on its card. */
  const roundProblems = useMemo(() => pkg.strategies.map((_, index) => {
    if (draft.passage.trim().length < 40) return "Add the passage first.";
    try { return validateExercise(roundDraft(index)); } catch { return "Open this strategy to finish it."; }
  }), [draft]);
  const roundCounts = useMemo(() => pkg.strategies.map((_, index) => { try { return buildChallenges(roundDraft(index)).length; } catch { return 0; } }), [draft]);

  function applyStrategy(index: number, content: ExerciseContent) {
    const passageChanged = content.passage !== draft.passage;
    setDraft(current => ({
      ...current, title: content.title, passage: content.passage, vocabulary: content.vocabulary,
      sourceTitle: content.sourceTitle ?? current.sourceTitle, sourcePassage: content.sourcePassage ?? current.sourcePassage,
      package: { ...current.package!, strategies: current.package!.strategies.map((strategy, i) => i === index ? strategyFrom(content)
        : passageChanged ? { ...strategy, marks: strategy.marks?.length ? reconcileMarks(strategy.marks, content.passage) : undefined, sentenceMarks: strategy.sentenceMarks?.length ? reconcileSentenceMarks(strategy.sentenceMarks, content.passage) : undefined } : strategy) },
    }));
    studioDirty.current = false; setDesigning(null); setProblem("");
  }
  function leaveStudio() {
    if (studioDirty.current && !window.confirm(DISCARD_MESSAGE)) return;
    studioDirty.current = false; setDesigning(null);
  }
  function finalize(): ExerciseContent | null {
    const strategiesNow = pkg.strategies.map(strategy => ({ ...strategy,
      marks: strategy.marks?.length ? reconcileMarks(strategy.marks, draft.passage.trim()) : undefined,
      sentenceMarks: strategy.sentenceMarks?.length ? reconcileSentenceMarks(strategy.sentenceMarks, draft.passage.trim()) : undefined }));
    for (const strategy of strategiesNow) for (const key of Object.keys(strategy) as (keyof PackageStrategy)[]) if (strategy[key] === undefined) delete strategy[key];
    const vocabulary: ExerciseContent["vocabulary"] = {};
    for (const [word, entry] of Object.entries(draft.vocabulary)) if (entry.synonym.trim() || entry.definition.trim() || entry.accepted?.length) vocabulary[word] = entry;
    const passage = draft.passage.trim();
    const content = finalizePackage({ ...draft, title: draft.title.trim(), passage, vocabulary, sourceTitle: draft.sourceTitle ?? draft.title.trim(), sourcePassage: draft.sourcePassage ?? passage,
      package: { discussion: pkg.discussion, strategies: strategiesNow } });
    const invalid = validatePackage(content);
    if (invalid) { setProblem(invalid); return null; }
    setProblem(""); return content;
  }
  function usePassage(exercise: Exercise) {
    update({ title: draft.title.trim() ? draft.title : `${exercise.content.title} · Practice Package`, passage: exercise.content.passage, sourceTitle: exercise.content.title, sourcePassage: exercise.content.passage,
      vocabulary: { ...exercise.content.vocabulary, ...draft.vocabulary } });
    setStrategies(list => list.map(({ marks: _m, sentenceMarks: _s, ...strategy }) => strategy));
  }

  if (designing !== null) {
    const taken = pkg.strategies.filter((_, i) => i !== designing).map(s => s.strategy) as Strategy[];
    return <PracticeStudio key={designing} initial={roundDraft(designing)} mode="edit" library={library} busy={busy} error="" takenGames={taken}
      labels={{ heading: `${draft.title || "New package"} · Strategy ${designing + 1} of ${STRATEGY_COUNT}`, save: "Use this strategy", back: "Back to package",
        help: "Choose a game and its puzzle words. Students play it first with the original passage available, then again from memory." }}
      onSave={content => applyStrategy(designing, content)} onPreview={onPreview} onCancel={leaveStudio} onDirtyChange={dirty => { studioDirty.current = dirty; }} />;
  }

  const heading = mode === "edit" ? "Edit package" : mode === "customize" ? "Customize package" : "Create package";
  return <form ref={root} tabIndex={-1} className="practice-studio package-studio" aria-label="Package builder"
    onSubmit={event => { event.preventDefault(); const content = finalize(); if (content) onSave(content); }}>
    <header className="studio-header">
      <div className="studio-title"><p className="eyebrow">{heading}</p>
        <label className="sr-only" htmlFor="package-title">Title</label>
        <input id="package-title" className="studio-title-input" maxLength={120} placeholder="Name this package…" value={draft.title} onChange={event => update({ title: event.target.value })} disabled={busy} />
        <p className="people-help">{mode === "edit" ? "Saving updates this package. Classrooms that already have it keep their assigned version." : mode === "customize" ? "Saving creates your own copy; the original stays in the library." : "One passage, read twice, then played through three different games: first with the original, then from memory."}</p></div>
      <button type="button" className="text-button studio-close" onClick={onCancel} disabled={busy}>← Back to library</button>
      <ol className="package-flow" aria-label="What students do">{flow.map((title, i) => <li key={title} className={`kind-${packageSteps[i].kind}`}><span>{i + 1}</span>{title}</li>)}</ol>
    </header>

    <div className="studio-passage-phase">
      <section className="studio-panel studio-writing" aria-labelledby="package-passage-heading">
        <div className="studio-panel-heading"><h3 id="package-passage-heading">1 · Passage</h3><span className="studio-stats">{counts.words} words</span></div>
        <label className="sr-only" htmlFor="package-passage">Reading passage</label>
        <textarea id="package-passage" className="studio-passage-input" rows={10} maxLength={20000} placeholder="Paste or type the passage. Leave a blank line between paragraphs." value={draft.passage} disabled={busy}
          onChange={event => update({ passage: event.target.value })} />
        <div className="studio-passage-footer"><span className={counts.characters > NARRATION_LIMIT ? "studio-limit is-over" : "studio-limit"}>{counts.characters.toLocaleString()} / {NARRATION_LIMIT.toLocaleString()} spoken characters</span></div>
      </section>
      <aside className="studio-panel studio-library" aria-labelledby="package-library-heading">
        <h3 id="package-library-heading">Passage library</h3>
        <p className="people-help">Choosing a passage fills it in and keeps its vocabulary.</p>
        <ul className="studio-library-list">{passageLibrary(library).map(exercise => <li key={exercise.id}>
          <button type="button" className="studio-library-item" disabled={busy} aria-pressed={draft.sourcePassage === exercise.content.passage} onClick={() => usePassage(exercise)}>
            <strong>{exercise.content.title}</strong><span>{exercise.content.passage.slice(0, 120)}…</span></button></li>)}</ul>
      </aside>
    </div>

    <section className="studio-panel" aria-labelledby="package-discussion-heading">
      <div className="studio-panel-heading"><div><h3 id="package-discussion-heading">2 · First-read discussion</h3>
        <p className="people-help">Questions students talk over after the first read. Notes are optional for them.</p></div>
        <span className="studio-count">{pkg.discussion.length} / {MAX_DISCUSSION}</span></div>
      <ol className="package-questions">{pkg.discussion.map((question, i) => <li key={i}>
        <label className="sr-only" htmlFor={`package-question-${i}`}>Discussion question {i + 1}</label>
        <input id={`package-question-${i}`} maxLength={MAX_DISCUSSION_LENGTH} value={question} disabled={busy} onChange={event => setDiscussion(list => list.map((q, j) => j === i ? event.target.value : q))} />
        <button type="button" className="text-button" disabled={busy} aria-label={`Remove question ${i + 1}`} onClick={() => setDiscussion(list => list.filter((_, j) => j !== i))}>Remove</button></li>)}</ol>
      {pkg.discussion.length < MAX_DISCUSSION && <button type="button" className="text-button" disabled={busy} onClick={() => setDiscussion(list => [...list, ""])}>+ Add a question</button>}
    </section>

    <section className="studio-panel" aria-labelledby="package-strategies-heading">
      <div className="studio-panel-heading"><div><h3 id="package-strategies-heading">3 · Three strategies</h3>
        <p className="people-help">Each strategy is a different game on this passage. Students play all three with the original available, then all three again from memory, and can retry any round for 100%.</p></div></div>
      <ol className="package-strategy-grid">{pkg.strategies.map((strategy, i) => <li key={i} className="package-strategy-card">
        <span className="package-strategy-number">Strategy {i + 1}</span>
        <h4>{strategies[strategy.strategy].name}</h4>
        <p className="people-help">{strategies[strategy.strategy].summary}</p>
        <p className="package-strategy-meta">{roundCounts[i]} puzzle {roundCounts[i] === 1 ? "word" : "words"}{strategy.marks?.length || strategy.targetWords?.length ? " · hand-picked" : " · automatic picks"}</p>
        {roundProblems[i] && <p className="studio-warning">{roundProblems[i]}</p>}
        <button type="button" className="secondary-button" disabled={busy || draft.passage.trim().length < 40} onClick={() => { setProblem(""); setDesigning(i); }}>Design strategy {i + 1}</button>
      </li>)}</ol>
    </section>

    <div className="studio-actions studio-save-bar package-save-bar">
      <button type="submit" className="primary-button" disabled={busy}>{busy ? "Saving…" : mode === "edit" ? "Save changes" : "Save package"}</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => { const content = finalize(); if (content) onPreview(content); }}>Preview as student</button>
      <button type="button" className="text-button" onClick={onCancel} disabled={busy}>Cancel</button>
      {(problem || error) && <p className="error-message studio-problem" role="alert">{problem || error}</p>}
    </div>
  </form>;
}
