-- Disposable synthetic PostgreSQL fixture ONLY. Never execute against People production.
-- WORKROOM-P1-01: 0038 task statuses (8 values), the "ติดปัญหา" flag, append-only logs,
-- B1 functions, work_schema_version, then rollback (SCHEMA 8.1) and a second run of 0038.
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
create function public.fx_user(n integer) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function public.fx_emp(n integer) returns uuid language sql immutable as $$ select ('20000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
create function public.fx_task(n integer) returns uuid language sql immutable as $$ select ('50000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid $$;
insert into auth.users select public.fx_user(i) from generate_series(1,5) i;
insert into public.employees(id,user_id,status) select public.fx_emp(i),public.fx_user(i),'active' from generate_series(1,5) i;
insert into public.app_users select id,true from auth.users; -- deliberately untrusted legacy owner flags
-- 1 = project PM, 2 and 3 = members who do the work, 4 = Work owner, 5 = disabled
insert into public.work_principals(user_id,employee_id,enabled,is_work_owner) select public.fx_user(i),public.fx_emp(i),i<>5,i=4 from generate_series(1,5) i;
insert into public.work_projects(id,name) values ('30000000-0000-0000-0000-000000000001','Fixture A');
insert into public.work_project_members values
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(1),'pm'),
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(2),'member'),
 ('30000000-0000-0000-0000-000000000001',public.fx_emp(3),'member');
-- Tasks in every legacy status, written before 0038 exists.
insert into public.work_tasks(id,project_id,title,status,estimate_minutes,created_by,self_editable,created_at,updated_at)
select public.fx_task(n),'30000000-0000-0000-0000-000000000001','Fixture task '||n,s,60,public.fx_emp(case when n=12 then 2 else 1 end),n=12,
  '2026-12-01 09:00+07','2026-12-05 09:00+07'
from (values (1,'backlog'),(2,'ready'),(3,'in_progress'),(4,'review'),(5,'revision'),(6,'approved'),(7,'done'),
  (8,'blocked'),(9,'blocked'),(10,'blocked'),(11,'blocked'),(12,'ready'),(13,'approved'),(14,'backlog')) v(n,s);
insert into public.work_task_assignments(task_id,project_id,employee_id,allocation_minutes)
select public.fx_task(n),'30000000-0000-0000-0000-000000000001',public.fx_emp(2),60 from unnest(array[1,2,3,4,5,7,8,12,14]) n;
insert into public.work_task_assignments values (public.fx_task(3),'30000000-0000-0000-0000-000000000001',public.fx_emp(3),60);
-- History for the old "blocked" rows (L4): 8 = blocked twice, the latest from in_progress;
-- 9 = no history; 10 = from revision; 11 = from a value that is not open work.
insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value,created_at) values
 (public.fx_task(8),public.fx_user(2),public.fx_emp(2),'status','{"status":"backlog"}','{"status":"blocked"}','2026-12-01 10:00+07'),
 (public.fx_task(8),public.fx_user(2),public.fx_emp(2),'status','{"status":"blocked"}','{"status":"in_progress"}','2026-12-02 10:00+07'),
 (public.fx_task(8),public.fx_user(2),public.fx_emp(2),'status','{"status":"in_progress"}','{"status":"blocked"}','2026-12-03 10:00+07'),
 (public.fx_task(10),public.fx_user(1),public.fx_emp(1),'status','{"status":"revision"}','{"status":"blocked"}','2026-12-03 11:00+07'),
 (public.fx_task(11),public.fx_user(1),public.fx_emp(1),'status','{"status":"approved"}','{"status":"blocked"}','2026-12-03 12:00+07');

\ir ../../supabase/migrations/0038_workroom_task_status.sql

