-- DRAFT ONLY: project picker; isolated QA before hosted installation.
begin;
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
commit;
