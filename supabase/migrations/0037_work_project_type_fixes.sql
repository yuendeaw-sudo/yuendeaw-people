-- WORK-TYPES-2: SNOW-TYPES-1 low findings on 0036.
--  1. Form defaults (program: 30 min / 4 EP / 10:00 / makeup 60) move from code into
--     work_project_templates.settings_defaults, so a new default is a row change.
--  2. Program-only settings (call_time, episodes, makeup, ...) are refused on other templates.
--  3. A retry with the same request id must match every field (production, date, categories,
--     settings), not only name + template; a changed retry gets PT409 instead of the old project.
-- No existing row changes except the program template's new defaults column. One transaction.
-- Rollback: supabase/rollback/0037_work_project_type_fixes_down.sql (restores the 0036 bodies).
-- Requires 0036.
begin;

alter table public.work_project_templates add column settings_defaults jsonb not null default '{}'::jsonb
  check (jsonb_typeof(settings_defaults) = 'object' and pg_column_size(settings_defaults) <= 1024);
-- Unconfirmed values stay editable defaults in the form, never fixed rules.
update public.work_project_templates
  set settings_defaults = '{"episode_minutes":30,"episodes_per_shoot":4,"call_time":"10:00","makeup_minutes":60,"secret_characters":true}'
  where key = 'program';

create or replace function public.work_clean_project_settings(p_template text,p_settings jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare s jsonb := coalesce(p_settings,'{}'::jsonb); out jsonb := '{}'::jsonb; k text; v jsonb; n integer;
begin
  if jsonb_typeof(s) <> 'object' or pg_column_size(s) > 2048 then
    raise exception 'Invalid settings' using errcode='22023';
  end if;
  for k, v in select * from jsonb_each(s) loop
    if k in ('episode_minutes','episodes_per_shoot','makeup_minutes','call_time','secret_characters')
      and p_template is distinct from 'program' then
      raise exception 'Invalid settings' using errcode='22023';
    end if;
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
  -- A program needs the four shoot-plan values (from the template row or the form).
  if p_template = 'program' and not (out ?& array['episode_minutes','episodes_per_shoot','call_time','makeup_minutes']) then
    raise exception 'Invalid settings' using errcode='22023';
  end if;
  return out;
end $$;

-- Every template's stored defaults must pass the same checks as the form.
do $$ declare t record; begin
  for t in select key, settings_defaults from public.work_project_templates loop
    perform public.work_clean_project_settings(t.key, t.settings_defaults);
  end loop;
end $$;

create or replace function public.work_create_typed_project(p_request uuid,p_name text,p_template text,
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
  if p_settings is not null and jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Invalid settings' using errcode='22023';
  end if;
  -- Template defaults first, then what the owner typed; the cleaner checks both.
  cfg := public.work_clean_project_settings(tpl.key, tpl.settings_defaults || coalesce(p_settings,'{}'::jsonb));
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
    -- Same request again: only an identical request gets the existing project back.
    if exists(select 1 from public.work_project_creation_events e
        join public.work_projects p on p.id = e.project_id
        join public.work_project_profiles f on f.project_id = e.project_id
      where e.project_id = p_request and e.actor_user_id = auth.uid() and e.actor_employee_id = actor
        and e.project_name = clean and p.name = clean and f.template_key = tpl.key
        and f.has_production = p_has_production and f.anchor_date is not distinct from p_anchor
        and f.settings = cfg
        and (select coalesce(array_agg(g.category_key order by g.category_key), '{}') from public.work_project_categories g
             where g.project_id = p_request) = cats) then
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
-- create or replace keeps grants; restate them so the file reads on its own.
revoke all on function public.work_clean_project_settings(text,jsonb),
  public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb) from public, anon, authenticated;
grant execute on function public.work_create_typed_project(uuid,text,text,boolean,date,text[],jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
