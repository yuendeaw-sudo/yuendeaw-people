"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { WorkBoard, tabKeys } from "./WorkBoard";
import { WorkTeam } from "./WorkTeam";
import { WorkProgress } from "./WorkProgress";
import { AddPeople, AssignSheet, CreateSheet, ReportSheet, SettingsSheet, TaskSheet, type Panel, type RunWork } from "./WorkSheets";
import { Confetti, useWorkEffects } from "./WorkEffects";
import { CELEBRATIONS, WORK_TEXT, moveLabel, statusLabel, userMessage, weekPhrase, type StatusAction } from "@/lib/work-labels";
import { assignCandidates, mineTasks, progressGroups, progressSummary, projectIsEmpty, teamCounts, teamFocus, teamPeople, viewsFor, boardTasks, type BoardTask, type WorkView } from "@/lib/work-board";
import { buildWorkRpc, type WorkOperation, type WorkCommandResult } from "@/lib/work-commands";
import { isClosedStatus } from "@/lib/work-status";
import type { WorkWorkspace } from "@/lib/work-workspace";

type Props = {
  initial: WorkWorkspace;
  submit: (op: WorkOperation, input: Record<string, unknown>) => Promise<WorkCommandResult>;
  reload: () => Promise<WorkWorkspace>;
  view?: WorkView; onView?: (view: WorkView) => void;
  /** Holds project/week navigation while an undo window is open. */
  hold?: (held: boolean) => void;
  toolbar?: ReactNode; isOwner?: boolean;
};
type SheetState = { kind: "task" | "report" | "assign"; taskId: string; panel?: Panel } | { kind: "create" | "settings" } | null;
type Notice = { text: string; tone: "ok" | "error" } | null;
const VIEW_LABEL: Record<WorkView, string> = { progress: "งานถึงไหน", mine: "งานฉัน", team: "ทีม" };
const UNDO_MS = 4000;

/** Work page body (spec B1–B8). Every write goes through submit() and is followed by a
 * full reload; nothing is kept optimistically except the 4-second undo window of a move. */
