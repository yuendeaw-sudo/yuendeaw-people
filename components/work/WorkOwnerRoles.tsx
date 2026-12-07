"use client";
import { useRef,useState } from "react";
import { normalizeWorkProjectName,type CreateProjectResult,canChangeProjectRole,type EnrollmentRoster,type EnrollmentResult,type OwnerRoster,type OwnerRoleResult,type ProjectRole } from "@/lib/work-owner-roles";
type Props={initial:OwnerRoster;submit:(employeeId:string,role:ProjectRole,previous:ProjectRole|null)=>Promise<OwnerRoleResult>};
const label=(r:ProjectRole|null)=>r==="pm"?"PM":r==="member"?"Employee":"ยังไม่เป็นสมาชิก";
export function WorkOwnerRoles({initial,submit}:Props){
 const [roster,setRoster]=useState<OwnerRoster|null>(initial);
 const [employee,setEmployee]=useState("");
 const [role,setRole]=useState<ProjectRole>("member");
 const [message,setMessage]=useState("");
 const [pending,setPending]=useState(false);
 const [finished,setFinished]=useState(false);
 const busy=useRef(false);
 const row=roster?.rows.find(r=>r.employeeId===employee);
 const allowed=!!row&&canChangeProjectRole(row,role);
 return <section aria-label="จัดการสิทธิ์โปรเจกต์" className="space-y-3 rounded-xl border border-sand p-4">
  <h2 className="text-lg font-semibold">จัดการสิทธิ์โปรเจกต์ (Owner)</h2>
  <p className="text-sm text-muted">เพิ่มสมาชิกหรือเปลี่ยน PM เฉพาะโปรเจกต์นี้ ไม่เปลี่ยนสิทธิ์ Owner ของระบบ</p>
  {!roster||finished?<button type="button" className="rounded-lg border border-sand px-4 py-2" onClick={()=>window.location.reload()}>โหลดหน้าใหม่หลังเปลี่ยนสิทธิ์</button>:<form className="grid gap-3 sm:grid-cols-2" onSubmit={async e=>{
   e.preventDefault();if(busy.current||!row||!allowed)return;
   busy.current=true;setPending(true);setMessage("");
   try{
    const result=await submit(row.employeeId,role,row.role);
    setRoster(result.roster);setMessage(result.message);setFinished(true);
   }catch{setRoster(null);setMessage("ไม่สามารถยืนยันผลได้ กรุณาโหลดหน้าใหม่");setFinished(true);}
   finally{setPending(false);busy.current=false;}
  }}>
   <label className="min-w-0 space-y-1 text-sm"><span>สมาชิกสำหรับกำหนดสิทธิ์</span><select name="roleEmployee" className="block w-full rounded-lg border border-sand p-2" value={employee} disabled={pending} onChange={e=>{setEmployee(e.target.value);setRole("member");}}><option value="">เลือกพนักงาน</option>{roster.rows.map(r=><option key={r.employeeId} value={r.employeeId}>{r.label} · {label(r.role)} · {r.active?"พร้อม":"ระงับ"} · {r.employeeId.slice(-6)}</option>)}</select></label>
   <label className="space-y-1 text-sm"><span>สิทธิ์ใหม่ในโปรเจกต์</span><select name="projectRole" className="block w-full rounded-lg border border-sand p-2" value={role} disabled={pending} onChange={e=>setRole(e.target.value==="pm"?"pm":"member")}><option value="member">Employee</option><option value="pm">PM</option></select></label>
   {row&&<p className="text-sm sm:col-span-2">สิทธิ์ปัจจุบัน: {label(row.role)}{!row.active?" · บัญชีระงับ: ลดสิทธิ์ PM ได้เท่านั้น":""}</p>}
   <button type="submit" disabled={pending||!allowed} className="rounded-lg border border-sand px-4 py-2 disabled:opacity-50">{pending?"กำลังบันทึก…":"บันทึกสิทธิ์โปรเจกต์"}</button>
  </form>}
  {message&&<p role="status" className="text-sm">{message}</p>}
 </section>;
}

