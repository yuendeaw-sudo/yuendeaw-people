-- ============================================================================
-- YuenDeaw People OS — 0024 security: owner flag + leave self-approval guard
--
-- Fixes two privilege holes in 0002_rls.sql:
--   1) app_users_self_update let any signed-in user update every column of
--      their own row, including is_owner → instant owner (full DB + vault).
--   2) leave_req_update had `with check (true)` and let the requester update
--      their own row → self-approve, or move the request to another employee.
--      leave_req_insert also accepted any status from the requester.
--
-- Rules after this migration (service_role / postgres are not affected):
--   app_users
--     * is_owner, email, id can no longer be changed through the API
--       (promote an owner with SQL in the dashboard, as noted in 0004).
--     * full_name / avatar_url: own row or people:edit (unchanged).
--     * is_active: only people:edit or owner, never on your own row.
--   leave_requests (owner bypasses everything below)
--     * employee_id cannot change after insert.
--     * Insert for yourself: status 'pending', or 'approved' only for the
--       self-service wfh / onsite log. No decided_by / decided_at.
--       Insert for someone else needs time_leave:create / edit / approve.
--     * Update your own row: pending → cancelled, awaiting_confirm →
--       approved | cancelled (HR special leave confirm), or edit a pending
--       row's own fields. You cannot set decided_* or comments.
--     * Approvers (manager, time_leave:approve / edit) decide other people's
--       requests only — never their own.
--
-- Idempotent: safe to run more than once.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) app_users — column privileges + guard trigger
-- ---------------------------------------------------------------------------
revoke update on public.app_users from anon, authenticated;
grant update (full_name, avatar_url, is_active) on public.app_users to authenticated;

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

  return new;
end; $$;

drop trigger if exists trg_guard_app_users_update on public.app_users;
create trigger trg_guard_app_users_update
  before update on public.app_users
  for each row execute function public.guard_app_users_update();

-- ---------------------------------------------------------------------------
-- 2) leave_requests — tighter policies + transition guard trigger
-- ---------------------------------------------------------------------------
drop policy if exists leave_req_update on public.leave_requests;
create policy leave_req_update on public.leave_requests for update to authenticated
  using (
    (employee_id = public.current_employee_id())
    or public.is_manager_of(employee_id)
    or public.auth_has_perm('time_leave','approve')
    or public.auth_has_perm('time_leave','edit')
  )
  with check (
    (employee_id = public.current_employee_id())
    or public.is_manager_of(employee_id)
    or public.auth_has_perm('time_leave','approve')
    or public.auth_has_perm('time_leave','edit')
  );

create or replace function public.guard_leave_requests_write()
returns trigger language plpgsql set search_path = public as $$
declare
  _me   uuid := public.current_employee_id();
  _key  text;
begin
  -- server-side and the owner keep full control
  if auth.uid() is null
     or current_user in ('postgres', 'service_role', 'supabase_admin')
     or public.auth_is_owner() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.employee_id is distinct from _me then
      -- recording leave for someone else (e.g. HR special leave)
      if not (public.auth_has_perm('time_leave','create')
              or public.auth_has_perm('time_leave','edit')
              or public.auth_has_perm('time_leave','approve')) then
        raise exception 'leave_requests: no permission to create leave for another employee'
          using errcode = '42501';
      end if;
      return new;
    end if;

    -- own request
    if new.decided_by is not null or new.decided_at is not null then
      raise exception 'leave_requests: cannot set decided_by / decided_at on your own request'
        using errcode = '42501';
    end if;
    if new.status = 'pending' then
      return new;
    end if;
    if new.status = 'approved' then
      select key into _key from public.leave_types where id = new.leave_type_id;
      if _key in ('wfh', 'onsite') then
        return new;  -- self-service work-arrangement log (WorkArrangementForm)
      end if;
    end if;
    raise exception 'leave_requests: your own request must start as pending'
      using errcode = '42501';
  end if;

  -- UPDATE
  if new.employee_id is distinct from old.employee_id then
    raise exception 'leave_requests: employee_id cannot be changed'
      using errcode = '42501';
  end if;

  if old.employee_id is distinct from _me then
    return new;  -- approver acting on someone else's request (RLS already checked)
  end if;

  -- own request: no self-decision fields
  if new.decided_by is distinct from old.decided_by
     or new.decided_at is distinct from old.decided_at
     or new.manager_comment is distinct from old.manager_comment
     or new.hr_comment is distinct from old.hr_comment then
    raise exception 'leave_requests: cannot decide or comment on your own request'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    if (old.status = 'pending' and new.status = 'cancelled')
       or (old.status = 'awaiting_confirm' and new.status in ('approved', 'cancelled')) then
      -- awaiting_confirm rows were keyed by HR: the requester may only accept/decline
      if old.status = 'awaiting_confirm'
         and (new.leave_type_id is distinct from old.leave_type_id
              or new.start_date is distinct from old.start_date
              or new.end_date is distinct from old.end_date
              or new.is_half_day is distinct from old.is_half_day
              or new.total_days is distinct from old.total_days) then
        raise exception 'leave_requests: cannot change details while confirming'
          using errcode = '42501';
      end if;
      return new;
    end if;
    raise exception 'leave_requests: status change % → % is not allowed on your own request',
      old.status, new.status using errcode = '42501';
  end if;

  -- same status: only a still-pending request may be edited by its owner
  if old.status <> 'pending' then
    raise exception 'leave_requests: only pending requests can be edited'
      using errcode = '42501';
  end if;
  return new;
end; $$;

drop trigger if exists trg_guard_leave_requests_write on public.leave_requests;
create trigger trg_guard_leave_requests_write
  before insert or update on public.leave_requests
  for each row execute function public.guard_leave_requests_write();
