// Pure view selectors for the Work board (spec B2/B4/B5). They only reshape
// the already authorized workspace; they never widen what a role can see.
import type { WorkWorkspace, WorkspaceRow } from "./work-workspace";
import type { WorkTaskCard } from "./work-read-model";
import type { WorkTaskOption } from "./work-form-options";
import { kanbanColumn, loadInfo, type KanbanColumn, type LoadInfo } from "./work-labels";
import { isClosedStatus } from "./work-status";

type Ready = Extract<WorkWorkspace, { state: "ready" }>;
export type BoardTask = WorkTaskCard & { option: WorkTaskOption | null; people: readonly string[] };
/** P1-03: "งานถึงไหน" (progress) replaces the old queue tab; work nobody has is its own group there. */
export type WorkView = "progress" | "mine" | "team";

export function viewsFor(mode: "employee" | "manager"): WorkView[] {
  return mode === "manager" ? ["progress", "mine", "team"] : ["mine"];
}
/** Employees only ever get "mine", whatever ?view= says. Managers start on "progress".
 * An old link with ?view=queue opens "progress" (the queue is its "ยังไม่มีคนทำ" group). */
export function resolveView(mode: "employee" | "manager", requested: unknown): WorkView {
  const views = viewsFor(mode);
  const asked = requested === "queue" ? "progress" : requested;
  return typeof asked === "string" && (views as string[]).includes(asked) ? asked as WorkView : views[0];
}

export function boardTasks(w: Ready): BoardTask[] {
  const options = new Map(w.form.tasks.map(t => [t.id, t]));
  return w.model.tasks.map(t => ({ ...t, option: options.get(t.id) ?? null, people: w.taskPeople[t.id] ?? [] }));
}
const byDue = (a: BoardTask, b: BoardTask) =>
  (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || a.title.localeCompare(b.title, "th") || a.id.localeCompare(b.id);

/** "งานฉัน": an employee's scoped tasks; for a PM also the project's work waiting for their check. */
export function mineTasks(w: Ready): BoardTask[] {
  const all = boardTasks(w);
  if (w.model.mode === "employee") return all.sort(byDue);
  return all.filter(t => t.people.includes(w.actorId) || t.status === "review" || t.status === "approved").sort(byDue);
}
export function boardColumns(tasks: readonly BoardTask[], statusOf: (t: BoardTask) => string = t => t.status): Record<KanbanColumn, BoardTask[]> {
  const columns: Record<KanbanColumn, BoardTask[]> = { todo: [], doing: [], review: [], done: [] };
  for (const t of tasks) { const c = kanbanColumn(statusOf(t)); if (c) columns[c].push(t); }
  return columns;
}
/** Cancelled work: on no column, listed behind "ดูงานที่ยกเลิก (n)" (P1-01; full filter in P1-10). */
export const cancelledTasks = (tasks: readonly BoardTask[], statusOf: (t: BoardTask) => string = t => t.status) =>
  tasks.filter(t => statusOf(t) === "cancelled");
export function queueTasks(w: Ready): BoardTask[] {
  const ids = new Set(w.model.unassigned.map(t => t.id));
  return boardTasks(w).filter(t => ids.has(t.id)).sort(byDue);
}

/** Late = open and the due date (Bangkok) is before today (SCHEMA 3.6). Work sent for a check counts
 * for the PM overview (L6, with a "รอตรวจ" badge); the team page leaves it out for the person (owner seq 2494).
 * Work sent back (changes_requested) and still late counts again. */
export const isLateTask = (t: Pick<BoardTask, "status" | "dueDate">, today: string) =>
  !isClosedStatus(t.status) && t.dueDate !== null && t.dueDate < today;
export const isLateForDoer = (t: Pick<BoardTask, "status" | "dueDate">, today: string) =>
  isLateTask(t, today) && t.status !== "review";
export const lateDays = (t: Pick<BoardTask, "dueDate">, today: string) =>
  t.dueDate === null ? 0 : Math.max(0, Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(t.dueDate + "T00:00:00Z")) / 86400000));

