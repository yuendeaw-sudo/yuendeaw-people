-- YuenDeaw People OS — 0031 DATA-18: server-side leave quota guard
--
-- Owner decisions (channel, 26 Dec 2026):
--   1) Option A: the database checks every request, nobody can skip it.
--   2) HR may record leave for an employee beyond the quota.
--   3) Count working days only: Saturday and Sunday are not counted
--      (Fri → Mon = 2 days). No company holiday calendar is subtracted.
--   4) Approving does not re-check the quota.
--   5) HR-keyed leave that the employee has not confirmed yet
--      (awaiting_confirm) already holds quota.
--
-- What this adds (a second BEFORE trigger; it runs after
-- trg_guard_leave_requests_write from 0024 because triggers fire by name):
--   * Every write (server side too): a new or changed total_days must be more
--     than 0 (owner, channel seq 672: 0 days is refused too; half a day = 0.5
--     still passes).
--   * Every app write: end_date must not be before start_date, and a half-day
--     request must be a single day.
--   * Your own request (insert as pending, or edit a pending one), the owner
--     included: total_days is recalculated in the database (working days, or
--     0.5 for half a day). A range of only Saturday/Sunday is refused.
--     For 'annual' and 'personal' the yearly quota is checked; requests of the
--     same employee are serialised with a lock, so two tabs cannot both pass.
--   * Recording for someone else (HR / approver) is not quota-checked
--     (decision 2) and keeps the days HR typed.
--   * Status changes (approve, reject, cancel, confirm) are not re-checked
--     (decisions 4 and 5).
--   * service_role / SQL editor / migrations are not affected.
--
-- No RLS policy or permission changes. Idempotent: safe to run more than once.
-- Rows that already exist are not touched.
-- ============================================================================

-- Working days between two dates, both ends included (Mon–Fri only).
create or replace function public.leave_working_days(_start date, _end date)
returns numeric language sql immutable set search_path = public as $$
  select count(*)::numeric
    from generate_series(_start, _end, interval '1 day') d
   where extract(isodow from d) < 6;
$$;