type EnrollmentProps={initial:EnrollmentRoster;submit:(employeeId:string)=>Promise<EnrollmentResult>};
export function WorkOwnerEnrollment({initial,submit}:EnrollmentProps){
 const [employee,setEmployee]=useState("");
 const [message,setMessage]=useState("");
 const [pending,setPending]=useState(false);
 const [finished,setFinished]=useState(false);
 const busy=useRef(false);
 const row=initial.rows.find(r=>r.employeeId===employee);
 return <section aria-label="เปิดสิทธิ์ People Work" className="space-y-3 rounded-xl border border-sand p-4">
  <h2 className="text-lg font-semibold">เปิดสิทธิ์ People Work (Owner)</h2>
  <p className="text-sm text-muted">เปิดสิทธิ์ครั้งแรกเท่านั้น ไม่เปลี่ยนสถานะบัญชี HR และไม่มอบสิทธิ์โปรเจกต์หรือ Owner</p>
  {finished?<button type="button" className="rounded-lg border border-sand px-4 py-2" onClick={()=>window.location.reload()}>โหลดหน้าใหม่หลังเปิดสิทธิ์</button>:initial.rows.length===0?<p role="status">ไม่มีพนักงานที่รอเปิดสิทธิ์</p>:<form className="grid gap-3 sm:grid-cols-2" onSubmit={async e=>{
   e.preventDefault();if(busy.current||!row)return;
   busy.current=true;setPending(true);setMessage("");
   try{const result=await submit(row.employeeId);setMessage(result.message);}
   catch{setMessage("ไม่สามารถยืนยันผลได้ กรุณาโหลดหน้าใหม่");}
   finally{setEmployee("");setFinished(true);setPending(false);busy.current=false;}
  }}>
   <label className="min-w-0 space-y-1 text-sm"><span>พนักงานที่รอเปิดสิทธิ์</span><select name="enrollmentEmployee" className="block w-full rounded-lg border border-sand p-2" value={employee} disabled={pending} onChange={e=>setEmployee(e.target.value)}><option value="">เลือกพนักงาน</option>{initial.rows.map(r=><option key={r.employeeId} value={r.employeeId}>{r.label} · {r.employeeId.slice(-6)}</option>)}</select></label>
   <button type="submit" disabled={pending||!row} className="self-end rounded-lg border border-sand px-4 py-2 disabled:opacity-50">{pending?"กำลังบันทึก…":"เปิดสิทธิ์พนักงาน"}</button>
  </form>}
  {message&&<p role="status" className="text-sm">{message}</p>}
 </section>;
}

export function WorkOwnerProjectCreate({submit}:{submit:(name:string,requestId:string)=>Promise<CreateProjectResult>}){
 const [name,setName]=useState("");
 const [requestId,setRequestId]=useState<string|null>(null);
 const [result,setResult]=useState<CreateProjectResult|null>(null);
 const [pending,setPending]=useState(false);
 const busy=useRef(false);
 return <section aria-label="สร้างโปรเจกต์ Work" className="space-y-3 rounded-xl border border-sand p-4">
  <h2 className="text-lg font-semibold">สร้างโปรเจกต์ (Owner)</h2>
  <p className="text-sm text-muted">สร้างโปรเจกต์ใน People Work แล้วจึงกำหนดสมาชิกและ PM ไม่เปลี่ยนสิทธิ์พนักงานโดยอัตโนมัติ</p>
  {result?.ok&&result.projectId?<a className="underline" href={"/work?project="+encodeURIComponent(result.projectId)}>เปิดโปรเจกต์ใหม่</a>:<form className="grid gap-3 sm:grid-cols-2" onSubmit={async e=>{
   e.preventDefault();const clean=normalizeWorkProjectName(name);
   if(busy.current||!clean)return;
   busy.current=true;setPending(true);setResult(null);
   try{
    const key=requestId??crypto.randomUUID();setRequestId(key);
    setResult(await submit(clean,key));
   }catch{setResult({ok:false,message:"ไม่สามารถยืนยันการสร้างโปรเจกต์ได้ กรุณาลองอีกครั้ง",projectId:null});}
   finally{setPending(false);busy.current=false;}
  }}>
   <label className="min-w-0 space-y-1 text-sm"><span>ชื่อโปรเจกต์</span><input name="workProjectName" className="block w-full rounded-lg border border-sand p-2" value={name} onChange={e=>setName(e.target.value)} maxLength={160} required disabled={pending||requestId!==null}/></label>
   <button type="submit" className="self-end rounded-lg border border-sand px-4 py-2 disabled:opacity-50" disabled={pending||!normalizeWorkProjectName(name)}>{pending?"กำลังสร้าง…":requestId?"ลองสร้างโปรเจกต์อีกครั้ง":"สร้างโปรเจกต์"}</button>
  </form>}
  {result&&<p role="status" className="text-sm">{result.message}</p>}
  {result&&!result.ok&&<p className="text-sm text-muted">ระบบจะใช้คำขอเดิมเมื่อกดลองอีกครั้ง เพื่อป้องกันโปรเจกต์ซ้ำ</p>}
 </section>;
}
