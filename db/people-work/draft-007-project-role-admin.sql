-- DRAFT ONLY: owner-controlled project membership and role changes.
-- No global Work owner enrollment, principal creation, or HR writes.
begin;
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
commit;
