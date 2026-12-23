-- People Work initial schema: release candidate, isolated QA only until owner release acceptance.
-- Derived from the ten reviewed Work drafts, preserving order and SQL statements.
-- No enrollment, seed data, or production activation. One atomic transaction.
begin;

-- Source: draft-001-task-boundary.sql
create table public.work_principals (
  user_id uuid primary key references auth.users(id),
  employee_id uuid not null unique references public.employees(id),
  is_work_owner boolean not null default false,
  enabled boolean not null default false
);
create table public.work_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160)
);
create table public.work_project_members (
  project_id uuid not null references public.work_projects(id),
  employee_id uuid not null references public.work_principals(employee_id),
  role text not null check (role in ('pm','member')),
  primary key(project_id, employee_id)
);
create table public.work_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.work_projects(id),
  title text not null check (length(btrim(title)) between 1 and 200),
  status text not null default 'backlog' check (status in ('backlog','ready','in_progress','review','revision','approved','done','blocked')),
  estimate_minutes integer not null check (estimate_minutes between 1 and 100800),
  start_at timestamptz,
  due_at timestamptz,
  created_by uuid not null references public.work_principals(employee_id),
  self_editable boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_at is null or due_at is null or start_at <= due_at),
  unique (id, project_id)
);
create table public.work_task_assignments (
  task_id uuid not null,
  project_id uuid not null,
  employee_id uuid not null,
  allocation_minutes integer not null check (allocation_minutes between 1 and 100800),
  primary key(task_id, employee_id),
  foreign key(task_id, project_id) references public.work_tasks(id, project_id),
  foreign key(project_id, employee_id) references public.work_project_members(project_id, employee_id)
);
create table public.work_task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.work_tasks(id),
  actor_user_id uuid not null references auth.users(id),
  actor_employee_id uuid not null references public.work_principals(employee_id),
  event_type text not null check (event_type in ('created','assignment','status','schedule','details')),
  old_value jsonb,
  new_value jsonb not null,
  created_at timestamptz not null default now()
);
create index work_members_employee_idx on public.work_project_members(employee_id);
create index work_tasks_project_due_idx on public.work_tasks(project_id,due_at);
create index work_assignments_employee_idx on public.work_task_assignments(employee_id);
create index work_events_task_idx on public.work_task_events(task_id,id);

-- All access uses the server-verified auth.uid(), not a caller-supplied actor.
create function public.work_actor() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.employee_id from public.work_principals p
  join public.employees e on e.id = p.employee_id and e.user_id = p.user_id
  join public.app_users u on u.id = p.user_id
  where p.user_id = auth.uid() and p.enabled and e.status = 'active' and u.is_active is true
$$;
create function public.work_can_manage(p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.work_principals p
    where p.employee_id = public.work_actor() and p.is_work_owner)
  or exists(select 1 from public.work_project_members m
    where m.project_id = p_project and m.employee_id = public.work_actor() and m.role = 'pm')
$$;
create function public.work_is_member(p_project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.work_project_members m
    where m.project_id = p_project and m.employee_id = public.work_actor())
$$;
create function public.work_can_read_task(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.work_tasks t where t.id = p_task and (
    public.work_can_manage(t.project_id) or
    (public.work_is_member(t.project_id) and exists(select 1 from public.work_task_assignments a
      where a.task_id = t.id and a.employee_id = public.work_actor()))
  ))
$$;
alter table public.work_principals enable row level security;
alter table public.work_projects enable row level security;
alter table public.work_project_members enable row level security;
alter table public.work_tasks enable row level security;
alter table public.work_task_assignments enable row level security;
alter table public.work_task_events enable row level security;
revoke all on public.work_principals,public.work_projects,public.work_project_members,public.work_tasks,
  public.work_task_assignments,public.work_task_events from public,anon,authenticated;
grant select on public.work_projects,public.work_project_members,public.work_tasks,
  public.work_task_assignments,public.work_task_events to authenticated;
create policy work_project_read on public.work_projects for select to authenticated
  using (public.work_can_manage(id) or public.work_is_member(id));
create policy work_members_read on public.work_project_members for select to authenticated
  using (public.work_can_manage(project_id) or employee_id = public.work_actor());
create policy work_task_read on public.work_tasks for select to authenticated
  using (public.work_can_read_task(id));
create policy work_assignment_read on public.work_task_assignments for select to authenticated
  using (public.work_can_read_task(task_id) and
    (public.work_can_manage(project_id) or employee_id = public.work_actor()));
