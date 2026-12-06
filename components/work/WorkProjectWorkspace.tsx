"use client";
import { useRef, useState } from "react";
import { WorkCommandForm } from "./WorkCommandForm";
import { WorkTaskOverview } from "./WorkTaskOverview";
import { WorkWeeklyGrid } from "./WorkWeeklyGrid";
import { filterWorkspaceTasks, type WorkWorkspace } from "@/lib/work-workspace";
import type { WorkOperation, WorkCommandResult } from "@/lib/work-commands";

const statuses=[["","ทุกสถานะ"],["backlog","งานใหม่"],["ready","พร้อมทำ"],["in_progress","กำลังทำ"],["review","ส่งตรวจ"],["revision","แก้ไข"],["approved","อนุมัติ"],["done","เสร็จ"],["blocked","ติดปัญหา"]];
type Props={initial:WorkWorkspace;submit:(op:WorkOperation,input:Record<string,unknown>)=>Promise<WorkCommandResult>;reload:()=>Promise<WorkWorkspace>};
/** Unmounted workspace composition. A future authenticated server boundary must provide both callbacks.
 * On reload failure clear old data; no optimistic writes and no automatic retry.
 */
export function WorkProjectWorkspace({initial,submit,reload}:Props){
  const [data,setData]=useState(initial);
  const [status,setStatus]=useState("");
  const [employee,setEmployee]=useState("");
  const [version,setVersion]=useState(0);
  const [loading,setLoading]=useState(false);
  const pending=useRef(false);
  async function refresh(){
    if(pending.current)return;
    pending.current=true;setLoading(true);
    try{
      const next=await reload();
      setData(next);
      if(next.state==="ready"){
        setEmployee(current=>next.model.mode==="manager"&&next.rows.some(r=>r.employeeId===current)?current:"");
      }else{setEmployee("");setStatus("");}
    }catch{setData({state:"unavailable"});setEmployee("");setStatus("");}
    finally{setVersion(v=>v+1);setLoading(false);pending.current=false;}
  }
  if(data.state==="unavailable")return <section className="space-y-3 rounded-xl border border-sand p-4"><p role="status">ไม่สามารถยืนยันข้อมูลหรือสิทธิ์ของโปรเจกต์ได้</p><button type="button" disabled={loading} className="rounded-lg border border-sand px-4 py-2" onClick={refresh}>{loading?"กำลังโหลด…":"ลองโหลดใหม่"}</button></section>;
  const visible=filterWorkspaceTasks(data,status,employee);
  return <div className="space-y-4" aria-busy={loading}>
    <header><h1 className="text-xl font-semibold">{data.model.mode==="employee"?"งานของฉัน":"PM Traffic Board"}</h1><p className="text-sm text-muted">{data.model.projects[0]?.name} · สัปดาห์ {data.weekStart} (เวลาไทย)</p></header>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="space-y-1 text-sm"><span>สถานะงาน</span><select aria-label="สถานะงาน" className="block w-full rounded-lg border border-sand p-2" value={status} onChange={e=>setStatus(e.target.value)}>{statuses.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      {data.model.mode==="manager"&&<label className="space-y-1 text-sm"><span>ผู้รับผิดชอบ</span><select aria-label="ผู้รับผิดชอบ" className="block w-full rounded-lg border border-sand p-2" value={employee} onChange={e=>setEmployee(e.target.value)}><option value="">ทุกคนในขอบเขต</option>{data.rows.map(r=><option key={r.employeeId} value={r.employeeId}>{r.label}</option>)}</select></label>}
    </div>
    <WorkWeeklyGrid rows={data.rows.filter(r=>!employee||r.employeeId===employee)} visibleIds={visible}/>
    <WorkTaskOverview model={data.model} visibleIds={visible}/>
    <WorkCommandForm key={version} {...data.form} submit={submit} refresh={refresh}/>
  </div>;
}
