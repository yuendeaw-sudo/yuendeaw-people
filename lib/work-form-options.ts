import { nextWorkStatuses, type WorkCommandMode, type WorkOperation } from "./work-commands";
import type { ProjectSnapshot, TaskPriority } from "./work-project-snapshot";
import { hasTaskFields, isClosedStatus, reportableStatus, selfEditableStatus, type StatusSet } from "./work-status";

export type WorkOption = {id:string;label:string};
type DayMinutes = {date:string;minutes:number};
/** allocationMinutes: undefined = not on the task; null = on it without hours (0039). */
export type WorkEmployeeOption = WorkOption & {allocationMinutes?:number|null;planned:readonly DayMinutes[];cleanupOnly?:boolean};
export type WorkTaskOption = WorkOption & {
  /** null = no hours yet (0039). */
  status:string;title:string;minutes:number|null;start:string;due:string;
  /** Status set for the buttons of this task (P1-00); null = unknown, no status moves. */
  statusSet:StatusSet|null;
  /** D6: the actor is a PM assigned to this task and not the Work owner (no approve / return buttons). */
  ownWork:boolean;
  allowed:readonly WorkOperation[];
  employees:Record<"assign"|"unassign"|"plan",readonly WorkEmployeeOption[]>;
  reported:readonly DayMinutes[];
  /** P1-03 (0039). null = not sent (before 0039): the page says nothing about checking. */
  requiresApproval:boolean|null;priority:TaskPriority|null;
  /** The primary person (0039 role); null = none, or before 0039. */
  primaryId:string|null;
  /** in_progress → done is offered (0039, requires_approval = false, a PM or a person on the task). */
  directDone:boolean;
};
/** schemaVersion: work_schema_version() (0 = before 0038, 1 = 0038, 2 = 0039; null = unknown).
 * createPeople: who a PM can name when creating (assignable members); [] for an employee. */
export type WorkFormOptions = {mode:WorkCommandMode;statusSet:StatusSet|null;schemaVersion:number|null;projects:readonly WorkOption[];tasks:readonly WorkTaskOption[];today:string;createPeople:readonly WorkOption[]};

function bangkok(value:string):string{
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(value));
  const get=(key:string)=>parts.find(p=>p.type===key)!.value;
  return get("year")+"-"+get("month")+"-"+get("day")+"T"+get("hour")+":"+get("minute");
}
/** Presentation-only options from the validated, authorized server snapshot.
 * SQL rechecks every mutation; options are not an authorization boundary.
 * Do not mount on a hosted route before QA and role acceptance.
 */
