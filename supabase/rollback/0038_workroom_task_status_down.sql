-- Rollback for 0038_workroom_task_status.sql (plan: SCHEMA.md 8.1 · M4).
-- Brings back the 0027 status set so the pre-0038 web code keeps working.
-- One atomic transaction. After it runs:
--   notify pgrst, 'reload schema';
--   select public.work_schema_version();  -- must now fail: the function is gone (web reads the old set)
--   delete from supabase_migrations.schema_migrations where version = '0038';  -- only if 0038 was recorded there
--   (docs/migrations.md "ตารางบันทึกในฐาน"): the registry must not say 0038 is still in place.
--
-- What is folded and how it comes back:
--   todo → ready · waiting → in_progress · changes_requested → revision · cancelled → done
--   an open task with the flag → blocked (reason, time and person kept in the backup)
--   done that was approved before 0038 and not moved since → approved
--   every task's value before the rollback goes to work_rollback_0038_status first;
--   running 0038 again restores it for tasks nobody moved in between (the current value wins).
-- Kept on purpose: work_status_migration_0038, work_rollback_0038_status (evidence, owner read only).
--   Their append-only trigger goes with the others (SCHEMA 8.1): the tables stay, but between this
--   rollback and the next 0038 run only the app roles are stopped by RLS and grants; the SQL editor
--   can change them. This is what lets QA seed rows be removed after a rollback (their FK to work_tasks).
-- Events written after 0038 with new types stay; the old event check returns as NOT VALID,
-- so only new rows must use the 7 old types.
begin;

create temporary table work_0038_down_plan on commit drop as
with last_evidence as (
  select distinct on (m.task_id) m.task_id,m.old_status,m.new_status,m.converted_at
  from public.work_status_migration_0038 m order by m.task_id,m.id desc
)
select t.id,t.status,t.is_blocked,t.blocked_reason,t.blocked_at,t.blocked_by,
  case
    when t.is_blocked and t.status not in ('done','cancelled') then 'blocked'
    when t.status='todo' then 'ready'
    when t.status='waiting' then 'in_progress'
    when t.status='changes_requested' then 'revision'
    when t.status='cancelled' then 'done'
    when t.status='done' and e.old_status='approved' and e.new_status='done' and not exists(
      select 1 from public.work_task_events ev where ev.task_id=t.id and ev.event_type='status' and ev.created_at>e.converted_at)
      then 'approved'
    else t.status end as legacy_status
from public.work_tasks t left join last_evidence e on e.task_id=t.id;

insert into public.work_rollback_0038_status(task_id,status_before_rollback,status_after_rollback,is_blocked,blocked_reason,blocked_at,blocked_by)
  select id,status,legacy_status,is_blocked,blocked_reason,blocked_at,blocked_by from work_0038_down_plan order by id;

alter table public.work_tasks drop constraint if exists work_tasks_blocked_open_check;
alter table public.work_tasks drop constraint if exists work_tasks_blocked_check;
alter table public.work_tasks drop constraint if exists work_tasks_status_check;
update public.work_tasks t set status=p.legacy_status from work_0038_down_plan p where p.id=t.id and t.status<>p.legacy_status;
alter table public.work_tasks add constraint work_tasks_status_check
  check (status in ('backlog','ready','in_progress','review','revision','approved','done','blocked'));

alter table public.work_task_events drop constraint if exists work_task_events_event_type_check;
alter table public.work_task_events add constraint work_task_events_event_type_check
  check (event_type in ('created','assignment','status','schedule','details','plan','time')) not valid;

-- The 0027 bodies, unchanged (names, parameters and grants never changed in 0038).

create or replace function public.work_assign_task(p_task uuid,p_employee uuid,p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if t.status in ('approved','done') then raise exception 'Closed Work allocation cannot be changed' using errcode='22023'; end if;
  if not exists(select 1 from public.work_project_members m join public.work_principals p using(employee_id)
    join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    join public.app_users u on u.id=p.user_id
    where m.project_id=t.project_id and m.employee_id=p_employee and p.enabled and e.status='active' and u.is_active is true) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select allocation_minutes into old_minutes from public.work_task_assignments where task_id=p_task and employee_id=p_employee;
  insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes)
    values(p_task,t.project_id,p_employee,p_minutes)
    on conflict(task_id,employee_id) do update set allocation_minutes=excluded.allocation_minutes;
  update public.work_tasks set updated_at=now(),self_editable=false where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'assignment',
      case when old_minutes is null then null else jsonb_build_object('employee_id',p_employee,'allocation_minutes',old_minutes) end,
      jsonb_build_object('employee_id',p_employee,'allocation_minutes',p_minutes));