-- ---------------------------------------------------------------- conversion (SCHEMA 3.2)
do $$ declare got text; begin
 select string_agg(right(id::text,2)||'='||status||case when is_blocked then '!' else '' end,',' order by id) into got from public.work_tasks;
 if got<>'01=backlog,02=todo,03=in_progress,04=review,05=changes_requested,06=done,07=done,08=in_progress!,09=todo!,10=changes_requested!,11=todo!,12=todo,13=done,14=backlog'
   then raise exception 'Conversion wrong: %',got; end if;
 select string_agg(source||':'||n,',' order by source) into got from (select source,count(*) n from public.work_status_migration_0038 group by 1) x;
 if got<>'event:2,fallback:2,map:10' then raise exception 'Evidence sources wrong: %',got; end if;
 if (select count(*) from public.work_status_migration_0038 where source='fallback' and old_status='blocked' and new_status='todo' and is_blocked)<>2
   then raise exception 'Fallback count wrong'; end if;
 -- 8: latest blocked event decides the status; time and person come from that event
 if not exists(select 1 from public.work_tasks where id=public.fx_task(8) and blocked_at='2026-12-03 10:00+07' and blocked_by=public.fx_emp(2)
   and blocked_reason='ติดปัญหา (ย้ายมาจากสถานะเดิม)') then raise exception 'Flag from history wrong'; end if;
 if not exists(select 1 from public.work_tasks where id=public.fx_task(9) and blocked_by is null and blocked_at is not null)
   then raise exception 'Flag without history wrong'; end if;
 if exists(select 1 from public.work_tasks where not is_blocked and (blocked_reason is not null or blocked_at is not null or blocked_by is not null))
   then raise exception 'Unflagged task keeps flag data'; end if;
 -- nobody did this: no task events, no activity time
 if (select count(*) from public.work_task_events)<>5 then raise exception 'Conversion wrote events'; end if;
 if exists(select 1 from public.work_tasks where updated_at<>'2026-12-05 09:00+07') then raise exception 'Conversion touched updated_at'; end if;
 if (select self_editable from public.work_tasks where id=public.fx_task(12)) is not true then raise exception 'Self-editable lost'; end if;
end $$;

-- ---------------------------------------------------------------- checks on the table
do $$ begin
 begin update public.work_tasks set status='ready' where id=public.fx_task(1); raise exception 'Legacy status allowed'; exception when check_violation then null; end;
 begin update public.work_tasks set is_blocked=true where id=public.fx_task(1); raise exception 'Flag without reason allowed'; exception when check_violation then null; end;
 begin update public.work_tasks set blocked_reason='x' where id=public.fx_task(1); raise exception 'Reason without flag allowed'; exception when check_violation then null; end;
 begin update public.work_tasks set is_blocked=true,blocked_reason=E'\n\t ',blocked_at=now() where id=public.fx_task(1);
   raise exception 'Whitespace-only reason stored'; exception when check_violation then null; end;
 begin update public.work_tasks set is_blocked=true,blocked_reason=repeat('x',501),blocked_at=now() where id=public.fx_task(1);
   raise exception 'Long reason allowed'; exception when check_violation then null; end;
 begin update public.work_tasks set is_blocked=true,blocked_reason='x',blocked_at=now() where id=public.fx_task(7);
   raise exception 'Flag on done allowed'; exception when check_violation then null; end;
 -- event types: the old 7 and the new 11 insert, anything else does not (SCHEMA 6)
 insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
   select public.fx_task(1),public.fx_user(1),public.fx_emp(1),x,'{}' from unnest(array['created','assignment','status','schedule','details','plan','time',
     'blocked','priority','reviewer','review_submitted','review_decided','checklist','link','comment_deleted','archived','restored','stage']) x;
 begin insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
   values(public.fx_task(1),public.fx_user(1),public.fx_emp(1),'bogus','{}'); raise exception 'Unknown event type allowed';
 exception when check_violation then null; end;
end $$;

-- ---------------------------------------------------------------- append-only logs (SCHEMA 6)
-- Run as the table owner on purpose: app roles have no write grant at all.
do $$ declare tbl text; begin
 begin update public.work_task_events set new_value='{}' where id=(select min(id) from public.work_task_events);
   raise exception 'Event update allowed'; exception when insufficient_privilege then null; end;
 begin delete from public.work_task_events where id=(select min(id) from public.work_task_events);
   raise exception 'Event delete allowed'; exception when insufficient_privilege then null; end;
 begin update public.work_status_migration_0038 set new_status='done'; raise exception 'Evidence update allowed'; exception when insufficient_privilege then null; end;
 begin delete from public.work_status_migration_0038; raise exception 'Evidence delete allowed'; exception when insufficient_privilege then null; end;
 foreach tbl in array array['work_task_events','work_membership_events','work_enrollment_events','work_project_creation_events',
   'work_capacity_schedule_events','work_status_migration_0038','work_rollback_0038_status'] loop
   begin execute format('truncate public.%I',tbl); raise exception 'Truncate % allowed',tbl; exception when insufficient_privilege then null; end;
 end loop;
 if (select count(*) from pg_trigger where tgname in ('work_events_append_only','work_events_no_truncate') and not tgisinternal)<>14
   then raise exception 'Append-only triggers missing'; end if;
