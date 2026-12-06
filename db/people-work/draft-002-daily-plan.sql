-- DRAFT ONLY. Apply after draft-001 in isolated QA; never auto-migrate production.
begin;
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
commit;
