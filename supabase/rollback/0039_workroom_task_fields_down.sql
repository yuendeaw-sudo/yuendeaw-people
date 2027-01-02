-- Rollback for 0039_workroom_task_fields.sql (plan: SCHEMA.md 8.1 · M4).
-- Brings back the 0038 schema so the 0038 web code keeps working (hours required, everyone on
-- a task equal). One atomic transaction. After it runs:
--   notify pgrst, 'reload schema';
--   select public.work_schema_version();  -- must return 1 again
--   delete from supabase_migrations.schema_migrations where version = '0039';  -- only if 0039 was recorded there
--   (docs/migrations.md "ตารางบันทึกในฐาน"): the registry must not say 0039 is still in place.
--
-- What is folded and how it comes back (SCHEMA 8.1):
--   empty task hours → the sum of its people's hours, or 60 if there are none (kept: it was empty)
--   empty hours of a person → ceil(task hours / people on the task), at least 1 (kept: it was empty)
--   primary / collaborator → everyone equal (role kept)
--   task number, description, priority, "ต้องตรวจ", who turned it off → dropped (kept)
--   archived work that is not finished → cancelled, flag cleared (archive, status and flag kept)
--     No "status" event for this fold (SNOW P1-02 F4): events need a signed-in Work user
--     (actor columns NOT NULL, 0027) and this file runs as admin SQL; the backup row is the record.
--     A status event would also count as "someone moved it" and stop 0039 bringing the status back.
--     While the database sits at 0038, these tasks count as cancelled (SCHEMA 8.1).
--   archived finished work → stays as it is, no longer archived (archive kept)
--   every task and assignment goes to work_rollback_0039_fields / _assignments first; running 0039
--   again restores them for rows nobody changed in between (the current value wins).
-- Kept on purpose: work_assignment_migration_0039, work_rollback_0039_fields, work_rollback_0039_assignments
--   (evidence, owner read only). Their append-only triggers go, as in the 0038 rollback, so QA seed
--   rows can be removed after a rollback (their FK to work_tasks). The 0038 tables keep theirs.
-- Events written after 0039 stay. They use types the 0038 check already allows.
-- Work closed directly (in_progress → done without a check) stays done.
begin;

create temporary table work_0039_down_tasks on commit drop as
select t.id,t.task_no,t.description,t.priority,t.requires_approval,t.approval_waived_by,t.archived_at,t.archived_by,
  t.estimate_minutes is null as estimate_was_null,
  coalesce(t.estimate_minutes,least(greatest(coalesce(nullif((select sum(a.allocation_minutes) from public.work_task_assignments a
    where a.task_id=t.id),0),60),1),100800))::integer as estimate_after,
  t.status,
  case when t.archived_at is not null and t.status not in ('done','cancelled') then 'cancelled' else t.status end as status_after,
  t.is_blocked,t.blocked_reason,t.blocked_at,t.blocked_by
from public.work_tasks t;
insert into public.work_rollback_0039_fields(task_id,task_no,description,priority,requires_approval,approval_waived_by,
    archived_at,archived_by,estimate_was_null,estimate_after_rollback,status_before_rollback,status_after_rollback,
    is_blocked,blocked_reason,blocked_at,blocked_by)
  select id,task_no,description,priority,requires_approval,approval_waived_by,archived_at,archived_by,
    estimate_was_null,estimate_after,status,status_after,is_blocked,blocked_reason,blocked_at,blocked_by
  from work_0039_down_tasks order by id;

create temporary table work_0039_down_assignments on commit drop as
select a.task_id,a.employee_id,a.role,a.allocation_minutes is null as allocation_was_null,
  coalesce(a.allocation_minutes,least(greatest(ceil(p.estimate_after::numeric/count(*) over (partition by a.task_id))::integer,1),100800))
    as allocation_after
from public.work_task_assignments a join work_0039_down_tasks p on p.id=a.task_id;
insert into public.work_rollback_0039_assignments(task_id,employee_id,role,allocation_was_null,allocation_after_rollback)
  select task_id,employee_id,role,allocation_was_null,allocation_after from work_0039_down_assignments order by task_id,employee_id;

