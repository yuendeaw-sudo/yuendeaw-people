"use client";
import { useState } from "react";
import { LoadBadge, PeopleCards, TEAM_EMPTY, TEAM_FILTER_EMPTY, WeekTable, WeekTableDetails } from "./WorkWeeklyGrid";
import { StatusBadge } from "./WorkTaskOverview";
import { Sheet } from "./WorkSheets";
import { PROJECT_ONLY, WORK_TEXT, dueLabel, dueWords, estimateText, hoursText, loadInfo } from "@/lib/work-labels";
import { URGENT_FOCUS, filterTeam, type BoardTask, type TeamFilter, type TeamFocus, type TeamPerson } from "@/lib/work-board";

type Counts = { due: number; over: number; risk: number; blocked: number; waiting: number };
const DOT: Record<TeamFocus["kind"], string> = { blocked: "bg-red-600", over: "bg-red-600", waiting: "bg-brand", risk: "bg-amber", due: "bg-ink/60" };
const KICKER: Record<TeamFocus["kind"], string> = { blocked: "ติดปัญหา", over: "คนงานล้น", waiting: "งานรอคนรับ", risk: "อาจล้น", due: "ส่งสัปดาห์นี้" };
type Act = { onOpen: (t: BoardTask) => void; onQueue: () => void; onPerson: (id: string) => void; onDue: () => void };
const overText = (f: Extract<TeamFocus, { kind: "over" }>) => f.overMinutes !== null ? " " + hoursText(f.overMinutes) : f.person.load.tone === "day" ? " (" + f.person.load.label + ")" : "";
const go = (f: TeamFocus, a: Act) => f.kind === "blocked" ? () => a.onOpen(f.task) : f.kind === "waiting" ? a.onQueue : f.kind === "due" ? a.onDue : () => a.onPerson(f.person.row.employeeId);

