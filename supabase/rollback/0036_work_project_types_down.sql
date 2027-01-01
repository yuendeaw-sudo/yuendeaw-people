-- Rollback for 0036_work_project_types.sql. Run only on a database where 0036 ran.
-- Removes the type catalog, per-project type rows and the typed-create RPC.
-- Projects and tasks created through it STAY as ordinary Work projects and tasks
-- (work_projects / work_tasks / work_task_events are 0027 tables and are not touched).
-- Lost for good: which type/template each project had, its content categories and the phase
-- name of each starter task (the created-task events keep only the template key and position).
-- Take the CSV backup from the runbook first if that history matters. If 0037 ran, run
-- 0037_work_project_type_fixes_down.sql before this file.
begin;
drop function if exists public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb);
drop function if exists public.work_clean_project_settings(text,jsonb);
drop table if exists public.work_project_task_steps;
drop table if exists public.work_project_categories;
drop table if exists public.work_project_profiles;
drop table if exists public.work_content_categories;
drop table if exists public.work_template_steps;
drop table if exists public.work_project_templates;
drop table if exists public.work_project_types;
commit;
