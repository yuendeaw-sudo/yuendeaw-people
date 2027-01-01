-- Rollback for 0036_work_project_types.sql. Run only on a database where 0036 ran.
-- Removes the type catalog, per-project type rows and the typed-create RPC.
-- Projects and tasks created through it STAY as ordinary Work projects and tasks
-- (work_projects / work_tasks / work_task_events are 0027 tables and are not touched).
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
