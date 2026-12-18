import type { PackageProgress, PracticePackage } from "./packages";
export type StrategyGroup = "word"|"sentence"|"review";
export const strategies = {
  missing: {name:"Disappearing words", instruction:"Use the sentence around each blank to work out the missing word.", group:"word", summary:"Whole words vanish. Students use context to bring them back."},
  endings: {name:"Missing endings", instruction:"Restore the missing word endings, such as ing, ed, or tion.", group:"word", summary:"Suffixes such as ing, ed and tion disappear."},
  digraphs: {name:"Missing digraphs", instruction:"Restore the missing digraphs: letter pairs that make one new sound, such as sh, ch, th, and wh.", group:"word", summary:"Two letters that make one sound (sh, ch, th, wh, ph, ck, ng) go missing."},
  blends: {name:"Missing consonant blends", instruction:"Restore the missing consonant blends: letters that stay together but keep their own sounds, such as bl, st, and str.", group:"word", summary:"Consonants that keep their own sounds (bl, pl, st, str…) go missing."},
  scramble: {name:"Mixed-up letters", instruction:"Put the mixed-up letters back in order.", group:"word", summary:"Letters are shuffled. Hover a word for its definition and to hear it."},
  punctuation: {name:"Missing punctuation", instruction:"Type the punctuation mark that belongs after each highlighted word.", group:"word", summary:"Commas, periods and question marks disappear from the ends of words."},
  synonym: {name:"Synonym detective", instruction:"Find the passage word that matches each synonym clue.", group:"word", summary:"Show a synonym clue, or show the word and ask for a synonym."},
  definition: {name:"Context clues", instruction:"Use each definition and the surrounding sentence to find the word.", group:"review", summary:"A definition takes the word’s place. Still being decided."},
  upside: {name:"Upside-down sentences", instruction:"Find one upside-down sentence in each paragraph and restore its puzzle words.", group:"sentence", summary:"Whole sentences flip over. Every word in them becomes a puzzle word."},
  backwards: {name:"Backwards sentences", instruction:"Read each backwards sentence from the end to the start and recover every word.", group:"sentence", summary:"Whole sentences run backwards, letters and all."},
  nonsense: {name:"Nonsense words", instruction:"A made-up word has taken the real word’s place. Use context to find the original.", group:"review", summary:"A made-up word stands in for the real one. Still being decided."},
  mixed: {name:"Surprise mix", instruction:"Try a mix of disappearing, scrambled, and upside-down words.", group:"review", summary:"Rotates several effects through the puzzle words. Still being decided."},
} as const satisfies Record<string,{name:string;instruction:string;group:StrategyGroup;summary:string}>;
export type Strategy = keyof typeof strategies;
export const strategyKeys = Object.keys(strategies) as Strategy[];
export const isSentenceGame = (strategy:Strategy) => strategies[strategy].group==="sentence";
/** Effects a teacher can give one picked word, apart from the practice's base game. */
export const wordEffects = ["missing","endings","digraphs","blends","scramble","punctuation","synonym","definition","nonsense"] as const satisfies readonly Strategy[];
export type WordEffect = typeof wordEffects[number];
export type SynonymMode = "clue"|"produce";

