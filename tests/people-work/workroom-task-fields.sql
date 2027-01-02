-- Disposable synthetic PostgreSQL fixture ONLY. Never execute against People production.
-- WORKROOM-P1-02: 0039 task data (optional hours, primary + collaborators, task number,
-- description, priority, "ต้องตรวจ", archive), B2/M2, D6 with collaborators, in_progress → done
-- without a check, then rollback (SCHEMA 8.1) and a second run of 0039 (SCHEMA 8.2).
\set ON_ERROR_STOP on
-- Roles are cluster-wide: CI runs this in a second database of the same server, after the 0038 fixture.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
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
\ir ../../supabase/migrations/0038_workroom_task_status.sql

-- IDs are invented exclusively for this test; they do not represent staff.
create function public.fx_user(n integer) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function public.fx_emp(n integer) returns uuid language sql immutable as $$ select ('20000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function public.fx_task(n integer) returns uuid language sql immutable as $$ select ('50000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function public.fx_as(n integer) returns void language sql as $$ select set_config('request.jwt.claim.sub',public.fx_user(n)::text,false) $$;
-- Runs one statement and requires exactly this SQLSTATE; nothing the statement did is kept.
create function public.fx_expect(p_sql text,p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'no error' using errcode='P0099';
exception when others then
  if sqlstate<>p_state then raise exception 'Expected % but got % (%) from: %',p_state,sqlstate,sqlerrm,p_sql using errcode='P0001'; end if;
end $$;
create function public.fx_roles(p_task integer) returns text language plpgsql stable as $$ begin
  return (select string_agg(right(employee_id::text,1)||'='||role||':'||coalesce(allocation_minutes::text,'-'),',' order by employee_id)
  from public.work_task_assignments where task_id=public.fx_task(p_task));
end $$;
grant execute on function public.fx_as(integer),public.fx_expect(text,text),public.fx_roles(integer) to authenticated,anon;
insert into auth.users select public.fx_user(i) from generate_series(1,6) i;
insert into public.employees(id,user_id,status) select public.fx_emp(i),public.fx_user(i),'active' from generate_series(1,6) i;
insert into public.app_users select id,true from auth.users; -- deliberately untrusted legacy owner flags
-- 1 = project PM, 2 and 3 = members who do the work, 4 = Work owner, 5 = disabled, 6 = second PM
insert into public.work_principals(user_id,employee_id,enabled,is_work_owner) select public.fx_user(i),public.fx_emp(i),i<>5,i=4 from generate_series(1,6) i;
insert into public.work_projects(id,name) values ('30000000-0000-0000-0000-000000000001','Fixture A'),('30000000-0000-0000-0000-000000000002','Fixture B');
insert into public.work_project_members values
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(1),'pm'),
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(2),'member'),
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(3),'member'),
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(4),'member'),
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(6),'pm'),
 ('30000000-0000-0000-0000-000000000002',public.fx_emp(2),'member');
-- Tasks written before 0039 (0038 statuses). Task 2 is the oldest, so it gets number 1.
insert into public.work_tasks(id,project_id,title,status,estimate_minutes,created_by,self_editable,created_at,updated_at)
select public.fx_task(n),case when n=10 then '30000000-0000-0000-0000-000000000002' else '30000000-0000-0000-0000-000000000001' end::uuid,
  'Fixture task '||n,s,120,public.fx_emp(1),false,
  case when n=2 then timestamptz '2026-11-30 09:00+07' else timestamptz '2026-12-01 09:00+07'+n*interval '1 minute' end,
  '2026-12-05 09:00+07'
from (values (1,'backlog'),(2,'todo'),(3,'in_progress'),(4,'in_progress'),(5,'review'),(6,'done'),(7,'todo'),(8,'todo'),
  (9,'todo'),(10,'in_progress')) v(n,s);
insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes) values
 (public.fx_task(1),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),60),
 (public.fx_task(2),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),120),
 (public.fx_task(2),'30000000-0000-0000-0000-000000000001',public.fx_emp(3),60),
 (public.fx_task(3),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),60),
 (public.fx_task(3),'30000000-0000-0000-0000-000000000001',public.fx_emp(3),60),
 (public.fx_task(4),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),60),
 (public.fx_task(4),'30000000-0000-0000-0000-000000000001',public.fx_emp(3),60),
 (public.fx_task(5),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),60),
 (public.fx_task(8),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),60),
 (public.fx_task(8),'30000000-0000-0000-0000-000000000001',public.fx_emp(3),60),
 (public.fx_task(9),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),60),
 (public.fx_task(10),'30000000-0000-0000-0000-000000000002',public.fx_emp(2),60);
insert into public.work_assignment_days values (public.fx_task(9),public.fx_emp(2),date '2027-01-05',30);
-- Who was assigned first. 3: member 3 before member 2 (tie → 3 is primary).
-- 8: 2, then 3, then 2 removed and added again (tie → 3, assigned before the current 2).
-- 4: no history (tie → lower id). 5: member 2 sent it to review.
insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value,created_at) values
 (public.fx_task(3),public.fx_user(1),public.fx_emp(1),'assignment',null,jsonb_build_object('employee_id',public.fx_emp(3),'allocation_minutes',60),'2026-12-01 10:00+07'),
 (public.fx_task(3),public.fx_user(1),public.fx_emp(1),'assignment',null,jsonb_build_object('employee_id',public.fx_emp(2),'allocation_minutes',60),'2026-12-01 10:01+07'),
 (public.fx_task(8),public.fx_user(1),public.fx_emp(1),'assignment',null,jsonb_build_object('employee_id',public.fx_emp(2),'allocation_minutes',60),'2026-12-01 10:02+07'),
 (public.fx_task(8),public.fx_user(1),public.fx_emp(1),'assignment',null,jsonb_build_object('employee_id',public.fx_emp(3),'allocation_minutes',60),'2026-12-01 10:03+07'),
 (public.fx_task(8),public.fx_user(1),public.fx_emp(1),'assignment',jsonb_build_object('employee_id',public.fx_emp(2),'allocation_minutes',60),jsonb_build_object('employee_id',public.fx_emp(2),'removed',true),'2026-12-01 10:04+07'),
 (public.fx_task(8),public.fx_user(1),public.fx_emp(1),'assignment',null,jsonb_build_object('employee_id',public.fx_emp(2),'allocation_minutes',60),'2026-12-01 10:05+07'),
 (public.fx_task(5),public.fx_user(2),public.fx_emp(2),'status','{"status":"in_progress"}','{"status":"review"}','2026-12-02 10:00+07');

