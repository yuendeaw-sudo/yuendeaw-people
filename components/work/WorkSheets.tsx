"use client";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Modal, ModalTitle } from "@/components/Modal";
import { WorkTaskFacts } from "./WorkTaskOverview";
import { LoadBadge } from "./WorkWeeklyGrid";
import { PROJECT_ONLY, WORK_TEXT, assignHoursHint, flagLabel, assignHoursProblem, assignWarning, dateShort, hoursText, hoursToMinutes, kanbanColumn, keepTogether, minutesToHours, mondayOf, statusActions, type StatusAction } from "@/lib/work-labels";
import type { AssignCandidate, BoardTask } from "@/lib/work-board";
import { BLOCKED_REASON_MAX, type WorkCommandMode, type WorkOperation } from "@/lib/work-commands";
import type { WorkOption } from "@/lib/work-form-options";
import { hasTaskFields, isClosedStatus } from "@/lib/work-status";

/** Runs one command, then the workspace reloads. Resolves to null when saved, else a message.
 * saved: optional words for the notice, e.g. "มอบให้ … 8 ชม. แล้ว ✓" (default WORK_TEXT.saved). */
export type RunWork = (op: WorkOperation, input: Record<string, string>, saved?: string) => Promise<string | null>;

const field = "block min-h-11 w-full min-w-0 rounded-lg border border-sand bg-white px-3 text-base";
const labelCls = "block space-y-1 text-sm font-medium";
const primaryBtn = "min-h-11 rounded-full bg-ink px-4 text-sm font-semibold text-white disabled:opacity-50";
const quietBtn = "min-h-11 rounded-full border border-sand bg-surface px-4 text-sm font-semibold disabled:opacity-50";
const note = "text-xs text-muted";
const addDays = (date: string, n: number) => new Date(Date.parse(date + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

/** Bottom sheet on phones, right-hand panel from 1024px. Esc/backdrop close; focus returns to the opener. */
export function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  return <Modal variant="sheet" onClose={onClose}>
    <div data-work-sheet="" className="relative w-full max-h-[90vh] overflow-y-auto rounded-t-2xl bg-surface p-4 pb-8 shadow-card lg:max-h-none lg:w-[28rem] lg:rounded-none">
      <div className="mb-3 flex items-start justify-between gap-3">
        <ModalTitle className="min-w-0 break-words text-lg font-bold">{title}</ModalTitle>
        <button type="button" onClick={onClose} className={quietBtn + " shrink-0"}>ปิด</button>
      </div>
      {children}
    </div>
  </Modal>;
}

function useSend(run: RunWork, done: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  async function send(op: WorkOperation, input: Record<string, string>, saved?: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const message = await run(op, input, saved);
      if (message === null) done(); else setError(message);
    } finally { lock.current = false; setBusy(false); }
  }
  return { busy, error, setError, send };
}
function Problem({ error }: { error: string | null }) {
  return error ? <p role="alert" className="rounded-lg bg-rose-soft p-2 text-sm text-red-800">{error}</p> : null;
}
/** Hours (step 0.25) → whole minutes as the RPC string, or an error. */
function minutesFrom(value: FormDataEntryValue | null, min: number, maxHours: number): string | { error: string } {
  const minutes = hoursToMinutes(typeof value === "string" ? value : "");
  if (minutes === null || minutes < min || minutes > maxHours * 60) return { error: "ใส่ชั่วโมงเป็นตัวเลข " + (min ? "ตั้งแต่ 0.25" : "ตั้งแต่ 0") + " ถึง " + maxHours + " ชม." };
  return String(minutes);
}
function HoursInput({ label, value, onChange, max, min = 0.25, name = "hours", hint, describedBy, invalid, optional = false }: { label: string; value: string; onChange: (v: string) => void; max: number; min?: number; name?: string; hint?: string; describedBy?: string; invalid?: boolean; optional?: boolean }) {
  return <label className={labelCls}><span>{label}</span>
    <input className={field} type="number" inputMode="decimal" name={name} required={!optional} min={min} max={max} step={0.25} value={value} onChange={e => onChange(e.target.value)}
      aria-describedby={describedBy} aria-invalid={invalid || undefined} />
    {hint && <span className={"block font-normal " + note}>{hint}</span>}
  </label>;
}
/** Due: date first, time optional (18:00 when empty). Start stays optional. */
function DueFields({ due, start, withStart }: { due: string; start?: string; withStart?: boolean }) {
  return <>
    <div className="grid grid-cols-[1fr_auto] gap-2">
      <label className={labelCls}><span>กำหนดส่ง</span><input className={field} type="date" name="dueDate" defaultValue={due.slice(0, 10)} min="1900-01-01" max="9998-12-31" /></label>
      <label className={labelCls}><span>เวลา</span><input className={field + " w-28"} type="time" name="dueTime" defaultValue={due ? due.slice(11, 16) : "18:00"} /></label>
    </div>
    {withStart && <label className={labelCls}><span>เริ่ม (ไม่ใส่ก็ได้)</span><input className={field} type="datetime-local" name="start" defaultValue={start ?? ""} /></label>}
    <p className={note}>เวลาไทย · ไม่ใส่เวลา = 18:00 · ลบวันที่ = ไม่กำหนดส่ง</p>
  </>;
}
function dueFrom(data: FormData) {
  const date = String(data.get("dueDate") ?? "").trim(), time = String(data.get("dueTime") ?? "").trim() || "18:00";
  return date ? date + "T" + time : "";
}

