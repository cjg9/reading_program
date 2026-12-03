-- Practice studio: two new games (missing punctuation, missing consonant blends),
-- teacher-picked word and sentence positions, optional vocabulary fields, an
-- automatic puzzle-word count, the synonym "produce" mode, and accepted
-- alternative answers. Existing rows stay valid; saved manifests are unchanged.
create or replace function app_private.valid_exercise_content(c jsonb) returns boolean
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

-- An answer is correct when it equals the challenge word or one of its accepted alternatives.
create or replace function public.save_exercise_progress(p_assignment_id uuid,p_progress jsonb,p_complete boolean default false)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare assignment public.exercise_assignments; item record; hint jsonb; completed timestamptz; all_correct boolean;
begin
  select * into assignment from public.exercise_assignments where id=p_assignment_id and archived_at is null for share;
  if not found then raise exception 'Assignment unavailable.'; end if;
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
      or (jsonb_typeof(c->'accepted')='array' and (c->'accepted') ? coalesce(p_progress->'answers'->>(c->>'index'),''))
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
