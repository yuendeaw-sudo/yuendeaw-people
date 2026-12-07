-- Disposable synthetic PostgreSQL fixture ONLY. Never execute against People production.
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
-- Minimal legacy leave contract; no real staff or evidence.
create table public.leave_types(id uuid primary key,key text not null);
create table public.leave_requests(id uuid primary key default gen_random_uuid(),employee_id uuid not null references public.employees(id),
 leave_type_id uuid not null references public.leave_types(id),start_date date not null,end_date date not null,is_half_day boolean not null default false,
 total_days numeric(5,1) not null,status text not null,reason text);
\ir ../../db/people-work/draft-001-task-boundary.sql
\ir ../../db/people-work/draft-002-daily-plan.sql
\ir ../../db/people-work/draft-003-reported-time.sql
\ir ../../db/people-work/draft-004-project-snapshot.sql
\ir ../../db/people-work/draft-005-capacity.sql
\ir ../../db/people-work/draft-006-project-directory.sql
\ir ../../db/people-work/draft-007-project-role-admin.sql
\ir ../../db/people-work/draft-008-enrollment.sql
\ir ../../db/people-work/draft-009-project-creation.sql
\ir ../../db/people-work/draft-010-schedule-provisioning.sql
-- IDs are invented exclusively for this test; they do not represent staff.
insert into auth.users select ('10000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,5) i;
insert into public.employees(id,user_id,status) select ('20000000-0000-0000-0000-00000000000'||i)::uuid,
 ('10000000-0000-0000-0000-00000000000'||i)::uuid,'active' from generate_series(1,5) i;
update public.employees set first_name='Fixture person '||right(id::text,1),nickname='Fixture nickname '||right(id::text,1);
insert into public.app_users select id,true from auth.users; -- deliberately untrusted legacy owner flags
insert into public.work_principals(user_id,employee_id,enabled,is_work_owner)
 select user_id,id,right(id::text,1)<>'5',right(id::text,1)='4' from public.employees;
insert into public.work_projects(id,name) values ('30000000-0000-0000-0000-000000000001','Fixture A'),('30000000-0000-0000-0000-000000000002','Fixture B');
insert into public.work_project_members values
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','pm'),
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','member'),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','member'),
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000005','member');

set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_create_task('30000000-0000-0000-0000-000000000001','PM queue',90) as pm_task \gset
select public.work_assign_task(:'pm_task','20000000-0000-0000-0000-000000000002',90);
select public.work_reschedule_task(:'pm_task','2026-12-07 09:00+07','2026-12-07 11:00+07');
do $$ begin
 if (select count(*) from public.work_tasks)<>1 or (select count(*) from public.work_task_events)<>3 then raise exception 'PM assignment/schedule audit failed'; end if;
 begin perform public.work_create_task('30000000-0000-0000-0000-000000000002','Denied',60); raise exception 'Cross-project PM create allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_assign_task((select id from public.work_tasks limit 1),'20000000-0000-0000-0000-000000000003',60); raise exception 'Cross-project assignment allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_assign_task((select id from public.work_tasks limit 1),'20000000-0000-0000-0000-000000000005',60); raise exception 'Disabled assignment allowed'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
select public.work_create_task('30000000-0000-0000-0000-000000000001','Self task',30) as self_task \gset
select public.work_set_task_status(:'self_task','ready');
select public.work_set_task_status(:'self_task','in_progress');
select public.work_set_task_status(:'self_task','review');
do $$ begin
 if (select count(*) from public.work_tasks)<>2 or (select count(*) from public.work_task_assignments)<>2 then raise exception 'Employee self scope failed'; end if;
 if (select count(*) from public.work_task_events)<>0 then raise exception 'Employee can read manager audit'; end if;
 begin perform public.work_set_task_status((select id from public.work_tasks where title='Self task'),'approved'); raise exception 'Employee approval allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_assign_task((select id from public.work_tasks limit 1),'20000000-0000-0000-0000-000000000001',30); raise exception 'Employee reassignment allowed'; exception when insufficient_privilege then null; end;
 begin update public.work_tasks set status='done'; raise exception 'Direct update allowed'; exception when insufficient_privilege then null; end;
 begin update public.work_principals set is_work_owner=true; raise exception 'Self escalation allowed'; exception when insufficient_privilege then null; end;
 begin insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value) values(gen_random_uuid(),auth.uid(),public.work_actor(),'created','{}'); raise exception 'Audit forgery allowed'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
do $$ begin
 if (select count(*) from public.work_tasks)<>0 or (select count(*) from public.work_task_assignments)<>0 then raise exception 'Cross-project read leaked'; end if;
 if public.work_can_manage('30000000-0000-0000-0000-000000000001') then raise exception 'Legacy owner flag trusted'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin
 if public.work_actor() is not null or (select count(*) from public.work_tasks)<>0 then raise exception 'Disabled principal leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
