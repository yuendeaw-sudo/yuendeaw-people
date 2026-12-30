// Pure view selectors for the Work board (spec B2/B4/B5). They only reshape
// the already authorized workspace; they never widen what a role can see.
import type { WorkWorkspace, WorkspaceRow } from "./work-workspace";
import type { WorkTaskCard } from "./work-read-model";
import type { WorkTaskOption } from "./work-form-options";
import { kanbanColumn, loadInfo, type KanbanColumn, type LoadInfo } from "./work-labels";

type Ready = Extract<WorkWorkspace, { state: "ready" }>;
export type BoardTask = WorkTaskCard & { option: WorkTaskOption | null; people: readonly string[] };
export type WorkView = "mine" | "team" | "queue";

export function viewsFor(mode: "employee" | "manager"): WorkView[] {
  return mode === "manager" ? ["mine", "team", "queue"] : ["mine"];
}
/** Employees only ever get "mine", whatever ?view= says. Managers start on "team". */
export function resolveView(mode: "employee" | "manager", requested: unknown): WorkView {
  const views = viewsFor(mode);
  return typeof requested === "string" && (views as string[]).includes(requested) ? requested as WorkView : views[views.length > 1 ? 1 : 0];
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
  for (const t of tasks) columns[kanbanColumn(statusOf(t))].push(t);
  return columns;
}
export function queueTasks(w: Ready): BoardTask[] {
  const ids = new Set(w.model.unassigned.map(t => t.id));
  return boardTasks(w).filter(t => ids.has(t.id)).sort(byDue);
}

/** over = "ล้นแล้ว" or "ล้นวัน…" (rank 0, hours on days already over: the week or one day, R3-3);
 * risk = "อาจล้น" only (rank 1, over only once pending hours count). Never both (N4). */
export type TeamFilter = "due" | "over" | "risk" | "blocked";
export type TeamPerson = { row: WorkspaceRow; load: LoadInfo; tasks: BoardTask[] };
const weekEnd = (weekStart: string) => new Date(Date.parse(weekStart + "T00:00:00Z") + 6 * 86400000).toISOString().slice(0, 10);
const open = (t: BoardTask) => t.status !== "approved" && t.status !== "done";
export const dueThisWeek = (t: BoardTask, weekStart: string) => open(t) && t.dueDate !== null && t.dueDate >= weekStart && t.dueDate <= weekEnd(weekStart);

/** Over the whole week ("ล้นแล้ว") before over on one day ("ล้นวัน…", amber badge) within rank 0 (R3-3). */
const dayOnly = (l: LoadInfo) => (l.rank === 0 && l.tone === "warn" ? 1 : 0);
/** People sorted "overloaded first", then by name. Never by a score (spec B4). */
export function teamPeople(w: Ready): TeamPerson[] {
  const tasks = boardTasks(w);
  return w.rows.map(row => ({
    row, load: loadInfo(row.plannedMinutes, row.availableMinutes, row.days, row.pendingMinutes),
    tasks: tasks.filter(t => t.people.includes(row.employeeId)).sort(byDue),
  })).sort((a, b) => a.load.rank - b.load.rank || dayOnly(a.load) - dayOnly(b.load) || a.row.label.localeCompare(b.row.label, "th") || a.row.employeeId.localeCompare(b.row.employeeId));
}
export function teamCounts(w: Ready) {
  const people = teamPeople(w), tasks = boardTasks(w);
  return {
    due: w.model.dueThisWeek,
    over: people.filter(p => p.load.rank === 0).length,
    risk: people.filter(p => p.load.rank === 1).length,
    blocked: tasks.filter(t => t.status === "blocked").length,
    waiting: w.model.unassigned.length,
  };
}
export function filterTeam(people: readonly TeamPerson[], filter: TeamFilter | null, weekStart: string): TeamPerson[] {
  if (filter === "over") return people.filter(p => p.load.rank === 0);
  if (filter === "risk") return people.filter(p => p.load.rank === 1);
  if (filter === "blocked") return people.filter(p => p.tasks.some(t => t.status === "blocked"));
  if (filter === "due") return people.filter(p => p.tasks.some(t => dueThisWeek(t, weekStart)));
  return [...people];
}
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
