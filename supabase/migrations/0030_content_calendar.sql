-- ============================================================================
-- ปฏิทินคอนเทนต์ (Content Calendar) — ตรวจงาน + อนุมัติ + ส่งต่อคิวขึ้นโพสต์
-- สถานะ: draft > in_review > approved > scheduled > published (+ changes_requested)
--
-- อ่านได้ผ่าน RLS (content:view) · "เขียนทุกอย่างผ่าน API (service role) เท่านั้น"
-- เพื่อบังคับลำดับสถานะและบันทึกผู้อนุมัติฝั่งเซิร์ฟเวอร์ — ตั้งใจไม่สร้าง policy เขียน
-- Additive only: ไม่แก้/ลบตารางเดิม · รันซ้ำได้
-- ============================================================================

-- สิทธิ์โมดูลใหม่ "content"
insert into public.permissions (module, action)
select 'content', a
from (values ('view'),('create'),('edit'),('delete'),('approve'),('export')) as acts(a)
on conflict (module, action) do nothing;

-- owner + hr_admin: ครบทุกสิทธิ์ (รวมอนุมัติ)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p on p.module = 'content'
where r.key in ('owner','hr_admin')
on conflict do nothing;

-- manager: ดู + สร้าง + แก้ (ยังอนุมัติไม่ได้ — เพิ่มรายคนได้ที่ permission_overrides)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p
  on p.module = 'content' and p.action in ('view','create','edit')
where r.key = 'manager'
on conflict do nothing;

-- employee: ดูอย่างเดียว
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r join public.permissions p
  on p.module = 'content' and p.action = 'view'
where r.key = 'employee'
on conflict do nothing;

create table if not exists public.content_posts (
  id               uuid primary key default gen_random_uuid(),
  brand            text not null default 'communeed',
  title            text not null,
  caption          text not null default '',
  platforms        text[] not null default '{facebook,instagram}',
  format           text not null default 'image',     -- image|carousel|video|story
  pillar           text,                               -- เสาเนื้อหา (ถ้ามี)
  post_date        date not null,                      -- วันที่โพสต์ (เวลาไทย)
  post_time        text not null default '10:00',      -- HH:MM (เวลาไทย)
  media            jsonb not null default '[]'::jsonb, -- [{ url, kind: image|video }]
  notes            text,                               -- โน้ตถึงผู้ตรวจ / บทพากย์ / shot list
  status           text not null default 'draft',
  created_by       uuid references public.app_users(id) on delete set null,
  created_by_name  text,
  submitted_at     timestamptz,
  review_note      text,                               -- โน้ตล่าสุดจากผู้ตรวจ (ขอแก้)
  approved_by      uuid references public.app_users(id) on delete set null,
  approved_by_name text,
  approved_at      timestamptz,
  scheduled_at     timestamptz,                        -- เวลาที่ตั้งเวลาใน Metricool เสร็จ
  scheduled_by     text,
  metricool_ref    text,                               -- รหัส/ลิงก์อ้างอิงใน Metricool
  published_at     timestamptz,
  post_urls        jsonb not null default '[]'::jsonb, -- ลิงก์โพสต์จริง
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint content_posts_status_chk check
    (status in ('draft','in_review','changes_requested','approved','scheduled','published')),
  constraint content_posts_time_chk check (post_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- อนุมัติแล้วต้องมีชื่อผู้อนุมัติและเวลาเสมอ
  constraint content_posts_approver_chk check
    (status not in ('approved','scheduled','published') or (approved_by_name is not null and approved_at is not null))
);
create index if not exists idx_content_posts_date on public.content_posts(post_date, post_time);
create index if not exists idx_content_posts_status on public.content_posts(status);

-- ประวัติทุกการเปลี่ยนแปลง (ใครทำอะไร เมื่อไร)
create table if not exists public.content_post_events (
  id            uuid primary key default gen_random_uuid(),
  post_id       uuid not null references public.content_posts(id) on delete cascade,
  action        text not null,            -- create|edit|submit|approve|request_changes|mark_scheduled|mark_published
  from_status   text,
  to_status     text,
  actor_kind    text not null,            -- staff|agent
  actor_user_id uuid references public.app_users(id) on delete set null,
  actor_name    text,
  note          text,
  created_at    timestamptz not null default now()
);
create index if not exists idx_content_events_post on public.content_post_events(post_id, created_at);

alter table public.content_posts enable row level security;
alter table public.content_post_events enable row level security;

drop policy if exists content_posts_read on public.content_posts;
create policy content_posts_read on public.content_posts for select to authenticated
  using (public.auth_has_perm('content','view'));

drop policy if exists content_events_read on public.content_post_events;
create policy content_events_read on public.content_post_events for select to authenticated
  using (public.auth_has_perm('content','view'));
-- ตั้งใจไม่สร้าง policy insert/update/delete: เขียนได้เฉพาะ service role ผ่าน /api/content/*