select public.work_set_task_status(:'self_task','approved');
select public.work_set_task_status(:'self_task','done');
do $$ begin
 if (select count(*) from public.work_tasks)<>2 or (select count(*) from public.work_task_events)<>10 then raise exception 'Owner or atomic audit failed'; end if;
end $$;
-- A separate slice tests edits, unassignment, and immediate read revocation.
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
select public.work_create_task('30000000-0000-0000-0000-000000000001','Editable',20) as edit_task \gset
select public.work_edit_own_task(:'edit_task','Edited',45,'2026-12-08 09:00+07','2026-12-08 10:00+07');
do $$ begin
 if not exists(select 1 from public.work_tasks t join public.work_task_assignments a on a.task_id=t.id where t.title='Edited' and t.estimate_minutes=45 and a.allocation_minutes=45) then raise exception 'Self-edit did not synchronize allocation'; end if;
 begin perform public.work_edit_own_task((select id from public.work_tasks where title='PM queue'),'Forbidden',20,null,null); raise exception 'Employee edited PM task'; exception when insufficient_privilege then null; end;
 begin perform public.work_edit_own_task((select id from public.work_tasks where title='Edited'),'Invalid dates',50,'2026-12-09','2026-12-08'); raise exception 'Invalid schedule accepted'; exception when check_violation then null; end;
 if not exists(select 1 from public.work_tasks where title='Edited' and estimate_minutes=45) then raise exception 'Invalid edit was not rolled back'; end if;
 begin perform public.work_unassign_task((select id from public.work_tasks where title='Edited'),public.work_actor()); raise exception 'Employee unassignment allowed'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_assign_task(:'edit_task','20000000-0000-0000-0000-000000000002',45);
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 begin perform public.work_edit_own_task((select id from public.work_tasks where title='Edited'),'Forbidden',30,null,null); raise exception 'PM-managed sole assignment self-edit allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_assign_task(:'edit_task','20000000-0000-0000-0000-000000000001',15);
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 begin perform public.work_edit_own_task((select id from public.work_tasks where title='Edited'),'Forbidden',30,null,null); raise exception 'Multi-assignee task self-edit allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_unassign_task(:'edit_task','20000000-0000-0000-0000-000000000001');
select public.work_unassign_task(:'edit_task','20000000-0000-0000-0000-000000000002');
do $$ begin
 if not exists(select 1 from public.work_tasks t where t.title='Edited' and not exists(select 1 from public.work_task_assignments a where a.task_id=t.id)) then raise exception 'Task did not return to unassigned queue'; end if;
 if (select count(*) from public.work_task_events e join public.work_tasks t on t.id=e.task_id where t.title='Edited')<>8 then raise exception 'Edit/unassign audit mismatch'; end if;
 begin perform public.work_assign_task((select id from public.work_tasks where title='Self task'),'20000000-0000-0000-0000-000000000002',30); raise exception 'Closed task allocation changed'; exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 if exists(select 1 from public.work_tasks where title='Edited') then raise exception 'Unassigned task still visible to former assignee'; end if;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_actor(); raise exception 'Anonymous RPC allowed'; exception when insufficient_privilege then null; end;
 begin perform count(*) from public.work_tasks; raise exception 'Anonymous table read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work task/RLS assertions passed' as result;

-- Daily plan slice: synthetic users only; all changes audited and scoped.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_create_task('30000000-0000-0000-0000-000000000001','Daily planned fixture',120) as plan_task \gset
select public.work_assign_task(:'plan_task','20000000-0000-0000-0000-000000000002',120);
select public.work_assign_task(:'plan_task','20000000-0000-0000-0000-000000000001',30);
select public.work_set_assignment_day(:'plan_task','20000000-0000-0000-0000-000000000002','2026-12-07',60);
select public.work_set_assignment_day(:'plan_task','20000000-0000-0000-0000-000000000002','2026-12-14',40);
select public.work_set_assignment_day(:'plan_task','20000000-0000-0000-0000-000000000001','2026-12-07',30);
-- No-op must not duplicate the event.
select public.work_set_assignment_day(:'plan_task','20000000-0000-0000-0000-000000000002','2026-12-07',60);
do $$ declare t uuid := (select id from public.work_tasks where title='Daily planned fixture');
begin
 if (select sum(planned_minutes) from public.work_assignment_days where task_id=t)<>130 then raise exception 'Plan totals wrong'; end if;
 if (select count(*) from public.work_task_events where task_id=t and event_type='plan')<>3 then raise exception 'Plan audit wrong'; end if;
 begin perform public.work_set_assignment_day(t,'20000000-0000-0000-0000-000000000002','2026-12-08',21); raise exception 'Overbudget allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_assign_task(t,'20000000-0000-0000-0000-000000000002',99); raise exception 'Budget shrink below planned allowed'; exception when invalid_parameter_value then null; end;
 begin perform public.work_unassign_task(t,'20000000-0000-0000-0000-000000000002'); raise exception 'Unassignment erased plan'; exception when foreign_key_violation then null; end;
 begin perform public.work_set_assignment_day(t,'20000000-0000-0000-0000-000000000002','infinity'::date,1); raise exception 'Infinite date allowed'; exception when invalid_parameter_value then null; end;
 if (select count(*) from public.work_task_events where task_id=t and event_type='plan')<>3 then raise exception 'Failed mutation wrote audit'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ declare t uuid := (select id from public.work_tasks where title='Daily planned fixture');