/** One row under the main action: a dot, a short line, and where the tap goes. */
function NextRow({ f, a, week }: { f: TeamFocus; a: Act; week: string }) {
  const [text, where] = f.kind === "blocked" ? [<><b>{f.task.title}</b> ติดปัญหา</>, "เปิดงาน"]
    : f.kind === "over" ? [<>{f.person.row.label} งานล้น<b>{overText(f)}</b></>, "ดูงาน"]
    : f.kind === "waiting" ? [<><b>{f.count} งาน</b> ยังไม่มีคนรับ</>, "ส่งให้คน"]
    : f.kind === "risk" ? [<>{f.person.row.label} อาจล้น</>, "ดูงาน"]
    : [<>ต้องส่ง{week} <b>{f.count} งาน</b></>, "ดูคน"];
  return <li><button type="button" onClick={go(f, a)} className="flex min-h-11 w-full items-center gap-2 border-t border-sand py-2 text-left text-sm">
    <span aria-hidden="true" className={"h-2.5 w-2.5 shrink-0 rounded-full " + DOT[f.kind]} /><span className="min-w-0 flex-1 break-words">{text}</span><span className="shrink-0 text-xs text-muted">{where} ›</span>
  </button></li>;
}
/** "ทำอันนี้ก่อน" (RAINBOW #1): the single most urgent thing with one main button, then at most 2 more. */
export function FocusCard({ focus, names, today, week, ...a }: Act & { focus: readonly TeamFocus[]; names: (t: BoardTask) => string; today: string; week: string }) {
  const urgent = focus.filter(f => URGENT_FOCUS.includes(f.kind));
  const due = focus.find(f => f.kind === "due");
  if (!urgent.length) return <section aria-labelledby="work-focus-heading" data-work-focus="calm" className="rounded-2xl border-l-4 border-mint bg-surface p-4 shadow-card">
    <p className="text-xs font-semibold text-emerald-800">✓ ไม่มีเรื่องด่วน</p>
    <h2 id="work-focus-heading" className="mt-1 text-lg font-bold">ทีมเดินงานได้ตามแผน</h2>
    <p className="text-sm text-muted">ไม่มีงานติดปัญหา ไม่มีคนงานล้น และไม่มีงานรอคนรับ</p>
    {due && <ul aria-label="เรื่องถัดไป" className="mt-2"><NextRow f={due} a={a} week={week} /></ul>}
  </section>;
  const [f, ...rest] = urgent;
  const next = [...rest, ...(due ? [due] : [])].slice(0, 2);
  const kicker = "ทำอันนี้ก่อน · " + KICKER[f.kind] + (f.count > 1 ? " " + f.count + (f.kind === "blocked" ? " งาน" : f.kind === "waiting" ? "" : " คน") : "");
  let title: string, sub: string, cta: string;
  if (f.kind === "blocked") { title = f.task.title; sub = (names(f.task) || "ยังไม่มีคนรับ") + " แจ้งว่าติดปัญหา · " + dueLabel(f.task.dueDate, today).text; cta = "เปิดงานนี้"; }
  else if (f.kind === "over") { title = f.person.row.label + " งานล้น" + overText(f); sub = "ลองย้ายงานบางชิ้นให้คนที่ยังว่าง"; cta = "ดูงานของ " + f.person.row.label; }
  else if (f.kind === "waiting") { title = f.count + " งานยังไม่มีคนรับ"; sub = "ใกล้ส่งที่สุด: " + f.task.title + " · " + dueLabel(f.task.dueDate, today).text; cta = "ส่งให้คน"; }
  else if (f.kind === "risk") { const p = f.person; title = p.row.label + " อาจล้น"; sub = "+ งานค้าง " + hoursText(p.row.pendingMinutes) + " ยังไม่ลงวัน"; cta = "ดูงานของ " + p.row.label; }
  else { title = f.task.title; sub = dueLabel(f.task.dueDate, today).text; cta = "ดูงานที่ต้องส่ง"; }
  const edge = f.kind === "blocked" || f.kind === "over" ? "border-red-600" : f.kind === "risk" ? "border-amber" : "border-brand";
  return <section aria-labelledby="work-focus-heading" data-work-focus={f.kind} className={"rounded-2xl border-l-4 bg-surface p-4 shadow-card " + edge}>
    <p className={"text-xs font-semibold " + (f.kind === "blocked" || f.kind === "over" ? "text-red-700" : "text-amber-ink")}>{kicker}</p>
    <h2 id="work-focus-heading" className="mt-1 break-words text-lg font-bold">{title}</h2>
    <p className="break-words text-sm text-muted">{sub}</p>
    <button type="button" onClick={go(f, a)} className="mt-3 min-h-12 w-full rounded-full bg-brand px-4 text-base font-bold text-ink">{cta}</button>
    {next.length > 0 && <ul aria-label="เรื่องถัดไป" className="mt-3">{next.map(n => <NextRow key={n.kind} f={n} a={a} week={week} />)}</ul>}
  </section>;
}
/** A project with no task yet (RAINBOW #2): one yellow start button and the 3 steps. */
export function EmptyStart({ onCreate }: { onCreate?: () => void }) {
  const steps = [["สร้างงาน", "ชื่องาน กำหนดส่ง ใช้เวลากี่ชั่วโมง"], ["มอบงานให้คน", "งานที่ยังไม่มีคนรับจะรออยู่ในแท็บคิว"], ["ดูว่าใครงานล้น", "หน้านี้จะบอกเองเมื่อมีงานแล้ว"]];
  return <section aria-labelledby="work-focus-heading" data-work-focus="empty" className="rounded-2xl border-l-4 border-brand bg-surface p-4 shadow-card">
    <p className="text-xs font-semibold text-amber-ink">ทำอันนี้ก่อน</p>
    <h2 id="work-focus-heading" className="mt-1 text-lg font-bold">โปรเจกต์นี้ยังไม่มีงาน</h2>
    <p className="text-sm text-muted">เริ่มจากสร้างงานแรก แล้วค่อยมอบให้คนในทีม</p>
    {onCreate ? <button type="button" onClick={onCreate} className="mt-3 min-h-12 w-full rounded-full bg-brand px-4 text-base font-bold text-ink">+ สร้างงานแรก</button>
      : <p className="mt-3 text-sm font-semibold">ขอให้เจ้าของโปรเจกต์สร้างงานแรก</p>}
    <ol aria-label="ขั้นตอนเริ่มโปรเจกต์" className="mt-3">{steps.map(([b, t], i) => <li key={b} className="flex gap-3 border-t border-sand py-2.5 first:border-t-0">
      <span aria-hidden="true" className={"grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold " + (i === 0 ? "bg-brand text-ink" : "bg-sand text-muted")}>{i + 1}</span>
      <span className="min-w-0"><b className="block">{b}</b><span className="block text-xs text-muted">{t}</span></span>
    </li>)}</ol>
  </section>;
}
/** What the words mean, behind ⓘ (RAINBOW #4): 4 tags, one scope line, and the full rules folded. */
export function TeamLegend({ week }: { week: string }) {
  const rows: [number, number, string][] = [[700, 0, "งานที่จัดลงวันแล้วเกินเวลาทำงาน (ทั้งสัปดาห์ หรือบางวัน)"], [500, 200, "ถ้านับงานที่มอบแล้วแต่ยังไม่ลงวันด้วย จะเกินเวลาทำงาน"], [480, 0, "ใช้เวลา 70–100%"], [100, 0, "ใช้เวลาไม่ถึง 70%"]];
  return <div className="space-y-3">
    <table className="w-full text-left text-sm"><tbody>{rows.map(([plan, pend, text]) => <tr key={text} className="border-t border-sand first:border-t-0">
      <td className="py-2 pr-2 align-top"><LoadBadge load={loadInfo(plan, 600, [], pend)} /></td><td className="py-2">{text}</td></tr>)}</tbody></table>
    <p className="text-sm text-muted">เวลาทำงาน = ชั่วโมงงานหลังหักวันลาและวันหยุด · นับ{PROJECT_ONLY} ยังไม่รวมงานจากโปรเจกต์อื่น · ลายทแยงบนแถบ = ชั่วโมงที่มอบแล้วแต่ยังไม่ลงวัน</p>
    <details className="text-xs text-muted"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-ink">วิธีคิดตัวเลขแบบละเอียด</summary>
      <span className="block pb-2">แผน = ชั่วโมงที่จัดลงวันใน{week} · ค้างยังไม่ลงวัน (ลายทแยง) = ชั่วโมงที่มอบแล้วในงานที่ยังไม่ปิด แต่ยังไม่จัดลงวันไหน นับตั้งแต่สัปดาห์นี้เป็นต้นไป · พร้อม = เวลาทำงานหลังหักวันลาและวันหยุด แต่ยังไม่หักแผนงาน · รับเพิ่มได้ = แผน + ค้าง ต่ำกว่า 70% · กำลังดี 70–100% · อาจล้น = แผน + ค้าง เกิน 100% · ล้นแล้ว = แผนที่ลงวันแล้วเกิน 100% · ล้นวัน… (ป้ายสีแดงอ่อน) = รวมทั้งสัปดาห์ไม่ล้นแต่มีบางวันล้น · ชิป “ล้น” นับคนที่ล้นทั้งสัปดาห์และคนที่ล้นบางวัน · ชิป “อาจล้น” นับเฉพาะคนที่เกินเพราะชั่วโมงค้างยังไม่ลงวัน · คนหนึ่งอยู่ได้ชิปเดียว · ยังประเมินไม่ได้ = ยังไม่มีตารางเวลาทำงาน · เวลารายงานไม่ใช่เวลาที่อนุมัติ</span>
    </details>
  </div>;
}

