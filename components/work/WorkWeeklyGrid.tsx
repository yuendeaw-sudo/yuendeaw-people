"use client";
import { useState, type ReactNode } from "react";
import { StatusBadge } from "./WorkTaskOverview";
import { COMPANY_HOLIDAYS } from "@/lib/company-calendar";
import { PROJECT_ONLY, dayShort, dueLabel, estimateText, hoursText, minutesToHours, type LoadInfo } from "@/lib/work-labels";
import { isLateForDoer, isLateTask, lateDays, personStats, type BoardTask, type TeamPerson } from "@/lib/work-board";
import type { WorkspaceDay } from "@/lib/work-workspace";
import { isClosedStatus } from "@/lib/work-status";

/** R4-2: "day" (ล้นวัน…) is light red like the red day cell it counts with. */
const TONE: Record<LoadInfo["tone"], string> = {
  over: "bg-rose-soft text-red-800", day: "bg-rose-soft/60 text-red-800", warn: "bg-amber-soft text-amber-ink", good: "bg-sand text-ink", ok: "bg-mint-soft text-emerald-800", unknown: "bg-sand text-muted",
};
const BAR: Record<LoadInfo["tone"], string> = { over: "bg-red-600", day: "bg-red-600/60", warn: "bg-amber", good: "bg-ink/70", ok: "bg-mint", unknown: "bg-muted/40" };
/** Stripe colour of the pending part: the same hue as the planned bar, lighter (A1). */
const STRIPE: Record<LoadInfo["tone"], string> = { over: "text-red-600/50", day: "text-red-600/40", warn: "text-amber/60", good: "text-ink/40", ok: "text-mint/50", unknown: "text-ink/30" };
/** "รับเพิ่มได้" and "กำลังดี" could be wrong once other projects count, so they say so (A3, path 2). */
/** Words only. "(เฉพาะโปรเจกต์นี้)" is said once by the heading around the badge, not on every badge (RAINBOW PR81 A). */
export function LoadBadge({ load }: { load: LoadInfo }) {
  return <span className={"inline-flex shrink-0 flex-wrap items-center gap-x-1 rounded-full px-2 py-0.5 text-xs font-semibold " + TONE[load.tone]}>{load.label}</span>;
}
/** Solid = hours on days; diagonal stripes = assigned hours not on a day yet. */
export function LoadBar({ load }: { load: LoadInfo }) {
  const solid = load.ratio === null ? (load.rank === 0 ? 100 : 0) : Math.min(100, Math.round(load.ratio * 100));
  const total = load.totalRatio === null ? (load.tone === "warn" && load.ratio === null ? 100 : solid) : Math.min(100, Math.round(load.totalRatio * 100));
  const striped = Math.max(0, total - solid);
  return <div aria-hidden="true" className="flex h-2 w-full overflow-hidden rounded-full bg-sand">
    <div className={"h-full " + BAR[load.tone]} style={{ width: solid + "%" }} />
    {striped > 0 && <div data-load-pending={striped} className={"h-full " + STRIPE[load.tone]} style={{ width: striped + "%", backgroundImage: "repeating-linear-gradient(135deg, currentColor 0 3px, transparent 3px 6px)" }} />}
  </div>;
}
export function holidaysIn(days: readonly { date: string }[]) {
  return days.filter(d => (COMPANY_HOLIDAYS[Number(d.date.slice(0, 4))] ?? []).some(h => h.date === d.date)).map(d => d.date);
}
const num = (m: number | null) => m === null ? "?" : String(minutesToHours(m));
/** Plan / available for one day; 0 and unknown stay different (unknown is "?" / "ไม่ทราบ"). */
function DayFigure({ day }: { day: WorkspaceDay }) {
  return <><span aria-hidden="true">{num(day.plannedMinutes)} / {num(day.availableMinutes)}</span><span className="sr-only">แผน {hoursText(day.plannedMinutes)} / พร้อม {hoursText(day.availableMinutes)}</span></>;
}
function Summary({ person, holidays }: { person: TeamPerson; holidays: number }) {
  const { row, load } = person;
  return <span className="block space-y-1.5">
    <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1"><span className="break-words font-semibold">{row.label}</span><LoadBadge load={load} /></span>
    <LoadBar load={load} />
    <span className="flex flex-wrap gap-x-2 text-xs text-muted"><span>แผน {hoursText(row.plannedMinutes)} / พร้อม {hoursText(row.availableMinutes)}</span>
      {row.pendingMinutes > 0 && <span className="font-semibold text-amber-ink">+{hoursText(row.pendingMinutes)} ค้างยังไม่ลงวัน</span>}
      {holidays > 0 && <span className="font-semibold text-ink">หยุดบริษัท {holidays} วัน</span>}</span>
  </span>;
}
/** N5: one person's hours on one task, in the same words as the summary line:
 * "ลงวัน N ชม." = on days in the viewed week · "ค้าง N ชม." = assigned, not on any day yet ·
 * "มอบ N ชม." when neither (days sit in another week, or the task is closed). */