begin
 if (select count(*) from public.work_assignment_days where task_id=t)<>2 then raise exception 'Employee plan scope leaked'; end if;
 begin perform public.work_set_assignment_day(t,public.work_actor(),'2026-12-07',50); raise exception 'Employee changed PM plan'; exception when insufficient_privilege then null; end;
 begin update public.work_assignment_days set planned_minutes=1; raise exception 'Direct plan update allowed'; exception when insufficient_privilege then null; end;
end $$;
select public.work_create_task('30000000-0000-0000-0000-000000000001','Daily self fixture',60) as own_plan \gset
select public.work_set_assignment_day(:'own_plan',public.work_actor(),'2026-12-07',45);
do $$ declare t uuid := (select id from public.work_tasks where title='Daily self fixture');
begin
 if (select sum(planned_minutes) from public.work_assignment_days where task_id=t)<>45 then raise exception 'Self-plan failed'; end if;
 begin perform public.work_edit_own_task(t,'Daily self fixture',44,null,null); raise exception 'Self-edit reduced below plan'; exception when invalid_parameter_value then null; end;
 if (select estimate_minutes from public.work_tasks where id=t)<>60 then raise exception 'Failed edit was not atomic'; end if;
end $$;
select public.work_set_task_status(:'own_plan','ready');
select public.work_set_task_status(:'own_plan','in_progress');
do $$ declare t uuid := (select id from public.work_tasks where title='Daily self fixture');
begin
 begin perform public.work_set_assignment_day(t,public.work_actor(),'2026-12-07',40); raise exception 'Started plan was self-edited'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
do $$ begin
 if (select count(*) from public.work_assignment_days)<>0 then raise exception 'Cross-project daily plan leaked'; end if;
end $$;
-- Outside-project RPC denied even with a known task ID.
select set_config('work_test.plan_task',:'plan_task',false);
do $$ begin
 begin perform public.work_set_assignment_day(current_setting('work_test.plan_task')::uuid,public.work_actor(),'2026-12-07',1); raise exception 'Cross-project plan mutation allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_set_assignment_day(:'plan_task','20000000-0000-0000-0000-000000000002','2026-12-07',0);
select public.work_set_assignment_day(:'plan_task','20000000-0000-0000-0000-000000000002','2026-12-14',0);
select public.work_unassign_task(:'plan_task','20000000-0000-0000-0000-000000000002');
do $$ declare t uuid := (select id from public.work_tasks where title='Daily planned fixture');
begin
 if (select count(*) from public.work_task_events where task_id=t and event_type='plan')<>5 then raise exception 'Plan removal audit wrong'; end if;
 if (select count(*) from public.work_assignment_days where task_id=t)<>1 then raise exception 'Wrong remaining plan'; end if;
end $$;
select public.work_set_task_status(:'plan_task','ready');
select public.work_set_task_status(:'plan_task','in_progress');
select public.work_set_task_status(:'plan_task','review');
select public.work_set_task_status(:'plan_task','approved');
do $$ declare t uuid := (select id from public.work_tasks where title='Daily planned fixture');
begin
 begin perform public.work_set_assignment_day(t,public.work_actor(),'2026-12-07',20); raise exception 'Approved plan changed'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform count(*) from public.work_assignment_days; raise exception 'Anonymous plan read allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_set_assignment_day(gen_random_uuid(),gen_random_uuid(),'2026-12-07',1); raise exception 'Anonymous plan RPC allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work daily plan/RLS assertions passed' as result;

-- Self-reported time slice; date follows Bangkok at test execution.
set role authenticated;
select (current_timestamp at time zone 'Asia/Bangkok')::date as report_date \gset
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
select public.work_create_task('30000000-0000-0000-0000-000000000001','Reported fixture A',60) as time_a \gset
select public.work_create_task('30000000-0000-0000-0000-000000000001','Reported fixture B',30) as time_b \gset
do $$ declare t uuid := (select id from public.work_tasks where title='Reported fixture A');
begin
 begin perform public.work_set_reported_time(t,(current_timestamp at time zone 'Asia/Bangkok')::date,30); raise exception 'Backlog time accepted'; exception when invalid_parameter_value then null; end;
