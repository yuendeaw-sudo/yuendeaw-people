-- Workroom P1-02 · task data: optional hours, one primary + collaborators, task number,
-- description, priority, "ต้องตรวจ" (requires_approval), archive.
-- Plan: Shared/Yuendeaw-Workroom-20270102/plan/SCHEMA.md 3.3, 3.4, 3.5, 4, 7, 8.1 · PERMISSION-MATRIX 3.3.
-- Needs 0038. One atomic transaction: a second run without the rollback stops at step 1
-- (columns exist) and changes nothing.
-- Rehearsed on people-qa only (PR for WORKROOM-P1-02). The real database needs the owner's approval.
-- After it runs on any database (N4):
--   notify pgrst, 'reload schema';
--   select public.work_schema_version();  -- must return 2 before the run counts as done
-- Rollback: supabase/rollback/0039_workroom_task_fields_down.sql
-- Not changed on purpose: work_project_week_capacity reads capacity only (no task hours), so empty
-- hours need nothing there. Reads of someone else's assignment rows stay as in 0027 (the
-- work_assignment_read change in PERMISSION-MATRIX 5 needs its own design).
begin;

-- ---------------------------------------------------------------------------
-- 1. Columns (SCHEMA 4). Hours become optional; every existing check stays (1–100800 when set).
alter table public.work_tasks
  alter column estimate_minutes drop not null,
  add column task_no bigint,
  add column description text not null default '' check (char_length(description) <= 4000),
  add column priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  -- D4: new work needs a check unless a PM/owner turns it off (SCHEMA 3.4)
  add column requires_approval boolean not null default true,
  add column approval_waived_by uuid references public.work_principals(employee_id),
  add column archived_at timestamptz,
  add column archived_by uuid references public.work_principals(employee_id);
alter table public.work_task_assignments
  alter column allocation_minutes drop not null,
  add column role text not null default 'primary' check (role in ('primary','collaborator'));

-- ---------------------------------------------------------------------------
-- 2. Evidence of the conversion (SCHEMA 4) and the rollback backups (SCHEMA 8.1).
--    Both survive a rollback so a second run can bring back what the rollback had to fold.
--    Work owner reads, nobody writes (same as 0038).
create table if not exists public.work_assignment_migration_0039 (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.work_tasks(id),
  employee_id uuid not null,
  role text not null check (role in ('primary','collaborator')),
  allocation_minutes_before integer,
  -- single: the only assignee · rule: most minutes, then assigned first · rollback_backup: restored
  source text not null check (source in ('single','rule','rollback_backup')),
  converted_at timestamptz not null default now()
);
create index if not exists work_assignment_migration_0039_task_idx on public.work_assignment_migration_0039(task_id,id);
create table if not exists public.work_rollback_0039_fields (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.work_tasks(id),
  task_no bigint not null,
  description text not null,
  priority text not null,
  requires_approval boolean not null,
  approval_waived_by uuid,
  archived_at timestamptz,
  archived_by uuid,
  estimate_was_null boolean not null,
  estimate_after_rollback integer not null,
  status_before_rollback text not null,
  status_after_rollback text not null,
  is_blocked boolean not null,
  blocked_reason text,
  blocked_at timestamptz,
  blocked_by uuid,
  rolled_back_at timestamptz not null default now()
);
create index if not exists work_rollback_0039_fields_task_idx on public.work_rollback_0039_fields(task_id,id);
create table if not exists public.work_rollback_0039_assignments (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.work_tasks(id),
  employee_id uuid not null,
  role text not null,
  allocation_was_null boolean not null,
  allocation_after_rollback integer not null,
  rolled_back_at timestamptz not null default now()
);
create index if not exists work_rollback_0039_assignments_task_idx on public.work_rollback_0039_assignments(task_id,employee_id,id);
alter table public.work_assignment_migration_0039 enable row level security;
alter table public.work_rollback_0039_fields enable row level security;
alter table public.work_rollback_0039_assignments enable row level security;
revoke all on public.work_assignment_migration_0039,public.work_rollback_0039_fields,public.work_rollback_0039_assignments
  from public,anon,authenticated;
grant select on public.work_assignment_migration_0039,public.work_rollback_0039_fields,public.work_rollback_0039_assignments
  to authenticated;
drop policy if exists work_assignment_migration_0039_read on public.work_assignment_migration_0039;
create policy work_assignment_migration_0039_read on public.work_assignment_migration_0039 for select to authenticated
  using (public.work_can_manage(null::uuid));
drop policy if exists work_rollback_0039_fields_read on public.work_rollback_0039_fields;
create policy work_rollback_0039_fields_read on public.work_rollback_0039_fields for select to authenticated
  using (public.work_can_manage(null::uuid));
drop policy if exists work_rollback_0039_assignments_read on public.work_rollback_0039_assignments;
create policy work_rollback_0039_assignments_read on public.work_rollback_0039_assignments for select to authenticated
  using (public.work_can_manage(null::uuid));

