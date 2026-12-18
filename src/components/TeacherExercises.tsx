import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { bareToken, buildChallenges, challengeCorrect, exerciseChallenges, completedChallenges, practiceGames, strategies, passageLibrary, splitPassage, type Assignment, type Exercise, type ExerciseContent, type ProgressRecord } from "../lib/exercises";
import { ExercisePlayer } from "./ExercisePlayer";
import { PracticeStudio, type StudioMode } from "./PracticeStudio";
import { PackagePlayer } from "./PackagePlayer";
import { PackageStudio, blankPackage, packageDraft } from "./PackageStudio";
import { isPackage, packageProgressOf, packageSteps, roundKeys, roundScores, isRecall, stepIndex, stepsDone, type RoundKey } from "../lib/packages";
import {ReadAloud} from "./ReadAloud";
import {prepareNarration} from "../lib/narration";
import {DISCARD_MESSAGE, confirmDiscardDraft, hasUnsavedDraft, setUnsavedDraft} from "../lib/unsaved";
import type { TeacherClass } from "../lib/classes";

function reveal(node:HTMLElement|null) {node?.focus({preventScroll:true});node?.scrollIntoView?.({block:"start",behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});}
function PlainPassage({content}:{content:ExerciseContent}) {
  const parts=useMemo(()=>splitPassage(content.passage).map((text,index)=>({text,index})),[content.passage]);
  const [spoken,setSpoken]=useState<number|null>(null);
  const [listenFrom,setListenFrom]=useState<{index:number;requestId:number}|undefined>();
  return <><h3>{content.title}</h3><ReadAloud content={{...content,challenges:[]}} parts={parts} onWord={setSpoken} listenFrom={listenFrom}/><div className="reading-passage plain-passage">{parts.map(part=>part.text.trim()
    ?<span key={part.index} className={`reading-token is-listenable${spoken===part.index?" is-spoken":""}`} title="Listen from here" onClick={()=>setListenFrom(current=>({index:part.index,requestId:(current?.requestId??0)+1}))}>{part.text}</span>
    :<span key={part.index} className="reading-token">{part.text}</span>)}</div></>;
}
/** "Disappearing words + Mixed-up letters": every game a practice's puzzle words use; a package lists its strategies in order. */
const gameLabel=(content:ExerciseContent)=>isPackage(content)?`Practice package · ${content.package.strategies.map(s=>strategies[s.strategy].name).join(" → ")}`
  :practiceGames(content).map(game=>strategies[game].name).join(" + ");
