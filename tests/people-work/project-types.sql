-- Disposable synthetic PostgreSQL fixture ONLY. Never execute against People production.
-- WORK-TYPES-1: 0036 project types. Creates each of the 4 types (6 templates) and checks
-- starter tasks, idempotency, input checks, owner-only writes and read scope.
-- WORK-TYPES-2: 0037 on top (defaults from the template row, program-only keys, full retry match).
\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.uid() to authenticated,anon;
create table public.employees(id uuid primary key,user_id uuid,status text not null,first_name text,nickname text);
create table public.app_users(id uuid primary key,is_owner boolean not null,is_active boolean not null default true);
create table public.leave_types(id uuid primary key,key text not null);
create table public.leave_requests(id uuid primary key default gen_random_uuid(),employee_id uuid not null references public.employees(id),
 leave_type_id uuid not null references public.leave_types(id),start_date date not null,end_date date not null,is_half_day boolean not null default false,
 total_days numeric(5,1) not null,status text not null,reason text);
\ir ../../supabase/migrations/0027_people_work_initial.sql
\ir ../../supabase/migrations/0036_work_project_types.sql
\ir ../../supabase/migrations/0037_work_project_type_fixes.sql
-- IDs are invented exclusively for this test; they do not represent staff.
insert into auth.users select ('10000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,5) i;
insert into public.employees(id,user_id,status) select ('20000000-0000-0000-0000-00000000000'||i)::uuid,
 ('10000000-0000-0000-0000-00000000000'||i)::uuid,'active' from generate_series(1,5) i;
insert into public.app_users select id,true from auth.users; -- deliberately untrusted legacy owner flags
insert into public.work_principals(user_id,employee_id,enabled,is_work_owner)
 select user_id,id,right(id::text,1)<>'5',right(id::text,1)='4' from public.employees;
insert into public.work_projects(id,name) values ('30000000-0000-0000-0000-000000000001','Fixture A');
insert into public.work_project_members values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','pm');

do $$ begin
 if (select count(*) from public.work_project_types)<>4 or (select count(*) from public.work_project_templates)<>6
   or (select count(*) from public.work_content_categories)<>6 then raise exception 'Catalog rows missing'; end if;
 if exists(select 1 from public.work_project_templates t where not exists(select 1 from public.work_template_steps s where s.template_key=t.key))
   then raise exception 'Template without steps'; end if;
end $$;

set role authenticated;
-- Owner (fixture 4) creates every template.
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
select public.work_create_typed_project('40000000-0000-0000-0000-000000000001','Fixture show','show',true,'2027-02-14',null,
  '{"venue":"Fixture venue","artist":"Fixture artist","ticket_target":120}');
select public.work_create_typed_project('40000000-0000-0000-0000-000000000002','Fixture show no production','show',false,'2027-02-20',null,'{}');
select public.work_create_typed_project('40000000-0000-0000-0000-000000000003','Fixture posts','content_posts',false,null,
  array['meme','quote','shorts','program','standup_show','show_promo','meme'],'{}');
select public.work_create_typed_project('40000000-0000-0000-0000-000000000004','Fixture program','program',true,'2027-03-01',null,'{"host":"Fixture host"}');
select public.work_create_typed_project('40000000-0000-0000-0000-000000000005','Fixture program short','program',true,'2027-03-08',null,
  '{"episodes_per_shoot":2,"makeup_minutes":45,"call_time":"16:00","secret_characters":false}');
select public.work_create_typed_project('40000000-0000-0000-0000-000000000006','Fixture hire','client_hire',false,'2027-01-30',null,'{"customer":"Fixture customer"}');
select public.work_create_typed_project('40000000-0000-0000-0000-000000000007','Fixture concept','client_concept',false,'2027-04-01',null,'{"brief":"Fixture brief"}');
select public.work_create_typed_project('40000000-0000-0000-0000-000000000008','Fixture sponsor','client_sponsor',true,null,null,'{"brand":"Fixture brand"}');
-- Same request again = same project, no extra rows.
select public.work_create_typed_project('40000000-0000-0000-0000-000000000001','Fixture show','show',true,'2027-02-14',null,
  '{"venue":" Fixture venue ","artist":"Fixture artist","ticket_target":120}') as again \gset
do $$
declare expect jsonb := '{"40000000-0000-0000-0000-000000000001":12,"40000000-0000-0000-0000-000000000002":11,
  "40000000-0000-0000-0000-000000000003":7,"40000000-0000-0000-0000-000000000004":13,"40000000-0000-0000-0000-000000000005":11,
  "40000000-0000-0000-0000-000000000006":4,"40000000-0000-0000-0000-000000000007":7,"40000000-0000-0000-0000-000000000008":8}';
  k text; v jsonb; got integer;
