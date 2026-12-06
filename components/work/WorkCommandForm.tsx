"use client";
import { useRef, useState, type FormEvent } from "react";
import { buildWorkRpc, operationsFor, type WorkCommandMode, type WorkCommandResult, type WorkOperation } from "@/lib/work-commands";

type Option = {id:string;label:string};
type Props = {
  mode:WorkCommandMode;
  projects:readonly Option[];
  tasks:readonly Option[];
  employees:readonly Option[];
  // Options and callback must be supplied by a scoped, verified server integration.
  // This component alone provides no authorization and is not mounted on live routes.
  submit:(op:WorkOperation,input:Record<string,unknown>)=>Promise<WorkCommandResult>;
};
const labels:Record<WorkOperation,string>={create:"สร้างงาน",editOwn:"แก้ไขงานของตัวเอง",status:"เปลี่ยนสถานะ",assign:"มอบหมายงาน",unassign:"ถอนผู้รับผิดชอบ",reschedule:"เปลี่ยนกำหนดเวลา",plan:"จัดสรรเวลารายวัน",report:"บันทึกเวลาทำงาน"};
const statuses=[["ready","พร้อมทำ"],["in_progress","กำลังทำ"],["review","ส่งตรวจ"],["blocked","ติดปัญหา"],["revision","ส่งกลับแก้ไข"],["approved","อนุมัติ"],["done","เสร็จ"]];
const field="w-full rounded-lg border border-sand bg-white p-2 text-sm";
function Choice({name,label,options}:{name:string;label:string;options:readonly Option[]}){
  return <label className="block space-y-1 text-sm"><span>{label}</span><select className={field} name={name} required defaultValue=""><option value="" disabled>เลือก{label}</option>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>;
}
export function WorkCommandForm({mode,projects,tasks,employees,submit}:Props){
  const [op,setOp]=useState<WorkOperation>("create");
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<WorkCommandResult|null>(null);
  const pending=useRef(false);
  const details=op==="create"||op==="editOwn";
  const schedule=details||op==="reschedule";
  const time=op==="plan"||op==="report";
  const employee=op==="assign"||op==="unassign"||op==="plan";
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(pending.current)return;
    const input=Object.fromEntries(new FormData(event.currentTarget));
    try{buildWorkRpc(mode,op,input);}catch{setResult({ok:false,message:"ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง"});return;}
    pending.current=true;setBusy(true);setResult(null);
    try{setResult(await submit(op,input));}
    catch{setResult({ok:false,message:"ยังยืนยันผลไม่ได้ กรุณาโหลดข้อมูลล่าสุดก่อนลองอีกครั้ง"});}
    finally{pending.current=false;setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border border-sand p-4">
    <h2 className="font-semibold">{mode==="employee"?"จัดการงานของฉัน":"จัดคิวและจัดสรรงาน"}</h2>
    <label className="block space-y-1 text-sm"><span>การทำงาน</span><select className={field} value={op} disabled={busy} onChange={e=>{setOp(e.target.value as WorkOperation);setResult(null);}}>{operationsFor(mode).map(o=><option key={o} value={o}>{labels[o]}</option>)}</select></label>
    <form key={op} onSubmit={send}>
      <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        {op==="create"?<Choice name="project" label="โปรเจกต์" options={projects}/>:<Choice name="task" label="งาน" options={tasks}/>}
        {employee&&<Choice name="employee" label="ผู้รับผิดชอบ" options={employees}/>}
        {details&&<label className="block space-y-1 text-sm"><span>ชื่องาน</span><input className={field} name="title" required maxLength={200}/></label>}
        {(details||op==="assign"||time)&&<label className="block space-y-1 text-sm"><span>{op==="report"?"เวลาที่รายงาน (นาที)":op==="plan"?"เวลาที่จัดสรร (นาที)":"เวลาประมาณการหรือจัดสรร (นาที)"}</span><input className={field} type="number" name="minutes" required min={time?0:1} max={op==="report"?1440:100800} step={1}/></label>}
        {schedule&&<><label className="block space-y-1 text-sm"><span>เริ่ม (เวลาไทย)</span><input className={field} type="datetime-local" name="start"/></label><label className="block space-y-1 text-sm"><span>กำหนดส่ง (เวลาไทย)</span><input className={field} type="datetime-local" name="due"/></label><p className="text-sm text-muted sm:col-span-2">เว้นว่างเพื่อล้างวันที่ — ตรวจสอบทั้งสองช่องก่อนบันทึก</p></>}
        {time&&<label className="block space-y-1 text-sm"><span>วันที่ (เวลาไทย)</span><input className={field} type="date" name="date" required/></label>}
        {time&&<p className="text-sm text-muted sm:col-span-2">ระบุยอดรวมของวันสำหรับงานนี้ ไม่ใช่เวลาที่เพิ่มจากเดิม · 0 นาทีจะลบรายการของวัน</p>}
        {op==="status"&&<Choice name="status" label="สถานะใหม่" options={statuses.filter(([id])=>mode==="manager"||!["approved","done","revision"].includes(id)).map(([id,label])=>({id,label}))}/>}
        {op==="unassign"&&<p className="text-sm text-muted sm:col-span-2">ต้องล้างเวลาที่จัดสรรไว้ก่อนถอนผู้รับผิดชอบ</p>}
        <button type="submit" className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2">{busy?"กำลังบันทึก…":labels[op]}</button>
      </fieldset>
    </form>
    {result&&<p role={result.ok?"status":"alert"} className="text-sm">{result.ok?"บันทึกสำเร็จ กรุณาตรวจสอบข้อมูลล่าสุด":result.message}</p>}
  </section>;
}