/** Team (PM/owner, spec B4, RAINBOW work-board-simplify): "do this first" card, then the team.
 * Filter chips only show when their count is above 0; the daily table is folded on wide screens. */
export function WorkTeam({ people, counts, focus, empty = false, weekStart, week, today, onOpen, onQueue, onCreate }: { people: readonly TeamPerson[]; counts: Counts; focus: readonly TeamFocus[]; empty?: boolean; weekStart: string; week: string; today: string; onOpen: (t: BoardTask) => void; onQueue: () => void; onCreate?: () => void }) {
  const [filter, setFilter] = useState<TeamFilter | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [legend, setLegend] = useState(false);
  const chips: [TeamFilter, string, number, string][] = ([["blocked", "ติดปัญหา", counts.blocked, DOT.blocked], ["over", "ล้น", counts.over, DOT.over], ["risk", "อาจล้น", counts.risk, DOT.risk], ["due", "ส่ง" + week, counts.due, DOT.due]] as [TeamFilter, string, number, string][])
    .filter(([id, , n]) => n > 0 && (id !== "due" || filter === "due"));
  const active = chips.some(([id]) => id === filter) ? filter : null;
  const shown = filterTeam(people, active, weekStart);
  const heading = <div className="flex flex-wrap items-center gap-x-1">
    <h2 id="work-team-heading" className="text-base font-bold">ทีม{week}</h2>
    {!empty && <button type="button" aria-label="ป้ายในหน้านี้หมายถึงอะไร" aria-haspopup="dialog" onClick={() => setLegend(true)} className="grid h-11 w-11 place-items-center rounded-full text-lg text-muted">ⓘ</button>}
    {!empty && <span data-work-scope="" className="ml-auto text-xs text-muted">งานล้นอยู่บนสุด · {PROJECT_ONLY}</span>}
  </div>;
  if (empty) return <section aria-labelledby="work-team-heading" data-work-team="empty" className="space-y-4 lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-4 lg:space-y-0">
    <EmptyStart onCreate={onCreate} />
    <div className="space-y-2">{heading}
      <p role="status" className="rounded-xl border border-dashed border-sand p-6 text-center text-sm text-muted">{TEAM_EMPTY}<span className="block">สร้างงานแรกแล้วภาระงานของแต่ละคนจะขึ้นตรงนี้</span></p>
    </div>
  </section>;
  const names = (t: BoardTask) => t.people.map(id => people.find(p => p.row.employeeId === id)?.row.label).filter(Boolean).join(", ");
  function showPerson(id: string) {
    setFilter(null); setOpenId(id);
    window.requestAnimationFrame(() => {
      const card = document.getElementById("work-person-card-" + id);
      card?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      card?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.focus({ preventScroll: true });
    });
  }
  return <section aria-labelledby="work-team-heading" data-work-team="" className="space-y-4">
    <div className="space-y-4 lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start lg:gap-4 lg:space-y-0">
      <FocusCard focus={focus} names={names} today={today} week={week} onOpen={onOpen} onQueue={onQueue} onPerson={showPerson} onDue={() => setFilter("due")} />
      <div className="space-y-2">{heading}
        {chips.length > 0 && <div role="group" aria-label="กรองคน" className="flex flex-wrap gap-2">{chips.map(([id, label, n, dot]) =>
          <button key={id} type="button" aria-pressed={active === id} onClick={() => setFilter(active === id ? null : id)}
            className={"inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold " + (active === id ? "border-ink bg-ink text-white" : "border-sand bg-surface text-ink")}>
            <span aria-hidden="true" className={"h-2 w-2 rounded-full " + dot} />{label + " " + n}</button>)}</div>}
        <PeopleCards people={shown} weekStart={weekStart} week={week} today={today} onOpen={onOpen} openId={openId} setOpenId={setOpenId} emptyText={active ? TEAM_FILTER_EMPTY : TEAM_EMPTY} />
      </div>
    </div>
    {shown.length > 0 && <WeekTableDetails><WeekTable people={shown} weekStart={weekStart} week={week} today={today} onOpen={onOpen} /></WeekTableDetails>}
    {legend && <Sheet title="ป้ายในหน้านี้หมายถึงอะไร" onClose={() => setLegend(false)}><TeamLegend week={week} />
      <button type="button" onClick={() => setLegend(false)} className="mt-4 min-h-11 w-full rounded-full bg-ink px-4 text-sm font-semibold text-white">เข้าใจแล้ว</button></Sheet>}
  </section>;
}