// ---------- task detail ----------
export type Panel = "editOwn" | "reschedule" | "unassign" | "plan" | "report" | "blocked";
const OPS: [WorkOperation, string][] = [["blocked", "ติดปัญหา…"], ["editOwn", "แก้ไข"], ["reschedule", "เปลี่ยนกำหนดส่ง"], ["assign", "มอบหมาย"], ["unassign", "ถอนผู้รับผิดชอบ"], ["plan", "จัดเวลารายวัน"], ["report", "บันทึกเวลา"]];

/** P1-03: where the work is, in 4 steps (ยังไม่เริ่ม → กำลังทำ → รอตรวจ → เสร็จ). Work that needs no
 * check (0039) says "ไม่ต้องตรวจ" on step 3. Cancelled work has no step. */
export function TaskSteps({ status, requiresApproval }: { status: string; requiresApproval: boolean | null }) {
  const column = kanbanColumn(status);
  if (column === null) return <p data-task-steps="cancelled" className="mt-3 rounded-lg bg-sand/60 p-2 text-sm font-semibold text-muted">ยกเลิกแล้ว</p>;
  const steps = ["ยังไม่เริ่ม", "กำลังทำ", requiresApproval === false ? "ไม่ต้องตรวจ" : "รอตรวจ", "เสร็จ"];
  const at = ["todo", "doing", "review", "done"].indexOf(column);
  return <ol aria-label="ขั้นของงาน" data-task-steps={column} className="mt-3 grid grid-cols-4 gap-1">{steps.map((label, i) =>
    <li key={label} aria-current={i === at ? "step" : undefined} className="min-w-0 text-center">
      <span aria-hidden="true" className={"block h-1.5 rounded-full " + (i <= at ? (i === at ? "bg-brand" : "bg-ink/70") : "bg-sand")} />
      <span className={"mt-1 block break-words text-xs " + (i === at ? "font-bold text-ink" : "text-muted")}>{label}{i === at && <span className="sr-only"> (ตอนนี้)</span>}</span>
    </li>)}</ol>;
}
/** Adding people to a project (P1-03). Today only the Work owner can, on the settings page;
 * a PM adding people themselves waits for P1-04 (0040). */
export function AddPeople({ isOwner, projectId }: { isOwner: boolean; projectId: string }) {
  return isOwner ? <a data-add-people="" href={"/work/settings?project=" + encodeURIComponent(projectId)} className={quietBtn + " inline-flex items-center"}>+ เพิ่มคนในโปรเจกต์</a>
    : <p data-add-people="ask" className={note}>ขอให้เจ้าของระบบงานเพิ่มคนเข้าโปรเจกต์นี้</p>;
}
/** The pair that sits next to the main button (UX-NOTES): "ส่งกลับแก้" next to "ผ่าน ✓", "รอคนอื่น" next to "ส่งตรวจ". */
const paired = (status: string, next: string) => (status === "review" && (next === "changes_requested" || next === "revision")) || (status === "in_progress" && next === "waiting");