-- The 0027 and 0037 creators as they are before 0039 (F1: the rollback must bring these back exactly).
select md5(pg_get_functiondef('public.work_create_task(uuid,text,integer,timestamptz,timestamptz)'::regprocedure)) as create_task_before,
  md5(pg_get_functiondef('public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb)'::regprocedure)) as typed_before \gset

\ir ../../supabase/migrations/0039_workroom_task_fields.sql

-- ---------------------------------------------------------------- conversion (SCHEMA 4)
do $$ declare got text; begin
 select string_agg(n||'['||public.fx_roles(n)||']',' ' order by n) into got from generate_series(1,10) n where public.fx_roles(n) is not null;
 if got<>'1[2=primary:60] 2[2=primary:120,3=collaborator:60] 3[2=collaborator:60,3=primary:60] 4[2=primary:60,3=collaborator:60] '
   ||'5[2=primary:60] 8[2=collaborator:60,3=primary:60] 9[2=primary:60] 10[2=primary:60]' then raise exception 'Roles wrong: %',got; end if;
 select string_agg(source||':'||n,',' order by source) into got from (select source,count(*) n from public.work_assignment_migration_0039 group by 1) x;
 if got<>'rule:8,single:4' then raise exception 'Evidence wrong: %',got; end if;
 if (select count(*) from public.work_assignment_migration_0039 where allocation_minutes_before is null)<>0 then raise exception 'Evidence hours lost'; end if;
 -- numbers follow created_at; the sequence goes on from the last one
 select string_agg(right(id::text,2)||'=#'||task_no,',' order by task_no) into got from public.work_tasks;
 if got<>'02=#1,01=#2,03=#3,04=#4,05=#5,06=#6,07=#7,08=#8,09=#9,10=#10' then raise exception 'Task numbers wrong: %',got; end if;
 if exists(select 1 from public.work_tasks where not requires_approval or approval_waived_by is not null or priority<>'normal'
   or description<>'' or archived_at is not null) then raise exception 'Defaults wrong'; end if;
 -- nobody did this: no task events, no activity time
 if (select count(*) from public.work_task_events)<>7 then raise exception 'Conversion wrote events'; end if;
 if exists(select 1 from public.work_tasks where updated_at<>'2026-12-05 09:00+07') then raise exception 'Conversion touched updated_at'; end if;
 -- hours are optional now; when set they stay 1–100800
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name in ('work_tasks','work_task_assignments')
   and column_name in ('estimate_minutes','allocation_minutes') and is_nullable='NO') then raise exception 'Hours still required'; end if;
 perform public.fx_expect($q$update public.work_tasks set estimate_minutes=0 where id=public.fx_task(1)$q$,'23514');
 perform public.fx_expect($q$update public.work_task_assignments set allocation_minutes=100801 where task_id=public.fx_task(1)$q$,'23514');
 perform public.fx_expect($q$update public.work_tasks set priority='later' where id=public.fx_task(1)$q$,'23514');
 perform public.fx_expect($q$update public.work_tasks set description=repeat('x',4001) where id=public.fx_task(1)$q$,'23514');
 perform public.fx_expect($q$update public.work_tasks set requires_approval=false where id=public.fx_task(1)$q$,'23514');
 perform public.fx_expect($q$update public.work_task_assignments set role='primary' where task_id=public.fx_task(2) and employee_id=public.fx_emp(3)$q$,'23505');
 perform public.fx_expect($q$update public.work_task_assignments set role='lead' where task_id=public.fx_task(1)$q$,'23514');
 -- the new evidence is append-only like the 0038 logs
 perform public.fx_expect($q$update public.work_assignment_migration_0039 set role='primary'$q$,'42501');
 perform public.fx_expect($q$delete from public.work_assignment_migration_0039$q$,'42501');
 perform public.fx_expect($q$truncate public.work_rollback_0039_fields$q$,'42501');
 perform public.fx_expect($q$truncate public.work_rollback_0039_assignments$q$,'42501');
 if (select count(*) from pg_trigger where tgname in ('work_events_append_only','work_events_no_truncate') and not tgisinternal)<>20
   then raise exception 'Append-only triggers missing'; end if;
end $$;

set role authenticated;
-- ---------------------------------------------------------------- create (SCHEMA 3.4 · B2)
select public.fx_as(2) \gset
do $$ declare own uuid; e jsonb; begin
 if public.work_schema_version() is distinct from 2 then raise exception 'Schema version wrong'; end if;
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x',p_requires_approval=>false)$q$,'42501');
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x',p_primary=>public.fx_emp(3))$q$,'42501');
 -- omitted = needs a check; no hours = empty, not 0
 own := public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'  Fixture own  ',p_priority=>'high');
 if not exists(select 1 from public.work_tasks where id=own and requires_approval and approval_waived_by is null and self_editable
   and estimate_minutes is null and title='Fixture own' and priority='high' and task_no=11) then raise exception 'Member task wrong'; end if;
 if (select string_agg(role||':'||coalesce(allocation_minutes::text,'-'),',') from public.work_task_assignments where task_id=own and employee_id=public.fx_emp(2))<>'primary:-'
   then raise exception 'Member task assignment wrong'; end if;
 -- an explicit true is fine too
 perform public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'Fixture own 2',p_requires_approval=>true,p_primary=>public.fx_emp(2));
 -- the 0027 version (current web form) still works and needs a check
 own := public.work_create_task('30000000-0000-0000-0000-000000000001','Fixture old form',45);
 if not exists(select 1 from public.work_tasks where id=own and requires_approval and estimate_minutes=45)
   or (select role from public.work_task_assignments where task_id=own)<>'primary' then raise exception 'Old create wrong'; end if;
 -- F1: its "created" event records the number and the check (the caller cannot read events: checked below)
 -- planning needs hours first
 perform public.fx_expect(format($q$select public.work_set_assignment_day(%L,%L,date '2027-01-05',30)$q$,
   (select id from public.work_tasks where title='Fixture own'),public.fx_emp(2)),'22023');
