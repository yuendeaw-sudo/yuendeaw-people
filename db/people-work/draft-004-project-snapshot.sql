-- DRAFT ONLY: atomic per-project read snapshot; apply in isolated QA only.
begin;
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
  )
  select case when (select count(*) from tasks)+(select count(*) from assignments)+
    (select count(*) from days)+(select count(*) from reported)+(select count(*) from members)>20000
    then null else jsonb_build_object(
      'complete',true,'actorId',s.actor,'mode',case when s.manager then 'manager' else 'employee' end,
      'projects',jsonb_build_array(jsonb_build_object('id',s.id,'name',s.name)),
      'tasks',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from tasks t),'[]'::jsonb),
      'assignments',coalesce((select jsonb_agg(to_jsonb(a) order by a.task_id,a.employee_id) from assignments a),'[]'::jsonb),
      'days',coalesce((select jsonb_agg(to_jsonb(d) order by d.task_id,d.employee_id,d.work_date) from days d),'[]'::jsonb),
      'reported',coalesce((select jsonb_agg(to_jsonb(d) order by d.task_id,d.employee_id,d.work_date) from reported d),'[]'::jsonb),
      'memberIds',coalesce((select jsonb_agg(m.employee_id order by m.employee_id) from members m),'[]'::jsonb)
    ) end from scope s
$$;
revoke all on function public.work_project_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.work_project_snapshot(uuid) to authenticated;
commit;
