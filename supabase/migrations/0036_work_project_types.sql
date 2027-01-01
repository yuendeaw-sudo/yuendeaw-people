-- WORK-TYPES-1: project types (show / content / program / client) with starter steps.
-- Types, templates, steps and content categories are DATA, not code: later edits are
-- row changes, not deploys. Additive only: no existing table, policy or function changes.
-- Rollback: supabase/rollback/0036_work_project_types_down.sql
-- Requires 0027 (work_ tables + helpers). people-qa first; production needs SNOW review + owner OK.
begin;

-- ── Catalog (reference data, read by any enabled Work principal) ──────────────────────
create table public.work_project_types (
  key text primary key check (key ~ '^[a-z_]{2,32}$'),
  label text not null check (length(btrim(label)) between 1 and 60),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort smallint not null
);
create table public.work_project_templates (
  key text primary key check (key ~ '^[a-z_]{2,32}$'),
  type_key text not null references public.work_project_types(key),
  label text not null check (length(btrim(label)) between 1 and 60),
  description text not null default '' check (length(description) <= 200),
  has_production_default boolean not null,
  anchor_label text check (anchor_label is null or length(btrim(anchor_label)) between 1 and 40),
  sort smallint not null
);
create table public.work_template_steps (
  template_key text not null references public.work_project_templates(key),
  position smallint not null check (position between 1 and 60),
  phase text not null check (length(btrim(phase)) between 1 and 40),
  title text not null check (length(btrim(title)) between 1 and 180),
  estimate_minutes integer not null check (estimate_minutes between 1 and 100800),
  production_only boolean not null default false, -- the estimate step: only when the project has production
  is_anchor boolean not null default false,       -- due on the anchor day (show day, shoot day, play day)
  per_episode boolean not null default false,     -- program: one task per episode of the shoot
  primary key (template_key, position)
);
create unique index work_template_steps_one_anchor on public.work_template_steps(template_key) where is_anchor;
create table public.work_content_categories (
  key text primary key check (key ~ '^[a-z_]{2,32}$'),
  label text not null check (length(btrim(label)) between 1 and 60),
  description text not null default '' check (length(description) <= 120),
  link_type text check (link_type in ('program','show')),
  link_required boolean not null default false,
  sort smallint not null,
  check (link_type is not null or not link_required)
);

-- ── Per project ────────────────────────────────────────────────────────────────────
create table public.work_project_profiles (
  project_id uuid primary key references public.work_projects(id),
  template_key text not null references public.work_project_templates(key),
  has_production boolean not null,
  anchor_date date,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 2048),
  created_at timestamptz not null default now()
);
create table public.work_project_categories (
  project_id uuid not null references public.work_project_profiles(project_id),
  category_key text not null references public.work_content_categories(key),
  primary key (project_id, category_key)
);
create table public.work_project_task_steps (
  task_id uuid primary key,
  project_id uuid not null,
  template_key text not null,
  position smallint not null,
  phase text not null,
  episode smallint check (episode between 1 and 12),
  foreign key (task_id, project_id) references public.work_tasks(id, project_id),
  foreign key (template_key, position) references public.work_template_steps(template_key, position)
);
create index work_project_task_steps_project on public.work_project_task_steps(project_id);

-- ── Read access: SELECT only; every write goes through the RPC below ────────────────
alter table public.work_project_types enable row level security;
alter table public.work_project_templates enable row level security;
alter table public.work_template_steps enable row level security;
alter table public.work_content_categories enable row level security;
alter table public.work_project_profiles enable row level security;
alter table public.work_project_categories enable row level security;
alter table public.work_project_task_steps enable row level security;
revoke all on public.work_project_types, public.work_project_templates, public.work_template_steps,
  public.work_content_categories, public.work_project_profiles, public.work_project_categories,
  public.work_project_task_steps from public, anon, authenticated;
grant select on public.work_project_types, public.work_project_templates, public.work_template_steps,
  public.work_content_categories, public.work_project_profiles, public.work_project_categories,
  public.work_project_task_steps to authenticated;
create policy work_project_type_read on public.work_project_types for select to authenticated
  using (public.work_actor() is not null);