end $$;
select public.work_set_task_status(:'time_a','ready');
select public.work_set_task_status(:'time_a','in_progress');
select public.work_set_task_status(:'time_b','ready');
select public.work_set_task_status(:'time_b','in_progress');
select public.work_set_reported_time(:'time_a',:'report_date',800);
select public.work_set_reported_time(:'time_a',:'report_date',800);
select public.work_set_reported_time(:'time_b',:'report_date',600);
do $$ declare t uuid := (select id from public.work_tasks where title='Reported fixture B');
begin
 if (select sum(reported_minutes) from public.work_time_entries)<>1400 then raise exception 'Reported time incorrect'; end if;
 begin perform public.work_set_reported_time(t,(current_timestamp at time zone 'Asia/Bangkok')::date,641); raise exception 'Impossible daily total accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_set_reported_time(t,(current_timestamp at time zone 'Asia/Bangkok')::date+1,20); raise exception 'Future actual time accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_set_reported_time(t,(current_timestamp at time zone 'Asia/Bangkok')::date,-1); raise exception 'Negative time accepted'; exception when invalid_parameter_value then null; end;
 begin update public.work_time_entries set reported_minutes=1; raise exception 'Direct time update allowed'; exception when insufficient_privilege then null; end;
 if (select sum(reported_minutes) from public.work_time_entries)<>1400 then raise exception 'Failed time change persisted'; end if;
end $$;
select public.work_set_reported_time(:'time_b',:'report_date',0);
select public.work_set_reported_time(:'time_b',:'report_date',100);
select public.work_set_task_status(:'time_a','review');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ declare t uuid := (select id from public.work_tasks where title='Reported fixture A');
begin
 if (select sum(reported_minutes) from public.work_time_entries where task_id=t)<>800 then raise exception 'PM read failed'; end if;
 if (select count(*) from public.work_task_events where task_id=t and event_type='time')<>1 then raise exception 'No-op duplicated time audit'; end if;
 begin perform public.work_set_reported_time(t,(current_timestamp at time zone 'Asia/Bangkok')::date,30); raise exception 'PM reported time without own assignment'; exception when insufficient_privilege then null; end;
 if (select estimate_minutes from public.work_tasks where id=t)<>60 then raise exception 'Actual changed estimate'; end if;
end $$;
select public.work_set_task_status(:'time_a','approved');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ declare t uuid := (select id from public.work_tasks where title='Reported fixture A');
begin
 begin perform public.work_set_reported_time(t,(current_timestamp at time zone 'Asia/Bangkok')::date,20); raise exception 'Approved time changed'; exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_unassign_task(:'time_b','20000000-0000-0000-0000-000000000002');
do $$ declare t uuid := (select id from public.work_tasks where title='Reported fixture B');
begin
 if (select sum(reported_minutes) from public.work_time_entries where task_id=t)<>100 then raise exception 'Historical time was lost'; end if;
 if (select count(*) from public.work_task_events where task_id=t and event_type='time')<>3 then raise exception 'Time audit wrong'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 if (select count(*) from public.work_time_entries)<>1 then raise exception 'Unassigned time leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
do $$ begin
 if (select count(*) from public.work_time_entries)<>0 then raise exception 'Cross-project time leaked'; end if;
end $$;
select set_config('work_test.time_a',:'time_a',false);
do $$ begin
 begin perform public.work_set_reported_time(current_setting('work_test.time_a')::uuid,(current_timestamp at time zone 'Asia/Bangkok')::date,1); raise exception 'Cross-project time mutation allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform count(*) from public.work_time_entries; raise exception 'Anonymous time read allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_set_reported_time(gen_random_uuid(),(current_timestamp at time zone 'Asia/Bangkok')::date,1); raise exception 'Anonymous time RPC allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work reported time/RLS assertions passed' as result;

-- Atomic project snapshot: only disposable fixture IDs.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ declare s jsonb:=public.work_project_snapshot('30000000-0000-0000-0000-000000000001');
begin
 if s is null or s->>'mode'<>'manager' or s->>'complete'<>'true' then raise exception 'Manager snapshot missing'; end if;
 if jsonb_array_length(s->'tasks')<>(select count(*) from public.work_tasks) then raise exception 'Task snapshot incomplete'; end if;
 if jsonb_array_length(s->'days')<>(select count(*) from public.work_assignment_days) then raise exception 'Plan snapshot incomplete'; end if;
 if jsonb_array_length(s->'reported')<>2 then raise exception 'Historical reported snapshot incomplete'; end if;
 if public.work_project_snapshot('30000000-0000-0000-0000-000000000002') is not null then raise exception 'Cross-project snapshot leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ declare s jsonb:=public.work_project_snapshot('30000000-0000-0000-0000-000000000001');
begin
 if s is null or s->>'mode'<>'employee' or jsonb_array_length(s->'memberIds')<>1 then raise exception 'Employee snapshot scope wrong'; end if;
 if exists(select 1 from jsonb_array_elements(s->'assignments') a where a->>'employee_id'<>s->>'actorId') then raise exception 'Other assignment leaked'; end if;
 if jsonb_array_length(s->'reported')<>1 then raise exception 'Revoked time leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
