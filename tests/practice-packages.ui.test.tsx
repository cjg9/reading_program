// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import type {SupabaseClient} from "@supabase/supabase-js";
import {PackagePlayer} from "../src/components/PackagePlayer";
import {TeacherExercises} from "../src/components/TeacherExercises";
import {dogPackage} from "../src/lib/exercise-presets";
import {finalizePackage,validatePackage,roundChallenges,type PackageEvent} from "../src/lib/packages";
import type {ExerciseContent,ExerciseProgress} from "../src/lib/exercises";

afterEach(cleanup);
const vocabulary={chaos:{synonym:"disorder",definition:"Complete confusion."},loyal:{synonym:"faithful",definition:"Staying true."}};
const small=finalizePackage({title:"Tiny package",passage:"The loyal dog stayed calm.\n\nThen chaos filled the busy kitchen.",strategy:"missing",mode:"type",targetWords:[],vocabulary,
  package:{discussion:["What happened?"],strategies:[{strategy:"missing",targetWords:["chaos"]},{strategy:"synonym",synonymMode:"clue",targetWords:["loyal"]},{strategy:"scramble",targetWords:["kitchen"]}]}});
const words:Record<string,string>={s1:"chaos",s2:"loyal",s3:"kitchen",r1:"chaos",r2:"loyal",r3:"kitchen"};
function query(rows:unknown[]){const q:Record<string,unknown>={select:()=>q,eq:()=>q,in:()=>q,is:()=>q,order:()=>q,then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:rows,error:null}).then(resolve)};return q;}

