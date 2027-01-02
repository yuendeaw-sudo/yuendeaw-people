// One set of Work words for every screen (spec B6/B7). Presentation only:
// transitions and permissions stay in lib/work-commands.ts and SQL.
import { nextWorkStatuses, type WorkCommandMode } from "./work-commands";
import type { StatusSet, WorkStatus } from "./work-status";

// P1-00: words for both status sets (SCHEMA 3.1). Legacy values keep today's words so
// nothing changes on screen before 0038; "backlog" moves to "รอวางแผน" with P1-01's screens.
export const STATUS_LABEL: Record<WorkStatus, string> = {
  backlog: "งานใหม่", ready: "พร้อมทำ", in_progress: "กำลังทำ", review: "รอตรวจ",
  revision: "ส่งกลับแก้", approved: "ผ่านแล้ว", done: "เสร็จ", blocked: "ติดปัญหา",
  todo: "ต้องทำ", waiting: "รอคนอื่น", changes_requested: "ส่งกลับแก้", cancelled: "ยกเลิก",
};
export const statusLabel = (status: string) => (STATUS_LABEL as Record<string, string>)[status] ?? status;

export type KanbanColumn = "todo" | "doing" | "review" | "done";
export const KANBAN_COLUMNS: readonly { id: KanbanColumn; label: string }[] = [
  { id: "todo", label: "ต้องทำ" }, { id: "doing", label: "กำลังทำ" },
  { id: "review", label: "รอตรวจ" }, { id: "done", label: "เสร็จ" },
];
/** Board column (SCHEMA 3.1). Workroom: waiting and changes_requested sit in "กำลังทำ".
 * cancelled is on no column (null): the board lists it behind "ดูงานที่ยกเลิก (n)" under
 * "เสร็จ", so no task disappears. The full filter stays in P1-10. */
export function kanbanColumn(status: string): KanbanColumn | null {
  if (status === "cancelled") return null;
  if (status === "in_progress" || status === "waiting" || status === "changes_requested") return "doing";
  if (status === "review" || status === "revision") return "review";
  if (status === "approved" || status === "done") return "done";
  return "todo";
}
export const cancelledLink = (count: number) => "ดูงานที่ยกเลิก (" + count + ")";

/** Words for moving a task to a status, shown on buttons and in the undo bar. */
const ACTION_LABEL: Record<string, string> = {
  ready: "พร้อมทำ", in_progress: "เริ่ม ▶", review: "ส่งตรวจ", revision: "ส่งกลับแก้",
  approved: "ผ่าน ✓", done: "ปิดงาน", blocked: "ติดปัญหา",
  todo: "พร้อมทำ", waiting: "รอคนอื่น", changes_requested: "ส่งกลับแก้", cancelled: "ยกเลิกงาน", backlog: "กลับไปรอวางแผน",
};
/** direct: in_progress → done for work that needs no check (0039); the command says so to the server. */
export type StatusAction = { status: string; label: string; direct?: boolean };
/** Words for the flag command (P1-01): the same button edits or clears a flag that is already up. */
export const flagLabel = (blocked: boolean) => blocked ? "แก้/ปลดป้ายติดปัญหา" : "ติดปัญหา…";
const action = (status: string, label = ACTION_LABEL[status] ?? statusLabel(status)): StatusAction => ({ status, label });

/** Card buttons derived only from the existing nextWorkStatuses(); never adds a transition.
 * primary: the one main button. secondary: other moves (except "blocked", which lives in ⋯).
 * waiting: text shown instead of a button (employee review).
 * set: the server's status set (P1-00). Workroom has no "blocked" move: the "ติดปัญหา" flag is its
 * own command (op "blocked" → work_set_blocked, P1-01) and needs a reason, so it opens the task sheet. */