do $$ declare s jsonb:=public.work_project_snapshot('30000000-0000-0000-0000-000000000002');
begin
 if s is null or s->'tasks'<>'[]'::jsonb or s->'assignments'<>'[]'::jsonb then raise exception 'Verified empty project not represented'; end if;
 if public.work_project_snapshot('30000000-0000-0000-0000-000000000001') is not null then raise exception 'Outside project snapshot leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin
 if public.work_project_snapshot('30000000-0000-0000-0000-000000000001') is not null then raise exception 'Disabled actor snapshot leaked'; end if;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_project_snapshot('30000000-0000-0000-0000-000000000001'); raise exception 'Anonymous snapshot allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work atomic snapshot/RLS assertions passed' as result;

-- Roster only returns minimal display labels inside the selected project.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ declare s jsonb:=public.work_project_snapshot('30000000-0000-0000-0000-000000000001');
begin
 if jsonb_array_length(s->'roster')<>3 then raise exception 'Manager roster incomplete'; end if;
 if not exists(select 1 from jsonb_array_elements(s->'roster') x where x->>'label'='Fixture nickname 2' and x->>'assignable'='true') then raise exception 'Eligible member missing'; end if;
 if exists(select 1 from jsonb_array_elements(s->'roster') x where x->>'employee_id'='20000000-0000-0000-0000-000000000005' and x->>'assignable'='true') then raise exception 'Disabled member eligible'; end if;
 if exists(select 1 from public.work_project_roster('30000000-0000-0000-0000-000000000002')) then raise exception 'Cross-project roster leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ declare s jsonb:=public.work_project_snapshot('30000000-0000-0000-0000-000000000001');
begin
 if jsonb_array_length(s->'roster')<>1 or exists(select 1 from jsonb_array_elements(s->'roster') x where x->>'employee_id'<>s->>'actorId' or x->>'assignable'='true') then raise exception 'Employee roster leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin
 if exists(select 1 from public.work_project_roster('30000000-0000-0000-0000-000000000001')) then raise exception 'Disabled actor roster leaked'; end if;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_project_roster(gen_random_uuid()); raise exception 'Anonymous roster allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work scoped roster assertions passed' as result;

-- Scoped capacity: only net minutes, explicit schedule, no historical HR details.
insert into public.work_capacity_schedule(employee_id,work_date,scheduled_minutes)
 select '20000000-0000-0000-0000-000000000002',date '2027-01-04'+i,case when i=5 then 0 else 480 end from generate_series(0,5) i;
insert into public.work_capacity_schedule values ('20000000-0000-0000-0000-000000000005','2027-01-04',480),
 ('20000000-0000-0000-0000-000000000003','2027-01-04',480);
insert into public.leave_types values ('40000000-0000-0000-0000-000000000001','annual'),('40000000-0000-0000-0000-000000000002','wfh'),('40000000-0000-0000-0000-000000000003','event');
insert into public.leave_requests(employee_id,leave_type_id,start_date,end_date,is_half_day,total_days,status,reason) values
 ('20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001','2027-01-04','2027-01-04',false,1,'approved','private fixture'),
 ('20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001','2027-01-05','2027-01-05',true,0.5,'approved','private fixture'),
 ('20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002','2027-01-05','2027-01-05',false,1,'approved','private fixture'),
 ('20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001','2027-01-06','2027-01-07',false,1,'approved','private fixture'),
 ('20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000003','2027-01-08','2027-01-08',false,1,'approved','private fixture'),
 ('20000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001','2027-01-08','2027-01-08',false,1,'pending','private fixture');
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ declare s jsonb:=public.work_project_week_capacity('30000000-0000-0000-0000-000000000001','2027-01-04'); vals jsonb;
begin
 if s is null or jsonb_array_length(s->'rows')<>21 or s->>'complete'<>'true' then raise exception 'Manager capacity missing'; end if;
 select jsonb_agg(x->'net_minutes' order by x->>'work_date') into vals from jsonb_array_elements(s->'rows') x where x->>'employee_id'='20000000-0000-0000-0000-000000000002';
 if vals<>'[0,240,null,null,480,0,null]'::jsonb then raise exception 'Capacity calculation incorrect: %',vals; end if;
 if exists(select 1 from jsonb_array_elements(s->'rows') x where x->>'employee_id'='20000000-0000-0000-0000-000000000005' and x->'net_minutes'<>'null'::jsonb) then raise exception 'Disabled capacity leaked'; end if;
 if s::text like '%private fixture%' or s::text like '%leave_type%' or s::text like '%scheduled_minutes%' then raise exception 'HR details leaked'; end if;
 if public.work_project_week_capacity('30000000-0000-0000-0000-000000000002','2027-01-04') is not null then raise exception 'Cross-project capacity leaked'; end if;
 if public.work_project_week_capacity('30000000-0000-0000-0000-000000000001','2027-01-05') is not null then raise exception 'Invalid week accepted'; end if;
 begin perform count(*) from public.work_capacity_schedule; raise exception 'Direct capacity read allowed'; exception when insufficient_privilege then null; end;
 begin update public.work_capacity_schedule set scheduled_minutes=0; raise exception 'Direct capacity write allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ declare s jsonb:=public.work_project_week_capacity('30000000-0000-0000-0000-000000000001','2027-01-04');
