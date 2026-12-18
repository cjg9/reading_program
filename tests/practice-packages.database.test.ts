import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,afterAll,beforeEach,afterEach,it,expect} from 'vitest';
import {dogPackage} from '../src/lib/exercise-presets';
import {finalizePackage} from '../src/lib/packages';

const db=new PGlite();
const teacher='10000000-0000-4000-8000-000000000001',student='20000000-0000-4000-8000-000000000001',outsider='30000000-0000-4000-8000-000000000001';
const exercise='40000000-0000-4000-8000-000000000001',assignment='60000000-0000-4000-8000-000000000001';
const content=finalizePackage(dogPackage.content);
const strategies=content.package!.strategies;
async function asUser(id:string){await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
async function rejects(run:()=>Promise<unknown>,pattern:RegExp){await db.exec('savepoint expected');await expect(run()).rejects.toThrow(pattern);await db.exec('rollback to savepoint expected');}
const save=(progress:object,events:object[]=[],complete=false)=>db.query<{done:string|null}>('select save_package_progress($1,$2,$3,$4) as done',[assignment,progress,JSON.stringify(events),complete]);
const solvedRound=(index:number)=>({answers:Object.fromEntries(strategies[index].challenges!.map(c=>[c.index,c.word])),hints:[],try:1,firstTry:{},scores:[]});
const progress=(rounds:object={},reads:object={})=>({answers:{},hints:[],package:{step:'s1',reads,discussion:[],rounds}});
const valid=async(value:object)=>(await db.query<{ok:boolean}>('select app_private.valid_exercise_content($1) as ok',[value])).rows[0].ok;

beforeAll(async()=>{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema app_private;create schema storage;
 create table auth.users(id uuid primary key);create table storage.buckets(id text primary key,name text,public boolean);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema public,auth to authenticated;
 create table public.profiles(id uuid primary key,account_type text);
 create table public.classes(id bigint primary key,teacher_id uuid,name text,unique(id,teacher_id));
 create table public.class_memberships(class_id bigint,student_id uuid);
 grant select on public.profiles,public.class_memberships to authenticated;
 insert into auth.users values('${teacher}'),('${student}'),('${outsider}');
 insert into public.profiles values('${teacher}','teacher'),('${outsider}','teacher'),('${student}','student');
 insert into public.classes values(1,'${teacher}','Reading 1'),(2,'${teacher}','Reading 2');
 insert into public.class_memberships values(1,'${student}'),(2,'${student}');`);
 for(const file of ['20260915090000_reading_exercises.sql','20260915090100_reading_exercise_presets.sql','20261018090000_delete_reading_exercises.sql','20261018100000_narration_cache.sql','20261019090000_published_narration.sql','20261108090000_practice_studio.sql','20261202090000_assignment_versions_and_class_settings.sql','20261218090000_practice_packages.sql'])
  await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await db.query('insert into reading_exercises(id,teacher_id,content) values($1,$2,$3)',[exercise,teacher,content]);
 await db.query('insert into exercise_assignments(id,class_id,teacher_id,exercise_id,content) values($1,1,$2,$3,$4)',[assignment,teacher,exercise,content]);
},30000);
beforeEach(async()=>{await db.exec('begin');await asUser(student);});
afterEach(async()=>{await db.exec('rollback;reset role');});afterAll(async()=>{await db.close();});

it('seeds the Dog Detectives package and validates package shape',async()=>{
 await db.exec('reset role');
 const seeded=(await db.query<{content:typeof content}>("select content from reading_exercises where preset_key='dogs-package'")).rows[0].content;
 expect(seeded).toEqual(content);
 expect(await valid(content)).toBe(true);
 // Each strategy must be a different game, there must be three, and the top level mirrors strategy 1.
 expect(await valid({...content,package:{...content.package,strategies:[strategies[0],strategies[0],strategies[2]]}})).toBe(false);
 expect(await valid({...content,package:{...content.package,strategies:strategies.slice(0,2)}})).toBe(false);
 expect(await valid({...content,challenges:strategies[1].challenges})).toBe(false);
 expect(await valid({...content,package:{...content.package,discussion:['']}})).toBe(false);
});
it('logs answers with server-checked correctness and saves package state',async()=>{
 const challenge=strategies[0].challenges![0];
 await save(progress({s1:{answers:{[challenge.index]:challenge.word},hints:[],try:1,firstTry:{},scores:[]}}),[
  {round:'s1',kind:'answer',index:challenge.index,answer:'wrong',try:1},
  {round:'s1',kind:'answer',index:challenge.index,answer:challenge.word,try:1},
  {round:'s1',kind:'original_open',try:1},{round:'s1',kind:'original_close',try:1,durationMs:4200},
  {round:'read1',kind:'step_complete'},
 ]);
 const events=(await db.query('select round,kind,attempt,challenge_index,answer,correct,duration_ms from package_events order by id')).rows;
 expect(events).toEqual([
  {round:'s1',kind:'answer',attempt:1,challenge_index:challenge.index,answer:'wrong',correct:false,duration_ms:null},
  {round:'s1',kind:'answer',attempt:1,challenge_index:challenge.index,answer:challenge.word,correct:true,duration_ms:null},
  {round:'s1',kind:'original_open',attempt:1,challenge_index:null,answer:null,correct:null,duration_ms:null},
  {round:'s1',kind:'original_close',attempt:1,challenge_index:null,answer:null,correct:null,duration_ms:4200},
  {round:'read1',kind:'step_complete',attempt:null,challenge_index:null,answer:null,correct:null,duration_ms:null},
 ]);
 const saved=(await db.query<{progress:{package:{rounds:{s1:{answers:object}}}}}>('select progress from exercise_progress')).rows[0].progress;
 expect(saved.package.rounds.s1.answers).toEqual({[challenge.index]:challenge.word});
});
it('refuses looks at the original during recall rounds and unknown puzzles',async()=>{
 await rejects(()=>save(progress(),[{round:'r2',kind:'original_open',try:1}]),/not available in recall/);
 await rejects(()=>save(progress(),[{round:'s1',kind:'answer',index:99999,answer:'x',try:1}]),/Invalid event/);
 await rejects(()=>save(progress({s2:{answers:{'99999':'x'}}})),/Invalid answer/);
});
it('completes only when both reads and all six rounds are done, then locks',async()=>{
 const rounds={s1:solvedRound(0),s2:solvedRound(1),s3:solvedRound(2),r1:solvedRound(0),r2:solvedRound(1)};
 const reads={read1:'2026-12-18T00:00:00Z',read2:'2026-12-18T00:05:00Z'};
 await rejects(()=>save(progress(rounds,reads),[],true),/Finish every step/);
 const wrong=solvedRound(2);wrong.answers[strategies[2].challenges![0].index]='nope';
 await rejects(()=>save(progress({...rounds,r3:wrong},reads),[],true),/Finish every step/);
 await rejects(()=>save(progress({...rounds,r3:solvedRound(2)},{read1:reads.read1}),[],true),/Finish every step/);
 const done=(await save(progress({...rounds,r3:solvedRound(2)},reads),[],true)).rows[0].done;
 expect(done).toBeTruthy();
 // Later saves change nothing and log nothing.
 await save(progress(),[{round:'s1',kind:'retry',try:2}]);
 expect((await db.query('select count(*)::int as n from package_events')).rows).toEqual([{n:0}]);
});
it('keeps single-game saves away from packages and checks membership',async()=>{
 await rejects(()=>db.query('select save_exercise_progress($1,$2,true)',[assignment,{answers:{},hints:[]}]),/save_package_progress/);
 await asUser(outsider);
 await rejects(()=>save(progress()),/no longer available/);
});
it('summarizes events for the owning teacher only',async()=>{
 await save(progress(),[{round:'s1',kind:'original_open',try:1},{round:'s1',kind:'original_close',try:1,durationMs:3000},{round:'s1',kind:'answer',index:strategies[0].challenges![0].index,answer:'nope',try:1}]);
 await asUser(teacher);
 expect((await db.query('select round,answers,correct,original_views,original_ms::int as ms from package_event_summary($1)',[assignment])).rows)
  .toEqual([{round:'s1',answers:1,correct:0,original_views:1,ms:3000}]);
 await asUser(outsider);
 await rejects(()=>db.query('select * from package_event_summary($1)',[assignment]),/Assignment unavailable/);
 expect((await db.query('select * from package_events')).rows).toEqual([]);
});
it('no longer lets a single practice finish with a wrong answer',async()=>{
 await db.exec('reset role');
 const single={title:'One',passage:'The friendly dog watched the children playing in the sunny garden.',strategy:'missing',mode:'type',targetWords:[],vocabulary:{},
  challenges:[{index:4,word:'dog',shown:'___',effect:'missing'},{index:10,word:'children',shown:'___',effect:'missing'}]};
 await db.query("insert into exercise_assignments(id,class_id,teacher_id,exercise_id,content) values('60000000-0000-4000-8000-000000000002',2,$1,$2,$3)",[teacher,exercise,single]);
 await asUser(student);
 await rejects(()=>db.query("select save_exercise_progress('60000000-0000-4000-8000-000000000002',$1,true)",[{answers:{'4':'dog','10':'kids'},hints:[]}]),/Solve every word/);
 expect((await db.query("select save_exercise_progress('60000000-0000-4000-8000-000000000002',$1,true) is not null as done",[{answers:{'4':'dog','10':'children'},hints:[]}])).rows).toEqual([{done:true}]);
});
