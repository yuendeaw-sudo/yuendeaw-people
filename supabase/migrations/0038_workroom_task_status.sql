-- Workroom P1-01 · task status set of 8 values, the "ติดปัญหา" flag, append-only audit logs.
-- Plan: Shared/Yuendeaw-Workroom-20270102/plan/SCHEMA.md 3.2, 3.3, 4, 6, 7, 7.1 (B1), 8.1 (M4).
-- Needs 0027. 0036/0037 are not required. One atomic transaction: a second run without the
-- rollback stops at step 1 (columns exist) and changes nothing.
-- Rehearsed on people-qa only (PR #83). The real database needs the owner's approval.
-- After it runs on any database (N4):
--   notify pgrst, 'reload schema';
--   select public.work_schema_version();  -- must return 1 before the run counts as done
-- Rollback: supabase/rollback/0038_workroom_task_status_down.sql
begin;

-- ---------------------------------------------------------------------------
-- 1. Flag columns (SCHEMA 4). The flag is not a status: the status stays as it was.
--    blocked_by is empty only for rows this conversion flags without a "blocked" status
--    event (no person is known); a row with that history keeps the person who moved it.
alter table public.work_tasks
  add column is_blocked boolean not null default false,
  add column blocked_reason text,
  add column blocked_at timestamptz,
  add column blocked_by uuid references public.work_principals(employee_id);

-- ---------------------------------------------------------------------------
-- 2. Evidence of the conversion (SCHEMA 3.2) and the rollback backup (SCHEMA 8.1).
--    Both survive a rollback, so a second run of this file can bring back what the
--    rollback had to fold into the old set. Work owner reads (same check as the 0027 logs:
--    a NULL project matches no PM row), nobody writes.
create table if not exists public.work_status_migration_0038 (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.work_tasks(id),
  old_status text not null,
  new_status text not null,
  is_blocked boolean not null,
  -- map: fixed table · event/fallback: old "blocked" (L4) · rollback_backup: restored after a rollback
  source text not null check (source in ('map','event','fallback','rollback_backup')),
  converted_at timestamptz not null default now()
);
create index if not exists work_status_migration_0038_task_idx on public.work_status_migration_0038(task_id,id);
create table if not exists public.work_rollback_0038_status (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.work_tasks(id),
  status_before_rollback text not null,
  status_after_rollback text not null,
  is_blocked boolean not null,
  blocked_reason text,
  blocked_at timestamptz,
  blocked_by uuid,
  rolled_back_at timestamptz not null default now()
);
create index if not exists work_rollback_0038_status_task_idx on public.work_rollback_0038_status(task_id,id);
alter table public.work_status_migration_0038 enable row level security;
alter table public.work_rollback_0038_status enable row level security;
revoke all on public.work_status_migration_0038,public.work_rollback_0038_status from public,anon,authenticated;
grant select on public.work_status_migration_0038,public.work_rollback_0038_status to authenticated;
drop policy if exists work_status_migration_0038_read on public.work_status_migration_0038;
create policy work_status_migration_0038_read on public.work_status_migration_0038 for select to authenticated
  using (public.work_can_manage(null::uuid));
drop policy if exists work_rollback_0038_status_read on public.work_rollback_0038_status;
create policy work_rollback_0038_status_read on public.work_rollback_0038_status for select to authenticated
  using (public.work_can_manage(null::uuid));

-- ---------------------------------------------------------------------------
-- 3. Convert every task (SCHEMA 3.2). No task event is written: nobody did this.
--    ready → todo · revision → changes_requested · approved → done · same name → same value
--    blocked → the status before it + is_blocked (L4): the latest "status" event whose
--    new status is blocked, its old status mapped through the same table; none or a
--    value outside the open statuses → todo (source = fallback, counted in the report).
--    After a rollback: a task whose status is still what the rollback wrote (no status
--    event since) gets its Workroom status and flag back from the backup (current value wins).
create temporary table work_0038_plan on commit drop as
with backup as (
  select distinct on (b.task_id) b.task_id,b.status_before_rollback,b.status_after_rollback,b.is_blocked,
    b.blocked_reason,b.blocked_at,b.blocked_by,b.rolled_back_at
  from public.work_rollback_0038_status b order by b.task_id,b.id desc
), prior as (
  select distinct on (e.task_id) e.task_id,e.old_value->>'status' as before,e.created_at,e.actor_employee_id
  from public.work_task_events e
  where e.event_type='status' and e.new_value->>'status'='blocked'
  order by e.task_id,e.id desc
), base as (
  select t.id,t.status,b.task_id is not null and t.status=b.status_after_rollback and not exists(
      select 1 from public.work_task_events e where e.task_id=t.id and e.event_type='status' and e.created_at>b.rolled_back_at) as from_backup,
    b.status_before_rollback,b.is_blocked as backup_blocked,b.blocked_reason as backup_reason,b.blocked_at as backup_at,b.blocked_by as backup_by,
    case p.before when 'backlog' then 'backlog' when 'ready' then 'todo' when 'todo' then 'todo'
      when 'in_progress' then 'in_progress' when 'waiting' then 'waiting' when 'review' then 'review'
      when 'revision' then 'changes_requested' when 'changes_requested' then 'changes_requested' end as prior_status,
    p.created_at as prior_at,p.actor_employee_id as prior_by
  from public.work_tasks t left join backup b on b.task_id=t.id left join prior p on p.task_id=t.id
)
select id,status as old_status,
  case when from_backup then status_before_rollback
    when status='ready' then 'todo' when status='revision' then 'changes_requested' when status='approved' then 'done'
    when status='blocked' then coalesce(prior_status,'todo') else status end as new_status,
  case when from_backup then backup_blocked else status='blocked' end as is_blocked,
  case when from_backup then 'rollback_backup' when status<>'blocked' then 'map'
    when prior_status is not null then 'event' else 'fallback' end as source,
  case when from_backup and backup_blocked then backup_reason
    when not from_backup and status='blocked' then 'ติดปัญหา (ย้ายมาจากสถานะเดิม)' end as blocked_reason,
  case when from_backup and backup_blocked then backup_at
    when not from_backup and status='blocked' then coalesce(prior_at,now()) end as blocked_at,
  case when from_backup and backup_blocked then backup_by
    when not from_backup and status='blocked' then prior_by end as blocked_by
from base;
insert into public.work_status_migration_0038(task_id,old_status,new_status,is_blocked,source)
  select id,old_status,new_status,is_blocked,source from work_0038_plan order by id;
alter table public.work_tasks drop constraint if exists work_tasks_status_check;
-- updated_at stays: a conversion is not activity on the task.
update public.work_tasks t set status=p.new_status,is_blocked=p.is_blocked,
  blocked_reason=p.blocked_reason,blocked_at=p.blocked_at,blocked_by=p.blocked_by
from work_0038_plan p where p.id=t.id;
alter table public.work_tasks add constraint work_tasks_status_check
  check (status in ('backlog','todo','in_progress','waiting','review','changes_requested','done','cancelled'));
-- A flag always has a reason and a time; an unflagged task keeps no leftovers.
alter table public.work_tasks add constraint work_tasks_blocked_check check (
  (not is_blocked and blocked_reason is null and blocked_at is null and blocked_by is null)
  or (is_blocked and char_length(btrim(blocked_reason,E' \t\r\n')) between 1 and 500 and blocked_at is not null));
-- Finished work is never flagged (SCHEMA 3.1).
alter table public.work_tasks add constraint work_tasks_blocked_open_check
  check (not (is_blocked and status in ('done','cancelled')));

-- ---------------------------------------------------------------------------
-- 4. Event types (SCHEMA 6 · L3). Name read from pg_constraint on people-qa and on
--    production before writing this file: work_task_events_event_type_check.
alter table public.work_task_events drop constraint if exists work_task_events_event_type_check;
alter table public.work_task_events add constraint work_task_events_event_type_check
  check (event_type in ('created','assignment','status','schedule','details','plan','time',
    'blocked','priority','reviewer','review_submitted','review_decided','checklist','link',
    'comment_deleted','archived','restored','stage'));

-- ---------------------------------------------------------------------------
-- 5. Audit logs are append-only (SCHEMA 6 · L1). Stops every app role and an accidental
--    update/delete/truncate in the SQL editor. A table owner or superuser who disables the
--    trigger on purpose is not stopped; changing history needs its own reviewed migration.
create or replace function public.work_events_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Work audit log is append-only' using errcode='42501';
end $$;
revoke all on function public.work_events_append_only() from public,anon,authenticated;
do $$
declare tbl text;
begin
  foreach tbl in array array['work_task_events','work_membership_events','work_enrollment_events',
    'work_project_creation_events','work_capacity_schedule_events','work_status_migration_0038','work_rollback_0038_status'] loop
    execute format('create trigger work_events_append_only before update or delete on public.%I
      for each row execute function public.work_events_append_only()',tbl);
    -- Postgres accepts truncate triggers only for each statement.
    execute format('create trigger work_events_no_truncate before truncate on public.%I
      for each statement execute function public.work_events_append_only()',tbl);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Workroom version for the web code (SCHEMA 7 · M5, N4). Not the migration number:
--    0038 = 1, each later Workroom migration returns the next number. Reads no table.
create or replace function public.work_schema_version() returns integer
language sql stable set search_path = '' as $$ select 1 $$;
revoke all on function public.work_schema_version() from public,anon,authenticated;
grant execute on function public.work_schema_version() to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Status changes (SCHEMA 3.3). The table is the one in lib/work-status.ts
--    (workroomTransitions, PR #82). An employee reaches a task only as its assignee
--    (work_can_read_task) and cannot choose done, changes_requested, cancelled or backlog,
--    nor move work out of done or cancelled. in_progress → done is not offered: work goes
--    through review. Until 0041 (P1-05) the review moves stay here, as in 0027.
--    D6 (SCHEMA 3.3 interim table, 3.5): review → done or changes_requested is refused
--    with 42501 when the actor is an assignee of the task or made its latest move to
--    review. Only the Work owner is exempt (nobody above to check the work).
--    Moving to done or cancelled clears the flag, with its own "blocked" event.
create or replace function public.work_set_task_status(p_task uuid,p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; manager boolean; closing boolean;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  manager := public.work_can_manage(t.project_id);
  if not coalesce(case t.status
    when 'backlog' then p_status in ('todo','in_progress','cancelled')
    when 'todo' then p_status in ('in_progress','backlog','cancelled')
    when 'in_progress' then p_status in ('review','waiting','cancelled')
    when 'waiting' then p_status in ('in_progress','cancelled')
    when 'review' then p_status in ('done','changes_requested','in_progress','cancelled')
    when 'changes_requested' then p_status in ('review','cancelled')
    when 'done' then p_status in ('in_progress')
    when 'cancelled' then p_status in ('backlog')
    else false end,false)
    or (not manager and (t.status in ('done','cancelled') or p_status in ('done','changes_requested','cancelled','backlog'))) then
    raise exception 'Invalid Work status transition' using errcode='22023';
  end if;
  if t.status='review' and p_status in ('done','changes_requested') and not public.work_can_manage(null::uuid) and (
    exists(select 1 from public.work_task_assignments a where a.task_id=p_task and a.employee_id=actor)
    or actor is not distinct from (select e.actor_employee_id from public.work_task_events e
      where e.task_id=p_task and e.event_type='status' and e.new_value->>'status'='review'
      order by e.id desc limit 1)) then
    raise exception 'Work reviewer cannot review own work' using errcode='42501';
  end if;
  closing := p_status in ('done','cancelled');
  update public.work_tasks set status=p_status,updated_at=now(),self_editable=self_editable and p_status in ('backlog','todo'),
    is_blocked=is_blocked and not closing,
    blocked_reason=case when closing then null else blocked_reason end,
    blocked_at=case when closing then null else blocked_at end,
    blocked_by=case when closing then null else blocked_by end
  where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'status',jsonb_build_object('status',t.status),jsonb_build_object('status',p_status));
  if t.is_blocked and closing then
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
      values(p_task,auth.uid(),actor,'blocked',jsonb_build_object('is_blocked',true,'reason',t.blocked_reason),
        jsonb_build_object('is_blocked',false,'reason',null,'cleared_by_status',p_status));
  end if;
end $$;

-- Flag or clear "ติดปัญหา" (SCHEMA 3.1, 4). Assignee or PM/owner. A reason (1–500 characters)
-- is required to flag; sending a new reason on a flagged task replaces it and keeps the
-- original time and person. Not allowed on done or cancelled work. Same value = no change.
create or replace function public.work_set_blocked(p_task uuid,p_blocked boolean,p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype;
  -- spaces, tabs and line breaks around the reason do not count
  reason text := nullif(btrim(coalesce(p_reason,''),E' \t\r\n'),'');
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if not (public.work_can_manage(t.project_id) or exists(select 1 from public.work_task_assignments a
    where a.task_id=p_task and a.employee_id=actor)) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if p_blocked is null or t.status in ('done','cancelled') then
    raise exception 'Work flag cannot be changed in this status' using errcode='22023';
  end if;
  if p_blocked then
    if reason is null or char_length(reason)>500 then raise exception 'A reason is required' using errcode='22023'; end if;
    if t.is_blocked and t.blocked_reason=reason then return; end if;
    update public.work_tasks set is_blocked=true,blocked_reason=reason,
      blocked_at=case when t.is_blocked then t.blocked_at else now() end,
      blocked_by=case when t.is_blocked then t.blocked_by else actor end,updated_at=now()
    where id=p_task;
  else
    if not t.is_blocked then return; end if;
    update public.work_tasks set is_blocked=false,blocked_reason=null,blocked_at=null,blocked_by=null,updated_at=now() where id=p_task;
  end if;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'blocked',jsonb_build_object('is_blocked',t.is_blocked,'reason',t.blocked_reason),
      jsonb_build_object('is_blocked',p_blocked,'reason',case when p_blocked then reason end));
end $$;
revoke all on function public.work_set_blocked(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.work_set_blocked(uuid,boolean,text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. B1 (SCHEMA 7.1): the five other 0027 functions with fixed status values. Same names,
--    parameters and grants; only the status conditions change (marked "0038:"), plus the
--    D6 guard in work_unassign_task (SCHEMA 3.5: no self-removal from work under review).
create or replace function public.work_assign_task(p_task uuid,p_employee uuid,p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  -- 0038: closed = done or cancelled
  if t.status in ('done','cancelled') then raise exception 'Closed Work allocation cannot be changed' using errcode='22023'; end if;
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

-- Self-service edits are limited to a self-created, solely self-assigned task
-- before work starts. PM-managed assignments and reviewed tasks cannot be rewritten.
-- 0038: todo replaces ready; the flag does not matter (it does not change the status).
create or replace function public.work_edit_own_task(p_task uuid,p_title text,p_minutes integer,p_start timestamptz,p_due timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found or t.created_by<>actor or not t.self_editable or t.status not in ('backlog','todo')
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

-- Removing the last allocation intentionally returns work to the unassigned queue.
create or replace function public.work_unassign_task(p_task uuid,p_employee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  -- 0038: closed = done or cancelled (cancelled work keeps who worked on it)
  if t.status in ('done','cancelled') then raise exception 'Closed Work allocation cannot be changed' using errcode='22023'; end if;
  -- 0038 D6 (SNOW re-review N1): a PM on work under review cannot take themselves off it and then
  -- approve it. Withdraw it from review first, or another PM / the Work owner decides. Owner exempt.
  if t.status='review' and p_employee=actor and not public.work_can_manage(null::uuid) then
    raise exception 'Work reviewer cannot leave work under review' using errcode='42501';
  end if;
  delete from public.work_task_assignments where task_id=p_task and employee_id=p_employee returning allocation_minutes into old_minutes;
  if not found then raise exception 'Work assignment not found' using errcode='22023'; end if;
  update public.work_tasks set updated_at=now(),self_editable=false where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'assignment',jsonb_build_object('employee_id',p_employee,'allocation_minutes',old_minutes),
      jsonb_build_object('employee_id',p_employee,'removed',true));
end $$;

-- Day keys are Bangkok calendar dates, not inferred from start/due timestamps.
-- 0 explicitly removes a day, with an audit event. Over-capacity is a UI warning,
-- not a write restriction; only the assignment budget is enforced here.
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
  -- 0038: an employee plans their own task in backlog or todo
  if not manager and (p_employee is distinct from actor or t.created_by<>actor or not t.self_editable
    or t.status not in ('backlog','todo') or not public.work_is_member(t.project_id)
    or (select count(*) from public.work_task_assignments where task_id=p_task)<>1) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  -- 0038: closed = done or cancelled
  if t.status in ('done','cancelled') then raise exception 'Closed Work plan cannot be changed' using errcode='22023'; end if;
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

-- Actor is always server-derived. Managers cannot report another employee's hours.
-- This records self-reported time, not attendance or approved/payroll time.
-- 0038: time goes on started work. A task flagged while still in backlog/todo takes no
-- time (0027 allowed every "blocked" task); the run report counts that group.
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
  if t.status not in ('in_progress','waiting','review','changes_requested') then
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

-- ---------------------------------------------------------------------------
-- 9. The project snapshot sends the flag and its reason (lib/work-project-snapshot.ts reads
--    is_blocked since P1-00). Only the tasks list gains two columns; rows stay under RLS.
create or replace function public.work_project_snapshot(p_project uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with scope as materialized (
    select p.id,p.name,public.work_actor() as actor,public.work_can_manage(p.id) as manager
    from public.work_projects p
    where p.id=p_project and public.work_actor() is not null
      and (public.work_can_manage(p.id) or public.work_is_member(p.id))
  ), tasks as materialized (
    select t.id,t.project_id,t.title,t.status,t.estimate_minutes,t.start_at,t.due_at,t.updated_at,t.created_by,t.self_editable,
      t.is_blocked,t.blocked_reason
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

commit;