export function WorkProjectWorkspace({ initial, submit, reload, view: requested, onView, hold, toolbar, isOwner = false }: Props) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [pending, setPending] = useState<{ task: BoardTask; action: StatusAction } | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [live, setLive] = useState("");
  const [popped, setPopped] = useState<string | null>(null);
  const [burst, setBurst] = useState(0);
  const effects = useWorkEffects();
  const refreshing = useRef(false);
  const timer = useRef<number | null>(null);
  const viewTabs = useRef<(HTMLButtonElement | null)[]>([]);
  const undoButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<{ el: HTMLElement | null; taskId: string; undone: boolean } | null>(null);
  const pendingId = pending?.task.id ?? null;
  const mode = data.state === "ready" ? data.model.mode : "employee";
  const views = viewsFor(mode);
  const view: WorkView = requested && views.includes(requested) ? requested : views[0];

  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  // R5-4: while a move waits, focus sits on "เลิกทำ" so a keyboard user reaches it at once
  // (Enter or Esc undoes). When the bar goes away, focus goes back to the task, not to the page.
  useEffect(() => {
    if (pendingId) {
      const active = document.activeElement;
      returnTo.current = { el: active instanceof HTMLElement && active !== document.body ? active : null, taskId: pendingId, undone: false };
      undoButton.current?.focus();
      return;
    }
    const back = returnTo.current;
    returnTo.current = null;
    if (!back) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return; // the person already moved on
    const card = document.querySelector<HTMLElement>('[data-task-card="' + back.taskId + '"] button');
    const target = back.el?.isConnected ? back.el : card;
    // After a saved move the card may sit in another column: focus it without scrolling the board.
    target?.focus({ preventScroll: !back.undone });
  }, [pendingId]);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), notice.tone === "ok" ? 3000 : 8000);
    return () => window.clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (!popped) return;
    const t = window.setTimeout(() => setPopped(null), 800);
    return () => window.clearTimeout(t);
  }, [popped]);

  function say(text: string) { setLive(""); window.setTimeout(() => setLive(text), 30); }
  async function refresh() {
    if (refreshing.current) return;
    refreshing.current = true; setLoading(true);
    try { setData(await reload()); }
    catch { setData({ state: "unavailable" }); }
    finally { setLoading(false); refreshing.current = false; }
  }
  /** Validate locally, send once, then always reload (the response may be lost). */
  const run: RunWork = async (op, input, saved = WORK_TEXT.saved) => {
    if (data.state !== "ready") return WORK_TEXT.invalidProject;
    try { buildWorkRpc(data.model.mode, op, input, data.statusSet); } catch { return "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง"; }
    setBusy(true);
    let message: string | null;
    try {
      const result = await submit(op, input);
      message = result.ok ? null : userMessage(result.message);
    } catch { message = "ยังยืนยันผลไม่ได้ กรุณาดูข้อมูลล่าสุดก่อนลองอีกครั้ง"; }
    await refresh();
    setBusy(false);
    if (message === null) { setNotice({ text: saved, tone: "ok" }); say(saved); }
    else say(message);
    return message;
  };

  function move(task: BoardTask, action: StatusAction) {
    if (pending || busy) return;
    setPending({ task, action }); hold?.(true);
    say(moveLabel(action.status) + " · กด เลิกทำ ภายใน 4 วินาทีเพื่อยกเลิก");
    timer.current = window.setTimeout(() => { timer.current = null; void commit(task, action); }, UNDO_MS);
  }
  function undo() {
    if (returnTo.current) returnTo.current.undone = true;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null; setPending(null); hold?.(false);
    say("ยกเลิกแล้ว งานยังอยู่ที่ " + (pending ? statusLabel(pending.task.status) : "เดิม"));
  }
  async function commit(task: BoardTask, action: StatusAction) {
    hold?.(false);
    const message = await run("status", { task: task.id, status: action.status, ...(action.direct ? { direct: "1" } : {}) });
    setPending(null);
    if (message !== null) { setNotice({ text: message, tone: "error" }); return; }
    if (action.status !== "cancelled" && isClosedStatus(action.status)) {
      const cheer = CELEBRATIONS[Math.floor(Math.random() * CELEBRATIONS.length)];
      setNotice({ text: WORK_TEXT.saved + " · " + cheer, tone: "ok" });
      if (effects.enabled) { setBurst(b => b + 1); try { navigator.vibrate?.(20); } catch { /* unsupported */ } }
    } else if (action.status === "review" && effects.enabled) setPopped(task.id);
  }
  function chooseView(next: WorkView, focus = false) {
    onView?.(next);
    if (focus) viewTabs.current[views.indexOf(next)]?.focus();
  }

  if (data.state === "unavailable") return <section className="space-y-4">
    {toolbar}
    <div className="space-y-3 rounded-xl border border-sand bg-surface p-4"><p role="status">โหลดข้อมูลไม่สำเร็จ</p>
      <button type="button" disabled={loading} className="min-h-11 rounded-full border border-sand px-4 text-sm font-semibold" onClick={refresh}>{loading ? "กำลังโหลด…" : WORK_TEXT.retry}</button></div>
  </section>;

  const today = data.form.today;
  const tasks = boardTasks(data);
  const find = (id: string) => tasks.find(t => t.id === id) ?? null;
  const sheetTask = sheet && "taskId" in sheet ? find(sheet.taskId) : null;
  const names = new Map(data.rows.map(r => [r.employeeId, r.label]));
  for (const t of data.form.tasks) for (const p of [...t.employees.assign, ...t.employees.plan, ...t.employees.unassign]) if (!names.has(p.id)) names.set(p.id, p.label.replace(/ \(.*\)$/, ""));
  const peopleOf = (t: BoardTask) => mode === "manager" ? t.people.map(id => names.get(id) ?? "พนักงาน") : null;
  const locked = busy || pending !== null || loading;
  const canCreate = data.form.projects.length > 0;
  // RAINBOW #2: an empty project's team view has its own "+ สร้างงานแรก", so the other create buttons step aside.
  const empty = mode === "manager" && projectIsEmpty(data);
  const showCreate = canCreate && !(empty && (view === "team" || view === "progress"));
  const open = (t: BoardTask) => setSheet({ kind: "task", taskId: t.id });
  const summary = mode === "manager" ? progressSummary(data) : null;
  // Nobody in the project can take work (no assignable member): say so and offer to add people (P1-03).
  const noPeople = mode === "manager" && data.form.createPeople.length === 0;
  const addPeople = <AddPeople isOwner={isOwner} projectId={data.projectId} />;
  const whoOf = (t: BoardTask) => t.people.map(id => names.get(id) ?? "พนักงาน").join(", ");
  const urgent = summary ? summary.blocked + summary.review : 0;
  const projectName = data.model.projects[0]?.name ?? "";
  const week = weekPhrase(data.weekStart, data.todayWeek);
  // On phones the floating "+ งานใหม่" button sits bottom-right; notices and the undo bar sit above it, and pb-28 keeps the last card clear.
  const floating = "fixed inset-x-0 z-40 px-3 pb-3 lg:bottom-4 lg:left-auto lg:right-6 lg:w-96 lg:px-0 " + (showCreate ? "bottom-20" : "bottom-0");

  return <div className="space-y-4 pb-28 lg:pb-6" aria-busy={loading || busy}>
    {/* RAINBOW #6/#7: the project picker is the heading (the h1 is for screen readers only), and the
        settings button says what it holds instead of a bare gear. */}
    <header className="flex items-start justify-between gap-3">
      <h1 className="sr-only">งาน</h1>
      <div className="min-w-0 flex-1">{toolbar ?? <p aria-hidden="true" className="break-words text-2xl font-bold">{projectName}</p>}</div>
      <div className="flex shrink-0 items-center gap-2">
        {showCreate && <button type="button" disabled={locked} onClick={() => setSheet({ kind: "create" })} className="hidden min-h-11 rounded-full bg-brand px-4 text-sm font-semibold text-ink disabled:opacity-50 lg:inline-flex lg:items-center">+ งานใหม่</button>}
        <button type="button" onClick={() => setSheet({ kind: "settings" })} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-sand bg-surface px-3 text-sm font-semibold">{isOwner ? "⚙︎ ตั้งค่า" : "✨ ลูกเล่น"}</button>
      </div>
    </header>
    {data.statusSet === null && <p role="status" data-work-status-unknown="" className="rounded-xl border border-amber bg-amber-soft p-3 text-sm text-amber-ink">{WORK_TEXT.statusUnknown}{" "}
      <button type="button" onClick={() => window.location.reload()} className="min-h-11 font-semibold underline">โหลดหน้าใหม่</button></p>}
    {views.length > 1 && <div role="tablist" aria-label="มุมมอง" className="grid grid-cols-3 gap-1 rounded-full bg-sand/60 p-1 sm:inline-grid sm:w-auto">
      {views.map((v, i) => <button key={v} ref={el => { viewTabs.current[i] = el; }} id={"work-view-" + v} type="button" role="tab" aria-selected={view === v} aria-controls="work-view-panel"
        tabIndex={view === v ? 0 : -1} onClick={() => chooseView(v)} onKeyDown={e => tabKeys(e, i, views.length, n => chooseView(views[n], true))}
        className={"min-h-11 rounded-full px-2 text-sm font-semibold sm:px-4 " + (view === v ? "bg-surface text-ink shadow-card" : "text-muted")}>
        {VIEW_LABEL[v]}{v === "progress" && urgent > 0 && <>{" "}<span data-work-progress-count="" aria-label={"ต้องดู " + urgent + " งาน"} className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-bold text-ink">{urgent}</span></>}</button>)}
    </div>}
    <div id="work-view-panel" role={views.length > 1 ? "tabpanel" : undefined} aria-labelledby={views.length > 1 ? "work-view-" + view : undefined}>
      {view === "mine" && <WorkBoard mode={mode} tasks={mineTasks(data)} today={today} disabled={locked}
        pending={pending ? { taskId: pending.task.id, status: pending.action.status } : null} popped={popped}
        move={move} open={open} report={t => setSheet({ kind: "report", taskId: t.id })} flag={t => setSheet({ kind: "task", taskId: t.id, panel: "blocked" })} />}
      {view === "team" && <WorkTeam people={teamPeople(data)} counts={teamCounts(data)} focus={teamFocus(data)} empty={empty} weekStart={data.weekStart} week={week} today={today} onOpen={open} onQueue={() => chooseView("progress")}
        onCreate={canCreate ? () => { if (!locked) setSheet({ kind: "create" }); } : undefined} />}
      {view === "progress" && summary && <WorkProgress groups={progressGroups(data)} summary={summary} today={today} names={whoOf} empty={empty} noPeople={noPeople} addPeople={addPeople}
        onOpen={open} onAssign={t => setSheet({ kind: "assign", taskId: t.id })} onCreate={canCreate ? () => { if (!locked) setSheet({ kind: "create" }); } : undefined} />}
    </div>
    {showCreate && <button type="button" disabled={locked} onClick={() => setSheet({ kind: "create" })}
      className="fixed bottom-5 right-4 z-30 min-h-14 rounded-full bg-brand px-5 text-base font-bold text-ink shadow-card disabled:opacity-60 lg:hidden">+ งานใหม่</button>}

    {pending && <div data-work-floating="" className={floating} onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); undo(); } }}>
      <div className="overflow-hidden rounded-xl bg-ink text-white shadow-card">
        <div className="flex items-center justify-between gap-3 p-3"><span className="min-w-0 break-words text-sm">{moveLabel(pending.action.status)}</span>
          <button ref={undoButton} type="button" onClick={undo} className="min-h-11 shrink-0 rounded-full bg-brand px-4 text-sm font-bold text-ink">เลิกทำ</button></div>
        <div aria-hidden="true" className="work-undo-bar h-1 origin-left bg-brand" />
      </div>
    </div>}
    {!pending && notice && <div data-work-floating="" className={floating}>
      <p role={notice.tone === "error" ? "alert" : undefined} data-work-notice={notice.tone}
        className={"rounded-xl p-3 text-sm font-semibold shadow-card " + (notice.tone === "error" ? "bg-rose-soft text-red-800" : "bg-ink text-white")}>{notice.text}</p>
    </div>}
    <p aria-live="polite" role="status" className="sr-only">{live}</p>
    <Confetti burst={effects.enabled ? burst : 0} />

    {sheet?.kind === "task" && sheetTask && <TaskSheet key={sheetTask.id + ":" + (sheet.panel ?? "")} task={sheetTask} mode={mode} today={today} weekStart={data.weekStart} week={week} people={peopleOf(sheetTask)} disabled={locked} initialPanel={sheet.panel ?? null}
      run={run} move={move} assign={t => setSheet({ kind: "assign", taskId: t.id })} onClose={() => setSheet(null)} />}
    {sheet?.kind === "report" && sheetTask && <ReportSheet task={sheetTask} today={today} run={run} onClose={() => setSheet(null)} />}
    {sheet?.kind === "assign" && sheetTask && <AssignSheet task={sheetTask} candidates={assignCandidates(data, sheetTask)} week={week} run={run} onClose={() => setSheet(null)} noPeople={noPeople} addPeople={addPeople} />}
    {sheet?.kind === "create" && <CreateSheet projects={data.form.projects} projectId={data.projectId} run={run} onClose={() => setSheet(null)}
      mode={mode} schemaVersion={data.schemaVersion} people={data.form.createPeople} today={today} addPeople={addPeople} />}
    {sheet?.kind === "settings" && <SettingsSheet effectsOff={effects.off} reduced={effects.reduced} setEffectsOff={effects.setEffectsOff} isOwner={isOwner} onClose={() => setSheet(null)} />}
  </div>;
}
