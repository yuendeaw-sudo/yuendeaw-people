import { buildPersonalCapacity, type CapacitySource } from "./work-capacity";
import { buildWorkReadModel, type WorkReadModel, type WorkStatus } from "./work-read-model";
import { buildWorkFormOptions, defaultSchemaVersion, type WorkFormOptions } from "./work-form-options";
import type { ProjectSnapshot } from "./work-project-snapshot";
import { mondayOf } from "./work-labels";
import { isClosedStatus, type StatusSet } from "./work-status";

type TaskBlock={id:string;title:string;status:WorkStatus;minutes:number};
export type WorkspaceDay={date:string;availableMinutes:number|null;plannedMinutes:number|null;reportedMinutes:number;overloaded:boolean|null;blocks:TaskBlock[]};
/** Per task for this person: hours assigned, and the part not on any day yet (open tasks, current week onward). */
/** assignedMinutes null = no hours yet (0039): nothing pending. */
export type TaskHours={assignedMinutes:number|null;pendingMinutes:number};
export type WorkspaceRow={employeeId:string;label:string;availableMinutes:number|null;plannedMinutes:number|null;reportedMinutes:number;unplannedMinutes:number|null;pendingMinutes:number;taskHours:Record<string,TaskHours>;overloaded:boolean|null;days:WorkspaceDay[]};
/** statusSet: what the database accepts on write (work_schema_version); null = unknown, status buttons hidden. */
export type WorkWorkspace={state:"unavailable"}|{state:"ready";actorId:string;projectId:string;weekStart:string;todayWeek:string;statusSet:StatusSet|null;schemaVersion:number|null;model:Extract<WorkReadModel,{state:"ready"}>;form:WorkFormOptions;rows:WorkspaceRow[];taskPeople:Record<string,string[]>};
const unavailable=():WorkWorkspace=>({state:"unavailable"});
const key=(...parts:string[])=>JSON.stringify(parts);
/** Build only on the server from already scoped data. No raw snapshot or HR leave rows are returned.
 * Capacity source must be authorized for exactly this roster and week; null stays unknown.
 * The caller must not mount a live route until hosted role/runtime acceptance.
 */
/** schemaVersion: work_schema_version() as a number (P1-03); by default derived from statusSet. */
export function buildWorkWorkspace(snapshot:ProjectSnapshot,weekStart:string,now:string,capacity:CapacitySource|null,statusSet:StatusSet|null="legacy",workOwner=false,schemaVersion:number|null=defaultSchemaVersion(statusSet)):WorkWorkspace{
  if(snapshot.state!=="ready")return unavailable();
  try{
    const form=buildWorkFormOptions(snapshot,now,statusSet,workOwner,schemaVersion);
    if(!form)return unavailable();
    const ineligible=new Set(snapshot.scope.mode==="manager"?snapshot.roster.filter(p=>!p.assignable).map(p=>p.employeeId):[]);
    // Company closures normally yield zero even with missing schedule. For a
    // historical or suspended member, preserve unknown for every date instead.
    const people=buildPersonalCapacity(weekStart,snapshot.roster,capacity).map(p=>ineligible.has(p.employeeId)
      ? {...p,capacity:p.capacity.map(d=>({...d,minutes:null}))}:p);
    const model=buildWorkReadModel(weekStart,now,snapshot.scope,people,{complete:true,projects:snapshot.model.projects,tasks:snapshot.taskDetails,assignments:snapshot.assignments,days:snapshot.days,reported:snapshot.reported});
    if(model.state!=="ready")return unavailable();
    const labels=new Map(snapshot.roster.map(p=>[p.employeeId,p.label]));
    const taskMap=new Map(model.tasks.map(t=>[t.id,t]));
    const blocks=new Map<string,TaskBlock[]>();
    const dailyReported=new Map<string,number>();
    const taskPeople:Record<string,string[]>={};
    for(const a of snapshot.assignments)(taskPeople[a.task_id]??=[]).push(a.employee_id);
    for(const d of snapshot.days){
      const t=taskMap.get(d.task_id);
      if(!t)return unavailable();
      const k=key(d.employee_id,d.work_date),values=blocks.get(k)??[];
      values.push({id:t.id,title:t.title,status:t.status,minutes:d.planned_minutes});blocks.set(k,values);
    }
    for(const d of snapshot.reported){
      const k=key(d.employee_id,d.work_date);
      dailyReported.set(k,(dailyReported.get(k)??0)+d.reported_minutes);
    }
    const weeklyReported=new Map(model.reportedByEmployee.map(r=>[r.employeeId,r.minutes]));
    // A1: hours assigned on open tasks but not on any day yet. unplannedMinutes also counts
    // closed tasks (historical), so derive the active remainder here from the same scoped rows.
    // It is a backlog, not tied to one week: count it only from the current week onward.
    const todayWeek=mondayOf(form.today);
    const scheduled=new Map<string,number>();
    for(const d of snapshot.days)scheduled.set(key(d.task_id,d.employee_id),(scheduled.get(key(d.task_id,d.employee_id))??0)+d.planned_minutes);
    const pending=new Map<string,number>(),taskHours=new Map<string,Record<string,TaskHours>>();
    for(const a of snapshot.assignments){
      const status=taskMap.get(a.task_id)?.status;
      const counted=weekStart>=todayWeek&&!isClosedStatus(status??"");
      const rest=counted&&a.allocation_minutes!==null?Math.max(0,a.allocation_minutes-(scheduled.get(key(a.task_id,a.employee_id))??0)):0;
      // N5: the person's own figures per task, from the same scoped rows (no extra read).
      const mine=taskHours.get(a.employee_id)??{};mine[a.task_id]={assignedMinutes:a.allocation_minutes,pendingMinutes:rest};taskHours.set(a.employee_id,mine);
      if(rest>0)pending.set(a.employee_id,(pending.get(a.employee_id)??0)+rest);
    }
    const rows=model.workload.map(w=>({employeeId:w.employeeId,label:labels.get(w.employeeId)??"พนักงาน",availableMinutes:w.availableMinutes,plannedMinutes:w.plannedMinutes,unplannedMinutes:w.unplannedMinutes,pendingMinutes:pending.get(w.employeeId)??0,taskHours:taskHours.get(w.employeeId)??{},overloaded:w.overloaded,
      reportedMinutes:weeklyReported.get(w.employeeId)??0,days:w.days.map(d=>({...d,reportedMinutes:dailyReported.get(key(w.employeeId,d.date))??0,blocks:blocks.get(key(w.employeeId,d.date))??[]}))}));
    rows.sort((a,b)=>Number(b.overloaded===true)-Number(a.overloaded===true)||a.label.localeCompare(b.label,"th")||a.employeeId.localeCompare(b.employeeId));
    return {state:"ready",actorId:snapshot.scope.actorId,projectId:snapshot.scope.projectIds[0],weekStart,todayWeek,statusSet,schemaVersion,model,form,rows,taskPeople};
  }catch{return unavailable();}
}
export function filterWorkspaceTasks(workspace:Extract<WorkWorkspace,{state:"ready"}>,status:string,employee:string):string[]{
  return workspace.model.tasks.filter(t=>(!status||t.status===status)&&(!employee||(workspace.taskPeople[t.id]??[]).includes(employee))).map(t=>t.id);
}
