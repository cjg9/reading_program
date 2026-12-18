import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DICTIONARY_SOURCE, lookupKey, lookupWord, type DictionaryEntry } from "../lib/dictionary";
import { unlockWordAudio } from "../lib/wordAudio";

/** The word a reader selected in the passage. */
export interface SelectedWord { index: number; word: string; requestId: number }

interface Props {
  selected: SelectedWord;
  /** The teacher's own definition, shown first when the practice has one. */
  teacherDefinition?: string;
  onHear: () => void;
  onClose: () => void;
}

/**
 * Selecting a passage word: the read-aloud speaks only that word (`speakWord`), and the
 * word card shows its pronunciation and meaning. Selecting it again replays it.
 */
export function useWordSelection() {
  const [selected, setSelected] = useState<SelectedWord & { lookup: string }>();
  const [open, setOpen] = useState(false);
  const select = useCallback((index: number, token: string) => {
    unlockWordAudio();
    const lookup = lookupKey(token);
    setSelected(current => ({ index, word: lookup || token.trim(), lookup, requestId: (current?.requestId ?? 0) + 1 }));
    setOpen(Boolean(lookup));
  }, []);
  const replay = useCallback(() => { unlockWordAudio(); setSelected(current => current && { ...current, requestId: current.requestId + 1 }); }, []);
  const close = useCallback(() => setOpen(false), []);
  // One object per selection: a new object on every render would replay the word each frame.
  const speakWord = useMemo(() => selected && { index: selected.index, requestId: selected.requestId }, [selected?.index, selected?.requestId]);
  return {
    speakWord,
    card: open && selected ? { ...selected, word: selected.lookup } : undefined,
    select, replay, close,
  };
}

/** Pronunciation and meaning of a selected passage word, looked up in a free dictionary. */
export function WordCard({ selected, teacherDefinition, onHear, onClose }: Props) {
  const [state, setState] = useState<{ status: "loading" | "ready" | "missing" | "error"; entry?: DictionaryEntry }>({ status: "loading" });
  const voice = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    lookupWord(selected.word).then(entry => { if (live) setState(entry ? { status: "ready", entry } : { status: "missing" }); },
      () => { if (live) setState({ status: "error" }); });
    return () => { live = false; };
  }, [selected.word]);
  useEffect(() => () => { voice.current?.pause(); voice.current = null; }, [selected.word]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const entry = state.entry;
  function playDictionary() {
    if (!entry?.audio) return;
    voice.current?.pause();
    voice.current = new Audio(entry.audio);
    void voice.current.play().catch(() => undefined);
  }
  return <aside className="word-card" role="dialog" aria-modal="false" aria-labelledby="word-card-word" aria-live="polite">
    <div className="word-card-heading">
      <div><p id="word-card-word" className="word-card-word">{selected.word}</p>
        {entry?.phonetic && <p className="word-card-phonetic" aria-label={`Pronunciation ${entry.phonetic}`}>{entry.phonetic}</p>}</div>
      <button type="button" className="text-button" onClick={onClose}>Close</button>
    </div>
    <div className="word-card-actions">
      <button type="button" className="secondary-button" onClick={onHear}>Hear it in the passage</button>
      {entry?.audio && <button type="button" className="secondary-button" onClick={playDictionary}>Dictionary voice</button>}
    </div>
    {teacherDefinition && <p className="word-card-teacher"><strong>Your teacher says:</strong> {teacherDefinition}</p>}
    {state.status === "loading" && <p className="people-help">Looking up “{selected.word}”…</p>}
    {state.status === "missing" && <p className="people-help">The dictionary doesn’t have “{selected.word}”. Names and rare words are often missing.</p>}
    {state.status === "error" && <p className="people-help">The dictionary couldn’t be reached. Check your connection and select the word again.</p>}
    {entry && entry.meanings.length > 0 && <ol className="word-card-meanings">{entry.meanings.map(meaning => <li key={meaning.partOfSpeech}>
      {meaning.partOfSpeech && <em>{meaning.partOfSpeech}</em>}
      <ul>{meaning.definitions.map((d, i) => <li key={i}>{d.definition}{d.example && <span className="word-card-example"> “{d.example}”</span>}</li>)}</ul>
    </li>)}</ol>}
    {state.status === "ready" && <p className="word-card-source">From the <a href={DICTIONARY_SOURCE.url} target="_blank" rel="noreferrer">{DICTIONARY_SOURCE.name}</a></p>}
  </aside>;
}