-- ---------------------------------------------------------------------------
-- 3. Task fields. No task event and no updated_at change: nobody did this.
--    First run: every task gets "ต้องตรวจ" (column default) and a number in created_at order.
--    After a rollback: fields come back from the latest backup row of each task (they did not
--    exist in between, so nothing newer can win). A waiver whose person became an assignee in
--    between (and is not the Work owner) comes back as "ต้องตรวจ" (SCHEMA 3.4). Tasks created in
--    between get the next numbers.
create temporary table work_0039_fields_plan on commit drop as
with backup as (
  select distinct on (b.task_id) b.* from public.work_rollback_0039_fields b order by b.task_id,b.id desc
)
select t.id,b.task_id is not null as from_backup,b.task_no,b.description,b.priority,
  b.requires_approval,b.approval_waived_by,b.estimate_was_null,b.estimate_after_rollback,
  b.archived_at,b.archived_by,b.status_before_rollback,b.status_after_rollback,
  b.is_blocked,b.blocked_reason,b.blocked_at,b.blocked_by,b.rolled_back_at,
  -- the rollback folded an archived open task into cancelled; it comes back only if nobody moved it since
  b.task_id is not null and t.status=b.status_after_rollback and not exists(select 1 from public.work_task_events e
    where e.task_id=t.id and e.event_type='status' and e.created_at>b.rolled_back_at) as status_untouched,
  b.task_id is not null and b.estimate_was_null and t.estimate_minutes is not distinct from b.estimate_after_rollback
    and not exists(select 1 from public.work_task_events e where e.task_id=t.id and e.event_type='details'
      and e.created_at>b.rolled_back_at) as estimate_back_to_null,
  b.task_id is not null and not b.requires_approval and (b.approval_waived_by is null
    or exists(select 1 from public.work_principals p where p.employee_id=b.approval_waived_by and p.is_work_owner)
    or not exists(select 1 from public.work_task_assignments a where a.task_id=t.id and a.employee_id=b.approval_waived_by))
    as waiver_back
from public.work_tasks t left join backup b on b.task_id=t.id;
update public.work_tasks t set task_no=p.task_no,description=p.description,priority=p.priority,
  requires_approval=not p.waiver_back,
  approval_waived_by=case when p.waiver_back then p.approval_waived_by end,
  estimate_minutes=case when p.estimate_back_to_null then null else t.estimate_minutes end
from work_0039_fields_plan p where p.id=t.id and p.from_backup;
-- archive (and the status and flag the rollback had to fold) come back together
update public.work_tasks t set archived_at=p.archived_at,archived_by=p.archived_by,status=p.status_before_rollback,
  is_blocked=p.is_blocked,blocked_reason=p.blocked_reason,blocked_at=p.blocked_at,blocked_by=p.blocked_by
from work_0039_fields_plan p where p.id=t.id and p.from_backup and p.archived_at is not null and p.status_untouched;
create sequence if not exists public.work_tasks_task_no_seq as bigint owned by public.work_tasks.task_no;
with numbered as (
  select t.id,coalesce((select max(task_no) from public.work_tasks),0)
    + row_number() over (order by t.created_at,t.id) as n
  from public.work_tasks t where t.task_no is null
)
update public.work_tasks t set task_no=n.n from numbered n where n.id=t.id;
select setval('public.work_tasks_task_no_seq',greatest(coalesce((select max(task_no) from public.work_tasks),0),1),
  (select count(*)>0 from public.work_tasks));
alter table public.work_tasks
  alter column task_no set default nextval('public.work_tasks_task_no_seq'),
  alter column task_no set not null,
  add constraint work_tasks_task_no_key unique (task_no),
  -- "ต้องตรวจ" off always names who turned it off; on never keeps a name (SCHEMA 3.4)
  add constraint work_tasks_approval_waiver_check check (requires_approval = (approval_waived_by is null)),
  add constraint work_tasks_archive_check check ((archived_at is null) = (archived_by is null));

-- ---------------------------------------------------------------------------
-- 4. One primary per task (SCHEMA 4). Most minutes wins; a tie goes to the person assigned
--    first (their first "assignment" event after their latest removal); no history → the
--    lower employee id. After a rollback: the backup primary comes back if that person is
--    still on the task and nobody changed its assignments since (current value wins).
create temporary table work_0039_role_plan on commit drop as
with backup as (
  select distinct on (b.task_id,b.employee_id) b.task_id,b.employee_id,b.role,b.allocation_was_null,
    b.allocation_after_rollback,b.rolled_back_at
  from public.work_rollback_0039_assignments b order by b.task_id,b.employee_id,b.id desc
), history as (
  select a.task_id,a.employee_id,(select min(e.id) from public.work_task_events e
      where e.task_id=a.task_id and e.event_type='assignment' and e.new_value->>'employee_id'=a.employee_id::text
        and coalesce(e.new_value->>'removed','false')<>'true'
        and e.id>coalesce((select max(r.id) from public.work_task_events r where r.task_id=a.task_id and r.event_type='assignment'
          and r.new_value->>'employee_id'=a.employee_id::text and r.new_value->>'removed'='true'),0)) as first_event
  from public.work_task_assignments a
), base as (
  select a.task_id,a.employee_id,a.allocation_minutes,h.first_event,b.role as backup_role,
    b.task_id is not null and not exists(select 1 from public.work_task_events e where e.task_id=a.task_id
      and e.event_type='assignment' and e.created_at>b.rolled_back_at) as backup_usable,
    b.task_id is not null and b.allocation_was_null and a.allocation_minutes is not distinct from b.allocation_after_rollback
      and not exists(select 1 from public.work_task_events e where e.task_id=a.task_id and e.event_type in ('assignment','plan')
        and e.new_value->>'employee_id'=a.employee_id::text and e.created_at>b.rolled_back_at)
      and not exists(select 1 from public.work_assignment_days d where d.task_id=a.task_id and d.employee_id=a.employee_id)
      as allocation_back_to_null,
    count(*) over (partition by a.task_id) as people
  from public.work_task_assignments a join history h using(task_id,employee_id)
    left join backup b on b.task_id=a.task_id and b.employee_id=a.employee_id
), task_backup as (
  -- the backup decides only when every current assignee has a usable backup row with exactly one primary
  select task_id,bool_and(backup_usable) and count(*) filter (where backup_role='primary')=1 as usable
  from base group by task_id
), ranked as (
  select x.*,tb.usable as from_backup,row_number() over (partition by x.task_id order by
    case when tb.usable and x.backup_role='primary' then 0 else 1 end,
    x.allocation_minutes desc nulls last,x.first_event nulls last,x.employee_id) as rank
  from base x join task_backup tb using(task_id)
)
select task_id,employee_id,allocation_minutes,allocation_back_to_null,
  case when rank=1 then 'primary' else 'collaborator' end as role,
  case when from_backup then 'rollback_backup' when people=1 then 'single' else 'rule' end as source