const studentName=(student:RosterStudent)=>student.first_name?`${student.first_name} ${student.last_name??""}`.trim():student.email;
/** Per-round totals from the attempt log, as package_event_summary returns them. */
export interface RoundEvents {student_id:string;round:string;answers:number;correct:number;hints:number;retries:number;original_views:number;original_ms:number;last_at:string}
const seconds=(ms:number)=>ms<60000?`${Math.round(ms/1000)}s`:`${Math.floor(ms/60000)}m ${Math.round(ms%60000/1000)}s`;
/** One student's package: where they are, and per round their scores, attempts, hints and looks at the original. */
function PackageResult({student,content,record,events}:{student:RosterStudent;content:ExerciseContent;record?:ProgressRecord;events:RoundEvents[]}) {
  const pkg=record?packageProgressOf(record.progress):undefined;
  const mine=events.filter(e=>e.student_id===student.student_id);
  const status=record?.completed_at?"Finished":pkg?`Step ${stepIndex(pkg.step)+1} of ${packageSteps.length}: ${packageSteps[stepIndex(pkg.step)].title}`:"Not started";
  const notes=pkg?.discussion.filter(note=>note.trim())??[];
  return <li className="package-result-row"><span>{studentName(student)}</span><span>{status}</span>
    {pkg&&<table className="package-score-table is-compact"><thead><tr><th scope="col">Round</th><th scope="col">Best first try</th><th scope="col">Tries</th><th scope="col">Answers (right)</th><th scope="col">Hints</th><th scope="col">Original opened</th></tr></thead>
      <tbody>{roundKeys.map((key:RoundKey)=>{
        const scores=roundScores(pkg.rounds[key]);const log=mine.find(e=>e.round===key);
        return <tr key={key}><th scope="row">{packageSteps[stepIndex(key)].title} · {strategies[content.package!.strategies[Number(key[1])-1].strategy].name}</th>
          <td>{scores.best!==undefined?`${scores.best}%`:"–"}</td><td>{scores.tries}</td><td>{log?`${log.answers} (${log.correct})`:0}</td><td>{log?.hints??0}</td>
          <td>{isRecall(key)?"Not allowed":log?.original_views?`${log.original_views}× · ${seconds(log.original_ms)}`:"0×"}</td></tr>;
      })}</tbody></table>}
    {notes.length>0&&<small className="result-detail">Discussion notes: {notes.map(note=>`“${note}”`).join(" ")}</small>}</li>;
}
type RosterStudent={class_id:number;student_id:string;email:string;first_name:string|null;last_name:string|null};
/** One student's result, with the words still to solve, wrong tries, and hints. */
function StudentResult({student,content,record}:{student:RosterStudent;content:ExerciseContent;record?:ProgressRecord}) {
  const challenges=exerciseChallenges(content);
  const tokens=splitPassage(content.passage);
  const name=studentName(student);
  const wordAt=(index:number)=>bareToken(tokens[index]??"");
  const open=record&&!record.completed_at?challenges.filter(c=>!challengeCorrect(c,record.progress.answers[c.index])):[];
  const tries=open.filter(c=>record?.progress.answers[c.index]);
  const hinted=record?challenges.filter(c=>record.progress.hints.includes(c.index)).map(c=>wordAt(c.index)):[];
  return <li><span>{name}</span><span>{record?.completed_at?"Finished":record?`${completedChallenges(content,record.progress)} / ${challenges.length} solved`:"Not started"}{hinted.length?` · ${hinted.length} ${hinted.length===1?"hint":"hints"}`:""}</span>
    {record&&(open.length>0||hinted.length>0)&&<small className="result-detail">
      {open.length>0&&<>Still to solve: {open.map(c=>wordAt(c.index)).join(", ")}. </>}
      {tries.length>0&&<>Last tries: {tries.map(c=>`${wordAt(c.index)} → “${record.progress.answers[c.index]}”`).join(", ")}. </>}
      {hinted.length>0&&<>Hints on: {hinted.join(", ")}.</>}
    </small>}</li>;
}

