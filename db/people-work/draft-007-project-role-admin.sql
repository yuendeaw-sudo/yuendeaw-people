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
commit;