from ranked;
insert into public.work_assignment_migration_0039(task_id,employee_id,role,allocation_minutes_before,source)
  select task_id,employee_id,role,allocation_minutes,source from work_0039_role_plan order by task_id,role desc,employee_id;
update public.work_task_assignments a set role=p.role,
  allocation_minutes=case when p.allocation_back_to_null then null else a.allocation_minutes end
from work_0039_role_plan p where p.task_id=a.task_id and p.employee_id=a.employee_id;
create unique index work_task_assignments_one_primary on public.work_task_assignments(task_id) where role='primary';

-- ---------------------------------------------------------------------------
-- 5. Audit evidence is append-only (SCHEMA 6 · 8.1), same trigger function as 0038.
do $$
declare tbl text;
begin
  foreach tbl in array array['work_assignment_migration_0039','work_rollback_0039_fields','work_rollback_0039_assignments'] loop
    execute format('drop trigger if exists work_events_append_only on public.%I',tbl);
    execute format('drop trigger if exists work_events_no_truncate on public.%I',tbl);
    execute format('create trigger work_events_append_only before update or delete on public.%I
      for each row execute function public.work_events_append_only()',tbl);
    execute format('create trigger work_events_no_truncate before truncate on public.%I
      for each statement execute function public.work_events_append_only()',tbl);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Guards on the tables.
-- An archived task is read-only until it is restored: every RPC that changes a task also
-- touches its row (updated_at), so one trigger stops status, hours, plan, time, flag and
-- people changes on archived work, and the whole call is undone.
create or replace function public.work_tasks_archived_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.archived_at is not null and new.archived_at is not null then
    raise exception 'Archived Work cannot be changed' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function public.work_tasks_archived_guard() from public,anon,authenticated;
create trigger work_tasks_archived_guard before update on public.work_tasks
  for each row execute function public.work_tasks_archived_guard();

-- Empty hours have no planned days (work_set_assignment_day refuses them), so they count as 0 here.
create or replace function public.work_check_planned_budget() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.allocation_minutes,0) < coalesce((select sum(d.planned_minutes) from public.work_assignment_days d
    where d.task_id=old.task_id and d.employee_id=old.employee_id),0) then
    raise exception 'Clear or reduce planned days before reducing allocation' using errcode='22023';
  end if;
  return new;
end $$;

-- SCHEMA 3.4 (M2): the person who turned "ต้องตรวจ" off becomes an assignee → it turns back on,
-- with a "details" event. The Work owner is exempt. Covers every path that adds a person.
-- The event needs a signed-in Work user: work_task_events.actor_user_id and actor_employee_id are
-- NOT NULL with foreign keys (0027), so a person added by admin SQL without a user turns the check
-- back on without an event (known limit, SCHEMA 3.4 · SNOW P1-02 F3).
create or replace function public.work_reset_waiver_on_assign() returns trigger
language plpgsql security definer set search_path = '' as $$
declare waived uuid; actor uuid := public.work_actor();
begin
  update public.work_tasks t set requires_approval=true,approval_waived_by=null,updated_at=now()
  where t.id=new.task_id and not t.requires_approval and t.approval_waived_by=new.employee_id
    and not exists(select 1 from public.work_principals p where p.employee_id=new.employee_id and p.is_work_owner)
  returning new.employee_id into waived;
  if waived is not null and actor is not null and auth.uid() is not null then
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
      values(new.task_id,auth.uid(),actor,'details',
        jsonb_build_object('requires_approval',false,'approval_waived_by',waived),
        jsonb_build_object('requires_approval',true,'reason','waiver_assigned'));
  end if;
  return new;
end $$;
revoke all on function public.work_reset_waiver_on_assign() from public,anon,authenticated;
create trigger work_reset_waiver_on_assign after insert on public.work_task_assignments
  for each row execute function public.work_reset_waiver_on_assign();

-- ---------------------------------------------------------------------------
-- 7. Workroom version (SCHEMA 7 · N4): 0039 = 2.
create or replace function public.work_schema_version() returns integer
language sql stable set search_path = '' as $$ select 2 $$;

-- ---------------------------------------------------------------------------
-- 8. Status changes (SCHEMA 3.3). Same table as 0038, plus in_progress → done for work that
--    does not need a check (requires_approval = false), by a PM/owner or a person on the task
--    (primary or collaborator: an employee reaches the task only as one of them). Work that
--    needs a check still goes through review, for everyone including the Work owner (22023).
--    D6 is unchanged: every assignment row counts, so primary and collaborators both cannot decide.
create or replace function public.work_set_task_status(p_task uuid,p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; manager boolean; closing boolean; direct_done boolean;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  manager := public.work_can_manage(t.project_id);
  -- 0039: the only new move
  direct_done := t.status='in_progress' and p_status='done' and not t.requires_approval;
  if not (direct_done or coalesce(case t.status
    when 'backlog' then p_status in ('todo','in_progress','cancelled')
    when 'todo' then p_status in ('in_progress','backlog','cancelled')
    when 'in_progress' then p_status in ('review','waiting','cancelled')
    when 'waiting' then p_status in ('in_progress','cancelled')
    when 'review' then p_status in ('done','changes_requested','in_progress','cancelled')
    when 'changes_requested' then p_status in ('review','cancelled')
    when 'done' then p_status in ('in_progress')
    when 'cancelled' then p_status in ('backlog')
    else false end,false))
    or (not manager and (t.status in ('done','cancelled')
      or p_status in ('changes_requested','cancelled','backlog') or (p_status='done' and not direct_done))) then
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

-- ---------------------------------------------------------------------------
-- 9. People on a task (SCHEMA 4 · 7). Same names, parameters and grants as 0038 for the
--    two old functions; changes are marked "0039:".
-- 0039: hours may be empty; the first person on a task is its primary, the others collaborators.
create or replace function public.work_assign_task(p_task uuid,p_employee uuid,p_minutes integer) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer; existed boolean; new_role text;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if t.status in ('done','cancelled') then raise exception 'Closed Work allocation cannot be changed' using errcode='22023'; end if;
  if p_minutes is not null and p_minutes not between 1 and 100800 then raise exception 'Invalid Work hours' using errcode='22023'; end if;
  if not exists(select 1 from public.work_project_members m join public.work_principals p using(employee_id)
    join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    join public.app_users u on u.id=p.user_id
    where m.project_id=t.project_id and m.employee_id=p_employee and p.enabled and e.status='active' and u.is_active is true) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select allocation_minutes,role,true into old_minutes,new_role,existed from public.work_task_assignments
    where task_id=p_task and employee_id=p_employee for update;
  if existed then
    update public.work_task_assignments set allocation_minutes=p_minutes where task_id=p_task and employee_id=p_employee;
  else
    new_role := case when exists(select 1 from public.work_task_assignments where task_id=p_task and role='primary')
      then 'collaborator' else 'primary' end;
    insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes,role)
      values(p_task,t.project_id,p_employee,p_minutes,new_role);
  end if;
  update public.work_tasks set updated_at=now(),self_editable=false where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'assignment',
      case when existed then jsonb_build_object('employee_id',p_employee,'allocation_minutes',old_minutes,'role',new_role) end,
      jsonb_build_object('employee_id',p_employee,'allocation_minutes',p_minutes,'role',new_role));
