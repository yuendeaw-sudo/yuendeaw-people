"use client";
import type { ReactNode } from "react";
import { StatusBadge } from "./WorkTaskOverview";
import { EmptyStart } from "./WorkTeam";
import { dueLabel } from "@/lib/work-labels";
import { PROGRESS_FOLDED, isLateTask, lateDays, type BoardTask, type ProgressGroup, type ProgressGroupKey } from "@/lib/work-board";
import { isClosedStatus } from "@/lib/work-status";

const TITLE: Record<ProgressGroupKey, string> = {
  blocked: "ติดปัญหา", review: "รอพี่ตรวจ", noone: "ยังไม่มีคนทำ", doing: "กำลังทำ", notStarted: "ยังไม่เริ่ม", done: "เสร็จแล้ว", cancelled: "ยกเลิก",
};
const DOT: Record<ProgressGroupKey, string> = {
  blocked: "bg-red-600", review: "bg-amber", noone: "bg-brand", doing: "bg-ink/70", notStarted: "bg-sand", done: "bg-mint", cancelled: "bg-muted/40",
};
type Summary = { blocked: number; review: number; noone: number; late: number; lateReview: number };

/** Due words for the overview (L6): late work sent for a check still counts as late, with a "รอตรวจ" badge. */
function Due({ task, today }: { task: BoardTask; today: string }) {
  const closed = isClosedStatus(task.status);
  if (isLateTask(task, today)) return <span data-task-late={task.status === "review" ? "review" : ""} className="inline-flex flex-wrap items-center gap-1 font-semibold text-red-700">
    เลย {lateDays(task, today)} วัน{task.status === "review" && <span className="rounded-full bg-amber-soft px-1.5 py-0.5 text-[11px] text-amber-ink">รอตรวจ</span>}</span>;
  return <span data-task-due="">{dueLabel(task.dueDate, today, closed).text}</span>;
}
function Row({ task, today, who, onOpen, onAssign }: { task: BoardTask; today: string; who: string; onOpen: (t: BoardTask) => void; onAssign?: (t: BoardTask) => void }) {
  const canAssign = onAssign && (task.option?.allowed.includes("assign") ?? false);
  return <li><article aria-label={task.title} data-progress-task={task.id} className="flex items-center gap-2 rounded-xl border border-sand bg-surface p-3 shadow-card">
    <button type="button" onClick={() => onOpen(task)} className="block min-h-11 min-w-0 flex-1 text-left">
      <span className="line-clamp-2 break-words font-semibold">{task.title}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <StatusBadge status={task.status} blocked={task.blocked && task.status !== "blocked"} />
        <span className={who ? "" : "font-semibold text-amber-ink"}>{who || "ยังไม่มีคนทำ"}</span>
        <Due task={task} today={today} />
      </span>
      {task.blocked && task.blockedReason && <span className="mt-1 block break-words text-xs text-red-700">⚠ {task.blockedReason}</span>}
    </button>
    {canAssign && <button type="button" onClick={() => onAssign!(task)} aria-label={"เลือกคนทำ " + task.title}
      className="min-h-11 shrink-0 rounded-full bg-brand px-3 text-sm font-semibold text-ink">เลือกคนทำ</button>}
  </article></li>;
}

/** "งานถึงไหน" (P1-03, PM): every task in one group, the groups in a fixed order
 * ติดปัญหา → รอพี่ตรวจ → ยังไม่มีคนทำ → กำลังทำ → ยังไม่เริ่ม → เสร็จแล้ว (folded; cancelled folded too). */
export function WorkProgress({ groups, summary, today, names, empty, noPeople, addPeople, onOpen, onAssign, onCreate }: {
  groups: readonly ProgressGroup[]; summary: Summary; today: string; names: (t: BoardTask) => string;
  empty: boolean; noPeople: boolean; addPeople?: ReactNode;
  onOpen: (t: BoardTask) => void; onAssign: (t: BoardTask) => void; onCreate?: () => void;
}) {
  const banner = noPeople && <div role="note" data-work-no-people="" className="space-y-2 rounded-xl border border-dashed border-sand bg-surface p-4">
    <p className="font-semibold">โปรเจกต์นี้ยังไม่มีคนในทีม</p>
    <p className="text-sm text-muted">เพิ่มคนเข้าโปรเจกต์ก่อน แล้วค่อยเลือกคนทำงาน งานที่สร้างตอนนี้จะรอคนทำไว้ก่อน</p>
    {addPeople}
  </div>;
  if (empty) return <section aria-labelledby="work-focus-heading" data-work-progress="empty" className="space-y-3">{banner}<EmptyStart onCreate={onCreate} /></section>;
  const chips: [string, number, string, string?][] = ([
    ["ติดปัญหา", summary.blocked, DOT.blocked],
    ["เลยกำหนด", summary.late, "bg-red-600", summary.lateReview > 0 ? "รวมรอตรวจ " + summary.lateReview : undefined],
    ["รอพี่ตรวจ", summary.review, DOT.review],
    ["ยังไม่มีคนทำ", summary.noone, DOT.noone],
  ] as [string, number, string, string?][]).filter(([, n]) => n > 0);
  return <section aria-labelledby="work-progress-heading" data-work-progress="" className="space-y-4">
    <h2 id="work-progress-heading" className="sr-only">งานถึงไหน</h2>
    {banner}
    {chips.length > 0 ? <ul aria-label="สรุป" data-progress-summary="" className="flex flex-wrap gap-2">{chips.map(([label, n, dot, sub]) =>
      <li key={label} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-sand bg-surface px-3 text-sm font-semibold">
        <span aria-hidden="true" className={"h-2 w-2 rounded-full " + dot} />{label + " " + n}{sub && <span data-late-review="" className="font-normal text-muted">· {sub}</span>}</li>)}</ul>
      : <p data-progress-summary="calm" className="text-sm font-semibold text-emerald-800">✓ ไม่มีงานติดปัญหา ไม่มีงานเลยกำหนด</p>}
    {groups.map(g => {
      const list = <ul className="space-y-2">{g.tasks.map(t => <Row key={t.id} task={t} today={today} who={names(t)} onOpen={onOpen} onAssign={g.key === "noone" ? onAssign : undefined} />)}</ul>;
      const head = <><span aria-hidden="true" className={"h-2.5 w-2.5 shrink-0 rounded-full " + DOT[g.key]} />{TITLE[g.key]} <span className="font-normal text-muted">{g.tasks.length}</span></>;
      return PROGRESS_FOLDED.includes(g.key)
        ? <details key={g.key} data-progress-group={g.key} className="rounded-xl border border-sand px-3">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">{head}</summary><div className="pb-3">{list}</div></details>
        : <section key={g.key} data-progress-group={g.key} aria-labelledby={"work-progress-" + g.key} className="space-y-2">
          <h3 id={"work-progress-" + g.key} className="flex items-center gap-2 text-sm font-semibold">{head}</h3>{list}</section>;
    })}
  </section>;
}
