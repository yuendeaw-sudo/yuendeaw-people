-- people-qa: fake test data only (no real people). Safe to re-run.
begin;

-- SEC-M3: refuse to run anywhere that looks like production (same idea as people-work-seed.sql).
-- Every login and employee on people-qa is a fake @example.com account; a null email also counts as real.
do $$ begin
  if exists (select 1 from public.app_users where email is null or lower(email) not like '%@example.com')
     or exists (select 1 from public.employees where email is not null and lower(email) not like '%@example.com')
     or (select count(*) from public.app_users) > 10 then
    raise exception 'qa seed: this is not the people-qa database (found a non-@example.com account or more than 10 users)';
  end if;
end $$;

insert into public.departments (name, description)
select 'QA แผนกทดสอบ', 'ข้อมูลทดสอบ' where not exists (select 1 from public.departments where name = 'QA แผนกทดสอบ');

insert into public.teams (name, description, department_id)
select 'QA ทีมทดสอบ', 'ข้อมูลทดสอบ', (select id from public.departments where name = 'QA แผนกทดสอบ')
where not exists (select 1 from public.teams where name = 'QA ทีมทดสอบ');

-- employees (email match auto-links to the login via trg_link_employee)
with d as (select id from public.departments where name = 'QA แผนกทดสอบ'),
     t as (select id from public.teams where name = 'QA ทีมทดสอบ'),
     rows(email, first_name, nickname, position_title, emp_type, work_mode) as (values
       ('qa-owner@example.com',  'ทดสอบ เจ้าของ', 'โอนเนอร์', 'Founder (QA)',      'full_time', 'office'),
       ('qa-hr@example.com',     'ทดสอบ เอชอาร์', 'เอชอาร์',   'HR Admin (QA)',     'full_time', 'office'),
       ('qa-lead@example.com',   'ทดสอบ หัวหน้า', 'ลีด',       'Team Lead (QA)',    'full_time', 'hybrid'),
       ('qa-staff@example.com',  'ทดสอบ พนักงาน', 'สต๊าฟ',     'Staff (QA)',        'full_time', 'office'),
       ('qa-staff2@example.com', 'ทดสอบ พนักงานสอง', 'สต๊าฟสอง', 'Staff (QA)',     'probation', 'office'),
       ('qa-intern@example.com', 'ทดสอบ ฝึกงาน',  'อินเทิร์น',  'Intern (QA)',       'intern',    'office'))
insert into public.employees (email, first_name, last_name, nickname, position_title, employment_type_id,
                              department_id, team_id, work_mode, start_date, status)
select r.email, r.first_name, 'QA', r.nickname, r.position_title,
       (select id from public.employment_types where key = r.emp_type),
       (select id from d), (select id from t), r.work_mode, date '2026-01-05', 'active'
from rows r
where not exists (select 1 from public.employees e where lower(e.email) = r.email);

-- reporting line: staff, staff2, intern report to lead
update public.employees e set manager_id = l.id
from public.employees l
where l.email = 'qa-lead@example.com'
  and e.email in ('qa-staff@example.com', 'qa-staff2@example.com', 'qa-intern@example.com');

-- roles
insert into public.employee_roles (employee_id, role_id)
select e.id, r.id
from (values ('qa-owner@example.com','owner'), ('qa-hr@example.com','hr_admin'),
             ('qa-lead@example.com','manager'), ('qa-lead@example.com','employee'),
             ('qa-staff@example.com','employee'), ('qa-staff2@example.com','employee'),
             ('qa-intern@example.com','intern')) v(email, role_key)
join public.employees e on e.email = v.email
join public.roles r on r.key = v.role_key
on conflict do nothing;

update public.app_users set is_owner = (email = 'qa-owner@example.com')
where email like 'qa-%@example.com';

-- leave balances for 2026 and 2027
insert into public.leave_balances (employee_id, leave_type_id, year, entitled_days, used_days)
select e.id, lt.id, y.year, case lt.key when 'annual' then 6 when 'sick' then 30 else 3 end, 0
from public.employees e
cross join (values (2026), (2027)) y(year)
join public.leave_types lt on lt.key in ('annual', 'sick', 'personal')
where e.email like 'qa-%@example.com'
  and not exists (select 1 from public.leave_balances b
                  where b.employee_id = e.id and b.leave_type_id = lt.id and b.year = y.year);

-- sample leave requests: one pending (lead can approve), one approved, one awaiting staff confirm
insert into public.leave_requests (employee_id, leave_type_id, start_date, end_date, total_days, reason, status)
select e.id, lt.id, v.s, v.e, v.days, v.reason, v.status
from (values
  ('qa-staff@example.com',  'personal', date '2026-12-24', date '2026-12-24', 1, '[QA] ลากิจทดสอบ รออนุมัติ',     'pending'),
  ('qa-staff2@example.com', 'annual',   date '2026-12-29', date '2026-12-30', 2, '[QA] ลาพักร้อนทดสอบ อนุมัติแล้ว', 'approved'),
  ('qa-intern@example.com', 'sick',     date '2026-12-15', date '2026-12-15', 1, '[QA] ลาป่วยทดสอบ',             'pending')
) v(email, type_key, s, e, days, reason, status)
join public.employees e on e.email = v.email
join public.leave_types lt on lt.key = v.type_key
where not exists (select 1 from public.leave_requests x where x.reason = v.reason);

-- sample OT request waiting for review
insert into public.ot_requests (employee_id, work_date, ot_type, hours, reason, status)
select e.id, date '2026-12-13', 'weekend_shoot', 4, '[QA] OT ทดสอบ', 'pending'
from public.employees e
where e.email = 'qa-staff@example.com'
  and not exists (select 1 from public.ot_requests x where x.reason = '[QA] OT ทดสอบ');

-- storage buckets that exist on production but were created by hand (not in migrations)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('applicant-videos', 'applicant-videos', false, 41943040, array['video/webm','video/mp4']),
  ('avatars',          'avatars',          true,  5242880,  array['image/png','image/jpeg','image/webp']),
  ('employee-docs',    'employee-docs',    false, 20971520, null),
  ('leave-evidence',   'leave-evidence',   false, 10485760, array['image/png','image/jpeg','image/webp','application/pdf'])
on conflict (id) do nothing;

commit;

select e.email, e.employee_code, e.user_id is not null as linked,
       (select string_agg(r.key, ',') from public.employee_roles er join public.roles r on r.id = er.role_id where er.employee_id = e.id) as roles,
       (select m.email from public.employees m where m.id = e.manager_id) as manager,
       a.is_owner
from public.employees e left join public.app_users a on a.id = e.user_id
order by e.email;
