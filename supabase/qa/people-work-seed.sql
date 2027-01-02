-- People Work fake data for the people-qa database ONLY (never production).
-- Statuses here are the legacy set (0027). Run this seed before 0038 (0038 converts the rows)
-- or after the 0038 rollback; it does not load on a 0038 database. After 0038 the audit logs
-- are append-only, so the commented cleanup at the end stops at work_task_events.
-- Run after 0026 + 0027. Idempotent: fixed ids, "on conflict do nothing".
-- Test week: Mon 2027-01-04 .. Sun 2027-01-10 -> open /work?week=2027-01-04.
-- (lib/company-calendar.ts publishes 2027 only, so 2026 weeks show capacity as unknown.)
-- Capacity seeded 2026-12-21 .. 2027-01-31. Reported time stays in late Dec 2026.
--
-- Who is who (existing QA accounts, see docs/qa-database.md):
--   qa-owner   work owner (sees every project + settings)
--   qa-lead    PM of both projects, no own tasks (load 0%)
--   qa-staff   member of both projects, overloaded (~105%, over on Wed 6 + Fri 8)
--   qa-staff2  member of both projects, approved leave Thu 7 Jan (load ~44%)
--   qa-intern  member of project A only, 240 min/day (load 80%)
--   qa-hr      member of project B only, no capacity schedule (load unknown)
--
-- A6 checklist: 2 projects, 8 + 8 tasks, every status, 2 blocked (A4, B8),
-- 1 overdue (A6), 2 unassigned (A5, B3), 1 overloaded person (qa-staff),
-- 1 person on leave (qa-staff2, 2027-01-07), 1 long title (B1, ~80 chars).
-- For 0038 (SCHEMA 8.2 step 1 · SNOW L6): A4 is blocked with history (a status event
-- in_progress -> blocked) and has 2 people; B8 is blocked with no history.
begin;

-- Only fake accounts: every login is qa-* on a reserved test domain (people-qa has one
-- qa-* account on example.test besides the six on example.com · SNOW re-review N6).
do $$ begin
  if exists (select 1 from public.app_users
             where email not like 'qa-%@example.com' and email not like 'qa-%@example.test')
     or (select count(*) from public.app_users) > 10 then
    raise exception 'people-work-seed: this is not the people-qa database';
  end if;
end $$;

create temp table qa_who on commit drop as
select split_part(u.email,'@',1) as k, u.id as uid, e.id as emp
from public.app_users u join public.employees e on e.user_id = u.id
where u.email in ('qa-owner@example.com','qa-hr@example.com','qa-lead@example.com',
  'qa-staff@example.com','qa-staff2@example.com','qa-intern@example.com');

do $$ begin
  if (select count(*) from qa_who) <> 6 then
    raise exception 'people-work-seed: expected the 6 QA accounts';
  end if;
end $$;

-- 1. Enrol everyone (owner is the work owner).
insert into public.work_principals (user_id, employee_id, is_work_owner, enabled)
select uid, emp, k = 'qa-owner', true from qa_who
on conflict (user_id) do nothing;

-- 2. Projects.
insert into public.work_projects (id, name) values
  (md5('qa-work-project-A')::uuid, '[QA] แคมเปญปีใหม่ 2027'),
  (md5('qa-work-project-B')::uuid, '[QA] เว็บไซต์ร้านกาแฟ')
on conflict (id) do nothing;

insert into public.work_project_members (project_id, employee_id, role)
select md5('qa-work-project-' || p)::uuid, w.emp, r
from (values
  ('A','qa-lead','pm'),('A','qa-staff','member'),('A','qa-staff2','member'),('A','qa-intern','member'),
  ('B','qa-lead','pm'),('B','qa-staff','member'),('B','qa-staff2','member'),('B','qa-hr','member')
) v(p,k,r) join qa_who w using (k)
on conflict (project_id, employee_id) do nothing;

