import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MAX_CHALLENGES, acceptedSynonyms, fitsGame, twistsFor, bareToken, buildChallenges, cleanWord, effectApplies, isSentenceGame, passageLibrary, passageSentences, reconcileMarks, reconcileSentenceMarks, splitPassage, strategies, strategyKeys, validateExercise, wordEffects, type Exercise, type ExerciseContent, type VocabularyEntry, type WordEffect, type WordMark, type Strategy } from "../lib/exercises";

export type StudioMode = "create"|"edit"|"customize";
export const NARRATION_LIMIT = 5000;
interface Props {
  initial:ExerciseContent;
  mode:StudioMode;
  library:Exercise[];
  busy:boolean;
  /** A save error from the parent, shown beside the save button. */
  error:string;
  onSave:(content:ExerciseContent)=>void;
  onPreview:(content:ExerciseContent)=>void;
  onCancel:()=>void;
  /** Called whenever the draft starts or stops differing from what was opened. */
  onDirtyChange?:(dirty:boolean)=>void;
  /** Wording when the studio designs one strategy of a package instead of a saved practice. */
  labels?:{heading:string;save:string;help:string;back:string};
  /** Games another strategy of the package already uses, shown as taken. */
  takenGames?:Strategy[];
}
const parseAccepted=(text:string)=>text.split(",").map(item=>item.trim()).filter((item,i,all)=>item&&all.indexOf(item)===i);
/** Keeps the teacher's typing (commas, spaces) while saving the parsed list as they type. */
function AcceptedInput({value,disabled,onChange}:{value:string[];disabled:boolean;onChange:(accepted:string[])=>void}) {
  const [text,setText]=useState(value.join(", "));
  return <input id="studio-accepted" value={text} disabled={disabled} placeholder="disorder, mayhem"
    onChange={event=>{setText(event.target.value);onChange(parseAccepted(event.target.value));}}
    onBlur={()=>setText(parseAccepted(text).join(", "))}/>;
}
const groups:{key:"word"|"sentence"|"review";title:string;hint:string}[]=[
  {key:"word",title:"Word games",hint:"Pick individual words. Each can carry its own twist."},
  {key:"sentence",title:"Sentence games",hint:"Pick whole sentences. Every word inside becomes a puzzle."},
  {key:"review",title:"Still being decided",hint:"Available, but their final shape is under review."},
];
const stats=(passage:string)=>{
  const tokens=splitPassage(passage);
  return {words:tokens.filter(token=>/\p{L}|\p{N}/u.test(token)).length,sentences:passage.trim()?passageSentences(passage).length:0,paragraphs:passage.split(/(?:\r?\n[\t ]*){2,}/).filter(part=>part.trim()).length,characters:passage.length};
};
/** Finalizes a draft for saving: trimmed text, lineage, and no stale manifest. */
export function finishDraft(draft:ExerciseContent):ExerciseContent {
  const vocabulary:ExerciseContent["vocabulary"]={};
  for(const [word,entry] of Object.entries(draft.vocabulary)){
    const accepted=[...new Set((entry.accepted??[]).map(item=>item.trim()).filter(Boolean))];
    if(!entry.synonym.trim()&&!entry.definition.trim()&&!accepted.length)continue;
    vocabulary[word]={synonym:entry.synonym.trim(),definition:entry.definition.trim(),...(accepted.length?{accepted}:{})};
  }
  const passage=draft.passage.trim();
  const content:ExerciseContent={...draft,title:draft.title.trim(),passage,vocabulary,sourceTitle:draft.sourceTitle??draft.title.trim(),sourcePassage:draft.sourcePassage??passage,
    marks:draft.marks?.length?reconcileMarks(draft.marks,passage):undefined,sentenceMarks:draft.sentenceMarks?.length?reconcileSentenceMarks(draft.sentenceMarks,passage):undefined,
    wordCount:draft.wordCount&&draft.wordCount<MAX_CHALLENGES?draft.wordCount:undefined,synonymMode:draft.strategy==="synonym"?draft.synonymMode??"clue":undefined};
  delete content.challenges;delete content.sentenceNumbers;
  for(const key of Object.keys(content) as (keyof ExerciseContent)[])if(content[key]===undefined)delete content[key];
  return content;
}
export function PracticeStudio({initial,mode,library,busy,error,onSave,onPreview,onCancel,onDirtyChange,labels,takenGames=[]}:Props) {
  const [draft,setDraft]=useState<ExerciseContent>(initial);
  const initialText=useRef(JSON.stringify(initial));
  useEffect(()=>{onDirtyChange?.(JSON.stringify(draft)!==initialText.current);},[draft,onDirtyChange]);
  const [phase,setPhase]=useState<1|2>(mode==="create"&&!initial.passage.trim()?1:2);
  const [inspected,setInspected]=useState<number|null>(null);
  const [studentView,setStudentView]=useState(false);
  const [hoverSentence,setHoverSentence]=useState<number|null>(null);
  const [problem,setProblem]=useState("");
  const [passageChanged,setPassageChanged]=useState(false);
  // Once a teacher picks or adjusts a word, the selection is theirs; emptying it does not fall back to automatic picks.
  const [manualPicks,setManualPicks]=useState(Boolean(initial.marks?.length||initial.sentenceMarks?.length));
  const root=useRef<HTMLFormElement>(null);
  const titleRef=useRef<HTMLInputElement>(null);
  useEffect(()=>{root.current?.focus({preventScroll:true});},[]);
  useEffect(()=>{setProblem("");},[phase]);
  const tokens=useMemo(()=>splitPassage(draft.passage),[draft.passage]);
  const sentences=useMemo(()=>passageSentences(draft.passage),[draft.passage]);
  const sentenceOf=useMemo(()=>{const map=new Map<number,number>();for(const sentence of sentences)for(let i=sentence.start;i<=sentence.end;i++)map.set(i,sentence.start);return map;},[sentences]);
  const sentenceGame=isSentenceGame(draft.strategy);
  const manual=manualPicks;
  const challenges=useMemo(()=>{
    if(manualPicks&&!(isSentenceGame(draft.strategy)?draft.sentenceMarks?.length:draft.marks?.length))return [];
    try{return buildChallenges(draft);}catch{return [];}
  },[draft,manualPicks]);
  const byIndex=useMemo(()=>new Map(challenges.map(c=>[c.index,c])),[challenges]);
  // Picks that the current game (or the word's twist) cannot turn into a puzzle yet. They stay visible so they can be fixed or removed.
  const unfit=manualPicks&&!sentenceGame?(draft.marks??[]).filter(mark=>!byIndex.has(mark.index)):[];
  const unfitIndexes=new Set(unfit.map(mark=>mark.index));
  const removeUnfit=()=>{setDraft(current=>({...current,marks:(current.marks??[]).filter(mark=>!unfitIndexes.has(mark.index))}));setInspected(null);};
  const mode2=draft.synonymMode??"clue";
  const counts=stats(draft.passage);
  const update=(patch:Partial<ExerciseContent>)=>setDraft(current=>({...current,...patch}));
  const occurrences=(word:string)=>tokens.flatMap((token,index)=>cleanWord(token)===word?[index]:[]);

  /** The current picks as explicit marks: the teacher's own, or the automatic ones they are taking over. */
  const baseMarks=(current:ExerciseContent):WordMark[]=>manualPicks?current.marks??[]:challenges.map(c=>({index:c.index,word:cleanWord(tokens[c.index])}));
  const baseSentences=(current:ExerciseContent):number[]=>manualPicks?current.sentenceMarks??[]:[...new Set(challenges.flatMap(c=>c.sentenceStart===undefined?[]:[c.sentenceStart]))];
  /** Whether a click can add this word: it fits the game, or the game only needs the teacher's details. */
  const canPick=(index:number)=>fitsGame(draft,tokens[index])||((draft.strategy==="synonym"||draft.strategy==="definition")&&effectApplies("missing",tokens[index],draft.vocabulary));
  /** Adds words; a word that does not fit the game is only opened, so its twist can be chosen. */
  function pickWord(index:number,effect?:WordEffect,...more:number[]){
    const indexes=[index,...more].filter(i=>/\p{L}/u.test(cleanWord(tokens[i]??"")));
    setInspected(index);
    const adding=indexes.filter(i=>effect||canPick(i));
    if(!adding.length)return;
    setManualPicks(true);
    setDraft(current=>{
      const base=baseMarks(current);
      const added=adding.filter(i=>!base.some(mark=>mark.index===i)).map(i=>({index:i,word:cleanWord(tokens[i]),...(effect?{effect}:{})}));
      return {...current,marks:[...base,...added].sort((a,b)=>a.index-b.index)};
    });
  }
  function unpick(index:number){
    setManualPicks(true);
    setDraft(current=>({...current,marks:baseMarks(current).filter(mark=>mark.index!==index)}));
    setInspected(null);
  }
  function toggleSentence(index:number){
    const start=sentenceOf.get(index);if(start===undefined)return;
    setManualPicks(true);
    setDraft(current=>{
      const base=baseSentences(current);
      return {...current,sentenceMarks:base.includes(start)?base.filter(s=>s!==start):[...base,start].sort((a,b)=>a-b)};
    });
  }
  const resetPicks=()=>{update({marks:undefined,sentenceMarks:undefined});setManualPicks(false);setInspected(null);};
  function setEffect(index:number,effect:WordEffect|""){
    setManualPicks(true);
    setDraft(current=>({...current,marks:baseMarks(current).map(mark=>mark.index===index?{...mark,effect:effect||undefined}:mark)}));
  }
  function setVocabulary(word:string,patch:Partial<VocabularyEntry>){
    setDraft(current=>{
      const existing=current.vocabulary[word] as VocabularyEntry|undefined;
      const entry:VocabularyEntry={synonym:existing?.synonym??"",definition:existing?.definition??"",...(existing?.accepted?{accepted:existing.accepted}:{}),...patch};
      return {...current,vocabulary:{...current.vocabulary,[word]:entry}};
    });
  }
  function next(){
    const title=draft.title.trim();
    if(!title||title.length>120){setProblem("Give the practice a title of up to 120 characters.");titleRef.current?.focus();return;}
    if(draft.passage.trim().length<40||draft.passage.length>20000){setProblem("Enter a passage between 40 and 20,000 characters.");return;}
    if(passageChanged){
      update({marks:draft.marks?.length?reconcileMarks(draft.marks,draft.passage):undefined,sentenceMarks:draft.sentenceMarks?.length?reconcileSentenceMarks(draft.sentenceMarks,draft.passage):undefined});
      setPassageChanged(false);
    }
    setInspected(null);setPhase(2);
  }
  function finalize():ExerciseContent|null {
    if(manualPicks&&!(sentenceGame?draft.sentenceMarks?.length:draft.marks?.length)){setProblem(sentenceGame?"Pick at least one sentence, or go back to automatic sentences.":"Pick at least one word, or go back to automatic picks.");return null;}
    if(unfit.length){setProblem(`${unfit.length} picked ${unfit.length===1?"word does":"words do"} not fit this game yet: ${unfit.slice(0,5).map(mark=>mark.word).join(", ")}. Give ${unfit.length===1?"it":"each"} a twist or details, or remove ${unfit.length===1?"it":"them"}.`);return null;}
    const content=finishDraft(draft);
    const invalid=validateExercise(content);
    if(invalid){setProblem(invalid);return null;}
    setProblem("");return content;
  }
  function usePassage(exercise:Exercise){
    update({title:draft.title.trim()?draft.title:exercise.content.title,passage:exercise.content.passage,sourceTitle:exercise.content.title,sourcePassage:exercise.content.passage,vocabulary:{...exercise.content.vocabulary,...draft.vocabulary},marks:undefined,sentenceMarks:undefined});
    setManualPicks(false);setPassageChanged(true);
  }
  const heading=labels?.heading??(mode==="edit"?"Edit practice":mode==="customize"?"Customize practice":"Create practice");
  const saveLabel=busy?"Saving…":labels?.save??(mode==="edit"?"Save changes":"Save practice");
  const inspectedToken=inspected!==null?tokens[inspected]:undefined;
  const inspectedWord=inspectedToken?cleanWord(inspectedToken):"";
  const inspectedMark=inspected!==null?draft.marks?.find(mark=>mark.index===inspected):undefined;
  const inspectedChallenge=inspected!==null?byIndex.get(inspected):undefined;
  const inspectedVocab=draft.vocabulary[inspectedWord];
  const picked=inspected!==null&&(byIndex.has(inspected)||Boolean(manual&&inspectedMark));
  const inspectedTwists=inspectedToken?twistsFor(inspectedToken,draft.vocabulary,mode2):[];
  const oneAnswer=draft.strategy==="synonym"&&mode2==="produce"?[...new Set(challenges.filter(c=>c.effect==="synonym"&&!c.accepted?.length).map(c=>cleanWord(tokens[c.index])))]:[];
  const effectsInUse=[...new Set(challenges.map(c=>c.effect))];
  const needDetails=(draft.strategy==="synonym"||draft.strategy==="definition")?[...new Set((draft.marks?.length?draft.marks.map(m=>m.word):Object.keys(draft.vocabulary)).filter(word=>!effectApplies(draft.strategy,word,draft.vocabulary,mode2)&&occurrences(word).length))]:[];

  const stepper=<ol className="studio-steps" aria-label="Studio steps">
    <li aria-current={phase===1?"step":undefined}><button type="button" onClick={()=>setPhase(1)}><span className="studio-step-number">1</span><span><strong>Passage</strong><small>Write or paste the text</small></span></button></li>
    <li aria-current={phase===2?"step":undefined}><button type="button" onClick={next} disabled={phase===2}><span className="studio-step-number">2</span><span><strong>Gamify</strong><small>Pick words, choose the game</small></span></button></li>
  </ol>;

  return <form ref={root} tabIndex={-1} className={`practice-studio phase-${phase}`} aria-label="Practice studio" onSubmit={event=>{event.preventDefault();if(phase===1)next();else{const content=finalize();if(content)onSave(content);}}}>
    <header className="studio-header">
      <div className="studio-title"><p className="eyebrow">{heading}</p>
        <label className="sr-only" htmlFor="studio-title">Title</label>
        <input ref={titleRef} id="studio-title" className="studio-title-input" maxLength={120} placeholder="Name this practice…" value={draft.title} onChange={event=>update({title:event.target.value})} disabled={busy}/>
        <p className="people-help">{labels?labels.help:mode==="edit"?"Saving updates this practice. Classrooms that already have it keep their assigned version.":mode==="customize"?"Saving creates a new practice; the original stays in your library.":"Your draft lives here until you save it. You will be asked before leaving discards it."}</p></div>
      {stepper}
      <button type="button" className="text-button studio-close" onClick={onCancel} disabled={busy}>← {labels?.back??"Back to library"}</button>
    </header>

    {phase===1&&<div className="studio-passage-phase">
      <section className="studio-panel studio-writing" aria-labelledby="studio-passage-heading">
        <div className="studio-panel-heading"><h3 id="studio-passage-heading">Your passage</h3><span className="studio-stats" aria-live="polite">{counts.words} words · {counts.sentences} sentences · {counts.paragraphs} paragraphs</span></div>
        <label className="sr-only" htmlFor="studio-passage">Reading passage</label>
        <textarea id="studio-passage" className="studio-passage-input" rows={14} maxLength={20000} placeholder="Paste or type the passage your students will read. Leave a blank line between paragraphs." value={draft.passage} disabled={busy}
          onChange={event=>{update({passage:event.target.value});setPassageChanged(true);}}/>
        <div className="studio-passage-footer">
          <span className={counts.characters>NARRATION_LIMIT?"studio-limit is-over":"studio-limit"}>{counts.characters.toLocaleString()} / {NARRATION_LIMIT.toLocaleString()} spoken characters{counts.characters>NARRATION_LIMIT?" — shorten the passage before assigning; narration stops at 5,000.":""}</span>
          {draft.sourceTitle&&draft.sourcePassage&&draft.passage!==draft.sourcePassage&&<button type="button" className="text-button" onClick={()=>{update({passage:draft.sourcePassage!});setPassageChanged(true);}}>Restore original passage</button>}
        </div>
      </section>
      <aside className="studio-panel studio-library" aria-labelledby="studio-library-heading">
        <h3 id="studio-library-heading">Start from the passage library</h3>
        <p className="people-help">Original passages, each listed once. Choosing one fills the passage; you can still edit it.</p>
        <ul className="studio-library-list">{passageLibrary(library).map(exercise=><li key={exercise.id}>
          <button type="button" className="studio-library-item" disabled={busy} aria-pressed={draft.sourcePassage===exercise.content.passage} onClick={()=>usePassage(exercise)}>
            <strong>{exercise.content.title}</strong><span>{exercise.content.passage.slice(0,140)}…</span></button></li>)}
          {!passageLibrary(library).length&&<li className="people-help">No passages yet. Paste your own on the left.</li>}</ul>
      </aside>
      <div className="studio-actions">
        <button type="submit" className="primary-button" disabled={busy}>Next: Gamify →</button>
        <button type="button" className="text-button" onClick={onCancel} disabled={busy}>Cancel</button>
        {problem&&<p className="error-message studio-problem" role="alert">{problem}</p>}
      </div>
    </div>}

    {phase===2&&<div className="studio-gamify-phase">
      <section className="studio-panel studio-canvas" aria-labelledby="studio-canvas-heading">
        <div className="studio-panel-heading">
          <div><h3 id="studio-canvas-heading">{sentenceGame?"Click a sentence to make it a puzzle":"Click words to make them puzzle words"}</h3>
            <p className="people-help">{sentenceGame?"Every word in a picked sentence becomes a puzzle word. Click again to release it.":manual?"Click an unpicked word to add it. Click a picked word to adjust its twist or add details, and click it again to remove it.":"These are the automatic picks. Click any word to take over the selection."}</p></div>
          <div className="studio-canvas-tools">
            <label className="studio-toggle"><input type="checkbox" checked={studentView} onChange={event=>setStudentView(event.target.checked)}/>Student view</label>
            <button type="button" className="text-button" onClick={()=>setPhase(1)}>Edit passage</button>
          </div>
        </div>
        <div className={`studio-passage ${studentView?"is-student-view":""}`}>{(()=>{
          const paragraphs:{start:number;end:number}[]=[];let start=0;
          tokens.forEach((token,index)=>{if(/(?:\r?\n[\t ]*){2,}/.test(token)){if(tokens.slice(start,index).some(t=>t.trim()))paragraphs.push({start,end:index-1});start=index+1;}});
          if(tokens.slice(start).some(t=>t.trim()))paragraphs.push({start,end:tokens.length-1});
          return paragraphs.map(({start:startIndex,end},paragraph)=><p key={startIndex} className="studio-paragraph"><span className="paragraph-word-count">Paragraph {paragraph+1} · {challenges.filter(c=>c.index>=startIndex&&c.index<=end).length} puzzle words</span>{(()=>{const rendered=tokens.slice(startIndex,end+1).map((token,offset)=>{
            const index=startIndex+offset;
            if(!/\p{L}|\p{N}/u.test(token))return <span key={index} className="reading-token">{token}</span>;
            const challenge=byIndex.get(index);
            const sentenceStart=sentenceOf.get(index);
            const inSentence=sentenceGame&&sentenceStart!==undefined&&hoverSentence===sentenceStart;
            const details=draft.vocabulary[cleanWord(token)];
            const hasDetails=Boolean(details&&(details.definition||details.synonym||details.accepted?.length));
            const isUnfit=unfitIndexes.has(index);
            const classes=["studio-word",challenge?`is-picked effect-${challenge.effect}`:"",isUnfit?"is-picked is-unfit":"",!manual&&challenge?"is-auto":"",inspected===index?"is-inspected":"",inSentence?"is-sentence-hover":"",hasDetails?"has-details":""].filter(Boolean).join(" ");
            const label=`${bareToken(token)}${challenge?`, puzzle word (${strategies[challenge.effect].name})`:isUnfit?", picked but does not fit this game yet":""}${hasDetails?", has details":""}`;
            const reversed=studentView&&challenge?.effect==="backwards";
            const prefix=token.match(/^[^\p{L}\p{N}]*/u)?.[0],suffix=challenge?.effect==="punctuation"&&studentView?"":token.match(/[^\p{L}\p{N}]*$/u)?.[0];
            return <span key={index} className="studio-token">{reversed?suffix:prefix}<button type="button" className={classes} aria-pressed={Boolean(challenge)||isUnfit} aria-label={label} disabled={busy}
              onMouseEnter={()=>sentenceGame&&setHoverSentence(sentenceStart??null)} onMouseLeave={()=>sentenceGame&&setHoverSentence(null)}
              onClick={()=>sentenceGame?toggleSentence(index):!(challenge||isUnfit)?pickWord(index):inspected===index?unpick(index):setInspected(index)}>
              {studentView&&challenge?<span className={challenge.effect==="upside"?"word-upside":""}>{challenge.effect==="punctuation"?<>{challenge.shown}<span className="punctuation-blank" aria-hidden="true">▢</span></>:challenge.shown}</span>:bareToken(token)}
              {hasDetails&&!studentView&&<span className="studio-detail-dot" aria-hidden="true"/>}
            </button>{reversed?prefix:suffix}</span>;
          });
            // Students see a backwards sentence with its word order reversed too.
            if(studentView&&draft.strategy==="backwards")for(const start of new Set(challenges.flatMap(c=>c.sentenceStart!==undefined&&c.sentenceStart>=startIndex&&c.sentenceStart<=end?[c.sentenceStart]:[]))){
              const finish=challenges.find(c=>c.sentenceStart===start)!.sentenceEnd!;
              const from=start-startIndex,to=finish-startIndex;
              rendered.splice(from,to-from+1,...rendered.slice(from,to+1).reverse());
            }
            return rendered;
          })()}</p>);
        })()}</div>
        {effectsInUse.length>0&&<ul className="studio-legend" aria-label="Twists in this practice">{effectsInUse.map(effect=><li key={effect} className={`effect-${effect}`}><span className="studio-legend-swatch" aria-hidden="true"/>{strategies[effect].name} · {challenges.filter(c=>c.effect===effect).length}</li>)}</ul>}
      </section>

      <aside className="studio-inspector" aria-label="Gamification controls">
        <section className="studio-panel" aria-labelledby="studio-game-heading">
          <h3 id="studio-game-heading">Game</h3>
          {groups.map(group=>{
            const keys=strategyKeys.filter(key=>strategies[key].group===group.key);
            return <div key={group.key} className="studio-game-group"><p className="studio-group-title"><strong>{group.title}</strong><span>{group.hint}</span></p>
              <div className="studio-game-options" role="radiogroup" aria-label={group.title}>{keys.map(key=><button key={key} type="button" role="radio" aria-checked={draft.strategy===key} className={`studio-game-option ${draft.strategy===key?"is-selected":""}`} disabled={busy||takenGames.includes(key)}
                onClick={()=>{if(isSentenceGame(key)!==sentenceGame){update({strategy:key,marks:undefined,sentenceMarks:undefined});setManualPicks(false);}else update({strategy:key});setInspected(null);}}>
                <strong>{strategies[key].name}</strong><span>{takenGames.includes(key)?"Used by another strategy in this package.":strategies[key].summary}</span></button>)}</div></div>;
          })}
          {draft.strategy==="synonym"&&<fieldset className="studio-option-set"><legend>How students play</legend>
            <label><input type="radio" name="synonym-mode" checked={mode2==="clue"} onChange={()=>update({synonymMode:"clue"})}/><span><strong>Synonym clue</strong><small>The passage word is replaced by a synonym. Students type the passage word.</small></span></label>
            <label><input type="radio" name="synonym-mode" checked={mode2==="produce"} onChange={()=>update({synonymMode:"produce"})}/><span><strong>Think of a synonym</strong><small>The passage word stays, with its definition. Students type any accepted synonym.</small></span></label>
          </fieldset>}
        </section>

        {!sentenceGame&&<section className="studio-panel" aria-labelledby="studio-picks-heading">
          <div className="studio-panel-heading"><h3 id="studio-picks-heading">Puzzle words</h3><span className={`studio-count ${challenges.length>MAX_CHALLENGES?"is-over":""}`}>{challenges.length} / {MAX_CHALLENGES}</span></div>
          {unfit.length>0&&<div className="studio-warning" role="status"><p>{unfit.length} picked {unfit.length===1?"word does":"words do"} not fit {strategies[draft.strategy].name}: {unfit.slice(0,6).map((mark,i)=><button key={mark.index} type="button" className="text-button" onClick={()=>setInspected(mark.index)}>{mark.word}{i<Math.min(unfit.length,6)-1?",":""}</button>)}{unfit.length>6?` and ${unfit.length-6} more`:""}. Give {unfit.length===1?"it":"each"} a twist or details, or remove {unfit.length===1?"it":"them"}.</p>
            <button type="button" className="text-button" disabled={busy} onClick={removeUnfit}>Remove words that don’t fit</button></div>}
          {oneAnswer.length>0&&<p className="studio-warning">Only one answer counts for: {oneAnswer.slice(0,6).map((word,i)=><button key={word} type="button" className="text-button" onClick={()=>{const index=occurrences(word)[0];if(index!==undefined)setInspected(index);}}>{word}{i<Math.min(oneAnswer.length,6)-1?",":""}</button>)}{oneAnswer.length>6?` and ${oneAnswer.length-6} more`:""}. Add other accepted synonyms so good answers are not marked wrong.</p>}
          {manual?<><p className="people-help">You are choosing the words. Click words in the passage to add or inspect them.</p>
              <button type="button" className="text-button" onClick={resetPicks} disabled={busy}>Back to automatic picks</button></>
            :<><label htmlFor="studio-word-count">Choose up to <strong>{draft.wordCount??MAX_CHALLENGES}</strong> words automatically</label>
              <input id="studio-word-count" type="range" min={1} max={MAX_CHALLENGES} value={draft.wordCount??MAX_CHALLENGES} onChange={event=>update({wordCount:Number(event.target.value)})} disabled={busy}/>
              <p className="people-help">Words with definitions or synonyms are favored. Click any word in the passage to pick words yourself instead.</p></>}
        </section>}
        {sentenceGame&&<section className="studio-panel" aria-labelledby="studio-sentences-heading">
          <div className="studio-panel-heading"><h3 id="studio-sentences-heading">Sentences</h3><span className={`studio-count ${challenges.length>MAX_CHALLENGES?"is-over":""}`}>{challenges.length} / {MAX_CHALLENGES} words</span></div>
          <p className="people-help">{manual?`${draft.sentenceMarks?.length??0} picked sentence${draft.sentenceMarks?.length===1?"":"s"}. Click a sentence in the passage to add or release it.`:"The shortest sentence in each paragraph is picked automatically. Click any sentence to choose your own."}</p>
          {manual&&<button type="button" className="text-button" onClick={resetPicks} disabled={busy}>Back to automatic sentences</button>}
        </section>}

        {inspected!==null&&inspectedToken&&!sentenceGame&&<section className="studio-panel studio-word-panel" aria-labelledby="studio-word-heading">
          <div className="studio-panel-heading"><h3 id="studio-word-heading">“{bareToken(inspectedToken)}”</h3><button type="button" className="text-button" onClick={()=>setInspected(null)}>Done</button></div>
          <p className="people-help">{occurrences(inspectedWord).length>1?`Appears ${occurrences(inspectedWord).length} times. Details apply to every occurrence; the pick applies to this one.`:"Appears once in the passage."}</p>
          <div className="studio-word-controls">
            {picked?<button type="button" className="secondary-button" disabled={busy} onClick={()=>unpick(inspected)}>Remove from puzzle</button>
              :canPick(inspected)?<button type="button" className="primary-button" disabled={busy} onClick={()=>pickWord(inspected)}>Make it a puzzle word</button>:null}
            {occurrences(inspectedWord).length>1&&canPick(inspected)&&<button type="button" className="text-button" disabled={busy} onClick={()=>pickWord(inspected,undefined,...occurrences(inspectedWord))}>Pick every occurrence</button>}
          </div>
          {!picked&&!canPick(inspected)&&(inspectedTwists.length
            ?<Field label={`“${bareToken(inspectedToken)}” does not fit ${strategies[draft.strategy].name}. Add it with its own twist:`} id="studio-add-twist">
              <select id="studio-add-twist" value="" disabled={busy} onChange={event=>{if(event.target.value)pickWord(inspected,event.target.value as WordEffect);}}>
                <option value="">Choose a twist…</option>
                {inspectedTwists.map(effect=><option key={effect} value={effect}>{strategies[effect].name}</option>)}
              </select></Field>
            :<p className="studio-warning">“{bareToken(inspectedToken)}” cannot become a puzzle word: puzzle words need at least three letters{draft.strategy==="punctuation"?" and a punctuation mark after them":""}.</p>)}
          {picked&&<Field label="Twist for this word" id="studio-effect">
            <select id="studio-effect" value={inspectedMark?.effect??""} disabled={busy} onChange={event=>setEffect(inspected,event.target.value as WordEffect|"")}>
              <option value="">Practice game ({strategies[draft.strategy].name})</option>
              {wordEffects.map(effect=>{const ok=effectApplies(effect,inspectedToken,draft.vocabulary,mode2);return <option key={effect} value={effect} disabled={!ok}>{strategies[effect].name}{ok?"":effect==="synonym"||effect==="definition"?" (add details below)":" (does not fit this word)"}</option>;})}
            </select></Field>}
          {picked&&inspectedChallenge&&<p className="studio-shown">Students will see <strong className={inspectedChallenge.effect==="upside"?"word-upside":""}>{inspectedChallenge.effect==="punctuation"?`${inspectedChallenge.shown} ▢`:inspectedChallenge.shown}</strong>{inspectedChallenge.effect==="synonym"&&mode2==="produce"?` and type one of: ${[inspectedChallenge.word,...(inspectedChallenge.accepted??[])].join(", ")}`:inspectedChallenge.effect==="punctuation"?` and type “${inspectedChallenge.word}”`:""}.</p>}
          {picked&&!inspectedChallenge&&<p className="error-message">This twist does not fit “{inspectedWord}” yet. {inspectedMark?.effect==="synonym"||inspectedMark?.effect==="definition"||draft.strategy==="synonym"||draft.strategy==="definition"?"Add the details below.":"Choose another twist."}</p>}
          <h4>Word details</h4>
          <p className="people-help">Definitions show on hover in mixed-up letters, appear in hints, and power the synonym and context-clue games.</p>
          <Field label="Definition" id="studio-definition"><textarea id="studio-definition" rows={2} maxLength={500} value={inspectedVocab?.definition??""} disabled={busy} onChange={event=>setVocabulary(inspectedWord,{definition:event.target.value})} placeholder={`What “${inspectedWord}” means`}/></Field>
          <Field label="Synonym" id="studio-synonym"><input id="studio-synonym" maxLength={200} value={inspectedVocab?.synonym??""} disabled={busy} onChange={event=>setVocabulary(inspectedWord,{synonym:event.target.value})} placeholder="A word that means the same"/></Field>
          <Field label="Other accepted synonyms" id="studio-accepted" hint="Separate with commas. Students typing any of these are correct in “Think of a synonym”."><AcceptedInput key={inspectedWord} value={inspectedVocab?.accepted??[]} disabled={busy} onChange={accepted=>setVocabulary(inspectedWord,{accepted})}/></Field>
          {inspectedVocab&&acceptedSynonyms(inspectedVocab).length>0&&<p className="people-help">Accepted answers: {acceptedSynonyms(inspectedVocab).join(", ")}.</p>}
        </section>}
        {inspected===null&&!sentenceGame&&<section className="studio-panel studio-word-panel is-empty"><h3>Word details</h3><p className="people-help">Select a word in the passage to give it its own twist, a definition, or synonyms.</p>
          {needDetails.length>0&&<p className="studio-warning">Needs details for this game: {needDetails.slice(0,6).map((word,i)=><button key={word} type="button" className="text-button" onClick={()=>{const index=occurrences(word)[0];if(index!==undefined)setInspected(index);}}>{word}{i<Math.min(needDetails.length,6)-1?",":""}</button>)}{needDetails.length>6?` and ${needDetails.length-6} more`:""}</p>}
          {!challenges.length&&!needDetails.length&&(draft.strategy==="synonym"||draft.strategy==="definition")&&<p className="studio-warning">No word has the details this game needs yet. Click a word and add a {draft.strategy==="synonym"?"synonym":"definition"}.</p>}
        </section>}

        <div className="studio-actions studio-save-bar">
          <button type="submit" className="primary-button" disabled={busy}>{saveLabel}</button>
          <button type="button" className="secondary-button" disabled={busy} onClick={()=>{const content=finalize();if(content)onPreview(content);}}>Preview as student</button>
          <button type="button" className="text-button" disabled={busy} onClick={()=>setPhase(1)}>← Passage</button>
          {(problem||error)&&<p className="error-message studio-problem" role="alert">{problem||error}</p>}
        </div>
      </aside>
    </div>}
  </form>;
}
function Field({label,id,hint,children}:{label:string;id:string;hint?:string;children:ReactNode}) {
  return <div className="studio-field"><label htmlFor={id}>{label}</label>{children}{hint&&<small>{hint}</small>}</div>;
}