function TaskHoursText({ person, taskId }: { person: TeamPerson; taskId: string }) {
  const own = person.row.taskHours?.[taskId];
  const week = person.row.days.reduce((s, d) => s + d.blocks.filter(b => b.id === taskId).reduce((x, b) => x + b.minutes, 0), 0);
  const pending = own?.pendingMinutes ?? 0;
  if (week === 0 && pending === 0 && !own) return null;
  return <span data-task-hours="">{week > 0 && <span>ลงวัน {hoursText(week)}</span>}{week > 0 && pending > 0 && " · "}
    {pending > 0 && <span className="font-semibold text-amber-ink">ค้าง {hoursText(pending)}</span>}
    {week === 0 && pending === 0 && own && <span>มอบ {estimateText(own.assignedMinutes)}</span>}</span>;
}
/** Team page (owner seq 2494): work already sent for a check is not the person's lateness. It says
 * "ส่งแล้ว · เลยวันส่ง N วัน" in plain colour instead of red "เลยกำหนด". */
export function teamDue(task: BoardTask, today: string): { text: string; overdue: boolean } {
  if (isLateTask(task, today) && !isLateForDoer(task, today)) return { text: "ส่งแล้ว · เลยวันส่ง " + lateDays(task, today) + " วัน", overdue: false };
  return dueLabel(task.dueDate, today, isClosedStatus(task.status));
}
function TaskButton({ task, minutes, hours, today, onOpen }: { task: BoardTask; minutes?: number; hours?: ReactNode; today: string; onOpen?: (t: BoardTask) => void }) {
  // R3-2: "ส่ง …" so a due date is not read as a day the hours sit on.
  const due = teamDue(task, today);
  const body = <><span className="line-clamp-2 break-words text-left text-xs font-semibold">{task.title}</span>
    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px] text-muted"><StatusBadge status={task.status} blocked={task.blocked && task.status !== "blocked"} />{minutes !== undefined && <span>{hoursText(minutes)}</span>}{hours}<span data-task-due="" className={due.overdue ? "text-red-700" : ""}>{due.text}</span></span></>;
  return onOpen ? <button type="button" onClick={() => onOpen(task)} className="block min-h-11 w-full rounded-lg border border-sand bg-surface p-1.5 text-left hover:bg-sand/40">{body}</button>
    : <div className="rounded-lg border border-sand p-1.5">{body}</div>;
}

