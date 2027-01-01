"use client";
// WORK-TYPES-1: create a project by type (Stage Depth look, prototype-v3). Owner only; the
// database checks the owner again and builds the starter tasks from the template rows.
import { useId, useRef, useState, type FormEvent } from "react";
import { confirmOwnerProjectWrite, type CreateProjectResult } from "@/lib/work-owner-roles";
import { TYPE_ICON, TEMPLATE_FIELDS, buildTypedProjectArgs, programDefaults, programShootPlan, starterTasks, type ProjectTypeCatalog, type TypedProjectDraft } from "@/lib/work-project-types";

const FAIL = "ไม่สามารถยืนยันการสร้างโปรเจกต์ได้ กรุณาลองอีกครั้ง";
const field = "block min-h-11 w-full rounded-xl border border-[#8F877C] bg-white px-3 text-base text-[#17150F] disabled:opacity-60";
const card = "rounded-[18px] bg-[#FFFDF8] text-[#17150F] shadow-[0_1px_0_rgba(255,255,255,.65)_inset,0_2px_3px_rgba(0,0,0,.28),0_14px_28px_-10px_rgba(0,0,0,.6)]";

type Props = { catalog: ProjectTypeCatalog; submit: (draft: TypedProjectDraft, requestId: string) => Promise<CreateProjectResult> };