end $$;

-- ---------------------------------------------------------------- transition table (PR #82)
-- Every pair of the 8 statuses, for a PM, the Work owner and an assigned member.
-- Before each move out of review, member 2 (the assignee) is the latest to send it to review,
-- so D6 never applies here: the PM is neither an assignee nor the sender (D6 has its own block).
do $$
declare s text[] := array['backlog','todo','in_progress','waiting','review','changes_requested','done','cancelled'];
  allowed jsonb := '{"backlog":["todo","in_progress","cancelled"],"todo":["in_progress","backlog","cancelled"],
    "in_progress":["review","waiting","cancelled"],"waiting":["in_progress","cancelled"],
    "review":["done","changes_requested","in_progress","cancelled"],"changes_requested":["review","cancelled"],
    "done":["in_progress"],"cancelled":["backlog"]}';
  who integer; f text; t text; expect boolean; ok boolean; n integer := 0; moved integer := 0; sent integer := 0; before bigint;
begin
  select count(*) into before from public.work_task_events where task_id=public.fx_task(14) and event_type='status';
  foreach who in array array[1,4,2] loop
    perform set_config('request.jwt.claim.sub',public.fx_user(who)::text,true);
    foreach f in array s loop foreach t in array s loop
      update public.work_tasks set status=f where id=public.fx_task(14);
      if f='review' then
        insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,old_value,new_value)
          values(public.fx_task(14),public.fx_user(2),public.fx_emp(2),'status','{"status":"in_progress"}','{"status":"review"}');
        sent := sent+1;
      end if;
      expect := (allowed->f) ? t;
      if who=2 then expect := expect and f not in ('done','cancelled') and t not in ('done','changes_requested','cancelled','backlog'); end if;
      begin perform public.work_set_task_status(public.fx_task(14),t); ok := true;
      exception when sqlstate '22023' then ok := false; end;
      if ok is distinct from expect then raise exception 'Transition % -> % as fixture % gave %',f,t,who,ok; end if;
      if ok then
        moved := moved+1;
        if (select status from public.work_tasks where id=public.fx_task(14))<>t then raise exception 'Status not written'; end if;
      end if;
      n := n+1;
    end loop; end loop;
  end loop;
  if n<>192 or moved<>2*19+8 then raise exception 'Matrix size wrong: % pairs, % moves',n,moved; end if;
  if (select count(*) from public.work_task_events where task_id=public.fx_task(14) and event_type='status')-before<>moved+sent
    then raise exception 'Status events missing'; end if;
  update public.work_tasks set status='backlog' where id=public.fx_task(14);
end $$;

-- ---------------------------------------------------------------- D6 (SCHEMA 3.3 interim, 3.5)
-- Nobody approves or returns work they do or were the latest to send to review; only the
-- Work owner is exempt. Task 14 again: the PM (1) and the Work owner (4) are its assignees
-- for this block only and are removed at the end.
insert into public.work_project_members values ('30000000-0000-0000-0000-000000000001',public.fx_emp(4),'member');
insert into public.work_task_assignments values
 (public.fx_task(14),'30000000-0000-0000-0000-000000000001',public.fx_emp(1),30),
 (public.fx_task(14),'30000000-0000-0000-0000-000000000001',public.fx_emp(4),30);
