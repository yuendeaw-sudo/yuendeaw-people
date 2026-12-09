-- DRAFT: only execute in an isolated, disposable database until QA and owner approval.
-- Work identity is explicitly enrolled by a trusted administrator; no legacy owner
-- flag or self-editable HR permission grants Work authorization.
begin;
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
commit;