export function WorkTypedProjectCreate({ catalog, submit }: Props) {
  const uid = useId();
  const firstType = catalog.types[0]?.key ?? "";
  const templatesOf = (typeKey: string) => catalog.templates.filter(t => t.typeKey === typeKey);
  const [typeKey, setTypeKey] = useState(firstType);
  const [templateKey, setTemplateKey] = useState(templatesOf(firstType)[0]?.key ?? "");
  const tpl = catalog.templates.find(t => t.key === templateKey) ?? null;
  const [name, setName] = useState("");
  const [anchorDate, setAnchorDate] = useState("");
  const [production, setProduction] = useState(tpl?.hasProductionDefault ?? false);
  const [categories, setCategories] = useState<string[]>(catalog.categories.map(c => c.key));
  const [text, setText] = useState<Record<string, string>>({});
  const [program, setProgram] = useState<{ episode_minutes: string; episodes_per_shoot: string; call_time: string; makeup_minutes: string; secret_characters: boolean }>(() => {
    // Defaults live in the program template row; the decoder already refused a row without them.
    const d = programDefaults(catalog.templates.find(t => t.key === "program"));
    return { episode_minutes: d ? String(d.episode_minutes) : "", episodes_per_shoot: d ? String(d.episodes_per_shoot) : "", call_time: d?.call_time ?? "", makeup_minutes: d ? String(d.makeup_minutes) : "", secret_characters: d?.secret_characters ?? false };
  });
  const [requestId, setRequestId] = useState<string | null>(null);
  const [result, setResult] = useState<CreateProjectResult | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const locked = pending || requestId !== null;

  function pickTemplate(key: string) {
    const next = catalog.templates.find(t => t.key === key);
    if (!next) return;
    setTemplateKey(key); setProduction(next.hasProductionDefault);
    if (!next.anchorLabel) setAnchorDate("");
  }
  function pickType(key: string) { setTypeKey(key); const first = templatesOf(key)[0]; if (first) pickTemplate(first.key); }

  function draft(): TypedProjectDraft {
    const settings: Record<string, string | number | boolean> = {};
    for (const f of TEMPLATE_FIELDS[templateKey] ?? []) {
      const v = (text[f.key] ?? "").trim();
      if (v) settings[f.key] = f.kind === "number" ? Number(v) : v;
    }
    if (templateKey === "program") {
      settings.episode_minutes = Number(program.episode_minutes); settings.episodes_per_shoot = Number(program.episodes_per_shoot);
      settings.makeup_minutes = Number(program.makeup_minutes); settings.call_time = program.call_time; settings.secret_characters = program.secret_characters;
    }
    return { name, template: templateKey, hasProduction: production, anchorDate, categories: tpl?.typeKey === "content" ? categories : [], settings };
  }
  const check = buildTypedProjectArgs(draft(), catalog);
  const episodes = templateKey === "program" ? Number(program.episodes_per_shoot) : 1;
  const tasks = tpl ? starterTasks(tpl, production, episodes) : [];
  const phases = [...new Set(tasks.map(t => t.phase))];
  const plan = templateKey === "program" ? programShootPlan(program.call_time, Number(program.makeup_minutes), Number(program.episodes_per_shoot), Number(program.episode_minutes)) : null;
  const activeType = catalog.types.find(t => t.key === typeKey);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy.current || !check.ok) return;
    busy.current = true; setPending(true); setResult(null);
    try {
      const key = requestId ?? crypto.randomUUID(); setRequestId(key);
      const response = await submit(draft(), key);
      setResult(confirmOwnerProjectWrite(response, key) ? { ok: true, message: "สร้างโปรเจกต์และงานตั้งต้นสำเร็จ", projectId: key }
        : { ok: false, message: response && typeof response.message === "string" && !response.ok ? response.message : FAIL, projectId: null });
    } catch { setResult({ ok: false, message: FAIL, projectId: null }); }
    finally { setPending(false); busy.current = false; }
  }

  return <section aria-labelledby={uid + "-h"} data-work-stage="" className="relative overflow-hidden rounded-3xl bg-[#100E0B] p-4 text-[#FBF7EE] sm:p-6">
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_top,rgba(247,190,0,.22),transparent_65%)]" />
    <div className="relative space-y-4">
      <header className="space-y-1">
        <h2 id={uid + "-h"} className="text-xl font-bold">สร้างโปรเจกต์ใหม่</h2>
        <p className="text-sm text-[#C9C0B0]">เลือกประเภท ระบบสร้างงานตั้งต้นตามขั้นตอนให้ แก้ทีหลังได้ทุกงาน</p>
      </header>
      {result?.ok && result.projectId ? <div className={card + " space-y-3 p-4"} role="status">
        <p className="font-semibold">✅ {result.message}</p>
        <div className="flex flex-wrap gap-2">
          <a className="inline-flex min-h-11 items-center rounded-full bg-[#F7BE00] px-5 font-bold text-[#17150F] shadow-[0_4px_0_#A87C00]" href={"/work?project=" + encodeURIComponent(result.projectId)}>เปิดบอร์ดโปรเจกต์</a>
          <a className="inline-flex min-h-11 items-center rounded-full border border-[#8F877C] px-5 font-semibold" href={"/work/settings?project=" + encodeURIComponent(result.projectId)}>จัดสมาชิกและหัวหน้าโปรเจกต์</a>
        </div>
      </div> : <form onSubmit={onSubmit} className="space-y-4">
        <fieldset disabled={locked} className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-[#C9C0B0]">1 · ประเภทโปรเจกต์</legend>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {catalog.types.map(t => {
              const on = t.key === typeKey;
              return <label key={t.key} data-type={t.key} className={card + " relative flex min-h-24 cursor-pointer flex-col gap-1 overflow-hidden p-3 pt-4 transition-transform has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#F7BE00] " + (on ? "-translate-y-1 ring-2 ring-[#F7BE00]" : "opacity-90")}>
                <span aria-hidden className="absolute inset-x-0 top-0 h-1.5" style={{ background: t.color }} />
                <input type="radio" name={uid + "-type"} value={t.key} checked={on} onChange={() => pickType(t.key)} className="sr-only" />
                <span aria-hidden className="text-2xl">{TYPE_ICON[t.key] ?? "📁"}</span>
                <span className="font-bold">{t.label}</span>
                <span className="text-xs text-[#6C655C]">{templatesOf(t.key).map(x => x.label).filter(l => l !== t.label).join(" · ")}</span>
              </label>;
            })}
          </div>
          {templatesOf(typeKey).length > 1 && <div role="radiogroup" aria-label={"แบบของ" + (activeType?.label ?? "")} className="flex flex-wrap gap-2 pt-1">
            {templatesOf(typeKey).map(x => <label key={x.key} className={"inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#F7BE00] " + (x.key === templateKey ? "border-[#F7BE00] bg-[#F7BE00] text-[#17150F]" : "border-[rgba(255,248,230,.18)] bg-[rgba(255,248,230,.055)]")}>
              <input type="radio" name={uid + "-tpl"} value={x.key} checked={x.key === templateKey} onChange={() => pickTemplate(x.key)} className="sr-only" />{x.label}</label>)}
          </div>}
          {tpl?.description && <p className="text-sm text-[#C9C0B0]">{tpl.description}</p>}
        </fieldset>

        {tpl && <fieldset disabled={locked} className={card + " grid gap-3 p-4 sm:grid-cols-2"}>
          <legend className="sr-only">2 · รายละเอียด</legend>
          <label className="space-y-1 text-sm sm:col-span-2"><span className="font-semibold">ชื่อโปรเจกต์</span>
            <input name="workProjectName" className={field} value={name} onChange={e => setName(e.target.value)} maxLength={160} required placeholder={activeType ? "เช่น " + activeType.label + " ตัวอย่าง" : undefined} /></label>
          {tpl.anchorLabel && <label className="space-y-1 text-sm"><span className="font-semibold">{tpl.anchorLabel}</span>
            <input type="date" className={field} value={anchorDate} onChange={e => setAnchorDate(e.target.value)} min="2020-01-01" max="2100-12-31" />
            <span className="block text-xs text-[#6C655C]">ไม่บังคับ · ใส่แล้วงาน{tpl.anchorLabel}จะมีกำหนดส่ง</span></label>}
          {(TEMPLATE_FIELDS[tpl.key] ?? []).map(f => <label key={f.key} className="space-y-1 text-sm"><span className="font-semibold">{f.label}</span>
            <input className={field} inputMode={f.kind === "number" ? "numeric" : undefined} value={text[f.key] ?? ""} maxLength={160}
              onChange={e => setText({ ...text, [f.key]: e.target.value })} placeholder="ไม่บังคับ" /></label>)}
          {tpl.key === "program" && <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
            <label className="space-y-1 text-sm"><span className="font-semibold">ความยาวต่อตอน (นาที)</span>
              <input type="number" min={5} max={240} className={field} value={program.episode_minutes} onChange={e => setProgram({ ...program, episode_minutes: e.target.value })} /></label>
            <label className="space-y-1 text-sm"><span className="font-semibold">จำนวนเทปต่อคิว</span>
              <input type="number" min={1} max={12} className={field} value={program.episodes_per_shoot} onChange={e => setProgram({ ...program, episodes_per_shoot: e.target.value })} /></label>
            <label className="space-y-1 text-sm"><span className="font-semibold">เวลาเริ่มคิว</span>
              <input type="time" className={field} value={program.call_time} onChange={e => setProgram({ ...program, call_time: e.target.value })} />
              <span className="block text-xs text-[#6C655C]">ค่าตั้งต้นยังรอยืนยัน แก้ได้</span></label>
            <label className="space-y-1 text-sm"><span className="font-semibold">แต่งตัว + แต่งหน้าต่อเทป (นาที)</span>
              <input type="number" min={0} max={480} className={field} value={program.makeup_minutes} onChange={e => setProgram({ ...program, makeup_minutes: e.target.value })} />
              <span className="block text-xs text-[#6C655C]">ค่าตั้งต้นยังรอยืนยัน แก้ได้</span></label>
            <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-[#F7BE00]" checked={program.secret_characters} onChange={e => setProgram({ ...program, secret_characters: e.target.checked })} />🔒 ไม่บอกตัวละครให้แขกรู้ก่อน</label>
            {plan && <p className="rounded-xl bg-[#F6F1E6] p-3 text-sm sm:col-span-2">แผนวันถ่าย: เริ่ม {plan.start} · จบราว {plan.end} ({plan.minutes} นาที · ช่างแต่งหน้า 1 ทีม แต่งคนถัดไประหว่างที่คนก่อนถ่าย)</p>}
          </div>}
          {tpl.typeKey === "content" && <fieldset className="space-y-2 sm:col-span-2"><legend className="text-sm font-semibold">หมวดคอนเทนต์ (ติ๊กออกได้)</legend>
            <div className="flex flex-wrap gap-2">{catalog.categories.map(c => {
              const on = categories.includes(c.key);
              return <label key={c.key} title={c.description} className={"inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#6C5CE7] " + (on ? "border-[#6C5CE7] bg-[#EEEBFD] font-semibold" : "border-[#8F877C] text-[#6C655C]")}>
                <input type="checkbox" className="h-4 w-4 accent-[#6C5CE7]" checked={on} onChange={e => setCategories(e.target.checked ? [...categories, c.key] : categories.filter(k => k !== c.key))} />
                {c.label}{c.linkType && <span aria-label={c.linkRequired ? "ต้องผูก" + (c.linkType === "program" ? "รายการ" : "โชว์") : "ผูก" + (c.linkType === "program" ? "รายการ" : "โชว์") + "ได้"}>🔗</span>}</label>;
            })}</div></fieldset>}
          <label className="flex min-h-11 items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5 h-5 w-5 accent-[#F7BE00]" checked={production} onChange={e => setProduction(e.target.checked)} />
            <span><span className="font-semibold">🎬 งานนี้มีคิวถ่าย หรือต้องนัดนักแสดง/แขก</span><span className="block text-xs text-[#6C655C]">ติ๊กแล้วระบบเพิ่มงาน “ทำประมาณการต้นทุน (estimate) เสนอเจ้าของอนุมัติ”</span></span></label>
        </fieldset>}

        {tpl && <details className="rounded-[18px] border border-[rgba(255,248,230,.18)] bg-[rgba(255,248,230,.055)] p-4">
          <summary className="min-h-11 cursor-pointer font-semibold">3 · งานตั้งต้นที่จะสร้าง {tasks.length} งาน</summary>
          <ol className="mt-2 space-y-3">{phases.map(p => <li key={p}><p className="text-xs font-semibold uppercase text-[#F7BE00]">{p}</p>
            <ul className="mt-1 space-y-1 text-sm">{tasks.filter(t => t.phase === p).map((t, i) => <li key={p + i} className="flex gap-2"><span aria-hidden className="text-[#8E8576]">▢</span>{t.title}</li>)}</ul></li>)}</ol>
        </details>}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending || !check.ok} aria-describedby={!check.ok && !pending ? uid + "-why" : undefined}
            className="min-h-12 rounded-full bg-[#F7BE00] px-6 text-base font-bold text-[#17150F] shadow-[0_4px_0_#A87C00] transition-transform active:translate-y-[3px] active:shadow-[0_1px_0_#A87C00] disabled:opacity-50">
            {pending ? "กำลังสร้าง…" : requestId ? "ลองสร้างอีกครั้ง" : "+ สร้างโปรเจกต์"}</button>
          {!check.ok && !pending && <p id={uid + "-why"} className="text-sm text-[#C9C0B0]">{check.message}</p>}
        </div>
      </form>}
      {result && !result.ok && <div role="alert" className="space-y-1 text-sm"><p>{result.message}</p><p className="text-[#C9C0B0]">ระบบจะใช้คำขอเดิมเมื่อกดลองอีกครั้ง เพื่อป้องกันโปรเจกต์ซ้ำ</p></div>}
    </div>
  </section>;
}