export function statusActions(mode: WorkCommandMode, status: string, set: StatusSet = "legacy", ownWork = false, directDone = false): { primary: StatusAction | null; secondary: StatusAction[]; block: StatusAction | null; waiting: string | null } {
  const direct = set === "workroom" && directDone && status === "in_progress";
  const next = nextWorkStatuses(mode, status, set, ownWork, direct).filter(s => !(direct && s === "review"));
  const has = (s: string) => next.includes(s);
  let primary: StatusAction | null = null;
  if (set === "workroom") {
    if (status === "backlog" && has("todo")) primary = action("todo");
    else if (status === "todo" && has("in_progress")) primary = action("in_progress");
    else if (direct && has("done")) primary = { status: "done", label: "เสร็จแล้ว ✓", direct: true };
    else if (status === "in_progress" && has("review")) primary = action("review");
    else if (status === "waiting" && has("in_progress")) primary = action("in_progress", "กลับมาทำ");
    else if (status === "changes_requested" && has("review")) primary = action("review", "ส่งตรวจอีกครั้ง");
    else if (status === "review" && has("done")) primary = action("done", "ผ่าน ✓");
    const word: Record<string, string> = { in_progress: status === "review" ? "ถอนการส่งตรวจ" : status === "done" ? "เปิดงานใหม่" : ACTION_LABEL.in_progress, backlog: status === "cancelled" ? "กู้คืนงาน" : ACTION_LABEL.backlog };
    const secondary = next.filter(s => s !== primary?.status).map(s => action(s, word[s]));
    // D6: a PM who does this work waits for another PM or the Work owner.
    const waiting = status === "review" && !primary ? (mode === "manager" && ownWork ? WORK_TEXT.waitingOtherReview : WORK_TEXT.waitingReview) : null;
    return { primary, secondary, block: null, waiting };
  }
  if (status === "backlog" && has("ready")) primary = action("ready");
  else if (status === "ready" && has("in_progress")) primary = action("in_progress");
  else if (status === "in_progress" && has("review")) primary = action("review");
  else if (status === "revision" && has("in_progress")) primary = action("in_progress", "แก้ต่อ");
  else if (status === "blocked" && has("in_progress")) primary = action("in_progress", "กลับมาทำ");
  else if (status === "review" && has("approved")) primary = action("approved");
  else if (status === "approved" && has("done")) primary = action("done");
  const block = has("blocked") ? action("blocked") : null;
  const secondary = next.filter(s => s !== primary?.status && s !== "blocked").map(s =>
    s === "ready" && status === "blocked" ? action(s, "กลับไปพร้อมทำ") : action(s));
  const waiting = status === "review" && !primary ? "รอหัวหน้าตรวจ" : null;
  return { primary, secondary, block, waiting };
}
/** Text for the undo bar: "ย้ายไป กำลังทำ". */
export const moveLabel = (status: string) => "ย้ายไป " + statusLabel(status);

// ---------- hours ----------
export const minutesToHours = (minutes: number) => Number((minutes / 60).toFixed(2));
export function hoursText(minutes: number | null): string {
  if (minutes === null) return "ไม่ทราบ";
  if (minutes > 0 && minutes < 60 && minutes % 15 !== 0) return minutes + " น.";
  return minutesToHours(minutes) + " ชม.";
}
/** P1-02 (0039): hours set on a task or a person are optional. Empty is "ยังไม่มีข้อมูล", never "0 ชม."
 * (hoursText(null) stays "ไม่ทราบ" for unknown capacity). `label` adds the word for places without a heading. */
export function estimateText(minutes: number | null, label = false): string {
  if (minutes === null) return label ? "ชั่วโมง: ยังไม่มีข้อมูล" : "ยังไม่มีข้อมูล";
  return hoursText(minutes);
}
/** Hours (step 0.25 in the UI) to whole minutes for buildWorkRpc. Returns null when not a number. */
export function hoursToMinutes(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const minutes = Math.round(Number(text) * 60);
  return Number.isSafeInteger(minutes) ? minutes : null;
}

