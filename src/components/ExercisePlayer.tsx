import { useEffect, useMemo, useRef, useState } from "react";
import { exerciseChallenges, bareToken, challengeCorrect, completedChallenges, emptyProgress, normalizeAnswer, passageSentences, practiceGames, practiceInstruction, splitPassage, type Challenge, type ExerciseContent, type ExerciseProgress } from "../lib/exercises";
import {ReadAloud, type HeardWord} from "./ReadAloud";
import {WordCard, useWordSelection} from "./WordCard";
import {unlockWordAudio} from "../lib/wordAudio";

interface Props {
  content:ExerciseContent;
  initialProgress?:ExerciseProgress;
  completed?:boolean;
  preview?:boolean;
  assignmentId?:string;
  onSave?:(progress:ExerciseProgress,finish:boolean,action?:PlayerAction)=>Promise<void>;
  /** Label above the title, e.g. a package round's name. */
  eyebrow?:string;
  allowHints?:boolean;
  /** False when the full recording would reveal answers (package strategy rounds). */
  passageAudio?:boolean;
  /** A package strategy (0–2), so corrected sentences speak that round's puzzles. */
  narrationRound?:number;
  /** Shown when the last word is solved, in place of the default message. */
  finishedMessage?:string;
}
/** What a save records, so a package can log every attempt. */
export type PlayerAction={kind:"answer";index:number;answer:string}|{kind:"hint";index:number};
const prefixOf=(token:string)=>token.match(/^[^\p{L}\p{N}]*/u)?.[0]??"";
const suffixOf=(token:string)=>token.match(/[^\p{L}\p{N}]*$/u)?.[0]??"";
function describe(challenge:Challenge,position:number,produce:boolean):string {
  if(challenge.effect==="missing")return `Challenge ${position}: missing word`;
  if(challenge.effect==="punctuation")return `Challenge ${position}: missing punctuation after ${challenge.shown}`;
  if(produce)return `Challenge ${position}: a synonym for ${challenge.shown}`;
  return `Challenge ${position}: ${challenge.shown}`;
}
export function ExercisePlayer({content,initialProgress,completed=false,preview=false,assignmentId,onSave,eyebrow,allowHints=true,passageAudio=true,narrationRound,finishedMessage}:Props) {
  const challenges=useMemo(()=>exerciseChallenges(content),[content]);
  const [progress,setProgress]=useState(initialProgress??emptyProgress());
  const [selected,setSelected]=useState<number|undefined>(undefined);
  const [answer,setAnswer]=useState(selected===undefined?"":initialProgress?.answers[selected]??"");
  const [showCount,setShowCount]=useState(false);
  const [reread,setReread]=useState<{parts:{text:string;index:number}[];requestId:number}|undefined>();
  const tokens=useMemo(()=>splitPassage(content.passage),[content.passage]);
  const sentences=useMemo(()=>passageSentences(content.passage),[content.passage]);
  const [spoken,setSpoken]=useState<number|null>(null);
  const words=useWordSelection();
  const [hearWord,setHearWord]=useState<HeardWord|undefined>();
  // Sentences with correctly answered words play from their saved corrected clips.
  const corrections=useMemo(()=>sentences.flatMap(sentence=>{
    const solvedHere=challenges.filter(c=>c.index>=sentence.start&&c.index<=sentence.end&&challengeCorrect(c,progress.answers[c.index]));
    return solvedHere.length?[{sentenceStart:sentence.start,answers:Object.fromEntries(solvedHere.map(c=>[c.index,progress.answers[c.index]]))}]:[];
  }),[sentences,challenges,progress.answers]);
  const [busy,setBusy]=useState(false);
  const [finished,setFinished]=useState(completed);
  const [feedback,setFeedback]=useState("");
  const [error,setError]=useState("");
  const answerInput=useRef<HTMLInputElement>(null);
  const focusAnswer=useRef(false);
  useEffect(()=>{if(focusAnswer.current){answerInput.current?.focus();focusAnswer.current=false;}},[selected]);
  const active=challenges.find(c=>c.index===selected);
  const solved=completedChallenges(content,progress);
  const byIndex=new Map(challenges.map(c=>[c.index,c]));
  const produce=content.synonymMode==="produce";
  const isProduce=(challenge:Challenge)=>challenge.effect==="synonym"&&produce;
  const spokenParts=useMemo(()=>splitPassage(content.passage).map((token,index)=>{
    const c=challenges.find(c=>c.index===index);
    if(!c||challengeCorrect(c,progress.answers[index]))return {text:token,index};
    const text=c.effect==="missing"?"blank":c.effect==="endings"?c.shown.replace(/_/g,""):c.shown.replace(/_/g," blank ");
    return {text:`${prefixOf(token)}${text}${suffixOf(token)}`,index};
  }),[content.passage,challenges,progress.answers]);
  function select(index:number) { focusAnswer.current=true;setSelected(index); setAnswer(progress.answers[index]??""); setFeedback(""); setError(""); answerInput.current?.focus(); }
  async function persist(next:ExerciseProgress,finish=false,action?:PlayerAction) {
    if(busy) return false;
    setBusy(true); setError("");
    try { await onSave?.(next,finish,action); setProgress(next); if(finish)setFinished(true); return true; }
    catch { setError("Your progress could not be saved. Check your connection and try again. Your answer is still here."); return false; }
    finally { setBusy(false); }
  }
  async function check() {
    if(!active || !answer.trim())return;
    const next:ExerciseProgress={...progress,answers:{...progress.answers,[active.index]:normalizeAnswer(answer,active.word)}};
    // The last correct answer finishes the practice, so students do not have to find a separate button.
    const last=challengeCorrect(active,answer)&&challenges.every(c=>challengeCorrect(c,next.answers[c.index]));
    if(await persist(next,last,{kind:"answer",index:active.index,answer:next.answers[active.index]})) {
      if(challengeCorrect(active,answer)){
        setFeedback(last?"Correct! That was the last puzzle word.":"Correct, you got it! Listen to the sentence with your corrected word.");
        const sentence=sentences.find(s=>active.index>=s.start&&active.index<=s.end);
        if(sentence)setReread(current=>({parts:tokens.flatMap((text,index)=>index>=sentence.start&&index<=sentence.end?[{text,index}]:[]),requestId:(current?.requestId??0)+1}));
      }else setFeedback(active.effect==="punctuation"?"Not quite yet. Read the sentence aloud and listen for the pause.":isProduce(active)?"Not quite yet. Think of another word with the same meaning.":"Not quite yet. Reread the sentence or try a hint.");
    }
  }
  async function hint() {
    if(!active)return;
    await persist({...progress,hints:[...new Set([...progress.hints,active.index])]},false,{kind:"hint",index:active.index});
  }
  function hear(challenge:Challenge){
    unlockWordAudio();
    const sentence=sentences.find(s=>challenge.index>=s.start&&challenge.index<=s.end);
    if(!sentence)return;
    setHearWord(current=>({index:challenge.index,word:challenge.word,sentenceStart:sentence.start,requestId:(current?.requestId??0)+1}));
  }
  const definitionOf=(challenge:Challenge)=>content.vocabulary[challenge.effect==="synonym"?bareToken(tokens[challenge.index]).toLowerCase():challenge.word]?.definition;
  const guidance=practiceGames(content,challenges).length>1?"Select a highlighted word, type your answer, and check it."
    :content.strategy==="synonym"&&produce?"Select a highlighted word to begin."
    :content.strategy==="endings"?"Listen for words that sound unfinished. Hover over or select a word to reveal the missing spaces, then type the complete word."
    :content.strategy==="punctuation"?"Some punctuation marks are missing. Select a highlighted word and type the mark that belongs after it."
    :content.strategy==="scramble"?"Hover over a mixed-up word to see its definition, or select it to hear how it sounds."
    :content.strategy==="backwards"?"Each backwards sentence reads from right to left. Select a word and type it the right way round."
    :"Look for puzzle words as you read. Select one, type the original, and check your answer.";
  return <section className="exercise-player" aria-label="Reading activity">
    <div className="exercise-player-heading"><div><p className="eyebrow">{eyebrow??(preview?"Teacher preview":"Word quest")}</p><h2 tabIndex={-1}>{content.title}</h2></div>
      <span className="exercise-count">{solved} / {challenges.length} solved</span></div>
    <p>{practiceInstruction(content,challenges)} {guidance}</p>
    <button type="button" className="text-button" aria-expanded={showCount} onClick={()=>setShowCount(value=>!value)}>How many puzzle words?</button>
    {showCount&&<p className="word-hint">There {challenges.length===1?"is":"are"} {challenges.length} puzzle {challenges.length===1?"word":"words"} in this practice.</p>}
    <ReadAloud content={{...content,challenges}} answers={progress.answers} parts={spokenParts} assignmentId={assignmentId} onWord={setSpoken} sentence={reread} corrections={corrections} speakWord={words.speakWord} hearWord={hearWord} round={narrationRound} passageAudio={passageAudio}/>
    <progress aria-label="Words solved" value={solved} max={Math.max(challenges.length,1)} />
    <div className={`exercise-play-area ${finished?"is-finished":""}`}><div className="reading-passage">{(()=>{
      const renderToken=(token:string,index:number,reversed=false)=>{
      const challenge=byIndex.get(index);
      if(!challenge)return token.trim()
        ?<span key={index} className={`reading-token is-listenable${spoken===index?" is-spoken":""}${words.card?.index===index?" is-looked-up":""}`} title="Hear this word and see what it means" onClick={()=>words.select(index,token)}>{token}</span>
        :<span key={index} className="reading-token">{token}</span>;
      const done=challengeCorrect(challenge,progress.answers[index]);
      const definition=challenge.effect==="scramble"&&!done?definitionOf(challenge):undefined;
      const before=reversed?suffixOf(token):prefixOf(token);
      const after=challenge.effect==="punctuation"&&!done?"":reversed?prefixOf(token):suffixOf(token);
      const body=done?bareToken(token)
        :challenge.effect==="endings"?<>{bareToken(token).slice(0,challenge.shown.replace(/_/g,"").length)}<span className="ending-spaces">{challenge.shown.match(/_+$/)?.[0]}</span></>
        :challenge.effect==="punctuation"?<>{challenge.shown}<span className="punctuation-blank" aria-hidden="true">▢</span></>
        :challenge.effect==="upside"&&challenge.sentenceStart===undefined?<span className="word-upside">{challenge.shown}</span>
        :challenge.shown;
      return <span key={index}>{before}<button type="button" disabled={busy}
        className={`reading-word ${challenge.effect==="endings"&&!done?"missing-ending":""} ${challenge.effect==="punctuation"&&!done?"missing-punctuation":""} ${done?"is-solved":""} ${selected===index?"is-selected":""} ${spoken===index?"is-spoken":""}`}
        aria-label={done?`Solved word: ${bareToken(token)}`:describe(challenge,challenges.indexOf(challenge)+1,isProduce(challenge))}
        title={definition} aria-pressed={selected===index} onClick={()=>select(index)}>{body}</button>
        {!done&&challenge.effect==="synonym"&&definitionOf(challenge)&&<span className="synonym-definition"> [{definitionOf(challenge)}]</span>}{after}</span>;
      };
      const groups=new Map<number,{end:number;indexes:number[]}>();
      for(const challenge of challenges){
        if(challenge.sentenceStart===undefined||challenge.sentenceEnd===undefined)continue;
        const group=groups.get(challenge.sentenceStart)??{end:challenge.sentenceEnd,indexes:[]};
        group.indexes.push(challenge.index);groups.set(challenge.sentenceStart,group);
      }
      const paragraphs:{start:number;end:number}[]=[];
      let start=0;
      tokens.forEach((token,index)=>{
        if(/(?:\r?\n[\t ]*){2,}/.test(token)){
          if(tokens.slice(start,index).some(text=>text.trim()))paragraphs.push({start,end:index-1});
          start=index+1;
        }
      });
      if(tokens.slice(start).some(text=>text.trim()))paragraphs.push({start,end:tokens.length-1});
      return paragraphs.map(({start,end},paragraph)=>{
      const count=challenges.filter(challenge=>challenge.index>=start&&challenge.index<=end).length;
      const passage=[];
      for(let index=start;index<=end;index++){
        const group=groups.get(index);
        if(group){
          const done=group.indexes.every(i=>challengeCorrect(byIndex.get(i)!,progress.answers[i]));
          const backwards=byIndex.get(group.indexes[0])?.effect==="backwards";
          const rendered=tokens.slice(index,group.end+1).map((token,offset)=>renderToken(token,index+offset,backwards&&!done));
          passage.push(<span key={index} className={done?"restored-sentence":backwards?"sentence-backwards":"sentence-upside"}>{backwards&&!done?rendered.reverse():rendered}</span>);
          index=group.end;
        }else passage.push(renderToken(tokens[index],index));
      }
      return <div className="practice-paragraph" key={start}><span className="paragraph-word-count">Paragraph {paragraph+1} · {count} practice {count===1?"word":"words"}</span><p>{passage}</p></div>;
      });
    })()}</div>
    {!finished&&!active&&<p className="word-answer people-help">Look for a puzzle word in the passage and select it to begin.</p>}
    {!finished && active && <form className="word-answer" onSubmit={event=>{event.preventDefault(); void check();}}>
      <label htmlFor="word-answer">{active.effect==="punctuation"?`Punctuation mark for challenge ${challenges.indexOf(active)+1}`:isProduce(active)?`A synonym for “${active.shown}” (challenge ${challenges.indexOf(active)+1})`:`Original word for challenge ${challenges.indexOf(active)+1}`}</label>
      <div className="exercise-actions"><input ref={answerInput} id="word-answer" value={answer} maxLength={100} autoComplete="off" autoCapitalize="none" spellCheck={false}
        disabled={busy} onChange={event=>{setAnswer(event.target.value);setFeedback("");}} />
        <button type="submit" className="primary-button" disabled={busy||!answer.trim()}>{busy?"Saving...":"Check answer"}</button>
        {allowHints&&<button type="button" className="secondary-button" disabled={busy||progress.hints.includes(active.index)} onClick={()=>void hint()}>Hint</button>}
        {active.effect==="scramble"&&<button type="button" className="secondary-button" disabled={busy} onClick={()=>hear(active)}>Hear this word</button>}</div>
      {active.effect==="scramble"&&definitionOf(active)&&<p className="people-help">Definition: {definitionOf(active)}</p>}
      {progress.hints.includes(active.index) && <p className="word-hint">{active.effect==="punctuation"?"It is one of these marks: . , ! ? ; or :":`${isProduce(active)?"One synonym starts":"Starts"} with “${active.word[0]}” and has ${active.word.length} letters.`}
        {!isProduce(active)&&content.vocabulary[active.word]?.definition && ` ${content.vocabulary[active.word].definition}`}</p>}
      <p className="people-help">{preview?"Preview only. Answers do not create student records.":allowHints?"Checked answers and hints are saved. You can return to this practice later.":"Checked answers are saved. You can return to this practice later."}</p>
      <div role="status">{feedback && <p>{feedback}</p>}</div>
      {error && <p role="alert" className="error-message">{error}</p>}
    </form>}</div>
    <div role="status">{finished && finishedMessage!==undefined?<p className="exercise-finished">{finishedMessage}</p>:finished && <p className="exercise-finished">Quest complete! {produce&&challenges.every(c=>c.effect==="synonym")?`You found a synonym for ${challenges.length===1?"the word":`all ${challenges.length} words`}.`:challenges.length===1?"You solved the puzzle word.":`You solved all ${challenges.length} puzzle words.`}</p>}</div>
    {!finished&&!active&&error && <p role="alert" className="error-message">{error}</p>}
    {!finished && <button type="button" className="primary-button" disabled={busy||solved!==challenges.length||!challenges.length}
      onClick={()=>void persist(progress,true)}>Finish practice</button>}
    {words.card&&<WordCard selected={words.card} teacherDefinition={content.vocabulary[words.card.word]?.definition} onHear={words.replay} onClose={words.close}/>}
  </section>;
}
