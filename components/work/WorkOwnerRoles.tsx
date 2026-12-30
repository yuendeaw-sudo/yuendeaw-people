"use client";
import { useId,useRef,useState,type ReactNode } from "react";
import { confirmOwnerRoleWrite,confirmOwnerProjectWrite,acceptOwnerScheduleSnapshot,parseScheduleFields,validScheduleWeek,type OwnerWeekSchedule,type OwnerScheduleResult,type ScheduleMinutes,normalizeWorkProjectName,type CreateProjectResult,canChangeProjectRole,type EnrollmentRoster,type EnrollmentResult,type OwnerRoster,type OwnerRoleResult,type ProjectRole } from "@/lib/work-owner-roles";
type Props={initial:OwnerRoster;submit:(employeeId:string,role:ProjectRole,previous:ProjectRole|null)=>Promise<OwnerRoleResult>};
const label=(r:ProjectRole|null)=>r==="pm"?"หัวหน้าโปรเจกต์":r==="member"?"พนักงาน":"ยังไม่เป็นสมาชิก";
/** Why a submit button is greyed out (display only; the rules themselves live in lib/work-owner-roles). */
/** The button and its reason share one column, and the reason is read out with the button (N1). */
function Action({hint,className="",children}:{hint:string|null;className?:string;children:(describedBy:string|undefined)=>ReactNode}){
 const id=useId();
 return <div data-work-action="" className={"min-w-0 space-y-1 "+className}>{children(hint?id:undefined)}{hint&&<p id={id} className="text-xs text-muted">{hint}</p>}</div>;
}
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
 const why=pending||allowed?null:!row?"เลือกพนักงานก่อน จึงจะบันทึกสิทธิ์ได้":row.role===role?"สิทธิ์ที่เลือกตรงกับสิทธิ์ปัจจุบัน ให้เลือกสิทธิ์อื่นก่อน":!row.active?"บัญชีนี้ถูกระงับ ลดสิทธิ์จากหัวหน้าโปรเจกต์เป็นพนักงานได้เท่านั้น":"เปลี่ยนเป็นสิทธิ์นี้ไม่ได้";
 return <section aria-label="จัดการสิทธิ์โปรเจกต์" className="space-y-3 rounded-xl border border-sand p-4">
  <h2 className="text-lg font-semibold">จัดการสิทธิ์โปรเจกต์ (เจ้าของระบบ)</h2>
  <p className="text-sm text-muted">เพิ่มสมาชิกหรือเปลี่ยนหัวหน้าโปรเจกต์ เฉพาะโปรเจกต์นี้ ไม่เปลี่ยนสิทธิ์เจ้าของระบบ</p>
  {!roster||finished?<button type="button" className="rounded-lg border border-sand px-4 py-2" onClick={()=>window.location.reload()}>โหลดหน้าใหม่หลังเปลี่ยนสิทธิ์</button>:<form className="grid gap-3 sm:grid-cols-2" onSubmit={async e=>{
   e.preventDefault();if(busy.current||!row||!allowed)return;
   busy.current=true;setPending(true);setMessage("");
   try{
    const result=await submit(row.employeeId,role,row.role);
    const confirmed=confirmOwnerRoleWrite(result,initial.actorId,initial.projectId,row.employeeId,role);
    setRoster(null);setMessage(confirmed?"บันทึกสิทธิ์สำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน":"ไม่สามารถยืนยันผลได้ กรุณาโหลดหน้าใหม่");setFinished(true);
   }catch{setRoster(null);setMessage("ไม่สามารถยืนยันผลได้ กรุณาโหลดหน้าใหม่");setFinished(true);}
   finally{setPending(false);busy.current=false;}
  }}>
   <label className="min-w-0 space-y-1 text-sm"><span>สมาชิกสำหรับกำหนดสิทธิ์</span><select name="roleEmployee" className="block w-full rounded-lg border border-sand p-2" value={employee} disabled={pending} onChange={e=>{setEmployee(e.target.value);setRole("member");}}><option value="">เลือกพนักงาน</option>{roster.rows.map(r=><option key={r.employeeId} value={r.employeeId}>{r.label} · {label(r.role)} · {r.active?"พร้อม":"ระงับ"} · {r.employeeId.slice(-6)}</option>)}</select></label>
   <label className="space-y-1 text-sm"><span>สิทธิ์ใหม่ในโปรเจกต์</span><select name="projectRole" className="block w-full rounded-lg border border-sand p-2" value={role} disabled={pending} onChange={e=>setRole(e.target.value==="pm"?"pm":"member")}><option value="member">พนักงาน</option><option value="pm">หัวหน้าโปรเจกต์</option></select></label>
   {row&&<p className="text-sm sm:col-span-2">สิทธิ์ปัจจุบัน: {label(row.role)}{!row.active?" · บัญชีระงับ: ลดสิทธิ์หัวหน้าโปรเจกต์ได้เท่านั้น":""}</p>}
   <Action hint={why}>{d=><button type="submit" aria-describedby={d} disabled={pending||!allowed} className="rounded-lg border border-sand px-4 py-2 disabled:opacity-50">{pending?"กำลังบันทึก…":"บันทึกสิทธิ์โปรเจกต์"}</button>}</Action>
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
 return <section aria-label="เปิดสิทธิ์ใช้ระบบงาน" className="space-y-3 rounded-xl border border-sand p-4">
  <h2 className="text-lg font-semibold">เปิดสิทธิ์ใช้ระบบงาน (เจ้าของระบบ)</h2>
  <p className="text-sm text-muted">เปิดสิทธิ์ครั้งแรกเท่านั้น ไม่เปลี่ยนสถานะบัญชีพนักงานในระบบบุคคล และไม่มอบสิทธิ์โปรเจกต์หรือสิทธิ์เจ้าของระบบ</p>
  {finished?<button type="button" className="rounded-lg border border-sand px-4 py-2" onClick={()=>window.location.reload()}>โหลดหน้าใหม่หลังเปิดสิทธิ์</button>:initial.rows.length===0?<p role="status">ไม่มีพนักงานที่รอเปิดสิทธิ์</p>:<form className="grid gap-3 sm:grid-cols-2" onSubmit={async e=>{
   e.preventDefault();if(busy.current||!row)return;
   busy.current=true;setPending(true);setMessage("");
   try{const result=await submit(row.employeeId);setMessage(result.message);}
   catch{setMessage("ไม่สามารถยืนยันผลได้ กรุณาโหลดหน้าใหม่");}
   finally{setEmployee("");setFinished(true);setPending(false);busy.current=false;}
  }}>
   <label className="min-w-0 space-y-1 text-sm"><span>พนักงานที่รอเปิดสิทธิ์</span><select name="enrollmentEmployee" className="block w-full rounded-lg border border-sand p-2" value={employee} disabled={pending} onChange={e=>setEmployee(e.target.value)}><option value="">เลือกพนักงาน</option>{initial.rows.map(r=><option key={r.employeeId} value={r.employeeId}>{r.label} · {r.employeeId.slice(-6)}</option>)}</select></label>
   <Action hint={pending||row?null:"เลือกพนักงานก่อน จึงจะเปิดสิทธิ์ได้"} className="sm:mt-6">{d=><button type="submit" aria-describedby={d} disabled={pending||!row} className="rounded-lg border border-sand px-4 py-2 disabled:opacity-50">{pending?"กำลังบันทึก…":"เปิดสิทธิ์พนักงาน"}</button>}</Action>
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
 return <section aria-label="สร้างโปรเจกต์งาน" className="space-y-3 rounded-xl border border-sand p-4">
  <h2 className="text-lg font-semibold">สร้างโปรเจกต์ (เจ้าของระบบ)</h2>
  <p className="text-sm text-muted">สร้างโปรเจกต์ในระบบงาน แล้วจึงกำหนดสมาชิกและหัวหน้าโปรเจกต์ ไม่เปลี่ยนสิทธิ์พนักงานโดยอัตโนมัติ</p>
  {result?.ok&&result.projectId?<a className="underline" href={"/work/settings?project="+encodeURIComponent(result.projectId)}>เปิดโปรเจกต์ใหม่</a>:<form className="grid gap-3 sm:grid-cols-2" onSubmit={async e=>{
   e.preventDefault();const clean=normalizeWorkProjectName(name);
   if(busy.current||!clean)return;
   busy.current=true;setPending(true);setResult(null);
   try{
    const key=requestId??crypto.randomUUID();setRequestId(key);
    const response=await submit(clean,key);
    setResult(confirmOwnerProjectWrite(response,key)?{ok:true,message:"สร้างโปรเจกต์สำเร็จ",projectId:key}:{ok:false,message:"ไม่สามารถยืนยันการสร้างโปรเจกต์ได้ กรุณาลองอีกครั้ง",projectId:null});
   }catch{setResult({ok:false,message:"ไม่สามารถยืนยันการสร้างโปรเจกต์ได้ กรุณาลองอีกครั้ง",projectId:null});}
   finally{setPending(false);busy.current=false;}
  }}>
   <label className="min-w-0 space-y-1 text-sm"><span>ชื่อโปรเจกต์</span><input name="workProjectName" className="block w-full rounded-lg border border-sand p-2" value={name} onChange={e=>setName(e.target.value)} maxLength={160} required disabled={pending||requestId!==null}/></label>
   <Action hint={pending||normalizeWorkProjectName(name)?null:"ใส่ชื่อโปรเจกต์ก่อน จึงจะสร้างได้"} className="sm:mt-6">{d=><button type="submit" aria-describedby={d} className="rounded-lg border border-sand px-4 py-2 disabled:opacity-50" disabled={pending||!normalizeWorkProjectName(name)}>{pending?"กำลังสร้าง…":requestId?"ลองสร้างโปรเจกต์อีกครั้ง":"สร้างโปรเจกต์"}</button>}</Action>
  </form>}
  {result&&<p role="status" className="text-sm">{result.message}</p>}
  {result&&!result.ok&&<p className="text-sm text-muted">ระบบจะใช้คำขอเดิมเมื่อกดลองอีกครั้ง เพื่อป้องกันโปรเจกต์ซ้ำ</p>}
 </section>;
}

type ScheduleProps={initial:EnrollmentRoster;initialWeek:string;load:(employeeId:string,week:string)=>Promise<OwnerWeekSchedule|null>;submit:(employeeId:string,week:string,previous:ScheduleMinutes,minutes:ScheduleMinutes)=>Promise<OwnerScheduleResult>};
const dayNames=["จันทร์","อังคาร","พุธ","พฤหัสบดี","ศุกร์","เสาร์","อาทิตย์"];
export function WorkOwnerSchedule({initial,initialWeek,load,submit}:ScheduleProps){
 const [employee,setEmployee]=useState("");
 const [week,setWeek]=useState(initialWeek);
 const [snapshot,setSnapshot]=useState<OwnerWeekSchedule|null>(null);
 const [fields,setFields]=useState<string[]>([]);
 const [message,setMessage]=useState("");
 const [pending,setPending]=useState(false);
 const [saved,setSaved]=useState(false);
 const busy=useRef(false);
 const values=parseScheduleFields(fields);
 const changed=!!snapshot&&!!values&&values.some((v,i)=>v!==snapshot.minutes[i]);
 const reset=()=>{setSnapshot(null);setFields([]);setMessage("");setSaved(false);};
 const show=(s:OwnerWeekSchedule)=>{setSnapshot(s);setFields(s.minutes.map(n=>n===null?"":String(n)));};
 const read=async()=>{
  if(busy.current||!employee||!validScheduleWeek(week))return;
  busy.current=true;setPending(true);reset();
  try{
   const s=acceptOwnerScheduleSnapshot(await load(employee,week),initial.actorId,employee,week);
   if(!s){setMessage("ไม่สามารถโหลดตารางเวลาล่าสุดได้");return;}
   show(s);
  }catch{setMessage("ไม่สามารถโหลดตารางเวลาล่าสุดได้");}
  finally{setPending(false);busy.current=false;}
 };
 return <section aria-label="ตารางเวลาทำงาน" className="min-w-0 space-y-3 rounded-xl border border-sand p-4">
  <h2 className="text-lg font-semibold">ตารางเวลาทำงาน (เจ้าของระบบ)</h2>
  <p className="text-sm text-muted">กำหนดจากตารางจริงก่อนหักวันลาและวันหยุดบริษัท ไม่ตั้งชั่วโมงอัตโนมัติ: เว้นว่าง = ไม่ทราบ, 0 = ไม่ทำงานในวันนั้น</p>
  {initial.rows.length===0?<p role="status">ยังไม่มีพนักงานที่เปิดสิทธิ์และพร้อมใช้งาน</p>:<>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="min-w-0 space-y-1 text-sm"><span>พนักงานสำหรับตารางเวลาทำงาน</span><select name="scheduleEmployee" className="block w-full rounded-lg border border-sand p-2" value={employee} disabled={pending} onChange={e=>{setEmployee(e.target.value);reset();}}><option value="">เลือกพนักงาน</option>{initial.rows.map(r=><option key={r.employeeId} value={r.employeeId}>{r.label} · {r.employeeId.slice(-6)}</option>)}</select></label>
    <label className="min-w-0 space-y-1 text-sm"><span>วันจันทร์ต้นสัปดาห์</span><input name="scheduleWeek" type="date" className="block w-full rounded-lg border border-sand p-2" value={week} disabled={pending} min="1900-01-01" max="9998-12-25" onChange={e=>{setWeek(e.target.value);reset();}}/></label>
   </div>
   {week&&!validScheduleWeek(week)&&<p className="text-sm">กรุณาเลือกวันที่เป็นวันจันทร์</p>}
   <Action hint={pending||(employee&&validScheduleWeek(week))?null:!employee?"เลือกพนักงานก่อน จึงจะโหลดตารางได้":"เลือกวันจันทร์ต้นสัปดาห์ก่อน จึงจะโหลดตารางได้"}>{d=><button type="button" aria-describedby={d} disabled={pending||!employee||!validScheduleWeek(week)} className="rounded-lg border border-sand px-4 py-2 disabled:opacity-50" onClick={read}>โหลดตารางเวลาทำงาน</button>}</Action>
   {snapshot&&<form className="space-y-3" onSubmit={async e=>{
    e.preventDefault();if(busy.current||!values||!changed)return;
    busy.current=true;setPending(true);setMessage("");setSaved(false);
    try{
     const r=await submit(snapshot.employeeId,snapshot.weekStart,snapshot.minutes,values);
     const confirmed=r.ok===true?acceptOwnerScheduleSnapshot(r.schedule,initial.actorId,employee,week,values):null;
     if(!confirmed){setSnapshot(null);setFields([]);setMessage("ไม่สามารถยืนยันตารางเวลาล่าสุดได้ กรุณาโหลดตารางใหม่");}
     else{show(confirmed);setSaved(true);setMessage("บันทึกตารางเวลาทำงานสำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน");}
    }catch{setSnapshot(null);setFields([]);setMessage("ไม่สามารถยืนยันตารางเวลาล่าสุดได้ กรุณาโหลดตารางใหม่");}
    finally{setPending(false);busy.current=false;}
   }}>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{dayNames.map((name,i)=><label className="min-w-0 space-y-1 text-sm" key={name}><span>{name} · {new Date(Date.parse(snapshot.weekStart+"T00:00:00Z")+i*86400000).toISOString().slice(0,10)}</span><input aria-label={name+" (นาที)"} name={"scheduleDay"+i} type="number" min={0} max={1440} step={1} placeholder="ไม่ทราบ" className="block w-full rounded-lg border border-sand p-2" value={fields[i]??""} disabled={pending} onChange={e=>{const value=e.target.value;setFields(old=>old.map((v,j)=>j===i?value:v));setSaved(false);setMessage("");}}/></label>)}</div>
    <p className="text-sm text-muted">หน่วยนาทีต่อวัน (เช่น 480 นาที = 8 ชั่วโมง) บันทึกเฉพาะค่าที่คุณยืนยัน</p>
    {values===null&&<p role="alert" className="text-sm">กรุณากรอกจำนวนนาทีเต็ม 0–1440 หรือเว้นว่าง</p>}
    <Action hint={pending||changed||values===null?null:"แก้ตัวเลขอย่างน้อยหนึ่งวันก่อน จึงจะบันทึกได้"}>{d=><button type="submit" aria-describedby={d} disabled={pending||!changed} className="rounded-lg border border-sand px-4 py-2 disabled:opacity-50">{pending?"กำลังบันทึก…":"บันทึกตารางเวลาทำงาน"}</button>}</Action>
   </form>}
  </>}
  {message&&<p role="status" className="text-sm">{message}</p>}
  {saved&&<button type="button" className="rounded-lg border border-sand px-4 py-2" onClick={()=>window.location.reload()}>โหลดหน้าใหม่เพื่ออัปเดตตารางงาน</button>}
 </section>;
}