export function TaskSheet({ task, mode, today, weekStart, week, people, disabled, initialPanel, run, move, assign, onClose }: {
  task: BoardTask; mode: WorkCommandMode; today: string; weekStart: string; week: string; people: readonly string[] | null; disabled: boolean;
  initialPanel?: Panel | null; run: RunWork; move: (t: BoardTask, a: StatusAction) => void; assign: (t: BoardTask) => void; onClose: () => void;
}) {
  const [panel, setPanel] = useState<Panel | null>(initialPanel ?? null);
  const allowed = task.option?.allowed ?? [];
  const set = task.option?.statusSet ?? null;
  const actions = allowed.includes("status") && set ? statusActions(mode, task.status, set, task.option?.ownWork ?? false, task.option?.directDone ?? false) : null;
  const open = !isClosedStatus(task.status);
  // A PM on open work nobody has: the main button is "เลือกคนทำ"; status moves wait in the fold.
  const pick = mode === "manager" && open && task.people.length === 0 && allowed.includes("assign");
  const main = pick ? null : actions?.primary ?? null;
  const pair = main && actions ? actions.secondary.filter(a => paired(task.status, a.status)) : [];
  const rest = actions ? [...(pick && actions.primary ? [actions.primary] : []), ...actions.secondary.filter(a => !pair.includes(a)), ...(actions.block ? [actions.block] : [])] : [];
  // No main button (waiting for a check): the one or two moves left are shown, not folded.
  const unfold = !pick && !main;
  const ops = OPS.filter(([op]) => allowed.includes(op));
  const option = task.option;
  const go = (a: StatusAction) => { onClose(); move(task, a); };
  const moveBtn = (a: StatusAction, cls: string) => <button key={a.status} type="button" disabled={disabled} onClick={() => go(a)} className={cls}>{a.label}</button>;
  const waiting = actions?.waiting ?? (task.status === "review" ? WORK_TEXT.waitingReview : null);
  return <Sheet title={task.title} onClose={onClose}>
    <TaskSteps status={task.status} requiresApproval={option?.requiresApproval ?? null} />
    <div data-task-main="" className="mt-4 space-y-2">
      {pick && <button type="button" disabled={disabled} onClick={() => assign(task)} className={primaryBtn + " min-h-12 w-full text-base"}>เลือกคนทำ</button>}
      {main && <div role="group" aria-label="เปลี่ยนสถานะ" className="flex gap-2">
        {pair.map(a => moveBtn(a, quietBtn + " min-h-12 flex-1"))}
        {moveBtn(main, primaryBtn + " min-h-12 flex-[2] text-base")}
      </div>}
      {!main && !pick && waiting && <p data-task-waiting="" className="text-sm text-muted">{waiting}</p>}
      {unfold && rest.length > 0 && <div role="group" aria-label="เปลี่ยนสถานะ" className="flex flex-wrap gap-2">{rest.map(a => moveBtn(a, quietBtn + " flex-1"))}</div>}
      {!unfold && rest.length > 0 && <details data-task-more-status="" className="rounded-xl border border-sand px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">เปลี่ยนสถานะอื่น…</summary>
        <div role="group" aria-label="เปลี่ยนสถานะอื่น" className="flex flex-wrap gap-2 pb-3">{rest.map(a => moveBtn(a, quietBtn + " flex-1"))}</div>
      </details>}
      {!actions && !pick && open && set !== null && !waiting && <p data-task-readonly="" className={note}>คุณดูงานนี้ได้ แต่เปลี่ยนสถานะไม่ได้</p>}
    </div>
    <div className="mt-4"><WorkTaskFacts task={task} today={today} people={people} week={week} /></div>
    {option?.requiresApproval === false && <p data-task-no-check="" className={"mt-2 " + note}>งานนี้ไม่ต้องตรวจ กดเสร็จได้เลย</p>}
    {ops.length > 0 && option && <div className="mt-5 border-t border-sand pt-4">
      <h3 className="mb-2 text-sm font-semibold">จัดการงาน</h3>
      <div className="flex flex-wrap gap-2">{ops.map(([op, opLabel]) => { const label = op === "blocked" ? flagLabel(task.blocked) : opLabel; return op === "assign"
        ? <button key={op} type="button" disabled={disabled} onClick={() => assign(task)} className={quietBtn}>{label}</button>
        : <button key={op} type="button" disabled={disabled} aria-expanded={panel === op} onClick={() => setPanel(panel === op ? null : op as Panel)}
          className={quietBtn + (panel === op ? " border-ink" : "")}>{label}</button>; })}</div>
      <div className="mt-3">
        {panel === "editOwn" && <EditOwnForm task={task} run={run} done={onClose} />}
        {panel === "reschedule" && <RescheduleForm task={task} run={run} done={onClose} />}
        {panel === "unassign" && <UnassignForm task={task} run={run} done={onClose} />}
        {panel === "plan" && <PlanForm task={task} weekStart={weekStart} today={today} run={run} done={onClose} />}
        {panel === "report" && <ReportForm task={task} today={today} run={run} done={onClose} />}
        {panel === "blocked" && <BlockedForm task={task} run={run} done={onClose} />}
      </div>
    </div>}
  </Sheet>;
}

function EditOwnForm({ task, run, done }: { task: BoardTask; run: RunWork; done: () => void }) {
  const option = task.option!;
  const [hours, setHours] = useState(option.minutes === null ? "" : String(minutesToHours(option.minutes)));
  const { busy, error, setError, send } = useSend(run, done);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget), minutes = minutesFrom(data.get("hours"), 1, 1680);
    if (typeof minutes !== "string") return setError(minutes.error);
    void send("editOwn", { task: task.id, title: String(data.get("title") ?? ""), minutes, start: String(data.get("start") ?? ""), due: dueFrom(data) });
  }
  return <form onSubmit={submit} aria-label="แก้ไขงาน"><fieldset disabled={busy} className="space-y-3">
    <label className={labelCls}><span>ชื่องาน</span><input className={field} name="title" required maxLength={200} defaultValue={option.title} /></label>
    <HoursInput label="ประมาณการ (ชม.)" value={hours} onChange={setHours} max={1680} />
    <DueFields due={option.due} start={option.start} withStart />
    <Problem error={error} />
    <button type="submit" className={primaryBtn + " w-full"}>{busy ? "กำลังบันทึก…" : "บันทึกการแก้ไข"}</button>
  </fieldset></form>;
}
/** "ติดปัญหา" flag (SCHEMA 3.1, 4): a sign on the card, not a status; the work stays where it is.
 * A reason is required. An assignee or the PM can raise it, change the reason, or clear it. */