begin
 if s is null or jsonb_array_length(s->'rows')<>7 or exists(select 1 from jsonb_array_elements(s->'rows') x where x->>'employee_id'<>s->>'actorId') then raise exception 'Employee capacity scope failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin
 if public.work_project_week_capacity('30000000-0000-0000-0000-000000000001','2027-01-04') is not null then raise exception 'Disabled actor capacity leaked'; end if;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_project_week_capacity(gen_random_uuid(),'2027-01-04'); raise exception 'Anonymous capacity RPC allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work scoped capacity assertions passed' as result;

-- Same statement returns both reads; role and project must agree, no partial result.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ declare s jsonb:=public.work_project_workspace_snapshot('30000000-0000-0000-0000-000000000001','2027-01-04');
begin
 if s is null or s->'work'->>'mode'<>'manager' or s->'capacity'->>'mode'<>'manager' then raise exception 'Combined manager snapshot missing'; end if;
 if s->'work'->>'actorId' is distinct from s->'capacity'->>'actorId' then raise exception 'Composite actor mismatch'; end if;
 if public.work_project_workspace_snapshot('30000000-0000-0000-0000-000000000001','2027-01-05') is not null then raise exception 'Partial invalid week snapshot returned'; end if;
 if public.work_project_workspace_snapshot('30000000-0000-0000-0000-000000000002','2027-01-04') is not null then raise exception 'Cross-project composite leaked'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ declare s jsonb:=public.work_project_workspace_snapshot('30000000-0000-0000-0000-000000000001','2027-01-04');
begin
 if s is null or s->'work'->>'mode'<>'employee' or s->'capacity'->>'mode'<>'employee' or jsonb_array_length(s->'capacity'->'rows')<>7 then raise exception 'Combined employee snapshot wrong'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin
 if public.work_project_workspace_snapshot('30000000-0000-0000-0000-000000000001','2027-01-04') is not null then raise exception 'Disabled composite leaked'; end if;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_project_workspace_snapshot(gen_random_uuid(),'2027-01-04'); raise exception 'Anonymous composite RPC allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work atomic workspace assertions passed' as result;

-- Project directory is scoped per project, not legacy owner or global PM role.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ declare s jsonb:=public.work_project_directory();
begin
 if s is null or s->>'complete'<>'true' or jsonb_array_length(s->'projects')<>1 or s->'projects'->0->>'id'<>'30000000-0000-0000-0000-000000000001' or s->'projects'->0->>'mode'<>'manager' then raise exception 'PM directory scope failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ declare s jsonb:=public.work_project_directory();
begin
 if s is null or jsonb_array_length(s->'projects')<>1 or s->'projects'->0->>'mode'<>'employee' or s->'projects'->0->>'id'<>'30000000-0000-0000-0000-000000000001' then raise exception 'Employee directory scope failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ declare s jsonb:=public.work_project_directory();
begin
 if s is null or jsonb_array_length(s->'projects')<>2 or exists(select 1 from jsonb_array_elements(s->'projects') p where p->>'mode'<>'manager') then raise exception 'Work owner directory scope failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin if public.work_project_directory() is not null then raise exception 'Disabled directory leaked'; end if; end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_project_directory(); raise exception 'Anonymous directory allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic Work project directory assertions passed' as result;

-- People account disable is an additional deny condition, never a Work grant.
-- This fixture cannot establish legacy app_users column-write privileges.
update public.app_users set is_active=false where id in (
 '10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000004');
set role authenticated;
do $$ declare actor_id uuid; begin
 foreach actor_id in array array['10000000-0000-0000-0000-000000000001'::uuid,'10000000-0000-0000-0000-000000000002'::uuid,'10000000-0000-0000-0000-000000000004'::uuid] loop
   perform set_config('request.jwt.claim.sub',actor_id::text,false);
   if public.work_actor() is not null or public.work_project_directory() is not null
     or public.work_project_workspace_snapshot('30000000-0000-0000-0000-000000000001','2027-01-04') is not null
     or exists(select 1 from public.work_tasks) then raise exception 'Suspended People account retained Work reads'; end if;
   begin perform public.work_create_task('30000000-0000-0000-0000-000000000001','Denied HR account',30);
     raise exception 'Suspended People account retained Work writes'; exception when insufficient_privilege then null; end;
 end loop;
end $$;
reset role;
update public.app_users set is_active=true;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ begin
 if public.work_actor() is null or not public.work_can_manage('30000000-0000-0000-0000-000000000001') then raise exception 'Restored PM access missing'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
