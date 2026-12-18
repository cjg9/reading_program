// @vitest-environment jsdom
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {PassageReader} from "../src/components/PassageReader";
import {requestPublishedNarration,type PublishedNarration} from "../src/lib/narration";
import type {ExerciseContent} from "../src/lib/exercises";

vi.mock("../src/lib/narration",async importOriginal=>({...await importOriginal<object>(),requestPublishedNarration:vi.fn(),requestPreviewNarration:vi.fn()}));
vi.mock("../src/lib/supabase",()=>({supabase:null}));
const text="Dogs bring chaos home.";
const parts=[{text:"Dogs",index:0},{text:" ",index:1},{text:"bring",index:2},{text:" ",index:3},{text:"chaos",index:4},{text:" ",index:5},{text:"home.",index:6}];
function recording():PublishedNarration {
  const characters=Array.from(text);
  return {parts,audio_base64:btoa("mock audio"),alignment:{characters,character_start_times_seconds:characters.map((_,i)=>i/10),character_end_times_seconds:characters.map((_,i)=>(i+1)/10)}};
}
class FakeAudio {
  static instances:FakeAudio[]=[];
  currentTime=0;playbackRate=1;preservesPitch=false;volume=1;paused=true;
  onended:(()=>void)|null=null;onerror:(()=>void)|null=null;
  play=vi.fn(async()=>{this.paused=false;});
  pause=vi.fn(()=>{this.paused=true;});
  load=vi.fn();removeAttribute=vi.fn();
  constructor(){FakeAudio.instances.push(this);}
}
let frames:FrameRequestCallback[]=[];
const tick=()=>{const pending=frames;frames=[];pending.forEach(callback=>callback(0));};
beforeEach(()=>{
  FakeAudio.instances=[];frames=[];
  vi.stubGlobal("Audio",FakeAudio);
  vi.stubGlobal("requestAnimationFrame",vi.fn(callback=>{frames.push(callback);return frames.length;}));
  vi.stubGlobal("cancelAnimationFrame",vi.fn());
  vi.stubGlobal("URL",class extends URL {static createObjectURL=vi.fn(()=>"blob:test");static revokeObjectURL=vi.fn();});
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("[]",{status:404})));
  vi.mocked(requestPublishedNarration).mockReset().mockResolvedValue(recording());
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const content:ExerciseContent={title:"Dogs",passage:text,strategy:"missing",mode:"type",targetWords:[],vocabulary:{}};

it("plays a clicked word once, even while the highlight re-renders the passage",async()=>{
  render(<PassageReader content={content} assignmentId="assignment"/>);
  fireEvent.click(screen.getByText("chaos"));
  await screen.findByRole("button",{name:"Pause reading"});
  const audio=FakeAudio.instances[0];
  for(let i=0;i<5;i++){audio.currentTime=1.15+i*0.05;await act(async()=>{tick();});}
  expect(audio.play).toHaveBeenCalledTimes(1);
  // Past the end of "chaos" (1.6s): the word stops and waits.
  audio.currentTime=1.8;await act(async()=>{tick();});
  expect(audio.paused).toBe(true);
  await act(async()=>{tick();});
  expect(audio.play).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button",{name:"Continue reading"})).toBeTruthy();
});
it("keeps audio silent when playback is stopped before the browser starts it",async()=>{
  let release!:()=>void;
  render(<PassageReader content={content} assignmentId="assignment"/>);
  fireEvent.click(screen.getByText("Dogs"));
  await screen.findByRole("button",{name:"Pause reading"});
  const audio=FakeAudio.instances[0];
  audio.currentTime=0.6;await act(async()=>{tick();});
  audio.play.mockImplementationOnce(()=>new Promise<void>(done=>{release=()=>{audio.paused=false;done();};}));
  fireEvent.click(screen.getByText("bring"));
  await act(async()=>{});
  fireEvent.click(screen.getByRole("button",{name:"Stop reading"}));
  await act(async()=>{release();});
  expect(audio.paused).toBe(true);
});
it("stops reading when its page is hidden, e.g. by switching class tabs",async()=>{
  let resized!:()=>void;let size={width:600,height:40};
  vi.stubGlobal("ResizeObserver",class {constructor(callback:()=>void){resized=callback;} observe(){} disconnect(){}});
  const original=HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect=function(){return {...size,top:0,left:0,right:size.width,bottom:size.height,x:0,y:0,toJSON(){}} as DOMRect;};
  try{
    render(<PassageReader content={content} assignmentId="assignment"/>);
    fireEvent.click(screen.getByRole("button",{name:"Read aloud"}));
    await screen.findByRole("button",{name:"Pause reading"});
    size={width:0,height:0};act(()=>resized());
    expect(FakeAudio.instances[0].paused).toBe(true);
    expect(screen.getByRole("button",{name:"Read aloud"})).toBeTruthy();
  }finally{HTMLElement.prototype.getBoundingClientRect=original;}
});

it("times a word by its letters, leaving quotes and punctuation to the pauses around it",async()=>{
  const {timedWords}=await vi.importActual<typeof import("../src/lib/narration")>("../src/lib/narration");
  const quoted=[{text:"“Hi,”",index:0},{text:" ",index:1},{text:"Rex!",index:2}];
  const characters=Array.from("“Hi,” Rex!");
  const alignment={characters,character_start_times_seconds:characters.map((_,i)=>i/10),character_end_times_seconds:characters.map((_,i)=>(i+1)/10)};
  expect(timedWords(quoted,alignment)).toEqual([{index:0,start:0.1,end:0.3},{index:2,start:0.6,end:0.9}]);
});
it("plays exactly the selected word's slice with Web Audio, then waits to continue",async()=>{
  const started:{when:number;offset:number;duration:number}[]=[];
  const stopped=vi.fn();
  class FakeContext {
    state="running";currentTime=5;destination={};
    resume=vi.fn(async()=>{});
    decodeAudioData=vi.fn(async()=>({duration:3}));
    createGain(){return {gain:{setValueAtTime:vi.fn(),linearRampToValueAtTime:vi.fn()},connect:vi.fn()};}
    createBufferSource(){return {buffer:null,connect:vi.fn(),disconnect:vi.fn(),stop:stopped,start:(when:number,offset:number,duration:number)=>started.push({when,offset,duration})};}
  }
  vi.stubGlobal("AudioContext",FakeContext);
  {
    const {PassageReader:Reader}=await import("../src/components/PassageReader");
    render(<Reader content={content} assignmentId="assignment"/>);
    fireEvent.click(screen.getByText("chaos"));
    await screen.findByRole("button",{name:"Pause reading"});
    // "chaos" is characters 11–15: 1.1s to 1.6s, nothing from "bring" or "home."
    expect(started).toHaveLength(1);
    expect(started[0].offset).toBeCloseTo(1.1);expect(started[0].duration).toBeCloseTo(0.5);
    expect(FakeAudio.instances[0].play).not.toHaveBeenCalled();
    await screen.findByRole("button",{name:"Continue reading"},{timeout:2000});
    fireEvent.click(screen.getByRole("button",{name:"Continue reading"}));
    await screen.findByRole("button",{name:"Pause reading"});
    expect(FakeAudio.instances[0].currentTime).toBeCloseTo(1.6);
  }
});