set role authenticated;
do $$
declare t text;
begin
 -- member 2 does the work and sends it to review
 perform set_config('request.jwt.claim.sub',public.fx_user(2)::text,true);
 perform public.work_set_task_status(public.fx_task(14),'in_progress');
 perform public.work_set_task_status(public.fx_task(14),'review');
 -- 1. a PM who is an assignee: 42501
 perform set_config('request.jwt.claim.sub',public.fx_user(1)::text,true);
 foreach t in array array['done','changes_requested'] loop
  begin perform public.work_set_task_status(public.fx_task(14),t); raise exception 'Assignee PM decided review (%)',t;
  exception when insufficient_privilege then null; end;
 end loop;
 -- 2. the Work owner who is an assignee: allowed
 perform set_config('request.jwt.claim.sub',public.fx_user(4)::text,true);
 perform public.work_set_task_status(public.fx_task(14),'changes_requested');
 perform set_config('request.jwt.claim.sub',public.fx_user(2)::text,true);
 perform public.work_set_task_status(public.fx_task(14),'review');
 -- 3. N1: the assignee PM cannot take themselves off work under review (then approve it): 42501;
 --    nothing changes. The Work owner may leave it.
 perform set_config('request.jwt.claim.sub',public.fx_user(1)::text,true);
 begin perform public.work_unassign_task(public.fx_task(14),public.fx_emp(1)); raise exception 'Assignee PM left work under review';
 exception when insufficient_privilege then null; end;
 if not exists (select 1 from public.work_task_assignments where task_id=public.fx_task(14) and employee_id=public.fx_emp(1))
  then raise exception 'Refused self-removal changed the assignment'; end if;
 perform set_config('request.jwt.claim.sub',public.fx_user(4)::text,true);
 perform public.work_unassign_task(public.fx_task(14),public.fx_emp(4));
 -- 4. a PM who is not an assignee but sent it to review on someone's behalf: 42501
 --    (the PM withdraws it from review first, then leaves it: allowed outside review)
 perform set_config('request.jwt.claim.sub',public.fx_user(1)::text,true);
 perform public.work_set_task_status(public.fx_task(14),'in_progress');
 perform public.work_unassign_task(public.fx_task(14),public.fx_emp(1));
 perform public.work_set_task_status(public.fx_task(14),'review');
 foreach t in array array['done','changes_requested'] loop
  begin perform public.work_set_task_status(public.fx_task(14),t); raise exception 'Sender PM decided review (%)',t;
  exception when insufficient_privilege then null; end;
 end loop;
 -- 5. a PM who neither does the work nor sent it: allowed
 perform set_config('request.jwt.claim.sub',public.fx_user(2)::text,true);
 perform public.work_set_task_status(public.fx_task(14),'in_progress');
 perform public.work_set_task_status(public.fx_task(14),'review');
 perform set_config('request.jwt.claim.sub',public.fx_user(1)::text,true);
 perform public.work_set_task_status(public.fx_task(14),'done');
 if (select status from public.work_tasks where id=public.fx_task(14))<>'done' then raise exception 'D6 allowed move not written'; end if;
end $$;
reset role;
update public.work_tasks set status='backlog' where id=public.fx_task(14);
delete from public.work_task_assignments where task_id=public.fx_task(14) and employee_id in (public.fx_emp(1),public.fx_emp(4));
delete from public.work_project_members where employee_id=public.fx_emp(4);

