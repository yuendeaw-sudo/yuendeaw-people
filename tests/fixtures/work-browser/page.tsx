"use client";
import {useEffect,useRef,useState} from "react";
import {WorkWorkspaceNavigation} from "@/components/work/WorkWorkspaceNavigation";
import {decodeProjectSnapshot} from "@/lib/work-project-snapshot";
import {buildWorkWorkspace,type WorkWorkspace} from "@/lib/work-workspace";
import {resolveWorkNavigation} from "@/lib/work-navigation";
import type {WorkDirectory} from "@/lib/work-directory";
import type {WorkOperation,WorkCommandResult} from "@/lib/work-commands";

// Synthetic, disposable fixture. No Supabase, no network calls, no employee data.
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const manager=id(1),employee=id(2),project=id(3),task=id(4);
const now="2026-12-10T12:00:00Z";
const base={id:task,project_id:project,title:"Fixture task",status:"in_progress",estimate_minutes:180,start_at:null,due_at:null,updated_at:now,created_by:employee,self_editable:false};
const pause=()=>new Promise<void>(resolve=>setTimeout(resolve,900));
export default function FixturePage(){
 const [query,setQuery]=useState<string|null>(null);
 const tasks=useRef([base]);
 const assignments=useRef([{task_id:task,employee_id:employee,allocation_minutes:180}]);
 useEffect(()=>setQuery(window.location.search),[]);
 if(query===null)return <p>Loading fixture…</p>;
 const params=new URLSearchParams(query),mode=params.get("mode")==="employee"?"employee":"manager";
 const actor=mode==="manager"?manager:employee;
 const directory:WorkDirectory={state:"ready",actorId:actor,projects:[{id:project,name:"Fixture only project",mode}]};
 const nav=resolveWorkNavigation(directory,params.get("project")??undefined,params.get("week")??undefined,new Date(now));
 if(nav.state!=="ready")return <p>Fixture navigation invalid</p>;
 const week=nav.week;
 const roster=mode==="manager"?[{employee_id:manager,label:"Fixture A",assignable:true},{employee_id:employee,label:"Fixture B",assignable:true}]:[{employee_id:employee,label:"Fixture B",assignable:false}];
 const getWorkspace=():WorkWorkspace=>{
  const raw={complete:true,actorId:actor,mode,projects:[{id:project,name:"Fixture only project"}],tasks:tasks.current,memberIds:roster.map(r=>r.employee_id),roster,assignments:assignments.current,days:[{task_id:task,employee_id:employee,work_date:week,planned_minutes:120}],reported:[]};
  return buildWorkWorkspace(decodeProjectSnapshot(raw,project,actor,week,now),week,now,null);
 };
 async function submit(op:WorkOperation,input:Record<string,unknown>):Promise<WorkCommandResult>{
  await pause();
  if(op!=="create"||typeof input.title!=="string")return {ok:false,message:"Fixture only"};
  const minutes=Number(input.minutes),created=id(10+tasks.current.length);
  if(!Number.isSafeInteger(minutes)||minutes<1||minutes>100800)return {ok:false,message:"Fixture only"};
  tasks.current=[...tasks.current,{...base,id:created,title:input.title,estimate_minutes:minutes,status:"backlog",created_by:actor,self_editable:mode==="employee"}];
  if(mode==="employee")assignments.current=[...assignments.current,{task_id:created,employee_id:actor,allocation_minutes:minutes}];
  return {ok:true};
 }
 async function reload():Promise<WorkWorkspace>{
  if(params.get("deny")==="1")return {state:"unavailable"};
  return getWorkspace();
 }
 return <main className="mx-auto max-w-6xl p-4" data-fixture-ready="true"><p>Browser QA fixture — synthetic only</p><WorkWorkspaceNavigation directory={directory} navigation={nav} initial={getWorkspace()} submit={submit} reload={reload}/></main>;
}