end $$;
select public.fx_as(1) \gset
do $$ declare t uuid; e jsonb; begin
 -- a PM cannot turn off the check on a task they name themselves primary of
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x',p_primary=>public.fx_emp(1),p_requires_approval=>false)$q$,'42501');
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x',p_priority=>'later')$q$,'22023');
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x',p_estimate_minutes=>0)$q$,'22023');
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'   ')$q$,'22023');
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x',p_description=>repeat('x',4001))$q$,'22023');
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x',p_primary=>public.fx_emp(5))$q$,'42501');
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000002',p_title=>'x')$q$,'42501');
 -- someone else's task without a check: allowed, the PM is recorded
 t := public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'Fixture no check',
   p_primary=>public.fx_emp(2),p_requires_approval=>false,p_estimate_minutes=>90,p_description=>'บรีฟทดสอบ');
 if not exists(select 1 from public.work_tasks where id=t and not requires_approval and approval_waived_by=public.fx_emp(1)
   and not self_editable and description='บรีฟทดสอบ') then raise exception 'PM waived create wrong'; end if;
 if (select string_agg(role||':'||allocation_minutes,',') from public.work_task_assignments where task_id=t)<>'primary:90'
   then raise exception 'PM create assignment wrong'; end if;
 reset role;
 select new_value into e from public.work_task_events where task_id=t and event_type='created';
 if e->>'requires_approval'<>'false' or e->>'priority'<>'normal' or (e->>'task_no')::bigint<>(select task_no from public.work_tasks where id=t)
   then raise exception 'Created event wrong: %',e; end if;
 -- F1: every "created" event since 0039 (new creator, 0027 creator) has the number and the check
 if (select count(*) from public.work_task_events where event_type='created')<>4
   or exists(select 1 from public.work_task_events e join public.work_tasks k on k.id=e.task_id where e.event_type='created'
     and (not e.new_value ? 'requires_approval' or (e.new_value->>'task_no')::bigint is distinct from k.task_no
       or (e.new_value->>'requires_approval')::boolean is distinct from k.requires_approval))
   then raise exception 'Created events miss the number or the check'; end if;
 select new_value into e from public.work_task_events ev join public.work_tasks k on k.id=ev.task_id
   where k.title='Fixture old form' and ev.event_type='created';
 if e->>'requires_approval'<>'true' or e->>'estimate_minutes'<>'45' then raise exception 'Old create event wrong: %',e; end if;
 if (select new_value->>'role' from public.work_task_events ev join public.work_tasks k on k.id=ev.task_id
   where k.title='Fixture old form' and ev.event_type='assignment')<>'primary' then raise exception 'Old create assignment event wrong'; end if;
 set role authenticated;
 -- unassigned PM task with empty hours
 perform public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'Fixture unassigned');
end $$;
select public.fx_as(4) \gset
do $$ begin
 -- the Work owner may turn it off even on their own task
 perform public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'Fixture owner own',
   p_primary=>public.fx_emp(4),p_requires_approval=>false);
 if not exists(select 1 from public.work_tasks t join public.work_task_assignments a on a.task_id=t.id
   where t.title='Fixture owner own' and not t.requires_approval and a.employee_id=public.fx_emp(4) and a.role='primary')
   then raise exception 'Owner create wrong (the waiver of the owner must not switch back)'; end if;
 -- F1: a typed project (0037 creator) writes the number and the check on each template task
 perform public.work_create_typed_project('40000000-0000-0000-0000-000000000039','Fixture typed','client_sponsor',false,null,null,'{}');
end $$;
reset role;
do $$ begin
 if (select count(*) from public.work_tasks where project_id='40000000-0000-0000-0000-000000000039')=0
   or exists(select 1 from public.work_tasks k left join public.work_task_events e on e.task_id=k.id and e.event_type='created'
     where k.project_id='40000000-0000-0000-0000-000000000039' and (e.id is null or e.new_value->>'requires_approval' is distinct from 'true'
       or (e.new_value->>'task_no')::bigint is distinct from k.task_no or e.new_value->>'template'<>'client_sponsor'))
   then raise exception 'Typed project created events wrong'; end if;
end $$;
set role authenticated;

-- ---------------------------------------------------------------- in_progress → done (SCHEMA 3.3)
select public.fx_as(2) \gset
do $$ declare nc uuid := (select id from public.work_tasks where title='Fixture no check'); begin
 -- needs a check: nobody closes it directly, including the Work owner
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'done')$q$,public.fx_task(3)),'22023');
 perform public.fx_as(1);
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'done')$q$,public.fx_task(3)),'22023');
 perform public.fx_as(4);
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'done')$q$,public.fx_task(3)),'22023');
 -- no check: the primary closes it; only from in_progress
 perform public.fx_as(2);
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'done')$q$,nc),'22023');
 perform public.work_set_task_status(nc,'in_progress');
 perform public.work_set_task_status(nc,'waiting');
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'done')$q$,nc),'22023');
 perform public.work_set_task_status(nc,'in_progress');
 perform public.work_set_blocked(nc,true,'รอไฟล์');
 perform public.work_set_task_status(nc,'done');
 if exists(select 1 from public.work_tasks where id=nc and (status<>'done' or is_blocked)) then raise exception 'Direct done not written'; end if;
 -- a member still cannot reopen
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'in_progress')$q$,nc),'22023');
 -- a collaborator closes it too, and so does a PM who is not on it
 perform public.fx_as(1);
 perform public.work_set_task_status(nc,'in_progress');
 perform public.work_add_collaborator(nc,public.fx_emp(3),30);
 perform public.fx_as(3);
 perform public.work_set_task_status(nc,'done');
 perform public.fx_as(6);
 perform public.work_set_task_status(nc,'in_progress');
 perform public.work_set_task_status(nc,'done');