do $$ begin
 if public.work_actor() is not null then raise exception 'Active legacy account granted disabled Work access'; end if;
end $$;
reset role;
select 'Synthetic People account suspension boundary passed' as result;

-- A suspended assignee is not eligible for new workload, but a scoped PM can clean up prior plans.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
select public.work_create_task('30000000-0000-0000-0000-000000000001','Suspended target fixture',120) as suspended_target_task \gset
select public.work_assign_task(:'suspended_target_task','20000000-0000-0000-0000-000000000002',120);
select public.work_set_assignment_day(:'suspended_target_task','20000000-0000-0000-0000-000000000002','2027-01-05',60);
select set_config('work_test.suspended_target',:'suspended_target_task',false);
reset role;
update public.app_users set is_active=false where id='10000000-0000-0000-0000-000000000002';
set role authenticated;
do $$ declare t uuid:=current_setting('work_test.suspended_target')::uuid;
  target uuid:='20000000-0000-0000-0000-000000000002';
  project uuid:='30000000-0000-0000-0000-000000000001';
  s jsonb:=public.work_project_workspace_snapshot(project,'2027-01-04');
  events_before bigint;
begin
  if s is null or not exists(select 1 from jsonb_array_elements(s->'work'->'roster') x where x->>'employee_id'=target::text and x->>'assignable'='false') then raise exception 'Suspended roster eligibility wrong'; end if;
  if (select count(*) from jsonb_array_elements(s->'capacity'->'rows') x where x->>'employee_id'=target::text and x->'net_minutes'='null'::jsonb)<>7 then raise exception 'Suspended target capacity exposed'; end if;
  select count(*) into events_before from public.work_task_events where task_id=t;
  begin perform public.work_assign_task(t,target,120); raise exception 'Suspended target assignment allowed'; exception when insufficient_privilege then null; end;
  begin perform public.work_set_assignment_day(t,target,'2027-01-05',61); raise exception 'Suspended target plan increase allowed'; exception when insufficient_privilege then null; end;
  begin perform public.work_set_assignment_day(t,target,'2027-01-06',1); raise exception 'Suspended target new day allowed'; exception when insufficient_privilege then null; end;
  if (select count(*) from public.work_task_events where task_id=t)<>events_before or
    (select sum(planned_minutes) from public.work_assignment_days where task_id=t)<>60 then raise exception 'Denied target mutation altered data'; end if;
  perform public.work_set_assignment_day(t,target,'2027-01-05',30);
  perform public.work_set_assignment_day(t,target,'2027-01-05',0);
  perform public.work_unassign_task(t,target);
  if exists(select 1 from public.work_task_assignments where task_id=t) then raise exception 'Suspended target cleanup failed'; end if;
end $$;
reset role;
update public.app_users set is_active=true where id='10000000-0000-0000-0000-000000000002';
set role authenticated;
do $$ declare t uuid:=current_setting('work_test.suspended_target')::uuid;
  target uuid:='20000000-0000-0000-0000-000000000002';
  project uuid:='30000000-0000-0000-0000-000000000001';
  s jsonb:=public.work_project_workspace_snapshot(project,'2027-01-04');
begin
  if s is null or not exists(select 1 from jsonb_array_elements(s->'work'->'roster') x where x->>'employee_id'=target::text and x->>'assignable'='true') then raise exception 'Restored target eligibility wrong'; end if;
  if not exists(select 1 from jsonb_array_elements(s->'capacity'->'rows') x where x->>'employee_id'=target::text and x->>'work_date'='2027-01-05' and x->>'net_minutes'='240') then raise exception 'Restored target capacity wrong'; end if;
  perform public.work_assign_task(t,target,120);
  perform public.work_set_assignment_day(t,target,'2027-01-05',60);
  if (select sum(planned_minutes) from public.work_assignment_days where task_id=t)<>60 then raise exception 'Restored target plan failed'; end if;
end $$;
reset role;
select 'Synthetic suspended Work assignee eligibility and cleanup passed' as result;

-- Owner-only project membership administration; no live HR or principal creation.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ begin
 begin perform public.work_set_project_role('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','pm'); raise exception 'Scoped PM escalated another member'; exception when insufficient_privilege then null; end;
 if exists(select 1 from public.work_membership_events) then raise exception 'PM read membership audit'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ begin
 begin perform public.work_set_project_role('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000005','pm'); raise exception 'Disabled principal promoted'; exception when insufficient_privilege then null; end;
 begin perform public.work_set_project_role('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','owner'); raise exception 'Global role accepted'; exception when invalid_parameter_value then null; end;
 perform public.work_set_project_role('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','member');
 perform public.work_set_project_role('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','pm');
 perform public.work_set_project_role('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','pm');
 if (select count(*) from public.work_membership_events)<>2 then raise exception 'Membership audit/no-op failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 if not public.work_can_manage('30000000-0000-0000-0000-000000000001') or public.work_can_manage('30000000-0000-0000-0000-000000000002') or not public.work_is_member('30000000-0000-0000-0000-000000000002') then raise exception 'Role scope failed'; end if;
 begin perform public.work_set_project_role('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','pm'); raise exception 'Project PM self escalation allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