// ---------- dates (all values are Bangkok calendar dates "YYYY-MM-DD") ----------
const DAY_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const utc = (date: string) => Date.parse(date + "T00:00:00Z");
const parts = (date: string) => { const d = new Date(utc(date)); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), w: d.getUTCDay() }; };
export const dayShort = (date: string) => DAY_SHORT[parts(date).w];
export const dateShort = (date: string) => { const p = parts(date); return DAY_SHORT[p.w] + " " + p.d + " " + MONTH_SHORT[p.m]; };
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86400000);

/** "วันนี้", "พรุ่งนี้", "ศ. 26 ธ.ค.", or "เลยกำหนด 2 วัน" for an open task past due. */
export function dueWords(due: string | null, today: string, closed = false): { text: string; overdue: boolean } {
  if (!due) return { text: "ยังไม่กำหนดส่ง", overdue: false };
  const diff = daysBetween(today, due);
  if (diff < 0 && !closed) return { text: "เลยกำหนด " + -diff + " วัน", overdue: true };
  if (diff === 0) return { text: "วันนี้", overdue: false };
  if (diff === 1) return { text: "พรุ่งนี้", overdue: false };
  return { text: dateShort(due), overdue: false };
}

/** "22–28 ธ.ค." or "29 ธ.ค. – 4 ม.ค."; adds the Buddhist year when it is not the current year. */
export function weekRange(weekStart: string, today?: string): string {
  const a = parts(weekStart), end = new Date(utc(weekStart) + 6 * 86400000).toISOString().slice(0, 10), b = parts(end);
  const range = a.m === b.m ? a.d + "–" + b.d + " " + MONTH_SHORT[b.m] : a.d + " " + MONTH_SHORT[a.m] + " – " + b.d + " " + MONTH_SHORT[b.m];
  const year = today ? parts(today).y : null;
  return year !== null && b.y !== year ? range + " " + (b.y + 543) : range;
}
export function weekName(week: string, todayWeek: string | null): string {
  if (!todayWeek) return "สัปดาห์";
  const diff = daysBetween(todayWeek, week) / 7;
  return diff === 0 ? "สัปดาห์นี้" : diff === 1 ? "สัปดาห์หน้า" : diff === -1 ? "สัปดาห์ก่อน" : "สัปดาห์";
}
/** Monday of the week that holds a Bangkok calendar date. */
export function mondayOf(date: string): string {
  return new Date(utc(date) - ((parts(date).w + 6) % 7) * 86400000).toISOString().slice(0, 10);
}
/** The viewed week in words for sentences: "สัปดาห์หน้า", or "สัปดาห์ 11–17 ม.ค." when it has no short name. */
export function weekPhrase(week: string, todayWeek: string | null): string {
  const name = weekName(week, todayWeek);
  return name === "สัปดาห์" ? "สัปดาห์ " + weekRange(week, todayWeek ?? undefined) : name;
}
/** Load figures cover only the selected project until cross-project load is decided (A3). */
export const PROJECT_ONLY = "(เฉพาะโปรเจกต์นี้)";

// ---------- load words (B4) ----------
/** "day" = the week is not over but one day is (light red like the red day cell, R4-2). */
export type LoadTone = "ok" | "good" | "warn" | "day" | "over" | "unknown";
/** ratio = planned / available (hours put on days). totalRatio also counts pending hours. */
export type LoadInfo = { label: string; tone: LoadTone; ratio: number | null; totalRatio: number | null; rank: number };
type LoadDay = { date: string; overloaded: boolean | null };
/** Words only; never a score. rank is for "overloaded first" ordering, not a ranking of people.
 * pending = hours already assigned on open tasks but not put on any day yet ("ค้างยังไม่ลงวัน").
 * "ล้นแล้ว" stays about planned days only; planned + pending over the available time is "อาจล้น".
 * rank 0 = hours on days already over (the week, or one day: "ล้นวัน…"); rank 1 = "อาจล้น" only. */
