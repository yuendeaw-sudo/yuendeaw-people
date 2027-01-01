# Runbook: ขึ้นระบบงาน (People Work) บนฐานจริง

> **สถานะ: รันบนฐานจริงแล้ว 2027-01-01** · 0028 → 0026 → 0027 รันราว 03:06–03:08 น. (ตามตารางบันทึกในฐาน) · 0036 รัน 12:16 น. หลังตรวจข้อ 1.2 และ 3.1 ผ่าน (เตรียมเมื่อ 2026-12-25 · ทบทวนล่าสุด 2026-12-31 ตอน WORK-PREP-1)
> คนรันต้องเป็นเจ้าของ (พี่แก๊ป) หรือคนที่เจ้าของอนุมัติเป็นลายลักษณ์อักษรในรอบนั้น ทำในช่วงตรวจเช้า 10:00–12:00
> **ยังห้ามรันอะไรบนฐานจริง** จนกว่าเจ้าของสั่งรันในรอบนั้น · ด่าน M1 (ข้อ 1.5) ตัดสินแล้วว่าใช้ทาง ก (0028) ต้องรัน 0028 ก่อน 0026 · agent ไม่รันคำสั่งเขียนฐานจริงเอง

### สถานะ ณ 2026-12-31

| เรื่อง | สถานะ |
|---|---|
| #33 ทะเบียน migration | ✓ merge แล้ว (2026-12-26) |
| #37 SEC-M2 | ✓ merge แล้ว (2026-12-26) |
| #38 ปุ่มอนุมัติ ชุด A | ✓ merge แล้ว (ไม่ผูกกับลำดับนี้) |
| #32 ฐาน QA + seed | ยัง Draft · **ไม่จำเป็นต้อง merge ก่อนรัน** ดูลำดับข้อ 2 |
| ด่าน M1 / 0028 | ✓ เจ้าของเลือกทาง ก 2026-12-31 (seq 1779) · ไฟล์ `0028_owner_account_guard.sql` อยู่ใน #36 · รันบน people-qa แล้ว · **ยังไม่รันบนฐานจริง** |
| ฐานจริงตอนนี้ | ตามบันทึกใน [docs/migrations.md](migrations.md) รันถึง 0025 + 0031 · 0026/0027 ยังไม่รัน · **บันทึกนี้ยังไม่ใช่ผลเช็กฐาน ต้องเช็กในวันที่รันจริง** ด้วยคำสั่งข้อ 1.2 |
| #36 ปลดล็อก /work | Draft · อัปเดตกับ main `fe26c02` แล้ว · ทดสอบบน people-qa ผ่าน |
| ตัวเลขก่อนรัน (ข้อ 1.2) | ค่าในไฟล์นี้เป็นของเก่า **ต้องตรวจใหม่ในวันที่รัน** |

