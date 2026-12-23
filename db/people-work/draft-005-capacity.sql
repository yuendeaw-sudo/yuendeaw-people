-- DRAFT ONLY. Isolated QA first; no live installation, schedule seeding or HR policy changes.
begin;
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
commit;
