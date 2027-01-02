import { projectWeeklyWorkload, type WeeklyPerson, type WorkAssignmentPlan, type WeeklyWorkloadRow } from "./traffic-workload";
import { isBlockedTask, isClosedStatus, isWorkStatus, type WorkStatus } from "./work-status";

// P1-00: both status sets are always readable; see lib/work-status.ts.
export { workStatuses, type WorkStatus } from "./work-status";
export type WorkScope = {
  mode: "employee" | "manager";
  actorId: string;
  projectIds: readonly string[];
};
export type WorkSource = {
  // Only a trusted server adapter may certify a complete, authorized snapshot.
  // All assignment dates (not just the displayed week) must be included.
  complete: true;
  projects: readonly {id:string;name:string}[];
  tasks: readonly {id:string;project_id:string;title:string;status:WorkStatus;estimate_minutes:number|null;due_at:string|null;updated_at:string;is_blocked?:boolean;blocked_reason?:string|null}[];
  // P1-02 (0039): hours are optional. null = "ยังไม่มีข้อมูล", never 0.
  assignments: readonly {task_id:string;employee_id:string;allocation_minutes:number|null}[];
  days: readonly {task_id:string;employee_id:string;work_date:string;planned_minutes:number}[];
  reported: readonly {task_id:string;employee_id:string;work_date:string;reported_minutes:number}[];
};
export type WorkTaskCard = {
  id:string; projectId:string; projectName:string; title:string; status:WorkStatus;
  /** Legacy "blocked" status or the Workroom is_blocked flag. */
  blocked:boolean;
  /** Reason for the Workroom flag (0038); null for legacy "blocked" or no flag. */
  blockedReason:string|null;
  /** null = no hours yet (0039); show "ยังไม่มีข้อมูล", never 0. */
  estimateMinutes:number|null; dueDate:string|null; overdue:boolean; stale:boolean;
  assigneeCount:number|null; plannedMinutes:number; reportedMinutes:number;
};
export type WorkReadModel =
  | {state:"unavailable"}
  | {state:"ready"; mode:WorkScope["mode"]; projects:WorkSource["projects"];
      tasks:WorkTaskCard[]; unassigned:WorkTaskCard[]; workload:WeeklyWorkloadRow[];
      reportedByEmployee: {employeeId:string; minutes:number}[]; dueThisWeek:number; overloaded:number; unknownCapacity:number};
const active = (status:WorkStatus) => !isClosedStatus(status);
const key = (...parts:string[]) => JSON.stringify(parts);
function requireValid(condition:unknown): asserts condition {
  if (!condition) throw new Error("Invalid or incomplete scoped Work snapshot");
}
function minutes(n:number,max:number) { requireValid(Number.isSafeInteger(n)&&n>=1&&n<=max); }
function date(value:string) {
  requireValid(/^\d{4}-\d{2}-\d{2}$/.test(value));
  const t=Date.parse(value+"T00:00:00Z");
  requireValid(Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value);
  return t;
}
function instant(value:string) {
  requireValid(/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value));
  const t=Date.parse(value);requireValid(Number.isFinite(t));return t;
}
function bangkokDate(value:string) {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(instant(value));
  const get=(type:string)=>parts.find(p=>p.type===type)?.value;
  return [get("year"),get("month"),get("day")].join("-");
}
function unique<T>(rows:readonly T[],id:(row:T)=>string) {
  const map=new Map<string,T>();
  for(const row of rows){const k=id(row);requireValid(k&&!map.has(k));map.set(k,row);}
  return map;
}
/** Defense-in-depth validation; not an authorization mechanism. Never run this on unrestricted browser data.
 * Manager scope is explicitly limited to managed projects, not a company-wide capacity verdict.
 * Employee view only includes their own assignments and time. Historical manager-visible time is retained.
 */