-- 3. Tasks (created by the PM).
create temp table qa_task on commit drop as
select * from (values
  ('A1','A','ออกแบบโปสเตอร์หลัก','in_progress',600,'2027-01-04 09:00+07','2027-01-08 18:00+07'),
  ('A2','A','เขียนแคปชันโพสต์ 5 ชิ้น','review',180,'2027-01-04 09:00+07','2027-01-07 18:00+07'),
  ('A3','A','ตัดต่อวิดีโอสั้น 30 วินาที','ready',480,'2027-01-06 09:00+07','2027-01-11 18:00+07'),
  ('A4','A','ถ่ายภาพสินค้าชุดปีใหม่ (รอสตูดิโอว่าง)','blocked',900,'2027-01-04 09:00+07','2027-01-09 18:00+07'),
  ('A5','A','สรุปงบโฆษณา','backlog',120,null,null),
  ('A6','A','ตรวจคำผิดทั้งชุด','revision',120,'2026-12-21 09:00+07','2026-12-22 18:00+07'),
  ('A7','A','ส่งไฟล์ให้ลูกค้า','approved',60,'2027-01-07 09:00+07','2027-01-09 18:00+07'),
  ('A8','A','ประชุมเปิดโปรเจกต์','done',180,'2026-12-21 09:00+07','2026-12-21 12:00+07'),
  ('B1','B','ปรับหน้าเมนูเครื่องดื่มให้รองรับมือถือ พร้อมรูปภาพใหม่และราคาโปรโมชันช่วงปีใหม่','in_progress',1200,'2027-01-04 09:00+07','2027-01-13 18:00+07'),
  ('B2','B','ทำหน้าติดต่อเรา','ready',240,'2027-01-07 09:00+07','2027-01-12 18:00+07'),
  ('B3','B','ตั้งค่าโดเมน','backlog',60,null,null),
  ('B4','B','เขียนบทความแนะนำร้าน','review',240,'2027-01-05 09:00+07','2027-01-06 18:00+07'),
  ('B5','B','ทดสอบฟอร์มสั่งของ','in_progress',300,'2027-01-06 09:00+07','2027-01-12 18:00+07'),
  ('B6','B','รวบรวมรูปร้าน','done',120,'2026-12-21 09:00+07','2026-12-21 18:00+07'),
  ('B7','B','แก้สีปุ่มสั่งซื้อ','revision',120,'2027-01-07 09:00+07','2027-01-11 18:00+07'),
  ('B8','B','ขอใบเสนอราคาป้ายหน้าร้าน (รอผู้ขายตอบ)','blocked',60,'2027-01-05 09:00+07','2027-01-12 18:00+07')
) v(code,p,title,status,est,start_at,due_at);

insert into public.work_tasks (id, project_id, title, status, estimate_minutes, start_at, due_at, created_by, self_editable, created_at)
select md5('qa-work-task-' || t.code)::uuid, md5('qa-work-project-' || t.p)::uuid, t.title, t.status, t.est,
  t.start_at::timestamptz, t.due_at::timestamptz, (select emp from qa_who where k = 'qa-lead'), false,
  '2026-12-20 10:00+07'
from qa_task t
on conflict (id) do nothing;

insert into public.work_task_events (task_id, actor_user_id, actor_employee_id, event_type, new_value, created_at)
select md5('qa-work-task-' || t.code)::uuid, l.uid, l.emp, 'created',
  jsonb_build_object('status','backlog','estimate_minutes',t.est,'start_at',t.start_at,'due_at',t.due_at,'seed','qa'),
  '2026-12-20 10:00+07'
from qa_task t cross join (select uid, emp from qa_who where k = 'qa-lead') l
where not exists (select 1 from public.work_task_events e
  where e.task_id = md5('qa-work-task-' || t.code)::uuid and e.event_type = 'created');

