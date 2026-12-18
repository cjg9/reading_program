import {ElevenLabsReadAloud} from "./ElevenLabsReadAloud";
import type {ExerciseContent} from "../lib/exercises";
export interface SpokenPart {text:string; index:number}
/** A sentence with correctly answered words, and only the answers inside that sentence. */
export interface SentenceCorrection {sentenceStart:number; answers:Record<number,string>}
/** One puzzle word to hear on its own, taken from its sentence's corrected recording. */
export interface HeardWord {index:number; word:string; sentenceStart:number; requestId:number}
export interface ReadAloudProps {
  parts:SpokenPart[]; assignmentId?:string; content?:ExerciseContent;
  answers?:Record<number,string>; onWord?:(index:number|null)=>void;
  sentence?:{parts:SpokenPart[];requestId:number};
  /** Saved corrected-sentence clips to splice into the full recording. */
  corrections?:SentenceCorrection[];
  /** Speak only this passage token from the passage recording (a word the reader selected). */
  speakWord?:{index:number;requestId:number};
  /** Speak just this word, as it sounds in its sentence. */
  hearWord?:HeardWord;
  /** A package's strategy round (0–2): corrected sentences then speak that round's puzzles. */
  round?:number;
  /** False hides whole-passage playback, e.g. while the plain recording would reveal answers. */
  passageAudio?:boolean;
}
export function ReadAloud(props:ReadAloudProps){return <ElevenLabsReadAloud {...props}/>;}