begin
 for k, v in select * from jsonb_each(expect) loop
  select count(*) into got from public.work_tasks where project_id=k::uuid;
  if got<>(v::text)::integer then raise exception 'Project % has % tasks, expected %',k,got,v; end if;
  if (select count(*) from public.work_project_task_steps where project_id=k::uuid)<>got then raise exception 'Step rows % wrong',k; end if;
  if (select count(*) from public.work_task_events e join public.work_tasks t on t.id=e.task_id where t.project_id=k::uuid and e.event_type='created')<>got
   then raise exception 'Created events % wrong',k; end if;
 end loop;
 if (select count(*) from public.work_project_creation_events where project_id::text like '40000000%')<>8 then raise exception 'Creation audit wrong'; end if;
 if (select count(*) from public.work_project_profiles)<>8 then raise exception 'Profiles wrong'; end if;
 -- production off drops the estimate step and nothing else
 if exists(select 1 from public.work_project_task_steps where project_id='40000000-0000-0000-0000-000000000002' and position=2)
   or not exists(select 1 from public.work_project_task_steps where project_id='40000000-0000-0000-0000-000000000001' and position=2)
   then raise exception 'Production flag ignored'; end if;
 -- anchor day: show due at the end of show day (Bangkok)
 if (select t.due_at from public.work_tasks t join public.work_project_task_steps s on s.task_id=t.id
     where s.project_id='40000000-0000-0000-0000-000000000001' and s.position=10)<>'2027-02-14 23:59+07'
   or (select count(*) from public.work_tasks where project_id='40000000-0000-0000-0000-000000000001' and due_at is not null)<>1
   then raise exception 'Show anchor wrong'; end if;
 -- program: defaults stored, 4 edit tasks EP1..EP4, shoot = 60 makeup + 4 x 30 from 10:00
 if (select settings from public.work_project_profiles where project_id='40000000-0000-0000-0000-000000000004')
    <>'{"episode_minutes":30,"episodes_per_shoot":4,"call_time":"10:00","makeup_minutes":60,"secret_characters":true,"host":"Fixture host"}'::jsonb
   then raise exception 'Program defaults wrong'; end if;
 if (select string_agg(t.title,'|' order by s.episode) from public.work_tasks t join public.work_project_task_steps s on s.task_id=t.id
     where s.project_id='40000000-0000-0000-0000-000000000004' and s.position=9)<>'ตัดต่อ EP1|ตัดต่อ EP2|ตัดต่อ EP3|ตัดต่อ EP4'
   then raise exception 'Per-episode tasks wrong'; end if;
 if (select t.estimate_minutes||' '||t.due_at::text from public.work_tasks t join public.work_project_task_steps s on s.task_id=t.id
     where s.project_id='40000000-0000-0000-0000-000000000004' and s.position=8)
    <>'180 '||('2027-03-01 13:00+07'::timestamptz)::text then raise exception 'Shoot plan wrong'; end if;
 if (select t.estimate_minutes||' '||t.due_at::text from public.work_tasks t join public.work_project_task_steps s on s.task_id=t.id
     where s.project_id='40000000-0000-0000-0000-000000000005' and s.position=8)
    <>'105 '||('2027-03-08 17:45+07'::timestamptz)::text then raise exception 'Edited shoot plan wrong'; end if;
 -- content: 6 distinct categories, no estimate step, client/show rows have none
 if (select count(*) from public.work_project_categories where project_id='40000000-0000-0000-0000-000000000003')<>6
   or (select count(*) from public.work_project_categories)<>6 then raise exception 'Categories wrong'; end if;
 -- sponsor with production gets the estimate step
 if not exists(select 1 from public.work_project_task_steps where project_id='40000000-0000-0000-0000-000000000008' and position=2)
   then raise exception 'Sponsor estimate missing'; end if;
 -- tasks are owner-managed (not self-editable) and unassigned
 if exists(select 1 from public.work_tasks where project_id::text like '40000000%' and (self_editable or status<>'backlog'))
   or exists(select 1 from public.work_task_assignments where project_id::text like '40000000%') then raise exception 'Starter task shape wrong'; end if;
