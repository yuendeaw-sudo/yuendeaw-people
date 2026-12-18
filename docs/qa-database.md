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

ทุกบัญชีใช้รหัสผ่านเดียวกัน ไม่เก็บใน repo — ขอจากทีมที่ดูแล หรือตั้งใหม่เองที่ Supabase (people-qa) → Authentication → Users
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

รันจากเครื่อง (ต้องมีรหัสผ่านฐาน QA; รีเซ็ตได้ที่ Supabase → Database → Settings):

```bash
psql "host=aws-1-ap-southeast-1.pooler.supabase.com port=5432 dbname=postgres \
  user=postgres.tijwqmrcbudokiyixlzz sslmode=require" -v ON_ERROR_STOP=1 -1 -f supabase/migrations/00XX_name.sql
```

## สร้าง QA ใหม่ทั้งชุด

1. รัน `supabase/migrations/*.sql` เรียงตามเลข
2. สร้างผู้ใช้ทดสอบ 6 บัญชีข้างบนผ่าน Supabase Auth (Admin API หรือหน้า Authentication → Add user, ติ๊ก auto confirm)
3. รัน `supabase/qa/seed.sql` (รันซ้ำได้ ไม่สร้างข้อมูลซ้ำ)

## ความต่างที่พบระหว่างฐานจริงกับไฟล์ migration (18 ธ.ค. 2026)

- ฐานจริงมี storage bucket ที่สร้างด้วยมือ 4 ตัว: `applicant-videos`, `avatars`, `employee-docs`, `leave-evidence`
  (seed.sql สร้างให้ QA แล้ว ควรย้ายเข้า migration ในงานจัดระเบียบ migration)
- ฐานจริง **ไม่มี** trigger `trg_gen_employee_code` และฟังก์ชัน `gen_employee_code` จาก `0012_employee_code.sql`
  (มีแค่คอลัมน์ `employee_code`) แปลว่าพนักงานใหม่บนเว็บจริงที่ไม่ได้กรอกรหัสเอง จะไม่ได้รหัส YD-/TR- อัตโนมัติ — ฐาน QA มี trigger นี้ตามไฟล์