set role authenticated;
-- ---------------------------------------------------------------- B1 · member 2 (SCHEMA 7.1)
select set_config('request.jwt.claim.sub',public.fx_user(2)::text,false);
do $$ declare today date := (current_timestamp at time zone 'Asia/Bangkok')::date; begin
 if public.work_schema_version() is distinct from 1 then raise exception 'Schema version wrong'; end if;
 -- own todo task: edit and plan still work (ready → todo)
 perform public.work_edit_own_task(public.fx_task(12),'Fixture own task',90,null,null);
 perform public.work_set_assignment_day(public.fx_task(12),public.fx_emp(2),date '2027-01-05',60);
 if (select allocation_minutes from public.work_task_assignments where task_id=public.fx_task(12))<>90 then raise exception 'Own edit lost'; end if;
 -- time goes on started work only
 perform public.work_set_reported_time(public.fx_task(3),today,30);
 perform public.work_set_reported_time(public.fx_task(4),today,30);
 perform public.work_set_reported_time(public.fx_task(5),today,30);
 begin perform public.work_set_reported_time(public.fx_task(1),today,30); raise exception 'Time on backlog allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_reported_time(public.fx_task(2),today,30); raise exception 'Time on todo allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_reported_time(public.fx_task(7),today,30); raise exception 'Time on done allowed'; exception when sqlstate '22023' then null; end;
 -- a member moves its own work, never someone else's
 perform public.work_set_task_status(public.fx_task(3),'waiting');
 perform public.work_set_reported_time(public.fx_task(3),today,45);
 begin perform public.work_set_task_status(public.fx_task(6),'in_progress'); raise exception 'Unassigned task moved'; exception when insufficient_privilege then null; end;
 begin perform public.work_set_task_status(public.fx_task(4),'done'); raise exception 'Member approved'; exception when sqlstate '22023' then null; end;
 -- flag: reason required, 1-500 characters after trimming
 begin perform public.work_set_blocked(public.fx_task(3),true,'   '); raise exception 'Empty reason allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_blocked(public.fx_task(3),true,E'\n\t \r'); raise exception 'Whitespace-only reason allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_blocked(public.fx_task(3),true,null); raise exception 'No reason allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_blocked(public.fx_task(3),true,repeat('ก',501)); raise exception 'Long reason allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_blocked(public.fx_task(3),null,'x'); raise exception 'Null flag allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_blocked(public.fx_task(7),true,'x'); raise exception 'Flag on done allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_blocked(public.fx_task(6),true,'x'); raise exception 'Flag on unassigned task allowed'; exception when insufficient_privilege then null; end;
 perform public.work_set_blocked(public.fx_task(3),true,'  รอไฟล์จากลูกค้า  ');
 perform public.work_set_blocked(public.fx_task(3),true,'รอไฟล์จากลูกค้า'); -- same value: no change
 if not exists(select 1 from public.work_tasks where id=public.fx_task(3) and status='waiting' and is_blocked
   and blocked_reason='รอไฟล์จากลูกค้า' and blocked_by=public.fx_emp(2)) then raise exception 'Flag not set'; end if;
 perform public.work_set_blocked(public.fx_task(5),true,repeat('ก',500));
 perform public.work_set_blocked(public.fx_task(5),false);
 perform public.work_set_blocked(public.fx_task(5),false); -- same value: no change
 begin update public.work_tasks set is_blocked=false where id=public.fx_task(3); raise exception 'Direct write allowed'; exception when insufficient_privilege then null; end;
 begin perform 1 from public.work_status_migration_0038; if found then raise exception 'Member reads evidence'; end if; end;
end $$;
select blocked_at::text as t03_at from public.work_tasks where id=public.fx_task(3) \gset
-- member 3 shares task 3: may change the reason, the first time and person stay
select set_config('request.jwt.claim.sub',public.fx_user(3)::text,false);
do $$ begin
 perform public.work_set_blocked(public.fx_task(3),true,'รอคำตอบจากลูกค้า');
 begin perform public.work_set_blocked(public.fx_task(4),true,'x'); raise exception 'Flag by non-assignee allowed'; exception when insufficient_privilege then null; end;
 if not exists(select 1 from public.work_tasks where id=public.fx_task(3) and blocked_reason='รอคำตอบจากลูกค้า' and blocked_by=public.fx_emp(2))
   then raise exception 'Reason change lost the first flag'; end if;
end $$;
select (blocked_at::text = :'t03_at') as same_at from public.work_tasks where id=public.fx_task(3) \gset
\if :same_at
\else
  select 1/0; -- changing the reason moved the flag time
\endif
-- disabled principal
select set_config('request.jwt.claim.sub',public.fx_user(5)::text,false);
do $$ begin
 begin perform public.work_set_blocked(public.fx_task(3),false); raise exception 'Disabled principal changed the flag'; exception when insufficient_privilege then null; end;
 begin perform public.work_set_task_status(public.fx_task(3),'in_progress'); raise exception 'Disabled principal moved work'; exception when insufficient_privilege then null; end;
end $$;