export function loadInfo(planned: number | null, available: number | null, days: readonly LoadDay[] = [], pending = 0): LoadInfo {
  if (planned === null || available === null) return { label: "ยังประเมินไม่ได้", tone: "unknown", ratio: null, totalRatio: null, rank: 3 };
  if (available === 0) {
    if (planned > 0) return { label: "ล้นแล้ว", tone: "over", ratio: null, totalRatio: null, rank: 0 };
    return pending > 0 ? { label: "อาจล้น", tone: "warn", ratio: null, totalRatio: null, rank: 1 } : { label: "ไม่มีเวลาทำงาน", tone: "unknown", ratio: null, totalRatio: null, rank: 3 };
  }
  const ratio = planned / available, totalRatio = (planned + pending) / available;
  if (ratio > 1) return { label: "ล้นแล้ว", tone: "over", ratio, totalRatio, rank: 0 };
  const day = days.find(d => d.overloaded === true);
  // R3-3: a day already over (red cell) is over now, so it ranks and counts with "ล้นแล้ว".
  // R4-2: light red tone like the red day cell; the counting rule (rank 0) is unchanged.
  if (day) return { label: "ล้นวัน" + dayShort(day.date), tone: "day", ratio, totalRatio, rank: 0 };
  if (totalRatio > 1) return { label: "อาจล้น", tone: "warn", ratio, totalRatio, rank: 1 };
  if (totalRatio >= 0.7) return { label: "กำลังดี", tone: "good", ratio, totalRatio, rank: 2 };
  return { label: "รับเพิ่มได้", tone: "ok", ratio, totalRatio, rank: 2 };
}
/** Warning text before assigning; warns but never blocks (spec B5).
 * week is the viewed week in words (weekPhrase), never a fixed "สัปดาห์นี้" (A2).
 * Counts planned + pending + the change about to be made (A1). addMinutes is only the
 * difference from this person's current allocation, never the whole allocation (N3);
 * it is negative when hours go down (R3-4). A cut only removes hours not on a day yet:
 * at most cutLimit (this task's own pending hours), and the pending total never goes below 0.
 * Hours on days already over → "ล้นแล้ว" like the badge (R3-5); otherwise the overflow comes
 * from hours not on a day yet (pending or these new hours), so it is "อาจล้น" (N2).
 * When one day is already over (badge "ล้นวัน…"), the warning starts with the same words so
 * the badge and the warning never disagree (R4-2).
 * R5-5: "อาจล้นสัปดาห์หน้าอยู่แล้ว 4 ชม." reads as one phrase; a space stays only after a date
 * range ("สัปดาห์ 11–17 ม.ค. อยู่แล้ว"). */
export function assignWarning(planned: number | null, available: number | null, days: readonly LoadDay[], addMinutes: number, week: string, pending = 0, cutLimit = Infinity): string | null {
  if (planned === null || available === null) return null;
  const cut = addMinutes < 0 ? Math.min(-addMinutes, Math.max(0, cutLimit), Math.max(0, pending)) : 0;
  const change = addMinutes < 0 ? -cut : addMinutes;
  const before = planned + pending - available, after = planned + Math.max(0, pending + change) - available;
  const sure = planned > available;
  const day = days.find(d => d.overloaded === true);
  const dayOver = day ? "ล้นวัน" + dayShort(day.date) + " อยู่แล้ว" : null;
  if (after > 0) {
    const tail = addMinutes > 0 ? (sure || before > 0 ? " · ครั้งนี้เพิ่ม " + hoursText(addMinutes) : "")
      : addMinutes < 0 ? " · ครั้งนี้ลด " + hoursText(-addMinutes) + (cut < -addMinutes ? " (ชั่วโมงที่ลงวันแล้วยังนับอยู่)" : "")
      : " · ครั้งนี้ไม่เพิ่มชั่วโมง";
    const head = sure ? "ล้นแล้ว" + week + (addMinutes === 0 ? " เกิน " : addMinutes > 0 ? " · รวมงานนี้เกิน " : " · ลดแล้วยังเกิน ") + hoursText(after)
      : addMinutes === 0 ? "อาจล้น" + week + (/[\u0E00-\u0E7F]$/.test(week) ? "" : " ") + "อยู่แล้ว " + hoursText(after)
      : "อาจล้น" + week + " " + hoursText(after) + " ถ้ารวมชั่วโมงที่ยังไม่ลงวัน";
    return (dayOver && !sure ? dayOver + " · " : "") + head + tail + " " + PROJECT_ONLY;
  }
  return dayOver ? dayOver + " " + PROJECT_ONLY : null;
}
/** R3-2: a due date next to hours reads like a day the work sits on, so it says "ส่ง".
 * R4-3: on a closed task "ส่ง …" reads like "already sent", so it says "กำหนดส่ง …". */