/** "งานถึงไหน" groups, in this order; every task sits in exactly one (the first that fits). */
export type ProgressGroupKey = "blocked" | "review" | "noone" | "doing" | "notStarted" | "done" | "cancelled";
export const PROGRESS_ORDER: readonly ProgressGroupKey[] = ["blocked", "review", "noone", "doing", "notStarted", "done", "cancelled"];
export const PROGRESS_FOLDED: readonly ProgressGroupKey[] = ["done", "cancelled"];
const DOING = ["in_progress", "waiting", "changes_requested", "revision"];
const NOT_STARTED = ["backlog", "todo", "ready"];
export function progressGroupOf(t: BoardTask): ProgressGroupKey {
  if (t.status === "cancelled") return "cancelled";
  if (isClosedStatus(t.status)) return "done";
  if (t.blocked) return "blocked";
  if (t.status === "review") return "review";
  if (t.people.length === 0) return "noone";
  if (DOING.includes(t.status)) return "doing";
  if (NOT_STARTED.includes(t.status)) return "notStarted";
  return "doing";
}
export type ProgressGroup = { key: ProgressGroupKey; tasks: BoardTask[] };
/** Late work first, then by due date. Empty groups are left out (except none: the page shows them as needed). */
export function progressGroups(w: Ready): ProgressGroup[] {
  const today = w.form.today, all = boardTasks(w);
  const sort = (a: BoardTask, b: BoardTask) => Number(isLateTask(b, today)) - Number(isLateTask(a, today)) || byDue(a, b);
  return PROGRESS_ORDER.map(key => ({ key, tasks: all.filter(t => progressGroupOf(t) === key).sort(sort) })).filter(g => g.tasks.length > 0);
}
/** PM overview numbers. late includes work waiting for a check (lateReview of them, L6). */
export function progressSummary(w: Ready) {
  const today = w.form.today, all = boardTasks(w);
  const late = all.filter(t => isLateTask(t, today));
  return {
    blocked: all.filter(t => progressGroupOf(t) === "blocked").length,
    review: all.filter(t => progressGroupOf(t) === "review").length,
    noone: all.filter(t => progressGroupOf(t) === "noone").length,
    late: late.length,
    lateReview: late.filter(t => t.status === "review").length,
  };
}
/** Team card numbers for one person (UX-NOTES vTeam): open work, doing, not started, late for the person. */
export function personStats(p: Pick<TeamPerson, "tasks">, today: string) {
  const openTasks = p.tasks.filter(t => !isClosedStatus(t.status));
  return {
    open: openTasks.length,
    doing: openTasks.filter(t => DOING.includes(t.status)).length,
    notStarted: openTasks.filter(t => NOT_STARTED.includes(t.status)).length,
    late: openTasks.filter(t => isLateForDoer(t, today)).length,
  };
}

/** over = "ล้นแล้ว" or "ล้นวัน…" (rank 0, hours on days already over: the week or one day, R3-3);
 * risk = "อาจล้น" only (rank 1, over only once pending hours count). Never both (N4). */
export type TeamFilter = "due" | "over" | "risk" | "blocked";
export type TeamPerson = { row: WorkspaceRow; load: LoadInfo; tasks: BoardTask[] };
const weekEnd = (weekStart: string) => new Date(Date.parse(weekStart + "T00:00:00Z") + 6 * 86400000).toISOString().slice(0, 10);
const open = (t: BoardTask) => !isClosedStatus(t.status);
export const dueThisWeek = (t: BoardTask, weekStart: string) => open(t) && t.dueDate !== null && t.dueDate >= weekStart && t.dueDate <= weekEnd(weekStart);