create policy work_event_read on public.work_task_events for select to authenticated
  using (exists(select 1 from public.work_tasks t where t.id = task_id and public.work_can_manage(t.project_id)));

-- Employee self-service creates an own assignment; PM/owner creates an unassigned task.
-- Both paths write an event atomically. Direct client writes are not granted.
create function public.work_create_task(p_project uuid,p_title text,p_minutes integer,
  p_start timestamptz default null,p_due timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); task uuid; manager boolean := public.work_can_manage(p_project);
begin
  if actor is null or not (manager or public.work_is_member(p_project)) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  insert into public.work_tasks(project_id,title,estimate_minutes,start_at,due_at,created_by,self_editable)
    values(p_project,btrim(p_title),p_minutes,p_start,p_due,actor,not manager) returning id into task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
    values(task,auth.uid(),actor,'created',jsonb_build_object('status','backlog','estimate_minutes',p_minutes,'start_at',p_start,'due_at',p_due));
  if not manager then
    insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes)
      values(task,p_project,actor,p_minutes);
    insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
      values(task,auth.uid(),actor,'assignment',jsonb_build_object('employee_id',actor,'allocation_minutes',p_minutes));
  end if;
  return task;
end $$;

create function public.work_assign_task(p_task uuid,p_employee uuid,p_minutes integer) returns void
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

create function public.work_set_task_status(p_task uuid,p_status text) returns void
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

create function public.work_reschedule_task(p_task uuid,p_start timestamptz,p_due timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); t public.work_tasks%rowtype;
begin
  select * into t from public.work_tasks where id=p_task and public.work_can_manage(project_id) for update;
  if actor is null or not found then raise exception 'Work access denied' using errcode='42501'; end if;
  update public.work_tasks set start_at=p_start,due_at=p_due,updated_at=now(),self_editable=false where id=p_task;
  insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
    values(p_task,auth.uid(),actor,'schedule',jsonb_build_object('start_at',t.start_at,'due_at',t.due_at),
      jsonb_build_object('start_at',p_start,'due_at',p_due));
end $$;

-- Self-service edits are limited to a self-created, solely self-assigned task
-- before work starts. PM-managed assignments and reviewed tasks cannot be rewritten.
create function public.work_edit_own_task(p_task uuid,p_title text,p_minutes integer,p_start timestamptz,p_due timestamptz) returns void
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

-- Removing the last allocation intentionally returns work to the unassigned queue.
create function public.work_unassign_task(p_task uuid,p_employee uuid) returns void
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

revoke all on function public.work_actor(),public.work_can_manage(uuid),public.work_is_member(uuid),
  public.work_can_read_task(uuid),public.work_create_task(uuid,text,integer,timestamptz,timestamptz),
  public.work_assign_task(uuid,uuid,integer),public.work_set_task_status(uuid,text),
  public.work_reschedule_task(uuid,timestamptz,timestamptz),
  public.work_edit_own_task(uuid,text,integer,timestamptz,timestamptz),public.work_unassign_task(uuid,uuid) from public,anon,authenticated;
grant execute on function public.work_actor(),public.work_can_manage(uuid),public.work_is_member(uuid),
  public.work_can_read_task(uuid),public.work_create_task(uuid,text,integer,timestamptz,timestamptz),
  public.work_assign_task(uuid,uuid,integer),public.work_set_task_status(uuid,text),
  public.work_reschedule_task(uuid,timestamptz,timestamptz),
  public.work_edit_own_task(uuid,text,integer,timestamptz,timestamptz),public.work_unassign_task(uuid,uuid) to authenticated;

-- Source: draft-002-daily-plan.sql
alter table public.work_task_events drop constraint work_task_events_event_type_check;
alter table public.work_task_events add constraint work_task_events_event_type_check
  check (event_type in ('created','assignment','status','schedule','details','plan'));