export function dueLabel(due: string | null, today: string, closed = false): { text: string; overdue: boolean } {
  const d = dueWords(due, today, closed);
  if (!due || d.overdue) return d;
  const word = closed ? "กำหนดส่ง" : "ส่ง";
  return { text: d.text === "วันนี้" || d.text === "พรุ่งนี้" ? word + d.text : word + " " + d.text, overdue: false };
}
/** R3-1: pieces of a sentence that must not break across lines: "(เฉพาะโปรเจกต์นี้)" (Thai word
 * breaking split it mid-word) and a number with its unit ("22 ชม."). R4-1: also "ครั้งนี้"
 * (split as "ครั้ง/นี้ลด" at 390). R5-1: also "ยังไม่ลงวัน" / "ลงวัน" (split as "ยังไม่ลง/วัน"
 * at 360). Odd indexes are the kept pieces. */
export function keepTogether(text: string): string[] {
  return text.split(/(\(เฉพาะโปรเจกต์นี้\)|ครั้งนี้|(?:ยังไม่)?ลงวัน|\d+(?:\.\d+)? (?:ชม\.|น\.))/);
}
/** R5-6: the hours box starts at what this person holds now, else the task estimate. */
export function assignHoursHint(allocationMinutes: number | null | undefined): string {
  return allocationMinutes != null ? "ค่าเริ่มต้น = ชั่วโมงที่มอบไว้ตอนนี้ " + hoursText(allocationMinutes) : "ค่าเริ่มต้น = ประมาณการของงาน";
}
/** R5-5: the app's own words for hours that cannot be assigned (empty, 0, below 0.25, too many). */
export function assignHoursProblem(value: string, maxHours = 1680): string | null {
  const minutes = hoursToMinutes(value);
  return minutes === null || minutes < 15 || minutes > maxHours * 60 ? "ใส่ชั่วโมงเป็นตัวเลข ตั้งแต่ 0.25 ถึง " + maxHours + " ชม." : null;
}

// ---------- messages (B7/B8) ----------
export const WORK_TEXT = {
  invalidProject: "เปิดโปรเจกต์นี้ไม่ได้ อาจไม่มีสิทธิ์แล้ว",
  backToWork: "กลับไปหน้างาน",
  directoryFailed: "โหลดรายการโปรเจกต์ไม่สำเร็จ",
  retry: "ลองใหม่",
  noProject: "ยังไม่มีโปรเจกต์ที่คุณอยู่ ขอให้หัวหน้าเพิ่มชื่อคุณเข้าโปรเจกต์",
  saved: "บันทึกแล้ว ✓",
  disabled: "ระบบงานยังไม่เปิดใช้",
  emptyBoard: "โต๊ะว่าง ☕ ยังไม่มีงานในสัปดาห์นี้",
  waitingReview: "รอหัวหน้าตรวจ",
  waitingOtherReview: "รอหัวหน้าคนอื่นตรวจ (คุณเป็นคนทำงานนี้)",
  statusUnknown: "ยังยืนยันรุ่นของระบบงานไม่ได้ จึงซ่อนปุ่มเปลี่ยนสถานะไว้ก่อน กรุณาโหลดหน้าใหม่",
} as const;
export const CELEBRATIONS = ["ปิดไปอีกงาน! 🎉", "เคลียร์! ไปเติมกาแฟได้ ☕", "เยี่ยม งานนี้จบแล้ว ✨"] as const;
/** Server-side messages are kept short; map internal gate text to user words. */
export function userMessage(message: string): string {
  return message === "QA disabled" ? WORK_TEXT.disabled : message;
}
