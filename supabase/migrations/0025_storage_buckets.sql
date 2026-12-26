-- ============================================================================
-- YuenDeaw People OS — 0025 storage buckets ที่แอปใช้ แต่ไม่เคยอยู่ใน migration
-- ----------------------------------------------------------------------------
-- 4 bucket นี้ถูกสร้างด้วยมือที่ Supabase Dashboard ของฐานจริงมาก่อน
-- ไฟล์นี้บันทึกค่าเดียวกับฐานจริง (ตรวจ 2026-12-19) เพื่อให้ฐานใหม่/ฐานทดสอบได้ครบ
-- on conflict do nothing → ฐานที่มีอยู่แล้วไม่ถูกแก้ค่าใด ๆ (รันซ้ำได้)
-- applicant-photos สร้างใน 0021 แล้ว ไม่ต้องใส่ที่นี่
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('applicant-videos', 'applicant-videos', false, 41943040, array['video/webm','video/mp4']),
  ('avatars',          'avatars',          true,  5242880,  array['image/png','image/jpeg','image/webp']),
  ('employee-docs',    'employee-docs',    false, 20971520, null),
  ('leave-evidence',   'leave-evidence',   false, 10485760, array['image/png','image/jpeg','image/webp','application/pdf'])
on conflict (id) do nothing;
