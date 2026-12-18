-- Disposable fixture only. Explicit weekly schedule provisioning; zero != unknown.
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ declare e uuid:='20000000-0000-0000-0000-000000000002'; w date:='2027-02-01';
  empty_week jsonb:='[null,null,null,null,null,null,null]';
begin
 if public.work_owner_week_schedule(e,w) is not null then raise exception 'PM raw schedule leak'; end if;
 begin perform public.work_set_week_schedule(e,w,empty_week,empty_week); raise exception 'PM schedule write'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ declare e uuid:='20000000-0000-0000-0000-000000000006'; w date:='2027-02-01';
  empty_week jsonb:='[null,null,null,null,null,null,null]';
  planned jsonb:='[480,0,null,240,null,null,null]';
  changed jsonb:='[null,0,null,360,null,null,null]';
begin
 if public.work_owner_week_schedule(e,w)->'minutes' is distinct from empty_week then raise exception 'Missing schedule not unknown'; end if;
 begin perform public.work_set_week_schedule(e,w,empty_week,'[480,0,null,240,null,null,1441]'); raise exception 'Invalid minutes accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_set_week_schedule(e,w,empty_week,'[480,0,null,240,null,null,"30"]'); raise exception 'String minutes accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_set_week_schedule(e,w+1,empty_week,planned); raise exception 'Non-Monday accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_set_week_schedule(e,w,'[]',planned); raise exception 'Short week accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.work_set_week_schedule('20000000-0000-0000-0000-000000000005',w,empty_week,planned); raise exception 'Disabled target accepted'; exception when insufficient_privilege then null; end;
 perform public.work_set_week_schedule(e,w,empty_week,planned);
 if public.work_owner_week_schedule(e,w)->'minutes' is distinct from planned then raise exception 'Schedule round-trip failed'; end if;
 perform public.work_set_week_schedule(e,w,planned,planned);
 if (select count(*) from public.work_capacity_schedule_events where employee_id=e)<>3 then raise exception 'No-op audit or missing events'; end if;
 begin perform public.work_set_week_schedule(e,w,'[480,null,null,240,null,null,null]',changed); raise exception 'Stale schedule accepted'; exception when sqlstate 'PT409' then null; end;
 if public.work_owner_week_schedule(e,w)->'minutes' is distinct from planned then raise exception 'Stale partial write'; end if;
 perform public.work_set_week_schedule(e,w,planned,changed);
 if public.work_owner_week_schedule(e,w)->'minutes' is distinct from changed then raise exception 'Clear/update failed'; end if;
 if (select count(*) from public.work_capacity_schedule_events where employee_id=e and actor_employee_id=public.work_actor() and actor_user_id=auth.uid())<>5 then raise exception 'Audit count or actor mismatch'; end if;
 begin delete from public.work_capacity_schedule_events where employee_id=e; raise exception 'Audit deletion allowed'; exception when insufficient_privilege then null; end;
 begin update public.work_capacity_schedule set scheduled_minutes=60; raise exception 'Raw owner write allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',false);
do $$ begin
 if public.work_owner_week_schedule(public.work_actor(),'2027-02-01') is not null then raise exception 'Employee raw schedule leak'; end if;
 if exists(select 1 from public.work_capacity_schedule_events) then raise exception 'Employee audit leak'; end if;
 begin perform public.work_set_week_schedule(public.work_actor(),'2027-02-01','[null,null,null,null,null,null,null]','[0,0,0,0,0,0,0]'); raise exception 'Employee schedule write'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.app_users set is_active=false where id='10000000-0000-0000-0000-000000000004';
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ begin
 if public.work_owner_week_schedule('20000000-0000-0000-0000-000000000006','2027-02-01') is not null then raise exception 'Suspended owner read'; end if;
 begin perform public.work_set_week_schedule('20000000-0000-0000-0000-000000000006','2027-02-01','[null,0,null,360,null,null,null]','[0,0,0,0,0,0,0]'); raise exception 'Suspended owner write'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.app_users set is_active=true where id='10000000-0000-0000-0000-000000000004';
set role anon;
do $$ begin
 begin perform public.work_owner_week_schedule('20000000-0000-0000-0000-000000000006','2027-02-01'); raise exception 'Anon schedule read'; exception when insufficient_privilege then null; end;
 begin perform public.work_set_week_schedule('20000000-0000-0000-0000-000000000006','2027-02-01','[null,0,null,360,null,null,null]','[0,0,0,0,0,0,0]'); raise exception 'Anon schedule write'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.work_capacity_schedule where employee_id='20000000-0000-0000-0000-000000000006' and work_date between '2027-02-01' and '2027-02-07')<>2 then raise exception 'Trusted schedule readback count'; end if;
 if not exists(select 1 from public.work_capacity_schedule where employee_id='20000000-0000-0000-0000-000000000006' and work_date='2027-02-02' and scheduled_minutes=0) then raise exception 'Explicit zero lost'; end if;
 if (select count(*) from public.work_capacity_schedule_events)<>5 then raise exception 'Unexpected audit after denied calls'; end if;
end $$;
select 'Synthetic owner-only explicit weekly schedule, stale-write protection, privacy and audit passed' as result;

set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ declare roster jsonb:=public.work_owner_schedule_roster();
begin
 if roster->>'actorId' is distinct from public.work_actor()::text or not exists(select 1 from jsonb_array_elements(roster->'rows') r where r->>'employeeId'='20000000-0000-0000-0000-000000000006') then raise exception 'Global schedule roster missing enrolled employee without project'; end if;
 if exists(select 1 from jsonb_array_elements(roster->'rows') r where r->>'employeeId'='20000000-0000-0000-0000-000000000005' or (r - array['employeeId','label'])<>'{}'::jsonb) then raise exception 'Schedule roster privacy failed'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ begin
 if public.work_owner_schedule_roster() is not null then raise exception 'PM schedule roster leak'; end if;
end $$;
reset role;