create table public.work_assignment_days (
  task_id uuid not null,
  employee_id uuid not null,
  work_date date not null check (work_date between date '1900-01-01' and date '9998-12-31'),
  planned_minutes integer not null check (planned_minutes between 1 and 100800),
  primary key(task_id,employee_id,work_date),
  -- Explicitly clear/audit planned days before removing an assignment.
  foreign key(task_id,employee_id) references public.work_task_assignments(task_id,employee_id) on delete restrict
);
create index work_assignment_days_employee_date_idx on public.work_assignment_days(employee_id,work_date);
alter table public.work_assignment_days enable row level security;
revoke all on public.work_assignment_days from public,anon,authenticated;
grant select on public.work_assignment_days to authenticated;
create policy work_assignment_days_read on public.work_assignment_days for select to authenticated
  using (public.work_can_read_task(task_id) and exists (
    select 1 from public.work_tasks t where t.id=work_assignment_days.task_id and
      (public.work_can_manage(t.project_id) or work_assignment_days.employee_id=public.work_actor())
  ));

-- Existing allocation-edit RPCs lock the task row before updating the assignment.
-- A lower budget cannot silently discard already planned days.
create function public.work_check_planned_budget() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.allocation_minutes < coalesce((select sum(d.planned_minutes) from public.work_assignment_days d
    where d.task_id=old.task_id and d.employee_id=old.employee_id),0) then
    raise exception 'Clear or reduce planned days before reducing allocation' using errcode='22023';
  end if;
  return new;
end $$;
create trigger work_planned_budget_guard before update of allocation_minutes on public.work_task_assignments
  for each row execute function public.work_check_planned_budget();

-- Day keys are Bangkok calendar dates, not inferred from start/due timestamps.
-- 0 explicitly removes a day, with an audit event. Over-capacity is a UI warning,
-- not a write restriction; only the assignment budget is enforced here.
create function public.work_set_assignment_day(p_task uuid,p_employee uuid,p_date date,p_minutes integer) returns void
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
revoke all on function public.work_check_planned_budget(),public.work_set_assignment_day(uuid,uuid,date,integer) from public,anon,authenticated;
grant execute on function public.work_set_assignment_day(uuid,uuid,date,integer) to authenticated;

-- Source: draft-003-reported-time.sql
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

-- Source: draft-004-project-snapshot.sql
-- Minimal directory requires definer rights because general HR rows are not granted.
-- Explicit project/actor predicates are mandatory; never expose login IDs or HR fields.
create function public.work_project_roster(p_project uuid)
returns table(employee_id uuid,label text,assignable boolean)
language sql stable security definer set search_path = '' as $$
  with scope as materialized (
    select p.id,public.work_actor() as actor,public.work_can_manage(p.id) as manager
    from public.work_projects p
    where p.id=p_project and public.work_actor() is not null
      and (public.work_can_manage(p.id) or public.work_is_member(p.id))
  ), visible as (
    select m.employee_id from public.work_project_members m join scope s on s.id=m.project_id
      where s.manager or m.employee_id=s.actor
    union
    select d.employee_id from public.work_time_entries d
      join public.work_tasks t on t.id=d.task_id join scope s on s.id=t.project_id
      where s.manager
  )
  select v.employee_id,
    coalesce(nullif(btrim(e.nickname),''),nullif(btrim(e.first_name),''),'พนักงาน') as label,
    coalesce(s.manager and p.enabled and e.status='active' and u.is_active is true and
      exists(select 1 from public.work_project_members m
        where m.project_id=s.id and m.employee_id=v.employee_id),false) as assignable
  from visible v cross join scope s
  join public.work_principals p on p.employee_id=v.employee_id
  left join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
  left join public.app_users u on u.id=p.user_id
$$;
revoke all on function public.work_project_roster(uuid) from public,anon,authenticated;
grant execute on function public.work_project_roster(uuid) to authenticated;

-- Invoker rights are intentional: all underlying reads still enforce existing RLS.
-- No HR data, authentication IDs, audit payloads or unrestricted service role.
create function public.work_project_snapshot(p_project uuid) returns jsonb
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
revoke all on function public.work_project_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.work_project_snapshot(uuid) to authenticated;

-- Source: draft-005-capacity.sql
-- Explicit date-specific planned working minutes. Missing is unknown, not zero.
-- Only a trusted administrative import may write; no employee/PM direct access.
create table public.work_capacity_schedule (
  employee_id uuid not null references public.work_principals(employee_id),
  work_date date not null check (work_date between date '1900-01-01' and date '9998-12-31'),
  scheduled_minutes integer not null check (scheduled_minutes between 0 and 1440),
  primary key(employee_id,work_date)
);
alter table public.work_capacity_schedule enable row level security;
revoke all on public.work_capacity_schedule from public,anon,authenticated;

