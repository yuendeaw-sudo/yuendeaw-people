-- QA ONLY: candidate shared account-authority grants, not a release migration.
-- Run only against a disposable full HR fixture. HR owner must review integration.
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
grant update (full_name, avatar_url, is_active) on public.app_users to authenticated;
do $$
declare c record;
begin
  for c in select attname from pg_attribute
    where attrelid = 'public.app_users'::regclass and attnum > 0 and not attisdropped
  loop
    if has_column_privilege('authenticated', 'public.app_users', c.attname, 'UPDATE')
        is distinct from (c.attname in ('full_name','avatar_url','is_active'))
      or has_column_privilege('anon', 'public.app_users', c.attname, 'UPDATE')
      or not has_column_privilege('service_role', 'public.app_users', c.attname, 'UPDATE')
    then
      raise exception 'Unexpected effective account update privileges';
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';
commit;