export function BlockedForm({ task, run, done }: { task: BoardTask; run: RunWork; done: () => void }) {
  const flagged = task.blocked;
  const [reason, setReason] = useState(task.blockedReason ?? "");
  const { busy, error, setError, send } = useSend(run, done);
  const length = [...reason.trim()].length;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!length) return setError("บอกสั้น ๆ ว่าติดอะไร เพื่อให้คนอื่นช่วยได้");
    if (length > BLOCKED_REASON_MAX) return setError("เหตุผลยาวเกิน " + BLOCKED_REASON_MAX + " ตัวอักษร");
    void send("blocked", { task: task.id, blocked: "1", reason: reason.trim() }, flagged ? "แก้เหตุผลแล้ว ✓" : "ติดป้ายติดปัญหาแล้ว · หัวหน้าจะเห็นในหน้าทีม");
  }
  return <form onSubmit={submit} aria-label={flagged ? "แก้หรือปลดป้ายติดปัญหา" : "ติดป้ายติดปัญหา"}><fieldset disabled={busy} className="space-y-3">
    <p className={note}>ป้ายนี้ไม่เปลี่ยนสถานะงาน งานยังอยู่ที่เดิม แค่บอกทีมว่าตอนนี้ไปต่อไม่ได้</p>
    <label className={labelCls}><span>ติดอะไร</span>
      <textarea className={field + " min-h-24 py-2"} name="reason" required maxLength={BLOCKED_REASON_MAX} value={reason}
        onChange={e => setReason(e.target.value)} aria-describedby="work-blocked-count" placeholder="เช่น รอไฟล์จากลูกค้า" />
      <span id="work-blocked-count" className={"block font-normal " + note}>{length}/{BLOCKED_REASON_MAX} ตัวอักษร</span>
    </label>
    <Problem error={error} />
    <button type="submit" className={primaryBtn + " w-full"}>{busy ? "กำลังบันทึก…" : flagged ? "บันทึกเหตุผลใหม่" : "ติดป้ายติดปัญหา"}</button>
    {flagged && <button type="button" onClick={() => void send("blocked", { task: task.id, blocked: "0" }, "ปลดป้ายแล้ว ✓ ไปต่อได้")}
      className={quietBtn + " w-full"}>ปลดป้าย · ไปต่อได้แล้ว</button>}
  </fieldset></form>;
}
function RescheduleForm({ task, run, done }: { task: BoardTask; run: RunWork; done: () => void }) {
  const option = task.option!;
  const { busy, error, send } = useSend(run, done);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void send("reschedule", { task: task.id, start: String(data.get("start") ?? ""), due: dueFrom(data) });
  }
  return <form onSubmit={submit} aria-label="เปลี่ยนกำหนดส่ง"><fieldset disabled={busy} className="space-y-3">
    <DueFields due={option.due} start={option.start} withStart />
    <Problem error={error} />
    <button type="submit" className={primaryBtn + " w-full"}>{busy ? "กำลังบันทึก…" : "บันทึกกำหนดส่ง"}</button>
  </fieldset></form>;
}
function UnassignForm({ task, run, done }: { task: BoardTask; run: RunWork; done: () => void }) {
  const people = task.option!.employees.unassign;
  const [employee, setEmployee] = useState(people[0]?.id ?? "");
  const { busy, error, send } = useSend(run, done);
  return <form aria-label="ถอนผู้รับผิดชอบ" onSubmit={e => { e.preventDefault(); if (employee) void send("unassign", { task: task.id, employee }); }}>
    <fieldset disabled={busy} className="space-y-3">
      <label className={labelCls}><span>ถอนใครออก</span><select className={field} name="employee" value={employee} onChange={e => setEmployee(e.target.value)}>{people.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
      <p className={note}>แสดงเฉพาะคนที่ยังไม่มีเวลาจัดลงวัน ถ้าจะถอนคนอื่น ให้ล้างเวลารายวันเป็น 0 ก่อน</p>
      <Problem error={error} />
      <button type="submit" disabled={!employee} className={primaryBtn + " w-full"}>{busy ? "กำลังบันทึก…" : "ถอนออกจากงาน"}</button>
    </fieldset></form>;
}
function PlanForm({ task, weekStart, today, run, done }: { task: BoardTask; weekStart: string; today: string; run: RunWork; done: () => void }) {
  const people = task.option!.employees.plan;
  const weekEnd = addDays(weekStart, 6);
  const [employee, setEmployee] = useState(people[0]?.id ?? "");
  const [date, setDate] = useState(today >= weekStart && today <= weekEnd ? today : weekStart);
  const person = people.find(p => p.id === employee);
  const existing = person?.planned.find(d => d.date === date)?.minutes ?? 0;
  const cleanupOnly = person?.cleanupOnly === true;
  const [hours, setHours] = useState<string | null>(null);
  const value = hours ?? String(minutesToHours(existing));
  const maxHours = cleanupOnly ? minutesToHours(existing) : 1680;
  const { busy, error, setError, send } = useSend(run, done);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const minutes = minutesFrom(value, 0, maxHours);
    if (typeof minutes !== "string") return setError(cleanupOnly ? "คนนี้ไม่พร้อมรับงานเพิ่ม ลดหรือล้างเวลาเดิมได้เท่านั้น" : minutes.error);
    void send("plan", { task: task.id, employee, date, minutes }, "จัดเวลา " + dateShort(date) + " " + hoursText(Number(minutes)) + " แล้ว ✓");
  }
  return <form onSubmit={submit} aria-label="จัดเวลารายวัน"><fieldset disabled={busy} className="space-y-3">
    <label className={labelCls}><span>ใคร</span><select className={field} name="employee" value={employee} onChange={e => { setEmployee(e.target.value); setHours(null); }}>{people.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
    <label className={labelCls}><span>วัน</span><input className={field} type="date" name="date" required value={date} min={weekStart} max={weekEnd} onChange={e => { setDate(e.target.value); setHours(null); }} /></label>
    <HoursInput label="รวมชั่วโมงของวันนั้น" value={value} min={0} max={maxHours} onChange={setHours} hint={"ตอนนี้จัดไว้ " + hoursText(existing) + " · ใส่ยอดรวมของวัน ไม่ใช่เวลาที่เพิ่ม · 0 = ล้าง"} />
    {cleanupOnly && <p className="text-xs text-amber-ink">คนนี้ไม่พร้อมรับงานเพิ่ม ลดหรือล้างเวลาเดิมได้เท่านั้น</p>}
    <Problem error={error} />
    <button type="submit" disabled={!employee} className={primaryBtn + " w-full"}>{busy ? "กำลังบันทึก…" : "บันทึกเวลารายวัน"}</button>
  </fieldset></form>;
}
const SHORTCUTS: [string, string][] = [["0.5", "30 น."], ["1", "1 ชม."], ["2", "2 ชม."]];
/** Record time (spec B2): hours with shortcuts; the value is the day's total for this task. */
export function ReportForm({ task, today, run, done }: { task: BoardTask; today: string; run: RunWork; done: () => void }) {
  const [date, setDate] = useState(today);
  const existing = task.option?.reported.find(d => d.date === date)?.minutes ?? 0;
  const [hours, setHours] = useState<string | null>(null);
  const value = hours ?? (existing ? String(minutesToHours(existing)) : "");
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, setError, send } = useSend(run, done);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const minutes = minutesFrom(value, 0, 24);
    if (typeof minutes !== "string") return setError(minutes.error);
    void send("report", { task: task.id, date, minutes }, "บันทึกเวลา " + hoursText(Number(minutes)) + " แล้ว ✓");
  }
  return <form onSubmit={submit} aria-label="บันทึกเวลา"><fieldset disabled={busy} className="space-y-3">
    <label className={labelCls}><span>วันที่</span><input className={field} type="date" name="date" required value={date} min="1900-01-01" max={today} onChange={e => { setDate(e.target.value); setHours(null); }} /></label>
    <div role="group" aria-label="เลือกเวลาเร็ว" className="flex flex-wrap gap-2">
      {SHORTCUTS.map(([h, label]) => <button key={h} type="button" aria-pressed={value === h} onClick={() => setHours(h)}
        className={quietBtn + (value === h ? " border-ink bg-ink text-white" : "")}>{label}</button>)}
      <button type="button" onClick={() => input.current?.focus()} className={quietBtn}>อื่น ๆ</button>
    </div>
    <label className={labelCls}><span>รวมเวลาของวันนี้ (ชม.)</span>
      <input ref={input} className={field} type="number" inputMode="decimal" name="hours" required min={0} max={24} step={0.25} value={value} onChange={e => setHours(e.target.value)} />
      <span className={"block font-normal " + note}>{existing ? "บันทึกไว้แล้ว " + hoursText(existing) + " · " : ""}ใส่ยอดรวมของวันนั้น ไม่ใช่เวลาที่เพิ่ม · 0 = ลบ</span>
    </label>
    <Problem error={error} />
    <button type="submit" className={primaryBtn + " w-full"}>{busy ? "กำลังบันทึก…" : "บันทึกเวลา"}</button>
  </fieldset></form>;
}
export function ReportSheet({ task, today, run, onClose }: { task: BoardTask; today: string; run: RunWork; onClose: () => void }) {
  return <Sheet title={"บันทึกเวลา · " + task.title} onClose={onClose}><ReportForm task={task} today={today} run={run} done={onClose} /></Sheet>;
}