end $$;
reset role;
do $$ begin
 if (select string_agg(new_value->>'status',',' order by id) from public.work_task_events
   where event_type='status' and task_id=(select id from public.work_tasks where title='Fixture no check'))
   <>'in_progress,waiting,in_progress,done,in_progress,done,in_progress,done' then raise exception 'Direct done events wrong'; end if;
 if (select new_value->>'cleared_by_status' from public.work_task_events where event_type='blocked'
   and task_id=(select id from public.work_tasks where title='Fixture no check') order by id desc limit 1)<>'done'
   then raise exception 'Direct done kept the flag'; end if;
end $$;
set role authenticated;

-- ---------------------------------------------------------------- "ต้องตรวจ" on edit (SCHEMA 3.4 · M2)
select public.fx_as(1) \gset
do $$ declare u timestamptz; n bigint; begin
 -- task 2 (todo, members 2 and 3): the PM is not on it → may turn it off; a "details" event and the PM are recorded
 select updated_at into u from public.work_tasks where id=public.fx_task(2);
 perform public.work_update_task(public.fx_task(2),'{"requires_approval":false}',u);
 if not exists(select 1 from public.work_tasks where id=public.fx_task(2) and not requires_approval and approval_waived_by=public.fx_emp(1))
   then raise exception 'Waiver not written'; end if;
 reset role;
 if not exists(select 1 from public.work_task_events where task_id=public.fx_task(2) and event_type='details'
   and old_value->>'requires_approval'='true' and new_value->>'requires_approval'='false' and new_value->>'approval_waived_by'=public.fx_emp(1)::text)
   then raise exception 'Waiver event wrong'; end if;
 set role authenticated;
 -- same value again: no change, no event (the form still has the right time)
 select updated_at into u from public.work_tasks where id=public.fx_task(2);
 perform public.work_update_task(public.fx_task(2),'{"requires_approval":false}',u);
 if (select updated_at from public.work_tasks where id=public.fx_task(2))<>u then raise exception 'No-op changed the task'; end if;
 -- the PM who turned it off joins the task → it switches back on, with an event
 perform public.work_add_collaborator(public.fx_task(2),public.fx_emp(1));
 if not exists(select 1 from public.work_tasks where id=public.fx_task(2) and requires_approval and approval_waived_by is null)
   then raise exception 'Waiver did not switch back'; end if;
 reset role;
 if not exists(select 1 from public.work_task_events where task_id=public.fx_task(2) and event_type='details'
   and new_value->>'reason'='waiver_assigned' and new_value->>'requires_approval'='true' and actor_employee_id=public.fx_emp(1))
   then raise exception 'Switch-back event missing'; end if;
 set role authenticated;
 -- now the PM is on it: cannot turn it off
 select updated_at into u from public.work_tasks where id=public.fx_task(2);
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"requires_approval":false}',%L)$q$,public.fx_task(2),u),'42501');
 -- started, under review, or started before: cannot turn it off
 select updated_at into u from public.work_tasks where id=public.fx_task(4);
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"requires_approval":false}',%L)$q$,public.fx_task(4),u),'22023');
 select updated_at into u from public.work_tasks where id=public.fx_task(5);
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"requires_approval":false}',%L)$q$,public.fx_task(5),u),'22023');
 perform public.work_set_task_status(public.fx_task(7),'in_progress');
 perform public.work_set_task_status(public.fx_task(7),'cancelled');
 perform public.work_set_task_status(public.fx_task(7),'backlog');
 select updated_at into u from public.work_tasks where id=public.fx_task(7);
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"requires_approval":false}',%L)$q$,public.fx_task(7),u),'22023');
 -- back on: PM, any unfinished status
 perform public.fx_as(6);
 select updated_at into u from public.work_tasks where id=public.fx_task(8);
 perform public.work_update_task(public.fx_task(8),'{"requires_approval":false,"priority":"urgent","title":"Fixture task 8b"}',u);
 perform public.fx_as(1);
 perform public.work_set_task_status(public.fx_task(8),'in_progress');
 select updated_at into u from public.work_tasks where id=public.fx_task(8);
 perform public.work_update_task(public.fx_task(8),'{"requires_approval":true}',u);
 if not exists(select 1 from public.work_tasks where id=public.fx_task(8) and requires_approval and approval_waived_by is null
   and priority='urgent' and title='Fixture task 8b') then raise exception 'Switch on / fields wrong'; end if;
 -- a stale form gets PT409 and changes nothing
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"title":"Stale"}',%L)$q$,public.fx_task(8),u-interval '1 second'),'PT409');
 select updated_at into u from public.work_tasks where id=public.fx_task(8);
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"owner":"x"}',%L)$q$,public.fx_task(8),u),'22023');
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{}',%L)$q$,public.fx_task(8),u),'22023');
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"title":"x"}',null)$q$,public.fx_task(8)),'22023');
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"priority":"later"}',%L)$q$,public.fx_task(8),u),'22023');
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"requires_approval":"no"}',%L)$q$,public.fx_task(8),u),'22023');
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"title":"  "}',%L)$q$,public.fx_task(8),u),'22023');
 perform public.fx_expect(format($q$select public.work_update_task(%L,%L,%L)$q$,public.fx_task(8),jsonb_build_object('description',repeat('x',4001)),u),'22023');
 perform public.work_update_task(public.fx_task(8),'{"description":"  บรีฟใหม่  "}',u);
 if (select description from public.work_tasks where id=public.fx_task(8))<>'บรีฟใหม่' then raise exception 'Description wrong'; end if;
