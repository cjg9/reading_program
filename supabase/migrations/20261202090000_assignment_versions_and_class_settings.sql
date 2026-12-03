-- Assignment versions and class settings.
-- 1. Assigning a practice that a class already has in an older version no longer
--    reports success while keeping the old snapshot: it raises "older_version",
--    and the teacher can replace it (the old assignment is unassigned, keeping its work).
-- 2. Teachers can restore an unassigned practice, with its saved student work.
-- 3. Teachers can rename and delete their own classes.

drop function public.assign_reading_exercise(bigint,uuid,uuid);
create function public.assign_reading_exercise(p_class_id bigint,p_exercise_id uuid,p_narration_id uuid default null,p_replace boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_content jsonb; v_existing jsonb; result uuid;
begin
  if not exists(select 1 from public.classes c join public.profiles p on p.id=c.teacher_id where c.id=p_class_id and c.teacher_id=auth.uid() and p.account_type='teacher') then raise exception 'Class unavailable.'; end if;
  select content into v_content from public.reading_exercises where id=p_exercise_id and teacher_id=auth.uid() for share;
  if not found then raise exception 'Exercise unavailable.'; end if;
  if not exists(select 1 from public.narration_publications n join public.narration_cache c on c.cache_key=n.cache_key
    where n.id=p_narration_id and n.exercise_id=p_exercise_id and n.content=v_content and c.status='ready' and c.object_path is not null)
    then raise exception 'Prepare the complete narration before publishing this exercise.'; end if;
  select id,content into result,v_existing from public.exercise_assignments
    where class_id=p_class_id and exercise_id=p_exercise_id and archived_at is null for update;
  if found then
    if v_existing=v_content then
      -- Backfill an unchanged older assignment without replacing any student work.
      update public.exercise_assignments set narration_id=p_narration_id where id=result and narration_id is null;
      return result;
    end if;
    if not p_replace then
      raise exception 'An older version of this practice is already assigned to this class.' using hint='older_version';
    end if;
    -- Assignment snapshots stay immutable: the old version is unassigned (its work is kept) and a new one is created.
    update public.exercise_assignments set archived_at=now() where id=result;
  end if;
  insert into public.exercise_assignments(class_id,teacher_id,exercise_id,content,narration_id)
    values(p_class_id,auth.uid(),p_exercise_id,v_content,p_narration_id) returning id into result;
  return result;
end $$;
revoke all on function public.assign_reading_exercise(bigint,uuid,uuid,boolean) from public,anon;
grant execute on function public.assign_reading_exercise(bigint,uuid,uuid,boolean) to authenticated;

create function public.restore_reading_assignment(p_assignment_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare a public.exercise_assignments;
begin
  select * into a from public.exercise_assignments where id=p_assignment_id and teacher_id=auth.uid() for update;
  if not found then raise exception 'Assignment unavailable.'; end if;
  if a.archived_at is null then return; end if;
  if a.exercise_id is not null and exists(select 1 from public.exercise_assignments
    where class_id=a.class_id and exercise_id=a.exercise_id and archived_at is null) then
    raise exception 'Another version of this practice is assigned to this class. Unassign it first.' using hint='active_version';
  end if;
  update public.exercise_assignments set archived_at=null where id=p_assignment_id;
end $$;
revoke all on function public.restore_reading_assignment(uuid) from public,anon;
grant execute on function public.restore_reading_assignment(uuid) to authenticated;

-- The existing update policy already limits rows to the owning teacher; the name check constraint still applies.
grant update (name) on table public.classes to authenticated;
grant delete on table public.classes to authenticated;
create policy classes_delete_teacher_owned
  on public.classes
  for delete
  to authenticated
  using (
    (select auth.uid()) = teacher_id
    and exists (
      select 1
      from public.profiles
      where profiles.id = (select auth.uid())
        and profiles.account_type = 'teacher'
    )
  );
