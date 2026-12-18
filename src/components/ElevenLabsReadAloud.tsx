import {useEffect,useRef,useState} from "react";
import {requestPublishedNarration,requestPreviewNarration,timedWords,type PublishedNarration} from "../lib/narration";
import {buildTimeline,locate,spliceVolume,wordStart,type Timeline,type TimelineSource} from "../lib/narrationTimeline";
import type {HeardWord,ReadAloudProps,SentenceCorrection} from "./ReadAloud";
import {wordAudioContext} from "../lib/wordAudio";

interface Loaded {saved:PublishedNarration;source:TimelineSource;url:string;player:HTMLAudioElement;bytes:Uint8Array;decoded?:Promise<AudioBuffer>}
// A word slice fades in and out over this long, so its edges never click.
const WORD_FADE=0.012;
const PASSAGE="passage";
const endOf=(saved:PublishedNarration)=>(saved.alignment.character_end_times_seconds.at(-1)??0)+0.3;
const correctionBody=(assignmentId:string|undefined,content:ReadAloudProps["content"],correction:SentenceCorrection,round?:number)=>
  ({action:"corrected",assignmentId,content:assignmentId?undefined:content,sentenceStart:correction.sentenceStart,answers:correction.answers,...(assignmentId&&round!==undefined?{round}:{})});

/**
 * Plays one continuous passage built from saved recordings: the published full recording,
 * with each corrected sentence's saved clip spliced in place of that sentence. Any word can
 * be a starting point; nothing is regenerated to seek, replay, pause or change speed.
 */