async function solve(word:string,first?:string){
  fireEvent.click(screen.getAllByRole("button",{name:/Challenge 1:/})[0]);
  for(const answer of first?[first,word]:[word]){
    fireEvent.change(screen.getByLabelText(/Original word/),{target:{value:answer}});
    fireEvent.click(screen.getByRole("button",{name:"Check answer"}));
    if(answer!==word)await screen.findByText(/Not quite yet/);
  }
  await screen.findByText(/right on the first try/);
}
it("validates packages: three different games, discussion and per-strategy problems",()=>{
  expect(validatePackage(finalizePackage(dogPackage.content))).toBe("");
  expect(validatePackage({...small,package:{...small.package!,strategies:[small.package!.strategies[0],small.package!.strategies[0],small.package!.strategies[2]]}})).toMatch(/different game/);
  expect(validatePackage({...small,package:{...small.package!,strategies:[{strategy:"missing",targetWords:["absent"]},...small.package!.strategies.slice(1)]}})).toMatch(/Strategy 1/);
  expect(roundChallenges(small,"r2")).toEqual(roundChallenges(small,"s2"));
});
it("walks a student through reads, rounds with the original, recall and retries, logging every attempt",async()=>{
  const saves:{progress:ExerciseProgress;events:PackageEvent[];finish:boolean}[]=[];
  const save=vi.fn(async(progress:ExerciseProgress,events:PackageEvent[],finish:boolean)=>{saves.push({progress,events,finish});});
  render(<PackagePlayer content={small} onSave={save}/>);
  fireEvent.change(screen.getByLabelText("What happened?"),{target:{value:"The dog stayed calm."}});
  fireEvent.click(screen.getByRole("button",{name:/I finished the first read/}));
  fireEvent.click(await screen.findByRole("button",{name:/Start the games/}));
  // Strategy 1: the original can be opened, and each look is logged with its duration.
  fireEvent.click(await screen.findByRole("button",{name:"Look at the original"}));
  const drawer=await screen.findByRole("dialog",{name:"The original passage"});
  expect(drawer.textContent).toContain("Then chaos filled");
  fireEvent.click(within(drawer).getByRole("button",{name:"Close"}));
  await solve(words.s1,"wrong");
  expect(screen.getByText(/0 of 1 right on the first try/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:/Continue to Strategy 2/}));
  await screen.findByText(/Strategy 2: Synonym detective/);
  await solve(words.s2);fireEvent.click(screen.getByRole("button",{name:/Continue to Strategy 3/}));
  await screen.findByText(/Strategy 3: Mixed-up letters/);
  await solve(words.s3);fireEvent.click(screen.getByRole("button",{name:/Continue to Recall 1/}));
  // Recall: no original, no hints.
  await screen.findByText(/From memory: the original passage stays hidden/);
  expect(screen.queryByRole("button",{name:"Look at the original"})).toBeNull();
  fireEvent.click(screen.getAllByRole("button",{name:/Challenge 1:/})[0]);
  expect(screen.queryByRole("button",{name:"Hint",exact:true})).toBeNull();
  await solve(words.r1,"nope");
  fireEvent.click(screen.getByRole("button",{name:"Try again for 100%"}));
  await screen.findByText(/try 2/);
  await solve(words.r1);
  expect(screen.getByText("100%")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:/Continue to Recall 2/}));
  await screen.findByText(/Recall 2: Synonym detective/);
  await solve(words.r2);fireEvent.click(screen.getByRole("button",{name:/Continue to Recall 3/}));
  await screen.findByText(/Recall 3: Mixed-up letters/);
  await solve(words.r3);fireEvent.click(screen.getByRole("button",{name:/Continue to the summary/}));
  await screen.findByText("Your scores");
  fireEvent.click(screen.getByRole("button",{name:"Finish package"}));
  await screen.findByText("Package complete!");
  const events=saves.flatMap(s=>s.events);
  expect(events.filter(e=>e.kind==="original_open")).toEqual([{round:"s1",kind:"original_open",try:1}]);
  expect(events.find(e=>e.kind==="original_close")).toMatchObject({round:"s1",try:1,durationMs:expect.any(Number)});
  expect(events.filter(e=>e.kind==="answer"&&e.round==="r1").map(e=>e.kind==="answer"&&[e.answer,e.try])).toEqual([["nope",1],["chaos",1],["chaos",2]]);
  expect(events.some(e=>e.kind==="retry"&&e.round==="r1"&&e.try===2)).toBe(true);
  const last=saves.at(-1)!;
  expect(last.finish).toBe(true);
  expect(last.progress.package!.discussion).toEqual(["The dog stayed calm."]);
  expect(last.progress.package!.rounds.r1!.scores).toEqual([{correct:0,total:1},{correct:1,total:1}]);
  expect(last.progress.package!.rounds.s1!.originalViews).toBe(1);
});
it("lets a teacher use the prebuilt package and saves it with every strategy's puzzles",async()=>{
  const preset={id:"pkg",teacher_id:null,preset_key:"dogs-package",content:finalizePackage(dogPackage.content)};
  const rpc=vi.fn().mockResolvedValue({data:"new",error:null});
  const client={rpc,functions:{invoke:vi.fn()},from:()=>query([preset])} as unknown as SupabaseClient;
  render(<TeacherExercises client={client} classes={[]}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Use this package"}));
  expect(screen.getByRole("button",{name:"Design strategy 2"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Design strategy 2"}));
  // Games used by the other strategies are taken.
  expect(screen.getByRole("radio",{name:/Mixed-up letters/})).toHaveProperty("disabled",true);
  fireEvent.click(screen.getByRole("button",{name:"Use this strategy"}));
  fireEvent.change(await screen.findByLabelText("Title"),{target:{value:"My dog package"}});
  fireEvent.click(screen.getByRole("button",{name:"Save package"}));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith("save_reading_exercise",expect.objectContaining({p_exercise_id:null})));
  const saved=rpc.mock.calls.find(call=>call[0]==="save_reading_exercise")![1].p_content as ExerciseContent;
  expect(saved.title).toBe("My dog package");
  expect(saved.package!.strategies.map(s=>[s.strategy,s.challenges!.length])).toEqual([["scramble",10],["synonym",10],["missing",10]]);
  expect(saved.challenges).toEqual(saved.package!.strategies[0].challenges);
});
