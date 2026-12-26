# Migrations: เลขไฟล์ และสถานะแต่ละฐาน

ไฟล์อยู่ที่ `supabase/migrations/NNNN_ชื่อ.sql` รันเรียงตามเลข ด้วยมือที่ Supabase SQL Editor (ฐานจริง) หรือ psql (ฐานทดสอบ)

| ฐาน | Supabase project | ใช้กับ |
|---|---|---|
| **Production** | yuendeaw people (`bhvbkqcporxbfobehvns`) | people.yuendeaw.com |
| **QA** | people-qa (`tijwqmrcbudokiyixlzz`) | Vercel Preview ทุก PR (ดู [qa-database.md](qa-database.md)) |

## สถานะ (ตรวจล่าสุด 2026-12-19, อัปเดต 0026/0027 เมื่อ 2026-12-25)

ตรวจจาก schema จริงของทั้ง 2 ฐาน (ตาราง คอลัมน์ ฟังก์ชัน trigger policy bucket ของแต่ละไฟล์) ไม่ได้ดูจากความจำ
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
| 0022 | ai_line_webhook_dedupe | — | — | PR #3 (ยังไม่ merge) จองเลขนี้ |
| ~~0023~~ | (ไม่มีไฟล์) | | | เลขว่าง: ไฟล์เดิมของ PR #22 ย้ายไป 0027 แล้ว ไม่ต้องเติม |
| 0024 | security_owner_flag_leave_guard | ✓ | ✓ | PR #31 |
| 0025 | storage_buckets | ✓ | ✓ | ไม่มีผลกับข้อมูล: บันทึก 4 bucket ที่เคยสร้างมือ |
| 0026 | shared_account_authority | — | ✓ | PR #35 (merge แล้ว c783dbb) เดิมคือ 0022 ของ PR #22 · **ยังไม่รันบนฐานจริง** |
| 0027 | people_work_initial | — | ✓ | PR #35 (merge แล้ว c783dbb) เดิมคือ 0023 ของ PR #22 · ตาราง `work_` 13 ตาราง · **ยังไม่รันบนฐานจริง** |
| 0030 | content_calendar | — | — | PR #30 (ยังไม่ merge) |

**เลขถัดไปที่ว่าง: 0028**

