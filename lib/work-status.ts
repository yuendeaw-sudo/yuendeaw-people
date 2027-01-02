// Workroom P1-00: one place for both task status sets (SCHEMA 3.1-3.3).
// Read side accepts every value from both sets, always. Write side sends only the
// set the database says it runs (work_schema_version), never a guess from read values.
// Presentation and pre-checks only: SQL stays the authority for every transition.

export const legacyStatuses = ["backlog","ready","in_progress","review","revision","approved","done","blocked"] as const;
export const workroomStatuses = ["backlog","todo","in_progress","waiting","review","changes_requested","done","cancelled"] as const;
export const workStatuses = [...new Set<string>([...legacyStatuses,...workroomStatuses])] as readonly WorkStatus[];
export type LegacyStatus = typeof legacyStatuses[number];
export type WorkroomStatus = typeof workroomStatuses[number];
export type WorkStatus = LegacyStatus | WorkroomStatus;
/** Which values the database accepts on write. null = unknown: hide status buttons, ask for a reload. */
export type StatusSet = "legacy" | "workroom";

export const isWorkStatus = (value: unknown): value is WorkStatus =>
  typeof value === "string" && (workStatuses as readonly string[]).includes(value);
/** Closed work: not active, not overdue, not counted as load. */
export const isClosedStatus = (status: string) => status === "approved" || status === "done" || status === "cancelled";
/** Legacy "blocked" status, or the Workroom is_blocked flag (status stays as it was). */
export const isBlockedTask = (status: string, flag = false) => status === "blocked" || flag === true;

/** Status set from the server-side work_schema_version() call (plan P1-00, SCHEMA 7, N4).
 * - a Workroom version >= 1 → "workroom"
 * - PGRST202 (function not in the schema cache: 0038 not run, or rolled back) → "legacy"
 * - any other error or value → null (never guess). */
export function statusSetFromSignal(result: { data: unknown; error: unknown }): StatusSet | null {
  const error = result.error;
  if (error !== null && error !== undefined) {
    return typeof error === "object" && (error as { code?: unknown }).code === "PGRST202" ? "legacy" : null;
  }
  return typeof result.data === "number" && Number.isSafeInteger(result.data) && result.data >= 1 ? "workroom" : null;
}

/** P1-03: the version number itself (SCHEMA 7). 0 = before 0038 (PGRST202), 1 = 0038, 2 = 0039.
 * null = unknown (never guess). Screens that need 0039 fields (one-step create with a primary
 * person, optional hours, work that needs no check) check FIELDS_VERSION. */
export function schemaVersionFromSignal(result: { data: unknown; error: unknown }): number | null {
  const set = statusSetFromSignal(result);
  if (set === "legacy") return 0;
  return set === "workroom" ? result.data as number : null;
}
export const FIELDS_VERSION = 2;
export const hasTaskFields = (version: number | null | undefined) => typeof version === "number" && version >= FIELDS_VERSION;

export const statusesFor = (set: StatusSet): readonly string[] => set === "workroom" ? workroomStatuses : legacyStatuses;
/** A page opened before 0038 ran (or before its rollback) sends the other set's values. The server
 * answers with this and the page reloads (it always reloads after a command); no data changes. */
export const STATUS_SET_CHANGED = "ระบบงานอัปเดตแล้ว กรุณาลองอีกครั้ง";

const legacyTransitions: Record<string, readonly string[]> = {
  backlog:["ready","blocked"],ready:["in_progress","blocked"],in_progress:["review","blocked"],
  review:["revision","approved"],revision:["in_progress","blocked"],approved:["done","revision"],
  blocked:["ready","in_progress"],done:[],
};
// SCHEMA 3.3. Until 0041 adds work_submit_for_review / work_decide_review (P1-05), the
// review moves go through work_set_task_status like today. in_progress → done is not
// offered: requires_approval (0039) defaults to true, so work goes through review.
const workroomTransitions: Record<string, readonly string[]> = {
  backlog:["todo","in_progress","cancelled"],
  todo:["in_progress","backlog","cancelled"],
  in_progress:["review","waiting","cancelled"],
  waiting:["in_progress","cancelled"],
  review:["done","changes_requested","in_progress","cancelled"],
  changes_requested:["review","cancelled"],
  done:["in_progress"],
  cancelled:["backlog"],
};
// Targets only a PM (or reviewer) may choose; employees never get these buttons.
const employeeBlocked: Record<StatusSet, readonly string[]> = {
  legacy:["approved","done","revision"],
  workroom:["done","changes_requested","cancelled","backlog"],
};
// Sources an employee cannot move out of (PM reopen / restore only).
const employeeFrozen: Record<StatusSet, readonly string[]> = { legacy:[], workroom:["done","cancelled"] };

/** D6 (SCHEMA 3.3 interim, 3.5; 0038 §7): the decision moves out of review. SQL answers 42501 when
 * the actor is an assignee of the task or was the latest to send it to review; the Work owner is exempt. */
export const reviewDecisions: readonly string[] = ["done","changes_requested"];

/** ownWork: the actor is an assignee of this task and not the Work owner (D6). A manager then gets no
 * approve / return buttons on review work. The browser cannot see who sent the work to review;
 * SQL refuses that case too, and the message says why (work-commands.ts). */
/** directDone (0039 §8): in_progress → done for work that needs no check (requires_approval = false),
 * for a PM or a person on the task. Only the form options set it (version 2 and the task's own flag). */
export function statusTransitions(set: StatusSet, mode: "employee" | "manager", current: string, ownWork = false, directDone = false): string[] {
  const table = set === "workroom" ? workroomTransitions : legacyTransitions;
  const base = Object.hasOwn(table, current) ? table[current] : [];
  const direct = set === "workroom" && directDone && current === "in_progress";
  const next = direct ? ["done", ...base] : base;
  if (mode === "manager") return set === "workroom" && current === "review" && ownWork ? next.filter(s => !reviewDecisions.includes(s)) : [...next];
  if (employeeFrozen[set].includes(current)) return [];
  return next.filter(s => (direct && s === "done") || !employeeBlocked[set].includes(s));
}
/** Status values an employee may send at all in this set (pre-check before the RPC). */
export const employeeMaySet = (set: StatusSet, status: string) => !employeeBlocked[set].includes(status);

// Time and self-edit windows. Values of both sets never overlap in meaning, so one list serves both.
export const selfEditableStatus = (status: string) => status === "backlog" || status === "ready" || status === "todo";
export const reportableStatus = (status: string) =>
  ["in_progress","review","revision","blocked","waiting","changes_requested"].includes(status);
