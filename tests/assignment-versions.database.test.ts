import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,afterAll,beforeEach,afterEach,it,expect} from 'vitest';
const db=new PGlite();
const teacher='10000000-0000-4000-8000-000000000001',student='20000000-0000-4000-8000-000000000001',outsider='30000000-0000-4000-8000-000000000001';
const exercise='40000000-0000-4000-8000-000000000001',first='50000000-0000-4000-8000-000000000001',second='50000000-0000-4000-8000-000000000002';
const content={title:'A practice',passage:'The friendly dog watched the children playing in the sunny garden.',strategy:'missing',mode:'type',targetWords:['dog'],vocabulary:{},challenges:[{index:4,word:'dog',shown:'___',effect:'missing'}]};
const edited={...content,title:'A practice, edited'};
async function asUser(id:string){await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
async function assign(publication:string,replace=false){return (await db.query<{id:string}>('select assign_reading_exercise(1,$1,$2,$3) as id',[exercise,publication,replace])).rows[0].id;}
async function editExercise(){await db.exec('reset role');await db.query('update reading_exercises set content=$2 where id=$1',[exercise,edited]);await asUser(teacher);}
/** Expects an error, then rolls back to before it so the test's transaction can continue. */
async function rejects(run:()=>Promise<unknown>,pattern:RegExp){await db.exec('savepoint expected');await expect(run()).rejects.toThrow(pattern);await db.exec('rollback to savepoint expected');}
const active=async()=>(await db.query<{id:string;title:string}>("select id,content->>'title' as title from exercise_assignments where archived_at is null")).rows;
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
 insert into public.classes values(1,'${teacher}','Reading 1'),(3,'${outsider}','Other');
 insert into public.class_memberships values(1,'${student}');`);
 for(const file of ['20260915090000_reading_exercises.sql','20261018090000_delete_reading_exercises.sql','20261018100000_narration_cache.sql','20261019090000_published_narration.sql','20261202090000_assignment_versions_and_class_settings.sql'])await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await db.query('insert into reading_exercises(id,teacher_id,content) values($1,$2,$3)',[exercise,teacher,content]);
 await db.query("insert into narration_cache(cache_key,status,lease_id,lease_until,object_path) values($1,'ready',gen_random_uuid(),now(),'a.json'),($2,'ready',gen_random_uuid(),now(),'b.json')",['a'.repeat(64),'b'.repeat(64)]);
 await db.query('insert into narration_publications(id,exercise_id,content_hash,content,cache_key) values($1,$3,$4,$5,$6),($2,$3,$7,$8,$9)',[first,second,exercise,'one',content,'a'.repeat(64),'two',edited,'b'.repeat(64)]);
},30000);
beforeEach(async()=>{await db.exec('begin');await asUser(teacher);});
afterEach(async()=>{await db.exec('rollback;reset role');});afterAll(async()=>{await db.close();});

it('keeps repeat assignment of an unchanged practice idempotent',async()=>{
 const id=await assign(first);
 expect(await assign(first)).toBe(id);
});
it('reports an older assigned version instead of silently keeping it',async()=>{
 const old=await assign(first);await editExercise();
 await rejects(()=>assign(second),/older version/);
 expect(await active()).toEqual([{id:old,title:'A practice'}]);
});
it('replaces an older version by unassigning it, so its student work is kept',async()=>{
 const old=await assign(first);await editExercise();
 const replacement=await assign(second,true);
 expect(replacement).not.toBe(old);
 expect(await active()).toEqual([{id:replacement,title:'A practice, edited'}]);
 expect((await db.query('select archived_at is not null as archived from exercise_assignments where id=$1',[old])).rows).toEqual([{archived:true}]);
});
it('restores an unassigned practice, unless another version is active',async()=>{
 const old=await assign(first);
 await db.query('select unassign_reading_exercise($1)',[old]);
 await db.query('select restore_reading_assignment($1)',[old]);
 expect(await active()).toEqual([{id:old,title:'A practice'}]);
 await editExercise();const replacement=await assign(second,true);
 await rejects(()=>db.query('select restore_reading_assignment($1)',[old]),/Another version/);
 await db.query('select unassign_reading_exercise($1)',[replacement]);
 await db.query('select restore_reading_assignment($1)',[old]);
 expect(await active()).toEqual([{id:old,title:'A practice'}]);
});
it('lets only the owning teacher restore an assignment',async()=>{
 const old=await assign(first);await db.query('select unassign_reading_exercise($1)',[old]);
 await asUser(outsider);await rejects(()=>db.query('select restore_reading_assignment($1)',[old]),/Assignment unavailable/);
 await asUser(student);await expect(db.query('select restore_reading_assignment($1)',[old])).rejects.toThrow(/Assignment unavailable/);
});
