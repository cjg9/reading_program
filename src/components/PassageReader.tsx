import { useMemo, useState } from "react";
import { splitPassage, type ExerciseContent } from "../lib/exercises";
import { ReadAloud } from "./ReadAloud";
import { WordCard, useWordSelection } from "./WordCard";

/**
 * The plain passage with read-aloud word tracking. Selecting a word speaks only that word
 * and shows its pronunciation and meaning; Read aloud / Continue reading carries on from there.
 */
export function PassageReader({ content, assignmentId, className = "" }: { content: ExerciseContent; assignmentId?: string; className?: string }) {
  const parts = useMemo(() => splitPassage(content.passage).map((text, index) => ({ text, index })), [content.passage]);
  const [spoken, setSpoken] = useState<number | null>(null);
  const words = useWordSelection();
  const plain = useMemo(() => { const { package: _p, ...rest } = content; return { ...rest, challenges: [] }; }, [content]);
  return <>
    <ReadAloud content={plain} assignmentId={assignmentId} parts={parts} onWord={setSpoken} speakWord={words.speakWord} />
    <div className={`reading-passage plain-passage ${className}`.trim()}>{parts.map(part => part.text.trim()
      ? <span key={part.index} className={`reading-token is-listenable${spoken === part.index ? " is-spoken" : ""}${words.card?.index === part.index ? " is-looked-up" : ""}`}
        title="Hear this word and see what it means" onClick={() => words.select(part.index, part.text)}>{part.text}</span>
      : <span key={part.index} className="reading-token">{part.text}</span>)}</div>
    {words.card && <WordCard selected={words.card} teacherDefinition={content.vocabulary[words.card.word]?.definition} onHear={words.replay} onClose={words.close} />}
  </>;
}
