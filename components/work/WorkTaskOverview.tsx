import type { WorkTaskCard } from "@/lib/work-read-model";
import { dueWords, hoursText, statusLabel } from "@/lib/work-labels";

/** Read-only facts for one authorized task, shown inside the task sheet (spec B3).
 * Caller supplies an already scoped card; this is not an authorization boundary. */
export function WorkTaskFacts({ task, today, people }: { task: WorkTaskCard; today: string; people?: readonly string[] | null }) {
  const closed = task.status === "approved" || task.status === "done";
  const due = dueWords(task.dueDate, today, closed);
  return <div className="space-y-2">
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 break-words text-sm">
      <dt className="text-muted">สถานะ</dt><dd><StatusBadge status={task.status} /></dd>
      <dt className="text-muted">โปรเจกต์</dt><dd>{task.projectName}</dd>
      <dt className="text-muted">กำหนดส่ง</dt><dd className={due.overdue ? "font-semibold text-red-700" : ""}>{due.text}</dd>
      <dt className="text-muted">ประมาณการทั้งงาน</dt><dd>{hoursText(task.estimateMinutes)}</dd>
      <dt className="text-muted">แผนสัปดาห์นี้</dt><dd>{hoursText(task.plannedMinutes)}</dd>
      <dt className="text-muted">รายงานสัปดาห์นี้</dt><dd>{hoursText(task.reportedMinutes)}</dd>
      {task.assigneeCount !== null && <><dt className="text-muted">ผู้รับผิดชอบ</dt><dd>{people && people.length ? people.join(", ") : task.assigneeCount + " คน"}</dd></>}
    </dl>
    {task.stale && <p className="text-xs text-[#7a5200]">ไม่มีการอัปเดตอย่างน้อย 24 ชั่วโมง</p>}
    <p className="text-xs text-muted">เวลาไทย · เวลาที่รายงานไม่ใช่เวลาที่อนุมัติหรือข้อมูลเงินเดือน</p>
  </div>;
}

const TONE: Record<string, string> = {
  blocked: "bg-rose-soft text-red-800", revision: "bg-amber-soft text-[#7a5200]",
  review: "bg-grape-soft text-grape", approved: "bg-mint-soft text-emerald-800", done: "bg-mint-soft text-emerald-800",
  in_progress: "bg-brand-soft text-gold",
};
/** Status as a word, never colour alone (spec B2/B9). */
export function StatusBadge({ status }: { status: string }) {
  return <span className={"inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold " + (TONE[status] ?? "bg-sand text-ink")}>{statusLabel(status)}</span>;
}
