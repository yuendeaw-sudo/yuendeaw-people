-- ============================================================================
-- YuenDeaw People OS — ตารางบันทึกว่า migration ไหนรันที่ฐานนี้แล้ว
-- ----------------------------------------------------------------------------
-- ใช้ชื่อ/คอลัมน์แบบเดียวกับ Supabase CLI (supabase_migrations.schema_migrations)
-- ถ้าวันหลังเปลี่ยนไปใช้ `supabase db push` ตัว CLI จะอ่านตารางนี้ต่อได้เลย
-- คอลัมน์ applied_at / note เป็นของเราเพิ่ม (CLI ไม่ใช้ แต่ไม่ขัดกัน)
--
-- วิธีใช้: หลังรัน migration ไฟล์ใหม่สำเร็จ ให้รันบรรทัดนี้ที่ฐานเดียวกัน
--   insert into supabase_migrations.schema_migrations (version, name)
--   values ('0026', 'ชื่อสั้น');
-- ดูสถานะ:  select version, name, applied_at, note
--           from supabase_migrations.schema_migrations order by version;
-- ============================================================================

create schema if not exists supabase_migrations;

create table if not exists supabase_migrations.schema_migrations (
  version    text primary key,
  statements text[],
  name       text
);
alter table supabase_migrations.schema_migrations
  add column if not exists applied_at timestamptz default now(),
  add column if not exists note       text;

-- ไม่เปิดให้ผู้ใช้แอป (anon / authenticated) อ่านหรือแก้ (เปิด RLS ไว้อีกชั้น ไม่มี policy = ปิดหมด)
alter table supabase_migrations.schema_migrations enable row level security;
revoke all on schema supabase_migrations from anon, authenticated;
revoke all on all tables in schema supabase_migrations from anon, authenticated;

-- ----------------------------------------------------------------------------
-- บันทึกย้อนหลัง (ครั้งเดียว): ไฟล์ที่ตรวจจาก schema จริงแล้วว่ามีครบ
-- applied_at = null เพราะไม่รู้วันที่รันจริง
-- ----------------------------------------------------------------------------
insert into supabase_migrations.schema_migrations (version, name, applied_at, note) values
  ('0001', 'init',                            null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0002', 'rls',                             null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0003', 'seed',                            null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0004', 'auth_hooks',                      null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0005', 'employee_profile',                null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0006', 'growth_quest',                    null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0007', 'auto_link_accounts',              null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0008', 'invite',                          null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0009', 'payroll_fields',                  null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0010', 'reward_unit',                     null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0011', 'intern',                          null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0013', 'job_description',                 null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0015', 'ot_compday',                      null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0016', 'ot_rate',                         null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0017', 'subscription_accounts',           null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0018', 'social_accounts',                 null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0019', 'owner_credentials',               null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0020', 'talent_pool',                     null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0021', 'applicant_photo',                 null, 'backfill: ตรวจ schema 2026-12-19'),
  ('0024', 'security_owner_flag_leave_guard', null, 'backfill: รันแล้ว 2026-12-19 (PR #31)')
on conflict (version) do nothing;
-- 0012 และ 0025 ไม่อยู่ในรายการนี้: บันทึกแยกหลังรันจริงในแต่ละฐาน (ดู docs/migrations.md)
--   ฐานจริงและ people-qa บันทึกสองแถวนี้แล้ว ถ้าตั้งฐานใหม่จากไฟล์นี้ ให้รันไฟล์ 0012 และ 0025
--   ให้สำเร็จก่อน แล้วค่อยบันทึก (ไม่งั้นทะเบียนจะขาดสองแถวนี้):
--     insert into supabase_migrations.schema_migrations (version, name, note)
--     values ('0012','employee_code','รันแยก: ฟังก์ชัน + trigger ออกรหัส YD/TR'),
--            ('0025','storage_buckets','รันแยก: 4 bucket ค่าเดียวกับฐานจริง')
--     on conflict (version) do nothing;
-- 0026 (shared_account_authority) และ 0027 (people_work_initial) ก็ไม่อยู่ในรายการนี้:
--   รันแล้วเฉพาะ QA (people-qa) และบันทึกในตารางของ QA แล้ว ยังไม่รันบนฐานจริง
--   ถ้ารันไฟล์นี้ที่ฐานจริง จะไม่ทำให้ 0026/0027 ถูกบันทึกว่ารันแล้ว (ตั้งใจ)
--   บันทึกที่ฐานจริงหลังรันตาม runbook:
--     insert into supabase_migrations.schema_migrations (version, name, note)
--     values ('0026','shared_account_authority','PR #35'), ('0027','people_work_initial','PR #35')
--     on conflict (version) do nothing;
