# Migrations: ทะเบียนเลขไฟล์ สถานะแต่ละฐาน และค่า Vercel ที่ต้องตั้ง

ไฟล์อยู่ที่ `supabase/migrations/NNNN_ชื่อ.sql` รันด้วยมือที่ Supabase SQL Editor (ฐานจริง) หรือ psql (ฐานทดสอบ) ลำดับที่รันจริงดูจากตารางบันทึกในฐาน (หัวข้อ "ตารางบันทึกในฐาน")

ไฟล์นี้เป็นที่เดียวที่จองเลข migration ทุก PR ที่เพิ่มไฟล์ใหม่ต้องแก้ตารางด้านล่างใน PR เดียวกัน (มีเทสต์ `tests/migration-registry.test.cjs` ตรวจ)

| ฐาน | Supabase project | ใช้กับ |
|---|---|---|
| **Production** | yuendeaw people (`bhvbkqcporxbfobehvns`) | people.yuendeaw.com |
| **QA** | people-qa (`tijwqmrcbudokiyixlzz`) | Vercel Preview ทุก PR (ดู [qa-database.md](qa-database.md)) |

## สรุปสั้น

- **ฐานจริงรันถึง 0028 + 0031 + 0036 + 0037** (ยกเว้นเลขว่าง 0014, 0022, 0023) · 0031 รันบนฐานจริง 2026-12-26 (PPL-58 พี่อนุมัติ seq 799/800/802) · 0028 → 0026 → 0027 รันบนฐานจริง 2027-01-01 ราว 03:06–03:08 น. (ตามตารางบันทึกในฐาน) · 0036 รันบนฐานจริง 2027-01-01 12:16 น. (เจ้าของอนุมัติ seq 2266 หลัง SNOW-TYPES-1) · 0037 รันบนฐานจริง 2027-01-01 13:19 น. (เจ้าของอนุมัติ seq 2283 หลัง SNOW ตรวจ #80 ผ่าน)
- **people-qa รันถึง 0028 + 0031 + 0036 + 0037**
- **จองแล้ว ยังไม่รันที่ไหน:** 0029 DATA-16 · 0030 PR #30 · 0032 PR #3 · 0033–0035 ระบบเบิกจ่าย/FlowAccount · 0038 Workroom P1-01 (มีไฟล์แล้ว) · 0039 Workroom P1-02 (มีไฟล์แล้ว) · 0040–0045 Workroom Phase 1 (ตาม `Shared/Yuendeaw-Workroom-20270102/plan/IMPLEMENTATION-PLAN.md`)
- **เลขถัดไปที่ว่าง: 0046**

## สถานะ

สถานะฐานตรวจจาก schema จริงของทั้ง 2 ฐานเมื่อ 2026-12-19 (0026/0027 อัปเดต 2026-12-25 · ฐานจริงตรวจซ้ำจากตารางบันทึก 2027-01-01) ไม่ได้ดูจากความจำ · แถว 0029 ขึ้นไปเป็นการจองเลข (DATA-15, 2026-12-26) ไม่มีการรันเพิ่ม · 0028 รันบน people-qa 2026-12-31 · 0026/0027/0028/0036/0037 รันบนฐานจริง 2027-01-01
✓ = มีครบ · — = ยังไม่รัน

| เลข | ไฟล์ | Production | QA | PR / หมายเหตุ |
|---|---|---|---|---|
| 0001 | init | ✓ | ✓ | |
| 0002 | rls | ✓ | ✓ | |
| 0003 | seed | ✓ | ✓ | |
| 0004 | auth_hooks | ✓ | ✓ | |
| 0005 | employee_profile | ✓ | ✓ | |
| 0006 | growth_quest | ✓ | ✓ | |
| 0007 | auto_link_accounts | ✓ | ✓ | |
| 0008 | invite | ✓ | ✓ | |
| 0009 | payroll_fields | ✓ | ✓ | |
| 0010 | reward_unit | ✓ | ✓ | |
| 0011 | intern | ✓ | ✓ | |
| 0012 | employee_code | ✓ (2026-12-19) | ✓ | ฐานจริงเคยขาดฟังก์ชัน + trigger ออกรหัส YD/TR → รันเพิ่มแล้ว |
| 0013 | job_description | ✓ | ✓ | |
| ~~0014~~ | (ไม่มีไฟล์) | | | เลขว่าง ไม่ต้องเติม |
| 0015 | ot_compday | ✓ | ✓ | |
| 0016 | ot_rate | ✓ | ✓ | |
| 0017 | subscription_accounts | ✓ | ✓ | |
| 0018 | social_accounts | ✓ | ✓ | |
| 0019 | owner_credentials | ✓ | ✓ | |
| 0020 | talent_pool | ✓ | ✓ | |
| 0021 | applicant_photo | ✓ | ✓ | |
| ~~0022~~ | (ไม่มีไฟล์) | | | เลขว่าง: PR #3 ย้ายไป 0032 แล้ว (DATA-15) ไม่ต้องเติม |
| ~~0023~~ | (ไม่มีไฟล์) | | | เลขว่าง: ไฟล์เดิมของ PR #22 ย้ายไป 0027 แล้ว ไม่ต้องเติม |
| 0024 | security_owner_flag_leave_guard | ✓ | ✓ | PR #31 |
| 0025 | storage_buckets | ✓ | ✓ | ไม่มีผลกับข้อมูล: บันทึก 4 bucket ที่เคยสร้างมือ |
| 0026 | shared_account_authority | ✓ (2027-01-01) | ✓ | PR #35 (merge แล้ว c783dbb) เดิมคือ 0022 ของ PR #22 · รันบนฐานจริงหลัง 0028 |
| 0027 | people_work_initial | ✓ (2027-01-01) | ✓ | PR #35 (merge แล้ว c783dbb) เดิมคือ 0023 ของ PR #22 · ตาราง `work_` 13 ตาราง · รันบนฐานจริงหลัง 0026 |
| 0028 | owner_account_guard | ✓ (2027-01-01) | ✓ | M1: ผู้ที่ไม่ใช่ owner เปลี่ยน `is_active` ของบัญชี owner ไม่ได้ · PR #36 · เจ้าของเลือกทาง ก 2026-12-31 (seq 1779) ให้ทำบน QA ก่อน · รันบน people-qa 2026-12-31 · รันบนฐานจริงก่อน 0026 ตาม runbook ข้อ 1.5 |
| 0029 | (จอง) DATA-16 ผูกบัญชีหลังยืนยันอีเมล | — | — | ยังไม่มีไฟล์ · แยกไฟล์จาก M1 เพื่อย้อนกลับแยกกันได้ · แตะสิทธิ์ ต้อง SNOW ตรวจ |
| 0030 | content_calendar | — | — | PR #30 (ยังไม่ merge) **เลขนี้ไม่ว่าง** |
| 0031 | leave_quota_guard | ✓ | ✓ | PR #52 DATA-18 (merge แล้ว 6a5af24) · รันบน people-qa 2026-12-26 (seq 674) · **รันบนฐานจริง 2026-12-26** (PPL-58 seq 799/800/802) หลังด่านผ่าน: แถว total_days <= 0 = 0 · sha256 599ac410…d08dcc03 · leave_requests ก่อน/หลังเท่ากัน · รันก่อน 0028–0030 ได้ ไม่พึ่งไฟล์เหล่านั้น |
| 0032 | ai_line_webhook_dedupe | — | — | PR #3 (Draft) เดิมคือ 0022 · ตาราง `ai_line_webhook_events` |
| 0033 | (จอง) line_account_links | — | — | ระบบเบิกจ่าย ช่วง B: ผูก LINE userId กับพนักงาน · ดู "จองให้ระบบเบิกจ่าย" |
| 0034 | (จอง) expense_claims | — | — | ระบบเบิกจ่าย ช่วง A/C: ใบเบิก + ไฟล์แนบ + หมวด |
| 0035 | (จอง) flowaccount_expense_sync | — | — | ระบบเบิกจ่าย ช่วง D: บันทึกการส่งเข้า FlowAccount (sandbox ก่อน) |
| 0036 | work_project_types | ✓ (2027-01-01) | ✓ | WORK-TYPES-1: ประเภทโปรเจกต์ 4 แบบ + ขั้นตั้งต้น (เก็บเป็นข้อมูล) · ตารางใหม่ 7 ตัว `work_project_*`/`work_template_steps`/`work_content_categories` อ่านอย่างเดียว เขียนผ่าน RPC `work_create_typed_project` (owner) · ต้องมี 0027 ก่อน · ถอน: `supabase/rollback/0036_work_project_types_down.sql` (โปรเจกต์และงานที่สร้างแล้วยังอยู่เป็นโปรเจกต์ธรรมดา) · รันบน people-qa 2027-01-01 · SNOW-TYPES-1 ผ่านแบบมีข้อแก้ (ไม่มีข้อบล็อก) · รันบนฐานจริง 2027-01-01 ตรวจหลังรัน: 4/6/50/6 แถว, RLS ครบ 7 ตาราง, anon และ PUBLIC เรียกฟังก์ชันไม่ได้, authenticated ไม่มีสิทธิ์เขียนตาราง `work_` · หลังถอน ป้ายประเภท หมวด และชื่อเฟสจะหายถาวร |
| 0037 | work_project_type_fixes | ✓ (2027-01-01) | ✓ | WORK-TYPES-2: แก้ข้อพบระดับต่ำ SNOW-TYPES-1 · ค่าตั้งต้นของฟอร์มย้ายไปคอลัมน์ `work_project_templates.settings_defaults` · ฟังก์ชันปฏิเสธค่าเฉพาะรายการ (เวลาเริ่ม เทป แต่งหน้า) ในแม่แบบอื่น · ส่งซ้ำด้วย id เดิมต้องตรงทุกช่อง ไม่ตรงได้ PT409 · แทนที่ 2 ฟังก์ชันของ 0036 + เพิ่ม 1 คอลัมน์ ไม่แตะแถวโปรเจกต์ · รันบน people-qa 2027-01-01 · รันบนฐานจริง 2027-01-01 ก่อน merge #80 ตรวจหลังรัน: ค่าตั้งต้นรายการ 30/4/10:00/60, แม่แบบ 6 แถว (มีค่าตั้งต้น 1), RLS ปิด 0, anon และ PUBLIC เรียกฟังก์ชันไม่ได้, ตัวตรวจค่าเรียกตรงไม่ได้, authenticated แก้แม่แบบไม่ได้, โปรเจกต์และงานไม่เปลี่ยน · การแก้ค่าตั้งต้นภายหลังต้องรัน SQL บนฐานจริงที่ได้อนุมัติ (ไม่มีหน้าจอแก้) · ถอน: `supabase/rollback/0037_work_project_type_fixes_down.sql` ก่อน แล้วค่อยถอน 0036 |
| 0038 | workroom_task_status | — | — | WORKROOM-P1-01: สถานะงาน 8 ค่าแบบ Workroom (`todo` `waiting` `changes_requested` `cancelled` แทน `ready` `revision` `approved` `blocked`) + ป้าย "ติดปัญหา" (`is_blocked` + เหตุผล 1–500 ตัวอักษร ไม่ใช่สถานะ) + ล็อกประวัติ 7 ตารางห้ามแก้/ลบ + `work_schema_version()` = 1 · แปลงงานเดิมตาม SCHEMA 3.2 งาน `blocked` เดิมกลับไปสถานะก่อนหน้าจากประวัติ ไม่มีประวัติเป็น `todo` (หลักฐานใน `work_status_migration_0038`) · แทนที่ `work_set_task_status` + 5 ฟังก์ชันตาม SCHEMA 7.1 + `work_project_snapshot` เพิ่ม `work_set_blocked` · ต้องมี 0027 ก่อน · หลังรันต้องสั่ง `notify pgrst, 'reload schema'` แล้วเช็ก `select public.work_schema_version()` ได้ 1 · ถอน: `supabase/rollback/0038_workroom_task_status_down.sql` (สำรองใน `work_rollback_0038_status` รัน 0038 ซ้ำแล้วกลับค่าเดิม) · ยังไม่รันที่ไหน · รัน people-qa ได้หลัง SNOW ตรวจ SQL ผ่านเท่านั้น |
| 0039 | workroom_task_fields | — | — | WORKROOM-P1-02: ข้อมูลงานตาม SCHEMA 3.3/3.4/4 · ชั่วโมงงานและชั่วโมงต่อคนไม่บังคับ (ว่าง = ยังไม่มีข้อมูล ไม่ใช่ 0) · คนทำหลัก 1 คน + คนร่วมทำ (`work_task_assignments.role` + unique index หลักได้ 1 คนต่องาน) · รหัสงาน `task_no` (เรียงตามวันสร้าง) · คำอธิบาย ≤4000 ตัวอักษร · ความสำคัญ 4 ระดับ · ต้องตรวจไหม (`requires_approval` ค่าเริ่ม true, ปิดได้เฉพาะ PM/เจ้าของ Work ตามกฎ B2/M2 บันทึกผู้ปิดใน `approval_waived_by`) · เก็บเข้าคลัง (`archived_at/by` งานในคลังแก้ไม่ได้จนกว่าจะนำกลับ) · แทน `work_set_task_status` เปิด in_progress→done เฉพาะงานไม่ต้องตรวจ · D6 อ่านคนหลัก+คนร่วมทำ · ฟังก์ชันใหม่ `work_create_task` (ฉบับเต็ม) `work_update_task` `work_set_primary_assignee` `work_add_collaborator` `work_remove_collaborator` `work_archive_task` `work_restore_task` `work_my_tasks` · แปลงงานมอบหลายคนตาม SCHEMA 4 (หลักฐานใน `work_assignment_migration_0039`) · `work_schema_version()` = 2 · ไม่แตะ `work_project_week_capacity` · ต้องมี 0038 ก่อน · หลังรันต้องสั่ง `notify pgrst, 'reload schema'` · ถอน: `supabase/rollback/0039_workroom_task_fields_down.sql` (สำรองใน `work_rollback_0039_fields`/`_assignments` รัน 0039 ซ้ำแล้วกลับค่าเดิม งานในคลังที่ยังไม่ปิดจะเป็น `cancelled` ระหว่างถอน) · ยังไม่รันที่ไหน · รัน people-qa ได้หลัง SNOW ตรวจ SQL ผ่านเท่านั้น |

**เลขถัดไปที่ว่าง: 0046** (0040–0045 จองให้ Workroom Phase 1)

> 0026/0027/0028 รันบนฐานจริงแล้ว 2027-01-01 · หน้า `/work` บนเว็บจริงเปิดตามล็อกใน `lib/work-preview-gate.ts` (ต้องมี `PEOPLE_WORK_LIVE=1` บน Production) · `/traffic-board` ไม่ได้เปิดใน PR นั้น ยังเป็น 404 บนเว็บจริงต่อไป

### เลขที่ยังไม่จอง

- **DATA-03** (ปิดช่องสร้างแจ้งเตือนถึงคนอื่นจากเบราว์เซอร์ แก้ policy 2 ตัว) ยังไม่มีเลข 0028 (M1) มีไฟล์แล้ว จึงใช้เลขว่างถัดไปตอนเปิด PR (0046 ณ วันนี้) แล้วแก้ตารางนี้
- **สาขาเก่า `feat/people-work-traffic-board`** (PR #22 ปิดแล้ว) ยังมีไฟล์ `0022_shared_account_authority.sql` + `0023_people_work_initial.sql` ห้ามใช้ ไฟล์จริงคือ 0026/0027 บน main

### 2 จุดที่เคยไม่ตรงกัน (แก้แล้ว 2026-12-19)

1. **Storage bucket 4 ตัว** (`applicant-videos`, `avatars`, `employee-docs`, `leave-evidence`) ฐานจริงสร้างด้วยมือ ไม่มีใน migration ฐานใหม่จึงขาด
   → เพิ่ม `0025_storage_buckets.sql` ค่าเดียวกับฐานจริงทุกช่อง (public / ขนาด / ชนิดไฟล์) ใช้ `on conflict do nothing` ฐานจริงไม่ถูกแก้อะไร
2. **0012 รหัสพนักงานอัตโนมัติ** ฐานจริงมีคอลัมน์ `employee_code` แต่ไม่มีฟังก์ชัน `gen_employee_code` และ trigger `trg_gen_employee_code`
   → รัน 0012 ที่ฐานจริงแล้ว ผล: เพิ่มพนักงานโดยไม่กรอกรหัส ได้ `YD-013` (ฝึกงานได้ `TR-007`) ต่อจากเลขเดิม · กรอกรหัสเองยังใช้ค่าที่กรอก
   - พนักงานเดิม 18 คนไม่ถูกแก้ (trigger ทำงานตอนเพิ่มคนใหม่เท่านั้น) 4 คนที่ยังไม่มีรหัสยังว่างเหมือนเดิม ให้ HR กรอกเองถ้าต้องการ
   - ทดสอบในฐานจริงแบบยกเลิกทันที (rollback) ไม่มีแถวทดสอบค้าง

## จองให้ระบบเบิกจ่าย / FlowAccount

ตามแผน `YUENDEAW-Expense-LINE-Plan-20261218` (ช่วง A ฐาน QA + ตาราง, B LINE webhook + ผูกบัญชี, C อนุมัติ + Dashboard, D FlowAccount sandbox) **ยังไม่เริ่มพัฒนา** ชื่อด้านล่างเป็นชื่อจอง เปลี่ยนรายละเอียดคอลัมน์ได้ตอนเขียนสเปก แต่ให้คงชื่อตารางเพื่อไม่ชนกับงานอื่น

| เลข | ไฟล์ที่จอง | ตาราง / bucket ที่จอง | หมายเหตุ |
|---|---|---|---|
| 0033 | `0033_line_account_links.sql` | `line_account_links` (employee_id, LINE userId, วันที่ยืนยัน, ผู้ยืนยัน) | ช่อง `employees.line_id` เดิมเป็นข้อความพิมพ์เอง ใช้ระบุตัวคนส่งไม่ได้ · ผูกแล้วเท่านั้นจึงส่งคำขอได้ · แตะสิทธิ์ ต้อง SNOW ตรวจ |
| 0034 | `0034_expense_claims.sql` | `expense_categories`, `expense_claims` (รหัส `EXP-xxxx`, สถานะ `pending` / `approved` / `rejected` / `paid` = รออนุมัติ / อนุมัติแล้ว / ตีกลับ / จ่ายแล้ว, ต้นฉบับ `not_received` / `pm_holding` / `sent_to_accounting` / `no_original`), `expense_claim_attachments` · bucket แบบ private `expense-receipts` | ค่า OT ใช้ `ot_requests` เดิม ไม่สร้างซ้ำ · ห้ามใช้ bucket public · ใบกำกับภาษีตัดออกจากแผนแล้ว (18 ธ.ค.) |
| 0035 | `0035_flowaccount_expense_sync.sql` | `flowaccount_expense_sync` (claim_id, เลขเอกสาร FlowAccount, sandbox/production, สถานะ, ข้อผิดพลาดล่าสุด) | ส่งเฉพาะใบเบิกที่อนุมัติแล้ว · ทดสอบ sandbox ก่อน |

ถ้าระบบเบิกจ่ายต้องใช้ webhook LINE ของตัวเอง (คนละช่องกับบอท AI ของ PR #3) ให้ใช้เลขว่างถัดไป ห้ามใช้ตาราง `ai_line_webhook_events` ปนกัน

## ค่า Vercel ที่ต้องเพิ่ม

รายการชื่อเท่านั้น **ห้ามใส่ค่าจริงในไฟล์นี้ ใน PR หรือในแชต** การเพิ่ม/แก้ค่าใน Vercel ต้องรอพี่สั่ง ค่าฝั่ง server ห้ามขึ้นต้นด้วย `NEXT_PUBLIC_`

สถานะปัจจุบันอ้างผลตรวจชื่อค่าใน Vercel เมื่อ 2026-12-25 (Shared/People-OS-Data-Audit-20261225 ข้อ 1.2) ก่อนตั้งค่าให้เปิดดูใน Vercel อีกครั้ง

| ชื่อ | ใช้กับ | Production | Preview | ตั้งเมื่อไร |
|---|---|---|---|---|
| `PEOPLE_WORK_LIVE` | ปลดล็อก `/work` (PR #36) | ต้องเพิ่ม `1` | ไม่ต้อง | หลังรัน 0026/0027 (+ M1) บนฐานจริง และ merge #36 |
| `PEOPLE_WORK_QA` | เปิด `/work` บน Preview กับ people-qa | ห้ามตั้ง | `1` (ตรวจว่ามีแล้วหรือยัง) | ตอนทดสอบ `/work` บน Preview |
| `LINE_AI_ENABLED` | บอท AI ใน LINE (PR #3) | ต้องเพิ่ม `false` ก่อน | ค่าทดสอบเท่านั้น | ตามขั้นตอนใน `docs/ai-line-cutover.md` ของ PR #3 · ตั้ง `true` หลังรัน 0032 และพี่อนุมัติ |
| `LINE_AI_GROUP_DISCOVERY_MODE` | PR #3 | `true` เฉพาะช่วงหา group ID แล้วกลับเป็น `false` | ค่าทดสอบ | เปิดพร้อม `LINE_AI_ENABLED=true` ไม่ได้ (ระบบปฏิเสธ) |
| `LINE_AI_CHANNEL_SECRET` | PR #3 (ลับ) | ต้องเพิ่ม | ค่าทดสอบ | ของช่อง LINE AI เดิมเท่านั้น |
| `LINE_AI_CHANNEL_ACCESS_TOKEN` | PR #3 (ลับ) | ต้องเพิ่ม | ค่าทดสอบ | ช่องเดียวกับ secret |
| `LINE_AI_GROUP_AGENTS_JSON` | PR #3 | ต้องเพิ่ม | ค่าทดสอบ | หลังพี่ยืนยัน group ID |
| `LINE_AI_MODEL` | PR #3 | ต้องเพิ่ม | ต้องเพิ่ม | ใช้ `ANTHROPIC_API_KEY` เดิม (ตั้งแล้วทั้ง 2 ฝั่ง) |
| `CONTENT_AGENT_TOKEN` | ปฏิทินคอนเทนต์ (PR #30, ลับ) | ต้องเพิ่ม | ค่าแยกจาก Production | ตอน merge #30 และรัน 0030 |
| `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL` | PR #26 | ไม่ต้อง | มีแล้ว | SNOW แนะนำปิด #26 ถ้าปิด ให้ลบออกจาก Preview |
| `FLOWACCOUNT_CLIENT_ID`, `FLOWACCOUNT_CLIENT_SECRET`, `FLOWACCOUNT_API_BASE_URL` | ระบบเบิกจ่าย ช่วง D (ชื่อเสนอ ยังไม่มีโค้ด) | ภายหลัง | sandbox ก่อน | หลังพี่อนุมัติช่วง D · ใช้ OAuth2 client_credentials |
| `EXPENSE_LINE_CHANNEL_SECRET`, `EXPENSE_LINE_CHANNEL_ACCESS_TOKEN` | ระบบเบิกจ่าย ช่วง B (ชื่อเสนอ) | ภายหลัง | ค่าทดสอบ | ช่อง LINE แยกจากบอท AI และบอท "อ๋อย" |
| `ELEVENLABS_API_KEY` | ถอดเสียง (ชื่อเสนอ ยังไม่มีโค้ด) | ภายหลัง | ภายหลัง | รอคีย์ |

ค่าที่มีอยู่แล้วแต่ต้องแก้ (การ์ด DATA-12 รอพี่สั่ง ไม่ทำใน PR นี้)

- `NEXT_PUBLIC_SITE_URL`: โค้ดใช้ 5 ไฟล์ แต่ Vercel มีแค่ `NEXT_PUBLIC_APP_URL` (ค่าเดียวทั้ง 2 ฝั่ง) ให้รวมเหลือชื่อเดียว และตั้งค่า Preview เป็นที่อยู่ Preview
- Resend และ Google Calendar ใช้ค่าเดียวกันทั้ง Production และ Preview: Preview อาจส่งอีเมล/สร้างนัดจริง
- `OFFICE_AI_OWNER_WORKSPACE`, `NEXT_PUBLIC_OWNER_EMAIL` มีใน Vercel แต่โค้ดบน main ไม่อ่าน
- Communeed / Office 3 ค่าขึ้นป้าย "Needs Attention" ยังไม่ได้ดูสาเหตุ
- `.env.local.example` ล้าสมัย (9 ค่า โค้ดใช้ประมาณ 21 ค่า)

## ตารางบันทึกในฐาน

ทั้ง 2 ฐานมีตาราง `supabase_migrations.schema_migrations` (รูปแบบเดียวกับ Supabase CLI) สร้างจาก [`supabase/migration-registry.sql`](../supabase/migration-registry.sql)

```sql
select version, name, applied_at, note
from supabase_migrations.schema_migrations order by version;
```

- แถวที่ `applied_at` ว่าง = บันทึกย้อนหลังจากการตรวจ schema (ไม่รู้วันรันจริง)
- ผู้ใช้แอป (anon / authenticated) อ่านหรือแก้ตารางนี้ไม่ได้

## ขั้นตอนเมื่อมี migration ใหม่

1. ใช้เลขที่จองไว้ หรือเลขว่างถัดไป (ดู "สรุปสั้น") ตั้งชื่อ `NNNN_ชื่อสั้น.sql` และเขียนให้รันซ้ำได้ (`if not exists`, `on conflict do nothing`, `drop … if exists` ก่อน `create`)
2. แก้ตารางในไฟล์นี้ใน PR เดียวกัน (สถานะ `—` ทั้ง 2 ฐาน) และเลื่อน "เลขถัดไปที่ว่าง" ถ้าใช้เลขว่าง
3. รันที่ **QA ก่อน** → ทดสอบใน Preview → บันทึก:
   ```sql
   insert into supabase_migrations.schema_migrations (version, name) values ('NNNN', 'ชื่อสั้น');
   ```
4. merge แล้วรันที่ **Production** → บันทึกบรรทัดเดียวกัน → เปลี่ยน `—` เป็น `✓` ในไฟล์นี้
5. **รัน CI ใหม่หลัง merge ทุกตัว**: เทสต์ทะเบียนดูแค่ไฟล์ใน branch ของตัวเอง ถ้าสอง PR จองเลขเดียวกันจะจับได้ก็ต่อเมื่อรันใหม่หลังอีกตัว merge แล้ว · workflow `data-15-migration-registry.yml` รันเองทุกครั้งที่ push เข้า `main` และทุก PR ที่เปิดอยู่ให้กด Re-run (หรือ rebase) หลังมี PR อื่นที่แตะ `supabase/migrations/` merge

## กติกาเลขไฟล์

- **ห้ามเปลี่ยนเลขไฟล์ที่รันแล้ว** (0001–0027 รวม 0026/0027 ที่รันบน QA แล้ว) แม้มีเลขว่าง
- **ห้ามใช้เลขต่ำกว่าเลขที่รันแล้ว**: ก่อน merge ให้เช็กว่าเลขของ PR สูงกว่าทุกเลขที่รันบนฐานใดฐานหนึ่งแล้ว ถ้าไม่ ให้เปลี่ยนเป็นเลขว่างถัดไปก่อน merge (เหตุที่ PR #3 ย้าย 0022 → 0032)
- **เลขจองรันไม่เรียงกันได้** ถ้าไฟล์ไม่พึ่งกัน (เช่น 0031 รันก่อน 0030) ลำดับจริงดูจากตารางบันทึกในฐาน ถ้าไฟล์ใหม่พึ่งไฟล์อื่น ให้เขียนในหมายเหตุของแถว
- **เลขซ้ำใน PR ที่เปิดอยู่**: PR ที่ merge ทีหลังต้องเปลี่ยนเป็นเลขว่างถัดไปก่อน merge
- **0014 ว่าง**: ไม่มีไฟล์และไม่ต้องสร้าง (ไม่มีอะไรขาด ตรวจแล้วทุก object ของไฟล์อื่นครบ)
- **0022 ว่าง**: PR #22 ย้ายไป 0026 ใน PR #35 และ PR #3 ย้ายไป 0032 (DATA-15) ไม่ต้องสร้าง
- **0023 ว่าง**: PR #22 เคยใช้ แต่ย้ายไป 0027 ใน PR #35 แล้ว ไม่ต้องสร้าง
- **จุดชนนอกเลขไฟล์**: PR #33 และ PR #52 แก้รายการ migration ใน `tests/people-work/full-hr-compat.cjs` ทั้งคู่ ตัวที่ merge ทีหลังต้องเก็บทั้ง 0025 และ 0031

## ไฟล์อื่นใน `supabase/`

- `install.sql` = รวม 0001–0004 สำหรับตั้งฐานใหม่รอบแรกเท่านั้น หลังรันแล้วต้องรัน 0005 เป็นต้นไปต่อ
- `migration-registry.sql` = สร้างตารางบันทึก + บันทึกย้อนหลัง (รันแล้วทั้ง 2 ฐาน) · แถว 0026/0027 บันทึกเฉพาะ QA หลังรันจริง ไม่อยู่ในรายการย้อนหลัง
- `qa/people-work-seed.sql` = ข้อมูลปลอมของบอร์ดงาน รันเฉพาะ people-qa (มีตัวกันไม่ให้รันบนฐานที่มีอีเมลจริง)
