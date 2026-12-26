# ฐานข้อมูล QA (people-qa)

ฐานทดสอบแยกจากของจริง ใช้กับ **Vercel Preview** ทุกสาขา เพื่อให้ลองฟีเจอร์ใหม่ได้โดยไม่แตะข้อมูลพนักงานจริง

| | Production | QA |
|---|---|---|
| Supabase project | `yuendeaw people` (`bhvbkqcporxbfobehvns`) | `people-qa` (`tijwqmrcbudokiyixlzz`) |
| Org | Yuendeaw Free | yuendeaw-sudo's Org (Pro, Micro ≈ $10/เดือน) |
| Region | ap-southeast-1 | ap-southeast-1 |
| ใช้กับ | people.yuendeaw.com (Production) | ทุก Preview deployment |
| ข้อมูล | พนักงานจริง | ข้อมูลปลอมจาก `supabase/qa/seed.sql` เท่านั้น |

## Vercel env

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
ตั้งแยกเป็น 2 ชุด: ชุด Production ชี้ฐานจริง, ชุด Preview ชี้ people-qa
ตัวแปรอื่น (Resend, Google SA, Anthropic ฯลฯ) ยังใช้ร่วมกันทั้งสองสภาพแวดล้อม

> Preview ที่ build ก่อนเปลี่ยน env ยังชี้ฐานจริงอยู่ ต้อง build ใหม่ถึงจะย้ายมา QA

## บัญชีทดสอบ (ข้อมูลปลอม)

รหัสผ่านไม่เก็บใน repo, PR, บอร์ด หรือแชต — เก็บใน OpenBot Vault เป็น login ของโดเมน Preview (ถ้ายังไม่มี ให้เจ้าของเพิ่มที่ Server settings > Vault หรือสั่ง FOGGY ในแชตหลัก) ตั้งใหม่ได้ที่ Supabase (people-qa) → Authentication → Users
ล็อกอินด้วยอีเมล + รหัสผ่านที่หน้า `/login` ของ Preview

| อีเมล | บทบาท | หัวหน้า |
|---|---|---|
| `qa-owner@example.com` | owner (is_owner) | — |
| `qa-hr@example.com` | hr_admin | — |
| `qa-lead@example.com` | manager + employee | — |
| `qa-staff@example.com` | employee | qa-lead |
| `qa-staff2@example.com` | employee (probation) | qa-lead |
| `qa-intern@example.com` | intern | qa-lead |

ข้อมูลตั้งต้น: ยอดวันลาปี 2026–2027, ใบลา 3 รายการ (รออนุมัติ 2, อนุมัติแล้ว 1), คำขอ OT รอตรวจ 1 รายการ

## ลำดับการใช้ migration ใหม่

1. เขียนไฟล์ใน `supabase/migrations/` (เลขไม่ชนกับ PR อื่นที่เปิดอยู่)
2. รันบน **people-qa** ก่อน แล้วทดสอบผ่าน Preview
3. merge PR แล้วค่อยรันบน Production
4. บันทึกใน PR ว่ารันที่ฐานไหนแล้ว

### 0026 / 0027 (People Work) — QA เท่านั้นจนกว่าเจ้าของอนุมัติ

| ไฟล์ | people-qa | Production | หมายเหตุ |
|---|---|---|---|
| `0026_shared_account_authority.sql` | รันแล้ว | **ยังไม่รัน** | รันซ้ำได้ (`create or replace`) บัญชีที่ `is_active` ไม่ใช่ true ไม่ได้สิทธิ์ใน SQL helper |
| `0027_people_work_initial.sql` | รันแล้ว | **ยังไม่รัน** | **รันซ้ำไม่ได้** (`create table` ไม่มี `if not exists`) แต่ทั้งไฟล์อยู่ใน `begin`/`commit` เดียว ถ้ารันซ้ำจะ error แล้วย้อนทั้งหมด ไม่มีผลข้างเคียง |

- ลำดับ: 0024 → 0025 → 0026 → 0027 แล้วค่อยรัน `supabase/qa/people-work-seed.sql` (ข้อมูลงานปลอม)
- ขั้นตอนรันฐานจริง ตรวจก่อน/หลัง และย้อนกลับ อยู่ใน `docs/people-work-production-runbook.md` (PR #36) ห้ามรันจนกว่าเจ้าของสั่ง
- เลข migration ถัดไปที่ว่าง: **0028**

รันจากเครื่อง (ต้องมีรหัสผ่านฐาน QA; รีเซ็ตได้ที่ Supabase → Database → Settings):

```bash
psql "host=aws-1-ap-southeast-1.pooler.supabase.com port=5432 dbname=postgres \
  user=postgres.tijwqmrcbudokiyixlzz sslmode=require" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/00XX_name.sql
```

## สร้าง QA ใหม่ทั้งชุด

1. รัน `supabase/migrations/*.sql` เรียงตามเลข
2. สร้างผู้ใช้ทดสอบ 6 บัญชีข้างบนผ่าน Supabase Auth (Admin API หรือหน้า Authentication → Add user, ติ๊ก auto confirm)
3. รัน `supabase/qa/seed.sql` (รันซ้ำได้ ไม่สร้างข้อมูลซ้ำ; มีตัวกัน: ถ้าเจอบัญชีที่ไม่ใช่ `@example.com` หรือผู้ใช้เกิน 10 คน จะหยุดทันทีโดยไม่เขียนอะไร)
4. ถ้าจะทดสอบหน้างาน (People Work): รัน 0026 + 0027 แล้ว `supabase/qa/people-work-seed.sql`

## ความต่างที่เคยพบระหว่างฐานจริงกับไฟล์ migration

แก้แล้ว 19 ธ.ค. 2026 (PR #33): bucket 4 ตัวย้ายเข้า `0025_storage_buckets.sql` และรัน 0012 (รหัสพนักงานอัตโนมัติ) ที่ฐานจริงแล้ว
สถานะล่าสุดของทุกไฟล์ในแต่ละฐานดูที่ [migrations.md](migrations.md)
