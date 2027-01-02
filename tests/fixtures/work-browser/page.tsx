"use client";
import {useEffect,useRef,useState} from "react";
import {WorkWorkspaceNavigation} from "@/components/work/WorkWorkspaceNavigation";
import {decodeProjectSnapshot} from "@/lib/work-project-snapshot";
import {buildWorkWorkspace,type WorkWorkspace} from "@/lib/work-workspace";
import {resolveWorkNavigation,type WorkNavigationState} from "@/lib/work-navigation";
import {resolveView} from "@/lib/work-board";
import type {WorkDirectory,WorkProjectChoice} from "@/lib/work-directory";
import {buildWorkRpc,nextWorkStatuses,type WorkOperation,type WorkCommandResult} from "@/lib/work-commands";

// Synthetic, disposable fixture. No Supabase, no network calls, no employee data.
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const manager=id(1),employee=id(2),project=id(3),task=id(4);
const now="2026-12-10T12:00:00Z";
const base={id:task,project_id:project,title:"Fixture task",status:"in_progress",estimate_minutes:180 as number|null,start_at:null as string|null,due_at:null as string|null,updated_at:now,created_by:employee,self_editable:false};
const pause=()=>new Promise<void>(resolve=>setTimeout(resolve,900));
export default function FixturePage(){
 const [query,setQuery]=useState<string|null>(null);
 const tasks=useRef([base]);
 const assignments=useRef<{task_id:string;employee_id:string;allocation_minutes:number|null;role?:"primary"|"collaborator"}[]>([{task_id:task,employee_id:employee,allocation_minutes:180}]);
 const days=useRef<{task_id:string;employee_id:string;work_date:string;planned_minutes:number}[]>([]);
 const reported=useRef<{task_id:string;employee_id:string;work_date:string;reported_minutes:number}[]>([]);
 const initialized=useRef(false);
 useEffect(()=>setQuery(window.location.search),[]);
 if(query===null)return <p>Loading fixture…</p>;
 const params=new URLSearchParams(query),mode=params.get("mode")==="employee"?"employee":"manager";
 const actor=mode==="manager"?manager:employee;
 // ?v=2: a database at 0039 (Workroom statuses, one-step create with a person, optional hours).
 const v2=params.get("v")==="2",set=v2?"workroom" as const:"legacy" as const;
 const projects:WorkProjectChoice[]=[{id:project,name:"Fixture only project",mode}];
 if(params.get("revoke")==="1")projects.push({id:id(5),name:"Fixture revoked project",mode});
 const directory:WorkDirectory={state:"ready",actorId:actor,projects};
 const nav=resolveWorkNavigation(directory,params.get("project")??undefined,params.get("week")??undefined,new Date(now));
 if(nav.state!=="ready")return <p>Fixture navigation invalid</p>;
 const week=nav.week;
 if(!initialized.current){days.current=[{task_id:task,employee_id:employee,work_date:week,planned_minutes:120}];initialized.current=true;}
 const roster=mode==="manager"?[{employee_id:manager,label:"Fixture A",assignable:true},{employee_id:employee,label:"Fixture B",assignable:true}]:[{employee_id:employee,label:"Fixture B",assignable:false}];
 const getWorkspace=():WorkWorkspace=>{
  const raw={complete:true,actorId:actor,mode,projects:[{id:project,name:"Fixture only project"}],tasks:tasks.current,memberIds:roster.map(r=>r.employee_id),roster,assignments:assignments.current,days:days.current,reported:reported.current};
  return buildWorkWorkspace(decodeProjectSnapshot(raw,project,actor,week,now),week,now,null,set,false,v2?2:0);
 };
 async function submit(op:WorkOperation,input:Record<string,unknown>):Promise<WorkCommandResult>{
  await pause();
  const fail={ok:false as const,message:"Fixture only"};
  let rpc:ReturnType<typeof buildWorkRpc>;
  try{rpc=buildWorkRpc(mode,op,input,set);}catch{return fail;}
  const schedule={start_at:rpc.args.p_start as string|null,due_at:rpc.args.p_due as string|null};
  const minutes=Number(input.minutes);
  if(op==="createTask"){
   if(!v2||input.project!==project||typeof input.title!=="string")return fail;
   const created=id(10+tasks.current.length),est=rpc.args.p_estimate_minutes as number|null,primary=(rpc.args.p_primary as string|null)??(mode==="employee"?actor:null);
   tasks.current=[...tasks.current,{...base,id:created,title:input.title,estimate_minutes:est,status:"todo",...schedule,created_by:actor,self_editable:mode==="employee"}];
   if(primary)assignments.current=[...assignments.current,{task_id:created,employee_id:primary,allocation_minutes:est,role:"primary"}];
   return {ok:true};
  }
  if(op==="create"){
   if(v2)return fail;
   if(input.project!==project||typeof input.title!=="string")return fail;
   const created=id(10+tasks.current.length);
   tasks.current=[...tasks.current,{...base,id:created,title:input.title,estimate_minutes:minutes,status:"backlog",...schedule,created_by:actor,self_editable:mode==="employee"}];
   if(mode==="employee")assignments.current=[...assignments.current,{task_id:created,employee_id:actor,allocation_minutes:minutes}];
   return {ok:true};
  }
  const workspace=getWorkspace();
  if(workspace.state!=="ready")return fail;
  const selected=workspace.form.tasks.find(t=>t.id===input.task);
  if(!selected||!selected.allowed.includes(op))return fail;
  const taskId=selected.id;
  if(op==="status"){
   const status=String(input.status);
   if(!nextWorkStatuses(mode,selected.status,set,selected.ownWork,selected.directDone).includes(status))return fail;
   tasks.current=tasks.current.map(t=>t.id===taskId?{...t,status,updated_at:now,self_editable:t.self_editable&&["backlog","ready"].includes(status)}:t);
  }else if(op==="editOwn"){
   if(typeof input.title!=="string")return fail;
   if(days.current.filter(d=>d.task_id===taskId&&d.employee_id===actor).reduce((sum,d)=>sum+d.planned_minutes,0)>minutes)return fail;
   tasks.current=tasks.current.map(t=>t.id===taskId?{...t,title:String(input.title),estimate_minutes:minutes,...schedule,updated_at:now}:t);
   assignments.current=assignments.current.map(a=>a.task_id===taskId&&a.employee_id===actor?{...a,allocation_minutes:minutes}:a);
  }else if(op==="assign"){
   const person=selected.employees.assign.find(p=>p.id===input.employee);
   if(!person)return fail;
   if(days.current.filter(d=>d.task_id===taskId&&d.employee_id===person.id).reduce((sum,d)=>sum+d.planned_minutes,0)>minutes)return fail;
   assignments.current=[...assignments.current.filter(a=>!(a.task_id===taskId&&a.employee_id===person.id)),{task_id:taskId,employee_id:person.id,allocation_minutes:minutes}];
   tasks.current=tasks.current.map(t=>t.id===taskId?{...t,self_editable:false}:t);
  }else if(op==="reschedule"){
   tasks.current=tasks.current.map(t=>t.id===taskId?{...t,...schedule,updated_at:now,self_editable:false}:t);
  }else if(op==="unassign"){
   const person=selected.employees.unassign.find(p=>p.id===input.employee);
   if(!person||days.current.some(d=>d.task_id===taskId&&d.employee_id===person.id))return fail;
   assignments.current=assignments.current.filter(a=>!(a.task_id===taskId&&a.employee_id===person.id));
   tasks.current=tasks.current.map(t=>t.id===taskId?{...t,updated_at:now,self_editable:false}:t);
  }else if(op==="plan"){
   const person=selected.employees.plan.find(p=>p.id===input.employee),date=String(input.date);
   if(!person)return fail;
   const other=days.current.filter(d=>!(d.task_id===taskId&&d.employee_id===person.id&&d.work_date===date));
   if(other.filter(d=>d.task_id===taskId&&d.employee_id===person.id).reduce((sum,d)=>sum+d.planned_minutes,0)+minutes>(person.allocationMinutes??0))return fail;
   days.current=minutes===0?other:[...other,{task_id:taskId,employee_id:person.id,work_date:date,planned_minutes:minutes}];
  }else if(op==="report"){
   const date=String(input.date);
   if(date>workspace.form.today)return fail;
   const other=reported.current.filter(d=>!(d.task_id===taskId&&d.employee_id===actor&&d.work_date===date));
   if(other.filter(d=>d.employee_id===actor&&d.work_date===date).reduce((sum,d)=>sum+d.reported_minutes,0)+minutes>1440)return fail;
   reported.current=minutes===0?other:[...other,{task_id:taskId,employee_id:actor,work_date:date,reported_minutes:minutes}];
  }else return fail;
  return {ok:true};
 }
 async function reload():Promise<WorkNavigationState>{
  if(params.get("deny")==="1")return {directory:{state:"unavailable"},navigation:{state:"unavailable"},initial:{state:"unavailable"}};
  const fresh:WorkDirectory={state:"ready",actorId:actor,projects:[{id:project,name:"Fixture only project",mode}]};
  return {directory:fresh,navigation:resolveWorkNavigation(fresh,project,week,new Date(now)),initial:getWorkspace()};
 }
 return <main className="mx-auto max-w-6xl p-4" data-fixture-ready="true"><p>Browser QA fixture — synthetic only</p><WorkWorkspaceNavigation directory={directory} navigation={nav} initial={getWorkspace()} view={resolveView(mode,params.get("view")??undefined)} submit={submit} reload={reload}/></main>;
}