export interface VocabularyEntry {synonym:string; definition:string; accepted?:string[]}
/** One passage word a teacher picked in the studio, by position. */
export interface WordMark { index:number; word:string; effect?:WordEffect }
export interface ExerciseContent {
  title: string;
  passage: string;
  strategy: Strategy;
  mode: "type";
  targetWords: string[];
  vocabulary: Record<string, VocabularyEntry>;
  challenges?: Challenge[];
  sourceTitle?: string;
  sourcePassage?: string;
  sentenceNumbers?: number[]; // Legacy metadata; assigned challenges still use their saved indexes.
  priorityWords?: string[];
  /** Studio picks: specific word positions, each optionally with its own effect. */
  marks?: WordMark[];
  /** Studio picks for sentence games: the first token index of each chosen sentence. */
  sentenceMarks?: number[];
  /** Automatic selection size when no words are picked (1–40). */
  wordCount?: number;
  /** Synonym detective: show a synonym clue, or show the word and ask for a synonym. */
  synonymMode?: SynonymMode;
  /** A practice package: discussion for the first read and three strategies. `strategy` and `challenges` mirror strategy 1. */
  package?: PracticePackage;
}
export interface Exercise { id:string; teacher_id:string|null; preset_key:string|null; content:ExerciseContent }
export interface Assignment { id:string; class_id:number; content:ExerciseContent; created_at:string; archived_at:string|null; narration_id?:string|null }
export interface ExerciseProgress { answers:Record<string,string>; hints:number[]; package?:PackageProgress }
export interface ProgressRecord { assignment_id:string; student_id:string; progress:ExerciseProgress; completed_at:string|null }
export const emptyProgress = (): ExerciseProgress => ({answers:{},hints:[]});
export const MAX_CHALLENGES = 40;
export const cleanWord = (word:string) => word.normalize("NFKC").toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
export const bareToken = (token:string) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const ENDINGS=/(ing|ed|tion|ly|ness|ment|ful|less|s)$/;
const DIGRAPHS=/sh|ch|th|wh|ph|ck|ng/g;
const BLENDS=/scr|spl|spr|squ|str|bl|br|cl|cr|dr|fl|fr|gl|gr|pl|pr|sc|sk|sl|sm|sn|sp|st|sw|tr|tw/g;
const PUNCTUATION=/[.,!?;:]$/;
const isWord = (word:string) => /^\p{L}[\p{L}'’-]*$/u.test(word) && word.length >= 3;
/** Common short words that make weak automatic puzzles; teachers can still pick them by hand. */
const FILLER=new Set("the and but for nor yet with from into onto than then that this these those they them their there was were are has had have its it's our your you she her his him who what when where which will would could should can not all any also very just been being did does".split(" "));
/** Titles and initials whose period does not end a sentence. */
const ABBREVIATION=/^(?:mr|mrs|ms|dr|st|jr|sr|prof|mt|ft|vs|etc|e\.g|i\.e|[a-z])\.$/i;

/** Deterministic shuffle so a saved practice and its preview always agree. */
function mixLetters(word:string,seed:number):string {
  const chars=[...word];
  let state=seed*2654435761+word.length;
  for(const char of word)state=(state*31+char.charCodeAt(0))>>>0;
  for(let i=chars.length-1;i>0;i--){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    const j=state%(i+1);[chars[i],chars[j]]=[chars[j],chars[i]];
  }
  const mixed=chars.join("");
  return mixed===word?word.slice(1)+word[0]:mixed;
}
/** Whether an effect changes this token into a puzzle the student can solve. */
export function effectApplies(effect:Strategy,token:string,vocabulary:ExerciseContent["vocabulary"],mode:SynonymMode="clue"):boolean {
  const word=cleanWord(token);
  if(effect==="punctuation")return isWord(word)&&PUNCTUATION.test(token.trimEnd());
  if(!isWord(word))return false;
  const vocab=vocabulary[word];
  switch(effect){
    case "endings": return ENDINGS.test(word)&&word.replace(ENDINGS,"").length>=3;
    case "digraphs": return new RegExp(DIGRAPHS.source).test(word);
    case "blends": return new RegExp(BLENDS.source).test(word);
    case "scramble": return word.length>=4&&new Set(word).size>1;
    case "synonym": return mode==="produce"?Boolean(vocab?.definition&&acceptedSynonyms(vocab).length):Boolean(vocab?.synonym);
    case "definition": return Boolean(vocab?.definition);
    default: return true;
  }
}
export const acceptedSynonyms = (vocab:VocabularyEntry|undefined) => [...new Set([vocab?.synonym??"",...(vocab?.accepted??[])].map(cleanWord).filter(Boolean))];
/** The puzzle form of a word, or the word itself when the effect does not apply. */
export function shownFor(effect:Strategy,token:string,vocabulary:ExerciseContent["vocabulary"],index:number,mode:SynonymMode="clue"):string {
  const word=cleanWord(token);
  const vocab=vocabulary[word];
  switch(effect){
    case "missing": return "_".repeat(Math.min(word.length,12));
    case "endings": return word.replace(ENDINGS,match=>"_".repeat(match.length));
    case "digraphs": return word.replace(DIGRAPHS,"__");
    case "blends": return word.replace(BLENDS,match=>"_".repeat(match.length));
    case "backwards": return [...word].reverse().join("");
    case "scramble": return mixLetters(word,index);
    case "nonsense": return "zibble";
    case "punctuation": return bareToken(token);
    case "synonym": return mode==="produce"?bareToken(token):vocab?.synonym??word;
    case "definition": return vocab?.definition??word;
    default: return bareToken(token);
  }
}
export function validateExercise(content:ExerciseContent):string {
  if (!content.title.trim() || content.title.length > 120) return "Enter a title of up to 120 characters.";
  if (content.passage.trim().length < 40 || content.passage.length > 20000) return "Enter a passage between 40 and 20,000 characters.";
  if (!(content.strategy in strategies)) return "Choose a reading game.";
  if (content.targetWords.length > 50) return "Choose up to 50 target words.";
  if ((content.priorityWords?.length ?? 0) > 50) return "Choose up to 50 vocabulary words.";
  if ((content.marks?.length ?? 0) > 60) return "Pick up to 40 puzzle words.";
  if (content.wordCount!==undefined && (!Number.isInteger(content.wordCount) || content.wordCount<1 || content.wordCount>MAX_CHALLENGES)) return "Choose between 1 and 40 puzzle words.";
  if (content.strategy==="synonym" && content.synonymMode==="produce") {
    const picked=puzzleWords(content);
    const missing=picked.filter(word=>!content.vocabulary[word]?.definition||!acceptedSynonyms(content.vocabulary[word]).length);
    if(missing.length) return `Add a definition and at least one accepted synonym for: ${[...new Set(missing)].slice(0,5).join(", ")}.`;
  }
  if (["definition","synonym"].includes(content.strategy) && !Object.keys(content.vocabulary).length) return "Add a definition or synonym to at least one word, or choose another game.";
  const challenges=buildChallenges(content);
  if (!challenges.length) return isSentenceGame(content.strategy)?"Pick at least one sentence with words in it.":"No words match this game yet. Pick different words or choose another game.";
  if (challenges.length>MAX_CHALLENGES) return `This practice has ${challenges.length} puzzle words; the limit is 40. ${isSentenceGame(content.strategy)?"Pick fewer or shorter sentences.":"Remove some picked words."}`;
  return "";
}
/** Words the studio has picked, or that target words name, for validation messages. */
function puzzleWords(content:ExerciseContent):string[] {
  if(content.marks?.length)return content.marks.map(mark=>mark.word);
  if(content.targetWords.length)return content.targetWords.map(cleanWord);
  return Object.keys(content.vocabulary).filter(word=>splitPassage(content.passage).some(token=>cleanWord(token)===word));
}
export function splitPassage(passage:string) { return passage.split(/(\s+)/).filter(Boolean); }
/** Whether a token such as "Mr." or "(J." ends in an abbreviation rather than a sentence. */
export const endsWithAbbreviation=(token:string)=>ABBREVIATION.test(token.replace(/^[^\p{L}]+/u,""));
export interface PassageSentence {start:number;end:number;paragraph:number}
export function passageSentences(passage:string):PassageSentence[] {
  const tokens=splitPassage(passage);
  let offset=0;
  const positions=tokens.map(text=>{const start=offset;offset+=text.length;return {text,start,end:offset};});
  const sentences:PassageSentence[]=[];
  const segmenter=new Intl.Segmenter("en",{granularity:"sentence"});
  let paragraphStart=0;
  const paragraphs=passage.split(/(?:\r?\n[\t ]*){2,}/);
  paragraphs.forEach((text,paragraph)=>{
    let joinNext=false;
    for(const segment of segmenter.segment(text)){
      const start=paragraphStart+segment.index;
      const end=start+segment.segment.length;
      const indexes=positions.flatMap((token,index)=>token.text.trim()&&token.start>=start&&token.end<=end?[index]:[]);
      if(!indexes.length)continue;
      const previous=sentences[sentences.length-1];
      // "Mr. Lee" or "J. Smith" stays one sentence, although the segmenter splits after the period.
      if(joinNext&&previous?.paragraph===paragraph)previous.end=indexes[indexes.length-1];
      else sentences.push({start:indexes[0],end:indexes[indexes.length-1],paragraph});
      joinNext=endsWithAbbreviation(tokens[indexes[indexes.length-1]]);
    }
    paragraphStart+=text.length;
    const separator=passage.slice(paragraphStart).match(/^(?:\r?\n[\t ]*){2,}/)?.[0]??"";
    paragraphStart+=separator.length;
  });
  return sentences;
}
/** Keeps studio picks attached to their words after the passage text changes. */
export function reconcileMarks(marks:WordMark[],passage:string):WordMark[] {
  const tokens=splitPassage(passage);
  const used=new Set<number>();
  const result:WordMark[]=[];
  for(const mark of [...marks].sort((a,b)=>a.index-b.index)){
    let index=cleanWord(tokens[mark.index]??"")===mark.word&&!used.has(mark.index)?mark.index:-1;
    if(index<0){
      let best=Infinity;
      tokens.forEach((token,i)=>{if(!used.has(i)&&cleanWord(token)===mark.word&&Math.abs(i-mark.index)<best){best=Math.abs(i-mark.index);index=i;}});
    }
    if(index>=0){used.add(index);result.push({...mark,index});}
  }
  return result;
}
export function reconcileSentenceMarks(marks:number[],passage:string):number[] {
  const starts=passageSentences(passage).map(s=>s.start);
  const result=new Set<number>();
  for(const mark of marks){
    if(starts.includes(mark)){result.add(mark);continue;}
    const nearest=starts.reduce<number|undefined>((best,start)=>Math.abs(start-mark)<=3&&(best===undefined||Math.abs(start-mark)<Math.abs(best-mark))?start:best,undefined);
    if(nearest!==undefined)result.add(nearest);
  }
  return [...result].sort((a,b)=>a-b);
}
export function passageLibrary(library:Exercise[]):Exercise[] {
  const originals=new Map<string,Exercise>();
  for(const exercise of [...library].sort((a,b)=>Number(Boolean(b.preset_key))-Number(Boolean(a.preset_key)))) {
    const passage=exercise.content.sourcePassage??exercise.content.passage;
    const key=passage.trim().replace(/\s+/g," ");
    if(originals.has(key))continue;
    const title=exercise.content.sourceTitle??exercise.content.title.split(" · ")[0];
    originals.set(key,{...exercise,content:{...exercise.content,title,passage,sourceTitle:title,sourcePassage:passage,challenges:undefined,marks:undefined,sentenceMarks:undefined,package:undefined}});
  }
  return [...originals.values()];
}
export interface Challenge { index:number; word:string; effect:Strategy; shown:string; sentenceStart?:number; sentenceEnd?:number; accepted?:string[] }
/** Sentences a sentence game uses: the studio's picks, or the shortest sentence per paragraph. */
export function selectedSentences(content:ExerciseContent):PassageSentence[] {
  const tokens=splitPassage(content.passage);
  const words=(sentence:PassageSentence)=>tokens.slice(sentence.start,sentence.end+1).filter(token=>/\p{L}/u.test(token)).length;
  const sentences=passageSentences(content.passage).filter(sentence=>words(sentence)>0);
  if(content.sentenceMarks?.length)return sentences.filter(sentence=>content.sentenceMarks!.includes(sentence.start));
  // A short complete sentence in each paragraph keeps the reading task manageable.
  const selected=new Map<number,PassageSentence>();
  for(const sentence of sentences){
    const current=selected.get(sentence.paragraph);
    if(!current||words(sentence)<words(current))selected.set(sentence.paragraph,sentence);
  }
  return [...selected.values()];
}
export function buildChallenges(content:ExerciseContent):Challenge[] {
  const tokens=splitPassage(content.passage);
  const mode=content.synonymMode??"clue";
  if(isSentenceGame(content.strategy)){
    const effect=content.strategy;
    return selectedSentences(content).flatMap(sentence=>tokens.flatMap((token,index)=>index>=sentence.start&&index<=sentence.end&&/\p{L}/u.test(token)
      ?[{index,word:cleanWord(token),effect,shown:effect==="backwards"?[...cleanWord(token)].reverse().join(""):bareToken(token),sentenceStart:sentence.start,sentenceEnd:sentence.end}]:[]));
  }
  const result:Challenge[]=[];
  const finish=(index:number,effect:Strategy)=>{
    const token=tokens[index];
    const word=cleanWord(token);
    const vocab=content.vocabulary[word];
    if(effect==="punctuation"){result.push({index,word:token.trimEnd().match(PUNCTUATION)![0],effect,shown:bareToken(token)});return;}
    if(effect==="synonym"&&mode==="produce"){
      const [primary,...rest]=acceptedSynonyms(vocab);
      result.push({index,word:primary,effect,shown:bareToken(token),accepted:rest.length?rest:undefined});return;
    }
    result.push({index,word,effect,shown:shownFor(effect,token,content.vocabulary,index,mode)});
  };
  const base=(position:number)=>content.strategy==="mixed"?(["missing","scramble","upside"] as const)[position%3]:content.strategy;
  if(content.marks?.length){
    const picked=new Set<number>();
    for(const mark of [...content.marks].sort((a,b)=>a.index-b.index)){
      if(picked.has(mark.index)||cleanWord(tokens[mark.index]??"")!==mark.word)continue;
      const effect=mark.effect??base(result.length);
      if(effect!=="upside"&&!effectApplies(effect,tokens[mark.index],content.vocabulary,mode))continue;
      picked.add(mark.index);finish(mark.index,effect);
    }
    return result;
  }
  const targets = new Set(content.targetWords.map(cleanWord));
  const priorities=new Set([...(content.priorityWords??[]),...Object.keys(content.vocabulary)].map(cleanWord));
  const limit=Math.min(MAX_CHALLENGES,Math.max(1,content.wordCount??MAX_CHALLENGES));
  const candidates:{word:string;index:number}[]=[];
  let eligible=0;
  tokens.forEach((token,index) => {
    const word=cleanWord(token);
    if (!isWord(word)) return;
    if (content.strategy!=="mixed" && !effectApplies(content.strategy,token,content.vocabulary,mode)) return;
    if (targets.size && !targets.has(word)) return;
    if (!targets.size && FILLER.has(word) && !priorities.has(word)) return;
    const sampled=eligible++ % 5 === 0;
    if (!targets.size && !priorities.has(word) && !sampled) return;
    candidates.push({word,index});
  });
  // Vocabulary takes priority even near the end of a long passage.
  const chosen=targets.size?candidates.slice(0,limit):candidates.sort((a,b)=>Number(priorities.has(b.word))-Number(priorities.has(a.word))).slice(0,limit).sort((a,b)=>a.index-b.index);
  chosen.forEach(({index})=>finish(index,base(result.length)));
  return result;
}
/** Saved answers keep letters lower-case; punctuation answers keep the mark itself. */
export const normalizeAnswer = (answer:string, word:string) => /[\p{L}\p{N}]/u.test(word) ? cleanWord(answer.trim()) : answer.trim();
const matches = (answer:string, word:string) => normalizeAnswer(answer,word) === normalizeAnswer(word,word) && normalizeAnswer(word,word).length>0;
export const correctAnswer = (answer:string, word:string, accepted:string[]=[]) => [word,...accepted].some(option=>matches(answer,option));
export const challengeCorrect = (challenge:Challenge, answer:string|undefined) => correctAnswer(answer??"",challenge.word,challenge.accepted);
// Assigned games use their saved manifest, even if word selection changes later.
export const exerciseChallenges = (content:ExerciseContent) => content.challenges ?? buildChallenges(content);
/** Whether clicking this word can add it to the practice's own game, without a separate twist. */
export function fitsGame(content:ExerciseContent,token:string):boolean {
  if(content.strategy==="mixed")return effectApplies("missing",token,content.vocabulary);
  return effectApplies(content.strategy,token,content.vocabulary,content.synonymMode??"clue");
}
/** Twists a word can take on its own, in the studio's word menu. */
export const twistsFor=(token:string,vocabulary:ExerciseContent["vocabulary"],mode:SynonymMode="clue")=>wordEffects.filter(effect=>effectApplies(effect,token,vocabulary,mode));
/** The games actually used by a practice's puzzle words, main game first. */
export function practiceGames(content:ExerciseContent,challenges=exerciseChallenges(content)):Strategy[] {
  const used=[...new Set(challenges.map(c=>c.effect))];
  if(!used.length)return [content.strategy];
  if(content.strategy==="mixed")return ["mixed",...used.filter(effect=>!["missing","scramble","upside"].includes(effect))];
  return used.includes(content.strategy)?[content.strategy,...used.filter(effect=>effect!==content.strategy)]:used;
}
const produceInstruction="Each highlighted word shows its definition. Type a word that means the same thing.";
/** Student instructions that describe every kind of puzzle in this practice. */
export function practiceInstruction(content:ExerciseContent,challenges=exerciseChallenges(content)):string {
  const describe=(effect:Strategy)=>effect==="synonym"&&content.synonymMode==="produce"?produceInstruction:strategies[effect].instruction;
  const games=practiceGames(content,challenges);
  if(games.length<=1)return describe(games[0]??content.strategy);
  return `This practice mixes ${games.length} kinds of puzzles. ${games.map(effect=>`${strategies[effect].name}: ${describe(effect)}`).join(" ")}`;
}
export function completedChallenges(content:ExerciseContent,progress:ExerciseProgress) {
  return exerciseChallenges(content).filter(c=>challengeCorrect(c,progress.answers[c.index])).length;
}