-- 4. Assignments (A5 and B3 stay unassigned).
create temp table qa_assign on commit drop as
select * from (values
  ('A1','qa-staff',600),('A2','qa-staff2',180),('A3','qa-staff',480),('A4','qa-intern',900),
  ('A6','qa-staff2',120),('A7','qa-staff',60),
  ('A8','qa-staff',60),('A8','qa-staff2',60),('A8','qa-intern',60),
  ('B1','qa-staff',1200),('B2','qa-hr',240),('B4','qa-staff2',240),('B5','qa-staff2',300),
  ('B6','qa-hr',120),('B7','qa-staff',120),
  -- A4 has a second person (no planned days); B8 is qa-hr's blocked task
  ('A4','qa-staff2',60),('B8','qa-hr',60)
) v(code,k,minutes);

insert into public.work_task_assignments (task_id, project_id, employee_id, allocation_minutes)
select md5('qa-work-task-' || a.code)::uuid, md5('qa-work-project-' || left(a.code,1))::uuid, w.emp, a.minutes
from qa_assign a join qa_who w using (k)
on conflict (task_id, employee_id) do nothing;

insert into public.work_task_events (task_id, actor_user_id, actor_employee_id, event_type, new_value, created_at)
select md5('qa-work-task-' || a.code)::uuid, l.uid, l.emp, 'assignment',
  jsonb_build_object('employee_id',w.emp,'allocation_minutes',a.minutes,'seed','qa'), '2026-12-20 10:05+07'
from qa_assign a join qa_who w using (k) cross join (select uid, emp from qa_who where k = 'qa-lead') l
where not exists (select 1 from public.work_task_events e
  where e.task_id = md5('qa-work-task-' || a.code)::uuid and e.event_type = 'assignment'
    and e.new_value->>'employee_id' = w.emp::text);

-- 4b. A4's history: qa-intern moved it from in_progress to blocked (0038 turns it back into
--     in_progress with the flag, time and person from this event). B8 has none (0038 -> todo + flag).
insert into public.work_task_events (task_id, actor_user_id, actor_employee_id, event_type, old_value, new_value, created_at)
select md5('qa-work-task-A4')::uuid, w.uid, w.emp, 'status',
  jsonb_build_object('status','in_progress'), jsonb_build_object('status','blocked','seed','qa'), '2026-12-22 14:00+07'
from qa_who w
where w.k = 'qa-intern'
  and not exists (select 1 from public.work_task_events e
    where e.task_id = md5('qa-work-task-A4')::uuid and e.event_type = 'status' and e.new_value->>'status' = 'blocked');

-- 5. Planned days for the test week.
insert into public.work_assignment_days (task_id, employee_id, work_date, planned_minutes)
select md5('qa-work-task-' || d.code)::uuid, w.emp, d.day::date, d.minutes
from (values
  -- qa-staff: 480/480/540/480/540 = 2520 of 2400 -> over, over on Wed 6 and Fri 8
  ('A8','qa-staff','2027-01-04',60),('B1','qa-staff','2027-01-04',420),
  ('B1','qa-staff','2027-01-05',480),
  ('A1','qa-staff','2027-01-06',240),('A3','qa-staff','2027-01-06',300),
  ('A1','qa-staff','2027-01-07',240),('A3','qa-staff','2027-01-07',180),('A7','qa-staff','2027-01-07',60),
  ('A1','qa-staff','2027-01-08',120),('B1','qa-staff','2027-01-08',300),('B7','qa-staff','2027-01-08',120),
  -- qa-staff2: on leave Thu 7 Jan
  ('A6','qa-staff2','2027-01-04',120),('A8','qa-staff2','2027-01-04',60),
  ('A2','qa-staff2','2027-01-05',180),
  ('B4','qa-staff2','2027-01-06',240),('B5','qa-staff2','2027-01-06',120),
  ('B5','qa-staff2','2027-01-08',180),
  -- qa-intern: 960 of 1200 -> 80%
  ('A8','qa-intern','2027-01-04',60),('A4','qa-intern','2027-01-04',180),
  ('A4','qa-intern','2027-01-05',240),('A4','qa-intern','2027-01-06',240),('A4','qa-intern','2027-01-07',240),
  -- qa-hr: planned, but no capacity schedule -> load unknown
  ('B6','qa-hr','2027-01-04',120),('B2','qa-hr','2027-01-07',120),('B2','qa-hr','2027-01-08',120)
) d(code,k,day,minutes) join qa_who w using (k)
on conflict (task_id, employee_id, work_date) do nothing;