create policy work_project_template_read on public.work_project_templates for select to authenticated
  using (public.work_actor() is not null);
create policy work_template_step_read on public.work_template_steps for select to authenticated
  using (public.work_actor() is not null);
create policy work_content_category_read on public.work_content_categories for select to authenticated
  using (public.work_actor() is not null);
create policy work_project_profile_read on public.work_project_profiles for select to authenticated
  using (public.work_can_manage(project_id) or public.work_is_member(project_id));
create policy work_project_category_read on public.work_project_categories for select to authenticated
  using (public.work_can_manage(project_id) or public.work_is_member(project_id));
create policy work_project_task_step_read on public.work_project_task_steps for select to authenticated
  using (public.work_can_read_task(task_id));

-- ── Catalog rows (no people, no real names) ─────────────────────────────────────────
insert into public.work_project_types(key,label,color,sort) values
  ('show','โชว์','#E0471F',1),
  ('content','คอนเทนต์','#6C5CE7',2),
  ('program','รายการ','#1784C7',3),
  ('client','ลูกค้า','#1FA672',4);
insert into public.work_project_templates(key,type_key,label,description,has_production_default,anchor_label,sort) values
  ('show','show','โชว์','สแตนด์อัปโชว์ อีเวนต์ ทัวร์',true,'วันโชว์',1),
  ('content_posts','content','โพสต์ตามหมวด','ภาพนิ่ง คลิปสั้น ลงตามตาราง · ตรวจเองแล้วตั้งเวลาได้เลย',false,null,2),
  ('program','program','รายการ','ทอล์กโชว์ด้นสด ถ่ายเป็นคิว 1 คิวหลายเทป',true,'วันถ่าย',3),
  ('client_hire','client','จ้างเล่น','ลูกค้าจ้างศิลปินไปเล่น',false,'วันเล่น',4),
  ('client_concept','client','คิดคอนเซปต์โชว์','ลูกค้าจ้างคิดโชว์ แล้วไปเล่น',false,'วันโชว์',5),
  ('client_sponsor','client','สปอนเซอร์','แบรนด์สนับสนุนโชว์หรือคอนเทนต์',false,null,6);
