-- DRAFT ONLY: explicit first-time Work enrollment by an existing verified Work owner.
-- HR is read-only; no account creation, reactivation, project grant or global-owner grant.
begin;
create table public.work_enrollment_events (
  id bigint generated always as identity primary key,
  employee_id uuid not null references public.work_principals(employee_id),
  actor_employee_id uuid not null references public.work_principals(employee_id),
  actor_user_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(employee_id)
);
alter table public.work_enrollment_events enable row level security;
revoke all on public.work_enrollment_events from public,anon,authenticated;
grant select on public.work_enrollment_events to authenticated;
create policy work_enrollment_event_read on public.work_enrollment_events for select to authenticated
 using (public.work_can_manage(null::uuid));

create function public.work_owner_enrollment_candidates() returns jsonb
language sql stable security definer set search_path = '' as $$
 with scope as materialized (
   select public.work_actor() as actor where public.work_can_manage(null::uuid)
 ), candidates as materialized (
   select e.id as "employeeId",
     coalesce(nullif(btrim(e.nickname),''),nullif(btrim(e.first_name),''),'พนักงาน') as label
   from scope s cross join public.employees e
   join public.app_users u on u.id=e.user_id
   join auth.users a on a.id=e.user_id
   where e.status='active' and u.is_active is true
     and not exists(select 1 from public.employees other where other.user_id=e.user_id and other.id<>e.id)
     and not exists(select 1 from public.work_principals p where p.employee_id=e.id or p.user_id=e.user_id)
   limit 2001
 )
 select case when (select count(*) from candidates)>2000 then null
 else jsonb_build_object('complete',true,'actorId',s.actor,'rows',
   coalesce((select jsonb_agg(to_jsonb(c) order by c.label,c."employeeId") from candidates c),'[]'::jsonb)) end
 from scope s
$$;
revoke all on function public.work_owner_enrollment_candidates() from public,anon,authenticated;
grant execute on function public.work_owner_enrollment_candidates() to authenticated;

create function public.work_enroll_employee(p_employee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=public.work_actor(); target_user uuid;
begin
 if actor is null or not public.work_can_manage(null::uuid) then
   raise exception 'Work access denied' using errcode='42501';
 end if;
 -- Lock the target identity and account; never take a user id or owner bit from the caller.
 select e.user_id into target_user from public.employees e
 join public.app_users u on u.id=e.user_id
 join auth.users a on a.id=e.user_id
 where e.id=p_employee and e.status='active' and u.is_active is true
 for update of e,u;
 if not found or public.work_actor() is distinct from actor or not public.work_can_manage(null::uuid) then
   raise exception 'Work access denied' using errcode='42501';
 end if;
 if exists(select 1 from public.employees e where e.user_id=target_user and e.id<>p_employee) then
   raise exception 'Work access denied' using errcode='42501';
 end if;
 -- Do not re-enable disabled principals or reinterpret a mismatched identity.
 if exists(select 1 from public.work_principals p where p.employee_id=p_employee or p.user_id=target_user) then
   raise exception 'Already enrolled or identity changed; reload' using errcode='PT409';
 end if;
 insert into public.work_principals(user_id,employee_id,enabled,is_work_owner)
 values(target_user,p_employee,true,false);
 insert into public.work_enrollment_events(employee_id,actor_employee_id,actor_user_id)
 values(p_employee,actor,auth.uid());
end $$;
revoke all on function public.work_enroll_employee(uuid) from public,anon,authenticated;
grant execute on function public.work_enroll_employee(uuid) to authenticated;
commit;
