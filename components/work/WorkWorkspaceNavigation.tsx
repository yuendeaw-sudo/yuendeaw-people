"use client";
import { useEffect, useRef, useState } from "react";
import { WorkProjectWorkspace } from "./WorkProjectWorkspace";
import { acceptWorkNavigationWorkspace, acceptWorkNavigationRefresh, workNavigationHref, type WorkNavigation, type WorkNavigationState } from "@/lib/work-navigation";
import type { WorkDirectory } from "@/lib/work-directory";
import type { WorkWorkspace } from "@/lib/work-workspace";
import type { WorkOperation, WorkCommandResult } from "@/lib/work-commands";
type Props={directory:WorkDirectory;navigation:WorkNavigation;initial:WorkWorkspace;submit:(op:WorkOperation,input:Record<string,unknown>)=>Promise<WorkCommandResult>;reload:()=>Promise<WorkNavigationState>};
/** Unmounted shell; callbacks must independently reauthorize. Native GET navigation clears prior workspace. */
export function WorkWorkspaceNavigation({directory:initialDirectory,navigation:nav,initial,submit,reload}:Props){
 const [directory,setDirectory]=useState(initialDirectory);
 const [locked,setLocked]=useState(false);
 const [invalidated,setInvalidated]=useState(false);
 const lock=useRef(false);
 const updateLock=(value:boolean)=>{lock.current=value;setLocked(value);};
 useEffect(()=>{
   if(!locked)return;
   const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
   window.addEventListener("beforeunload",warn);
   return ()=>window.removeEventListener("beforeunload",warn);
 },[locked]);
 if(invalidated)return <section className="space-y-2"><p role="alert">ไม่สามารถยืนยันสิทธิ์ล่าสุดได้</p><button type="button" className="rounded-lg border border-sand px-4 py-2" onClick={()=>window.location.reload()}>โหลดหน้าใหม่</button></section>;
 if(directory.state!=="ready"||nav.state==="unavailable")return <p role="status">ไม่สามารถยืนยันรายการโปรเจกต์ได้</p>;
 if(nav.state==="empty")return <p role="status">ยังไม่มีโปรเจกต์ในขอบเขตสิทธิ์ของคุณ</p>;
 if(nav.state!=="ready")return <section><p role="alert">ไม่สามารถเปิดโปรเจกต์หรือสัปดาห์ที่เลือกได้</p><a href="?" className="underline">กลับไปเลือกรายการที่มีสิทธิ์</a></section>;
 const selected=directory.projects.find(p=>p.id===nav.project.id&&p.mode===nav.project.mode);
 if(!selected||directory.actorId!==nav.actorId)return <p role="alert">ไม่สามารถยืนยันสิทธิ์ของโปรเจกต์ได้</p>;
 const link=(week:string|null,label:string)=>week&&!locked?<a onClick={e=>{if(lock.current)e.preventDefault();}} className="rounded-lg border border-sand px-3 py-2 text-sm" href={workNavigationHref(selected.id,week)}>{label}</a>:<span aria-disabled="true" className="px-3 py-2 text-sm opacity-50">{label}</span>;
 return <section className="space-y-4">
  <nav aria-label="เลือกโปรเจกต์และสัปดาห์" className="space-y-3 rounded-xl border border-sand p-4">
   <form method="get" onSubmit={e=>{if(lock.current)e.preventDefault();}} className="flex flex-wrap items-end gap-2">
    <label className="min-w-0 flex-1 space-y-1 text-sm"><span id="work-navigation-project-label">โปรเจกต์</span><select aria-labelledby="work-navigation-project-label" disabled={locked} name="project" defaultValue={selected.id} className="block w-full rounded-lg border border-sand p-2">{directory.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <input type="hidden" name="week" value={nav.week}/><button type="submit" disabled={locked} className="rounded-lg border border-sand px-4 py-2 text-sm">เปิดโปรเจกต์</button>
   </form>
   <div className="flex flex-wrap items-center gap-2">{link(nav.previous,"สัปดาห์ก่อนหน้า")}{link(nav.today,"สัปดาห์นี้")}{link(nav.next,"สัปดาห์ถัดไป")}<span className="text-sm text-muted">เริ่ม {nav.week} · เวลาไทย</span></div>
   {locked&&<p role="status" className="text-sm text-muted">กรุณาโหลดข้อมูลล่าสุดหลังบันทึก ก่อนเปลี่ยนโปรเจกต์หรือสัปดาห์</p>}
  </nav>
  <WorkProjectWorkspace key={nav.actorId+":"+selected.id+":"+nav.week+":"+selected.mode} initial={acceptWorkNavigationWorkspace(nav,initial)} submit={async(op,input)=>{
    if(lock.current)return {ok:false,message:"กรุณาโหลดข้อมูลล่าสุดก่อนทำรายการถัดไป"};
    updateLock(true);
    return submit(op,input);
  }} reload={async()=>{
    try{
      const next=acceptWorkNavigationRefresh(nav,await reload());
      if(!next){setDirectory({state:"unavailable"});setInvalidated(true);return {state:"unavailable"};}
      setDirectory(next.directory);
      return next.initial;
    }catch{setDirectory({state:"unavailable"});setInvalidated(true);return {state:"unavailable"};}
    finally{updateLock(false);}
  }}/>
 </section>;
}