end $$;

-- Removing the last person intentionally returns work to the unassigned queue.
-- 0039: removing the primary while collaborators stay makes one of them primary by the
-- SCHEMA 4 rule (most minutes, then assigned first), with its own "assignment" event.
create or replace function public.work_unassign_task(p_task uuid,p_employee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_minutes integer; old_role text; next_primary uuid;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if t.status in ('done','cancelled') then raise exception 'Closed Work allocation cannot be changed' using errcode='22023'; end if;
  -- 0038 D6 (SNOW re-review N1): a PM on work under review cannot take themselves off it and then
  -- approve it. Withdraw it from review first, or another PM / the Work owner decides. Owner exempt.
  if t.status='review' and p_employee=actor and not public.work_can_manage(null::uuid) then
    raise exception 'Work reviewer cannot leave work under review' using errcode='42501';
  end if;
  delete from public.work_task_assignments where task_id=p_task and employee_id=p_employee
    returning allocation_minutes,role into old_minutes,old_role;
  if not found then raise exception 'Work assignment not found' using errcode='22023'; end if;
  update public.work_tasks set updated_at=now(),self_editable=false where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'assignment',
      jsonb_build_object('employee_id',p_employee,'allocation_minutes',old_minutes,'role',old_role),
      jsonb_build_object('employee_id',p_employee,'removed',true));
  if old_role='primary' then
    select a.employee_id into next_primary from public.work_task_assignments a
    where a.task_id=p_task
    order by a.allocation_minutes desc nulls last,
      (select min(e.id) from public.work_task_events e where e.task_id=p_task and e.event_type='assignment'
        and e.new_value->>'employee_id'=a.employee_id::text and coalesce(e.new_value->>'removed','false')<>'true'
        and e.id>coalesce((select max(r.id) from public.work_task_events r where r.task_id=p_task and r.event_type='assignment'
          and r.new_value->>'employee_id'=a.employee_id::text and r.new_value->>'removed'='true'),0)) nulls last,
      a.employee_id
    limit 1;
    if next_primary is not null then
      update public.work_task_assignments set role='primary' where task_id=p_task and employee_id=next_primary;
      insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
        values(p_task,auth.uid(),actor,'assignment',jsonb_build_object('employee_id',next_primary,'role','collaborator'),
          jsonb_build_object('employee_id',next_primary,'role','primary','reason','primary_removed'));
    end if;
  end if;
end $$;

