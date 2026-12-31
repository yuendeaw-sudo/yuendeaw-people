-- ============================================================================
-- YuenDeaw People OS — 0028 M1: only an owner can change an owner account's is_active
--
-- M1 (SNOW PPL-06): the 0024 guard lets anyone with people:edit set
-- is_active = false on every account except their own, including the owner's.
-- The owner is then locked out of the app at once (lib/auth.ts) and, after
-- 0026, also loses owner rights in SQL. Owner approved path A (0028) on
-- 2026-12-31: run on people-qa first, then on production before 0026.
--
-- Rules after this migration (service_role / postgres / SQL Editor unchanged):
--   * id, email, is_owner: still cannot be changed from the app (0024).
--   * is_active on your own account: still blocked (0024).
--   * is_active on an owner account: only another owner (auth_is_owner()).
--   * is_active on any other account: people:edit or owner (0024, unchanged).
-- Only the trigger function body changes. No grant, policy, table or data change.
-- Idempotent: safe to run more than once.
-- ============================================================================
begin;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.app_users'::regclass
      and tgname = 'trg_guard_app_users_update' and not tgisinternal
  ) then
    raise exception '0024 guard trigger trg_guard_app_users_update is missing; run 0024 first';
  end if;
end $$;

create or replace function public.guard_app_users_update()
returns trigger language plpgsql set search_path = public as $$
begin
  -- server-side (service role, SQL editor, migrations) keeps full control
  if auth.uid() is null or current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.email is distinct from old.email
     or new.is_owner is distinct from old.is_owner then
    raise exception 'app_users: id, email and is_owner cannot be changed from the app'
      using errcode = '42501';
  end if;

  if new.is_active is distinct from old.is_active
     and (old.id = auth.uid()
          or not (public.auth_is_owner() or public.auth_has_perm('people', 'edit'))) then
    raise exception 'app_users: is_active needs people:edit and cannot be changed on your own account'
      using errcode = '42501';
  end if;

  -- 0028 (M1): people:edit alone cannot suspend or restore an owner account
  if new.is_active is distinct from old.is_active
     and old.is_owner is true
     and not public.auth_is_owner() then
    raise exception 'app_users: only an owner can change is_active on an owner account'
      using errcode = '42501';
  end if;

  return new;
end; $$;

-- The trigger itself is unchanged from 0024; make sure it points at this function.
drop trigger if exists trg_guard_app_users_update on public.app_users;
create trigger trg_guard_app_users_update
  before update on public.app_users
  for each row execute function public.guard_app_users_update();

notify pgrst, 'reload schema';
commit;