end $$;
-- the Work owner on a task may still turn it off
select public.fx_as(4) \gset
do $$ declare u timestamptz; begin
 perform public.work_assign_task(public.fx_task(1),public.fx_emp(4),null);
 select updated_at into u from public.work_tasks where id=public.fx_task(1);
 perform public.work_update_task(public.fx_task(1),'{"requires_approval":false}',u);
 if not exists(select 1 from public.work_tasks where id=public.fx_task(1) and not requires_approval and approval_waived_by=public.fx_emp(4))
   then raise exception 'Owner waiver wrong'; end if;
end $$;
-- members: only their own self-editable task, never the check
select public.fx_as(2) \gset
do $$ declare own uuid := (select id from public.work_tasks where title='Fixture own'); u timestamptz; begin
 select updated_at into u from public.work_tasks where id=own;
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"requires_approval":false}',%L)$q$,own,u),'42501');
 perform public.work_update_task(own,'{"title":"Fixture own edited","priority":"low","requires_approval":true}',u);
 if not exists(select 1 from public.work_tasks where id=own and title='Fixture own edited' and priority='low' and requires_approval)
   then raise exception 'Member edit wrong'; end if;
 select updated_at into u from public.work_tasks where id=public.fx_task(4);
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"title":"x"}',%L)$q$,public.fx_task(4),u),'42501');
 select updated_at into u from public.work_tasks where id=public.fx_task(6);
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"title":"x"}',%L)$q$,public.fx_task(6),coalesce(u,now())),'42501');
end $$;
reset role;
do $$ begin
 if (select count(*) from public.work_task_events where event_type='priority' and task_id=public.fx_task(8)
   and old_value->>'priority'='normal' and new_value->>'priority'='urgent')<>1 then raise exception 'Priority event wrong'; end if;
 if (select count(*) from public.work_task_events where task_id=public.fx_task(8) and event_type='details')<>3 then raise exception 'Details events wrong'; end if;
end $$;
set role authenticated;

-- ---------------------------------------------------------------- people on a task (SCHEMA 4 · 7)
select public.fx_as(1) \gset
do $$ declare got text; begin
 -- swap: a collaborator becomes primary, the old primary becomes a collaborator
 perform public.work_set_primary_assignee(public.fx_task(4),public.fx_emp(3));
 if public.fx_roles(4)<>'2=collaborator:60,3=primary:60' then raise exception 'Swap wrong: %',public.fx_roles(4); end if;
 perform public.work_set_primary_assignee(public.fx_task(4),public.fx_emp(3)); -- same person: no change
 -- someone new: primary with empty hours, the old primary stays as a collaborator
 perform public.work_set_primary_assignee(public.fx_task(9),public.fx_emp(3));
 if public.fx_roles(9)<>'2=collaborator:60,3=primary:-' then raise exception 'New primary wrong: %',public.fx_roles(9); end if;
 perform public.fx_expect(format($q$select public.work_set_primary_assignee(%L,%L)$q$,public.fx_task(9),public.fx_emp(5)),'42501');
 perform public.fx_expect(format($q$select public.work_set_primary_assignee(%L,%L)$q$,public.fx_task(6),public.fx_emp(3)),'22023');
 -- add/remove collaborators
 perform public.fx_expect(format($q$select public.work_add_collaborator(%L,%L)$q$,public.fx_task(9),public.fx_emp(2)),'22023');
 perform public.fx_expect(format($q$select public.work_remove_collaborator(%L,%L)$q$,public.fx_task(9),public.fx_emp(3)),'22023');
 perform public.fx_expect(format($q$select public.work_add_collaborator(%L,%L,0)$q$,public.fx_task(4),public.fx_emp(1)),'22023');
 perform public.work_add_collaborator(public.fx_task(4),public.fx_emp(1),30);
 perform public.work_remove_collaborator(public.fx_task(4),public.fx_emp(1));
 -- removing the primary with others left: the one with most hours (then assigned first) takes over
 perform public.work_assign_task(public.fx_task(3),public.fx_emp(1),90);
 if public.fx_roles(3)<>'1=collaborator:90,2=collaborator:60,3=primary:60' then raise exception 'Add wrong: %',public.fx_roles(3); end if;
 perform public.work_unassign_task(public.fx_task(3),public.fx_emp(3));
 if public.fx_roles(3)<>'1=primary:90,2=collaborator:60' then raise exception 'Promote wrong: %',public.fx_roles(3); end if;
 perform public.work_unassign_task(public.fx_task(3),public.fx_emp(1));
 if public.fx_roles(3)<>'2=primary:60' then raise exception 'Promote 2 wrong: %',public.fx_roles(3); end if;
 -- an empty task takes its first person as primary
 perform public.work_add_collaborator((select id from public.work_tasks where title='Fixture unassigned'),public.fx_emp(3));
 if (select role from public.work_task_assignments a join public.work_tasks t on t.id=a.task_id where t.title='Fixture unassigned')<>'primary'
   then raise exception 'First person not primary'; end if;
 -- hours: empty allowed, out of range refused
 perform public.work_assign_task(public.fx_task(4),public.fx_emp(2),null);
 perform public.fx_expect(format($q$select public.work_assign_task(%L,%L,0)$q$,public.fx_task(4),public.fx_emp(2)),'22023');
 perform public.fx_expect(format($q$select public.work_set_assignment_day(%L,%L,date '2027-01-05',30)$q$,public.fx_task(4),public.fx_emp(2)),'22023');
 perform public.work_assign_task(public.fx_task(4),public.fx_emp(2),60);
 perform public.work_set_assignment_day(public.fx_task(4),public.fx_emp(2),date '2027-01-05',30);
 -- planned days cannot lose their hours
 perform public.fx_expect(format($q$select public.work_assign_task(%L,%L,null)$q$,public.fx_task(4),public.fx_emp(2)),'22023');
 perform public.work_set_assignment_day(public.fx_task(4),public.fx_emp(2),date '2027-01-05',0);