-- Return only net available minutes before company closures; never return leave type,
-- reason, evidence, individual requests or raw schedule. Historical-only and disabled
-- roster members receive null, not current personal availability.
create function public.work_project_week_capacity(p_project uuid,p_week_start date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with scope as materialized (
    select p.id,public.work_actor() as actor,public.work_can_manage(p.id) as manager from public.work_projects p
    where p.id=p_project and public.work_actor() is not null
      and (public.work_can_manage(p.id) or public.work_is_member(p.id))
      and p_week_start between date '1900-01-01' and date '9998-12-25'
      and extract(isodow from p_week_start)=1
  ), roster as materialized (
    select r.employee_id from scope s cross join lateral public.work_project_roster(s.id) r
  ), eligible as materialized (
    select m.employee_id from public.work_project_members m join scope s on s.id=m.project_id
    join public.work_principals p using(employee_id)
    join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    join public.app_users u on u.id=p.user_id
    join roster r on r.employee_id=m.employee_id
    where p.enabled and e.status='active' and u.is_active is true
  ), person_days as materialized (
    select r.employee_id,p_week_start+g.n as work_date,(e.employee_id is not null) as eligible
    from roster r cross join generate_series(0,6) g(n) left join eligible e using(employee_id)
    where (select count(*) from roster)<=2000
  ), net as (
    select d.employee_id,d.work_date,
      case when not d.eligible then null
        when cs.scheduled_minutes=0 then 0
        when cs.scheduled_minutes is null or coalesce(l.unknown,false) then null
        else round(cs.scheduled_minutes*(1-least(1::numeric,coalesce(l.fraction,0))))::integer
      end as net_minutes
    from person_days d
    left join public.work_capacity_schedule cs on d.eligible and cs.employee_id=d.employee_id and cs.work_date=d.work_date
    left join lateral (
      select bool_or(f.fraction is null) as unknown,sum(f.fraction) as fraction
      from (
        select case
          when lt.key in ('wfh','onsite','event') then 0::numeric
          when lt.key is null then null
          when lr.start_date=lr.end_date and lr.total_days=0.5 then 0.5::numeric
          when not lr.is_half_day and lr.total_days=(lr.end_date-lr.start_date+1) then 1::numeric
          else null
        end as fraction
        from public.leave_requests lr left join public.leave_types lt on lt.id=lr.leave_type_id
        where d.eligible and lr.employee_id=d.employee_id and lr.status='approved'
          and lr.start_date<=d.work_date and lr.end_date>=d.work_date
      ) f
    ) l on true
  )
  select case when (select count(*) from roster)>2000 then null else
    jsonb_build_object('complete',true,'actorId',s.actor,'projectId',s.id,'weekStart',p_week_start,'mode',case when s.manager then 'manager' else 'employee' end,
      'rows',coalesce((select jsonb_agg(to_jsonb(n) order by n.employee_id,n.work_date) from net n),'[]'::jsonb))
  end from scope s
$$;
revoke all on function public.work_project_week_capacity(uuid,date) from public,anon,authenticated;
grant execute on function public.work_project_week_capacity(uuid,date) to authenticated;
-- One stable statement for both scoped reads: do not mix an earlier manager
-- snapshot with a later employee capacity read after a concurrent role change.
create function public.work_project_workspace_snapshot(p_project uuid,p_week_start date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with data as materialized (
    select public.work_project_snapshot(p_project) as work,
      public.work_project_week_capacity(p_project,p_week_start) as capacity
  )
  select case when work is null or capacity is null
    or work->>'actorId' is distinct from capacity->>'actorId'
    or work->>'mode' is distinct from capacity->>'mode'
    or work->'projects'->0->>'id' is distinct from capacity->>'projectId'
    then null else jsonb_build_object('work',work,'capacity',capacity) end
  from data
$$;
revoke all on function public.work_project_workspace_snapshot(uuid,date) from public,anon,authenticated;
grant execute on function public.work_project_workspace_snapshot(uuid,date) to authenticated;

-- Source: draft-006-project-directory.sql
-- Invoker + existing RLS, no HR fields; complete or unavailable, never truncate.
create function public.work_project_directory() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with actor as materialized (select public.work_actor() as id),
  projects as materialized (
    select p.id,p.name,case when public.work_can_manage(p.id) then 'manager' else 'employee' end as mode
    from public.work_projects p cross join actor a
    where a.id is not null and (public.work_can_manage(p.id) or public.work_is_member(p.id))
    limit 2001
  )
  select case when a.id is null or (select count(*) from projects)>2000 then null
    else jsonb_build_object('complete',true,'actorId',a.id,'projects',
      coalesce((select jsonb_agg(to_jsonb(p) order by p.name,p.id) from projects p),'[]'::jsonb)) end
  from actor a
$$;
revoke all on function public.work_project_directory() from public,anon,authenticated;
grant execute on function public.work_project_directory() to authenticated;

-- Source: draft-007-project-role-admin.sql
create table public.work_membership_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.work_projects(id),
  employee_id uuid not null references public.work_principals(employee_id),
  actor_user_id uuid not null references auth.users(id),
  actor_employee_id uuid not null references public.work_principals(employee_id),
  old_role text check (old_role in ('pm','member')),
  new_role text not null check (new_role in ('pm','member')),
  created_at timestamptz not null default now()
);
alter table public.work_membership_events enable row level security;
revoke all on public.work_membership_events from public,anon,authenticated;
grant select on public.work_membership_events to authenticated;
create policy work_membership_event_read on public.work_membership_events for select to authenticated
  -- NULL project can never match a membership; only the verified Work owner passes.
  using (public.work_can_manage(null::uuid));

create function public.work_set_project_role(p_project uuid,p_employee uuid,p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=public.work_actor(); previous_role text;
begin
  if actor is null or not exists(select 1 from public.work_principals p
    where p.employee_id=actor and p.is_work_owner) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if p_role is null or p_role not in ('pm','member') then
    raise exception 'Invalid project role' using errcode='22023';
  end if;
  -- Serialize membership changes in the same project, including first enrollment.
  perform 1 from public.work_projects where id=p_project for update;
  if not found then raise exception 'Work access denied' using errcode='42501'; end if;
  -- Recheck owner after waiting; never use legacy HR owner as authority.
  if public.work_actor() is distinct from actor or not exists(select 1 from public.work_principals p
    where p.employee_id=actor and p.is_work_owner) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select role into previous_role from public.work_project_members
    where project_id=p_project and employee_id=p_employee for update;
  if previous_role is not distinct from p_role then return; end if;
  -- A downgrade is safe even for a suspended principal; new grants require active identity.
  if previous_role is distinct from 'pm' or p_role <> 'member' then
    if not exists(select 1 from public.work_principals p
      join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
      join public.app_users u on u.id=p.user_id
      where p.employee_id=p_employee and p.enabled and e.status='active' and u.is_active is true) then
      raise exception 'Work access denied' using errcode='42501';
    end if;
  end if;
  insert into public.work_project_members(project_id,employee_id,role)
    values(p_project,p_employee,p_role)
    on conflict(project_id,employee_id) do update set role=excluded.role;
  insert into public.work_membership_events(project_id,employee_id,actor_user_id,actor_employee_id,old_role,new_role)
    values(p_project,p_employee,auth.uid(),actor,previous_role,p_role);
end $$;
revoke all on function public.work_set_project_role(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.work_set_project_role(uuid,uuid,text) to authenticated;

-- Owner-only minimal roster for membership administration. No auth IDs, HR details
-- or leave data; inactive existing members remain visible for safe downgrade.
create function public.work_owner_project_roster(p_project uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with scope as materialized (
    select p.id,public.work_actor() as actor from public.work_projects p
    where p.id=p_project and public.work_can_manage(null::uuid)
  ), candidates as materialized (
    select p.employee_id as "employeeId",
      coalesce(nullif(btrim(e.nickname),''),nullif(btrim(e.first_name),''),'พนักงาน') as label,
      m.role,coalesce(p.enabled and e.status='active' and u.is_active is true,false) as active
    from scope s cross join public.work_principals p
    left join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    left join public.app_users u on u.id=p.user_id
    left join public.work_project_members m on m.project_id=s.id and m.employee_id=p.employee_id
    where m.role is not null or (p.enabled and e.status='active' and u.is_active is true)
    limit 2001
  )
  select case when (select count(*) from candidates)>2000 then null
    else jsonb_build_object('complete',true,'actorId',s.actor,'projectId',s.id,'rows',
      coalesce((select jsonb_agg(to_jsonb(c) order by c.label,c."employeeId") from candidates c),'[]'::jsonb)) end
  from scope s
$$;
revoke all on function public.work_owner_project_roster(uuid) from public,anon,authenticated;
grant execute on function public.work_owner_project_roster(uuid) to authenticated;

-- Browser writes must not overwrite a concurrently changed role from a stale form.
create function public.work_change_project_role(p_project uuid,p_employee uuid,p_role text,p_expected_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare previous_role text;
begin
  if not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if p_expected_role is not null and p_expected_role not in ('pm','member') then
    raise exception 'Invalid expected role' using errcode='22023';
  end if;
  perform 1 from public.work_projects where id=p_project for update;
  if not found or not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select role into previous_role from public.work_project_members
    where project_id=p_project and employee_id=p_employee;
  if previous_role is distinct from p_expected_role then
    -- A stale form is a business conflict, not a retryable serialization failure.
    raise exception 'Membership changed; reload' using errcode='PT409';
  end if;
  perform public.work_set_project_role(p_project,p_employee,p_role);
end $$;
revoke all on function public.work_change_project_role(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.work_change_project_role(uuid,uuid,text,text) to authenticated;

-- Source: draft-008-enrollment.sql
create table public.work_enrollment_events (
  id bigint generated always as identity primary key,
  employee_id uuid not null references public.work_principals(employee_id),
  actor_employee_id uuid not null references public.work_principals(employee_id),
  actor_user_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(employee_id)
);
alter table public.work_enrollment_events enable row level security;
revoke all on public.work_enrollment_events from public,anon,authenticated;
grant select on public.work_enrollment_events to authenticated;
create policy work_enrollment_event_read on public.work_enrollment_events for select to authenticated
 using (public.work_can_manage(null::uuid));

create function public.work_owner_enrollment_candidates() returns jsonb
language sql stable security definer set search_path = '' as $$
 with scope as materialized (
   select public.work_actor() as actor where public.work_can_manage(null::uuid)
 ), candidates as materialized (
   select e.id as "employeeId",
     coalesce(nullif(btrim(e.nickname),''),nullif(btrim(e.first_name),''),'พนักงาน') as label
   from scope s cross join public.employees e
   join public.app_users u on u.id=e.user_id
   join auth.users a on a.id=e.user_id
   where e.status='active' and u.is_active is true
     and not exists(select 1 from public.employees other where other.user_id=e.user_id and other.id<>e.id)
     and not exists(select 1 from public.work_principals p where p.employee_id=e.id or p.user_id=e.user_id)
   limit 2001
 )
 select case when (select count(*) from candidates)>2000 then null
 else jsonb_build_object('complete',true,'actorId',s.actor,'rows',
   coalesce((select jsonb_agg(to_jsonb(c) order by c.label,c."employeeId") from candidates c),'[]'::jsonb)) end
 from scope s
$$;
revoke all on function public.work_owner_enrollment_candidates() from public,anon,authenticated;
grant execute on function public.work_owner_enrollment_candidates() to authenticated;

create function public.work_enroll_employee(p_employee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=public.work_actor(); target_user uuid;
begin
 if actor is null or not public.work_can_manage(null::uuid) then
   raise exception 'Work access denied' using errcode='42501';
 end if;
 -- Lock the target identity and account; never take a user id or owner bit from the caller.
 select e.user_id into target_user from public.employees e
 join public.app_users u on u.id=e.user_id
 join auth.users a on a.id=e.user_id
 where e.id=p_employee and e.status='active' and u.is_active is true
 for update of e,u;
 if not found or public.work_actor() is distinct from actor or not public.work_can_manage(null::uuid) then
   raise exception 'Work access denied' using errcode='42501';
 end if;
 if exists(select 1 from public.employees e where e.user_id=target_user and e.id<>p_employee) then
   raise exception 'Work access denied' using errcode='42501';
 end if;
 -- Do not re-enable disabled principals or reinterpret a mismatched identity.
 if exists(select 1 from public.work_principals p where p.employee_id=p_employee or p.user_id=target_user) then
   raise exception 'Already enrolled or identity changed; reload' using errcode='PT409';
 end if;
 insert into public.work_principals(user_id,employee_id,enabled,is_work_owner)
 values(target_user,p_employee,true,false);
 insert into public.work_enrollment_events(employee_id,actor_employee_id,actor_user_id)
 values(p_employee,actor,auth.uid());
end $$;
revoke all on function public.work_enroll_employee(uuid) from public,anon,authenticated;
grant execute on function public.work_enroll_employee(uuid) to authenticated;

-- Source: draft-009-project-creation.sql
create table public.work_project_creation_events (
  project_id uuid primary key references public.work_projects(id),
  actor_user_id uuid not null references auth.users(id),
  actor_employee_id uuid not null references public.work_principals(employee_id),
  project_name text not null,
  created_at timestamptz not null default now()
);
alter table public.work_project_creation_events enable row level security;
revoke all on public.work_project_creation_events from public,anon,authenticated;
grant select on public.work_project_creation_events to authenticated;
create policy work_project_creation_event_read on public.work_project_creation_events for select to authenticated
  using (public.work_can_manage(null::uuid));
-- The client-generated UUID is the project ID and idempotency key. A retry with
-- the same actor and normalized name returns the same project, never a new event.
create function public.work_create_project(p_request uuid,p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=public.work_actor(); created uuid; clean text:=btrim(p_name);
begin
  if actor is null or not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if p_request is null or clean is null or length(clean) not between 1 and 160 or clean ~ '[[:cntrl:]]' then
    raise exception 'Invalid project' using errcode='22023';
  end if;
  insert into public.work_projects(id,name) values(p_request,clean)
    on conflict(id) do nothing returning id into created;
  if public.work_actor() is distinct from actor or not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if created is null then
    if exists(select 1 from public.work_project_creation_events e join public.work_projects p on p.id=e.project_id
      where e.project_id=p_request and e.actor_user_id=auth.uid() and e.actor_employee_id=actor
        and e.project_name=clean and p.name=clean) then return p_request; end if;
    raise exception 'Project request already used' using errcode='PT409';
  end if;
  insert into public.work_project_creation_events(project_id,actor_user_id,actor_employee_id,project_name)
    values(created,auth.uid(),actor,clean);
  return created;
end $$;
revoke all on function public.work_create_project(uuid,text) from public,anon,authenticated;
grant execute on function public.work_create_project(uuid,text) to authenticated;

-- Source: draft-010-schedule-provisioning.sql
create table public.work_capacity_schedule_events (
  id bigint generated always as identity primary key,
  employee_id uuid not null references public.work_principals(employee_id),
  work_date date not null,
  actor_employee_id uuid not null references public.work_principals(employee_id),
  actor_user_id uuid not null references auth.users(id),
  old_minutes integer check (old_minutes between 0 and 1440),
  new_minutes integer check (new_minutes between 0 and 1440),
  created_at timestamptz not null default now(),
  check (old_minutes is distinct from new_minutes)
);
alter table public.work_capacity_schedule_events enable row level security;
revoke all on public.work_capacity_schedule_events from public,anon,authenticated;
grant select on public.work_capacity_schedule_events to authenticated;
create policy work_capacity_schedule_event_read on public.work_capacity_schedule_events
  for select to authenticated using (public.work_can_manage(null::uuid));

-- Minimal global directory, independent of existing project membership.
create function public.work_owner_schedule_roster() returns jsonb
language sql stable security definer set search_path = '' as $schedule_roster$
  with scope as materialized (
    select public.work_actor() as actor where public.work_can_manage(null::uuid)
  ), candidates as materialized (
    select p.employee_id as "employeeId",
      coalesce(nullif(btrim(e.nickname),''),nullif(btrim(e.first_name),''),'พนักงาน') as label
    from scope s cross join public.work_principals p
    join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    join public.app_users u on u.id=p.user_id
    where p.enabled and e.status='active' and u.is_active is true
    limit 2001
  )
  select case when (select count(*) from candidates)>2000 then null
    else jsonb_build_object('complete',true,'actorId',s.actor,'rows',
      coalesce((select jsonb_agg(to_jsonb(c) order by c.label,c."employeeId") from candidates c),'[]'::jsonb)) end
  from scope s
$schedule_roster$;
revoke all on function public.work_owner_schedule_roster() from public,anon,authenticated;
grant execute on function public.work_owner_schedule_roster() to authenticated;

-- Only a current Work owner may see raw schedules; PMs retain the net scoped RPC.
create function public.work_owner_week_schedule(p_employee uuid,p_week_start date) returns jsonb
language sql stable security definer set search_path = '' as $$
  with target as (
    select p.employee_id from public.work_principals p
    join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
    join public.app_users u on u.id=p.user_id
    where p.employee_id=p_employee and p.enabled and e.status='active' and u.is_active is true
      and public.work_can_manage(null::uuid)
      and p_week_start between date '1900-01-01' and date '9998-12-25'
      and extract(isodow from p_week_start)=1
  )
  select jsonb_build_object('complete',true,'actorId',public.work_actor(),'employeeId',t.employee_id,'weekStart',p_week_start,
    'minutes',(select jsonb_agg(s.scheduled_minutes order by d.n)
      from generate_series(0,6) d(n) left join public.work_capacity_schedule s
        on s.employee_id=t.employee_id and s.work_date=p_week_start+d.n))
  from target t
$$;
revoke all on function public.work_owner_week_schedule(uuid,date) from public,anon,authenticated;
grant execute on function public.work_owner_week_schedule(uuid,date) to authenticated;

-- Arrays are Monday..Sunday, exactly seven integer minutes or explicit JSON null.
-- Compare all expected values before any write. Lock verified actor and target
-- identity rows; calls for the same employee serialize, including empty schedules.
-- Future trusted imports must use the same boundary, not concurrent raw table writes.
create function public.work_set_week_schedule(p_employee uuid,p_week_start date,p_expected jsonb,p_minutes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid; target uuid; i integer; d date; v jsonb; expected integer; desired integer;
  current_minutes integer; old_values integer[]:=array[]::integer[]; new_values integer[]:=array[]::integer[];
begin
  select p.employee_id into actor from public.work_principals p
  join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
  join public.app_users u on u.id=p.user_id
  where p.user_id=auth.uid() and p.enabled and p.is_work_owner and e.status='active' and u.is_active is true
  for update of p,e,u;
  if not found then raise exception 'Work access denied' using errcode='42501'; end if;
  if p_week_start is null or p_week_start not between date '1900-01-01' and date '9998-12-25'
     or extract(isodow from p_week_start)<>1
     or jsonb_typeof(p_expected) is distinct from 'array' or jsonb_typeof(p_minutes) is distinct from 'array' then
    raise exception 'Invalid schedule' using errcode='22023';
  end if;
  if jsonb_array_length(p_expected)<>7 or jsonb_array_length(p_minutes)<>7 then
    raise exception 'Invalid schedule' using errcode='22023';
  end if;
  for i in 0..6 loop
    v:=p_expected->i;
    if v='null'::jsonb then expected:=null;
    elsif jsonb_typeof(v)='number' and v::text ~ '^(0|[1-9][0-9]{0,3})$' then expected:=(v::text)::integer;
    else raise exception 'Invalid schedule' using errcode='22023'; end if;
    v:=p_minutes->i;
    if v='null'::jsonb then desired:=null;
    elsif jsonb_typeof(v)='number' and v::text ~ '^(0|[1-9][0-9]{0,3})$' then desired:=(v::text)::integer;
    else raise exception 'Invalid schedule' using errcode='22023'; end if;
    if expected>1440 or desired>1440 then raise exception 'Invalid schedule' using errcode='22023'; end if;
    old_values:=array_append(old_values,expected); new_values:=array_append(new_values,desired);
  end loop;
  select p.employee_id into target from public.work_principals p
  join public.employees e on e.id=p.employee_id and e.user_id=p.user_id
  join public.app_users u on u.id=p.user_id
  where p.employee_id=p_employee and p.enabled and e.status='active' and u.is_active is true
  for update of p,e,u;
  if not found then raise exception 'Work access denied' using errcode='42501'; end if;
  for i in 1..7 loop
    d:=p_week_start+(i-1);
    select s.scheduled_minutes into current_minutes from public.work_capacity_schedule s
      where s.employee_id=target and s.work_date=d;
    if current_minutes is distinct from old_values[i] then
      raise exception 'Schedule changed; reload' using errcode='PT409';
    end if;
  end loop;
  for i in 1..7 loop
    if old_values[i] is distinct from new_values[i] then
      d:=p_week_start+(i-1);
      if new_values[i] is null then
        delete from public.work_capacity_schedule where employee_id=target and work_date=d;
      else
        insert into public.work_capacity_schedule(employee_id,work_date,scheduled_minutes)
        values(target,d,new_values[i]) on conflict(employee_id,work_date)
        do update set scheduled_minutes=excluded.scheduled_minutes;
      end if;
      insert into public.work_capacity_schedule_events(employee_id,work_date,actor_employee_id,actor_user_id,old_minutes,new_minutes)
      values(target,d,actor,auth.uid(),old_values[i],new_values[i]);
    end if;
  end loop;
end $$;
revoke all on function public.work_set_week_schedule(uuid,date,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.work_set_week_schedule(uuid,date,jsonb,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
