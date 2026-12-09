-- DRAFT ONLY: first project creation by a verified Work owner. No HR writes.
begin;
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
commit;