end $$;
select public.fx_as(2) \gset
do $$ begin
 perform public.fx_expect(format($q$select public.work_set_primary_assignee(%L,%L)$q$,public.fx_task(1),public.fx_emp(2)),'42501');
 perform public.fx_expect(format($q$select public.work_add_collaborator(%L,%L)$q$,public.fx_task(1),public.fx_emp(3)),'42501');
 perform public.fx_expect(format($q$select public.work_remove_collaborator(%L,%L)$q$,public.fx_task(2),public.fx_emp(3)),'42501');
end $$;

-- ---------------------------------------------------------------- D6 reads primary and collaborators (SCHEMA 3.5)
select public.fx_as(1) \gset
do $$ declare t text; begin
 -- task 5 is under review, sent by member 2. PM 1 joins as a collaborator: cannot decide and cannot leave.
 perform public.work_add_collaborator(public.fx_task(5),public.fx_emp(1));
 foreach t in array array['done','changes_requested'] loop
  perform public.fx_expect(format($q$select public.work_set_task_status(%L,%L)$q$,public.fx_task(5),t),'42501');
 end loop;
 perform public.fx_expect(format($q$select public.work_remove_collaborator(%L,%L)$q$,public.fx_task(5),public.fx_emp(1)),'42501');
 -- member 3 as collaborator cannot decide either (members never decide)
 perform public.work_add_collaborator(public.fx_task(5),public.fx_emp(3));
 perform public.fx_as(3);
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'done')$q$,public.fx_task(5)),'22023');
 -- the second PM is not on it and did not send it: decides
 perform public.fx_as(6);
 perform public.work_set_task_status(public.fx_task(5),'changes_requested');
end $$;

-- ---------------------------------------------------------------- archive (PERMISSION-MATRIX 3.3)
select public.fx_as(1) \gset
do $$ declare snap jsonb; begin
 -- task 10 (project B) stays out of the PM's reach
 perform public.fx_expect(format($q$select public.work_archive_task(%L)$q$,public.fx_task(10)),'42501');
 -- open flagged work and finished work are archived; both leave the board
 perform public.work_set_blocked(public.fx_task(4),true,'รอคำตอบ');
 perform public.work_archive_task(public.fx_task(4));
 perform public.work_archive_task(public.fx_task(4)); -- same value: no change
 perform public.work_archive_task(public.fx_task(6));
 if not exists(select 1 from public.work_tasks where id=public.fx_task(4) and status='in_progress' and is_blocked and archived_by=public.fx_emp(1))
   then raise exception 'Archive changed the status or flag'; end if;
 -- archived work cannot change until it is restored
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'waiting')$q$,public.fx_task(4)),'22023');
 perform public.fx_expect(format($q$select public.work_set_blocked(%L,false)$q$,public.fx_task(4)),'22023');
 perform public.fx_expect(format($q$select public.work_assign_task(%L,%L,30)$q$,public.fx_task(4),public.fx_emp(1)),'22023');
 perform public.fx_expect(format($q$select public.work_reschedule_task(%L,null,null)$q$,public.fx_task(4)),'22023');
 perform public.fx_expect(format($q$select public.work_update_task(%L,'{"title":"x"}',%L)$q$,public.fx_task(4),
   (select updated_at from public.work_tasks where id=public.fx_task(4))),'22023');
 snap := public.work_project_snapshot('30000000-0000-0000-0000-000000000001');
 if exists(select 1 from jsonb_array_elements(snap->'tasks') x where x->>'id' in (public.fx_task(4)::text,public.fx_task(6)::text))
   or exists(select 1 from jsonb_array_elements(snap->'assignments') x where x->>'task_id'=public.fx_task(4)::text)
   then raise exception 'Archived work on the board'; end if;
 -- the snapshot sends the new fields; empty hours stay empty
 if exists(select 1 from jsonb_array_elements(snap->'tasks') x where not (x ? 'task_no' and x ? 'priority' and x ? 'requires_approval'))
   or exists(select 1 from jsonb_array_elements(snap->'assignments') x where not (x ? 'role'))
   or not exists(select 1 from jsonb_array_elements(snap->'tasks') x where x->>'title'='Fixture unassigned' and x->'estimate_minutes'='null'::jsonb)
   then raise exception 'Snapshot fields wrong'; end if;
 perform public.work_archive_task(public.fx_task(9));
 perform public.work_restore_task(public.fx_task(9));
 perform public.work_restore_task(public.fx_task(9)); -- same value: no change
 perform public.work_set_task_status(public.fx_task(9),'in_progress');
 -- task 4 stays archived (open, flagged) for the rollback below
end $$;
select public.fx_as(2) \gset
do $$ declare mine jsonb; begin
 perform public.fx_expect(format($q$select public.work_archive_task(%L)$q$,public.fx_task(1)),'42501');
 perform public.fx_expect(format($q$select public.work_restore_task(%L)$q$,public.fx_task(4)),'42501');
 -- "งานของฉัน": every project, own rows only, no archived work, open work first
 mine := public.work_my_tasks();
 if (mine->>'complete')::boolean is not true or mine->>'actorId'<>public.fx_emp(2)::text then raise exception 'My tasks header wrong'; end if;
 if exists(select 1 from jsonb_array_elements(mine->'tasks') x where x->>'id'=public.fx_task(4)::text)
   or not exists(select 1 from jsonb_array_elements(mine->'tasks') x where x->>'id'=public.fx_task(10)::text and x->>'project_name'='Fixture B')
   or not exists(select 1 from jsonb_array_elements(mine->'tasks') x where x->>'id'=public.fx_task(9)::text and x->>'role'='collaborator')
   or exists(select 1 from jsonb_array_elements(mine->'tasks') x where x->>'id'=public.fx_task(7)::text)
   then raise exception 'My tasks rows wrong: %',mine; end if;
 if (select count(*) from jsonb_array_elements(mine->'tasks'))<>(select count(*) from public.work_task_assignments a
   join public.work_tasks t on t.id=a.task_id where a.employee_id=public.fx_emp(2) and t.archived_at is null)
   then raise exception 'My tasks count wrong'; end if;
 if (select bool_or(x->>'status' in ('done','cancelled')) from (select x from jsonb_array_elements(mine->'tasks') with ordinality j(x,i) order by i limit 1) f)
   then raise exception 'Finished work listed first'; end if;
 -- evidence is for the Work owner only
 perform 1 from public.work_assignment_migration_0039; if found then raise exception 'Member reads evidence'; end if;
 perform public.fx_expect($q$update public.work_tasks set priority='low'$q$,'42501');
