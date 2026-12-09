-- Run only from the synthetic task-boundary fixture, after all prior assertions.
reset role;
insert into auth.users values
 ('10000000-0000-0000-0000-000000000006'),
 ('10000000-0000-0000-0000-000000000007'),
 ('10000000-0000-0000-0000-000000000008');
insert into public.app_users(id,is_owner,is_active) values
 ('10000000-0000-0000-0000-000000000006',true,true),
 ('10000000-0000-0000-0000-000000000007',false,false),
 ('10000000-0000-0000-0000-000000000008',false,true);
insert into public.employees(id,user_id,status,first_name) values
 ('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000006','active','Fixture enrollment'),
 ('20000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000007','active','Fixture suspended'),
 ('20000000-0000-0000-0000-000000000008','10000000-0000-0000-0000-000000000008','active','Fixture duplicate'),
 ('20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000008','inactive','Fixture duplicate');
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
do $$ begin
 if public.work_owner_enrollment_candidates() is not null then raise exception 'Nonowner enrollment roster leak'; end if;
 begin perform public.work_enroll_employee('20000000-0000-0000-0000-000000000006'); raise exception 'Nonowner enrollment allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
do $$ declare target uuid:='20000000-0000-0000-0000-000000000006'; s jsonb:=public.work_owner_enrollment_candidates();
begin
 if s is null or s->>'actorId' is distinct from public.work_actor()::text or jsonb_array_length(s->'rows')<>1 then raise exception 'Enrollment roster incorrect'; end if;
 if s->'rows'->0->>'employeeId' is distinct from target::text or ((s->'rows'->0) - array['employeeId','label'])<>'{}'::jsonb then raise exception 'Enrollment roster fields incorrect'; end if;
 begin perform public.work_enroll_employee('20000000-0000-0000-0000-000000000007'); raise exception 'Suspended enrollment allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_enroll_employee('20000000-0000-0000-0000-000000000008'); raise exception 'Ambiguous identity enrollment allowed'; exception when insufficient_privilege then null; end;
 begin perform public.work_enroll_employee('20000000-0000-0000-0000-000000000005'); raise exception 'Disabled principal reactivation allowed'; exception when sqlstate 'PT409' then null; end;
 perform public.work_enroll_employee(target);
 begin perform public.work_enroll_employee(target); raise exception 'Duplicate enrollment allowed'; exception when sqlstate 'PT409' then null; end;
 if (select count(*) from public.work_enrollment_events)<>1 or not exists(select 1 from public.work_enrollment_events where employee_id=target and actor_user_id=auth.uid() and actor_employee_id=public.work_actor()) then raise exception 'Enrollment audit incorrect'; end if;
 if jsonb_array_length(public.work_owner_enrollment_candidates()->'rows')<>0 then raise exception 'Enrolled employee still listed'; end if;
 begin delete from public.work_enrollment_events; raise exception 'Enrollment audit delete allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',false);
do $$ begin
 if public.work_actor() is distinct from '20000000-0000-0000-0000-000000000006'::uuid or public.work_can_manage(null::uuid) then raise exception 'Enrollment role incorrect'; end if;
 if jsonb_array_length(public.work_project_directory()->'projects')<>0 then raise exception 'Enrollment granted project access'; end if;
 if (select count(*) from public.work_enrollment_events)<>0 then raise exception 'Enrollment audit leaked'; end if;
end $$;
reset role;
select 'Synthetic first-time Work enrollment and audit passed' as result;