-- PM/owner names the primary. Someone already on the task swaps roles with the old primary;
-- someone new joins as primary with empty hours, and the old primary stays as a collaborator
-- (their hours, plan and time stay). Same person = no change.
create or replace function public.work_set_primary_assignee(p_task uuid,p_employee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; old_primary uuid; had_role text;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if t.status in ('done','cancelled') then raise exception 'Closed Work allocation cannot be changed' using errcode='22023'; end if;
  select employee_id into old_primary from public.work_task_assignments where task_id=p_task and role='primary';
  if old_primary is not distinct from p_employee then return; end if;
  select role into had_role from public.work_task_assignments where task_id=p_task and employee_id=p_employee;
  if had_role is null and not exists(select 1 from public.work_project_members m join public.work_principals p using(employee_id)
    join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    join public.app_users u on u.id=p.user_id
    where m.project_id=t.project_id and m.employee_id=p_employee and p.enabled and e.status='active' and u.is_active is true) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if old_primary is not null then
    update public.work_task_assignments set role='collaborator' where task_id=p_task and employee_id=old_primary;
  end if;
  if had_role is null then
    insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes,role)
      values(p_task,t.project_id,p_employee,null,'primary');
  else
    update public.work_task_assignments set role='primary' where task_id=p_task and employee_id=p_employee;
  end if;
  update public.work_tasks set updated_at=now(),self_editable=false where id=p_task;
  if old_primary is not null then
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
      values(p_task,auth.uid(),actor,'assignment',jsonb_build_object('employee_id',old_primary,'role','primary'),
        jsonb_build_object('employee_id',old_primary,'role','collaborator'));
  end if;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'assignment',
      case when had_role is not null then jsonb_build_object('employee_id',p_employee,'role',had_role) end,
      jsonb_build_object('employee_id',p_employee,'role','primary')
        || case when had_role is null then jsonb_build_object('allocation_minutes',null) else '{}'::jsonb end);
end $$;

-- PM/owner adds a collaborator (hours optional). A task with nobody on it gets its primary
-- this way, so a task with people always has exactly one primary.
create or replace function public.work_add_collaborator(p_task uuid,p_employee uuid,p_minutes integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if exists(select 1 from public.work_task_assignments where task_id=p_task and employee_id=p_employee) then
    raise exception 'Already on this Work task' using errcode='22023';
  end if;
  perform public.work_assign_task(p_task,p_employee,p_minutes);
end $$;

-- PM/owner removes a collaborator. The primary is changed with work_set_primary_assignee first.
create or replace function public.work_remove_collaborator(p_task uuid,p_employee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if not exists(select 1 from public.work_task_assignments where task_id=p_task and employee_id=p_employee and role='collaborator') then
    raise exception 'Not a collaborator on this Work task' using errcode='22023';
  end if;
  perform public.work_unassign_task(p_task,p_employee);
end $$;

-- ---------------------------------------------------------------------------
-- 10. Create a task (SCHEMA 3.4 · B2 · 7). The 0027 version (p_minutes) stays for the current
--     web code (10b); this one has no p_minutes, so PostgREST can tell the two apart by name.
--     PM/owner: primary optional (an active member), "ต้องตรวจ" may be off, except a PM who names
--     themselves primary in the same call (42501). Anyone else: the task is their own
--     (primary = themselves, self-editable, D12) and always needs a check; sending false → 42501.
create or replace function public.work_create_task(p_project uuid,p_title text,
  p_primary uuid default null,p_due timestamptz default null,p_priority text default 'normal',
  p_description text default '',p_estimate_minutes integer default null,p_requires_approval boolean default null,
  p_start timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); task uuid; manager boolean := public.work_can_manage(p_project);
  primary_id uuid; approval boolean; v_number bigint; v_title text := btrim(coalesce(p_title,''));
  v_description text := btrim(coalesce(p_description,''));
begin
  if actor is null or not (manager or public.work_is_member(p_project)) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if char_length(v_title) not between 1 and 200 or char_length(v_description)>4000
    or p_priority is null or p_priority not in ('low','normal','high','urgent')
    or (p_estimate_minutes is not null and p_estimate_minutes not between 1 and 100800)
    or (p_start is not null and p_due is not null and p_start>p_due) then
    raise exception 'Invalid Work task' using errcode='22023';
  end if;
  if manager then
    primary_id := p_primary;
    approval := coalesce(p_requires_approval,true);
    if not approval and primary_id is not distinct from actor and not public.work_can_manage(null::uuid) then
      raise exception 'A PM cannot turn off the check on their own task' using errcode='42501';
    end if;
    if primary_id is not null and not exists(select 1 from public.work_project_members m join public.work_principals p using(employee_id)
      join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
      join public.app_users u on u.id=p.user_id
      where m.project_id=p_project and m.employee_id=primary_id and p.enabled and e.status='active' and u.is_active is true) then
      raise exception 'Work access denied' using errcode='42501';
    end if;
  else
    if p_requires_approval is false or (p_primary is not null and p_primary<>actor) then
      raise exception 'Work access denied' using errcode='42501';
    end if;
    primary_id := actor;
    approval := true;
  end if;
  insert into public.work_tasks(project_id,title,estimate_minutes,start_at,due_at,created_by,self_editable,
      description,priority,requires_approval,approval_waived_by)
    values(p_project,v_title,p_estimate_minutes,p_start,p_due,actor,not manager,
      v_description,p_priority,approval,case when not approval then actor end)
    returning id,task_no into task,v_number;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
    values(task,auth.uid(),actor,'created',jsonb_build_object('status','backlog','task_no',v_number,
      'estimate_minutes',p_estimate_minutes,'start_at',p_start,'due_at',p_due,'priority',p_priority,
      'description',v_description,'requires_approval',approval));
  if primary_id is not null then
    insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes,role)
      values(task,p_project,primary_id,p_estimate_minutes,'primary');
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
      values(task,auth.uid(),actor,'assignment',
        jsonb_build_object('employee_id',primary_id,'allocation_minutes',p_estimate_minutes,'role','primary'));
  end if;
  return task;
end $$;

-- ---------------------------------------------------------------------------
-- 10b. The two older creators keep their names, parameters, grants and behaviour; only their
--      "created" event now records the task number and "ต้องตรวจ" (SCHEMA 3.4: every create
--      says whether the task needs a check · SNOW P1-02 F1). Tasks from them always need a check
--      (column default). The rollback puts the 0027 and 0037 bodies back unchanged.
-- 0027 version (current web form: hours required). 0039: event gets task_no, requires_approval,
-- and the assignment event gets the role.
create or replace function public.work_create_task(p_project uuid,p_title text,p_minutes integer,
  p_start timestamptz default null,p_due timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); task uuid; manager boolean := public.work_can_manage(p_project);
  v_number bigint; v_approval boolean;
begin
  if actor is null or not (manager or public.work_is_member(p_project)) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  insert into public.work_tasks(project_id,title,estimate_minutes,start_at,due_at,created_by,self_editable)
    values(p_project,btrim(p_title),p_minutes,p_start,p_due,actor,not manager)
    returning id,task_no,requires_approval into task,v_number,v_approval;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
    values(task,auth.uid(),actor,'created',jsonb_build_object('status','backlog','task_no',v_number,
      'estimate_minutes',p_minutes,'start_at',p_start,'due_at',p_due,'requires_approval',v_approval));
  if not manager then
    insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes)
      values(task,p_project,actor,p_minutes);
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
      values(task,auth.uid(),actor,'assignment',jsonb_build_object('employee_id',actor,'allocation_minutes',p_minutes,'role','primary'));
  end if;
  return task;