end $$;
select public.fx_as(5) \gset
do $$ begin
 if public.work_my_tasks() is not null then raise exception 'Disabled principal reads tasks'; end if;
 perform public.fx_expect($q$select public.work_create_task(p_project=>'30000000-0000-0000-0000-000000000001',p_title=>'x')$q$,'42501');
end $$;
select public.fx_as(4) \gset
do $$ begin
 if (select count(*) from public.work_assignment_migration_0039)<>12 then raise exception 'Owner cannot read evidence'; end if;
end $$;
reset role;
set role anon;
do $$ begin
 perform public.fx_expect($q$select public.work_my_tasks()$q$,'42501');
 perform public.fx_expect($q$select public.work_update_task(null,'{}',null)$q$,'42501');
 perform public.fx_expect($q$select public.work_create_task(p_project=>null,p_title=>'x')$q$,'42501');
end $$;
reset role;

do $$ declare got text; begin
 -- no 0027 status value is left in a function that works on tasks (B1 grep, as in 0038)
 select string_agg(p.proname,',') into got from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prokind='f' and pg_get_functiondef(p.oid) like '%work_tasks%'
     and pg_get_functiondef(p.oid) ~ '''(ready|revision|approved)''';
 if got is not null then raise exception 'Legacy status left in: %',got; end if;
 -- a task with people has exactly one primary
 if exists(select task_id from public.work_task_assignments group by task_id having count(*) filter (where role='primary')<>1)
   then raise exception 'Task without exactly one primary'; end if;
end $$;

-- ---------------------------------------------------------------- rollback (SCHEMA 8.1)
select count(*) as tasks_before from public.work_tasks \gset
select count(*) as assignments_before from public.work_task_assignments \gset
\ir ../../supabase/rollback/0039_workroom_task_fields_down.sql
do $$ declare got text; begin
 if exists(select 1 from information_schema.columns where table_schema='public' and (
   (table_name='work_tasks' and column_name in ('task_no','description','priority','requires_approval','approval_waived_by','archived_at','archived_by'))
   or (table_name='work_task_assignments' and column_name='role'))) then raise exception 'Columns left'; end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name in ('work_tasks','work_task_assignments')
   and column_name in ('estimate_minutes','allocation_minutes') and is_nullable='YES') then raise exception 'Hours not required again'; end if;
 if (select count(*) from pg_constraint where conname in ('work_tasks_estimate_minutes_check','work_task_assignments_allocation_minutes_check')
   and convalidated)<>2 then raise exception 'Old hour checks missing'; end if;
 -- empty hours: task = sum of its people or 60; person = ceil(task / people)
 select string_agg(title||'='||estimate_minutes,',' order by title) into got from public.work_tasks
   where title in ('Fixture own edited','Fixture unassigned','Fixture task 9');
 if got<>'Fixture own edited=60,Fixture task 9=120,Fixture unassigned=60' then raise exception 'Folded task hours wrong: %',got; end if;
 if (select allocation_minutes from public.work_task_assignments a join public.work_tasks t on t.id=a.task_id where t.title='Fixture unassigned')<>60
   or (select allocation_minutes from public.work_task_assignments where task_id=public.fx_task(9) and employee_id=public.fx_emp(3))<>60
   then raise exception 'Folded person hours wrong'; end if;
 -- archived open work → cancelled without the flag; archived finished work stays
 if not exists(select 1 from public.work_tasks where id=public.fx_task(4) and status='cancelled' and not is_blocked)
   or (select status from public.work_tasks where id=public.fx_task(6))<>'done' then raise exception 'Archive fold wrong'; end if;
 if public.work_schema_version()<>1 then raise exception 'Version not 1'; end if;
 if to_regprocedure('public.work_update_task(uuid,jsonb,timestamptz)') is not null or to_regprocedure('public.work_my_tasks()') is not null
   or to_regprocedure('public.work_create_task(uuid,text,uuid,timestamptz,text,text,integer,boolean,timestamptz)') is not null
   or to_regprocedure('public.work_archive_task(uuid)') is not null or to_regprocedure('public.work_tasks_archived_guard()') is not null
   or to_regprocedure('public.work_reset_waiver_on_assign()') is not null then raise exception 'Functions left'; end if;
 if to_regclass('public.work_tasks_task_no_seq') is not null then raise exception 'Sequence left'; end if;
 if position('requires_approval' in pg_get_functiondef('public.work_set_task_status(uuid,text)'::regprocedure))>0
   or position('role' in pg_get_functiondef('public.work_assign_task(uuid,uuid,integer)'::regprocedure))>0
   or position('task_no' in pg_get_functiondef('public.work_project_snapshot(uuid)'::regprocedure))>0
   or position('coalesce(new.allocation_minutes' in pg_get_functiondef('public.work_check_planned_budget()'::regprocedure))>0
   then raise exception '0038 bodies not restored'; end if;
 -- backups cover every row; evidence stays; 0038 logs keep their append-only triggers
 if (select count(*) from public.work_rollback_0039_fields)<>(select count(*) from public.work_tasks)
   or (select count(*) from public.work_rollback_0039_assignments)<>(select count(*) from public.work_task_assignments)
   or (select count(*) from public.work_assignment_migration_0039)<>12 then raise exception 'Backup or evidence missing'; end if;
 if (select count(*) from pg_trigger where tgname in ('work_events_append_only','work_events_no_truncate') and not tgisinternal)<>14
   then raise exception 'Append-only triggers wrong after rollback'; end if;
