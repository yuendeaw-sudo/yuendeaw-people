import type { WorkTaskCard } from "@/lib/work-read-model";
import { dueWords, estimateText, hoursText, statusLabel } from "@/lib/work-labels";
import { isClosedStatus } from "@/lib/work-status";

/** Read-only facts for one authorized task, shown inside the task sheet (spec B3).
 * Caller supplies an already scoped card; this is not an authorization boundary.
 * R5-2: plan and report hours are for the viewed week, so the labels name that week
 * (weekPhrase: "สัปดาห์หน้า", "สัปดาห์ 11–17 ม.ค.") instead of a fixed "สัปดาห์นี้". */
export function WorkTaskFacts({ task, today, people, week = "สัปดาห์นี้" }: { task: WorkTaskCard; today: string; people?: readonly string[] | null; week?: string }) {
  const closed = isClosedStatus(task.status);
  const due = dueWords(task.dueDate, today, closed);
  return <div className="space-y-2">
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 break-words text-sm">
      <dt className="text-muted">สถานะ</dt><dd><StatusBadge status={task.status} blocked={task.blocked && task.status !== "blocked"} /></dd>
      {task.blockedReason && <><dt className="text-muted">ติดปัญหาเพราะ</dt><dd data-work-blocked-reason="" className="whitespace-pre-line font-semibold text-red-800">{task.blockedReason}</dd></>}
      <dt className="text-muted">โปรเจกต์</dt><dd>{task.projectName}</dd>
      <dt className="text-muted">กำหนดส่ง</dt><dd className={due.overdue ? "font-semibold text-red-700" : ""}>{due.text}</dd>
      <dt className="text-muted">ประมาณการทั้งงาน</dt><dd data-task-estimate="">{estimateText(task.estimateMinutes)}</dd>
      <dt className="text-muted">แผน{week}</dt><dd>{hoursText(task.plannedMinutes)}</dd>
      <dt className="text-muted">รายงาน{week}</dt><dd>{hoursText(task.reportedMinutes)}</dd>
      {task.assigneeCount !== null && <><dt className="text-muted">ผู้รับผิดชอบ</dt><dd>{people && people.length ? people.join(", ") : task.assigneeCount + " คน"}</dd></>}
    </dl>
    {task.stale && <p className="text-xs text-amber-ink">ไม่มีการอัปเดตอย่างน้อย 24 ชั่วโมง</p>}
    <p className="text-xs text-muted">เวลาไทย · เวลาที่รายงานไม่ใช่เวลาที่อนุมัติหรือข้อมูลเงินเดือน</p>
  </div>;
}

const TONE: Record<string, string> = {
  blocked: "bg-rose-soft text-red-800", revision: "bg-amber-soft text-amber-ink",
  review: "bg-grape-soft text-grape", approved: "bg-mint-soft text-emerald-800", done: "bg-mint-soft text-emerald-800",
  in_progress: "bg-brand-soft text-gold",
  // Workroom values (P1-00): same tones as their nearest legacy value until RAINBOW's P1-01 colours.
  waiting: "bg-brand-soft text-gold", changes_requested: "bg-amber-soft text-amber-ink", cancelled: "bg-sand text-muted line-through",
};
/** Status as a word, never colour alone (spec B2/B9). blocked adds the "ติดปัญหา" flag
 * (Workroom is_blocked) as its own word and icon; the status itself does not change. */
export function StatusBadge({ status, blocked = false }: { status: string; blocked?: boolean }) {
  return <>
    <span className={"inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold " + (TONE[status] ?? "bg-sand text-ink")}>{statusLabel(status)}</span>
    {blocked && <span data-work-blocked-flag="" className="inline-flex items-center rounded-full bg-rose-soft px-2 py-0.5 text-xs font-semibold text-red-800">⚠ ติดปัญหา</span>}
  </>;
}
