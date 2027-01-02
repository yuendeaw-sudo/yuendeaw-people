import { employeeMaySet, reviewDecisions, statusesFor, statusTransitions, type StatusSet } from "./work-status";
// Work RPC input contract; database authorization remains authoritative.
// No actor, role, or service credential is ever sent as an RPC argument.
export const workOperations = ["create","editOwn","status","blocked","assign","unassign","reschedule","plan","report"] as const;
export type WorkOperation = typeof workOperations[number];
export type WorkCommandMode = "employee" | "manager";
type Args = Record<string, string | number | boolean | null>;
export type WorkRpc = { name: string; args: Args };
const managerOnly = new Set<WorkOperation>(["assign","unassign","reschedule"]);
/** Moves for the card buttons. set = the server's work_schema_version() answer; null shows none. */
export function nextWorkStatuses(mode: WorkCommandMode, current: string, set: StatusSet | null = "legacy", ownWork = false): string[] {
  return set === null ? [] : statusTransitions(set, mode, current, ownWork);
}
export function operationsFor(mode: WorkCommandMode): WorkOperation[] {
  return workOperations.filter(op => mode === "manager" || !managerOnly.has(op));
}
function invalid(): never { throw new Error("ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง"); }
function str(value: unknown): string {
  if (typeof value !== "string") return invalid();
  return value.trim();
}
function uuid(value: unknown): string {
  const s = str(value);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return invalid();
  return s.toLowerCase();
}
function title(value: unknown): string {
  const s = str(value);
  if (!s || [...s].length > 200) return invalid();
  return s;
}
function mins(value: unknown, min: number, max: number): number {
  const s = str(value);
  if (!/^\d+$/.test(s)) return invalid();
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < min || n > max) return invalid();
  return n;
}
/** "ติดปัญหา" reason (SCHEMA 4): 1-500 characters after trimming, as work_set_blocked checks. */
export const BLOCKED_REASON_MAX = 500;
function reason(value: unknown): string {
  const s = str(value);
  if (!s || [...s].length > BLOCKED_REASON_MAX) return invalid();
  return s;
}
function date(value: unknown): string {
  const s = str(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s < "1900-01-01" || s > "9998-12-31") return invalid();
  const ms = Date.parse(s + "T00:00:00Z");
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10) !== s) return invalid();
  return s;
}
function localInstant(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)) return invalid();
  date(s.slice(0,10));
  return s + ":00+07:00"; // Bangkok wall-clock, independent of browser timezone.
}
function schedule(v: Record<string,unknown>) {
  const p_start = localInstant(v.start), p_due = localInstant(v.due);
  if (p_start && p_due && p_start > p_due) return invalid();
  return {p_start,p_due};
}
/** set picks which status values a status change may send (P1-00) and whether the
 * "ติดปัญหา" flag exists (P1-01, Workroom only). Other operations ignore it.
 * null (database version unknown) rejects every status or flag change before any RPC. */