select public.work_set_project_role('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','member');
do $$ begin
 if (select count(*) from public.work_membership_events)<>3 or not exists(select 1 from public.work_membership_events where old_role='pm' and new_role='member' and actor_user_id=auth.uid()) then raise exception 'Role downgrade audit missing'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 if public.work_can_manage('30000000-0000-0000-0000-000000000001') then raise exception 'Downgrade not enforced'; end if;
 begin insert into public.work_membership_events(project_id,employee_id,actor_user_id,actor_employee_id,new_role) values('30000000-0000-0000-0000-000000000001',public.work_actor(),auth.uid(),public.work_actor(),'pm'); raise exception 'Audit forgery allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_set_project_role(null,null,'pm'); raise exception 'Anonymous role mutation allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic owner-only project membership and role audit passed' as result;

-- Minimal owner roster and compare-and-set role mutation.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ begin
 if public.work_owner_project_roster('30000000-0000-0000-0000-000000000001') is not null then raise exception 'PM roster leak'; end if;
 begin perform public.work_change_project_role('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','pm','member'); raise exception 'PM CAS allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ declare p uuid:='30000000-0000-0000-0000-000000000001'; e uuid:='20000000-0000-0000-0000-000000000002'; s jsonb:=public.work_owner_project_roster(p); n bigint;
begin
 if s is null or s->>'actorId' is distinct from public.work_actor()::text or s->>'projectId' is distinct from p::text or jsonb_array_length(s->'rows')<>5 then raise exception 'Owner roster incorrect'; end if;
 if exists(select 1 from jsonb_array_elements(s->'rows') x where (x - array['employeeId','label','role','active']) <> '{}'::jsonb) then raise exception 'Roster fields leaked'; end if;
 if not exists(select 1 from jsonb_array_elements(s->'rows') x where x->>'employeeId'='20000000-0000-0000-0000-000000000005' and x->>'active'='false' and x->>'role'='member') then raise exception 'Inactive member missing'; end if;
 if public.work_owner_project_roster(gen_random_uuid()) is not null then raise exception 'Unknown project roster returned'; end if;
 select count(*) into n from public.work_membership_events;
 perform public.work_change_project_role(p,e,'pm','member');
 begin perform public.work_change_project_role(p,e,'member','member'); raise exception 'Stale change accepted'; exception when sqlstate 'PT409' then null; end;
 if (select count(*) from public.work_membership_events)<>n+1 then raise exception 'Stale audit mutation'; end if;
 perform public.work_change_project_role(p,e,'member','pm');
end $$;
reset role;
select 'Synthetic owner roster and stale role protection passed' as result;
\ir enrollment-boundary.sql

-- Verified owner project creation, no automatic membership, idempotency and audit.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ begin
 begin perform public.work_create_project(gen_random_uuid(),'Forbidden'); raise exception 'PM project creation allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ declare req uuid:=gen_random_uuid();
begin
 begin perform public.work_create_project(req,'   '); raise exception 'Blank project accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_project(req,repeat('x',161)); raise exception 'Oversize name accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_create_project(req,'Invalid'||chr(10)||'name'); raise exception 'Control characters accepted'; exception when invalid_parameter_value then null; end;
 begin insert into public.work_projects(id,name) values(req,'Direct'); raise exception 'Direct project insert allowed'; exception when insufficient_privilege then null; end;
 if public.work_create_project(req,'  Fixture created  ') is distinct from req
    or public.work_create_project(req,'Fixture created') is distinct from req then raise exception 'Project retry changed ID'; end if;
 if (select count(*) from public.work_project_creation_events where project_id=req and actor_user_id=auth.uid() and actor_employee_id=public.work_actor() and project_name='Fixture created')<>1 then raise exception 'Project audit missing'; end if;
 if (select name from public.work_projects where id=req) is distinct from 'Fixture created'
    or exists(select 1 from public.work_project_members where project_id=req) then raise exception 'Project readback/membership incorrect'; end if;
 begin perform public.work_create_project(req,'Different'); raise exception 'Reused request changed name'; exception when sqlstate 'PT409' then null; end;
 begin delete from public.work_project_creation_events where project_id=req; raise exception 'Project audit delete allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
do $$ begin
 if exists(select 1 from public.work_project_creation_events) then raise exception 'Employee project audit leaked'; end if;
 begin perform public.work_create_project(gen_random_uuid(),'Forbidden'); raise exception 'Employee project creation allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_create_project(gen_random_uuid(),'Forbidden'); raise exception 'Anon project creation allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Synthetic owner project creation, idempotency and audit passed' as result;
\ir schedule-provisioning-boundary.sql