insert into public.work_template_steps(template_key,position,phase,title,estimate_minutes,production_only,is_anchor,per_episode) values
  ('show',1,'ศิลปิน','เช็กไลน์อัปศิลปิน',60,false,false,false),
  ('show',2,'ศิลปิน','ทำประมาณการต้นทุน (estimate) เสนอเจ้าของอนุมัติ',120,true,false,false),
  ('show',3,'ศิลปิน','จองคิวศิลปิน วันและเวลา',60,false,false,false),
  ('show',4,'ครีเอทีฟ','คิดคอนเซปต์ ตั้งชื่อโชว์ และเขียนคำโปรย',120,false,false,false),
  ('show',5,'ครีเอทีฟ','ออกแบบโปสเตอร์และทำทีเซอร์',180,false,false,false),
  ('show',6,'ครีเอทีฟ','ทำคลิปสั้นโปรโมท',180,false,false,false),
  ('show',7,'โปรโมท','เปิดขายบัตรบน standnextstage.com',60,false,false,false),
  ('show',8,'โปรโมท','ลงตารางโพสต์ Facebook · IG ใน Metricool',60,false,false,false),
  ('show',9,'วันงาน','ซ้อมโชว์ 1 รอบ',180,false,false,false),
  ('show',10,'วันงาน','วันโชว์: เตรียมสถานที่ เซ็ตเวที และถ่ายวิดีโอ',480,false,true,false),
  ('show',11,'หลังโชว์','ตัดต่อคลิปโชว์',240,false,false,false),
  ('show',12,'หลังโชว์','โพสต์ลงทุกช่องทาง',60,false,false,false),
  ('content_posts',1,'เตรียม','เลือกหมวดคอนเทนต์',15,false,false,false),
  ('content_posts',2,'เตรียม','เลือกวันลงและเรื่อง',15,false,false,false),
  ('content_posts',3,'ทำชิ้นงาน','เขียนแคปชัน',30,false,false,false),
  ('content_posts',4,'ทำชิ้นงาน','ทำภาพหรือวิดีโอ',120,false,false,false),
  ('content_posts',5,'ทำชิ้นงาน','ตกแต่งและตรวจเอง 4 ข้อ',60,false,false,false),
  ('content_posts',6,'ลงโพสต์','ปรับขนาดตามช่องทาง IG · FB · TikTok · YouTube',30,false,false,false),
  ('content_posts',7,'ลงโพสต์','ตั้งเวลาโพสต์ใน Metricool',15,false,false,false),
  ('program',1,'ครีเอทีฟ','คิดคอนเซปต์รายการ',120,false,false,false),
  ('program',2,'ครีเอทีฟ','เลือกพิธีกรและแขก ออกแบบตัวละครของแขก',120,false,false,false),
  ('program',3,'ครีเอทีฟ','โครงตัวละครและประเด็นคุยของพิธีกร',120,false,false,false),
  ('program',4,'เตรียมถ่าย','ทำประมาณการต้นทุน (estimate) ของคิวถ่ายเสนอเจ้าของอนุมัติ',120,true,false,false),
  ('program',5,'เตรียมถ่าย','นัดคิวถ่าย',60,false,false,false),
  ('program',6,'เตรียมถ่าย','เช่าชุดตัวละคร ออกแบบแต่งหน้าเพิ่ม นัดช่าง และพร็อพ',180,false,false,false),
  ('program',7,'เตรียมถ่าย','เซ็ตฉาก',120,false,false,false),
  ('program',8,'วันถ่าย','วันถ่าย: แต่งตัวแขกและถ่ายทุกเทป',360,false,true,false),
  ('program',9,'หลังถ่าย','ตัดต่อ',240,false,false,true),
  ('program',10,'หลังถ่าย','ตั้งวันออนแอร์',30,false,false,false),
  ('client_hire',1,'รับงาน','รับงาน: จดวัน เวลา สถานที่ และรายละเอียด',30,false,false,false),
  ('client_hire',2,'รับงาน','ทำประมาณการต้นทุน (estimate) เสนอเจ้าของอนุมัติ',60,true,false,false),
  ('client_hire',3,'รับงาน','นัดคิวศิลปินให้ตรงวันลูกค้า',30,false,false,false),
  ('client_hire',4,'วันเล่น','ไปเล่นตามกำหนดการ',120,false,true,false),
  ('client_hire',5,'จบงาน','ปิดงาน',30,false,false,false),
  ('client_concept',1,'ครีเอทีฟ','รับบรีฟจากลูกค้า',30,false,false,false),
  ('client_concept',2,'ครีเอทีฟ','คิดคอนเซปต์โชว์',120,false,false,false),
  ('client_concept',3,'ครีเอทีฟ','เขียนคำ ชื่อโชว์ ทำคีย์วิชวล และใส่เครดิตคนคิด',180,false,false,false),
  ('client_concept',4,'ลูกค้า','ส่งคอนเซปต์ให้ลูกค้า',30,false,false,false),
  ('client_concept',5,'ลูกค้า','บันทึกว่าลูกค้าเคาะหรือขอแก้',15,false,false,false),
  ('client_concept',6,'ลูกค้า','ทำประมาณการต้นทุน (estimate) เสนอเจ้าของอนุมัติ',60,true,false,false),
  ('client_concept',7,'โปรโมท','ตั้งเวลาโพสต์ใน Metricool',30,false,false,false),
  ('client_concept',8,'วันโชว์','นัดคิวศิลปินและไปเล่นตามกำหนดการ',180,false,true,false),
  ('client_sponsor',1,'ตกลง','ตกลงแพ็กเกจกับแบรนด์',60,false,false,false),
  ('client_sponsor',2,'ตกลง','ทำประมาณการต้นทุน (estimate) เสนอเจ้าของอนุมัติ',60,true,false,false),
  ('client_sponsor',3,'ทำงาน','บรีฟชิ้นงาน',60,false,false,false),
  ('client_sponsor',4,'ทำงาน','ทำชิ้นงาน',240,false,false,false),
  ('client_sponsor',5,'ทำงาน','ลูกค้าตรวจ',30,false,false,false),
  ('client_sponsor',6,'ปิดงาน','ปล่อยงาน',30,false,false,false),
  ('client_sponsor',7,'ปิดงาน','รายงานผล',60,false,false,false),
  ('client_sponsor',8,'ปิดงาน','วางบิล',30,false,false,false);