/** Assigned work with no day planned this week, so it can still be opened from the desktop grid. */
function Unscheduled({ person, week, today, onOpen }: { person: TeamPerson; week: string; today: string; onOpen?: (t: BoardTask) => void }) {
  const loose = person.tasks.filter(t => !person.row.days.some(d => d.blocks.some(b => b.id === t.id)));
  if (!loose.length) return null;
  return <div className="mt-2 space-y-1"><p className="text-xs text-muted">งานที่ไม่มีวันใน{week}</p>{loose.map(t => <TaskButton key={t.id} task={t} hours={<TaskHoursText person={person} taskId={t.id} />} today={today} onOpen={onOpen} />)}</div>;
}
/** Shown when a list has nobody: "no work yet" unless a filter is really on (RAINBOW #5). */
export const TEAM_EMPTY = "ยังไม่มีงานให้สรุป", TEAM_FILTER_EMPTY = "ไม่มีคนตรงกับตัวกรองนี้";
function weekDays(people: readonly TeamPerson[], weekStart: string) {
  return people[0]?.row.days ?? Array.from({ length: 7 }, (_, i) => ({ date: new Date(Date.parse(weekStart + "T00:00:00Z") + i * 86400000).toISOString().slice(0, 10) }));
}
/** The one line under the bar: how far over, how much is waiting off-day, or how much room is left (RAINBOW #8). */
function LoadLine({ person }: { person: TeamPerson }) {
  const { row, load } = person;
  const planned = row.plannedMinutes, ready = row.availableMinutes;
  const over = planned !== null && ready !== null && planned > ready ? planned - ready : null;
  const right = load.tone === "over" && over !== null ? <span className="font-semibold text-red-700">เกิน {hoursText(over)}</span>
    : load.tone === "day" ? <span className="font-semibold text-red-700">{load.label}</span>
    : row.pendingMinutes > 0 ? <span className="font-semibold text-amber-ink">+ งานค้าง {hoursText(row.pendingMinutes)} ยังไม่ลงวัน</span>
    : planned !== null && ready !== null && ready > planned ? <span>ว่าง {hoursText(ready - planned)}</span> : null;
  return <span className="flex flex-wrap justify-between gap-x-2 text-xs text-muted"><span>งาน {num(planned)} / {num(ready)} ชม.<span className="sr-only"> (แผน {hoursText(planned)} / พร้อม {hoursText(ready)})</span></span>{right}</span>;
}
/** The nearest open task, blocked work first, so the card says what to look at (RAINBOW #8). */
function NextTask({ person, today }: { person: TeamPerson; today: string }) {
  const open = person.tasks.filter(t => !isClosedStatus(t.status));
  const t = open.find(x => x.blocked) ?? open[0];
  if (!t) return <span className="block text-sm text-muted">ยังไม่มีงานค้าง</span>;
  const due = teamDue(t, today);
  return <span className="block break-words text-sm">{t.blocked && <em className="not-italic font-semibold text-red-700">⚠ ติดปัญหา · </em>}{t.title}
    <span className={due.overdue ? " text-red-700" : " text-muted"}> · {due.text}</span></span>;
}
/** งานค้าง · กำลังทำ · ยังไม่เริ่ม · เลยกำหนด (UX-NOTES vTeam); late leaves out work sent for a check. */
function PersonStats({ person, today }: { person: TeamPerson; today: string }) {
  const s = personStats(person, today);
  return <span data-person-stats="" className="flex flex-wrap gap-x-3 text-xs text-muted">
    <span>งานค้าง <b className="text-ink">{s.open}</b></span><span>กำลังทำ <b className="text-ink">{s.doing}</b></span><span>ยังไม่เริ่ม <b className="text-ink">{s.notStarted}</b></span>
    <span data-person-late={s.late} className={s.late > 0 ? "font-semibold text-red-700" : ""}>เลยกำหนด <b>{s.late}</b></span></span>;
}
/** One card per person, overloaded first (order comes from teamPeople). Tap a card for the daily view. */
export function PeopleCards({ people, weekStart, week = "สัปดาห์นี้", today, onOpen, openId, setOpenId, emptyText = TEAM_EMPTY }: { people: readonly TeamPerson[]; weekStart: string; week?: string; today: string; onOpen?: (t: BoardTask) => void; openId?: string | null; setOpenId?: (id: string | null) => void; emptyText?: string }) {
  const [ownId, setOwnId] = useState<string | null>(null);
  const current = openId === undefined ? ownId : openId, choose = setOpenId ?? setOwnId;
  const closed = new Set(holidaysIn(weekDays(people, weekStart)));
  if (!people.length) return <p role="status" className="rounded-xl border border-dashed border-sand p-6 text-center text-sm text-muted">{emptyText}</p>;
  return <ul className="grid gap-3 lg:grid-cols-2">{people.map(p => {
    const expanded = current === p.row.employeeId, panel = "work-person-" + p.row.employeeId;
    return <li key={p.row.employeeId} id={"work-person-card-" + p.row.employeeId} className={expanded ? "lg:col-span-2" : ""}><article aria-label={p.row.label} className="rounded-xl border border-sand bg-surface p-3 shadow-card">
      <button type="button" aria-expanded={expanded} aria-controls={panel} onClick={() => choose(expanded ? null : p.row.employeeId)} className="block min-h-11 w-full space-y-1.5 text-left">
        <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1"><span className="break-words font-semibold">{p.row.label}</span><LoadBadge load={p.load} /></span>
        <LoadBar load={p.load} />
        <LoadLine person={p} />
        <PersonStats person={p} today={today} />
        {closed.size > 0 && <span className="block text-xs font-semibold text-ink">หยุดบริษัท {closed.size} วัน</span>}
        <NextTask person={p} today={today} />
        <span className="block text-xs text-muted">{expanded ? "ซ่อนรายวัน ▴" : "ดูรายวัน ▾"}</span>
      </button>
      <div id={panel} hidden={!expanded} className="mt-3 space-y-3">
        <ol aria-label={"7 วันของ " + p.row.label} className="grid grid-cols-7 gap-1">{p.row.days.map(day => <li key={day.date}
          className={"min-w-0 rounded-lg p-1 text-center text-xs " + (day.overloaded === true ? "bg-rose-soft text-red-800" : closed.has(day.date) ? "bg-sand text-muted" : "bg-sand/50")}>
          <span className="block">{dayShort(day.date)}</span>
          <span className="block font-semibold tabular-nums">{closed.has(day.date) ? "หยุด" : num(day.plannedMinutes)}</span>
          <span className="sr-only">แผน {hoursText(day.plannedMinutes)} / พร้อม {hoursText(day.availableMinutes)}{day.overloaded === true ? " ล้น" : ""}</span>
        </li>)}</ol>
        {p.tasks.length ? <div className="space-y-1"><p className="text-xs text-muted">งานที่มอบ · ลงวัน = ชั่วโมงใน{week} · ค้าง = ยังไม่ลงวัน</p>
          <ul className="space-y-1.5">{p.tasks.map(t => <li key={t.id}><TaskButton task={t} hours={<TaskHoursText person={p} taskId={t.id} />} today={today} onOpen={onOpen} /></li>)}</ul></div>
          : <p className="text-sm text-muted">ยังไม่มีงานในโปรเจกต์นี้</p>}
      </div>
    </article></li>;
  })}</ul>;
}
/** The full 7-day table for wide screens (≥1024px): plan / ready per day and the tasks on each day. */
export function WeekTable({ people, weekStart, week = "สัปดาห์นี้", today, onOpen }: { people: readonly TeamPerson[]; weekStart: string; week?: string; today: string; onOpen?: (t: BoardTask) => void }) {
  const days = weekDays(people, weekStart);
  const closed = new Set(holidaysIn(days));
  if (!people.length) return null;
  return <table className="w-full table-fixed border-collapse text-left text-sm">
    <caption className="sr-only">ตารางงานรายสัปดาห์ แต่ละช่องคือ แผน / พร้อม (ชั่วโมง)</caption>
    <thead><tr><th scope="col" className="w-48 border-b border-sand p-2 text-xs font-semibold text-muted">คน · แผน / พร้อม (ชม.) <span className="block whitespace-nowrap font-normal">{PROJECT_ONLY}</span></th>
      {days.map(d => <th scope="col" key={d.date} className="border-b border-sand p-2 text-xs font-semibold">{dayShort(d.date)} {Number(d.date.slice(8, 10))}{closed.has(d.date) && <span className="ml-1 font-normal text-muted">หยุด</span>}</th>)}</tr></thead>
    <tbody>{people.map(p => <tr key={p.row.employeeId} className="align-top">
      <th scope="row" className="border-b border-sand p-2 font-normal"><Summary person={p} holidays={closed.size} /><Unscheduled person={p} week={week} today={today} onOpen={onOpen} /></th>
      {p.row.days.map(day => <td key={day.date} className={"border-b border-sand p-1.5 " + (day.overloaded === true ? "bg-rose-soft/60" : "")}>
        <div className="mb-1 text-xs tabular-nums"><DayFigure day={day} />{day.overloaded === true && <span className="ml-1 font-semibold text-red-700">ล้น</span>}</div>
        <div className="space-y-1">{day.blocks.map(b => { const t = p.tasks.find(x => x.id === b.id); return t ? <TaskButton key={b.id} task={t} minutes={b.minutes} today={today} onOpen={onOpen} /> : null; })}</div>
      </td>)}
    </tr>)}</tbody>
  </table>;
}
/** Team week (spec B4): person cards on every screen; the daily table stays one tap away on wide screens. */
export function WorkWeeklyGrid({ people, weekStart, week = "สัปดาห์นี้", today, onOpen, emptyText }: { people: readonly TeamPerson[]; weekStart: string; week?: string; today: string; onOpen?: (t: BoardTask) => void; emptyText?: string }) {
  return <section aria-labelledby="work-team-heading" className="space-y-3">
    <h2 id="work-team-heading" className="sr-only">ตารางงานรายสัปดาห์</h2>
    <PeopleCards people={people} weekStart={weekStart} week={week} today={today} onOpen={onOpen} emptyText={emptyText} />
    {people.length > 0 && <WeekTableDetails><WeekTable people={people} weekStart={weekStart} week={week} today={today} onOpen={onOpen} /></WeekTableDetails>}
  </section>;
}
/** Wide screens only: the old daily table, folded so the page starts short (RAINBOW #8/#9). */
export function WeekTableDetails({ children }: { children: ReactNode }) {
  return <details data-work-week-table="" className="group hidden rounded-xl border border-sand bg-surface p-2 lg:block">
    <summary className="flex min-h-11 cursor-pointer items-center gap-1 px-2 text-sm font-semibold">ตารางรายวันทั้งทีม<span aria-hidden="true" data-fold="closed" className="group-open:hidden">▾</span><span aria-hidden="true" data-fold="open" className="hidden group-open:inline">▴</span></summary>
    <div className="mt-2">{children}</div>
  </details>;
}