-- ---------------------------------------------------------------- B1 · PM (SCHEMA 7.1)
select set_config('request.jwt.claim.sub',public.fx_user(1)::text,false);
do $$ declare snap jsonb; begin
 perform public.work_set_task_status(public.fx_task(4),'done');
 perform public.work_set_task_status(public.fx_task(6),'in_progress');
 -- cancelling flagged work clears the flag (finished work is never flagged)
 perform public.work_set_blocked(public.fx_task(5),true,'รอทีมอื่น');
 perform public.work_set_task_status(public.fx_task(5),'cancelled');
 if exists(select 1 from public.work_tasks where id=public.fx_task(5) and (is_blocked or blocked_reason is not null or status<>'cancelled'))
   then raise exception 'Cancel kept the flag'; end if;
 begin perform public.work_set_blocked(public.fx_task(5),true,'x'); raise exception 'Flag on cancelled allowed'; exception when sqlstate '22023' then null; end;
 -- closed = done or cancelled for assignments and plans
 begin perform public.work_assign_task(public.fx_task(7),public.fx_emp(3),30); raise exception 'Assign on done allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_assign_task(public.fx_task(5),public.fx_emp(3),30); raise exception 'Assign on cancelled allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_unassign_task(public.fx_task(7),public.fx_emp(2)); raise exception 'Unassign on done allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_unassign_task(public.fx_task(5),public.fx_emp(2)); raise exception 'Unassign on cancelled allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_assignment_day(public.fx_task(7),public.fx_emp(2),date '2027-01-06',30); raise exception 'Plan on done allowed'; exception when sqlstate '22023' then null; end;
 begin perform public.work_set_assignment_day(public.fx_task(5),public.fx_emp(2),date '2027-01-06',30); raise exception 'Plan on cancelled allowed'; exception when sqlstate '22023' then null; end;
 perform public.work_assign_task(public.fx_task(2),public.fx_emp(3),30); -- open work still takes people
 -- the snapshot sends the flag and its reason
 snap := public.work_project_snapshot('30000000-0000-0000-0000-000000000001');
 if exists(select 1 from jsonb_array_elements(snap->'tasks') x where not (x ? 'is_blocked' and x ? 'blocked_reason'))
   then raise exception 'Snapshot misses the flag'; end if;
 if not exists(select 1 from jsonb_array_elements(snap->'tasks') x where x->>'id'=public.fx_task(3)::text
   and (x->>'is_blocked')::boolean and x->>'blocked_reason'='รอคำตอบจากลูกค้า') then raise exception 'Snapshot flag wrong'; end if;
 begin perform 1 from public.work_status_migration_0038; if found then raise exception 'PM reads evidence'; end if; end;
end $$;
select set_config('request.jwt.claim.sub',public.fx_user(2)::text,false);
do $$ begin
 begin perform public.work_set_reported_time(public.fx_task(5),(current_timestamp at time zone 'Asia/Bangkok')::date,10);
   raise exception 'Time on cancelled allowed'; exception when sqlstate '22023' then null; end;
end $$;
select set_config('request.jwt.claim.sub',public.fx_user(4)::text,false);
do $$ begin
 if (select count(*) from public.work_status_migration_0038)<>14 then raise exception 'Owner cannot read evidence'; end if;
end $$;
reset role;
set role anon;
do $$ begin
 begin perform public.work_schema_version(); raise exception 'Anon version call allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_set_blocked(public.fx_task(3),false); raise exception 'Anon flag allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$ declare got text; begin
 -- every real flag change is one "blocked" event; repeats of the same value write nothing
 select string_agg(right(task_id::text,2)||':'||(new_value->>'is_blocked'),',' order by id) into got
   from public.work_task_events where event_type='blocked' and task_id<>public.fx_task(1);
 if got<>'03:true,05:true,05:false,03:true,05:true,05:false' then raise exception 'Flag events wrong: %',got; end if;
 if (select new_value->>'cleared_by_status' from public.work_task_events where event_type='blocked' and task_id=public.fx_task(5) order by id desc limit 1)<>'cancelled'
   then raise exception 'Cancel flag event wrong'; end if;
 -- no 0027 status value is left in a function that works on tasks (B1 grep)
 select string_agg(p.proname,',') into got from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prokind='f' and pg_get_functiondef(p.oid) like '%work_tasks%'
     and pg_get_functiondef(p.oid) ~ '''(ready|revision|approved)''';
 if got is not null then raise exception 'Legacy status left in: %',got; end if;
 select string_agg(p.proname,',') into got from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prokind='f' and pg_get_functiondef(p.oid) like '%work_tasks%'
     and p.proname not in ('work_set_task_status','work_set_blocked') and pg_get_functiondef(p.oid) like '%''blocked''%';
 if got is not null then raise exception 'Old blocked status left in: %',got; end if;
