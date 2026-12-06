"use client";
import { useRef, useState, type FormEvent, type ChangeEvent } from "react";
import { buildWorkRpc, operationsFor, nextWorkStatuses, type WorkCommandResult, type WorkOperation } from "@/lib/work-commands";

import type { WorkOption as Option, WorkFormOptions } from "@/lib/work-form-options";

type Props = WorkFormOptions & {
  // Options and callback must be supplied by a scoped, verified server integration.
  // This component alone provides no authorization and is not mounted on live routes.
  submit:(op:WorkOperation,input:Record<string,unknown>)=>Promise<WorkCommandResult>;
  refresh?:()=>Promise<void>;
};
const labels:Record<WorkOperation,string>={create:"สร้างงาน",editOwn:"แก้ไขงานของตัวเอง",status:"เปลี่ยนสถานะ",assign:"มอบหมายงาน",unassign:"ถอนผู้รับผิดชอบ",reschedule:"เปลี่ยนกำหนดเวลา",plan:"จัดสรรเวลารายวัน",report:"บันทึกเวลาทำงาน"};
const statuses=[["ready","พร้อมทำ"],["in_progress","กำลังทำ"],["review","ส่งตรวจ"],["blocked","ติดปัญหา"],["revision","ส่งกลับแก้ไข"],["approved","อนุมัติ"],["done","เสร็จ"]];
const field="w-full rounded-lg border border-sand bg-white p-2 text-sm";
function Choice({name,label,options,value,onChange}:{name:string;label:string;options:readonly Option[];value?:string;onChange?:(value:string)=>void}){
  return <label className="block space-y-1 text-sm"><span>{label}</span><select className={field} name={name} required {...(value===undefined?{defaultValue:""}:{value,onChange:(e:ChangeEvent<HTMLSelectElement>)=>onChange?.(e.target.value)})}><option value="" disabled>เลือก{label}</option>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>;
}
export function WorkCommandForm({mode,projects,tasks,today,submit,refresh}:Props){
  const [op,setOp]=useState<WorkOperation>("create");
  const [busy,setBusy]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [taskId,setTaskId]=useState("");
  const [employeeId,setEmployeeId]=useState("");
  const [date,setDate]=useState(today);
  const [needsRefresh,setNeedsRefresh]=useState(false);
  const [result,setResult]=useState<WorkCommandResult|null>(null);
  const pending=useRef(false);
  const details=op==="create"||op==="editOwn";
  const schedule=details||op==="reschedule";
  const time=op==="plan"||op==="report";
  const employeeOp=op==="assign"||op==="unassign"||op==="plan"?op:null;
  const eligibleTasks=tasks.filter(t=>t.allowed.includes(op)&&(op!=="status"||nextWorkStatuses(mode,t.status).length>0));
  const selected=eligibleTasks.find(t=>t.id===taskId);
  const employeeOptions=employeeOp&&selected?selected.employees[employeeOp]:[];
  const selectedEmployee=employeeOptions.find(p=>p.id===employeeId);
  const existingMinutes=op==="editOwn"?selected?.minutes:op==="assign"?selectedEmployee?.allocationMinutes:
    op==="plan"?selectedEmployee?.planned.find(d=>d.date===date)?.minutes:
    op==="report"?selected?.reported.find(d=>d.date===date)?.minutes:undefined;
  const cleanupOnly=op==="plan"&&selectedEmployee?.cleanupOnly===true;
  const minuteLimit=cleanupOnly?(existingMinutes??0):op==="report"?1440:100800;
  const canSubmit=op==="create"?projects.length>0:!!selected&&(!employeeOp||!!selectedEmployee);
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(pending.current||needsRefresh||!canSubmit)return;
    const input=Object.fromEntries(new FormData(event.currentTarget));
    if(cleanupOnly&&Number(input.minutes)>minuteLimit){setResult({ok:false,message:"ผู้รับผิดชอบไม่พร้อมรับงานเพิ่ม ลดหรือล้างเวลาเดิมเท่านั้น"});return;}
    try{buildWorkRpc(mode,op,input);}catch{setResult({ok:false,message:"ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง"});return;}
    pending.current=true;setBusy(true);setResult(null);
    try{
      const response=await submit(op,input);
      setResult(response);
      // Do not allow another write against a stale snapshot, even on an ambiguous response.
      setNeedsRefresh(true);
    }
    catch{setResult({ok:false,message:"ยังยืนยันผลไม่ได้ กรุณาโหลดข้อมูลล่าสุดก่อนลองอีกครั้ง"});setNeedsRefresh(true);}
    finally{pending.current=false;setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border border-sand p-4">
    <h2 className="font-semibold">{mode==="employee"?"จัดการงานของฉัน":"จัดคิวและจัดสรรงาน"}</h2>
    <label className="block space-y-1 text-sm"><span>การทำงาน</span><select className={field} value={op} disabled={busy||needsRefresh} onChange={e=>{setOp(e.target.value as WorkOperation);setTaskId("");setEmployeeId("");setDate(today);setResult(null);}}>{operationsFor(mode).map(o=><option key={o} value={o}>{labels[o]}</option>)}</select></label>
    {op!=="create"&&!eligibleTasks.length&&<p className="text-sm text-muted">ไม่มีงานที่ทำรายการนี้ได้ในขอบเขตปัจจุบัน</p>}
    <form key={op} onSubmit={send}>
      <fieldset disabled={busy||needsRefresh} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        {op==="create"?<Choice name="project" label="โปรเจกต์" options={projects}/>:<Choice name="task" label="งาน" options={eligibleTasks} value={taskId} onChange={value=>{setTaskId(value);setEmployeeId("");setDate(today);}}/>}
        {employeeOp&&<Choice key={taskId} name="employee" label="ผู้รับผิดชอบ" options={employeeOptions} value={employeeId} onChange={setEmployeeId}/>}
        {details&&<label className="block space-y-1 text-sm"><span>ชื่องาน</span><input className={field} key={taskId+"title"} name="title" required maxLength={200} defaultValue={op==="editOwn"?selected?.title??"":""}/></label>}
        {(details||op==="assign"||time)&&<label className="block space-y-1 text-sm"><span>{op==="report"?"เวลาที่รายงาน (นาที)":op==="plan"?"เวลาที่จัดสรร (นาที)":"เวลาประมาณการหรือจัดสรร (นาที)"}</span><input className={field} key={[taskId,employeeId,time?date:"","minutes"].join(":")} type="number" name="minutes" defaultValue={cleanupOnly?(existingMinutes??0):existingMinutes} required min={time?0:1} max={minuteLimit} step={1}/></label>}
        {schedule&&<><label className="block space-y-1 text-sm"><span>เริ่ม (เวลาไทย)</span><input className={field} key={taskId+"start"} type="datetime-local" name="start" defaultValue={selected?.start??""}/></label><label className="block space-y-1 text-sm"><span>กำหนดส่ง (เวลาไทย)</span><input className={field} key={taskId+"due"} type="datetime-local" name="due" defaultValue={selected?.due??""}/></label><p className="text-sm text-muted sm:col-span-2">เว้นว่างเพื่อล้างวันที่ — ตรวจสอบทั้งสองช่องก่อนบันทึก</p></>}
        {time&&<label className="block space-y-1 text-sm"><span>วันที่ (เวลาไทย)</span><input className={field} type="date" name="date" value={date} onChange={e=>setDate(e.target.value)} min="1900-01-01" max={op==="report"?today:"9998-12-31"} required/></label>}
        {time&&<p className="text-sm text-muted sm:col-span-2">ระบุยอดรวมของวันสำหรับงานนี้ ไม่ใช่เวลาที่เพิ่มจากเดิม · 0 นาทีจะลบรายการของวัน</p>}
        {op==="status"&&<Choice key={taskId} name="status" label="สถานะใหม่" options={statuses.filter(([id])=>selected&&nextWorkStatuses(mode,selected.status).includes(id)).map(([id,label])=>({id,label}))}/>}
        {cleanupOnly&&<p className="text-sm text-muted sm:col-span-2">ผู้รับผิดชอบไม่พร้อมรับงานเพิ่ม ลดหรือล้างเวลาเดิมเท่านั้น (สูงสุด {minuteLimit} นาทีสำหรับวันที่เลือก)</p>}
        {op==="unassign"&&<p className="text-sm text-muted sm:col-span-2">แสดงเฉพาะผู้รับผิดชอบที่ไม่มีเวลาจัดสรรค้างอยู่ หากต้องการถอนคนอื่นให้ล้างเวลารายวันก่อน</p>}
        <button type="submit" disabled={!canSubmit||needsRefresh} className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2">{busy?"กำลังบันทึก…":labels[op]}</button>
      </fieldset>
    </form>
    {result&&<p role={result.ok?"status":"alert"} className="text-sm">{result.ok?"บันทึกสำเร็จ กรุณาตรวจสอบข้อมูลล่าสุด":result.message}</p>}
    {needsRefresh&&<div className="space-y-2"><p className="text-sm text-muted">โหลดข้อมูลล่าสุดก่อนทำรายการถัดไป เพื่อป้องกันการบันทึกซ้ำหรือแก้ข้อมูลเก่า</p>{refresh&&<button type="button" disabled={refreshing} className="rounded-lg border border-sand px-4 py-2 text-sm" onClick={async()=>{if(pending.current)return;pending.current=true;setRefreshing(true);try{await refresh();}finally{pending.current=false;setRefreshing(false);}}}>{refreshing?"กำลังโหลด…":"โหลดข้อมูลล่าสุด"}</button>}</div>}
  </section>;
}