export function buildWorkReadModel(weekStart:string,now:string,scope:WorkScope,people:readonly WeeklyPerson[],source:WorkSource|null):WorkReadModel {
  if(source===null) return {state:"unavailable"};
  requireValid(source.complete===true && scope.actorId && ["employee","manager"].includes(scope.mode));
  const start=date(weekStart),end=new Date(start+6*86400000).toISOString().slice(0,10);
  const today=bangkokDate(now),nowMs=instant(now);
  const personMap=unique(people,p=>p.employeeId);
  const projectIds=new Set(scope.projectIds);
  requireValid(projectIds.size===scope.projectIds.length&&scope.projectIds.every(Boolean));
  if(scope.mode==="employee") requireValid(people.length===1&&personMap.has(scope.actorId));
  const projects=unique(source.projects,p=>p.id);
  requireValid(projects.size===projectIds.size);
  for(const p of projects.values()) requireValid(projectIds.has(p.id)&&p.name.trim());
  const tasks=unique(source.tasks,t=>t.id);
  for(const t of tasks.values()){
    requireValid(projects.has(t.project_id)&&t.title.trim()&&isWorkStatus(t.status)&&(t.is_blocked===undefined||typeof t.is_blocked==="boolean"));
    requireValid(t.blocked_reason===undefined||t.blocked_reason===null||(typeof t.blocked_reason==="string"&&t.is_blocked===true&&[...t.blocked_reason].length<=500));
    if(t.estimate_minutes!==null) minutes(t.estimate_minutes,100800);instant(t.updated_at);if(t.due_at!==null) instant(t.due_at);
  }
  const assignments=unique(source.assignments,a=>key(a.task_id,a.employee_id));
  const plans=new Map<string,WorkAssignmentPlan>();
  const taskAssignees=new Map<string,number>();
  for(const [k,a] of assignments){
    requireValid(tasks.has(a.task_id)&&personMap.has(a.employee_id));
    if(scope.mode==="employee") requireValid(a.employee_id===scope.actorId);
    if(a.allocation_minutes!==null) minutes(a.allocation_minutes,100800);
    plans.set(k,{taskId:a.task_id,employeeId:a.employee_id,allocationMinutes:a.allocation_minutes,days:[]});
    taskAssignees.set(a.task_id,(taskAssignees.get(a.task_id)??0)+1);
  }
  if(scope.mode==="employee") for(const t of tasks.values()) requireValid(taskAssignees.has(t.id));
  const plannedByTask=new Map<string,number>();
  const reportedByTask=new Map<string,number>();
  const reportedByEmployee=new Map(people.map(p=>[p.employeeId,0]));
  const seenDays=unique(source.days,d=>key(d.task_id,d.employee_id,d.work_date));
  for(const d of seenDays.values()){
    const plan=plans.get(key(d.task_id,d.employee_id));requireValid(plan);
    date(d.work_date);minutes(d.planned_minutes,100800);
    plan.days=[...plan.days,{date:d.work_date,minutes:d.planned_minutes}];
    if(d.work_date>=weekStart&&d.work_date<=end) plannedByTask.set(d.task_id,(plannedByTask.get(d.task_id)??0)+d.planned_minutes);
  }
  const seenReported=unique(source.reported,d=>key(d.task_id,d.employee_id,d.work_date));
  const reportedDaily=new Map<string,number>();
  for(const d of seenReported.values()){
    requireValid(tasks.has(d.task_id)&&personMap.has(d.employee_id));
    if(scope.mode==="employee") requireValid(d.employee_id===scope.actorId&&assignments.has(key(d.task_id,d.employee_id)));
    date(d.work_date);requireValid(d.work_date<=today);minutes(d.reported_minutes,1440);
    const k=key(d.employee_id,d.work_date),total=(reportedDaily.get(k)??0)+d.reported_minutes;
    requireValid(total<=1440);reportedDaily.set(k,total);
    if(d.work_date>=weekStart&&d.work_date<=end){
      reportedByTask.set(d.task_id,(reportedByTask.get(d.task_id)??0)+d.reported_minutes);
      reportedByEmployee.set(d.employee_id,(reportedByEmployee.get(d.employee_id)??0)+d.reported_minutes);
    }
  }
  // Keep closed tasks' historical weekly plans visible; unplanned remainder is not an active backlog count.
  const workload=projectWeeklyWorkload(weekStart,people,[...plans.values()]);
  const cards=source.tasks.map(t=>{
    const dueDate=t.due_at===null?null:bangkokDate(t.due_at);
    return {id:t.id,projectId:t.project_id,projectName:projects.get(t.project_id)!.name,title:t.title,status:t.status,
      blocked:isBlockedTask(t.status,t.is_blocked),blockedReason:t.is_blocked===true&&typeof t.blocked_reason==="string"?t.blocked_reason:null,estimateMinutes:t.estimate_minutes,dueDate,overdue:active(t.status)&&t.due_at!==null&&instant(t.due_at)<nowMs,
      stale:active(t.status)&&nowMs-instant(t.updated_at)>=86400000,
      assigneeCount:scope.mode==="manager"?(taskAssignees.get(t.id)??0):null,
      plannedMinutes:plannedByTask.get(t.id)??0,reportedMinutes:reportedByTask.get(t.id)??0};
  });
  return {state:"ready",mode:scope.mode,projects:source.projects.map(p=>({id:p.id,name:p.name})),tasks:cards,
    unassigned:scope.mode==="manager"?cards.filter(t=>t.assigneeCount===0&&active(t.status)):[],
    workload,reportedByEmployee:[...reportedByEmployee].map(([employeeId,minutes])=>({employeeId,minutes})),
    dueThisWeek:cards.filter(t=>active(t.status)&&t.dueDate!==null&&t.dueDate>=weekStart&&t.dueDate<=end).length,
    overloaded:workload.filter(w=>w.overloaded===true).length,unknownCapacity:workload.filter(w=>w.overloaded===null).length};
}
