-- DRAFT ONLY: verified Work owner provisions explicit date-specific schedule.
-- No inferred hours, HR writes or production migration. NULL means unknown.
begin;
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
commit;
