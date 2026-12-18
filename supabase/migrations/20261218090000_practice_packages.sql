-- Practice packages.
-- A package is one passage with a fixed sequence: a first read with discussion, a second
-- read, three strategies (different games) with the original passage available, the same
-- three strategies again without it, and a summary where any round can be retried.
-- Packages are stored as reading_exercises content with a "package" object, so ownership,
-- immutable assignment snapshots and narration publication work as before. Top-level
-- "strategy"/"challenges" mirror strategy 1 so older readers stay valid.
-- Every answer, hint, retry, step and look at the original passage is logged in
-- package_events, with correctness decided by the database.

-- 1. The previous content check becomes the single-game check.
create function app_private.valid_single_exercise_content(c jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare item jsonb; alt jsonb;
begin
  if jsonb_typeof(c) is distinct from 'object'
    or jsonb_typeof(c->'title') is distinct from 'string' or char_length(btrim(c->>'title')) not between 1 and 120
    or jsonb_typeof(c->'passage') is distinct from 'string' or char_length(btrim(c->>'passage')) not between 40 and 20000
    or (c->>'strategy') is null or (c->>'strategy') not in ('missing','endings','upside','scramble','digraphs','blends','backwards','nonsense','synonym','definition','mixed','punctuation')
    or (c->>'mode') is distinct from 'type'
    or jsonb_typeof(c->'targetWords') is distinct from 'array'
    or jsonb_typeof(c->'vocabulary') is distinct from 'object'
    or jsonb_typeof(c->'challenges') is distinct from 'array' then return false; end if;
  if jsonb_array_length(c->'targetWords') > 50 or jsonb_array_length(c->'challenges') not between 1 and 40
    or octet_length(c::text) > 100000 then return false; end if;
  if c->'wordCount' is not null and (jsonb_typeof(c->'wordCount') is distinct from 'number' or (c->>'wordCount')::numeric not between 1 and 40) then return false; end if;
  if c->'synonymMode' is not null and (c->>'synonymMode') not in ('clue','produce') then return false; end if;
  if c->'sentenceMarks' is not null then
    if jsonb_typeof(c->'sentenceMarks') is distinct from 'array' or jsonb_array_length(c->'sentenceMarks') > 60 then return false; end if;
    for item in select value from jsonb_array_elements(c->'sentenceMarks') loop
      if jsonb_typeof(item) is distinct from 'number' then return false; end if;
    end loop;
  end if;
  if c->'marks' is not null then
    if jsonb_typeof(c->'marks') is distinct from 'array' or jsonb_array_length(c->'marks') > 60 then return false; end if;
    for item in select value from jsonb_array_elements(c->'marks') loop
      if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'index','') !~ '^[0-9]{1,6}$'
        or jsonb_typeof(item->'word') is distinct from 'string' or char_length(item->>'word') not between 1 and 80
        or (item->'effect' is not null and (item->>'effect') not in ('missing','endings','digraphs','blends','scramble','punctuation','synonym','definition','nonsense')) then return false; end if;
    end loop;
  end if;
  for item in select value from jsonb_array_elements(c->'targetWords') loop
    if jsonb_typeof(item) is distinct from 'string' or char_length(item#>>'{}') not between 1 and 80 then return false; end if;
  end loop;
  for item in select value from jsonb_each(c->'vocabulary') loop
    if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'synonym') is distinct from 'string'
      or jsonb_typeof(item->'definition') is distinct from 'string' or char_length(item->>'synonym') > 200
      or char_length(item->>'definition') > 500 then return false; end if;
    if item->'accepted' is not null then
      if jsonb_typeof(item->'accepted') is distinct from 'array' or jsonb_array_length(item->'accepted') > 20 then return false; end if;
      for alt in select value from jsonb_array_elements(item->'accepted') loop
        if jsonb_typeof(alt) is distinct from 'string' or char_length(alt#>>'{}') not between 1 and 80 then return false; end if;
      end loop;
    end if;
  end loop;
  for item in select value from jsonb_array_elements(c->'challenges') loop
    if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'index','') !~ '^[0-9]{1,6}$'
      or jsonb_typeof(item->'word') is distinct from 'string' or char_length(item->>'word') not between 1 and 80
      or jsonb_typeof(item->'shown') is distinct from 'string' or char_length(item->>'shown') not between 1 and 500
      or (item->>'effect') is null or (item->>'effect') not in ('missing','endings','upside','scramble','digraphs','blends','backwards','nonsense','synonym','definition','punctuation') then return false; end if;
    if item->'accepted' is not null then
      if jsonb_typeof(item->'accepted') is distinct from 'array' or jsonb_array_length(item->'accepted') > 20 then return false; end if;
      for alt in select value from jsonb_array_elements(item->'accepted') loop
        if jsonb_typeof(alt) is distinct from 'string' or char_length(alt#>>'{}') not between 1 and 80 then return false; end if;
      end loop;
    end if;
  end loop;
  return (select count(*)=count(distinct value->>'index') from jsonb_array_elements(c->'challenges'));
end;
$$;


create or replace function app_private.valid_exercise_content(c jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare p jsonb; item jsonb; base jsonb; key text;
begin
  if app_private.valid_single_exercise_content(c - 'package') is not true then return false; end if;
  if c->'package' is null then return true; end if;
  if octet_length(c::text) > 100000 then return false; end if;
  p := c->'package';
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p->'discussion') is distinct from 'array'
    or jsonb_array_length(p->'discussion') > 8 or jsonb_typeof(p->'strategies') is distinct from 'array'
    or jsonb_array_length(p->'strategies') <> 3 then return false; end if;
  for item in select value from jsonb_array_elements(p->'discussion') loop
    if jsonb_typeof(item) is distinct from 'string' or char_length(btrim(item#>>'{}')) not between 1 and 300 then return false; end if;
  end loop;
  base := c - 'package' - 'marks' - 'sentenceMarks' - 'wordCount' - 'synonymMode' - 'priorityWords' - 'targetWords' - 'challenges' - 'strategy';
  for item in select value from jsonb_array_elements(p->'strategies') loop
    if jsonb_typeof(item) is distinct from 'object' then return false; end if;
    for key in select jsonb_object_keys(item) loop
      if key not in ('strategy','targetWords','priorityWords','marks','sentenceMarks','wordCount','synonymMode','challenges') then return false; end if;
    end loop;
    if app_private.valid_single_exercise_content(base || '{"targetWords":[]}'::jsonb || item) is not true then return false; end if;
  end loop;
  -- Each strategy is a different gamification; the top level mirrors strategy 1.
  if (select count(distinct value->>'strategy') from jsonb_array_elements(p->'strategies')) <> 3
    or c->>'strategy' is distinct from p->'strategies'->0->>'strategy'
    or c->'challenges' is distinct from p->'strategies'->0->'challenges' then return false; end if;
  return true;
end;
$$;

-- 2. Single-game progress saves refuse packages, which complete only through save_package_progress.
create or replace function public.save_exercise_progress(p_assignment_id uuid,p_progress jsonb,p_complete boolean default false)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare assignment public.exercise_assignments; item record; hint jsonb; completed timestamptz; all_correct boolean;
begin
  select * into assignment from public.exercise_assignments where id=p_assignment_id and archived_at is null for share;
  if not found then raise exception 'Assignment unavailable.'; end if;
  -- Package progress has its own steps, attempt log and completion check.
  if assignment.content ? 'package' then raise exception 'Save package progress with save_package_progress.'; end if;
  perform 1 from public.class_memberships where class_id=assignment.class_id and student_id=auth.uid() for share;
  if not found then raise exception 'This class is no longer available to your account.'; end if;
  if jsonb_typeof(p_progress) is distinct from 'object' or jsonb_typeof(p_progress->'answers') is distinct from 'object'
    or jsonb_typeof(p_progress->'hints') is distinct from 'array' or octet_length(p_progress::text)>20000 then raise exception 'Invalid progress.'; end if;
  for item in select key,value from jsonb_each(p_progress->'answers') loop
    if jsonb_typeof(item.value) is distinct from 'string' or char_length(item.value#>>'{}')>100
      or not exists(select 1 from jsonb_array_elements(assignment.content->'challenges') c where c->>'index'=item.key) then raise exception 'Invalid answer.'; end if;
  end loop;
  if jsonb_array_length(p_progress->'hints')>40 then raise exception 'Invalid hints.'; end if;
  for hint in select value from jsonb_array_elements(p_progress->'hints') loop
    if not exists(select 1 from jsonb_array_elements(assignment.content->'challenges') c where c->'index'=hint) then raise exception 'Invalid hint.'; end if;
  end loop;
  select bool_and(
      coalesce(p_progress->'answers'->>(c->>'index'),'')=c->>'word'
      -- coalesce: without accepted alternatives the test is null, which bool_and would skip.
      or coalesce(jsonb_typeof(c->'accepted')='array' and (c->'accepted') ? coalesce(p_progress->'answers'->>(c->>'index'),''),false)
    ) into all_correct from jsonb_array_elements(assignment.content->'challenges') c;
  if p_complete and not all_correct then raise exception 'Solve every word before finishing.'; end if;
  -- Serialize saves for one student, including multiple browser tabs.
  perform 1 from public.profiles where id=auth.uid() for update;
  select completed_at into completed from public.exercise_progress where assignment_id=p_assignment_id and student_id=auth.uid();
  if completed is not null then return completed; end if;
  completed := case when p_complete and all_correct then now() else null end;
  insert into public.exercise_progress(assignment_id,student_id,progress,completed_at)
    values(p_assignment_id,auth.uid(),jsonb_build_object('answers',p_progress->'answers','hints',p_progress->'hints'),completed)
    on conflict(assignment_id,student_id) do update set progress=excluded.progress,updated_at=now(),completed_at=excluded.completed_at;
  return completed;
end;
$$;

-- 3. The attempt log.
create table public.package_events (
  id bigint generated always as identity primary key,
  assignment_id uuid not null references public.exercise_assignments(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  round text not null check (round in ('read1','read2','s1','s2','s3','r1','r2','r3')),
  kind text not null check (kind in ('answer','hint','retry','original_open','original_close','step_complete')),
  attempt integer check (attempt between 1 and 1000),
  challenge_index integer,
  answer text check (char_length(answer) <= 100),
  correct boolean,
  duration_ms integer check (duration_ms between 0 and 86400000),
  created_at timestamptz not null default now()
);
create index package_events_student on public.package_events(assignment_id,student_id,created_at);
alter table public.package_events enable row level security;
revoke all on public.package_events from public,anon,authenticated;
grant select on public.package_events to authenticated;
create policy package_events_access on public.package_events for select to authenticated using (
  student_id=auth.uid() or exists(select 1 from public.exercise_assignments a where a.id=assignment_id and a.teacher_id=auth.uid())
);

-- 4. Saves a student's package state and appends its events in one transaction.
create function public.save_package_progress(p_assignment_id uuid,p_progress jsonb,p_events jsonb default '[]'::jsonb,p_complete boolean default false)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare assignment public.exercise_assignments; pkg jsonb; event jsonb; round_key text; kind text; challenge jsonb;
  answer text; strategy_index integer; completed timestamptz; ready boolean; item record;
begin
  select * into assignment from public.exercise_assignments where id=p_assignment_id and archived_at is null for share;
  if not found then raise exception 'Assignment unavailable.'; end if;
  if not assignment.content ? 'package' then raise exception 'This practice is not a package.'; end if;
  perform 1 from public.class_memberships where class_id=assignment.class_id and student_id=auth.uid() for share;
  if not found then raise exception 'This class is no longer available to your account.'; end if;
  pkg := p_progress->'package';
  if jsonb_typeof(p_progress) is distinct from 'object' or jsonb_typeof(pkg) is distinct from 'object'
    or jsonb_typeof(pkg->'rounds') is distinct from 'object' or jsonb_typeof(pkg->'reads') is distinct from 'object'
    or octet_length(p_progress::text) > 60000 then raise exception 'Invalid progress.'; end if;
  if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events) > 50 then raise exception 'Invalid events.'; end if;
  -- Saved answers must belong to their round's puzzles.
  for item in select key,value from jsonb_each(pkg->'rounds') loop
    if item.key not in ('s1','s2','s3','r1','r2','r3') or jsonb_typeof(item.value) is distinct from 'object'
      or jsonb_typeof(item.value->'answers') is distinct from 'object' then raise exception 'Invalid progress.'; end if;
    strategy_index := substr(item.key,2,1)::integer-1;
    if exists(select 1 from jsonb_each(item.value->'answers') a where jsonb_typeof(a.value) is distinct from 'string' or char_length(a.value#>>'{}')>100
      or not exists(select 1 from jsonb_array_elements(assignment.content->'package'->'strategies'->strategy_index->'challenges') c where c->>'index'=a.key))
      then raise exception 'Invalid answer.'; end if;
  end loop;
  if p_complete then
    select bool_and(coalesce(
      (select bool_and(
          coalesce(pkg->'rounds'->r->'answers'->>(c->>'index'),'')=c->>'word'
          or coalesce(jsonb_typeof(c->'accepted')='array' and (c->'accepted') ? coalesce(pkg->'rounds'->r->'answers'->>(c->>'index'),''),false))
        from jsonb_array_elements(assignment.content->'package'->'strategies'->(substr(r,2,1)::integer-1)->'challenges') c),false))
      into ready from unnest(array['s1','s2','s3','r1','r2','r3']) r;
    if not ready or jsonb_typeof(pkg->'reads'->'read1') is distinct from 'string' or jsonb_typeof(pkg->'reads'->'read2') is distinct from 'string'
      then raise exception 'Finish every step before completing the package.'; end if;
  end if;
  -- Serialize saves for one student, including multiple browser tabs.
  perform 1 from public.profiles where id=auth.uid() for update;
  select completed_at into completed from public.exercise_progress where assignment_id=p_assignment_id and student_id=auth.uid();
  if completed is not null then return completed; end if;
  for event in select value from jsonb_array_elements(p_events) loop
    round_key := event->>'round'; kind := event->>'kind';
    if jsonb_typeof(event) is distinct from 'object' or round_key is null or round_key not in ('read1','read2','s1','s2','s3','r1','r2','r3')
      or kind is null or kind not in ('answer','hint','retry','original_open','original_close','step_complete')
      or (event->'try' is not null and (jsonb_typeof(event->'try') is distinct from 'number' or (event->>'try')::numeric not between 1 and 1000))
      then raise exception 'Invalid event.'; end if;
    if round_key like 'read%' and kind <> 'step_complete' then raise exception 'Invalid event.'; end if;
    if round_key like 'r_' and kind like 'original%' then raise exception 'The original passage is not available in recall rounds.'; end if;
    challenge := null; answer := null;
    if kind in ('answer','hint') then
      strategy_index := substr(round_key,2,1)::integer-1;
      select c into challenge from jsonb_array_elements(assignment.content->'package'->'strategies'->strategy_index->'challenges') c
        where c->>'index'=event->>'index';
      if challenge is null then raise exception 'Invalid event.'; end if;
      if kind='answer' then
        answer := event->>'answer';
        if jsonb_typeof(event->'answer') is distinct from 'string' or char_length(answer) not between 1 and 100 then raise exception 'Invalid event.'; end if;
      end if;
    end if;
    if kind='original_close' and (jsonb_typeof(event->'durationMs') is distinct from 'number' or (event->>'durationMs')::numeric not between 0 and 86400000)
      then raise exception 'Invalid event.'; end if;
    insert into public.package_events(assignment_id,student_id,round,kind,attempt,challenge_index,answer,correct,duration_ms)
      values(p_assignment_id,auth.uid(),round_key,kind,(event->>'try')::integer,(challenge->>'index')::integer,answer,
        case when kind='answer' then answer=challenge->>'word' or coalesce(jsonb_typeof(challenge->'accepted')='array' and (challenge->'accepted') ? answer,false) end,
        case when kind='original_close' then round((event->>'durationMs')::numeric)::integer end);
  end loop;
  completed := case when p_complete then now() else null end;
  insert into public.exercise_progress(assignment_id,student_id,progress,completed_at)
    values(p_assignment_id,auth.uid(),jsonb_build_object('answers','{}'::jsonb,'hints','[]'::jsonb,'package',pkg),completed)
    on conflict(assignment_id,student_id) do update set progress=excluded.progress,updated_at=now(),completed_at=excluded.completed_at;
  return completed;
end;
$$;

-- 5. Per-student, per-round totals for the teacher's progress view.
create function public.package_event_summary(p_assignment_id uuid)
returns table(student_id uuid,round text,answers integer,correct integer,hints integer,retries integer,original_views integer,original_ms bigint,last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.exercise_assignments a where a.id=p_assignment_id and a.teacher_id=auth.uid()) then raise exception 'Assignment unavailable.'; end if;
  return query select e.student_id,e.round,
    (count(*) filter (where e.kind='answer'))::integer,(count(*) filter (where e.kind='answer' and e.correct))::integer,
    (count(*) filter (where e.kind='hint'))::integer,(count(*) filter (where e.kind='retry'))::integer,
    (count(*) filter (where e.kind='original_open'))::integer,coalesce(sum(e.duration_ms) filter (where e.kind='original_close'),0)::bigint,max(e.created_at)
    from public.package_events e where e.assignment_id=p_assignment_id group by e.student_id,e.round;
end;
$$;
revoke all on function public.save_package_progress(uuid,jsonb,jsonb,boolean),public.package_event_summary(uuid) from public,anon;
grant execute on function public.save_package_progress(uuid,jsonb,jsonb,boolean),public.package_event_summary(uuid) to authenticated;

-- 6. The prebuilt Dog Detectives package.
insert into public.reading_exercises(preset_key,content) values
('dogs-package', '{"title": "Dog Detectives · Practice Package", "passage": "Dogs have been human companions for thousands of years, developing into hundreds of distinct breeds designed for specific jobs. Working breeds like the German Shepherd are famous for being exceptionally attentive. They stay focused on their surroundings, watching their owners closely for commands. Other dogs, like the energetic Jack Russell Terrier, can bring utter chaos into a quiet home if they do not get enough daily exercise to burn off their boundless energy.\n\nWhen observing different breeds, paying attention to a dog''s posture is essential. A broad-chested English Mastiff stands tall to signal confidence, whereas a frightened chihuahua might lower its body when scared. If an unfamiliar animal enters a guard dog''s territory, the dog might adopt a ferocious stance to warn the intruder away. However, well-trained dogs learn to yield to their handlers, stepping back and yielding control whenever given a command.\n\nThroughout history, humans have formed deep emotional bonds with their pets. A man might fondly look back on his boyhood, remembering the loyal Golden Retriever that followed him on every childhood adventure. Yet, dogs also experience powerful emotions. During loud thunderstorms or firework displays, a panicked hound might sprint frantically across the yard looking for shelter, while a hysterical lapdog might bark uncontrollably until comforted by its owner.\n\nResponsibility is crucial when caring for any breed. Leaving a dog trapped inside a hot car on a summer day is pure torture for the animal and can cause severe harm. In fact, doing so is illegal in many places, carrying heavy fines or criminal charges. Understanding each breed''s unique traits helps ensure every dog lives a safe, healthy, and happy life alongside its human family.", "strategy": "scramble", "mode": "type", "targetWords": [], "vocabulary": {"chaos": {"synonym": "disorder", "definition": "A state of complete confusion or disorder."}, "illegal": {"synonym": "unlawful", "definition": "Not allowed by law."}, "torture": {"synonym": "agony", "definition": "Severe physical or mental suffering."}, "posture": {"synonym": "stance", "definition": "The position in which a body is held."}, "hysterical": {"synonym": "uncontrollable", "definition": "So overwhelmed by emotion that it is hard to stay calm."}, "attentive": {"synonym": "watchful", "definition": "Paying close attention to what is happening."}, "boyhood": {"synonym": "childhood", "definition": "The time in a boy''s life before he becomes an adult."}, "panicked": {"synonym": "terrified", "definition": "Suddenly filled with fear and unable to think calmly."}, "ferocious": {"synonym": "fierce", "definition": "Very fierce or threatening."}, "yield": {"synonym": "surrender", "definition": "To give way or let someone else take control."}}, "sourceTitle": "Dog Detectives", "sourcePassage": "Dogs have been human companions for thousands of years, developing into hundreds of distinct breeds designed for specific jobs. Working breeds like the German Shepherd are famous for being exceptionally attentive. They stay focused on their surroundings, watching their owners closely for commands. Other dogs, like the energetic Jack Russell Terrier, can bring utter chaos into a quiet home if they do not get enough daily exercise to burn off their boundless energy.\n\nWhen observing different breeds, paying attention to a dog''s posture is essential. A broad-chested English Mastiff stands tall to signal confidence, whereas a frightened chihuahua might lower its body when scared. If an unfamiliar animal enters a guard dog''s territory, the dog might adopt a ferocious stance to warn the intruder away. However, well-trained dogs learn to yield to their handlers, stepping back and yielding control whenever given a command.\n\nThroughout history, humans have formed deep emotional bonds with their pets. A man might fondly look back on his boyhood, remembering the loyal Golden Retriever that followed him on every childhood adventure. Yet, dogs also experience powerful emotions. During loud thunderstorms or firework displays, a panicked hound might sprint frantically across the yard looking for shelter, while a hysterical lapdog might bark uncontrollably until comforted by its owner.\n\nResponsibility is crucial when caring for any breed. Leaving a dog trapped inside a hot car on a summer day is pure torture for the animal and can cause severe harm. In fact, doing so is illegal in many places, carrying heavy fines or criminal charges. Understanding each breed''s unique traits helps ensure every dog lives a safe, healthy, and happy life alongside its human family.", "package": {"discussion": ["What is the main idea of this passage? What does the author want readers to understand about dogs?", "Why do you think people developed breeds for specific jobs? Which job from the passage would you want a dog to do?", "How can a dog''s posture show how it feels? Find an example in the text.", "The author calls leaving a dog in a hot car “torture.” Why is that word a strong choice? Do you agree that it should be illegal?", "Which detail surprised you or was new to you? Why?"], "strategies": [{"strategy": "scramble", "targetWords": ["chaos", "illegal", "torture", "posture", "hysterical", "attentive", "boyhood", "panicked", "ferocious", "yield"], "challenges": [{"index": 60, "word": "attentive", "effect": "scramble", "shown": "ntaittvee"}, {"index": 108, "word": "chaos", "effect": "scramble", "shown": "csoha"}, {"index": 164, "word": "posture", "effect": "scramble", "shown": "pusoetr"}, {"index": 236, "word": "ferocious", "effect": "scramble", "shown": "eooicurfs"}, {"index": 260, "word": "yield", "effect": "scramble", "shown": "ilyed"}, {"index": 324, "word": "boyhood", "effect": "scramble", "shown": "byooohd"}, {"index": 376, "word": "panicked", "effect": "scramble", "shown": "aipkncde"}, {"index": 402, "word": "hysterical", "effect": "scramble", "shown": "stheilayrc"}, {"index": 466, "word": "torture", "effect": "scramble", "shown": "terrout"}, {"index": 494, "word": "illegal", "effect": "scramble", "shown": "geialll"}]}, {"strategy": "synonym", "synonymMode": "clue", "targetWords": ["chaos", "illegal", "torture", "posture", "hysterical", "attentive", "boyhood", "panicked", "ferocious", "yield"], "challenges": [{"index": 60, "word": "attentive", "effect": "synonym", "shown": "watchful"}, {"index": 108, "word": "chaos", "effect": "synonym", "shown": "disorder"}, {"index": 164, "word": "posture", "effect": "synonym", "shown": "stance"}, {"index": 236, "word": "ferocious", "effect": "synonym", "shown": "fierce"}, {"index": 260, "word": "yield", "effect": "synonym", "shown": "surrender"}, {"index": 324, "word": "boyhood", "effect": "synonym", "shown": "childhood"}, {"index": 376, "word": "panicked", "effect": "synonym", "shown": "terrified"}, {"index": 402, "word": "hysterical", "effect": "synonym", "shown": "uncontrollable"}, {"index": 466, "word": "torture", "effect": "synonym", "shown": "agony"}, {"index": 494, "word": "illegal", "effect": "synonym", "shown": "unlawful"}]}, {"strategy": "missing", "targetWords": ["chaos", "illegal", "torture", "posture", "hysterical", "attentive", "boyhood", "panicked", "ferocious", "yield"], "challenges": [{"index": 60, "word": "attentive", "effect": "missing", "shown": "_________"}, {"index": 108, "word": "chaos", "effect": "missing", "shown": "_____"}, {"index": 164, "word": "posture", "effect": "missing", "shown": "_______"}, {"index": 236, "word": "ferocious", "effect": "missing", "shown": "_________"}, {"index": 260, "word": "yield", "effect": "missing", "shown": "_____"}, {"index": 324, "word": "boyhood", "effect": "missing", "shown": "_______"}, {"index": 376, "word": "panicked", "effect": "missing", "shown": "________"}, {"index": 402, "word": "hysterical", "effect": "missing", "shown": "__________"}, {"index": 466, "word": "torture", "effect": "missing", "shown": "_______"}, {"index": 494, "word": "illegal", "effect": "missing", "shown": "_______"}]}]}, "challenges": [{"index": 60, "word": "attentive", "effect": "scramble", "shown": "ntaittvee"}, {"index": 108, "word": "chaos", "effect": "scramble", "shown": "csoha"}, {"index": 164, "word": "posture", "effect": "scramble", "shown": "pusoetr"}, {"index": 236, "word": "ferocious", "effect": "scramble", "shown": "eooicurfs"}, {"index": 260, "word": "yield", "effect": "scramble", "shown": "ilyed"}, {"index": 324, "word": "boyhood", "effect": "scramble", "shown": "byooohd"}, {"index": 376, "word": "panicked", "effect": "scramble", "shown": "aipkncde"}, {"index": 402, "word": "hysterical", "effect": "scramble", "shown": "stheilayrc"}, {"index": 466, "word": "torture", "effect": "scramble", "shown": "terrout"}, {"index": 494, "word": "illegal", "effect": "scramble", "shown": "geialll"}]}'::jsonb)
on conflict (preset_key) do update set content=excluded.content,updated_at=now();