insert into public.work_content_categories(key,label,description,link_type,link_required,sort) values
  ('meme','มีม','meme',null,false,1),
  ('quote','Quote','คำคมจากสแตนด์อัพ',null,false,2),
  ('shorts','Shorts','คลิปสแตนด์อัพ',null,false,3),
  ('program','รายการ','โพสต์จากรายการ · ต้องเลือกรายการ','program',true,4),
  ('standup_show','สแตนด์อัพโชว์','ผูกโชว์ได้ ไม่บังคับ','show',false,5),
  ('show_promo','โปรโมทโชว์','โพสต์โปรโมทโชว์ · ผูกโชว์ได้','show',false,6);

-- ── Settings: keep only known keys with checked values; defaults are editable later ──
create function public.work_clean_project_settings(p_template text,p_settings jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare s jsonb := coalesce(p_settings,'{}'::jsonb); out jsonb := '{}'::jsonb; k text; v jsonb; n integer;
begin
  if jsonb_typeof(s) <> 'object' or pg_column_size(s) > 2048 then
    raise exception 'Invalid settings' using errcode='22023';
  end if;
  for k, v in select * from jsonb_each(s) loop
    if k in ('venue','artist','customer','brand','brief','host','deliverables') then
      if jsonb_typeof(v) <> 'string' or length(btrim(v #>> '{}')) > 160 or (v #>> '{}') ~ '[[:cntrl:]]' then
        raise exception 'Invalid settings' using errcode='22023';
      end if;
      if length(btrim(v #>> '{}')) > 0 then out := out || jsonb_build_object(k, btrim(v #>> '{}')); end if;
    elsif k in ('ticket_target','episode_minutes','episodes_per_shoot','makeup_minutes') then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^[0-9]{1,6}$' then
        raise exception 'Invalid settings' using errcode='22023';
      end if;
      n := (v #>> '{}')::integer;
      if (k = 'ticket_target' and n > 100000) or (k = 'episode_minutes' and n not between 5 and 240)
        or (k = 'episodes_per_shoot' and n not between 1 and 12) or (k = 'makeup_minutes' and n > 480) then
        raise exception 'Invalid settings' using errcode='22023';
      end if;
      out := out || jsonb_build_object(k, n);
    elsif k = 'call_time' then
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception 'Invalid settings' using errcode='22023';
      end if;
      out := out || jsonb_build_object(k, v #>> '{}');
    elsif k = 'secret_characters' then
      if jsonb_typeof(v) <> 'boolean' then raise exception 'Invalid settings' using errcode='22023'; end if;
      out := out || jsonb_build_object(k, v);
    else
      raise exception 'Invalid settings' using errcode='22023';
    end if;
  end loop;
  if p_template = 'program' then
    -- Unconfirmed values (makeup per episode, call time) stay editable defaults, never fixed rules.
    out := jsonb_build_object('episode_minutes',30,'episodes_per_shoot',4,'call_time','10:00',
      'makeup_minutes',60,'secret_characters',true) || out;
  end if;
  return out;
end $$;

-- ── Create a typed project with its starter tasks (owner only, idempotent) ─────────
-- Same contract as work_create_project: the client UUID is the project ID. A retry with the
-- same actor, name and template returns the same project and never adds tasks twice.
create function public.work_create_typed_project(p_request uuid,p_name text,p_template text,
  p_has_production boolean,p_anchor date,p_categories text[],p_settings jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.work_actor(); created uuid; clean text := btrim(p_name);
  tpl public.work_project_templates; cfg jsonb; step record; ep integer; episodes integer := 1;
  task uuid; minutes integer; due timestamptz; title text; cats text[];
begin
  if actor is null or not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  select * into tpl from public.work_project_templates where key = p_template;
  if p_request is null or clean is null or length(clean) not between 1 and 160 or clean ~ '[[:cntrl:]]'
    or tpl.key is null or p_has_production is null then
    raise exception 'Invalid project' using errcode='22023';
  end if;
  if (tpl.anchor_label is null and p_anchor is not null)
    or (p_anchor is not null and p_anchor not between date '2020-01-01' and date '2100-12-31') then
    raise exception 'Invalid project' using errcode='22023';
  end if;
  cfg := public.work_clean_project_settings(tpl.key, p_settings);
  select coalesce(array_agg(distinct c order by c), '{}') into cats from unnest(coalesce(p_categories,'{}')) c;
  if tpl.type_key = 'content' then
    if cardinality(cats) = 0 or exists(select 1 from unnest(cats) c
      where not exists(select 1 from public.work_content_categories k where k.key = c)) then
      raise exception 'Invalid categories' using errcode='22023';
    end if;
  elsif cardinality(cats) > 0 then
    raise exception 'Invalid categories' using errcode='22023';
  end if;

  insert into public.work_projects(id,name) values(p_request,clean)
    on conflict(id) do nothing returning id into created;
  if public.work_actor() is distinct from actor or not public.work_can_manage(null::uuid) then
    raise exception 'Work access denied' using errcode='42501';
  end if;
  if created is null then
    if exists(select 1 from public.work_project_creation_events e
        join public.work_projects p on p.id = e.project_id
        join public.work_project_profiles f on f.project_id = e.project_id
      where e.project_id = p_request and e.actor_user_id = auth.uid() and e.actor_employee_id = actor
        and e.project_name = clean and p.name = clean and f.template_key = tpl.key) then
      return p_request;
    end if;
    raise exception 'Project request already used' using errcode='PT409';
  end if;
  insert into public.work_project_creation_events(project_id,actor_user_id,actor_employee_id,project_name)
    values(created,auth.uid(),actor,clean);
  insert into public.work_project_profiles(project_id,template_key,has_production,anchor_date,settings)
    values(created,tpl.key,p_has_production,p_anchor,cfg);
  insert into public.work_project_categories(project_id,category_key) select created, c from unnest(cats) c;

  if tpl.key = 'program' then episodes := (cfg->>'episodes_per_shoot')::integer; end if;
  for step in select * from public.work_template_steps s where s.template_key = tpl.key
      and (p_has_production or not s.production_only) order by s.position loop
    for ep in 1 .. (case when step.per_episode then episodes else 1 end) loop
      minutes := step.estimate_minutes;
      title := step.title || case when step.per_episode then ' EP' || ep else '' end;
      due := null;
      if step.is_anchor and tpl.key = 'program' then
        -- One makeup team prepares the next guest while the previous one shoots.
        minutes := (cfg->>'makeup_minutes')::integer + episodes * (cfg->>'episode_minutes')::integer;
        minutes := greatest(minutes, 1);
      end if;
      if step.is_anchor and p_anchor is not null then
        due := ((p_anchor::text || ' ' || coalesce(cfg->>'call_time','00:00'))::timestamp
          + make_interval(mins => case when tpl.key = 'program' then minutes else 0 end)
          + case when tpl.key = 'program' then interval '0' else interval '23 hours 59 minutes' end)
          at time zone 'Asia/Bangkok';
      end if;
      insert into public.work_tasks(project_id,title,estimate_minutes,due_at,created_by,self_editable)
        values(created,title,minutes,due,actor,false) returning id into task;
      insert into public.work_task_events(task_id,actor_user_id,actor_employee_id,event_type,new_value)
        values(task,auth.uid(),actor,'created',jsonb_build_object('status','backlog','estimate_minutes',minutes,
          'start_at',null,'due_at',due,'template',tpl.key,'position',step.position));
      insert into public.work_project_task_steps(task_id,project_id,template_key,position,phase,episode)
        values(task,created,tpl.key,step.position,step.phase,case when step.per_episode then ep end);
    end loop;
  end loop;
  return created;
end $$;
revoke all on function public.work_clean_project_settings(text,jsonb),
  public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb) from public, anon, authenticated;
grant execute on function public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
