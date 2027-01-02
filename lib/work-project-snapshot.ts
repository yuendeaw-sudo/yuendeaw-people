import { buildWorkReadModel, type WorkSource, type WorkScope, type WorkReadModel } from "./work-read-model";
import { isWorkStatus } from "./work-status";

export type WorkRosterEntry = {employeeId:string;label:string;assignable:boolean};
/** P1-03: 0039 fields. null = a snapshot from before 0039 (the field is not sent). */
export type TaskPriority = "low"|"normal"|"high"|"urgent";
type TaskDetails = WorkSource["tasks"][number] & {start_at:string|null; created_by:string; self_editable:boolean;
  task_no:number|null; priority:TaskPriority|null; requires_approval:boolean|null};
type AssignmentRow = WorkSource["assignments"][number] & {role:"primary"|"collaborator"|null};
export type ProjectSnapshot =
  | {state:"unavailable"}
  | {state:"ready"; scope:WorkScope; model:Extract<WorkReadModel,{state:"ready"}>; memberIds:string[]; taskDetails:TaskDetails[]; roster:WorkRosterEntry[]; assignments:AssignmentRow[]; days:WorkSource["days"]; reported:WorkSource["reported"]};
const unavailable=():ProjectSnapshot=>({state:"unavailable"});
function check(condition:unknown):asserts condition {if(!condition)throw new Error("Invalid Work project snapshot");}
function record(x:unknown):Record<string,unknown>{check(x!==null&&typeof x==="object"&&!Array.isArray(x));return x as Record<string,unknown>;}
function arr(x:unknown):unknown[]{check(Array.isArray(x));return x;}
function str(x:unknown):string{check(typeof x==="string"&&x.trim());return x;}
function uuid(x:unknown):string{const s=str(x);check(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s));return s;}
function num(x:unknown):number{check(typeof x==="number"&&Number.isSafeInteger(x));return x;}
// P1-02 (0039): hours may be empty. A snapshot from before 0039 always sends a number.
function nullableNum(x:unknown):number|null{return x===null?null:num(x);}
function timestamp(x:unknown):string{const s=str(x);check(/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(s)&&Number.isFinite(Date.parse(s)));return s;}
function nullableTimestamp(x:unknown):string|null{return x===null?null:timestamp(x);}
function unique(ids:readonly string[]){check(new Set(ids).size===ids.length);}
function bool(x:unknown):boolean{check(typeof x==="boolean");return x;}
function role(x:unknown):AssignmentRow["role"]{if(x===undefined)return null;check(x==="primary"||x==="collaborator");return x;}
function priority(x:unknown):TaskPriority{check(x==="low"||x==="normal"||x==="high"||x==="urgent");return x;}
/** Decode only a snapshot from an authenticated server RPC; this is not an authorization boundary.
 * The directory is minimal and scoped; no employee schedule is assumed. Unknown capacity stays unknown.
 * Do not expose raw snapshot JSON or mount on a route before hosted QA.
 */
export function decodeProjectSnapshot(raw:unknown,projectId:string,actorId:string,weekStart:string,now:string):ProjectSnapshot{
  try{
    uuid(projectId);uuid(actorId);
    const s=record(raw);
    check(s.complete===true&&s.actorId===actorId&&(s.mode==="employee"||s.mode==="manager"));
    const projects=arr(s.projects).map(x=>{const p=record(x);return {id:uuid(p.id),name:str(p.name)};});
    check(projects.length===1&&projects[0].id===projectId);
    const memberIds=arr(s.memberIds).map(uuid);unique(memberIds);
    if(s.mode==="employee")check(memberIds.length===1&&memberIds[0]===actorId);
    const roster=arr(s.roster).map(x=>{const p=record(x);check(typeof p.assignable==="boolean");return {employeeId:uuid(p.employee_id),label:str(p.label),assignable:p.assignable};});
    unique(roster.map(p=>p.employeeId));
    const taskDetails=arr(s.tasks).map(x=>{
      // P1-00: either status set is readable. is_blocked and blocked_reason come from 0038;
      // a snapshot from before 0038 (or after its rollback) sends neither.
      const t=record(x),status=str(t.status);check(isWorkStatus(status)&&typeof t.self_editable==="boolean");
      check(t.is_blocked===undefined||typeof t.is_blocked==="boolean");
      check(t.blocked_reason===undefined||t.blocked_reason===null||(t.is_blocked===true&&typeof t.blocked_reason==="string"&&[...t.blocked_reason].length<=500));
      const start=nullableTimestamp(t.start_at),due=nullableTimestamp(t.due_at);
      check(start===null||due===null||Date.parse(start)<=Date.parse(due));
      return {id:uuid(t.id),project_id:uuid(t.project_id),title:str(t.title),status,
        is_blocked:t.is_blocked===true,blocked_reason:t.is_blocked===true&&typeof t.blocked_reason==="string"?t.blocked_reason:null,estimate_minutes:nullableNum(t.estimate_minutes),start_at:start,due_at:due,updated_at:timestamp(t.updated_at),
        created_by:uuid(t.created_by),self_editable:t.self_editable,
        task_no:t.task_no===undefined?null:num(t.task_no),
        priority:t.priority===undefined?null:priority(t.priority),
        requires_approval:t.requires_approval===undefined?null:bool(t.requires_approval)};
    });
    const assignments=arr(s.assignments).map(x=>{const a=record(x);return {task_id:uuid(a.task_id),employee_id:uuid(a.employee_id),allocation_minutes:nullableNum(a.allocation_minutes),
      role:role(a.role)};});
    const days=arr(s.days).map(x=>{const d=record(x);return {task_id:uuid(d.task_id),employee_id:uuid(d.employee_id),work_date:str(d.work_date),planned_minutes:num(d.planned_minutes)};});
    const reported=arr(s.reported).map(x=>{const d=record(x);return {task_id:uuid(d.task_id),employee_id:uuid(d.employee_id),work_date:str(d.work_date),reported_minutes:num(d.reported_minutes)};});
    check(taskDetails.length+assignments.length+days.length+reported.length+memberIds.length+roster.length<=20000);
    const members=new Set(memberIds);
    // Current assignment FK requires project membership. Historical reported hours may outlive membership.
    check(assignments.every(a=>members.has(a.employee_id)));
    // 0039: at most one primary person per task (the unique index); trust nothing else.
    unique(assignments.filter(a=>a.role==="primary").map(a=>a.task_id));
    const peopleIds=s.mode==="employee"?[actorId]:[...new Set([...memberIds,...reported.map(d=>d.employee_id)])];
    const rosterIds=new Set(roster.map(p=>p.employeeId));
    check(rosterIds.size===peopleIds.length&&peopleIds.every(id=>rosterIds.has(id)));
    check(roster.every(p=>!p.assignable||(s.mode==="manager"&&members.has(p.employeeId))));
    const scope:WorkScope={mode:s.mode,actorId,projectIds:[projectId]};
    const model=buildWorkReadModel(weekStart,now,scope,peopleIds.map(employeeId=>({employeeId,capacity:[]})),
      {complete:true,projects,tasks:taskDetails,assignments,days,reported});
    check(model.state==="ready");
    return {state:"ready",scope,model,memberIds,taskDetails,roster,assignments,days,reported};
  }catch{return unavailable();}
}
