"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { StatusBadge } from "./WorkTaskOverview";
import { KANBAN_COLUMNS, WORK_TEXT, cancelledLink, dueWords, estimateText, flagLabel, statusActions, type KanbanColumn, type StatusAction } from "@/lib/work-labels";
import { boardColumns, cancelledTasks, type BoardTask } from "@/lib/work-board";
import { isClosedStatus } from "@/lib/work-status";
import type { WorkCommandMode } from "@/lib/work-commands";

export type CardHandlers = {
  move: (task: BoardTask, action: StatusAction) => void;
  open: (task: BoardTask) => void;
  report: (task: BoardTask) => void;
  /** P1-01: opens the task sheet on the "ติดปัญหา" panel (reason required, so never a one-tap move). */
  flag?: (task: BoardTask) => void;
};
type Props = CardHandlers & {
  mode: WorkCommandMode; tasks: readonly BoardTask[]; today: string; disabled: boolean;
  pending: { taskId: string; status: string } | null; popped: string | null;
};

/** Arrow keys move between tabs (spec B9). */
export function tabKeys(event: KeyboardEvent<HTMLElement>, index: number, count: number, select: (i: number) => void) {
  const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : null;
  if (next === null) return;
  event.preventDefault();
  select((next + count) % count);
}

/** "งานฉัน": 4 columns; swipeable full-width columns below 1024px, side by side above. */
export function WorkBoard({ mode, tasks, today, disabled, pending, popped, move, open, report, flag }: Props) {
  const id = useId();
  const [active, setActive] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const statusOf = (t: BoardTask) => pending?.taskId === t.id ? pending.status : t.status;
  const columns = boardColumns(tasks, statusOf);
  // Cancelled work sits on no column; one link under "เสร็จ" opens the list (P1-01, full filter P1-10).
  const cancelled = cancelledTasks(tasks, statusOf);
  const [showCancelled, setShowCancelled] = useState(false);
  function select(i: number, focus = false) {
    setActive(i);
    const el = scroller.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
    if (focus) tabs.current[i]?.focus();
  }
  function onScroll() {
    const el = scroller.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== active && i >= 0 && i < KANBAN_COLUMNS.length) setActive(i);
  }
  if (!tasks.length) return <p role="status" className="rounded-xl border border-dashed border-sand bg-surface p-8 text-center text-muted">{WORK_TEXT.emptyBoard}</p>;
  return <div className="space-y-3">
    <div role="tablist" aria-label="คอลัมน์งาน" className="grid grid-cols-4 gap-1 rounded-full bg-sand/60 p-1 lg:hidden">
      {KANBAN_COLUMNS.map((c, i) => <button key={c.id} ref={el => { tabs.current[i] = el; }} id={id + "-tab-" + c.id} type="button" role="tab"
        aria-selected={active === i} aria-controls={id + "-panel-" + c.id} tabIndex={active === i ? 0 : -1}
        onClick={() => select(i)} onKeyDown={e => tabKeys(e, i, KANBAN_COLUMNS.length, n => select(n, true))}
        className={"min-h-11 min-w-0 rounded-full px-1 text-xs font-semibold leading-tight " + (active === i ? "bg-surface text-ink shadow-card" : "text-muted")}>
        <span className="block truncate">{c.label}</span><span className="block">{columns[c.id].length}</span>
      </button>)}
    </div>
    <div ref={scroller} onScroll={onScroll} className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] lg:grid lg:grid-cols-4 lg:gap-3 lg:overflow-visible">
      {KANBAN_COLUMNS.map((c, i) => <section key={c.id} id={id + "-panel-" + c.id} role="tabpanel" aria-labelledby={id + "-head-" + c.id}
        className="w-full min-w-0 shrink-0 snap-start px-0.5 lg:px-0">
        <h2 id={id + "-head-" + c.id} className="mb-2 flex items-center justify-between text-sm font-semibold"><span>{c.label}</span><span className="text-muted">{columns[c.id].length}</span></h2>
        <ul className="space-y-2">
          {columns[c.id].map(t => <li key={t.id}><BoardCard task={t} status={statusOf(t)} mode={mode} today={today}
            disabled={disabled} moving={pending?.taskId === t.id} popped={popped === t.id}
            move={move} open={open} report={report} flag={flag} nextColumn={() => select(Math.min(i + 1, KANBAN_COLUMNS.length - 1))} /></li>)}
        </ul>
        {!columns[c.id].length && <p className="rounded-lg border border-dashed border-sand p-4 text-center text-sm text-muted">ไม่มีงานในคอลัมน์นี้</p>}
        {c.id === "done" && cancelled.length > 0 && <div data-work-cancelled="" className="mt-2">
          <button type="button" aria-expanded={showCancelled} aria-controls={id + "-cancelled"} onClick={() => setShowCancelled(v => !v)}
            className="min-h-11 w-full rounded-lg text-sm font-semibold text-muted underline underline-offset-2">{cancelledLink(cancelled.length)}</button>
          {showCancelled && <ul id={id + "-cancelled"} aria-label="งานที่ยกเลิก" className="mt-2 space-y-2">
            {cancelled.map(t => <li key={t.id}><BoardCard task={t} status={statusOf(t)} mode={mode} today={today}
              disabled={disabled} moving={pending?.taskId === t.id} popped={popped === t.id}
              move={move} open={open} report={report} flag={flag} nextColumn={() => undefined} /></li>)}
          </ul>}
        </div>}
      </section>)}
    </div>
    <p className="text-center text-xs text-muted lg:hidden">แตะหัวคอลัมน์หรือปัดซ้ายเพื่อดูคอลัมน์ถัดไป · ปัดการ์ดไปขวา = ปุ่มหลัก</p>
  </div>;
}