end $$;
select :'again' = '40000000-0000-0000-0000-000000000001' as same_project \gset
\if :same_project
\else
  select 1/0; -- idempotent retry returned another project
\endif

do $$ begin
 begin perform public.work_create_typed_project('40000000-0000-0000-0000-000000000001','Fixture show','content_posts',false,null,array['meme'],'{}');
   raise exception 'Template swap on retry allowed'; exception when sqlstate 'PT409' then null; end;
 -- 0037: a retry must match every field, not only name + template
 begin perform public.work_create_typed_project('40000000-0000-0000-0000-000000000001','Fixture show','show',false,'2027-02-14',null,
   '{"venue":"Fixture venue","artist":"Fixture artist","ticket_target":120}');
   raise exception 'Retry with other production flag allowed'; exception when sqlstate 'PT409' then null; end;
 begin perform public.work_create_typed_project('40000000-0000-0000-0000-000000000001','Fixture show','show',true,'2027-02-15',null,
   '{"venue":"Fixture venue","artist":"Fixture artist","ticket_target":120}');
   raise exception 'Retry with other date allowed'; exception when sqlstate 'PT409' then null; end;
 begin perform public.work_create_typed_project('40000000-0000-0000-0000-000000000001','Fixture show','show',true,'2027-02-14',null,'{}');
   raise exception 'Retry with other settings allowed'; exception when sqlstate 'PT409' then null; end;
 begin perform public.work_create_typed_project('40000000-0000-0000-0000-000000000003','Fixture posts','content_posts',false,null,array['meme'],'{}');
   raise exception 'Retry with other categories allowed'; exception when sqlstate 'PT409' then null; end;
 if public.work_create_typed_project('40000000-0000-0000-0000-000000000003','Fixture posts','content_posts',false,null,
     array['show_promo','standup_show','program','shorts','quote','meme'],'{}')<>'40000000-0000-0000-0000-000000000003'
   then raise exception 'Identical content retry refused'; end if;
 if public.work_create_typed_project('40000000-0000-0000-0000-000000000004','Fixture program','program',true,'2027-03-01',null,
     '{"host":"Fixture host","episode_minutes":30}')<>'40000000-0000-0000-0000-000000000004'
   then raise exception 'Program retry that repeats a default refused'; end if;
 -- 0037: program-only keys are refused on every other template, also when the RPC is called directly
 begin perform public.work_create_typed_project(gen_random_uuid(),'Show call time','show',true,'2027-02-14',null,'{"call_time":"10:00"}');
   raise exception 'Call time on a show allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Hire episodes','client_hire',false,null,null,'{"episodes_per_shoot":2}');
   raise exception 'Episodes on a hire allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Array settings','show',true,null,null,'[]');
   raise exception 'Array settings allowed'; exception when invalid_parameter_value then null; end;
 begin update public.work_project_templates set settings_defaults='{}';
   raise exception 'Direct defaults edit allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'No categories','content_posts',false,null,'{}','{}');
   raise exception 'Content without categories allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Bad category','content_posts',false,null,array['nope'],'{}');
   raise exception 'Unknown category allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Show with categories','show',true,null,array['meme'],'{}');
   raise exception 'Categories on a show allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Sponsor day','client_sponsor',false,'2027-01-10',null,'{}');
   raise exception 'Anchor on a template without one allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Bad key','show',true,null,null,'{"owner_override":true}');
   raise exception 'Unknown setting allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Bad time','program',true,null,null,'{"call_time":"25:00"}');
   raise exception 'Bad call time allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Bad episodes','program',true,null,null,'{"episodes_per_shoot":40}');
   raise exception 'Too many episodes allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Unknown','studio',false,null,null,'{}');
   raise exception 'Unknown template allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'','show',true,null,null,'{}');
   raise exception 'Empty name allowed'; exception when invalid_parameter_value then null; end;
 begin insert into public.work_project_types(key,label,color,sort) values('hack','x','#000000',9);
   raise exception 'Direct catalog write allowed'; exception when insufficient_privilege then null; end;
 begin update public.work_template_steps set title='x';
   raise exception 'Direct step edit allowed'; exception when insufficient_privilege then null; end;
 begin delete from public.work_project_profiles;
   raise exception 'Direct profile delete allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_clean_project_settings('show','{}');
   raise exception 'Settings helper callable'; exception when insufficient_privilege then null; end;