end $$;

-- 0037 version (typed project with its template tasks). 0039: each "created" event gets
-- task_no and requires_approval. Everything else is the 0037 body.
create or replace function public.work_create_typed_project(p_request uuid,p_name text,p_template text,
  p_has_production boolean,p_anchor date,p_categories text[],p_settings jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); created uuid; clean text := btrim(p_name);
  tpl public.work_project_templates; cfg jsonb; step record; ep integer; episodes integer := 1;
  task uuid; minutes integer; due timestamptz; title text; cats text[];
  v_number bigint; v_approval boolean;
begin
  if actor is null or not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select * into tpl from public.work_project_templates where key = p_template;
  if p_request is null or clean is null or length(clean) not between 1 and 160 or clean ~ '[[:cntrl:]]'
    or tpl.key is null or p_has_production is null then
    raise exception 'Invalid project' using errcode='22023';
  end if;
  if (tpl.anchor_label is null and p_anchor is not null)
    or (p_anchor is not null and p_anchor not between date '2020-01-01' and date '2100-12-31') then
    raise exception 'Invalid project' using errcode='22023';
  end if;
  if p_settings is not null and jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Invalid settings' using errcode='22023';
  end if;
  -- Template defaults first, then what the owner typed; the cleaner checks both.
  cfg := public.work_clean_project_settings(tpl.key, tpl.settings_defaults || coalesce(p_settings,'{}'::jsonb));
  select coalesce(array_agg(distinct c order by c), '{}') into cats from unnest(coalesce(p_categories,'{}')) c;
  if tpl.type_key = 'content' then
    if cardinality(cats) = 0 or exists(select 1 from unnest(cats) c
      where not exists(select 1 from public.work_content_categories k where k.key = c)) then
      raise exception 'Invalid categories' using errcode='22023';
    end if;
  elsif cardinality(cats) > 0 then
    raise exception 'Invalid categories' using errcode='22023';
  end if;

  insert into public.work_projects(id,name) values(p_request,clean)
    on conflict(id) do nothing returning id into created;
  if public.work_actor() is distinct from actor or not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if created is null then
    -- Same request again: only an identical request gets the existing project back.
    if exists(select 1 from public.work_project_creation_events e
        join public.work_projects p on p.id = e.project_id
        join public.work_project_profiles f on f.project_id = e.project_id
      where e.project_id = p_request and e.actor_user_id = auth.uid() and e.actor_employee_id = actor
        and e.project_name = clean and p.name = clean and f.template_key = tpl.key
        and f.has_production = p_has_production and f.anchor_date is not distinct from p_anchor
        and f.settings = cfg
        and (select coalesce(array_agg(g.category_key order by g.category_key), '{}') from public.work_project_categories g
             where g.project_id = p_request) = cats) then
      return p_request;
    end if;
    raise exception 'Project request already used' using errcode='PT409';
  end if;
  insert into public.work_project_creation_events(project_id,actor_user_id,actor_employee_id,project_name)
    values(created,auth.uid(),actor,clean);
  insert into public.work_project_profiles(project_id,template_key,has_production,anchor_date,settings)
    values(created,tpl.key,p_has_production,p_anchor,cfg);
  insert into public.work_project_categories(project_id,category_key) select created, c from unnest(cats) c;

  if tpl.key = 'program' then episodes := (cfg->>'episodes_per_shoot')::integer; end if;
  for step in select * from public.work_template_steps s where s.template_key = tpl.key
      and (p_has_production or not s.production_only) order by s.position loop
    for ep in 1 .. (case when step.per_episode then episodes else 1 end) loop
      minutes := step.estimate_minutes;
      title := step.title || case when step.per_episode then ' EP' || ep else '' end;
      due := null;
      if step.is_anchor and tpl.key = 'program' then
        -- One makeup team prepares the next guest while the previous one shoots.
        minutes := (cfg->>'makeup_minutes')::integer + episodes * (cfg->>'episode_minutes')::integer;
        minutes := greatest(minutes, 1);
      end if;
      if step.is_anchor and p_anchor is not null then
        due := ((p_anchor::text || ' ' || coalesce(cfg->>'call_time','00:00'))::timestamp
          + make_interval(mins => case when tpl.key = 'program' then minutes else 0 end)
          + case when tpl.key = 'program' then interval '0' else interval '23 hours 59 minutes' end)
          at time zone 'Asia/Bangkok';
      end if;
      insert into public.work_tasks(project_id,title,estimate_minutes,due_at,created_by,self_editable)
        values(created,title,minutes,due,actor,false) returning id,task_no,requires_approval into task,v_number,v_approval;
      insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
        values(task,auth.uid(),actor,'created',jsonb_build_object('status','backlog','task_no',v_number,'estimate_minutes',minutes,
          'start_at',null,'due_at',due,'template',tpl.key,'position',step.position,'requires_approval',v_approval));
      insert into public.work_project_task_steps(task_id,project_id,template_key,position,phase,episode)
        values(task,created,tpl.key,step.position,step.phase,case when step.per_episode then ep end);
    end loop;
  end loop;
  return created;
