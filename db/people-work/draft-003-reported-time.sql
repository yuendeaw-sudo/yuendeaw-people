-- DRAFT ONLY: reported work time is distinct from planned allocation.
-- Apply after draft-001 and draft-002 in isolated QA only.
begin;
alter table public.work_task_events drop constraint work_task_events_event_type_check;
alter table public.work_task_events add constraint work_task_events_event_type_check
  check (event_type in ('created','assignment','status','schedule','details','plan','time'));
create table public.work_time_entries (
  task_id uuid not null references public.work_tasks(id),
  employee_id uuid not null references public.work_principals(employee_id),
  work_date date not null check (work_date between date '1900-01-01' and date '9998-12-31'),
  reported_minutes integer not null check (reported_minutes between 1 and 1440),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(task_id,employee_id,work_date)
);
-- A time record is historical evidence; removing a current assignment does not delete it.
create index work_time_entries_employee_date_idx on public.work_time_entries(employee_id,work_date);
alter table public.work_time_entries enable row level security;
revoke all on public.work_time_entries from public,anon,authenticated;
grant select on public.work_time_entries to authenticated;
create policy work_time_entries_read on public.work_time_entries for select to authenticated
  using (public.work_can_read_task(task_id) and exists (
    select 1 from public.work_tasks t where t.id=work_time_entries.task_id and
    (public.work_can_manage(t.project_id) or work_time_entries.employee_id=public.work_actor())
  ));
-- Actor is always server-derived. Managers cannot report another employee's hours.
-- This records self-reported time, not attendance or approved/payroll time.
create function public.work_set_reported_time(p_task uuid,p_date date,p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor();
  t public.work_tasks%rowtype;
  old_minutes integer;
  other_minutes bigint;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found or not public.work_is_member(t.project_id) or
    not exists(select 1 from public.work_task_assignments a where a.task_id=p_task and a.employee_id=actor) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if t.status not in ('in_progress','review','revision','blocked') then
    raise exception 'Work time cannot be changed in this status' using errcode='22023';
  end if;
  if p_date is null or p_date not between date '1900-01-01' and (current_timestamp at time zone 'Asia/Bangkok')::date
    or p_minutes is null or p_minutes not between 0 and 1440 then
    raise exception 'Invalid reported time' using errcode='22023';
  end if;
  -- Lock the employee across different task rows to serialize the daily total.
  -- All time writes go through this RPC; no authenticated table mutation.
  perform 1 from public.work_principals where employee_id=actor for update;
  if public.work_actor() is distinct from actor then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select reported_minutes into old_minutes from public.work_time_entries
    where task_id=p_task and employee_id=actor and work_date=p_date;
  if coalesce(old_minutes,0)=p_minutes then return; end if;
  select coalesce(sum(reported_minutes),0) into other_minutes from public.work_time_entries
    where employee_id=actor and work_date=p_date and task_id<>p_task;
  if other_minutes+p_minutes>1440 then
    raise exception 'Reported daily total exceeds 24 hours' using errcode='22023';
  end if;
  if p_minutes=0 then
    delete from public.work_time_entries where task_id=p_task and employee_id=actor and work_date=p_date;
  else
    insert into public.work_time_entries(task_id,employee_id,work_date,reported_minutes)
      values(p_task,actor,p_date,p_minutes)
      on conflict(task_id,employee_id,work_date) do update
        set reported_minutes=excluded.reported_minutes,updated_at=now();
  end if;
  update public.work_tasks set updated_at=now() where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'time',
      jsonb_build_object('employee_id',actor,'date',p_date,'reported_minutes',coalesce(old_minutes,0)),
      jsonb_build_object('employee_id',actor,'date',p_date,'reported_minutes',p_minutes));
end $$;
revoke all on function public.work_set_reported_time(uuid,date,integer) from public,anon,authenticated;
grant execute on function public.work_set_reported_time(uuid,date,integer) to authenticated;
commit;