end $$;

-- A project PM is not the Work owner: no typed create.
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ begin
 begin perform public.work_create_typed_project(gen_random_uuid(),'PM try','show',true,null,null,'{}');
   raise exception 'PM typed create allowed'; exception when insufficient_privilege then null; end;
 if (select count(*) from public.work_project_types)<>4 or (select count(*) from public.work_template_steps)<50 then raise exception 'Enabled principal cannot read catalog'; end if;
 if (select count(*) from public.work_project_profiles)<>0 then raise exception 'Profile of another project leaked'; end if;
end $$;
reset role;
insert into public.work_project_members values ('40000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002','member');
set role authenticated;
-- A member sees its own project's type and categories, not task steps of unassigned tasks.
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 if (select count(*) from public.work_project_profiles)<>1 or (select count(*) from public.work_project_categories)<>6 then raise exception 'Member read scope wrong'; end if;
 if (select count(*) from public.work_project_task_steps)<>0 then raise exception 'Unassigned task steps leaked to member'; end if;
end $$;
-- Disabled principal and anonymous callers see nothing.
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin
 if (select count(*) from public.work_project_types)<>0 or (select count(*) from public.work_project_profiles)<>0 then raise exception 'Disabled principal read catalog'; end if;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Disabled','show',true,null,null,'{}');
   raise exception 'Disabled create allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform 1 from public.work_project_types; raise exception 'Anon catalog read allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_create_typed_project(gen_random_uuid(),'Anon','show',true,null,null,'{}');
   raise exception 'Anon create allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 0037: a new default is a row change, not a deploy; a broken default row is refused.
update public.work_project_templates set settings_defaults = settings_defaults || '{"makeup_minutes":90}' where key='program';
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
select public.work_create_typed_project('40000000-0000-0000-0000-000000000009','Fixture program new default','program',true,'2027-03-15',null,'{}');
reset role;
do $$ begin
 if (select settings->>'makeup_minutes' from public.work_project_profiles where project_id='40000000-0000-0000-0000-000000000009')<>'90'
   or (select t.estimate_minutes from public.work_tasks t join public.work_project_task_steps s on s.task_id=t.id
       where s.project_id='40000000-0000-0000-0000-000000000009' and s.position=8)<>210 then raise exception 'Row default not used'; end if;
 if (select settings->>'makeup_minutes' from public.work_project_profiles where project_id='40000000-0000-0000-0000-000000000004')<>'60'
   then raise exception 'Existing project changed with the default'; end if;
 begin update public.work_project_templates set settings_defaults='{"secret_characters":true}' where key='program';
   perform public.work_create_typed_project(gen_random_uuid(),'x','program',true,null,null,'{}');
   raise exception 'Program without shoot-plan defaults allowed';
 exception when invalid_parameter_value then null; end;
end $$;

-- Rollback 0037 first: the 0036 bodies come back, the defaults column goes, rows stay.
\ir ../../supabase/rollback/0037_work_project_type_fixes_down.sql
do $$ begin
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='work_project_templates' and column_name='settings_defaults')
   then raise exception '0037 rollback left settings_defaults'; end if;
 if (select count(*) from public.work_project_profiles)<>9 then raise exception '0037 rollback touched profiles'; end if;
 if position('is distinct from ''program''' in pg_get_functiondef('public.work_clean_project_settings(text,jsonb)'::regprocedure))>0
   then raise exception '0037 rollback kept the new cleaner'; end if;
end $$;
-- Rollback leaves projects and tasks as ordinary Work rows.
\ir ../../supabase/rollback/0036_work_project_types_down.sql
do $$ begin
 if to_regclass('public.work_project_profiles') is not null or to_regclass('public.work_project_types') is not null
   or to_regprocedure('public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb)') is not null then raise exception 'Rollback incomplete'; end if;
 if (select count(*) from public.work_projects where id::text like '40000000%')<>9 or (select count(*) from public.work_tasks)<>86 then raise exception 'Rollback touched 0027 rows'; end if;
end $$;
-- And 0036 + 0037 apply cleanly again after the rollback.
\ir ../../supabase/migrations/0036_work_project_types.sql
\ir ../../supabase/migrations/0037_work_project_type_fixes.sql
select 'project-types: ok' as result;