create or replace function public.guard_leave_quota()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _uid      uuid := auth.uid();
  _role     text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                             (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role', '');
  _me       uuid;
  _key      text;
  _et       uuid;
  _emp_start date;
  _today    date := (now() at time zone 'Asia/Bangkok')::date;
  _months   int;
  _years    int;
  _pol      record;
  _tiers    jsonb;
  _t        jsonb;
  _entitled numeric;
  _used     numeric;
  _year     int;
begin
  -- every write, server side included: a negative day count would lower
  -- "used" and give leave back (SNOW seq 609), and a 0-day request means
  -- nothing (owner seq 672). Only a new or changed value is checked, so an
  -- old row can still be approved or cancelled. Same words as the form.
  if (tg_op = 'INSERT' or new.total_days is distinct from old.total_days)
     and new.total_days <= 0 then
    raise exception 'leave_quota: จำนวนวันต้องมากกว่า 0' using errcode = 'P0001';
  end if;

  -- server-side keeps full control. (security definer: current_user is the
  -- function owner here, so the caller is read from the JWT instead.)
  if _uid is null or _role = 'service_role' then
    return new;
  end if;

  -- basic shape, for every app write that sets the dates
  -- (an old row is not blocked from being approved or cancelled)
  if tg_op = 'INSERT'
     or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date
     or new.is_half_day is distinct from old.is_half_day then
    if new.end_date < new.start_date then
      raise exception 'leave_quota: วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา' using errcode = 'P0001';
    end if;
    if new.is_half_day and new.end_date <> new.start_date then
      raise exception 'leave_quota: ลาครึ่งวันเลือกได้วันเดียว' using errcode = 'P0001';
    end if;
  end if;

  _me := public.current_employee_id();
  if _me is null or new.employee_id is distinct from _me then
    return new;  -- HR / approver acting for someone else (decision 2)
  end if;

  -- own request: only a new pending request, or an edit that keeps it pending
  if new.status <> 'pending' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.status <> 'pending' then
      return new;  -- 0024 already refuses this; nothing to count here
    end if;
    if new.leave_type_id is not distinct from old.leave_type_id
       and new.start_date is not distinct from old.start_date
       and new.end_date is not distinct from old.end_date
       and new.is_half_day is not distinct from old.is_half_day
       and new.total_days is not distinct from old.total_days then
      return new;  -- reason / evidence edit only
    end if;
  end if;

  select key into _key from public.leave_types where id = new.leave_type_id;
  if _key in ('wfh', 'onsite') then
    return new;  -- work-arrangement log, not leave
  end if;

  -- the database decides the day count (decision 3); the weekend sentence is
  -- the one the form shows in its amber and red boxes (RAINBOW S3)
  if new.is_half_day then
    if extract(isodow from new.start_date) >= 6 then
      raise exception 'leave_quota: ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)' using errcode = 'P0001';
    end if;
    new.total_days := 0.5;
  else
    new.total_days := public.leave_working_days(new.start_date, new.end_date);
    if new.total_days = 0 then
      raise exception 'leave_quota: ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)' using errcode = 'P0001';
    end if;
  end if;

  if _key not in ('annual', 'personal') then
    return new;  -- no quota for other types in the app today
  end if;

  -- one request at a time per employee until this transaction ends
  perform pg_advisory_xact_lock(hashtext('leave_quota:' || new.employee_id::text));

  select employment_type_id, start_date into _et, _emp_start
    from public.employees where id = new.employee_id;
  -- no employment type = full_time, like the pages (employmentTypeKey default)
  _et := coalesce(_et, (select id from public.employment_types where key = 'full_time'));

  -- same order as pickLeavePolicy in lib/leave.ts:
  -- type + employment type → type for all (NULL) → full_time
  select p.annual_quota_days, p.rules into _pol
    from public.leave_policies p
   where p.leave_type_id = new.leave_type_id
     and (p.employment_type_id is not distinct from _et
          or p.employment_type_id is null
          or p.employment_type_id = (select id from public.employment_types where key = 'full_time'))
   order by case when p.employment_type_id = _et then 0
                 when p.employment_type_id is null then 1
                 else 2 end,
            p.created_at
   limit 1;

  if _key = 'annual' then
    -- whole months of service up to today in Thai time (tenureMonths)
    _months := case when _emp_start is null then 0 else greatest(0,
      (extract(year from _today)::int - extract(year from _emp_start)::int) * 12
      + (extract(month from _today)::int - extract(month from _emp_start)::int)
      - case when extract(day from _today) < extract(day from _emp_start) then 1 else 0 end) end;
    _years := _months / 12;
    if _years < 1 then
      raise exception 'leave_quota: ยังไม่มีสิทธิ์ลาพักร้อน ต้องทำงานครบ 1 ปีก่อน (อีก % เดือน)', 12 - _months
        using errcode = 'P0001';
    end if;
    _tiers := coalesce(_pol.rules -> 'tiers',
      jsonb_build_array(jsonb_build_object('years', 1, 'days', coalesce(_pol.annual_quota_days, 6))));
    _entitled := 0;
    for _t in select value from jsonb_array_elements(_tiers) order by (value ->> 'years')::numeric loop
      if _years >= (_t ->> 'years')::numeric then _entitled := (_t ->> 'days')::numeric; end if;
    end loop;
  else
    _entitled := coalesce(_pol.annual_quota_days, 3);
  end if;

  -- held = LEAVE_HOLDING_STATUSES in lib/leave.ts (decision 5), same year as the request
  _year := extract(year from new.start_date)::int;
  select coalesce(sum(r.total_days), 0) into _used
    from public.leave_requests r
   where r.employee_id = new.employee_id
     and r.leave_type_id = new.leave_type_id
     and r.status in ('approved', 'pending', 'awaiting_confirm')
     and r.start_date between make_date(_year, 1, 1) and make_date(_year, 12, 31)
     and (tg_op = 'INSERT' or r.id <> old.id);

  if _used + new.total_days > _entitled then
    -- names the quota year (Buddhist era) when the leave starts in another year
    raise exception 'leave_quota: วัน%คงเหลือไม่พอ เหลือ % วัน (ขอ % วัน)',
      case when _key = 'annual' then 'ลาพักร้อน' else 'ลากิจ' end
        || case when _year <> extract(year from _today)::int then 'ปี ' || (_year + 543)::text || ' ' else '' end,
      trim_scale(greatest(0, _entitled - _used)), trim_scale(new.total_days)
      using errcode = 'P0001';
  end if;

  return new;
end; $$;

-- trigger functions cannot be called through the API, but keep them closed anyway
revoke execute on function public.guard_leave_quota() from public, anon, authenticated;

drop trigger if exists trg_leave_quota_guard on public.leave_requests;
create trigger trg_leave_quota_guard
  before insert or update on public.leave_requests
  for each row execute function public.guard_leave_quota();