end $$;
-- F1: the 0027 and 0037 creators are back exactly as they were before 0039
select md5(pg_get_functiondef('public.work_create_task(uuid,text,integer,timestamptz,timestamptz)'::regprocedure))=:'create_task_before'
  and md5(pg_get_functiondef('public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb)'::regprocedure))=:'typed_before'
  as creators_back \gset
\if :creators_back
\else
  select 1/0; -- the rollback did not restore the 0027/0037 creators
\endif
select (select count(*) from public.work_tasks)=:tasks_before and (select count(*) from public.work_task_assignments)=:assignments_before as same_rows \gset
\if :same_rows
\else
  select 1/0; -- the rollback lost rows
\endif
-- The 0038 web code keeps working: in_progress → done is refused again, old create works.
-- Someone changes task 3's people and closes "Fixture owner own" before 0039 runs again.
set role authenticated;
-- the 0037 creator works on the 0038 schema again (own transaction: its tasks are older than the next one)
select public.fx_as(4) \gset
select public.work_create_typed_project('40000000-0000-0000-0000-000000000040','Fixture typed between','client_sponsor',false,null,null,'{}') is not null as typed_ok \gset
select public.fx_as(1) \gset
do $$ begin
 perform public.fx_expect(format($q$select public.work_set_task_status(%L,'done')$q$,public.fx_task(9)),'22023');
 perform public.work_create_task('30000000-0000-0000-0000-000000000001','Fixture between runs',30);
 perform public.work_assign_task(public.fx_task(3),public.fx_emp(3),120);
 perform public.work_set_task_status((select id from public.work_tasks where title='Fixture owner own'),'cancelled');
end $$;
reset role;
do $$ begin
 -- the 0027 and 0037 creators write their 0038 events again (no number: the column is gone)
 if exists(select 1 from public.work_task_events e join public.work_tasks k on k.id=e.task_id where e.event_type='created'
   and (k.title='Fixture between runs' or k.project_id='40000000-0000-0000-0000-000000000040') and e.new_value ? 'task_no')
   or not exists(select 1 from public.work_tasks where project_id='40000000-0000-0000-0000-000000000040')
   then raise exception 'Creators after rollback wrong'; end if;
end $$;

-- ---------------------------------------------------------------- 0039 again (SCHEMA 8.2)
\ir ../../supabase/migrations/0039_workroom_task_fields.sql
do $$ declare got text; begin
 -- roles from the backup where nobody changed the people (task 4 keeps the swap: 3 primary);
 -- task 3 was changed in between → the rule (3 has most hours)
 if public.fx_roles(4)<>'2=collaborator:60,3=primary:60' or public.fx_roles(9)<>'2=collaborator:60,3=primary:-'
   or public.fx_roles(3)<>'2=collaborator:60,3=primary:120' then
   raise exception 'Second run roles wrong: 3[%] 4[%] 9[%]',public.fx_roles(3),public.fx_roles(4),public.fx_roles(9); end if;
 select string_agg(source||':'||n,',' order by source) into got from (select source,count(*) n from public.work_assignment_migration_0039
   where id>12 group by 1) x;
 if got not like 'rollback_backup:%,rule:2%' then raise exception 'Second run sources wrong: %',got; end if;
 -- fields come back: number, description, priority, the check and who turned it off
 if not exists(select 1 from public.work_tasks where id=public.fx_task(8) and task_no=8 and priority='urgent' and description='บรีฟใหม่' and requires_approval)
   or not exists(select 1 from public.work_tasks where id=public.fx_task(1) and not requires_approval and approval_waived_by=public.fx_emp(4))
   or not exists(select 1 from public.work_tasks where title='Fixture no check' and not requires_approval and approval_waived_by=public.fx_emp(1))
   then raise exception 'Fields not restored'; end if;
 -- a task created in between gets the next number
 if (select task_no from public.work_tasks where title='Fixture between runs')<>(select max(task_no) from public.work_tasks)
   or (select count(distinct task_no) from public.work_tasks)<>(select count(*) from public.work_tasks) then raise exception 'Numbers wrong'; end if;
 -- empty hours come back where nobody changed them
 if (select estimate_minutes from public.work_tasks where title='Fixture unassigned') is not null
   or (select allocation_minutes from public.work_task_assignments where task_id=public.fx_task(9) and employee_id=public.fx_emp(3)) is not null
   or (select estimate_minutes from public.work_tasks where title='Fixture own edited') is not null then raise exception 'Empty hours not restored'; end if;
 -- archived open work gets its status, flag and archive back; the task cancelled in between keeps cancelled
 if not exists(select 1 from public.work_tasks where id=public.fx_task(4) and status='in_progress' and is_blocked and blocked_reason='รอคำตอบ'
   and archived_by=public.fx_emp(1)) or (select archived_at from public.work_tasks where id=public.fx_task(6)) is null
   then raise exception 'Archive not restored'; end if;
 if (select status from public.work_tasks where title='Fixture owner own')<>'cancelled' then raise exception 'Current value lost'; end if;
 if (select count(*) from pg_trigger where tgname in ('work_events_append_only','work_events_no_truncate') and not tgisinternal)<>20
   then raise exception 'Triggers not back'; end if;
end $$;
set role authenticated;
select public.fx_as(2) \gset
do $$ begin
 if public.work_schema_version() is distinct from 2 then raise exception 'Schema version wrong after second run'; end if;
end $$;
reset role;

-- ---------------------------------------------------------------- the whole chain back (0039 then 0038)
\ir ../../supabase/rollback/0039_workroom_task_fields_down.sql
\ir ../../supabase/rollback/0038_workroom_task_status_down.sql
do $$ begin
 if to_regprocedure('public.work_schema_version()') is not null then raise exception '0038 rollback incomplete'; end if;
 if exists(select 1 from public.work_tasks where status not in ('backlog','ready','in_progress','review','revision','approved','done','blocked'))
   then raise exception 'Statuses not legacy'; end if;
end $$;
select 'workroom-task-fields: ok' as result;