> โค้ดของ 0026/0027 อยู่บน main แล้ว แต่หน้า `/work` บนเว็บจริงยังเป็น 404 (ล็อกใน `lib/work-preview-gate.ts`) จนกว่าจะรัน 0026/0027 บนฐานจริงตาม runbook, merge PR ปลดล็อก (#36) และตั้ง `PEOPLE_WORK_LIVE=1` บน Production · `/traffic-board` ไม่ได้เปิดใน PR นั้น ยังเป็น 404 บนเว็บจริงต่อไป

### 2 จุดที่เคยไม่ตรงกัน (แก้แล้ว 2026-12-19)

1. **Storage bucket 4 ตัว** (`applicant-videos`, `avatars`, `employee-docs`, `leave-evidence`) ฐานจริงสร้างด้วยมือ ไม่มีใน migration ฐานใหม่จึงขาด
   → เพิ่ม `0025_storage_buckets.sql` ค่าเดียวกับฐานจริงทุกช่อง (public / ขนาด / ชนิดไฟล์) ใช้ `on conflict do nothing` ฐานจริงไม่ถูกแก้อะไร
2. **0012 รหัสพนักงานอัตโนมัติ** ฐานจริงมีคอลัมน์ `employee_code` แต่ไม่มีฟังก์ชัน `gen_employee_code` และ trigger `trg_gen_employee_code`
   → รัน 0012 ที่ฐานจริงแล้ว ผล: เพิ่มพนักงานโดยไม่กรอกรหัส ได้ `YD-013` (ฝึกงานได้ `TR-007`) ต่อจากเลขเดิม · กรอกรหัสเองยังใช้ค่าที่กรอก
   - พนักงานเดิม 18 คนไม่ถูกแก้ (trigger ทำงานตอนเพิ่มคนใหม่เท่านั้น) 4 คนที่ยังไม่มีรหัสยังว่างเหมือนเดิม ให้ HR กรอกเองถ้าต้องการ
   - ทดสอบในฐานจริงแบบยกเลิกทันที (rollback) ไม่มีแถวทดสอบค้าง

## ตารางบันทึกในฐาน

ทั้ง 2 ฐานมีตาราง `supabase_migrations.schema_migrations` (รูปแบบเดียวกับ Supabase CLI) สร้างจาก [`supabase/migration-registry.sql`](../supabase/migration-registry.sql)

```sql
select version, name, applied_at, note
from supabase_migrations.schema_migrations order by version;
```

- แถวที่ `applied_at` ว่าง = บันทึกย้อนหลังจากการตรวจ schema (ไม่รู้วันรันจริง)
- ผู้ใช้แอป (anon / authenticated) อ่านหรือแก้ตารางนี้ไม่ได้

## ขั้นตอนเมื่อมี migration ใหม่

1. ตั้งชื่อ `NNNN_ชื่อสั้น.sql` ใช้เลขว่างถัดไป (ดูตารางด้านบน) และเขียนให้รันซ้ำได้ (`if not exists`, `on conflict do nothing`, `drop … if exists` ก่อน `create`)
2. แก้ตารางในไฟล์นี้ใน PR เดียวกัน (สถานะ `—` ทั้ง 2 ฐาน)
3. รันที่ **QA ก่อน** → ทดสอบใน Preview → บันทึก:
   ```sql
   insert into supabase_migrations.schema_migrations (version, name) values ('0028', 'ชื่อสั้น');
   ```
4. merge แล้วรันที่ **Production** → บันทึกบรรทัดเดียวกัน → เปลี่ยน `—` เป็น `✓` ในไฟล์นี้

## กติกาเลขไฟล์

- **ห้ามเปลี่ยนเลขไฟล์ที่รันแล้ว** (0001–0027 รวม 0026/0027 ที่รันบน QA แล้ว) แม้มีเลขว่าง
- **0014 ว่าง**: ไม่มีไฟล์และไม่ต้องสร้าง (ไม่มีอะไรขาด ตรวจแล้วทุก object ของไฟล์อื่นครบ)
- **0023 ว่าง**: PR #22 เคยใช้ แต่ย้ายไป 0027 ใน PR #35 แล้ว ไม่ต้องสร้าง
- **เลขซ้ำใน PR ที่เปิดอยู่**: PR ที่ merge ทีหลังต้องเปลี่ยนเป็นเลขว่างถัดไปก่อน merge
- **0022 ชนกัน: แก้แล้ว (2026-12-24)** PR #22 ย้ายเป็น `0026_shared_account_authority.sql` + `0027_people_work_initial.sql` ใน PR #35 (PR #22 ปิดแล้ว) เลข 0022 จึงเหลือ PR #3 `0022_ai_line_webhook_dedupe.sql` ตัวเดียว
  - 0022 < 0026 แต่ PR #3 ยังไม่รันที่ฐานไหน ถ้าจะ merge หลัง 0026/0027 รันแล้ว ให้พิจารณาเปลี่ยนเป็นเลขว่างถัดไปเพื่อให้ลำดับไฟล์ตรงลำดับรันจริง
- **0030** PR #30 จองไว้ ไฟล์ใหม่อื่นใช้ 0028–0029 ได้โดยไม่ชน

## ไฟล์อื่นใน `supabase/`

- `install.sql` = รวม 0001–0004 สำหรับตั้งฐานใหม่รอบแรกเท่านั้น หลังรันแล้วต้องรัน 0005 เป็นต้นไปต่อ
- `migration-registry.sql` = สร้างตารางบันทึก + บันทึกย้อนหลัง (รันแล้วทั้ง 2 ฐาน) · แถว 0026/0027 บันทึกเฉพาะ QA หลังรันจริง ไม่อยู่ในรายการย้อนหลัง
- `qa/people-work-seed.sql` = ข้อมูลปลอมของบอร์ดงาน รันเฉพาะ people-qa (มีตัวกันไม่ให้รันบนฐานที่มีอีเมลจริง)