// ---------- assign (queue) ----------
/** R3-1: no line break inside "(เฉพาะโปรเจกต์นี้)" or between a number and "ชม.". Screen readers get the same sentence. */
function KeepTogether({ text }: { text: string }) {
  return <>{keepTogether(text).map((part, i) => i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part)}</>;
}
/** People with the most room first; the warning never blocks (spec B5). */
export function AssignSheet({ task, candidates, week, run, onClose, noPeople = false, addPeople }: { task: BoardTask; candidates: readonly AssignCandidate[]; week: string; run: RunWork; onClose: () => void;
  /** The project has nobody who can take work (P1-03): say so and offer to add people, no dead end. */
  noPeople?: boolean; addPeople?: ReactNode }) {
  const [employee, setEmployee] = useState(candidates[0]?.id ?? "");
  const chosen = candidates.find(c => c.id === employee) ?? null;
  const [hours, setHours] = useState<string | null>(null);
  const start = chosen?.allocationMinutes ?? task.estimateMinutes;
  const value = hours ?? (start === null ? "" : String(minutesToHours(start)));
  const minutes = hoursToMinutes(value);
  // R3-4: the change from what this person holds now; negative when hours go down.
  const add = minutes === null ? 0 : minutes - (chosen?.allocationMinutes ?? 0);
  const cutLimit = chosen?.row?.taskHours?.[task.id]?.pendingMinutes ?? 0;
  // R5-5: hours that cannot be assigned get the app's own Thai words (not the browser's), and no load warning.
  const problem = assignHoursProblem(value);
  const warning = !problem && chosen?.row ? assignWarning(chosen.row.plannedMinutes, chosen.row.availableMinutes, chosen.row.days, add, week, chosen.row.pendingMinutes, cutLimit) : null;
  const { busy, error, setError, send } = useSend(run, onClose);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (problem) return setError(problem);
    const m = minutesFrom(value, 1, 1680);
    if (typeof m !== "string") return setError(m.error);
    if (chosen) void send("assign", { task: task.id, employee: chosen.id, minutes: m }, "มอบให้ " + chosen.label.replace(/ \(.*\)$/, "") + " " + hoursText(Number(m)) + " แล้ว ✓");
  }
  if (noPeople && !candidates.length) return <Sheet title={"ส่งให้… " + task.title} onClose={onClose}>
    <div data-work-no-people="" className="space-y-2 rounded-xl border border-dashed border-sand p-4 text-center">
      <p className="font-semibold">โปรเจกต์นี้ยังไม่มีคนในทีม</p>
      <p className={note}>เพิ่มคนเข้าโปรเจกต์ก่อน แล้วค่อยเลือกคนทำงานนี้</p>
      {addPeople}
    </div>
  </Sheet>;
  return <Sheet title={"ส่งให้… " + task.title} onClose={onClose}>
    <form onSubmit={submit} noValidate><fieldset disabled={busy} className="space-y-3">
      <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">เลือกคน · ว่างมากอยู่บน <span className="font-normal text-muted">· นับ{week} <span className="whitespace-nowrap">{PROJECT_ONLY}</span></span></legend>
        {candidates.map(c => <label key={c.id} className={"flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-3 " + (employee === c.id ? "border-ink bg-sand/40" : "border-sand")}>
          <input type="radio" name="employee" value={c.id} checked={employee === c.id} onChange={() => { setEmployee(c.id); setHours(null); }} className="h-5 w-5 shrink-0 accent-ink" />
          <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><span className="break-words font-semibold">{c.label}</span><LoadBadge load={c.load} /></span>
            <span className={"block " + note}>แผน {hoursText(c.row?.plannedMinutes ?? null)} / พร้อม {hoursText(c.row?.availableMinutes ?? null)}{c.row && c.row.pendingMinutes > 0 ? <span className="font-semibold text-amber-ink"> · +{hoursText(c.row.pendingMinutes)} ค้างยังไม่ลงวัน</span> : null}{c.assigned ? " · รับงานนี้อยู่แล้ว" : ""}</span></span>
        </label>)}
        {!candidates.length && <p className="text-sm text-muted">ยังไม่มีคนที่รับงานนี้ได้</p>}
      </fieldset>
      <HoursInput label="ชั่วโมงที่มอบ" value={value} onChange={setHours} max={1680} hint={assignHoursHint(chosen?.allocationMinutes)}
        describedBy="work-assign-check" invalid={problem !== null} />
      {/* R5-3: a live region that is always there, so a screen reader reads the warning when typing changes it. */}
      <div id="work-assign-check" aria-live="polite" aria-atomic="true" data-assign-live="">
        {problem ? <p data-assign-problem="" className="rounded-lg bg-rose-soft p-2 text-sm font-semibold text-red-800">{problem}</p>
          : warning && <p role="note" data-assign-warning="" className="rounded-lg bg-amber-soft p-2 text-sm font-semibold text-amber-ink">⚠︎ <KeepTogether text={warning} /> · ยังมอบได้</p>}
      </div>
      <Problem error={error} />
      <button type="submit" disabled={!chosen} aria-describedby={!chosen && candidates.length > 0 ? "work-assign-why" : undefined} className={primaryBtn + " w-full"}>{busy ? "กำลังบันทึก…" : "มอบงาน"}</button>
      {!chosen && candidates.length > 0 && <p id="work-assign-why" className={note}>เลือกคนก่อน จึงจะมอบงานได้</p>}
    </fieldset></form>
  </Sheet>;
}