/** Over the whole week ("ล้นแล้ว") before over on one day ("ล้นวัน…", amber badge) within rank 0 (R3-3). */
const dayOnly = (l: LoadInfo) => (l.rank === 0 && l.tone === "day" ? 1 : 0);
/** Hours on days, then hours not on a day yet; unknown capacity counts as none (RAINBOW PR81 C). */
const workMinutes = (r: WorkspaceRow) => r.plannedMinutes ?? -1;
/** People sorted "overloaded first", then most work hours first, then by name. Never by a score (spec B4). */
export function teamPeople(w: Ready): TeamPerson[] {
  const tasks = boardTasks(w);
  return w.rows.map(row => ({
    row, load: loadInfo(row.plannedMinutes, row.availableMinutes, row.days, row.pendingMinutes),
    tasks: tasks.filter(t => t.people.includes(row.employeeId)).sort(byDue),
  })).sort((a, b) => a.load.rank - b.load.rank || dayOnly(a.load) - dayOnly(b.load) || workMinutes(b.row) - workMinutes(a.row) || b.row.pendingMinutes - a.row.pendingMinutes || a.row.label.localeCompare(b.row.label, "th") || a.row.employeeId.localeCompare(b.row.employeeId));
}
export function teamCounts(w: Ready) {
  const people = teamPeople(w), tasks = boardTasks(w);
  return {
    due: w.model.dueThisWeek,
    over: people.filter(p => p.load.rank === 0).length,
    risk: people.filter(p => p.load.rank === 1).length,
    blocked: tasks.filter(t => t.blocked).length,
    waiting: w.model.unassigned.length,
  };
}
export function filterTeam(people: readonly TeamPerson[], filter: TeamFilter | null, weekStart: string): TeamPerson[] {
  if (filter === "over") return people.filter(p => p.load.rank === 0);
  if (filter === "risk") return people.filter(p => p.load.rank === 1);
  if (filter === "blocked") return people.filter(p => p.tasks.some(t => t.blocked));
  if (filter === "due") return people.filter(p => p.tasks.some(t => dueThisWeek(t, weekStart)));
  return [...people];
}
/** "ทำอันนี้ก่อน" (RAINBOW work-board-simplify #1): what a PM should handle first, most urgent first:
 * blocked work → someone over → work nobody has → someone at risk → work due this week.
 * One entry per kind; the card shows the first as the main action and up to 2 more below. */
export type TeamFocus =
  | { kind: "blocked"; task: BoardTask; count: number }
  | { kind: "over"; person: TeamPerson; overMinutes: number | null; count: number }
  | { kind: "waiting"; task: BoardTask; count: number }
  | { kind: "risk"; person: TeamPerson; count: number }
  | { kind: "due"; task: BoardTask; count: number };
export const URGENT_FOCUS: readonly TeamFocus["kind"][] = ["blocked", "over", "waiting", "risk"];
export function teamFocus(w: Ready): TeamFocus[] {
  const tasks = boardTasks(w).sort(byDue), people = teamPeople(w), queue = queueTasks(w);
  const out: TeamFocus[] = [];
  const blocked = tasks.filter(t => t.blocked);
  if (blocked.length) out.push({ kind: "blocked", task: blocked[0], count: blocked.length });
  const over = people.filter(p => p.load.rank === 0);
  if (over.length) {
    const p = over[0], { plannedMinutes: a, availableMinutes: b } = p.row;
    out.push({ kind: "over", person: p, overMinutes: a !== null && b !== null && a > b ? a - b : null, count: over.length });
  }
  if (queue.length) out.push({ kind: "waiting", task: queue[0], count: queue.length });
  const risk = people.filter(p => p.load.rank === 1);
  if (risk.length) out.push({ kind: "risk", person: risk[0], count: risk.length });
  const due = tasks.filter(t => dueThisWeek(t, w.weekStart));
  if (due.length) out.push({ kind: "due", task: due[0], count: due.length });
  return out;
}
/** A project with no task at all gets a "create the first task" start instead of the team view (#2). */
export const projectIsEmpty = (w: Ready) => w.model.tasks.length === 0 && w.model.unassigned.length === 0;
/** Assign picker: people who can take the task, most room first (spec B5). */
export type AssignCandidate = { id: string; label: string; row: WorkspaceRow | null; load: LoadInfo; assigned: boolean; allocationMinutes: number | null };
export function assignCandidates(w: Ready, task: BoardTask): AssignCandidate[] {
  const rows = new Map(w.rows.map(r => [r.employeeId, r]));
  return (task.option?.employees.assign ?? []).map(p => {
    const row = rows.get(p.id) ?? null;
    return { id: p.id, label: p.label, row, load: loadInfo(row?.plannedMinutes ?? null, row?.availableMinutes ?? null, row?.days ?? [], row?.pendingMinutes ?? 0), assigned: p.allocationMinutes !== undefined, allocationMinutes: p.allocationMinutes ?? null };
  }).sort((a, b) => {
    // Planned + pending hours (A1). Unknown capacity sits after anyone with known room and before anyone already over.
    const ra = a.load.totalRatio ?? (a.load.rank === 0 ? Infinity : 1.0001), rb = b.load.totalRatio ?? (b.load.rank === 0 ? Infinity : 1.0001);
    return ra - rb || a.label.localeCompare(b.label, "th") || a.id.localeCompare(b.id);
  });
}