end $$;

-- ---------------------------------------------------------------- rollback (SCHEMA 8.1)
\ir ../../supabase/rollback/0038_workroom_task_status_down.sql
do $$ declare got text; begin
 select string_agg(right(id::text,2)||'='||status,',' order by id) into got from public.work_tasks;
 if got<>'01=backlog,02=ready,03=blocked,04=done,05=done,06=in_progress,07=done,08=blocked,09=blocked,10=blocked,11=blocked,12=ready,13=approved,14=backlog'
   then raise exception 'Rollback statuses wrong: %',got; end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='work_tasks' and column_name like '%blocked%')
   then raise exception 'Flag columns left'; end if;
 if to_regprocedure('public.work_schema_version()') is not null or to_regprocedure('public.work_set_blocked(uuid,boolean,text)') is not null
   or to_regprocedure('public.work_events_append_only()') is not null then raise exception 'Functions left'; end if;
 if exists(select 1 from pg_trigger where tgname in ('work_events_append_only','work_events_no_truncate')) then raise exception 'Triggers left'; end if;
 if (select convalidated from pg_constraint where conname='work_task_events_event_type_check') is not false then raise exception 'Event check should be not valid'; end if;
 if position('''revision''' in pg_get_functiondef('public.work_set_task_status(uuid,text)'::regprocedure))=0
   or position('is_blocked' in pg_get_functiondef('public.work_project_snapshot(uuid)'::regprocedure))>0 then raise exception '0027 bodies not restored'; end if;
 if (select count(*) from public.work_rollback_0038_status)<>14 or (select count(*) from public.work_status_migration_0038)<>14
   then raise exception 'Backup or evidence missing'; end if;
 begin insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
   values(public.fx_task(1),public.fx_user(1),public.fx_emp(1),'blocked','{}'); raise exception 'New event type allowed after rollback';
 exception when check_violation then null; end;
end $$;
-- The old web code keeps working, and someone moves task 9 before 0038 runs again.
set role authenticated;
select set_config('request.jwt.claim.sub',public.fx_user(1)::text,false);
select public.work_set_task_status(public.fx_task(9),'in_progress');
reset role;

-- ---------------------------------------------------------------- 0038 again (SCHEMA 8.2)
\ir ../../supabase/migrations/0038_workroom_task_status.sql
do $$ declare got text; begin
 select string_agg(right(id::text,2)||'='||status||case when is_blocked then '!' else '' end,',' order by id) into got from public.work_tasks;
 if got<>'01=backlog,02=todo,03=waiting!,04=done,05=cancelled,06=in_progress,07=done,08=in_progress!,09=in_progress,10=changes_requested!,11=todo!,12=todo,13=done,14=backlog'
   then raise exception 'Second run wrong: %',got; end if;
 if not exists(select 1 from public.work_tasks where id=public.fx_task(3) and blocked_reason='รอคำตอบจากลูกค้า' and blocked_by=public.fx_emp(2))
   or not exists(select 1 from public.work_tasks where id=public.fx_task(8) and blocked_at='2026-12-03 10:00+07' and blocked_by=public.fx_emp(2))
   then raise exception 'Backup flag not restored'; end if;
 select string_agg(source||':'||n,',' order by source) into got from (select source,count(*) n from public.work_status_migration_0038
   where id>14 group by 1) x;
 if got<>'map:1,rollback_backup:13' then raise exception 'Second run sources wrong: %',got; end if;
 if (select count(*) from pg_trigger where tgname in ('work_events_append_only','work_events_no_truncate'))<>14 then raise exception 'Triggers not back'; end if;
 if (select convalidated from pg_constraint where conname='work_task_events_event_type_check') is not true then raise exception 'Event check not valid'; end if;
end $$;
select (blocked_at::text = :'t03_at') as same_at from public.work_tasks where id=public.fx_task(3) \gset
\if :same_at
\else
  select 1/0; -- the flag time did not come back
\endif
set role authenticated;
select set_config('request.jwt.claim.sub',public.fx_user(2)::text,false);
do $$ begin
 if public.work_schema_version() is distinct from 1 then raise exception 'Schema version wrong after second run'; end if;
end $$;
reset role;
select 'workroom-status: ok' as result;