export function ElevenLabsReadAloud({assignmentId,content,answers,onWord,sentence,corrections=[],speakWord,hearWord,round,passageAudio=true}:ReadAloudProps){
  const [status,setStatus]=useState<"idle"|"loading"|"reading"|"paused">("idle");
  const [rate,setRate]=useState(1);
  const [error,setError]=useState("");
  const sourceKey=JSON.stringify({assignmentId,round,content:assignmentId?undefined:content});
  const loaded=useRef(new Map<string,Loaded>());
  const pending=useRef(new Map<string,{task:Promise<Loaded|null>;signal:AbortSignal}>());
  const timeline=useRef<{key:string;value:Timeline}|null>(null);
  const current=useRef<{segment:number;player:HTMLAudioElement}|null>(null);
  const positionRef=useRef(0);
  const request=useRef<AbortController|null>(null);
  const frame=useRef<number|null>(null);
  const stopAt=useRef<number|undefined>(undefined);
  // A single word ends playback outright; a sentence or range pauses so it can be resumed.
  const afterStop=useRef<"pause"|"stop">("pause");
  const rateRef=useRef(1);
  const run=useRef(0);
  // The player the latest playback wants running; a late play() from an older run must not override it.
  const wanted=useRef<HTMLAudioElement|null>(null);
  const root=useRef<HTMLDivElement>(null);
  const word=useRef<{source:AudioBufferSourceNode;timer:number}|null>(null);
  const onWordRef=useRef(onWord);onWordRef.current=onWord;
  const propsRef=useRef({assignmentId,content,answers,corrections,round});propsRef.current={assignmentId,content,answers,corrections,round};

  function halt(){
    run.current++;wanted.current=null;stopWordSlice();
    if(frame.current!==null)cancelAnimationFrame(frame.current);
    frame.current=null;
    for(const item of loaded.current.values())item.player.pause();
  }
  function stop(){
    halt();request.current?.abort();request.current=null;
    for(const item of loaded.current.values())item.player.currentTime=0;
    current.current=null;stopAt.current=undefined;positionRef.current=0;
    onWordRef.current?.(null);setStatus("idle");
  }
  function stopWordSlice(){
    const playing=word.current;if(!playing)return;
    word.current=null;clearTimeout(playing.timer);
    try{playing.source.stop();}catch{/* already ended */}
    playing.source.disconnect();
  }
  function release(){
    for(const item of loaded.current.values()){
      item.player.onended=null;item.player.onerror=null;item.player.removeAttribute("src");item.player.load();URL.revokeObjectURL(item.url);
    }
    loaded.current.clear();pending.current.clear();timeline.current=null;
  }
  useEffect(()=>{
    setError("");
    const hide=()=>{if(document.hidden)stop();};
    document.addEventListener("visibilitychange",hide);
    return ()=>{document.removeEventListener("visibilitychange",hide);stop();release();};
  },[sourceKey]);

  function store(key:string,saved:PublishedNarration):Loaded {
    const bytes=Uint8Array.from(atob(saved.audio_base64),char=>char.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([bytes],{type:"audio/mpeg"}));
    const player=new Audio(url);player.preservesPitch=true;player.playbackRate=rateRef.current;
    player.onended=()=>{if(current.current?.player===player)advance(run.current);};
    player.onerror=()=>{if(current.current?.player===player){stop();setError("The saved recording could not play. Please try again.");}};
    const item={saved,url,player,bytes,source:{key,words:timedWords(saved.parts,saved.alignment),duration:endOf(saved)}};
    loaded.current.set(key,item);return item;
  }
  // Each recording is fetched once per view; the server returns its saved copy.
  async function fetchRecording(key:string,load:(signal:AbortSignal)=>Promise<PublishedNarration>,signal:AbortSignal,required:boolean){
    const existing=loaded.current.get(key);if(existing)return existing;
    const waiting=pending.current.get(key);
    if(waiting&&!waiting.signal.aborted)return waiting.task;
    const task=load(signal).then(saved=>{
      if(signal.aborted)throw new DOMException("Cancelled","AbortError");
      return store(key,saved);
    }).catch(cause=>{
      if(pending.current.get(key)?.task===task)pending.current.delete(key);
      if(required)throw cause;return null;
    });
    pending.current.set(key,{task,signal});
    return task;
  }
  async function ensureTimeline(signal:AbortSignal):Promise<Timeline>{
    const {assignmentId,content,corrections,round}=propsRef.current;
    if(!assignmentId&&!content)throw new Error("Open a practice to listen.");
    const keys=corrections.map(correction=>JSON.stringify(correction));
    const timelineKey=JSON.stringify(keys);
    if(timeline.current?.key===timelineKey&&loaded.current.has(PASSAGE))return timeline.current.value;
    const base=await fetchRecording(PASSAGE,s=>assignmentId?requestPublishedNarration(assignmentId,s):requestPreviewNarration({action:"preview",content},s),signal,true);
    // A missing clip falls back to the base recording for that sentence instead of failing playback.
    const clips=await Promise.all(corrections.map((correction,i)=>fetchRecording(keys[i],s=>requestPreviewNarration(correctionBody(assignmentId,content,correction,round),s),signal,false)));
    const value=buildTimeline(base!.source,clips.flatMap(clip=>clip?[clip.source]:[]));
    timeline.current={key:timelineKey,value};
    return value;
  }

  function track(id:number){
    const now=current.current,line=timeline.current?.value;
    if(run.current!==id||!now||!line)return;
    const segment=line.segments[now.segment];
    const local=now.player.currentTime;
    const global=segment.offset+Math.min(Math.max(local-segment.from,0),segment.to-segment.from);
    positionRef.current=global;
    if(stopAt.current!==undefined&&global>=stopAt.current){if(afterStop.current==="stop"){stop();return;}halt();setStatus("paused");onWordRef.current?.(null);return;}
    if(local>=segment.to-0.005){advance(id);return;}
    now.player.volume=spliceVolume(segment,local);
    // Pre-position the next recording so the switch is immediate.
    const next=line.segments[now.segment+1];
    if(next&&next.key!==segment.key&&segment.to-local<0.5){
      const upcoming=loaded.current.get(next.key)?.player;
      if(upcoming&&Math.abs(upcoming.currentTime-next.from)>0.05)upcoming.currentTime=next.from;
    }
    onWordRef.current?.(segment.words.find(word=>local>=word.start&&local<word.end)?.index??null);
    frame.current=requestAnimationFrame(()=>track(id));
  }
  function advance(id:number){
    const now=current.current,line=timeline.current?.value;
    if(run.current!==id||!now||!line)return;
    const next=now.segment+1;
    if(next>=line.segments.length){stop();return;}
    void startSegment(line,next,line.segments[next].from,id);
  }
  async function startSegment(line:Timeline,index:number,local:number,id:number){
    const segment=line.segments[index];
    const player=loaded.current.get(segment.key)!.player;
    if(current.current&&current.current.player!==player)current.current.player.pause();
    if(frame.current!==null)cancelAnimationFrame(frame.current);
    current.current={segment:index,player};
    if(player.currentTime!==local)player.currentTime=local;
    player.playbackRate=rateRef.current;player.volume=spliceVolume(segment,local);
    wanted.current=player;
    try{
      await player.play();
      // Stopped, paused or moved on while the browser was starting the audio: keep it silent.
      if(run.current!==id){if(wanted.current!==player)player.pause();return;}
      setStatus("reading");track(id);
    }
    catch{if(run.current===id){setStatus("paused");setError("Select Continue reading to play the saved recording.");}}
  }
  /** Plays the combined passage from a timeline position, optionally stopping at another. */
  async function playFrom(start:(line:Timeline)=>number|undefined,end?:(line:Timeline)=>number|undefined,after:"pause"|"stop"="pause"){
    halt();const id=run.current;
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setError("");
    try{
      if(!timeline.current||!loaded.current.has(PASSAGE))setStatus("loading");
      const line=await ensureTimeline(controller.signal);
      if(run.current!==id)return;
      const from=start(line);
      if(from===undefined)throw new Error("This part of the passage is not in the saved recording.");
      stopAt.current=end?.(line);afterStop.current=after;
      const {segment,local}=locate(line,from);
      await startSegment(line,segment,local,id);
    }catch(cause){
      if(run.current!==id||(cause instanceof DOMException&&cause.name==="AbortError"))return;
      stop();setError(cause instanceof Error?cause.message:"Recording unavailable.");
    }
  }
  const rangeEnd=(first:number,last:number)=>(line:Timeline)=>{
    const ends=[...line.words].filter(([index])=>index>=first&&index<=last).map(([,time])=>time.end);
    return ends.length?Math.max(...ends)+0.15:undefined;
  };
  const playRange=(first:number,last:number)=>playFrom(line=>wordStart(line,first),rangeEnd(first,last));

  useEffect(()=>{if(sentence?.parts.length)void playRange(sentence.parts[0].index,sentence.parts.at(-1)!.index);},[sentence]);
  /** Speaks only the selected word from the passage recording. With passage playback, reading
   *  then waits there, so Continue reading carries on from the next word. */
  useEffect(()=>{
    if(!speakWord)return;
    const index=speakWord.index;
    void speakOnly(signal=>ensureTimeline(signal),index,passageAudio?"pause":"stop");
  },[speakWord?.index,speakWord?.requestId]);
  // A hidden page (such as another class tab, which stays mounted) must not keep reading.
  useEffect(()=>{
    const element=root.current;
    if(!element||typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(()=>{
      const box=element.getBoundingClientRect();
      if(box.width===0&&box.height===0&&(current.current||request.current))stop();
    });
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  /** Speaks one word from its sentence's corrected clip, then stops. The clip is the same
   *  saved recording a correct answer would splice in, so a solved sentence costs nothing extra. */
  function playWord(target:HeardWord){
    const {assignmentId,content,round}=propsRef.current;
    const correction={sentenceStart:target.sentenceStart,answers:{[target.index]:target.word}};
    const key=JSON.stringify(correction);
    void speakOnly(async signal=>{
      if(!assignmentId&&!content)throw new Error("Open a practice to listen.");
      const clip=await fetchRecording(key,s=>requestPreviewNarration(correctionBody(assignmentId,content,correction,round),s),signal,true);
      return buildTimeline(clip!.source,[]);
    },target.index,"stop",key);
  }
  /**
   * Speaks exactly one word: from its first letter to its last, as timed by the recording.
   * Web Audio plays that slice to the sample. Afterwards reading waits at the end of the
   * word ("pause": Continue reading carries on) or stops ("stop").
   */
  async function speakOnly(load:(signal:AbortSignal)=>Promise<Timeline>,index:number,after:"pause"|"stop",ownKey?:string){
    halt();const id=run.current;
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setError("");
    try{
      if(ownKey?!loaded.current.has(ownKey):!timeline.current||!loaded.current.has(PASSAGE))setStatus("loading");
      const line=await load(controller.signal);
      if(run.current!==id)return;
      const spoken=line.words.get(index);
      if(!spoken)throw new Error("This word is not in the saved recording.");
      const finish=()=>{
        if(run.current!==id)return;
        stopWordSlice();onWordRef.current?.(null);
        if(after==="stop"||ownKey){stop();return;}
        current.current=null;stopAt.current=undefined;positionRef.current=spoken.end;setStatus("paused");
      };
      const {segment,local}=locate(line,spoken.start);
      const item=loaded.current.get(line.segments[segment].key)!;
      const context=wordAudioContext();
      if(context){
        if(context.state==="suspended")await context.resume().catch(()=>undefined);
        item.decoded??=context.decodeAudioData(item.bytes.slice().buffer);
        const buffer=await item.decoded.catch(()=>null);
        if(run.current!==id)return;
        if(buffer&&context.state==="running"){
          const duration=Math.max(spoken.end-spoken.start,0.05);
          const source=context.createBufferSource(),gain=context.createGain();
          source.buffer=buffer;source.connect(gain);gain.connect(context.destination);
          const at=context.currentTime;
          gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(1,at+WORD_FADE);
          gain.gain.setValueAtTime(1,at+Math.max(WORD_FADE,duration-WORD_FADE));gain.gain.linearRampToValueAtTime(0,at+duration);
          source.start(at,local,duration);
          positionRef.current=spoken.start;
          word.current={source,timer:window.setTimeout(finish,duration*1000+20)};
          onWordRef.current?.(index);setStatus("reading");
          return;
        }
      }
      // No Web Audio: play the word on the media element and stop when it ends.
      if(ownKey)timeline.current={key:`word:${ownKey}`,value:line};
      stopAt.current=spoken.end;afterStop.current=after==="stop"||ownKey?"stop":"pause";
      await startSegment(line,segment,local,id);
    }catch(cause){
      if(run.current!==id||(cause instanceof DOMException&&cause.name==="AbortError"))return;
      stop();setError(cause instanceof Error?cause.message:"Recording unavailable.");
    }
  }
  useEffect(()=>{if(hearWord)void playWord(hearWord);},[hearWord]);
  async function toggle(){
    if(status==="idle"){await playFrom(()=>0);return;}
    if(status==="reading"){halt();onWordRef.current?.(null);setStatus("paused");return;}
    if(status==="paused"){const resume=positionRef.current,limit=stopAt.current;await playFrom(()=>resume,limit===undefined||resume>=limit?undefined:()=>limit);}
  }
  return <div ref={root} className="read-aloud" role="group" aria-label="Read aloud controls">
    {passageAudio&&<button type="button" className="secondary-button" disabled={status==="loading"} onClick={()=>void toggle()}>
      {status==="loading"?"Preparing audio…":status==="idle"?"Read aloud":status==="reading"?"Pause reading":"Continue reading"}
    </button>}
    {sentence&&<button type="button" className="secondary-button" onClick={()=>void playRange(sentence.parts[0].index,sentence.parts.at(-1)!.index)}>Re-read sentence</button>}
    {status!=="idle"&&<button type="button" className="text-button" onClick={stop}>Stop reading</button>}
    <label>Reading speed <select value={rate} onChange={event=>{const next=Number(event.target.value);rateRef.current=next;setRate(next);for(const item of loaded.current.values())item.player.playbackRate=next;}}>
      <option value={0.6}>Slower (0.6×)</option><option value={1}>Normal (1×)</option><option value={1.5}>Faster (1.5×)</option>
    </select></label>
    {status==="loading"&&<span role="status">Preparing narration. Saved audio is reused whenever available.</span>}
    <p className="read-aloud-tip">{passageAudio?"Tip: select any word to hear it and see what it means. Then select Read aloud or Continue reading to carry on from there.":"Solve a puzzle word to hear its sentence read aloud. Select any other word to hear it and see what it means."}</p>
    {error&&<p role="alert" className="error-message">{error}</p>}
  </div>;
}