| | |
|---|---|
| ฐานจริง | Supabase `yuendeaw people` (`bhvbkqcporxbfobehvns`) |
| ไฟล์ที่จะรัน | [`0026_shared_account_authority.sql`](../supabase/migrations/0026_shared_account_authority.sql) แล้วต่อด้วย [`0027_people_work_initial.sql`](../supabase/migrations/0027_people_work_initial.sql) (ใน main ตั้งแต่ `c783dbb`, PR #35) · 0031 ที่รันบนฐานจริงแล้วไม่ได้แก้ 3 ฟังก์ชันหรือ policy ที่ 0026 เขียนทับ จึงรันต่อกันได้ และแผนย้อน 5.3 ยังใช้ได้ |
| ทดสอบแล้วที่ | people-qa (`tijwqmrcbudokiyixlzz`) และ CI `full-hr-compat` (ฐานทิ้งได้) · ทุกคำสั่ง SQL ในไฟล์นี้ (ตรวจก่อน, รัน, ตรวจหลัง, ย้อน 0027, ย้อน 0026, รันซ้ำ) ทดลองบน Supabase local แบบทิ้งได้ที่มี 0001–0024 เมื่อ 2026-12-25 ได้ค่าตรงตารางทุกข้อ และย้อน 0026 แล้วนิยามฟังก์ชันกับ policy ตรงกับก่อนรันทุกตัวอักษร |
| เวลาที่ใช้โดยประมาณ | 15–20 นาที รวมตรวจก่อนและหลัง |
| ตัวเปิดหน้า `/work` | Draft PR #36 "ปลดล็อก /work บน production" + env `PEOPLE_WORK_LIVE=1` (Production) **ทำหลังข้อ 3 ผ่านเท่านั้น** |

## ลำดับที่แนะนำ (เจ้าของเป็นคนสั่งทุกขั้น)

| ลำดับ | ขั้น | สถานะ / เหตุผล |
|---|---|---|
| 1 | merge **#33** ทะเบียน migration | ✓ เสร็จแล้ว · runbook นี้อ้าง `docs/migrations.md` และคอลัมน์ `note` ของทะเบียน |
| 2 | merge **#32** ฐาน QA + seed | **ไม่บังคับก่อนรัน** · #32 เพิ่มแค่คู่มือ `docs/qa-database.md` (ตอนนี้ลิงก์ใน `docs/migrations.md` ยังเปิดไม่ได้) กับ seed ของฐาน QA ไม่มีไฟล์ไหนรันบนฐานจริง จะ merge ก่อนหรือหลังก็ได้ |
| 3 | merge **#37** (SEC-M2) | ✓ เสร็จแล้ว · ปิดทางให้บัญชีที่ถูกระงับผ่านหน้า login |
| 4 | **รัน 0028** (ด่าน 1.5 ทาง ก) บนฐานจริงก่อน 0026 | ตัดสินแล้ว ทดสอบบน people-qa แล้ว · รอเจ้าของสั่งรันบนฐานจริง |
| 5 | **รัน 0026 แล้ว 0027** บนฐานจริง ตามข้อ 1–3 ของไฟล์นี้ | ทำหลังข้อ 4 เท่านั้น |
| 6 | merge **#36** (ปลดล็อก /work) | ยังปิด `/work` อยู่จนกว่าจะตั้ง env |
| 7 | ตั้ง `PEOPLE_WORK_LIVE=1` เฉพาะ Production แล้ว redeploy (ข้อ 4) | |

#38 (ปุ่มอนุมัติ ชุด A) merge แล้ว ไม่ผูกกับลำดับนี้

## 0026 และ 0027 ทำอะไร

- **0026 (สิทธิ์บัญชี):** บัญชีที่ถูกระงับ (`app_users.is_active` ไม่ใช่ `true`) จะไม่ได้สิทธิ์ owner สิทธิ์ตามบทบาท หรือตัวตนพนักงานในฟังก์ชันของฐาน และแก้แถวของตัวเองไม่ได้
  - ฟังก์ชันที่ถูกเขียนทับมี 3 ตัว: `auth_is_owner`, `auth_has_perm`, `current_employee_id`
  - policy ที่ถูกแก้คือ `app_users_self_update`
  - สิทธิ์แก้คอลัมน์ของ `app_users` ยังเท่ากับ 0024 คือ `full_name`, `avatar_url`, `is_active`
  - ไฟล์เช็กเองว่า trigger `trg_guard_app_users_update` ของ 0024 มีอยู่ ถ้าไม่มีจะหยุดเอง
- **0027 (ตารางระบบงาน):** สร้างของใหม่ทั้งหมดที่ขึ้นต้นด้วย `work_` คือ 13 ตาราง, 27 ฟังก์ชัน และ 1 trigger บนตาราง `work_task_assignments`
  - ไม่แก้ตารางเดิม และไม่ใส่ข้อมูลตั้งต้นใด ๆ
  - ยังไม่มีใครถูก enroll เข้าระบบงาน
- ทั้งสองไฟล์ห่อด้วย `begin … commit` ถ้าบรรทัดไหนพัง จะไม่มีอะไรถูกเขียนเลย

**ผลต่อผู้ใช้วันนี้:** ถ้า `current_staff_not_active = 0` และ `owners_not_active = 0` (ข้อ 1.2) จะไม่มีใครเสียสิทธิ์ ค่าที่ตรวจตอน Stage A (ก่อน 2026-12-25) คือพนักงานปัจจุบันไม่ active 0 จาก 13 คน และระงับ 0 จาก 22 บัญชี **ค่านี้เก่าแล้ว ต้องตรวจใหม่ในวันที่รัน**

- ตั้งแต่ DATA-27 (2026-12-30) ปุ่ม "บันทึกการออกจากงาน" ตั้ง `employees.status = 'alumni'` + `app_users.is_active = false` + ระงับการเข้าระบบ ถ้าเจ้าของปิดบัญชีคนที่ออกไปแล้วก่อนวันรัน `app_users_is_active_false` จะเพิ่มขึ้น ซึ่งถูกต้อง เพราะคนเหล่านี้ไม่นับใน `current_staff_*`
- ค่าที่ต้องเป็น 0 ยังเหมือนเดิม: `owners_not_active`, `current_staff_not_active`, `app_users_is_active_null`

---

## 1. ตรวจก่อนรัน (อ่านอย่างเดียว)

### 1.1 เตรียม

1. เปิด Supabase Dashboard แล้วเลือก project **yuendeaw people** ดูให้แน่ว่ามุมซ้ายบนไม่ใช่ people-qa
2. ไปที่ Database → Backups ดูว่ามี backup ล่าสุดภายใน 24 ชม. (มีหรือไม่ขึ้นกับแพ็กเกจของ Supabase)
   - **ถ้าไม่มี backup:** รันต่อได้ เพราะ 0026/0027 ไม่แก้หรือลบข้อมูลเดิม (0026 เขียนทับแค่ 3 ฟังก์ชันกับ 1 policy, 0027 สร้างของใหม่ที่ขึ้นต้นด้วย `work_` เท่านั้น) ให้ใช้ทางสำรองนี้แทน
     - **บังคับ:** เก็บ CSV จากข้อ 1.4 ไว้ในเครื่องก่อนรัน (ใช้คืน 0026 ตามข้อ 5.3)
     - ถอน 0027 ใช้ข้อ 5.2 (ลบเฉพาะของ `work_` ที่ 0027 สร้าง)
     - ถ้าเก็บ CSV ข้อ 1.4 ไม่ได้ ให้หยุด
3. เปิด SQL Editor สร้าง snippet ใหม่ชื่อ `people-work-precheck`

### 1.2 สถานะฐาน (คำสั่งอ่านอย่างเดียว)

```sql
select json_build_object(
 'db', current_database(),
 'migrations', (select json_agg(version order by version) from supabase_migrations.schema_migrations),
 'work_tables', (select count(*) from information_schema.tables where table_schema='public' and table_name like 'work\_%'),
 'work_functions', (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'work\_%'),
 'app_users_upd_cols', (select json_agg(column_name order by column_name) from information_schema.column_privileges where table_schema='public' and table_name='app_users' and grantee='authenticated' and privilege_type='UPDATE'),
 'guard_trigger', exists(select 1 from pg_trigger where tgname='trg_guard_app_users_update' and not tgisinternal),
 'self_update_policy', (select pg_get_expr(polqual, polrelid) from pg_policy where polname='app_users_self_update'),
 'current_staff_total', (select count(*) from employees e join employment_types t on t.id=e.employment_type_id where e.status in ('active','probation','intern') and t.key in ('full_time','probation','part_time','hybrid','intern') and e.user_id is not null),
 'current_staff_not_active', (select count(*) from employees e join employment_types t on t.id=e.employment_type_id left join app_users u on u.id=e.user_id where e.status in ('active','probation','intern') and t.key in ('full_time','probation','part_time','hybrid','intern') and e.user_id is not null and u.is_active is not true),
 'current_staff_no_app_user_row', (select count(*) from employees e join employment_types t on t.id=e.employment_type_id left join app_users u on u.id=e.user_id where e.status in ('active','probation','intern') and t.key in ('full_time','probation','part_time','hybrid','intern') and e.user_id is not null and u.id is null),
 'owners_total', (select count(*) from app_users where is_owner),
 'owners_not_active', (select count(*) from app_users where is_owner and is_active is not true),
 'app_users_total', (select count(*) from app_users),
 'app_users_is_active_false', (select count(*) from app_users where is_active = false),
 'app_users_is_active_null', (select count(*) from app_users where is_active is null)
)::text as result;
```

**ผ่านเมื่อครบทุกข้อ** (ข้อไหนไม่ตรง ให้หยุดและส่งผลให้ FOGGY หรือเจ้าของดู ห้ามรันต่อ)

| ค่า | ต้องเป็น | ถ้าไม่ตรง |
|---|---|---|
| `migrations` | มี `"0024"` (ณ 2026-12-31 ควรเห็น `"0025"` และ `"0031"` ด้วย) และ **ไม่มี** `"0026"` หรือ `"0027"` · ต้องมี `"0028"` ก่อนไปข้อ 2 (ถ้ายังไม่มี ให้ทำข้อ 1.5 ก่อน) | ถ้าไม่มี 0024 ให้รัน 0024 ก่อน ถ้ามี 0026/0027 อยู่แล้วแปลว่าเคยรันแล้ว ให้ข้ามไปข้อ 3 · ถ้ามีเลขอื่นที่ไม่อยู่ใน `docs/migrations.md` ให้หยุด |
| `work_tables` | `0` | มีตาราง `work_` อยู่แล้ว ต้องหาที่มาก่อน |
| `work_functions` | `0` | เหมือนข้างบน |
| `app_users_upd_cols` | `["avatar_url","full_name","is_active"]` | สิทธิ์ไม่ตรง 0024 |
| `guard_trigger` | `true` | 0024 ไม่ครบ (0026 จะหยุดเองอยู่แล้ว) |
| `owners_total` | ≥ 1 | — |
| `owners_not_active` | `0` | **อันตราย:** ถ้ารันไป owner คนนั้นจะเสียสิทธิ์ owner ทันที · ค่า 0 ยืนยันได้แค่วันที่รัน ไม่กันการแก้ภายหลัง ดูข้อ 1.5 |
| `current_staff_not_active` | `0` | พนักงานปัจจุบันที่บัญชีไม่ active จะเข้าระบบได้แต่ไม่เห็นข้อมูล ให้ดูรายชื่อด้วยคำสั่งใน 1.3 แล้วให้เจ้าของตัดสิน |
| `app_users_is_active_null` | `0` | ค่าว่างนับเป็น "ไม่ active" หลัง 0026 |

### 1.3 ดูรายชื่อเมื่อมีบัญชีไม่ active (อ่านอย่างเดียว ใช้เมื่อข้อ 1.2 ไม่เป็น 0)

```sql
select u.email, u.is_owner, u.is_active, e.status, t.key as employment_type
from app_users u
left join employees e on e.user_id = u.id
left join employment_types t on t.id = e.employment_type_id
where u.is_active is not true
order by u.is_owner desc, e.status;
```

ผลนี้มีอีเมลจริง ห้ามแปะในแชตกลุ่ม ให้ดูบนจอแล้วรายงานเป็นจำนวนเท่านั้น

### 1.4 เก็บนิยามเดิมไว้ใช้ย้อนกลับ (อ่านอย่างเดียว)

ให้รันแล้ว **กด Download CSV** เก็บไว้ในเครื่องก่อนรันจริง (ก่อนรัน 0028 ในข้อ 1.5) ใช้ในข้อ 5.3 และ 5.4 · แถว `guard_app_users_update` คือนิยามตัวกันเดิมก่อน 0028

```sql
select 'function' as kind, p.proname as name, pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('auth_is_owner','auth_has_perm','current_employee_id','guard_app_users_update')
union all
select 'policy', polname,
  'using: ' || coalesce(pg_get_expr(polqual, polrelid),'') || E'\nwith check: ' || coalesce(pg_get_expr(polwithcheck, polrelid),'')
from pg_policy where polname = 'app_users_self_update';
```

### 1.5 ด่านตัดสิน M1 (ต้องผ่านก่อนข้อ 2)

**M1 (จากผลตรวจ SNOW PPL-06):** trigger ของ 0024 กันแค่การแก้แถวของตัวเอง HR ที่มีสิทธิ์ `people:edit` จึงตั้ง `is_active = false` ให้บัญชี owner ตรงที่ฐานได้

- **มีผลแล้ววันนี้ที่ชั้นแอป (ไม่ต้องรอ 0026):** ตั้งแต่ `lib/auth.ts:28` ขึ้นเว็บ บัญชีที่ `is_active` ไม่ใช่ `true` เข้าแอปไม่ได้ รวมถึง owner ด้วย ถ้าบัญชี owner ถูกตั้งเป็น false เจ้าของจะถูกล็อกนอกแอปทันที และต้องแก้คืนใน SQL Editor ของ Supabase
- **หลัง 0026 เพิ่มชั้นฐาน:** owner คนนั้นจะเสียสิทธิ์ owner ใน SQL ด้วย (RLS และฟังก์ชันสิทธิ์)
- ค่า `owners_not_active = 0` ในข้อ 1.2 ยืนยันได้แค่วันที่รัน ไม่ได้กันการแก้ภายหลัง · ข้อ 5.3 (ถอน 0026) ไม่ได้แก้กรณีนี้ เพราะชั้นแอปยังกันอยู่

**สถานะ 2026-12-31: ตัดสินแล้ว ทาง ก** (เจ้าของอนุมัติในห้อง seq 1779 ให้ทำ 0028 บนฐาน QA ก่อน) · ไฟล์ [`0028_owner_account_guard.sql`](../supabase/migrations/0028_owner_account_guard.sql) รันบน people-qa แล้ว ผลทดสอบ: HR ปิดบัญชี owner ถูกปฏิเสธ (42501) · HR ยังปิด/เปิดบัญชีพนักงานทั่วไปได้ · owner ยังปิดบัญชีคนอื่นได้ · CI `full-hr-compat` ตรวจซ้ำบนฐานทิ้งได้ · **ยังไม่รันบนฐานจริง**

ห้ามไปข้อ 2 จนกว่าเจ้าของ (พี่แก๊ป) ตัดสินแล้ว**อย่างใดอย่างหนึ่ง**:

- [x] **ทาง ก (เลือกแล้ว):** รัน migration **0028** ที่แก้ trigger ให้คนที่ไม่ใช่ owner แก้ `is_active` ของบัญชี owner ไม่ได้ (`is_owner` ถูกกันอยู่แล้วตั้งแต่ 0024) · ทดสอบบน people-qa แล้ว · บนฐานจริงให้รัน**ก่อน** 0026 ตามขั้นข้างล่าง
- [ ] **ทาง ข:** เจ้าของรับความเสี่ยงเป็นลายลักษณ์อักษร (ข้อความในห้องหรือคอมเมนต์ใน PR ที่ระบุว่า "รับความเสี่ยง M1 รัน 0026 โดยยังไม่มี 0028") พร้อมลิงก์ข้อความนั้นในบันทึกการรัน

**รัน 0028 บนฐานจริง (เมื่อเจ้าของสั่งในรอบนั้น):**

1. เปิดไฟล์ [`0028_owner_account_guard.sql`](https://github.com/yuendeaw-sudo/yuendeaw-people/blob/4445912909842b04d09d9b5a1220f93970c76aec/supabase/migrations/0028_owner_account_guard.sql) แล้วกด **Raw** คัดลอกทั้งไฟล์ (ลิงก์ถาวรของ commit `4445912` เพราะไฟล์นี้ยังไม่อยู่บน main จนกว่า #36 จะ merge · บรรทัดแรก `-- ===` บรรทัดท้าย `commit;`)
2. SQL Editor → snippet ใหม่ → วาง → ตรวจว่าบรรทัดท้ายเป็น `commit;` → **Run** ต้องขึ้น `Success. No rows returned` (ไฟล์รันซ้ำได้ ไม่แตะข้อมูล)
3. บันทึกทะเบียน
   ```sql
   insert into supabase_migrations.schema_migrations (version, name, note)
   values ('0028','owner_account_guard','PR #36 M1')
   on conflict (version) do nothing;
   ```
4. ตรวจว่า `owners_not_active` ยังเป็น `0` และรันคำสั่ง **ตัวกัน 0028** ในข้อ 3.1 (ได้ `true` ครบ) แล้วจึงไปข้อ 2

---

## 2. รัน (เขียนฐานจริง ต้องได้รับอนุมัติก่อน)

> ก่อนเริ่ม: รัน 0028 ตามด่าน 1.5 แล้ว (ทะเบียนมี `"0028"`) และข้อ 1.2 ผ่านครบ

1. เปิดไฟล์ [`0026_shared_account_authority.sql`](https://github.com/yuendeaw-sudo/yuendeaw-people/blob/main/supabase/migrations/0026_shared_account_authority.sql) บน GitHub แล้วกด **Raw** คัดลอกทั้งไฟล์
2. SQL Editor → snippet ใหม่ → วาง → ตรวจว่าบรรทัดแรกเป็น `-- Shared account authority` และบรรทัดท้ายเป็น `commit;` → **Run**
   - ต้องขึ้น `Success. No rows returned`
   - ถ้าขึ้น error ไม่มีอะไรถูกเขียน (อยู่ใน transaction) ให้หยุด จดข้อความ error แล้วไม่ต้องรัน 0027
3. **บันทึกแถว 0026 ลงทะเบียนทันที** (ไม่รอ 0027 เพื่อไม่ให้ 0026 รันแล้วแต่ไม่ถูกบันทึก ถ้า 0027 พัง)
   ```sql
   insert into supabase_migrations.schema_migrations (version, name, note)
   values ('0026','shared_account_authority','PR #35')
   on conflict (version) do nothing;
   ```
4. ทำแบบเดียวกับข้อ 2 กับ [`0027_people_work_initial.sql`](https://github.com/yuendeaw-sudo/yuendeaw-people/blob/main/supabase/migrations/0027_people_work_initial.sql) (ยาวประมาณ 950 บรรทัด บรรทัดแรก `-- People Work initial schema` บรรทัดท้าย `commit;`)
   > **0027 รันซ้ำไม่ได้** (`create table` / `create function` ไม่มี `if not exists`) แต่ทั้งไฟล์อยู่ใน `begin` … `commit` เดียว ถ้าเผลอรันซ้ำ จะขึ้น error เช่น `relation "work_principals" already exists` แล้วย้อนทั้งหมด **ไม่มีอะไรถูกเขียนเพิ่มและไม่มีผลข้างเคียง** ไม่ต้องย้อนอะไร ให้ไปหัวข้อ 3 (ตรวจหลังรัน) ต่อได้เลย ส่วน 0026 รันซ้ำได้ (`create or replace`)
5. **บันทึกแถว 0027** หลัง 0027 ขึ้น `Success` เท่านั้น
   ```sql
   insert into supabase_migrations.schema_migrations (version, name, note)
   values ('0027','people_work_initial','PR #35')
   on conflict (version) do nothing;
   ```
   ถ้า 0027 error ไม่ต้องบันทึก 0027 (แถว 0026 ที่บันทึกในข้อ 3 ถูกต้องแล้ว) ให้หยุดและรายงาน

> ห้ามใช้ `supabase db push` หรือ `supabase migration up` กับฐานจริง เพราะทะเบียนบนฐานจริงไม่ได้บันทึก 0012/0025 แบบ CLI และอาจรันไฟล์อื่นซ้ำ

---

## 3. ตรวจหลังรัน

### 3.1 ฐาน (อ่านอย่างเดียว)

```sql
select json_build_object(
 'migrations_26_27', (select json_agg(version order by version) from supabase_migrations.schema_migrations where version in ('0026','0027')),
 'work_tables', (select count(*) from information_schema.tables where table_schema='public' and table_name like 'work\_%'),
 'work_tables_rls_off', (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname like 'work\_%' and not c.relrowsecurity),
 'work_functions', (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'work\_%'),
 'work_anon_table_privs', (select count(*) from information_schema.table_privileges where table_schema='public' and table_name like 'work\_%' and grantee in ('anon','PUBLIC')),
 'work_authenticated_write_privs', (select count(*) from information_schema.table_privileges where table_schema='public' and table_name like 'work\_%' and grantee='authenticated' and privilege_type<>'SELECT'),
 'work_rows', (select coalesce(sum(n_live_tup),0) from pg_stat_user_tables where schemaname='public' and relname like 'work\_%'),
 'auth_is_owner_checks_active', (select pg_get_functiondef('public.auth_is_owner()'::regprocedure) like '%is_active is true%'),
 'auth_has_perm_checks_active', (select pg_get_functiondef('public.auth_has_perm(text,text)'::regprocedure) like '%is_active is true%'),
 'current_employee_checks_active', (select pg_get_functiondef('public.current_employee_id()'::regprocedure) like '%is_active is true%'),
 'self_update_policy', (select pg_get_expr(polqual, polrelid) from pg_policy where polname='app_users_self_update'),
 'app_users_upd_cols', (select json_agg(column_name order by column_name) from information_schema.column_privileges where table_schema='public' and table_name='app_users' and grantee='authenticated' and privilege_type='UPDATE'),
 'guard_trigger', exists(select 1 from pg_trigger where tgname='trg_guard_app_users_update' and not tgisinternal),
 'owners_total', (select count(*) from app_users where is_owner),
 'owners_not_active', (select count(*) from app_users where is_owner and is_active is not true)
)::text as result;
```

| ค่า | ต้องเป็น |
|---|---|
| `migrations_26_27` | `["0026","0027"]` |
| `owners_total` | ≥ 1 และเท่ากับค่าในข้อ 1.2 |
| `owners_not_active` | `0` **ถ้าไม่ใช่ 0: ขั้นแรกให้เจ้าของตั้ง `is_active = true` คืนให้บัญชี owner นั้นใน SQL Editor** (ดูรายชื่อในข้อ 1.3 ก่อนว่าเป็นบัญชีที่ควรใช้งานจริง แล้วแก้ทีละบัญชี: `update app_users set is_active = true where is_owner and email = '<อีเมลบัญชีนั้น>';` ไม่แก้ทั้งตารางรวดเดียว) แล้วรันข้อ 3.1 ใหม่ ถ้ายังมีปัญหาค่อยพิจารณาข้อ 5.3 · ข้อ 5.3 อย่างเดียวไม่ช่วย เพราะชั้นแอป (`lib/auth.ts:28`) ก็กันบัญชีที่ไม่ active อยู่แล้ว |
| `work_tables` | `13` |
| `work_tables_rls_off` | `0` |
| `work_functions` | `27` |
| `work_anon_table_privs` | `0` |
| `work_authenticated_write_privs` | `0` (เขียนผ่านฟังก์ชันเท่านั้น) |
| `work_rows` | `0` (ค่าโดยประมาณจากสถิติ) |
| `*_checks_active` ทั้ง 3 ตัว | `true` |
| `self_update_policy` | มีคำว่า `is_active IS TRUE` |
| `app_users_upd_cols` | `["avatar_url","full_name","is_active"]` (เท่าเดิม) |
| `guard_trigger` | `true` |

**ตัวกัน 0028 (อ่านอย่างเดียว ใช้หลังรัน 0028 ในข้อ 1.5 และรันซ้ำหลัง 0026/0027)**

```sql
select json_build_object(
 'guard_owner_rule', (select pg_get_functiondef('public.guard_app_users_update()'::regprocedure) like '%only an owner can change is_active on an owner account%'),
 'guard_base_rules', (select pg_get_functiondef('public.guard_app_users_update()'::regprocedure) like '%id, email and is_owner cannot be changed%'
                     and pg_get_functiondef('public.guard_app_users_update()'::regprocedure) like '%cannot be changed on your own account%'),
 'guard_trigger_uses_fn', exists(select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                                 where t.tgname = 'trg_guard_app_users_update' and not t.tgisinternal
                                   and p.proname = 'guard_app_users_update'),
 'migration_0028', exists(select 1 from supabase_migrations.schema_migrations where version = '0028')
)::text as result;
```

| ค่า | ต้องเป็น |
|---|---|
| `guard_owner_rule` | `true` (ถ้า `false` แปลว่า 0028 ยังไม่มีผล ให้หยุดและรายงาน ห้ามไปข้อ 2) |
| `guard_base_rules` | `true` (กฎเดิมของ 0024 ยังอยู่) |
| `guard_trigger_uses_fn` | `true` |
| `migration_0028` | `true` |

### 3.2 เว็บจริง (ยังไม่เปิด /work)

| ทดสอบ | วิธี | ผลที่ต้องได้ |
|---|---|---|
| owner | เข้า https://people.yuendeaw.com/dashboard ด้วยบัญชีเจ้าของ | เห็นแดชบอร์ดและเมนูครบเหมือนเดิม |
| พนักงาน 1 คน | ขอให้พนักงานปัจจุบัน 1 คนเข้า /dashboard และหน้าวันลาของตัวเอง | เห็นข้อมูลตัวเองเหมือนเดิม |
| HR | คนที่มีสิทธิ์ people:edit เปิดหน้าพนักงาน | แก้ได้เหมือนเดิม |
| /work | เปิด https://people.yuendeaw.com/work | ยังเป็น 404 (ถูกต้อง เพราะยังไม่ได้ปลดล็อก) |

ถ้าข้อไหนไม่ผ่าน ให้ไปข้อ 5 ทันที

### 3.3 บันทึกผล

แก้ [docs/migrations.md](migrations.md) โดยเปลี่ยนช่อง Production ของ 0026/0027 จาก `—` เป็น `✓ (วันที่)` ใน PR เล็ก ๆ

---

## 4. เปิด /work บนเว็บจริง (หลังข้อ 3 ผ่าน และเจ้าของอนุมัติ)

1. Merge Draft PR #36 "ปลดล็อก /work บน production" (ตอนนี้ยังปิด `/work` อยู่ เพราะ env ยังไม่ตั้ง) · ก่อน merge ให้อัปเดตกับ main อีกครั้งถ้า main เปลี่ยน และ CI ต้องเขียว
2. **เช็ก URL ฐานบน Production ให้ตรงตัว:** Vercel → yuendeaw-people → Settings → Environment Variables → เปิดค่า `NEXT_PUBLIC_SUPABASE_URL` ของ Production ต้องเป็น `https://bhvbkqcporxbfobehvns.supabase.co` ทุกตัวอักษร
   - ไม่มี `/` ท้าย ไม่มีช่องว่างหน้าหรือหลัง และเป็น `https://`
   - ถ้าไม่ตรง `/work` จะยังเป็น 404 แม้ตั้ง flag แล้ว (ปลอดภัย แต่ทำให้งง) ให้แก้ค่าให้ตรงก่อน แล้ว redeploy ในข้อ 4
   - **เช็ก `VERCEL_ENV` ด้วย:** ตัวกันเปิด /work เฉพาะเมื่อ `VERCEL_ENV` เป็น `production` · Vercel → yuendeaw-people → Settings → Environment Variables ต้องติ๊ก "Automatically expose System Environment Variables" ไว้ ถ้าปิดอยู่ `/work` จะเป็น 404 ตลอด (ปลอดภัย แต่ทำให้งง) · ห้ามเพิ่ม `VERCEL_ENV` เองเป็นค่าธรรมดา
3. Vercel → yuendeaw-people → Settings → Environment Variables → Add
   - Key `PEOPLE_WORK_LIVE` ค่า `1`
   - Environment เลือก **Production เท่านั้น**
   - ค่าต้องเป็น `1` ตรงตัว (ไม่ใช่ `true` และไม่มีช่องว่าง)
4. Redeploy production (ปุ่ม Redeploy ของ Vercel ต้องยืนยัน 2FA เจ้าของเป็นคนกด)
5. ทดสอบ
   - owner เปิด https://people.yuendeaw.com/work ต้องเห็นหน้า "งาน" และเมนู "งาน"
   - owner เปิด /work/settings สร้างโปรเจกต์แรก แล้ว enroll พนักงาน
   - พนักงานที่ยังไม่ถูก enroll ต้องไม่เห็นข้อมูลโปรเจกต์ของคนอื่น
   - พนักงานที่ไม่ใช่ PM เห็นแค่ "งานฉัน" ไม่เห็นแท็บ ทีม/คิว แม้พิมพ์ `?view=queue` เอง
   - บัญชีที่บันทึกออกจากงานแล้วเปิด /work ต้องถูกส่งไปหน้า login
   - `/traffic-board` บน production ยังเป็น 404 (ไม่ได้เปิดใน PR นี้)
   - ชุดทดสอบเดียวกันนี้ผ่านบน people-qa แล้วเมื่อ 2026-12-31 (WORK-PREP-1)

---

## 5. แผนย้อนกลับ

เลือกระดับเบาที่สุดที่แก้ปัญหาได้

### 5.1 ปิดหน้า /work (ไม่แตะฐาน ใช้เวลา 2 นาที)

ลบ env `PEOPLE_WORK_LIVE` ใน Production แล้ว Redeploy หน้า `/work` และเมนู "งาน" จะหายและกลับเป็น 404 ข้อมูลในตาราง `work_` ยังอยู่ครบ

### 5.2 ถอน 0027 (เขียนฐานจริง ลบตาราง `work_` ทั้งหมด)

ใช้เมื่อ 0027 ทำให้ระบบอื่นพัง ซึ่งไม่ควรเกิด เพราะไม่ได้แตะตารางเดิม ถ้ามีข้อมูลงานแล้ว ให้ export CSV ของทุกตาราง `work_` ก่อน

```sql
begin;
-- หยุดถ้าตาราง work_ ใดมีข้อมูล (ลบบล็อกนี้ได้เฉพาะเมื่อ export แล้วและเจ้าของอนุมัติ)
do $$ declare r record; has_rows boolean; begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relkind='r' and c.relname like 'work\_%' loop
    execute format('select exists (select 1 from public.%I)', r.relname) into has_rows;
    if has_rows then
      raise exception 'table % contains data: export and get owner approval first', r.relname;
    end if;
  end loop;
end $$;
do $$ declare r record; begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname like 'work\_%' loop
    execute format('drop function if exists %s cascade', r.sig);
  end loop;
  for r in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
           where n.nspname='public' and c.relkind='r' and c.relname like 'work\_%' loop
    execute format('drop table if exists public.%I cascade', r.relname);
  end loop;
end $$;
delete from supabase_migrations.schema_migrations where version = '0027';
notify pgrst, 'reload schema';
commit;
```

ก่อนใช้ ต้องแน่ใจว่าข้อ 1.2 เคยได้ `work_tables = 0` และ `work_functions = 0` ก่อนรัน 0027 จึงจะลบได้เฉพาะของที่ 0027 สร้าง ต้องทำข้อ 5.1 ก่อนเสมอ

### 5.3 ถอน 0026 (เขียนฐานจริง คืนสิทธิ์แบบเดิม)

ใช้เมื่อหลังรัน 0026 มีคนที่ควรมีสิทธิ์เข้าไม่ได้

- ทางที่ดีที่สุด: ใช้ CSV จากข้อ 1.4 โดยรัน `definition` ของแต่ละฟังก์ชันตามที่บันทึกไว้ แล้วใช้ `alter policy` ด้วยข้อความ using/with check เดิม
- ถ้าไม่มี CSV (ไม่ควรเกิด เพราะข้อ 1.1 บังคับเก็บ CSV เมื่อไม่มี backup): ใช้ค่าเดิมจาก `0002_rls.sql` ด้านล่าง ซึ่งตรงกับสถานะหลัง 0024 เพราะ 0024 ไม่ได้แก้ 3 ฟังก์ชันและ policy นี้

```sql
begin;
create or replace function public.current_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.employees where user_id = auth.uid() limit 1;
$$;
create or replace function public.auth_is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from public.app_users where id = auth.uid()), false);
$$;
create or replace function public.auth_has_perm(_module text, _action text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select is_owner from public.app_users where id = auth.uid()), false) then true
    when exists (
      select 1 from public.permission_overrides po
      join public.employees e on e.id = po.employee_id
      where e.user_id = auth.uid() and po.module = _module and po.action = _action and po.allow = false
    ) then false
    when exists (
      select 1 from public.permission_overrides po
      join public.employees e on e.id = po.employee_id
      where e.user_id = auth.uid() and po.module = _module and po.action = _action and po.allow = true
    ) then true
    else exists (
      select 1 from public.employee_roles er
      join public.employees e on e.id = er.employee_id
      join public.role_permissions rp on rp.role_id = er.role_id
      join public.permissions p on p.id = rp.permission_id
      where e.user_id = auth.uid() and p.module = _module and p.action = _action
    )
  end;
$$;
alter policy app_users_self_update on public.app_users
  using (id = auth.uid() or public.auth_has_perm('people','edit'))
  with check (id = auth.uid() or public.auth_has_perm('people','edit'));
delete from supabase_migrations.schema_migrations where version = '0026';
notify pgrst, 'reload schema';
commit;
```

สิทธิ์คอลัมน์ของ `app_users` และ trigger ของ 0024 ไม่ต้องคืน เพราะ 0026 ไม่ได้เปลี่ยน

### 5.4 ถอน 0028 (เขียนฐานจริง คืนตัวกันแบบ 0024)

ใช้เมื่อหลังรัน 0028 คนที่ควรปิด/เปิดบัญชีพนักงานทั่วไปได้ทำไม่ได้ หรือการแก้ `app_users` ขึ้น error ที่ไม่ควรเกิด · **ถอนแล้วช่อง M1 กลับมาเปิด** (HR ที่มี `people:edit` ปิดบัญชี owner ได้อีก) จึงต้องได้เจ้าของอนุมัติก่อน และถ้ารัน 0026 แล้ว ควรถอน 0026 (ข้อ 5.3) ด้วย หรือบันทึกว่าเจ้าของรับความเสี่ยง (ทาง ข ในข้อ 1.5)

- ทางที่ดีที่สุด: ใช้แถว `guard_app_users_update` ใน CSV จากข้อ 1.4
  - **ใช้ได้เฉพาะ CSV ที่เก็บก่อนรัน 0028** ถ้าเก็บหลังรัน CSV จะมีตัวกันแบบ 0028 อยู่แล้ว (ช่อง `definition` มีคำว่า `only an owner can change is_active`) ห้ามใช้ ให้ใช้ทางสำรองข้อถัดไปแทน
  - ช่อง `definition` เป็นคำสั่ง `CREATE OR REPLACE FUNCTION` ที่ลงท้ายด้วย `$function$` ไม่มี `;` ให้วางในบล็อกนี้แล้วเติม `;` ท้ายเอง

```sql
begin;
-- วางข้อความในช่อง definition ของแถว guard_app_users_update จาก CSV ตรงนี้ แล้วเติม ; ท้าย
delete from supabase_migrations.schema_migrations where version = '0028';
notify pgrst, 'reload schema';
commit;
```

- ทางสำรอง (ไม่มี CSV ที่เก็บก่อนรัน 0028): ใช้ค่าเดิมจาก `0024_security_owner_flag_leave_guard.sql` ด้านล่าง · 0028 แทนที่ตัวฟังก์ชันนี้ และลบแล้วสร้าง trigger `trg_guard_app_users_update` ใหม่ด้วยนิยามเดียวกับ 0024 (ผลเหมือนเดิม) ไม่ได้แก้สิทธิ์ policy หรือข้อมูล

```sql
begin;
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
delete from supabase_migrations.schema_migrations where version = '0028';
notify pgrst, 'reload schema';
commit;
```

ไม่ต้องสร้าง trigger ใหม่: trigger `trg_guard_app_users_update` ที่ 0028 สร้างไว้ใช้นิยามเดียวกับ 0024 และชี้ฟังก์ชันชื่อเดิม

**ตรวจหลังถอน 0028 (อ่านอย่างเดียว)**

```sql
select json_build_object(
 'guard_trigger', exists(select 1 from pg_trigger where tgname='trg_guard_app_users_update' and not tgisinternal),
 'owner_rule_gone', (select pg_get_functiondef('public.guard_app_users_update()'::regprocedure) not like '%only an owner can change is_active%'),
 'base_rules_kept', (select pg_get_functiondef('public.guard_app_users_update()'::regprocedure) like '%id, email and is_owner cannot be changed%'
                    and pg_get_functiondef('public.guard_app_users_update()'::regprocedure) like '%cannot be changed on your own account%'),
 'migration_0028', exists(select 1 from supabase_migrations.schema_migrations where version='0028'),
 'owners_not_active', (select count(*) from app_users where is_owner and is_active is not true)
)::text as result;
```

| ค่า | ต้องเป็น |
|---|---|
| `guard_trigger` | `true` |
| `owner_rule_gone` | `true` |
| `base_rules_kept` | `true` |
| `migration_0028` | `false` |
| `owners_not_active` | `0` |

จากนั้นให้ HR ปิดแล้วเปิดบัญชีพนักงานทดสอบ 1 บัญชีบนหน้าพนักงาน ต้องทำได้เหมือนก่อนรัน 0028

หลังย้อนกลับ ให้รันคำสั่งข้อ 1.2 อีกครั้ง แล้วทำข้อ 3.2 ซ้ำ จากนั้นรายงานในห้องว่าย้อนระดับไหน และเพราะอะไร

## 6. ประเภทโปรเจกต์ 0036 และ 0037

- **0036** (WORK-TYPES-1) รันบนฐานจริงแล้ว 2027-01-01 เป็นการเพิ่มอย่างเดียว
- **0037** (WORK-TYPES-2) รันบนฐานจริงแล้ว 2027-01-01 ก่อน merge #80 · แทนที่ 2 ฟังก์ชันของ 0036 และเพิ่มคอลัมน์ `work_project_templates.settings_defaults` ไม่แตะแถวโปรเจกต์หรืองาน
  - ลำดับ: รัน 0037 บนฐานจริง **ก่อน** merge โค้ดของ PR นี้ ถ้ารันหลัง หน้าสร้างโปรเจกต์จะถอยเป็นแบบใส่ชื่ออย่างเดียวจนกว่าจะรัน (ไม่พัง แต่ไม่มีการ์ดประเภท)
  - ตรวจหลังรัน: `select settings_defaults from public.work_project_templates where key='program'` ต้องได้ 30 / 4 / 10:00 / 60 และข้อ 3.1 ยังต้องได้ `work_tables_rls_off = 0`
  - ตรวจสิทธิ์ฟังก์ชันด้วย: anon เรียก `work_create_typed_project` และ `work_clean_project_settings` ไม่ได้ · authenticated เรียกได้เฉพาะ `work_create_typed_project` · authenticated แก้ `work_project_templates` ไม่ได้
  - แก้ค่าตั้งต้นภายหลัง: ไม่มีหน้าจอแก้ ต้องรัน `update public.work_project_templates set settings_defaults = ...` บนฐานจริงที่ได้อนุมัติ และตรวจให้ผ่าน `work_clean_project_settings` ก่อน ถ้าค่าผิด การ์ดประเภททั้งหมดจะหายจากหน้าสร้างโปรเจกต์
- **ถอน**
  1. ถอน 0037 ก่อนเสมอ: `supabase/rollback/0037_work_project_type_fixes_down.sql` ฟังก์ชันกลับเป็นแบบ 0036 และคอลัมน์ค่าตั้งต้นหาย โปรเจกต์ยังอยู่ครบ
  2. ถ้าต้องถอน 0036 ต่อ: `supabase/rollback/0036_work_project_types_down.sql` โปรเจกต์และงานยังอยู่ แต่**ข้อมูลว่าโปรเจกต์เป็นประเภทไหน หมวดคอนเทนต์ และชื่อเฟสของแต่ละงานจะหายถาวร** (บันทึกตอนสร้างงานเหลือแค่รหัสแม่แบบกับลำดับขั้น) ถ้าต้องเก็บไว้ ให้ export ตาราง `work_project_profiles`, `work_project_categories` และ `work_project_task_steps` เป็น CSV ก่อน