-- The guards and functions that only 0039 has.
drop trigger if exists work_tasks_archived_guard on public.work_tasks;
drop function if exists public.work_tasks_archived_guard();
drop trigger if exists work_reset_waiver_on_assign on public.work_task_assignments;
drop function if exists public.work_reset_waiver_on_assign();
drop function if exists public.work_create_task(uuid,text,uuid,timestamptz,text,text,integer,boolean,timestamptz);
drop function if exists public.work_update_task(uuid,jsonb,timestamptz);
drop function if exists public.work_set_primary_assignee(uuid,uuid);
drop function if exists public.work_add_collaborator(uuid,uuid,integer);
drop function if exists public.work_remove_collaborator(uuid,uuid);
drop function if exists public.work_archive_task(uuid);
drop function if exists public.work_restore_task(uuid);
drop function if exists public.work_my_tasks();

-- Fold the data (updated_at stays: nobody did this).
update public.work_tasks t set status=p.status_after,is_blocked=false,blocked_reason=null,blocked_at=null,blocked_by=null
from work_0039_down_tasks p where p.id=t.id and p.status_after<>p.status;
update public.work_tasks t set estimate_minutes=p.estimate_after from work_0039_down_tasks p where p.id=t.id and p.estimate_was_null;
update public.work_task_assignments a set allocation_minutes=p.allocation_after
from work_0039_down_assignments p where p.task_id=a.task_id and p.employee_id=a.employee_id and p.allocation_was_null;

drop index if exists public.work_task_assignments_one_primary;
alter table public.work_task_assignments drop column role, alter column allocation_minutes set not null;
alter table public.work_tasks drop constraint if exists work_tasks_approval_waiver_check,
  drop constraint if exists work_tasks_archive_check,
  drop column task_no,drop column description,drop column priority,drop column requires_approval,
  drop column approval_waived_by,drop column archived_at,drop column archived_by,
  alter column estimate_minutes set not null;
drop sequence if exists public.work_tasks_task_no_seq;

-- The 0027 budget trigger body, unchanged.
create or replace function public.work_check_planned_budget() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.allocation_minutes < coalesce((select sum(d.planned_minutes) from public.work_assignment_days d
    where d.task_id=old.task_id and d.employee_id=old.employee_id),0) then
    raise exception 'Clear or reduce planned days before reducing allocation' using errcode='22023';
  end if;
  return new;
end $$;

create or replace function public.work_schema_version() returns integer
language sql stable set search_path = '' as $$ select 1 $$;

-- The 0038 bodies, unchanged (names, parameters and grants never changed in 0039).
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

-- The 0027 creator (hours required) and the 0037 typed project creator, unchanged: 0039 only
-- added task_no and requires_approval to their events (SNOW P1-02 F1). Same names, parameters and grants.
create or replace function public.work_create_task(p_project uuid,p_title text,p_minutes integer,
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

create or replace function public.work_create_typed_project(p_request uuid,p_name text,p_template text,
  p_has_production boolean,p_anchor date,p_categories text[],p_settings jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); created uuid; clean text := btrim(p_name);
  tpl public.work_project_templates; cfg jsonb; step record; ep integer; episodes integer := 1;
  task uuid; minutes integer; due timestamptz; title text; cats text[];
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
        values(created,title,minutes,due,actor,false) returning id into task;
      insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
        values(task,auth.uid(),actor,'created',jsonb_build_object('status','backlog','estimate_minutes',minutes,
          'start_at',null,'due_at',due,'template',tpl.key,'position',step.position));
      insert into public.work_project_task_steps(task_id,project_id,template_key,position,phase,episode)
        values(task,created,tpl.key,step.position,step.phase,case when step.per_episode then ep end);
    end loop;
  end loop;
  return created;
end $$;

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

do $$
declare tbl text;
begin
  foreach tbl in array array['work_assignment_migration_0039','work_rollback_0039_fields','work_rollback_0039_assignments'] loop
    execute format('drop trigger if exists work_events_append_only on public.%I',tbl);
    execute format('drop trigger if exists work_events_no_truncate on public.%I',tbl);
  end loop;
end $$;

commit;