/** workOwner: work_can_manage(null) answered true on the server (the one D6 exemption). */
export const defaultSchemaVersion=(set:StatusSet|null):number|null=>set==="legacy"?0:set==="workroom"?1:null;
export function buildWorkFormOptions(snapshot:ProjectSnapshot,now:string,statusSet:StatusSet|null="legacy",workOwner=false,schemaVersion:number|null=defaultSchemaVersion(statusSet)):WorkFormOptions|null{
  if(snapshot.state!=="ready"||!Number.isFinite(Date.parse(now)))return null;
  const {scope,model,memberIds,taskDetails,roster,assignments,days,reported}=snapshot;
  const manager=scope.mode==="manager",actor=scope.actorId,member=memberIds.includes(actor);
  // Reject an oversized expansion rather than allocate an unbounded task × roster payload.
  if(taskDetails.length*Math.max(1,roster.length)>100000)return null;
  const eligibleIds=new Set(roster.filter(p=>p.assignable).map(p=>p.employeeId));
  const byTask=new Map<string,typeof assignments[number][]>();
  const plannedByTask=new Map<string,Map<string,DayMinutes[]>>();
  const reportedByTask=new Map<string,DayMinutes[]>();
  for(const a of assignments){const rows=byTask.get(a.task_id)??[];rows.push(a);byTask.set(a.task_id,rows);}
  for(const d of days){const people=plannedByTask.get(d.task_id)??new Map<string,DayMinutes[]>();const rows=people.get(d.employee_id)??[];rows.push({date:d.work_date,minutes:d.planned_minutes});people.set(d.employee_id,rows);plannedByTask.set(d.task_id,people);}
  for(const d of reported){if(d.employee_id!==actor)continue;const rows=reportedByTask.get(d.task_id)??[];rows.push({date:d.work_date,minutes:d.reported_minutes});reportedByTask.set(d.task_id,rows);}
  const tasks=taskDetails.map(t=>{
    const rows=byTask.get(t.id)??[], own=rows.find(a=>a.employee_id===actor);
    const open=!isClosedStatus(t.status);
    const selfEditable=member&&t.created_by===actor&&t.self_editable&&rows.length===1&&!!own&&selfEditableStatus(t.status);
    const byEmployee=new Map(rows.map(a=>[a.employee_id,a]));
    const options=roster.map(p=>({id:p.employeeId,label:p.label,allocationMinutes:byEmployee.get(p.employeeId)?.allocation_minutes,planned:plannedByTask.get(t.id)?.get(p.employeeId)??[]}));
    const assigned=options.filter(p=>p.allocationMinutes!==undefined);
    const eligible=manager&&open?options.filter(p=>eligibleIds.has(p.id)):[];
    const ownWork=manager&&!!own&&!workOwner;
    // D6 (0038 work_unassign_task): on work under review an assigned PM cannot remove themselves.
    const staysOn=(id:string)=>statusSet==="workroom"&&t.status==="review"&&ownWork&&id===actor;
    const employees={
      assign:eligible,
      unassign:manager&&open?assigned.filter(p=>p.planned.length===0&&!staysOn(p.id)):[],
      // 0039: days need the person's hours first (work_set_assignment_day refuses an empty one).
      plan:open?(manager?assigned.filter(p=>p.allocationMinutes!==null).map(p=>eligibleIds.has(p.id)?p:{...p,label:p.label+" (ลดหรือล้างเวลาเดิมเท่านั้น)",cleanupOnly:true}):selfEditable?assigned.filter(p=>p.id===actor&&p.allocationMinutes!==null):[]):[],
    };
    // 0039 §8: work that needs no check may go in_progress → done (SQL rechecks the flag and the person).
    const directDone=statusSet==="workroom"&&hasTaskFields(schemaVersion)&&t.requires_approval===false&&t.status==="in_progress"&&(manager||(member&&!!own));
    const allowed:WorkOperation[]=[];
    if(selfEditable)allowed.push("editOwn");
    if(nextWorkStatuses(scope.mode,t.status,statusSet,ownWork,directDone).length)allowed.push("status");
    // P1-01: the "ติดปัญหา" flag exists only in the Workroom set, on open work, for a PM or an assignee.
    if(statusSet==="workroom"&&open&&(manager||(member&&!!own)))allowed.push("blocked");
    if(manager)allowed.push("reschedule");
    if(employees.assign.length)allowed.push("assign");
    if(employees.unassign.length)allowed.push("unassign");
    if(employees.plan.length)allowed.push("plan");
    if(member&&own&&reportableStatus(t.status))allowed.push("report");
    return {id:t.id,label:t.title,title:t.title,status:t.status,statusSet,ownWork,minutes:t.estimate_minutes,
      start:t.start_at===null?"":bangkok(t.start_at),due:t.due_at===null?"":bangkok(t.due_at),
      allowed,employees,reported:reportedByTask.get(t.id)??[],
      requiresApproval:t.requires_approval,priority:t.priority,primaryId:rows.find(a=>a.role==="primary")?.employee_id??null,directDone};
  });
  const createPeople=manager?roster.filter(p=>p.assignable).map(p=>({id:p.employeeId,label:p.label})):[];
  return {mode:scope.mode,statusSet,schemaVersion,projects:model.projects.map(p=>({id:p.id,label:p.name})),tasks,today:bangkok(now).slice(0,10),createPeople};
}