end $$;

create or replace function public.work_set_task_status(p_task uuid,p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; manager boolean;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  manager := public.work_can_manage(t.project_id);
  -- Approval and completion require PM/owner; employees advance their own work to review.
  if not coalesce(case t.status
    when 'backlog' then p_status in ('ready','blocked')
    when 'ready' then p_status in ('in_progress','blocked')
    when 'in_progress' then p_status in ('review','blocked')
    when 'review' then manager and p_status in ('revision','approved')
    when 'revision' then p_status in ('in_progress','blocked')
    when 'approved' then manager and p_status in ('done','revision')
    when 'blocked' then p_status in ('ready','in_progress')
    else false end,false) then
    raise exception 'Invalid Work status transition' using errcode='22023';
  end if;
  update public.work_tasks set status=p_status,updated_at=now(),self_editable=self_editable and p_status in ('backlog','ready') where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'status',jsonb_build_object('status',t.status),jsonb_build_object('status',p_status));
end $$;

create or replace function public.work_edit_own_task(p_task uuid,p_title text,p_minutes integer,p_start timestamptz,p_due timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found or t.created_by<>actor or not t.self_editable or t.status not in ('backlog','ready')
     or not public.work_is_member(t.project_id)
     or (select count(*) from public.work_task_assignments where task_id=p_task)<>1 then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select allocation_minutes into old_minutes from public.work_task_assignments where task_id=p_task and employee_id=actor;
  if not found then raise exception 'Work access denied' using errcode='42501'; end if;
  update public.work_tasks set title=btrim(p_title),estimate_minutes=p_minutes,start_at=p_start,due_at=p_due,updated_at=now() where id=p_task;
  update public.work_task_assignments set allocation_minutes=p_minutes where task_id=p_task and employee_id=actor;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'details',
      jsonb_build_object('title',t.title,'estimate_minutes',t.estimate_minutes,'start_at',t.start_at,'due_at',t.due_at),
      jsonb_build_object('title',btrim(p_title),'estimate_minutes',p_minutes,'start_at',p_start,'due_at',p_due));
  if old_minutes is distinct from p_minutes then
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
      values(p_task,auth.uid(),actor,'assignment',jsonb_build_object('employee_id',actor,'allocation_minutes',old_minutes),
        jsonb_build_object('employee_id',actor,'allocation_minutes',p_minutes));
  end if;
end $$;

create or replace function public.work_unassign_task(p_task uuid,p_employee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if t.status in ('approved','done') then raise exception 'Closed Work allocation cannot be changed' using errcode='22023'; end if;
  delete from public.work_task_assignments where task_id=p_task and employee_id=p_employee returning allocation_minutes into old_minutes;
  if not found then raise exception 'Work assignment not found' using errcode='22023'; end if;
  update public.work_tasks set updated_at=now(),self_editable=false where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'assignment',jsonb_build_object('employee_id',p_employee,'allocation_minutes',old_minutes),
      jsonb_build_object('employee_id',p_employee,'removed',true));
end $$;

create or replace function public.work_set_assignment_day(p_task uuid,p_employee uuid,p_date date,p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor();
  t public.work_tasks%rowtype;
  a public.work_task_assignments%rowtype;
  manager boolean;
  old_minutes integer;
  other_minutes bigint;
begin
  -- Same parent lock as assign, unassign, self-edit, reschedule and status RPCs.
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  manager := public.work_can_manage(t.project_id);
  if not manager and (p_employee is distinct from actor or t.created_by<>actor or not t.self_editable
    or t.status not in ('backlog','ready') or not public.work_is_member(t.project_id)
    or (select count(*) from public.work_task_assignments where task_id=p_task)<>1) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if t.status in ('approved','done') then raise exception 'Closed Work plan cannot be changed' using errcode='22023'; end if;
  select * into a from public.work_task_assignments where task_id=p_task and employee_id=p_employee for update;
  if not found then raise exception 'Work assignment not found' using errcode='22023'; end if;
  if p_date is null or p_date not between date '1900-01-01' and date '9998-12-31'
    or p_minutes is null or p_minutes not between 0 and 100800 then
    raise exception 'Invalid Work plan' using errcode='22023';
  end if;
  select planned_minutes into old_minutes from public.work_assignment_days
    where task_id=p_task and employee_id=p_employee and work_date=p_date;
  if coalesce(old_minutes,0)=p_minutes then return; end if;
  -- A manager can reduce/clear existing work for an unavailable assignee, never add more.
  if p_minutes>coalesce(old_minutes,0) and not exists(
    select 1 from public.work_project_members m join public.work_principals p using(employee_id)
    join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    join public.app_users u on u.id=p.user_id
    where m.project_id=t.project_id and m.employee_id=p_employee
      and p.enabled and e.status='active' and u.is_active is true
  ) then raise exception 'Work access denied' using errcode='42501'; end if;
  select coalesce(sum(planned_minutes),0) into other_minutes from public.work_assignment_days
    where task_id=p_task and employee_id=p_employee and work_date<>p_date;
  if other_minutes+p_minutes>a.allocation_minutes then
    raise exception 'Plan exceeds assignment allocation' using errcode='22023';
  end if;
  if p_minutes=0 then
    delete from public.work_assignment_days where task_id=p_task and employee_id=p_employee and work_date=p_date;
  else
    insert into public.work_assignment_days(task_id,employee_id,work_date,planned_minutes)
      values(p_task,p_employee,p_date,p_minutes)
      on conflict(task_id,employee_id,work_date) do update set planned_minutes=excluded.planned_minutes;
  end if;
  update public.work_tasks set updated_at=now(),self_editable=self_editable and not manager where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'plan',
      jsonb_build_object('employee_id',p_employee,'date',p_date,'planned_minutes',coalesce(old_minutes,0)),
      jsonb_build_object('employee_id',p_employee,'date',p_date,'planned_minutes',p_minutes));