end $$;

-- ---------------------------------------------------------------------------
-- 11. Edit title, description, priority and "ต้องตรวจ" (SCHEMA 3.4 · M2 · 7). p_fields holds
--     only the keys to change. A form older than the task gets PT409 (HTTP 409).
--     PM/owner: any unarchived task. Anyone else: a self-editable task they created, in
--     backlog or todo, and never "ต้องตรวจ".
--     "ต้องตรวจ" off (M2): PM/owner · backlog or todo and never started · not a person on the
--     task, except the Work owner. On again: PM/owner, any status that is not finished.
--     Title, description and "ต้องตรวจ" write one "details" event; priority its own "priority" event.
create or replace function public.work_update_task(p_task uuid,p_fields jsonb,p_expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype; manager boolean; k text;
  v_title text; v_description text; v_priority text; v_approval boolean;
  old_details jsonb := '{}'; new_details jsonb := '{}';
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_read_task(id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if p_fields is null or jsonb_typeof(p_fields)<>'object' or p_fields='{}'::jsonb or p_expected_updated_at is null then
    raise exception 'Invalid Work task change' using errcode='22023';
  end if;
  for k in select jsonb_object_keys(p_fields) loop
    if k not in ('title','description','priority','requires_approval') then
      raise exception 'Invalid Work task change' using errcode='22023';
    end if;
  end loop;
  if t.archived_at is not null then raise exception 'Archived Work cannot be changed' using errcode='22023'; end if;
  if t.updated_at<>p_expected_updated_at then
    raise exception 'Work task changed since the form was opened' using errcode='PT409';
  end if;
  manager := public.work_can_manage(t.project_id);
  if not manager and (t.created_by<>actor or not t.self_editable or t.status not in ('backlog','todo')
    or not public.work_is_member(t.project_id)) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  v_title := t.title; v_description := t.description; v_priority := t.priority; v_approval := t.requires_approval;
  if p_fields ? 'title' then
    if jsonb_typeof(p_fields->'title')<>'string' or char_length(btrim(p_fields->>'title')) not between 1 and 200 then
      raise exception 'Invalid Work task change' using errcode='22023';
    end if;
    v_title := btrim(p_fields->>'title');
  end if;
  if p_fields ? 'description' then
    if jsonb_typeof(p_fields->'description')<>'string' or char_length(btrim(p_fields->>'description'))>4000 then
      raise exception 'Invalid Work task change' using errcode='22023';
    end if;
    v_description := btrim(p_fields->>'description');
  end if;
  if p_fields ? 'priority' then
    if jsonb_typeof(p_fields->'priority')<>'string' or p_fields->>'priority' not in ('low','normal','high','urgent') then
      raise exception 'Invalid Work task change' using errcode='22023';
    end if;
    v_priority := p_fields->>'priority';
  end if;
  if p_fields ? 'requires_approval' then
    if jsonb_typeof(p_fields->'requires_approval')<>'boolean' then
      raise exception 'Invalid Work task change' using errcode='22023';
    end if;
    v_approval := (p_fields->>'requires_approval')::boolean;
  end if;
  if v_approval<>t.requires_approval then
    if not manager then raise exception 'Work access denied' using errcode='42501'; end if;
    if not v_approval then
      if t.status not in ('backlog','todo') or exists(select 1 from public.work_task_events e where e.task_id=p_task
        and e.event_type='status' and e.new_value->>'status' not in ('backlog','todo','cancelled')) then
        raise exception 'The check can only be turned off before work starts' using errcode='22023';
      end if;
      if not public.work_can_manage(null::uuid)
        and exists(select 1 from public.work_task_assignments a where a.task_id=p_task and a.employee_id=actor) then
        raise exception 'A person on the task cannot turn off its check' using errcode='42501';
      end if;
    elsif t.status in ('done','cancelled') then
      raise exception 'Closed Work cannot change its check' using errcode='22023';
    end if;
    old_details := old_details||jsonb_build_object('requires_approval',t.requires_approval,'approval_waived_by',t.approval_waived_by);
    new_details := new_details||jsonb_build_object('requires_approval',v_approval,
      'approval_waived_by',case when not v_approval then actor end);
  end if;
  if v_title<>t.title then
    old_details := old_details||jsonb_build_object('title',t.title); new_details := new_details||jsonb_build_object('title',v_title);
  end if;
  if v_description<>t.description then
    old_details := old_details||jsonb_build_object('description',t.description);
    new_details := new_details||jsonb_build_object('description',v_description);
  end if;
  if new_details='{}'::jsonb and v_priority=t.priority then return; end if;
  update public.work_tasks set title=v_title,description=v_description,priority=v_priority,requires_approval=v_approval,
    approval_waived_by=case when v_approval then null when t.requires_approval then actor else t.approval_waived_by end,
    updated_at=now()
  where id=p_task;
  if new_details<>'{}'::jsonb then
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
      values(p_task,auth.uid(),actor,'details',old_details,new_details);
  end if;
  if v_priority<>t.priority then
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
      values(p_task,auth.uid(),actor,'priority',jsonb_build_object('priority',t.priority),jsonb_build_object('priority',v_priority));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 12. Archive and restore (PERMISSION-MATRIX 3.3: Owner and PM). Any status; the status stays.
--     Archived work leaves the board and "งานของฉัน" and cannot change until it is restored.
--     Same value = no change.
create or replace function public.work_archive_task(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if t.archived_at is not null then return; end if;
  update public.work_tasks set archived_at=now(),archived_by=actor,updated_at=now() where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'archived',jsonb_build_object('archived',false),
      jsonb_build_object('archived',true,'status',t.status));
end $$;
create or replace function public.work_restore_task(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if t.archived_at is null then return; end if;
  update public.work_tasks set archived_at=null,archived_by=null,updated_at=now() where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'restored',
      jsonb_build_object('archived',true,'archived_at',t.archived_at,'archived_by',t.archived_by),
      jsonb_build_object('archived',false,'status',t.status));
end $$;

-- ---------------------------------------------------------------------------
-- 13. Plan days need hours first (SCHEMA 4): empty hours → 22023. Otherwise the 0038 body.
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
  -- 0039: no hours on this assignment = nothing to plan yet
  if a.allocation_minutes is null then
    raise exception 'Set Work hours before planning days' using errcode='22023';
  end if;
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

-- ---------------------------------------------------------------------------
-- 14. Reads. The project snapshot leaves archived work out and sends the new fields
--     (description is read per task later, P1-03). Rows stay under RLS as in 0038.
create or replace function public.work_project_snapshot(p_project uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with scope as materialized (
    select p.id,p.name,public.work_actor() as actor,public.work_can_manage(p.id) as manager
    from public.work_projects p
    where p.id=p_project and public.work_actor() is not null
      and (public.work_can_manage(p.id) or public.work_is_member(p.id))
  ), tasks as materialized (
    select t.id,t.project_id,t.title,t.status,t.estimate_minutes,t.start_at,t.due_at,t.updated_at,t.created_by,t.self_editable,
      t.is_blocked,t.blocked_reason,t.task_no,t.priority,t.requires_approval
    from public.work_tasks t join scope s on s.id=t.project_id
    where t.archived_at is null
  ), assignments as materialized (
    select a.task_id,a.employee_id,a.allocation_minutes,a.role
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

-- "งานของฉัน" across projects (SCHEMA 7): the caller's own assignments, read with the caller's
-- rights (RLS). Archived work is left out; open work first. More than 2000 rows → complete=false.
create or replace function public.work_my_tasks() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with me as materialized (select public.work_actor() as actor), mine as materialized (
    select t.id,t.task_no,t.project_id,p.name as project_name,t.title,t.status,t.priority,t.start_at,t.due_at,
      t.estimate_minutes,t.requires_approval,t.is_blocked,t.updated_at,a.role,a.allocation_minutes
    from me join public.work_task_assignments a on a.employee_id=me.actor
      join public.work_tasks t on t.id=a.task_id and t.archived_at is null
      join public.work_projects p on p.id=t.project_id
    order by t.status in ('done','cancelled'),t.due_at nulls last,t.task_no
    limit 2001
  )
  select case when me.actor is null then null else jsonb_build_object(
    'complete',(select count(*) from mine)<=2000,'actorId',me.actor,
    'tasks',coalesce((select jsonb_agg(to_jsonb(m) order by m.status in ('done','cancelled'),m.due_at nulls last,m.task_no)
      from (select * from mine order by status in ('done','cancelled'),due_at nulls last,task_no limit 2000) m),'[]'::jsonb)
  ) end from me
$$;

revoke all on function public.work_create_task(uuid,text,uuid,timestamptz,text,text,integer,boolean,timestamptz),
  public.work_update_task(uuid,jsonb,timestamptz),public.work_set_primary_assignee(uuid,uuid),
  public.work_add_collaborator(uuid,uuid,integer),public.work_remove_collaborator(uuid,uuid),
  public.work_archive_task(uuid),public.work_restore_task(uuid),public.work_my_tasks() from public,anon,authenticated;
grant execute on function public.work_create_task(uuid,text,uuid,timestamptz,text,text,integer,boolean,timestamptz),
  public.work_update_task(uuid,jsonb,timestamptz),public.work_set_primary_assignee(uuid,uuid),
  public.work_add_collaborator(uuid,uuid,integer),public.work_remove_collaborator(uuid,uuid),
  public.work_archive_task(uuid),public.work_restore_task(uuid),public.work_my_tasks() to authenticated;

commit;