// ---------- new task ----------
const chip = (on: boolean) => "inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full border px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-ink focus-within:ring-offset-1 " + (on ? "border-ink bg-ink text-white" : "border-sand bg-surface text-ink");
/** "ส่งวันไหน" quick picks (UX-NOTES drawNew): today, tomorrow, Friday next week, in 2 weeks, none. */
export function dueChoices(today: string): { id: string; label: string; date: string }[] {
  return [
    { id: "today", label: "วันนี้", date: today }, { id: "tomorrow", label: "พรุ่งนี้", date: addDays(today, 1) },
    { id: "friday", label: "ศ. หน้า", date: addDays(mondayOf(today), 11) }, { id: "2w", label: "อีก 2 สัปดาห์", date: addDays(today, 14) },
    { id: "none", label: "ไม่กำหนด", date: "" },
  ];
}
const PRIORITY_LABEL: [string, string][] = [["urgent", "▲▲ ด่วนมาก"], ["high", "▲ สูง"], ["normal", "ปกติ"], ["low", "▽ ต่ำ"]];
/** Create in 3 fields (P1-03): ชื่องาน · ใครทำ · ส่งวันไหน. Hours, priority and time sit under "เพิ่มเติม".
 * On 0039 (schemaVersion 2) this is one step (createTask names the person, hours optional).
 * Before 0039 it sends the old create (hours required, default 1); a PM picks the person afterwards. */