end $$;

create or replace function public.work_set_reported_time(p_task uuid,p_date date,p_minutes integer) returns void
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

create or replace function public.work_project_snapshot(p_project uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with scope as materialized (
    select p.id,p.name,public.work_actor() as actor,public.work_can_manage(p.id) as manager
    from public.work_projects p
    where p.id=p_project and public.work_actor() is not null
      and (public.work_can_manage(p.id) or public.work_is_member(p.id))
  ), tasks as materialized (
    select t.id,t.project_id,t.title,t.status,t.estimate_minutes,t.start_at,t.due_at,t.updated_at,t.created_by,t.self_editable
    from public.work_tasks t join scope s on s.id=t.project_id
  ), assignments as materialized (
    select a.task_id,a.employee_id,a.allocation_minutes
    from public.work_task_assignments a join tasks t on t.id=a.task_id
  ), days as materialized (
    select d.task_id,d.employee_id,d.work_date,d.planned_minutes
    from public.work_assignment_days d join assignments a using(task_id,employee_id)
  ), reported as materialized (
    select d.task_id,d.employee_id,d.work_date,d.reported_minutes
    from public.work_time_entries d join tasks t on t.id=d.task_id
  ), members as materialized (
    select m.employee_id from public.work_project_members m join scope s on s.id=m.project_id
  ), roster as materialized (
    select r.employee_id,r.label,r.assignable from scope s
      cross join lateral public.work_project_roster(s.id) r
  )
  select case when (select count(*) from tasks)+(select count(*) from assignments)+
    (select count(*) from days)+(select count(*) from reported)+(select count(*) from members)+(select count(*) from roster)>20000
    then null else jsonb_build_object(
      'complete',true,'actorId',s.actor,'mode',case when s.manager then 'manager' else 'employee' end,
      'projects',jsonb_build_array(jsonb_build_object('id',s.id,'name',s.name)),
      'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from tasks t),'[]'::jsonb),
      'assignments',coalesce((select jsonb_agg(to_jsonb(a) order by a.task_id,a.employee_id) from assignments a),'[]'::jsonb),
      'days',coalesce((select jsonb_agg(to_jsonb(d) order by d.task_id,d.employee_id,d.work_date) from days d),'[]'::jsonb),
      'reported',coalesce((select jsonb_agg(to_jsonb(d) order by d.task_id,d.employee_id,d.work_date) from reported d),'[]'::jsonb),
      'memberIds',coalesce((select jsonb_agg(m.employee_id order by m.employee_id) from members m),'[]'::jsonb),
      'roster',coalesce((select jsonb_agg(to_jsonb(r) order by r.employee_id) from roster r),'[]'::jsonb)
    ) end from scope s
$$;

drop function if exists public.work_set_blocked(uuid,boolean,text);
drop function if exists public.work_schema_version();
do $$
declare tbl text;
begin
  foreach tbl in array array['work_task_events','work_membership_events','work_enrollment_events',
    'work_project_creation_events','work_capacity_schedule_events','work_status_migration_0038','work_rollback_0038_status'] loop
    execute format('drop trigger if exists work_events_append_only on public.%I',tbl);
    execute format('drop trigger if exists work_events_no_truncate on public.%I',tbl);
  end loop;
end $$;
drop function if exists public.work_events_append_only();

alter table public.work_tasks drop column blocked_by,drop column blocked_at,drop column blocked_reason,drop column is_blocked;

commit;
