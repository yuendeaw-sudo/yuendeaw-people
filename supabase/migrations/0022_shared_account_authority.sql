-- Shared account authority: reviewed People Work HR dependency.
-- Preserve active profile and HR permission precedence; status/role writes remain trusted-only.
begin;
revoke update on public.app_users from public, anon, authenticated;
do $$
declare c record;
begin
  for c in select attname from pg_attribute
    where attrelid = 'public.app_users'::regclass and attnum > 0 and not attisdropped
  loop
    execute format('revoke update (%I) on public.app_users from public, anon, authenticated', c.attname);
  end loop;
end $$;
grant update (full_name, avatar_url) on public.app_users to authenticated;
do $$
declare c record;
begin
  for c in select attname from pg_attribute
    where attrelid = 'public.app_users'::regclass and attnum > 0 and not attisdropped
  loop
    if has_column_privilege('authenticated', 'public.app_users', c.attname, 'UPDATE')
        is distinct from (c.attname in ('full_name','avatar_url'))
      or has_column_privilege('anon', 'public.app_users', c.attname, 'UPDATE')
      or not has_column_privilege('service_role', 'public.app_users', c.attname, 'UPDATE')
    then
      raise exception 'Unexpected effective account update privileges';
    end if;
  end loop;
end $$;

create or replace function public.auth_is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from public.app_users where id = auth.uid() and is_active is true), false);
$$;

create or replace function public.auth_has_perm(_module text, _action text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when not exists (select 1 from public.app_users where id = auth.uid() and is_active is true) then false
    when coalesce((select is_owner from public.app_users where id = auth.uid()), false) then true
    when exists (
      select 1 from public.permission_overrides po
      join public.employees e on e.id = po.employee_id
      where e.user_id = auth.uid() and po.module = _module and po.action = _action and po.allow = false
    ) then false
    when exists (
      select 1 from public.permission_overrides po
      join public.employees e on e.id = po.employee_id
      where e.user_id = auth.uid() and po.module = _module and po.action = _action and po.allow = true
    ) then true
    else exists (
      select 1 from public.employee_roles er
      join public.employees e on e.id = er.employee_id
      join public.role_permissions rp on rp.role_id = er.role_id
      join public.permissions p on p.id = rp.permission_id
      where e.user_id = auth.uid() and p.module = _module and p.action = _action
    )
  end;
$$;

create or replace function public.current_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.employees where user_id = auth.uid() and exists (select 1 from public.app_users where id = auth.uid() and is_active is true) limit 1;
$$;

alter policy app_users_self_update on public.app_users
  using ((id = auth.uid() and is_active is true) or public.auth_has_perm('people','edit'))
  with check ((id = auth.uid() and is_active is true) or public.auth_has_perm('people','edit'));

notify pgrst, 'reload schema';
commit;