export function CreateSheet({ projects, projectId, run, onClose, mode = "manager", schemaVersion = null, people = [], today, addPeople }: {
  projects: readonly WorkOption[]; projectId: string; run: RunWork; onClose: () => void;
  mode?: WorkCommandMode; schemaVersion?: number | null; people?: readonly WorkOption[]; today: string; addPeople?: ReactNode;
}) {
  const v2 = hasTaskFields(schemaVersion);
  const [hours, setHours] = useState(v2 ? "" : "1");
  const [due, setDue] = useState("");
  const [primary, setPrimary] = useState("");
  const [priority, setPriority] = useState("normal");
  const { busy, error, setError, send } = useSend(run, onClose);
  const choices = dueChoices(today);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget), title = String(data.get("title") ?? "").trim();
    if (!title) return setError("ใส่ชื่องานก่อน");
    const project = String(data.get("project") ?? "");
    const minutes = v2 && !hours.trim() ? "" : minutesFrom(hours, 1, 1680);
    if (typeof minutes !== "string") return setError(minutes.error);
    if (!v2) return void send("create", { project, title, minutes, start: "", due: dueFrom(data) }, "สร้างงานแล้ว ✓");
    const who = mode === "manager" ? people.find(p => p.id === primary) ?? null : null;
    const saved = "สร้าง “" + title + "” " + (mode === "employee" ? "แล้ว ✓" : who ? "และส่งให้ " + who.label + " แล้ว ✓" : "แล้ว · ยังไม่มีคนทำ");
    void send("createTask", { project, title, ...(who ? { primary: who.id } : {}), minutes, priority, start: "", due: dueFrom(data) }, saved);
  }
  const chosenProject = projects.some(p => p.id === projectId) ? projectId : projects[0]?.id ?? "";
  return <Sheet title="งานใหม่" onClose={onClose}>
    <form onSubmit={submit} noValidate aria-label="สร้างงานใหม่"><fieldset disabled={busy} className="space-y-4">
      <label className={labelCls}><span>ชื่องาน</span><input className={field} name="title" required maxLength={200} placeholder="เช่น ตัดคลิปสั้น ชุดที่ 3" /></label>
      {projects.length > 1 ? <label className={labelCls}><span>โปรเจกต์</span><select className={field} name="project" defaultValue={chosenProject}>{projects.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        : <input type="hidden" name="project" value={chosenProject} />}
      <div data-create-who="" className="space-y-1"><p className="text-sm font-medium">ใครทำ</p>
        {mode === "employee" ? <p className={note}><b className="text-ink">คนทำ: คุณ</b> · พนักงานสร้างงานให้ตัวเองได้เท่านั้น</p>
          : !v2 ? <p className={note}>สร้างงานก่อน แล้วเลือกคนทำจากกลุ่ม “ยังไม่มีคนทำ”</p>
          : people.length ? <div role="radiogroup" aria-label="ใครทำ" className="flex flex-wrap gap-2">
            {[{ id: "", label: "ยังไม่เลือก" }, ...people].map(p => <label key={p.id || "none"} className={chip(primary === p.id)}>
              <input type="radio" name="primary" value={p.id} checked={primary === p.id} onChange={() => setPrimary(p.id)} className="sr-only" />{p.label}</label>)}
          </div>
          : <div data-work-no-people="" className="space-y-2 rounded-xl border border-dashed border-sand p-3"><p className="text-sm">โปรเจกต์นี้ยังไม่มีคน งานจะรอคนทำไว้ก่อน</p>{addPeople}</div>}
      </div>
      <div className="space-y-1"><p className="text-sm font-medium" id="work-create-due">ส่งวันไหน</p>
        <div role="group" aria-labelledby="work-create-due" className="flex flex-wrap gap-2">{choices.map(c =>
          <button key={c.id} type="button" aria-pressed={due === c.date} onClick={() => setDue(c.date)} className={chip(due === c.date)}>{c.label}</button>)}</div>
        <label className={labelCls}><span className="sr-only">วันที่ส่ง</span><input className={field} type="date" name="dueDate" value={due} onChange={e => setDue(e.target.value)} min="1900-01-01" max="9998-12-31" aria-label="วันที่ส่ง" /></label>
      </div>
      <details data-create-more="" className="rounded-xl border border-sand px-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">เพิ่มเติม <span className="ml-1 font-normal text-muted">· ชั่วโมง{v2 ? " ความสำคัญ" : ""} เวลาส่ง</span></summary>
        <div className="space-y-3 pb-3">
          <HoursInput label={v2 ? "ประเมินเวลา (ชม.) · ไม่ใส่ก็ได้" : "ประเมินเวลา (ชม.)"} value={hours} onChange={setHours} max={1680} optional={v2} />
          {v2 && <div className="space-y-1"><p className="text-sm font-medium">ความสำคัญ</p>
            <div role="radiogroup" aria-label="ความสำคัญ" className="flex flex-wrap gap-2">{PRIORITY_LABEL.map(([id, label]) => <label key={id} className={chip(priority === id)}>
              <input type="radio" name="priority" value={id} checked={priority === id} onChange={() => setPriority(id)} className="sr-only" />{label}</label>)}</div></div>}
          <label className={labelCls}><span>เวลาส่ง</span><input className={field + " w-32"} type="time" name="dueTime" defaultValue="18:00" /></label>
          <p className={note}>เวลาไทย · ไม่ใส่เวลา = 18:00</p>
        </div>
      </details>
      <Problem error={error} />
      <button type="submit" className={primaryBtn + " min-h-12 w-full text-base"}>{busy ? "กำลังบันทึก…" : "สร้างงาน"}</button>
    </fieldset></form>
  </Sheet>;
}

// ---------- page settings ----------
export function SettingsSheet({ effectsOff, reduced, setEffectsOff, isOwner, onClose }: { effectsOff: boolean; reduced: boolean; setEffectsOff: (v: boolean) => void; isOwner: boolean; onClose: () => void }) {
  return <Sheet title="ตั้งค่าหน้านี้" onClose={onClose}>
    <div className="space-y-4">
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-sand p-3">
        <span><span className="block font-semibold">ปิดลูกเล่น</span><span className={"block " + note}>ไม่มีพลุ ไม่สั่น ไม่มีเครื่องหมาย ✓ เด้ง · จำไว้ในเครื่องนี้</span></span>
        <input type="checkbox" role="switch" checked={effectsOff} onChange={e => setEffectsOff(e.target.checked)} className="h-6 w-6 shrink-0 accent-ink" />
      </label>
      {reduced && <p className={note}>เครื่องนี้ตั้งให้ลดภาพเคลื่อนไหว ลูกเล่นจึงปิดอยู่แล้ว</p>}
      {isOwner && <a href="/work/settings" className={quietBtn + " inline-flex items-center"}>⚙︎ ตั้งค่างาน (เจ้าของระบบ)</a>}
    </div>
  </Sheet>;
}