const blank=():ExerciseContent=>({title:"",passage:"",strategy:"missing",mode:"type",targetWords:[],vocabulary:{}});
interface StudioState {content:ExerciseContent; mode:StudioMode; exerciseId:string|null; key:number; kind:"package"|"single"}
/** Classes that already have an older version of a practice, waiting for the teacher to replace it or keep it. */
interface Outdated {exercise:Exercise; classes:TeacherClass[]; publicationId:string}
export function TeacherExercises({client,classes}:{client:SupabaseClient;classes:TeacherClass[]}) {
  const classKey=classes.map(c=>c.id).join(",");
  const [selectedClasses,setSelectedClasses]=useState<number[]>([]);
  const [filter,setFilter]=useState("");
  const [library,setLibrary]=useState<Exercise[]>([]);
  const [assignments,setAssignments]=useState<Assignment[]>([]);
  const [progress,setProgress]=useState<ProgressRecord[]>([]);
  const [roster,setRoster]=useState<RosterStudent[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  // The assignment the last notice can undo, after unassigning it.
  const [undoTarget,setUndoTarget]=useState<string|null>(null);
  // Errors about one practice or assignment show beside the control that caused them.
  const [cardError,setCardError]=useState<{id:string;message:string}|null>(null);
  const [outdated,setOutdated]=useState<Outdated|null>(null);
  const [studioError,setStudioError]=useState("");
  const [studio,setStudio]=useState<StudioState|null>(null);
  const [preview,setPreview]=useState<ExerciseContent|null>(null);
  const [plainPreview,setPlainPreview]=useState(false);
  const [previewAssignment,setPreviewAssignment]=useState<string|undefined>();
  const previewRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(preview)reveal(previewRef.current);},[preview]);
  function showPreview(content:ExerciseContent,plain=false,assignmentId?:string){setPreviewAssignment(assignmentId);setPlainPreview(plain);setPreview({...content});}
  const [results,setResultsState]=useState<string|null>(null);
  const [roundEvents,setRoundEvents]=useState<Record<string,RoundEvents[]|"error">>({});
  function setResults(id:string|null){
    setResultsState(id);
    const assignment=assignments.find(a=>a.id===id);
    if(!id||!assignment||!isPackage(assignment.content))return;
    void (async()=>{
      const {data,error:e}=await client.rpc("package_event_summary",{p_assignment_id:id});
      setRoundEvents(current=>({...current,[id]:e?"error":(data??[]) as RoundEvents[]}));
    })();
  }
  const [archiveTarget,setArchiveTarget]=useState<string|null>(null);
  const [deleteTarget,setDeleteTarget]=useState<string|null>(null);
  const studioOpen=useRef(false);
  studioOpen.current=Boolean(studio);
  useEffect(()=>()=>setUnsavedDraft(false),[]);
  // The browser's back button leaves the studio instead of leaving the app, after asking about unsaved changes.
  useEffect(()=>{
    const onPop=(event:PopStateEvent)=>{
      if(event.state?.studio||!studioOpen.current)return;
      if(hasUnsavedDraft()&&!window.confirm(DISCARD_MESSAGE)){
        // Stay in the studio: restore its history entry and stop the dashboard from switching pages.
        event.stopImmediatePropagation();
        window.history.pushState({...window.history.state,page:"practices",studio:true},"",window.location.href);
        return;
      }
      setUnsavedDraft(false);setStudio(null);setPreview(null);setStudioError("");
    };
    window.addEventListener("popstate",onPop);
    return ()=>window.removeEventListener("popstate",onPop);
  },[]);
  const load=useCallback(async()=>{
    setLoading(true); setError("");
    try {
      const classIds=classKey?classKey.split(",").map(Number):[];
      const [l,a,rosters]=await Promise.all([
        client.from("reading_exercises").select("id,teacher_id,preset_key,content").order("created_at",{ascending:true}),
        // Unassigned (archived) practices load too, so their student work stays visible and can be restored.
        classIds.length?client.from("exercise_assignments").select("id,class_id,content,created_at,archived_at,narration_id").in("class_id",classIds).order("created_at",{ascending:false}):Promise.resolve({data:[],error:null}),
        Promise.all(classIds.map(async classId=>{
          const result=await client.rpc("class_roster_named",{p_class_id:classId});
          return {...result,data:(result.data??[]).map((student:Omit<RosterStudent,"class_id">)=>({...student,class_id:classId}))};
        })),
      ]);
      if(l.error||a.error||rosters.some(r=>r.error))throw new Error();
      const loaded=(a.data??[]) as Assignment[];
      const p=loaded.length?await client.from("exercise_progress").select("assignment_id,student_id,progress,completed_at").in("assignment_id",loaded.map(x=>x.id)):{data:[],error:null};
      if(p.error)throw new Error();
      setLibrary(l.data??[]);setAssignments(loaded);setRoster(rosters.flatMap(r=>r.data));setProgress(p.data??[]);
    }catch{setError("We could not load practices. Please refresh and try again.");}finally{setLoading(false);}
  },[client,classKey]);
  useEffect(()=>{void load();},[load]);
  const assigned=assignments.filter(a=>!a.archived_at);
  const unassigned=assignments.filter(a=>a.archived_at);
  function openStudio(exercise?:Exercise,editExisting=false) {
    if(studio&&!confirmDiscardDraft())return;
    const content=exercise?structuredClone(exercise.content):blank();
    delete content.challenges;
    delete content.sentenceNumbers;
    if(exercise){content.sourceTitle??=content.title.split(" · ")[0];content.sourcePassage??=content.passage;}
    // Library presets limit automatic picks to a hidden word list; in the studio those words are favored instead, so the word-count slider works.
    if(content.targetWords.length&&!content.marks?.length&&!content.sentenceMarks?.length){
      content.priorityWords=[...new Set([...(content.priorityWords??[]),...content.targetWords])].slice(0,50);
      content.targetWords=[];
    }
    const mode:StudioMode=editExisting&&exercise?.teacher_id?"edit":exercise?"customize":"create";
    if(!studio)window.history.pushState({...window.history.state,page:"practices",studio:true},"",window.location.href);
    setStudio(current=>({content,mode,exerciseId:mode==="edit"?exercise!.id:null,key:(current?.key??0)+1,kind:"single"}));
    setPreview(null);setStudioError("");setNotice("");setUndoTarget(null);setCardError(null);setOutdated(null);
    window.scrollTo?.({top:0,behavior:"instant"});
  }
  /** Opens the package builder: a saved or prebuilt package, or a new one from a library passage. */
  function openPackage(exercise?:Exercise,editExisting=false){
    if(studio&&!confirmDiscardDraft())return;
    const content=exercise&&isPackage(exercise.content)?packageDraft(exercise.content):blankPackage(exercise?.content);
    const mode:StudioMode=editExisting&&exercise?.teacher_id?"edit":exercise&&isPackage(exercise.content)?"customize":"create";
    if(!studio)window.history.pushState({...window.history.state,page:"practices",studio:true},"",window.location.href);
    setStudio(current=>({content,mode,exerciseId:mode==="edit"?exercise!.id:null,key:(current?.key??0)+1,kind:"package"}));
    setPreview(null);setStudioError("");setNotice("");setUndoTarget(null);setCardError(null);setOutdated(null);
    window.scrollTo?.({top:0,behavior:"instant"});
  }
  function closeStudio(){
    if(!confirmDiscardDraft())return;
    setUnsavedDraft(false);
    if(studio&&window.history.state?.studio)window.history.back();
    else{setStudio(null);setPreview(null);setStudioError("");}
  }
  async function save(content:ExerciseContent){
    if(!studio||busy)return;
    setBusy(true);setStudioError("");
    try{
      const {error:e}=await client.rpc("save_reading_exercise",{p_content:isPackage(content)?content:{...content,challenges:buildChallenges(content)},p_exercise_id:studio.exerciseId});
      if(e)throw e;
      const noun=isPackage(content)?"Package":"Practice";
      setNotice(studio.exerciseId?`${noun} updated. Classrooms that already have it keep their current version until you assign it to them again.`:`${noun} saved to your library. Assign it when you’re ready.`);
      setUndoTarget(null);
      setUnsavedDraft(false);
      setStudio(null);setPreview(null);
      if(window.history.state?.studio)window.history.replaceState({...window.history.state,studio:false},"",window.location.href);
      await load();
    }catch{setStudioError(`We could not save the ${isPackage(content)?"package":"practice"}. Your draft is still here; please try again.`);}finally{setBusy(false);}
  }
  async function assign(exercise:Exercise){
    const destinations=classes.filter(c=>selectedClasses.includes(c.id));
    if(busy||!destinations.length)return;setBusy(true);setCardError(null);setOutdated(null);setNotice("");setUndoTarget(null);
    let publicationId:string;
    setNotice("Preparing the complete narration before publishing. Please keep this page open.");
    try{publicationId=await prepareNarration(client,exercise.id);}
    catch(cause){setNotice("");setCardError({id:exercise.id,message:cause instanceof Error?cause.message:"Narration could not be prepared. The exercise has not been published."});setBusy(false);return;}
    const failed:string[]=[];
    const older:TeacherClass[]=[];
    let succeeded=0;
    for(const classroom of destinations){
      try{const {error:e}=await client.rpc("assign_reading_exercise",{p_class_id:classroom.id,p_exercise_id:exercise.id,p_narration_id:publicationId});
        if(e&&(e as {hint?:string}).hint==="older_version"){older.push(classroom);continue;}
        if(e)throw e;succeeded++;}
      catch{failed.push(classroom.name);}
    }
    await load();
    setNotice(succeeded?`“${exercise.content.title}” assigned to ${succeeded} ${succeeded===1?"class":"classes"}.`:"");
    if(older.length)setOutdated({exercise,classes:older,publicationId});
    if(failed.length)setCardError({id:exercise.id,message:`Could not assign to ${failed.join(", ")}. Please try again.${succeeded?" Other assignments were saved.":""}`});
    setBusy(false);
  }
  /** Replaces an older assigned version: the old assignment is unassigned (its work is kept) and this version is assigned. */
  async function replaceOutdated(){
    if(!outdated||busy)return;
    setBusy(true);setCardError(null);
    const failed:string[]=[];
    for(const classroom of outdated.classes){
      const {error:e}=await client.rpc("assign_reading_exercise",{p_class_id:classroom.id,p_exercise_id:outdated.exercise.id,p_narration_id:outdated.publicationId,p_replace:true});
      if(e)failed.push(classroom.name);
    }
    const replaced=outdated.classes.length-failed.length;
    await load();
    if(replaced)setNotice(`${outdated.classes.length===1?outdated.classes[0].name:`${replaced} classes`} now ${replaced===1?"has":"have"} the new version of “${outdated.exercise.content.title}”. Work on the older version is under Unassigned practices.`);
    if(failed.length)setCardError({id:outdated.exercise.id,message:`Could not replace the version in ${failed.join(", ")}. Please try again.`});
    setOutdated(null);setBusy(false);
  }
  async function deletePractice(exercise:Exercise){
    if(busy)return;
    setBusy(true);setCardError(null);setNotice("");setUndoTarget(null);
    try{
      const {error:e}=await client.rpc("delete_reading_exercise",{p_exercise_id:exercise.id});
      if(e)throw e;
      setLibrary(current=>current.filter(item=>item.id!==exercise.id));
      setDeleteTarget(null);setPreview(null);
      setNotice(`“${exercise.content.title}” deleted from your saved practices.`);
    }catch{setCardError({id:exercise.id,message:"We could not delete this practice. Please try again."});}finally{setBusy(false);}
  }
  async function unassign(id:string){
    setBusy(true);setCardError(null);
    try{const {error:e}=await client.rpc("unassign_reading_exercise",{p_assignment_id:id});if(e)throw e;
      setArchiveTarget(null);setNotice("Practice unassigned. Saved student work is kept under Unassigned practices.");setUndoTarget(id);await load();
    }catch{setCardError({id,message:"We could not unassign this practice. Please try again."});}finally{setBusy(false);}
  }
  async function restore(id:string){
    if(busy)return;
    setBusy(true);setCardError(null);
    try{const {error:e}=await client.rpc("restore_reading_assignment",{p_assignment_id:id});
      if(e)throw new Error((e as {hint?:string}).hint==="active_version"?"Another version of this practice is assigned to this class. Unassign it first.":"We could not assign this practice again. Please try again.");
      setUndoTarget(null);setNotice("Practice assigned again. Students see it with their saved work.");await load();
    }catch(cause){setNotice("");setCardError({id,message:cause instanceof Error?cause.message:"We could not assign this practice again."});}finally{setBusy(false);}
  }
  const cardMessage=(id:string)=>cardError?.id===id?<p className="error-message card-error" role="alert">{cardError.message}</p>:null;
  const previewBlock=preview&&<div ref={previewRef} tabIndex={-1} className="exercise-preview" aria-label="Practice preview"><button className="text-button" onClick={()=>setPreview(null)}>Close preview</button>{plainPreview?<PlainPassage content={preview}/>:isPackage(preview)?<PackagePlayer key={JSON.stringify(preview)+previewAssignment} content={preview} assignmentId={previewAssignment} preview/>:<ExercisePlayer key={JSON.stringify(preview)+previewAssignment} content={preview} assignmentId={previewAssignment} preview/>}</div>;
  const assignmentCard=(a:Assignment,archived=false)=>{
    const classRoster=roster.filter(s=>s.class_id===a.class_id);
    const records=progress.filter(p=>p.assignment_id===a.id&&classRoster.some(s=>s.student_id===p.student_id));
    return <article className={`exercise-card assigned-exercise${archived?" is-archived":""}`} key={a.id}><img className="exercise-type-icon" src="/design/exercise.svg" alt=""/><h4>{a.content.title}</h4><p className="eyebrow">{classes.find(c=>c.id===a.class_id)?.name}</p><p>{gameLabel(a.content)}</p>
      <p>{records.filter(p=>p.completed_at).length} of {classRoster.length} {classRoster.length===1?"student":"students"} finished{isPackage(a.content)&&records.length?` · ${records.filter(p=>!p.completed_at).length} in progress (average step ${Math.round(records.reduce((sum,p)=>sum+(p.completed_at?packageSteps.length:stepsDone(packageProgressOf(p.progress))),0)/records.length)} of ${packageSteps.length})`:""}</p><div className="exercise-actions">
        <button className="secondary-button" onClick={()=>setResults(results===a.id?null:a.id)}>Student progress</button>
        <button className="text-button" onClick={()=>showPreview(a.content,false,a.id)}>Preview</button>
        {archived?<button className="text-button" disabled={busy} onClick={()=>void restore(a.id)}>Assign again</button>
          :<button className="text-button danger-button" disabled={busy} onClick={()=>setArchiveTarget(a.id)}>Unassign</button>}</div>
      {cardMessage(a.id)}
      {archiveTarget===a.id&&<div className="exercise-confirm"><p>Remove this practice from students’ class page? Their saved work is kept, and you can assign it again from Unassigned practices.</p><button className="secondary-button" disabled={busy} onClick={()=>void unassign(a.id)}>Confirm unassign</button> <button className="text-button" disabled={busy} onClick={()=>setArchiveTarget(null)}>Cancel</button></div>}
      {results===a.id&&isPackage(a.content)&&roundEvents[a.id]==="error"&&<p className="error-message">The attempt log could not be loaded. Scores below come from saved progress.</p>}
      {results===a.id&&<ul className="exercise-results">{classRoster.length?classRoster.map(s=>isPackage(a.content)
        ?<PackageResult key={s.student_id} student={s} content={a.content} record={records.find(x=>x.student_id===s.student_id)} events={Array.isArray(roundEvents[a.id])?roundEvents[a.id] as RoundEvents[]:[]}/>
        :<StudentResult key={s.student_id} student={s} content={a.content} record={records.find(x=>x.student_id===s.student_id)}/>):<li>No students have joined yet.</li>}</ul>}
    </article>;
  };

  if(studio)return <section className="exercises-section is-studio" aria-labelledby="exercises-heading">
    <h2 id="exercises-heading" className="sr-only">Practice studio</h2>
    {studio.kind==="package"
      ?<PackageStudio key={studio.key} initial={studio.content} mode={studio.mode} library={library} busy={busy} error={studioError} onSave={content=>void save(content)} onPreview={content=>showPreview(content)} onCancel={closeStudio} onDirtyChange={setUnsavedDraft}/>
      :<PracticeStudio key={studio.key} initial={studio.content} mode={studio.mode} library={library} busy={busy} error={studioError} onSave={content=>void save(content)} onPreview={content=>showPreview(content)} onCancel={closeStudio} onDirtyChange={setUnsavedDraft}/>}
    {previewBlock}
  </section>;

  const visible=assigned.filter(a=>a.content.title.toLowerCase().includes(filter.toLowerCase()));
  return <section className="exercises-section" aria-labelledby="exercises-heading">
    <header className="exercise-section-heading"><div><p className="eyebrow">Make reading a discovery</p><h2 id="exercises-heading">Your practice library</h2><p>Build practice packages: students read a passage twice, play it through three different games with the original passage, then play all three again from memory.</p></div>
      <div className="exercise-actions"><button className="primary-button" disabled={busy||loading} onClick={()=>openPackage()}>Create package</button>
        <button className="text-button" disabled={busy||loading} onClick={()=>openStudio()}>Create single game</button>
        <button className="text-button" disabled={busy||loading} onClick={()=>void load()}>Refresh practices</button></div></header>
    {error&&<p className="error-message" role="alert">{error}</p>}{notice&&<p className="success-message" role="status">{notice}{undoTarget&&<> <button className="text-button" disabled={busy} onClick={()=>void restore(undoTarget)}>Undo</button></>}</p>}
    {!loading&&library.some(e=>!e.teacher_id&&isPackage(e.content))&&<div className="exercise-library"><h3>Prebuilt packages</h3><p className="people-help">Ready to use. Add one to your packages, adjust it if you like, then assign it.</p>
      <div className="exercise-grid">{library.filter(e=>!e.teacher_id&&isPackage(e.content)).map(exercise=><article className="exercise-card package-card" key={exercise.id}>
        <p className="eyebrow">Practice package</p><h4>{exercise.content.title}</h4>
        <ol className="package-card-steps">{exercise.content.package!.strategies.map((s,i)=><li key={i}>{strategies[s.strategy].name}</li>)}</ol>
        <p className="people-help">2 reads with {exercise.content.package!.discussion.length} discussion questions · 3 strategies with the original · 3 from memory</p>
        <div className="exercise-actions"><button className="text-button" disabled={busy} onClick={()=>showPreview(exercise.content)}>Preview package</button>
          <button className="primary-button" disabled={busy} onClick={()=>openPackage(exercise)}>Use this package</button></div></article>)}</div></div>}
    {!loading&&<div className="exercise-library"><h3>Passage library</h3><p className="people-help">Start with an original passage and open it in the studio. Each passage appears once.</p>
      <div className="exercise-grid">{passageLibrary(library).map(exercise=><article className="exercise-card" key={exercise.id}>
        <p className="eyebrow">Original passage</p><h4>{exercise.content.title}</h4><p className="passage-excerpt">{exercise.content.passage.slice(0,180)}…</p><div className="exercise-actions">
          <button className="text-button" disabled={busy} onClick={()=>showPreview(exercise.content,true)}>Preview passage</button>
          <button className="text-button" disabled={busy} onClick={()=>openStudio(exercise)}>Single game</button>
          <button className="primary-button" disabled={busy} onClick={()=>openPackage(exercise)}>Build a package</button></div></article>)}</div></div>}
    {!loading&&<div className="exercise-library"><h3>Saved practices</h3>{!classes.length?<p>Create a classroom in My Classrooms when you’re ready to distribute practices. You can create and save practices now.</p>:library.some(e=>e.teacher_id)&&<><p className="people-help">Choose classrooms below, then distribute any saved practice.</p>
      <fieldset className="practice-destinations" disabled={busy}><legend>Distribute to classrooms</legend>{classes.map(classroom=><label key={classroom.id}><input type="checkbox" checked={selectedClasses.includes(classroom.id)} onChange={event=>setSelectedClasses(current=>event.target.checked?[...current,classroom.id]:current.filter(id=>id!==classroom.id))}/>{classroom.name}</label>)}</fieldset></>}
      {library.some(e=>e.teacher_id)?<div className="saved-practices">{library.filter(e=>e.teacher_id).map(exercise=><article className="saved-practice" key={exercise.id}><div><h4>{exercise.content.title}</h4><p>{gameLabel(exercise.content)}{isPackage(exercise.content)?"":` · ${exerciseChallenges(exercise.content).length} words to solve${exercise.content.marks?.length?" · hand-picked":""}`}</p></div><div className="exercise-actions"><button className="primary-button" disabled={busy||loading||!classes.some(c=>selectedClasses.includes(c.id))} title={classes.some(c=>selectedClasses.includes(c.id))?undefined:"Choose at least one classroom above first"} onClick={()=>void assign(exercise)}>{busy?"Assigning…":"Assign to selected classes"}</button><button className="text-button" onClick={()=>showPreview(exercise.content)}>Preview</button><button className="text-button" disabled={busy} onClick={()=>isPackage(exercise.content)?openPackage(exercise,true):openStudio(exercise,true)}>{isPackage(exercise.content)?"Edit package":"Edit practice"}</button><button className="text-button" disabled={busy} onClick={()=>isPackage(exercise.content)?openPackage(exercise):openStudio(exercise)}>Customize a copy</button><button className="text-button danger-button" disabled={busy} onClick={()=>{setDeleteTarget(exercise.id);setCardError(null);}}>Delete practice</button></div>{cardMessage(exercise.id)}
        {outdated?.exercise.id===exercise.id&&<div className="exercise-confirm" role="alert"><p>{outdated.classes.map(c=>c.name).join(", ")} already {outdated.classes.length===1?"has":"have"} an older version of this practice. Replacing it unassigns the older version (student work on it is kept under Unassigned practices) and gives students this version from the start.</p><button className="secondary-button" disabled={busy} onClick={()=>void replaceOutdated()}>Replace with this version</button> <button className="text-button" disabled={busy} onClick={()=>setOutdated(null)}>Keep the older version</button></div>}
        {deleteTarget===exercise.id&&<div className="exercise-confirm"><p>Delete “{exercise.content.title}” from your saved practices? Existing classroom assignments and student work will be kept. This cannot be undone.</p><button className="secondary-button danger-button" disabled={busy} onClick={()=>void deletePractice(exercise)}>{busy?"Deleting…":"Confirm delete"}</button> <button className="text-button" disabled={busy} onClick={()=>setDeleteTarget(null)}>Cancel</button></div>}</article>)}</div>:<p>No saved practices yet. Open the studio to create your first.</p>}</div>}
    {previewBlock}
    <h3>Classroom assignments</h3><label className="search-field"><img src="/design/search.svg" alt=""/><span className="sr-only">Filter practices</span><input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Filter practices..."/></label>
    {loading?<p role="status">Loading practices...</p>:assigned.length===0?<p>No practices assigned yet. Save a practice, choose classrooms, and assign it above.</p>
      :visible.length===0?<p>No practices match your search.</p>
      :<div className="exercise-grid assigned-exercises">{visible.map(a=>assignmentCard(a))}</div>}
    {!loading&&unassigned.length>0&&<details className="unassigned-practices"><summary>Unassigned practices ({unassigned.length})</summary>
      <p className="people-help">Students no longer see these. Their saved work is kept here, and you can assign a practice again with that work.</p>
      <div className="exercise-grid assigned-exercises">{unassigned.map(a=>assignmentCard(a,true))}</div></details>}
  </section>;
}
