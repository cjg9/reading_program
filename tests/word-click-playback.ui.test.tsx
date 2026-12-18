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