type CardProps = CardHandlers & { task: BoardTask; status: string; mode: WorkCommandMode; today: string; disabled: boolean; moving: boolean; popped: boolean; nextColumn: () => void };
export function BoardCard({ task, status, mode, today, disabled, moving, popped, move, open, report, flag, nextColumn }: CardProps) {
  const titleId = useId();
  const canStatus = task.option?.allowed.includes("status") ?? false;
  const set = task.option?.statusSet ?? null;
  const actions = canStatus && set ? statusActions(mode, status, set, task.option?.ownWork ?? false, (task.option?.directDone ?? false) && status === task.status) : { primary: null, secondary: [], block: null, waiting: status === "review" ? WORK_TEXT.waitingReview : null };
  const closed = isClosedStatus(status);
  const due = dueWords(task.dueDate, today, closed);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);
  const primary = !moving && actions.primary;
  // Workroom: only "ส่งกลับแก้" sits next to "ผ่าน"; every other move lives in the ⋯ menu.
  const secondary = moving ? [] : set === "workroom" ? actions.secondary.filter(a => status === "review" && a.status === "changes_requested")
    : mode === "manager" && status === "review" ? actions.secondary : [];
  const menuMoves = moving ? [] : set === "workroom" ? actions.secondary.filter(a => !secondary.includes(a))
    : (mode === "manager" && status === "approved") || status === "blocked" ? actions.secondary : [];
  function down(e: ReactPointerEvent<HTMLElement>) {
    if (e.pointerType === "mouse" || disabled || moving) return;
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  }
  function moveTo(e: ReactPointerEvent<HTMLElement>) {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    if (Math.abs(e.clientY - s.y) > 40) { swipe.current = null; setDx(0); return; }
    setDx(Math.max(-60, Math.min(90, x)));
  }
  function up(e: ReactPointerEvent<HTMLElement>) {
    const s = swipe.current;
    swipe.current = null; setDx(0);
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x, y = Math.abs(e.clientY - s.y);
    if (y > 40 || Math.abs(x) < 70) return;
    swiped.current = true;
    // Swipe right is only a shortcut for the visible main button.
    if (x > 0 && primary) move(task, primary);
    else if (x < 0) nextColumn();
  }
  return <article aria-labelledby={titleId} data-task-card={task.id}
    onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={() => { swipe.current = null; setDx(0); }}
    onClickCapture={e => { if (swiped.current) { swiped.current = false; e.preventDefault(); e.stopPropagation(); } }}
    style={dx ? { transform: `translateX(${dx}px)` } : undefined}
    className={"relative touch-pan-y rounded-xl border bg-surface p-3 shadow-card transition-transform " + (moving ? "border-dashed border-ink/40 opacity-80" : "border-sand")}>
    <button type="button" onClick={() => open(task)} className="block min-h-11 w-full min-w-0 text-left" aria-describedby={titleId + "-meta"}>
      <span id={titleId} className="line-clamp-2 break-words text-[15px] font-semibold text-ink">{task.title}</span>
    </button>
    <p id={titleId + "-meta"} className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      <StatusBadge status={status} blocked={task.blocked && status !== "blocked"} />
      <span className="break-words">{task.projectName}</span>
      <span aria-hidden="true">·</span>
      <span className={due.overdue ? "font-semibold text-red-700" : ""}>{due.text}</span>
      <span aria-hidden="true">·</span>
      <span data-task-estimate="">{estimateText(task.estimateMinutes, true)}</span>
      {moving && <span className="font-semibold text-ink">กำลังย้าย…</span>}
    </p>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {primary ? <button type="button" disabled={disabled} aria-describedby={titleId} onClick={() => move(task, primary)}
        className="min-h-11 min-w-0 flex-1 rounded-full bg-ink px-4 text-sm font-semibold text-white disabled:opacity-50">{primary.label}</button>
        : actions.waiting && !moving ? <p className="min-h-11 flex-1 content-center text-sm text-muted">{actions.waiting}</p> : <span className="flex-1" />}
      {secondary.map(a => <button key={a.status} type="button" disabled={disabled} aria-describedby={titleId} onClick={() => move(task, a)}
        className="min-h-11 rounded-full border border-sand bg-surface px-3 text-sm font-semibold disabled:opacity-50">{a.label}</button>)}
      <MoreMenu label={"ตัวเลือกเพิ่มเติม: " + task.title} disabled={moving} items={[
        ...(!moving && actions.block ? [{ label: "ติดปัญหา", run: () => move(task, actions.block!), disabled }] : []),
        ...(!moving && flag && task.option?.allowed.includes("blocked") ? [{ label: flagLabel(task.blocked), run: () => flag(task), disabled }] : []),
        ...menuMoves.map(a => ({ label: a.label, run: () => move(task, a), disabled })),
        ...(task.option?.allowed.includes("report") ? [{ label: "บันทึกเวลา", run: () => report(task), disabled }] : []),
        { label: "ดูรายละเอียด", run: () => open(task), disabled: false },
      ]} />
    </div>
    {popped && <span aria-hidden="true" className="work-pop pointer-events-none absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-mint text-lg text-white">✓</span>}
  </article>;
}

type Item = { label: string; run: () => void; disabled: boolean };
/** Small ⋯ menu: Esc or a click outside closes it and focus returns to the button. */
export function MoreMenu({ label, items, disabled }: { label: string; items: Item[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
    const outside = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? []);
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  }
  return <div className="relative">
    <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} disabled={disabled}
      onClick={() => setOpen(v => !v)} className="grid h-11 w-11 place-items-center rounded-full border border-sand bg-surface text-lg leading-none disabled:opacity-40">⋯</button>
    {open && <div ref={menu} id={menuId} role="menu" aria-label={label} onKeyDown={key} className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-sand bg-surface p-1 shadow-card">
      {items.map(item => <button key={item.label} type="button" role="menuitem" disabled={item.disabled}
        onClick={() => { setOpen(false); button.current?.focus(); item.run(); }}
        className="block min-h-11 w-full rounded-lg px-3 text-left text-sm hover:bg-sand/60 disabled:opacity-50">{item.label}</button>)}
    </div>}
  </div>;
}

export type { KanbanColumn };