export function buildWorkRpc(mode: WorkCommandMode, op: WorkOperation, v: Record<string,unknown>, set: StatusSet | null = "legacy"): WorkRpc {
  if (!["employee","manager"].includes(mode) || !operationsFor(mode).includes(op)) return invalid();
  if (op === "create") return {name:"work_create_task",args:{p_project:uuid(v.project),p_title:title(v.title),p_minutes:mins(v.minutes,1,100800),...schedule(v)}};
  const p_task = uuid(v.task);
  switch (op) {
    case "editOwn": return {name:"work_edit_own_task",args:{p_task,p_title:title(v.title),p_minutes:mins(v.minutes,1,100800),...schedule(v)}};
    case "status": {
      const p_status = str(v.status);
      if (set === null || !statusesFor(set).includes(p_status) || (mode==="employee" && !employeeMaySet(set,p_status))) return invalid();
      return {name:"work_set_task_status",args:{p_task,p_status}};
    }
    case "blocked": {
      // The flag exists only from 0038 (Workroom set); legacy and unknown sets send nothing.
      if (set !== "workroom" || (v.blocked !== "1" && v.blocked !== "0")) return invalid();
      return v.blocked === "1" ? {name:"work_set_blocked",args:{p_task,p_blocked:true,p_reason:reason(v.reason)}}
        : {name:"work_set_blocked",args:{p_task,p_blocked:false,p_reason:null}};
    }
    case "assign": return {name:"work_assign_task",args:{p_task,p_employee:uuid(v.employee),p_minutes:mins(v.minutes,1,100800)}};
    case "unassign": return {name:"work_unassign_task",args:{p_task,p_employee:uuid(v.employee)}};
    case "reschedule": return {name:"work_reschedule_task",args:{p_task,...schedule(v)}};
    case "plan": return {name:"work_set_assignment_day",args:{p_task,p_employee:uuid(v.employee),p_date:date(v.date),p_minutes:mins(v.minutes,0,100800)}};
    case "report": return {name:"work_set_reported_time",args:{p_task,p_date:date(v.date),p_minutes:mins(v.minutes,0,1440)}};
    default: return invalid();
  }
}
export type WorkCommandResult = {ok:true} | {ok:false;message:string};
/** D6 (0038 §7): SQL refuses approve / return by someone who does the work or sent it to review. */
export const SELF_REVIEW_MESSAGE = "งานนี้คุณเป็นคนทำหรือเป็นคนส่งตรวจ จึงให้ผ่านหรือส่งกลับเองไม่ได้ ให้หัวหน้าคนอื่นหรือเจ้าของระบบงานตรวจ";
function selfReview(rpc: WorkRpc, error: unknown): boolean {
  if (rpc.name !== "work_set_task_status" || !reviewDecisions.includes(String(rpc.args.p_status))) return false;
  const e = typeof error === "object" && error !== null ? error as {code?: unknown; message?: unknown} : {};
  return e.code === "42501" && typeof e.message === "string" && e.message.includes("cannot review own work");
}
/** D6 (0038 work_unassign_task): an assigned PM cannot remove themselves from work under review. */
export const LEAVE_REVIEW_MESSAGE = "งานนี้รอตรวจอยู่ คุณจึงถอนชื่อตัวเองออกตอนนี้ไม่ได้ ให้ถอนการส่งตรวจก่อน หรือให้หัวหน้าคนอื่นหรือเจ้าของระบบงานตรวจ";
function leaveReview(rpc: WorkRpc, error: unknown): boolean {
  if (rpc.name !== "work_unassign_task") return false;
  const e = typeof error === "object" && error !== null ? error as {code?: unknown; message?: unknown} : {};
  return e.code === "42501" && typeof e.message === "string" && e.message.includes("cannot leave work under review");
}
export type WorkRpcExecutor = (rpc: WorkRpc) => Promise<{error:unknown}>;
/** Invoke only with a user-session RPC executor after hosted QA; never a service-role client.
 * Do not auto-retry: a lost response does not prove a mutation failed.
 */
export async function executeWorkCommand(mode: WorkCommandMode, op: WorkOperation, input: Record<string,unknown>, execute: WorkRpcExecutor, set: StatusSet | null = "legacy"): Promise<WorkCommandResult> {
  let rpc: WorkRpc;
  try { rpc=buildWorkRpc(mode,op,input,set); }
  catch { return {ok:false,message:"ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง"}; }
  try {
    const result=await execute(rpc);
    if (result.error !== null) return {ok:false,message:selfReview(rpc,result.error) ? SELF_REVIEW_MESSAGE : leaveReview(rpc,result.error) ? LEAVE_REVIEW_MESSAGE : "บันทึกไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ สถานะงาน และข้อมูลล่าสุด"};
    return {ok:true};
  } catch {
    return {ok:false,message:"ยังยืนยันผลไม่ได้ กรุณาโหลดข้อมูลล่าสุดก่อนลองอีกครั้ง"};
  }
}
