"use client";
import { useState } from "react";
import { WorkWeeklyGrid } from "./WorkWeeklyGrid";
import { StatusBadge } from "./WorkTaskOverview";
import { PROJECT_ONLY, WORK_TEXT, dueWords, hoursText } from "@/lib/work-labels";
import { filterTeam, type BoardTask, type TeamFilter, type TeamPerson } from "@/lib/work-board";

type Counts = { due: number; over: number; risk: number; blocked: number; waiting: number };
/** Team (PM/owner, spec B4). Summary chips toggle a filter; "รอคนรับ" jumps to the queue. */
export function WorkTeam({ people, counts, weekStart, week, today, onOpen, onQueue }: { people: readonly TeamPerson[]; counts: Counts; weekStart: string; week: string; today: string; onOpen: (t: BoardTask) => void; onQueue: () => void }) {
  const [filter, setFilter] = useState<TeamFilter | null>(null);
  const chip = (id: TeamFilter, label: string) => <button type="button" aria-pressed={filter === id} onClick={() => setFilter(filter === id ? null : id)}
    className={"min-h-11 shrink-0 rounded-full border px-3 text-sm font-semibold " + (filter === id ? "border-ink bg-ink text-white" : "border-sand bg-surface text-ink")}>{label}</button>;
  const shown = filterTeam(people, filter, weekStart);
  return <div className="space-y-3">
    <div role="group" aria-label="สรุปและตัวกรองทีม" className="flex flex-wrap gap-2">
      {chip("due", "ส่ง" + week + " " + counts.due)}
      {chip("over", "ล้นแล้ว " + counts.over + " คน")}
      {chip("risk", "อาจล้น " + counts.risk + " คน")}
      {chip("blocked", "ติดปัญหา " + counts.blocked)}
      <button type="button" onClick={onQueue} className="min-h-11 shrink-0 rounded-full border border-sand bg-surface px-3 text-sm font-semibold">รอคนรับ {counts.waiting}</button>
    </div>
    <div className="text-sm text-muted"><p>คนที่ล้นแล้ว (รวมคนที่ล้นบางวัน) อยู่บนสุด ตามด้วยคนที่อาจล้น</p>
      <p data-work-scope="" className="font-semibold text-ink">ภาระงาน {PROJECT_ONLY} · ยังไม่รวมงานจากโปรเจกต์อื่น</p>
      <details className="mt-1 text-xs"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-ink">ⓘ ตัวเลขคิดยังไง</summary>
        <span className="block pb-2">แผน = ชั่วโมงที่จัดลงวันใน{week} · ค้างยังไม่ลงวัน (ลายทแยง) = ชั่วโมงที่มอบแล้วในงานที่ยังไม่ปิด แต่ยังไม่จัดลงวันไหน นับตั้งแต่สัปดาห์นี้เป็นต้นไป · พร้อม = เวลาทำงานหลังหักวันลาและวันหยุด แต่ยังไม่หักแผนงาน · ไม่รวมงานจากโปรเจกต์อื่น · รับเพิ่มได้ = แผน + ค้าง ต่ำกว่า 70% · กำลังดี 70–100% · อาจล้น = แผน + ค้าง เกิน 100% · ล้นแล้ว = แผนที่ลงวันแล้วเกิน 100% · ล้นวัน… (ป้ายสีแดงอ่อน) = รวมทั้งสัปดาห์ไม่ล้นแต่มีบางวันล้น (ช่องวันสีแดง) · ชิป “ล้นแล้ว” นับคนที่ล้นทั้งสัปดาห์และคนที่ล้นบางวัน · ชิป “อาจล้น” นับเฉพาะคนที่เกินเพราะชั่วโมงค้างยังไม่ลงวัน · คนหนึ่งอยู่ได้ชิปเดียว · ในรายการงาน: ลงวัน = ชั่วโมงที่จัดลงวันใน{week} · ค้าง = ชั่วโมงที่มอบแต่ยังไม่ลงวัน · มอบ = ชั่วโมงที่มอบไว้ทั้งหมด · ยังประเมินไม่ได้ = ยังไม่มีตารางเวลาทำงาน · เวลารายงานไม่ใช่เวลาที่อนุมัติ</span>
      </details>
    </div>
    <WorkWeeklyGrid people={shown} weekStart={weekStart} week={week} today={today} onOpen={onOpen} />
  </div>;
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
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted"><StatusBadge status={t.status} /><span>{hoursText(t.estimateMinutes)}</span><span className={due.overdue ? "font-semibold text-red-700" : ""}>{due.text}</span></span>
        </button>
        {canAssign ? <button type="button" onClick={() => onAssign(t)} aria-label={"ส่งให้… " + t.title}
          className="min-h-11 shrink-0 rounded-full bg-brand px-4 text-sm font-semibold text-ink">ส่งให้…</button>
          : <span className="shrink-0 text-xs text-muted">ยังมอบไม่ได้</span>}
      </article></li>;
    })}</ul>
  </section>;
}