/** Queue (PM, spec B5): unassigned work by due date, one "ส่งให้…" per card. */
export function WorkQueue({ tasks, today, onAssign, onOpen }: { tasks: readonly BoardTask[]; today: string; onAssign: (t: BoardTask) => void; onOpen: (t: BoardTask) => void }) {
  if (!tasks.length) return <p role="status" className="rounded-xl border border-dashed border-sand bg-surface p-8 text-center text-muted">{WORK_TEXT.emptyQueue}</p>;
  return <section aria-labelledby="work-queue-heading" className="space-y-2">
    <h2 id="work-queue-heading" className="text-sm font-semibold">คิวรอคนรับ <span className="font-normal text-muted">· เรียงตามกำหนดส่ง</span></h2>
    <ul className="space-y-2">{tasks.map(t => {
      const due = dueWords(t.dueDate, today);
      const canAssign = t.option?.allowed.includes("assign") ?? false;
      return <li key={t.id}><article aria-label={t.title} className="flex items-center gap-2 rounded-xl border border-sand bg-surface p-3 shadow-card">
        <button type="button" onClick={() => onOpen(t)} className="block min-h-11 min-w-0 flex-1 text-left">
          <span className="line-clamp-2 break-words font-semibold">{t.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted"><StatusBadge status={t.status} blocked={t.blocked && t.status !== "blocked"} /><span data-task-estimate="">{estimateText(t.estimateMinutes, true)}</span><span className={due.overdue ? "font-semibold text-red-700" : ""}>{due.text}</span></span>
        </button>
        {canAssign ? <button type="button" onClick={() => onAssign(t)} aria-label={"ส่งให้… " + t.title}
          className="min-h-11 shrink-0 rounded-full bg-brand px-4 text-sm font-semibold text-ink">ส่งให้…</button>
          : <span className="shrink-0 text-xs text-muted">ยังมอบไม่ได้</span>}
      </article></li>;
    })}</ul>
  </section>;
}
