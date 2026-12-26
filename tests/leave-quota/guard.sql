-- Disposable synthetic PostgreSQL fixture ONLY. Never run against People production or QA.
-- Run after supabase-stub.sql and migrations 0001, 0002, 0003, 0024, 0031 (see run.sh).
-- All people and IDs are invented for this test.
\set ON_ERROR_STOP on

create schema t;
grant usage on schema t to authenticated, service_role;
create table t.results(n serial, label text, ok boolean, detail text);
grant all on t.results to authenticated, service_role;
grant usage on sequence t.results_n_seq to authenticated, service_role;

-- run a statement as the current role; record pass when it fails with `want` in the message
create function t.expect_error(label text, stmt text, want text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
    insert into t.results(label, ok, detail) values (label, false, 'no error');
  exception when others then
    insert into t.results(label, ok, detail) values (label, position(want in sqlerrm) > 0, sqlerrm);
  end;
end $$;
create function t.expect_ok(label text, stmt text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
    insert into t.results(label, ok, detail) values (label, true, null);
  exception when others then
    insert into t.results(label, ok, detail) values (label, false, sqlerrm);
  end;
end $$;
create function t.check(label text, cond boolean, detail text default null) returns void language sql as $$
  insert into t.results(label, ok, detail) values (label, coalesce(cond, false), detail);
$$;
grant execute on all functions in schema t to authenticated, service_role;

-- ---------------------------------------------------------------- fixture
-- 1 staff (2+ years) · 2 new staff (6 months) · 3 HR · 4 owner · 5 manager of 1 · 6 staff for the lock test
insert into auth.users(id, email) select ('10000000-0000-0000-0000-00000000000' || i)::uuid, 'fixture' || i || '@example.com' from generate_series(1, 6) i;
insert into public.app_users(id, email, is_owner) select id, email, right(id::text, 1) = '4' from auth.users;
insert into public.employees(id, user_id, first_name, employment_type_id, start_date)
select ('20000000-0000-0000-0000-00000000000' || i)::uuid, ('10000000-0000-0000-0000-00000000000' || i)::uuid,
       'Fixture ' || i, (select id from public.employment_types where key = 'full_time'),
       case i when 2 then (now() at time zone 'Asia/Bangkok')::date - interval '6 months' else date '2024-01-15' end
from generate_series(1, 6) i;
update public.employees set manager_id = '20000000-0000-0000-0000-000000000005' where id = '20000000-0000-0000-0000-000000000001';
insert into public.employee_roles(employee_id, role_id)
select '20000000-0000-0000-0000-000000000003', id from public.roles where key = 'hr_admin';
insert into public.employee_roles(employee_id, role_id)
select '20000000-0000-0000-0000-000000000005', id from public.roles where key = 'manager';

create function t.lt(k text) returns uuid language sql stable as $$ select id from public.leave_types where key = k $$;
create function t.ins(emp int, k text, s date, e date, days numeric, half boolean default false, st text default 'pending') returns text language sql as $$
  select format('insert into public.leave_requests(employee_id, leave_type_id, start_date, end_date, total_days, is_half_day, status, reason)
                 values (%L, %L, %L, %L, %s, %L, %L, %L)',
                ('20000000-0000-0000-0000-00000000000' || emp)::uuid, t.lt(k), s, e, days, half, st, 'fixture ' || k)
$$;
grant execute on all functions in schema t to authenticated, service_role;

create function t.act(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-00000000000' || n, false),
         set_config('request.jwt.claim.role', 'authenticated', false);
$$;
grant execute on function t.act(int) to authenticated, service_role;

-- 2027-01-01 is a Friday. Default policies (0003): annual 6 days after 1 year, personal 3 days.

-- first Monday on or after 1 March of a year (a Mon–Thu range is 4 working days)
create function t.monday(y int) returns date language sql immutable as $$
  select make_date(y, 3, 1) + ((8 - extract(isodow from make_date(y, 3, 1))::int) % 7)
$$;
create function t.thai_year() returns int language sql stable as $$
  select extract(year from (now() at time zone 'Asia/Bangkok'))::int
$$;
grant execute on all functions in schema t to authenticated, service_role;

-- ---------------------------------------------------------------- 1 staff, own requests
select t.act(1);
set role authenticated;
select t.expect_ok('annual Fri-Mon with a fake total_days', t.ins(1, 'annual', '2027-01-08', '2027-01-11', 0.5));
select t.check('Fri-Mon is stored as 2 working days',
  (select total_days from public.leave_requests where start_date = '2027-01-08') = 2,
  (select total_days::text from public.leave_requests where start_date = '2027-01-08'));
select t.expect_ok('annual Tue-Fri fills the quota exactly (2 + 4 = 6)', t.ins(1, 'annual', '2027-01-12', '2027-01-15', 4));
select t.expect_error('annual over the quota is refused', t.ins(1, 'annual', '2027-01-18', '2027-01-18', 1), 'คงเหลือไม่พอ เหลือ 0 วัน');
select t.expect_error('half day is refused when nothing is left', t.ins(1, 'annual', '2027-01-19', '2027-01-19', 0.5, true), 'คงเหลือไม่พอ');
select t.expect_error('weekend-only range is refused', t.ins(1, 'personal', '2027-01-02', '2027-01-03', 2), 'ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)');
select t.expect_error('half day on a Saturday is refused', t.ins(1, 'personal', '2027-01-02', '2027-01-02', 0.5, true), 'ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)');
select t.expect_error('end before start is refused', t.ins(1, 'sick', '2027-01-20', '2027-01-19', 1), 'วันสิ้นสุดต้องไม่ก่อน');
select t.expect_error('half day over several days is refused', t.ins(1, 'sick', '2027-01-20', '2027-01-21', 0.5, true), 'ลาครึ่งวันเลือกได้วันเดียว');
select t.expect_error('own request with 0 days is refused (owner seq 672)', t.ins(1, 'sick', '2027-01-26', '2027-01-26', 0), 'leave_quota: จำนวนวันต้องมากกว่า 0');
select t.expect_ok('own half day (0.5) on a weekday still passes', t.ins(1, 'sick', '2027-01-27', '2027-01-27', 0.5, true));
select t.expect_ok('personal Mon-Wed = 3 days fits', t.ins(1, 'personal', '2027-02-01', '2027-02-03', 3));
select t.expect_error('editing a pending request past the quota is refused',
  $$update public.leave_requests set end_date = '2027-02-05' where start_date = '2027-02-01'$$, 'คงเหลือไม่พอ เหลือ 3 วัน (ขอ 5 วัน)');
select t.expect_ok('editing only the reason still works',
  $$update public.leave_requests set reason = 'fixture edited' where start_date = '2027-02-01'$$);
select t.expect_ok('moving a pending request to other weekdays (same size) works',
  $$update public.leave_requests set start_date = '2027-02-08', end_date = '2027-02-10' where start_date = '2027-02-01'$$);
select t.expect_ok('sick Fri-Mon has no quota', t.ins(1, 'sick', '2027-01-22', '2027-01-25', 4));
select t.check('sick Fri-Mon is also stored as 2 days',
  (select total_days from public.leave_requests where start_date = '2027-01-22') = 2);
select t.expect_ok('quota is per year: annual in 2028 is fine', t.ins(1, 'annual', '2028-01-10', '2028-01-10', 1));
select t.expect_ok('WFH log on a Saturday is untouched', t.ins(1, 'wfh', '2027-01-02', '2027-01-02', 1, false, 'approved'));
select t.check('WFH keeps total_days 1',
  (select total_days from public.leave_requests where leave_type_id = t.lt('wfh')) = 1);
select t.check('guard function cannot be called by app users',
  not has_function_privilege('authenticated', 'public.guard_leave_quota()', 'execute'));
reset role;

-- ---------------------------------------------------------------- 2 new staff
select t.act(2);
set role authenticated;
select t.expect_error('annual before 1 year is refused', t.ins(2, 'annual', '2027-01-11', '2027-01-11', 1), 'ต้องทำงานครบ 1 ปี');
select t.expect_ok('personal is fine before 1 year', t.ins(2, 'personal', '2027-01-11', '2027-01-11', 1));
-- quota message names the year only when the leave starts in another year (SNOW, low)
select t.expect_error('this year: the message has no year',
  t.ins(2, 'personal', t.monday(t.thai_year()), t.monday(t.thai_year()) + 3, 4), 'leave_quota: วันลากิจคงเหลือไม่พอ เหลือ');
select t.expect_error('another year: the message names that year (B.E.)',
  t.ins(2, 'personal', t.monday(t.thai_year() + 2), t.monday(t.thai_year() + 2) + 3, 4),
  format('leave_quota: วันลากิจปี %s คงเหลือไม่พอ เหลือ 3 วัน (ขอ 4 วัน)', t.thai_year() + 2 + 543));
reset role;

-- ---------------------------------------------------------------- 3 HR records for staff 1 (decision 2)
select t.act(3);
set role authenticated;
select t.expect_ok('HR records annual over the quota for staff 1', t.ins(1, 'annual', '2027-03-01', '2027-03-03', 3, false, 'awaiting_confirm'));
select t.check('HR keeps the days HR typed',
  (select total_days from public.leave_requests where start_date = '2027-03-01') = 3);
-- negative days would give leave back (SNOW seq 609 / RAINBOW L2)
select t.expect_error('HR cannot record negative days', t.ins(1, 'sick', '2027-03-08', '2027-03-08', -1, false, 'awaiting_confirm'), 'จำนวนวันต้องมากกว่า 0');
select t.expect_error('HR cannot edit a request to negative days',
  $$update public.leave_requests set total_days = -3 where start_date = '2027-03-01'$$, 'จำนวนวันต้องมากกว่า 0');
-- 0 days is refused too (owner seq 672); half a day still passes
select t.expect_error('HR cannot record 0 days', t.ins(1, 'sick', '2027-03-09', '2027-03-09', 0, false, 'awaiting_confirm'), 'leave_quota: จำนวนวันต้องมากกว่า 0');
select t.expect_error('HR cannot edit a request to 0 days',
  $$update public.leave_requests set total_days = 0 where start_date = '2027-03-01'$$, 'leave_quota: จำนวนวันต้องมากกว่า 0');
select t.expect_ok('HR can still record half a day (0.5)', t.ins(1, 'sick', '2027-03-10', '2027-03-10', 0.5, true, 'awaiting_confirm'));
select t.check('the HR request still has 3 days',
  (select total_days from public.leave_requests where start_date = '2027-03-01') = 3);
reset role;

-- staff 1 confirms it: no re-check (decisions 4 and 5)
select t.act(1);
set role authenticated;
select t.expect_ok('staff confirms HR-keyed leave even when it is over',
  $$update public.leave_requests set status = 'approved' where start_date = '2027-03-01'$$);
reset role;

-- HR-keyed leave holds quota before the employee confirms (decision 5)
select t.act(3);
set role authenticated;
select t.expect_ok('HR records 2 days personal for staff 2 (not confirmed yet)', t.ins(2, 'personal', '2027-04-05', '2027-04-06', 2, false, 'awaiting_confirm'));
reset role;
select t.act(2);
set role authenticated;
select t.expect_error('unconfirmed HR leave already counts: staff 2 has 1 + 2 of 3 used',
  t.ins(2, 'personal', '2027-04-12', '2027-04-12', 1), 'คงเหลือไม่พอ เหลือ 0 วัน (ขอ 1 วัน)');
reset role;

-- ---------------------------------------------------------------- 5 manager approves: no re-check
select t.act(5);
set role authenticated;
select t.expect_ok('manager approves a pending request without a quota re-check',
  $$update public.leave_requests set status = 'approved', decided_at = now() where start_date = '2027-01-12'$$);
reset role;

-- ---------------------------------------------------------------- 4 owner: own requests are checked too
select t.act(4);
set role authenticated;
select t.expect_ok('owner annual 6 days fits', t.ins(4, 'annual', '2027-01-04', '2027-01-11', 8));
select t.check('owner request is also counted in working days',
  (select total_days from public.leave_requests where employee_id = '20000000-0000-0000-0000-000000000004') = 6);
select t.expect_error('owner over the quota is refused too', t.ins(4, 'annual', '2027-01-12', '2027-01-12', 1), 'คงเหลือไม่พอ');
reset role;

-- ---------------------------------------------------------------- service role (cron / scripts) is not affected
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', 'service_role', false);
set role service_role;
select t.expect_ok('service role is not blocked', t.ins(1, 'annual', '2027-05-03', '2027-05-03', 1));
select t.expect_error('service role cannot write 0 days either', t.ins(1, 'sick', '2027-05-05', '2027-05-05', 0), 'leave_quota: จำนวนวันต้องมากกว่า 0');
select t.expect_ok('service role can write half a day (0.5)', t.ins(1, 'sick', '2027-05-06', '2027-05-06', 0.5, true));
select t.expect_error('service role cannot write negative days either', t.ins(1, 'sick', '2027-05-04', '2027-05-04', -0.5), 'จำนวนวันต้องมากกว่า 0');
reset role;

-- ---------------------------------------------------------------- an old 0-day row (before 0031) is not blocked
-- written with triggers off, as rows that exist before 0031 runs
set session_replication_role = replica;
insert into public.leave_requests(employee_id, leave_type_id, start_date, end_date, total_days, is_half_day, status, reason)
values ('20000000-0000-0000-0000-000000000001', t.lt('sick'), '2027-06-07', '2027-06-07', 0, false, 'pending', 'fixture old 0-day row');
set session_replication_role = origin;
select t.act(5);
set role authenticated;
select t.expect_ok('an old 0-day row can still be approved (status only)',
  $$update public.leave_requests set status = 'approved', decided_at = now() where start_date = '2027-06-07'$$);
reset role;

-- SNOW PPL-45 (low): two more old 0-day rows of staff 1, also written before 0031
set session_replication_role = replica;
insert into public.leave_requests(employee_id, leave_type_id, start_date, end_date, total_days, is_half_day, status, reason)
values ('20000000-0000-0000-0000-000000000001', t.lt('personal'), '2027-06-14', '2027-06-14', 0, false, 'pending', 'fixture old 0-day row to cancel'),
       ('20000000-0000-0000-0000-000000000001', t.lt('sick'), '2027-06-21', '2027-06-21', 0, false, 'pending', 'fixture old 0-day row HR re-dates');
set session_replication_role = origin;
-- the employee cancels their own old 0-day row (status only, the day count is not touched)
select t.act(1);
set role authenticated;
select t.expect_ok('staff can cancel their own old 0-day row',
  $$update public.leave_requests set status = 'cancelled' where reason = 'fixture old 0-day row to cancel'$$);
reset role;
select t.check('the cancelled old row is cancelled and still 0 days',
  (select status = 'cancelled' and total_days = 0 from public.leave_requests where reason = 'fixture old 0-day row to cancel'));
-- HR moves the dates of an old 0-day row: HR keeps the days it has (no recount on the HR path), so it stays 0
select t.act(3);
set role authenticated;
select t.expect_ok('HR can change the dates of an old 0-day row',
  $$update public.leave_requests set start_date = '2027-06-22', end_date = '2027-06-23' where reason = 'fixture old 0-day row HR re-dates'$$);
reset role;
select t.check('the re-dated old row has the new dates and still 0 days (HR path does not recount)',
  (select start_date = '2027-06-22' and end_date = '2027-06-23' and total_days = 0 from public.leave_requests where reason = 'fixture old 0-day row HR re-dates'));

-- ---------------------------------------------------------------- report
\pset footer off
select n, case when ok then 'PASS' else 'FAIL' end as result, label, detail from t.results order by n;
do $$ declare _bad int; _all int; begin
  select count(*) filter (where not ok), count(*) into _bad, _all from t.results;
  raise notice 'leave quota guard: % / % passed', _all - _bad, _all;
  if _bad > 0 then raise exception '% leave quota checks failed', _bad; end if;
end $$;