-- 6. Reported time (hours already logged).
insert into public.work_time_entries (task_id, employee_id, work_date, reported_minutes)
select md5('qa-work-task-' || r.code)::uuid, w.emp, r.day::date, r.minutes
from (values
  ('A8','qa-staff','2026-12-21',60),('A8','qa-staff2','2026-12-21',60),('A8','qa-intern','2026-12-21',60),
  ('B1','qa-staff','2026-12-21',420),('B1','qa-staff','2026-12-22',450),
  ('B6','qa-hr','2026-12-21',120),('A6','qa-staff2','2026-12-21',90),('A2','qa-staff2','2026-12-22',180),
  ('A4','qa-intern','2026-12-22',120)
) r(code,k,day,minutes) join qa_who w using (k)
on conflict (task_id, employee_id, work_date) do nothing;

-- 7. Capacity schedule: Mon-Fri, weekends 0. qa-hr intentionally has none.
insert into public.work_capacity_schedule (employee_id, work_date, scheduled_minutes)
select w.emp, g::date,
  case when extract(isodow from g) in (6,7) then 0 when w.k = 'qa-intern' then 240 else 480 end
from qa_who w cross join generate_series(date '2026-12-21', date '2027-01-31', interval '1 day') g
where w.k <> 'qa-hr'
on conflict (employee_id, work_date) do nothing;

-- 8. One approved full-day leave for qa-staff2 on Thu 2027-01-07.
insert into public.leave_requests (employee_id, leave_type_id, start_date, end_date, is_half_day, total_days, reason, status, decided_at)
select w.emp, lt.id, date '2027-01-07', date '2027-01-07', false, 1, 'QA seed: ลาพักร้อน 1 วัน', 'approved', now()
from qa_who w cross join lateral (
  select id from public.leave_types where key in ('annual','personal','sick') and is_active
  order by case key when 'annual' then 1 when 'personal' then 2 else 3 end limit 1
) lt
where w.k = 'qa-staff2'
  and not exists (select 1 from public.leave_requests lr where lr.employee_id = w.emp
    and lr.start_date = date '2027-01-07' and lr.status = 'approved');

commit;

-- Remove everything above (QA only):
-- begin;
-- delete from public.leave_requests where reason = 'QA seed: ลาพักร้อน 1 วัน';
-- delete from public.work_time_entries where task_id in (select id from public.work_tasks where project_id in (md5('qa-work-project-A')::uuid, md5('qa-work-project-B')::uuid));
-- delete from public.work_assignment_days where task_id in (select id from public.work_tasks where project_id in (md5('qa-work-project-A')::uuid, md5('qa-work-project-B')::uuid));
-- delete from public.work_task_events where task_id in (select id from public.work_tasks where project_id in (md5('qa-work-project-A')::uuid, md5('qa-work-project-B')::uuid));
-- delete from public.work_task_assignments where project_id in (md5('qa-work-project-A')::uuid, md5('qa-work-project-B')::uuid);
-- delete from public.work_tasks where project_id in (md5('qa-work-project-A')::uuid, md5('qa-work-project-B')::uuid);
-- delete from public.work_project_members where project_id in (md5('qa-work-project-A')::uuid, md5('qa-work-project-B')::uuid);
-- delete from public.work_projects where id in (md5('qa-work-project-A')::uuid, md5('qa-work-project-B')::uuid);
-- delete from public.work_capacity_schedule where work_date between '2026-12-21' and '2027-01-31';
-- delete from public.work_principals where user_id in (select id from public.app_users where email like 'qa-%@example.com');
-- commit;
