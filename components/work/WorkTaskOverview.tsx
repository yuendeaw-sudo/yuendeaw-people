import type { WorkReadModel, WorkStatus, WorkTaskCard } from "@/lib/work-read-model";

const labels:Record<WorkStatus,string>={backlog:"งานใหม่",ready:"พร้อมทำ",in_progress:"กำลังทำ",review:"ส่งตรวจ",revision:"แก้ไข",approved:"อนุมัติ",done:"เสร็จ",blocked:"ติดปัญหา"};
const hours=(minutes:number|null)=>minutes===null?"ยังไม่ทราบ":`${Number((minutes/60).toFixed(2))} ชม.`;
function Task({task}:{task:WorkTaskCard}){
  return <details className="rounded-xl border border-sand p-3">
    <summary className="cursor-pointer break-words py-2 text-sm font-semibold text-ink">{task.title} · {labels[task.status]}</summary>
    <dl className="mt-2 grid grid-cols-2 gap-2 break-words text-sm">
      <dt>โปรเจกต์</dt><dd>{task.projectName}</dd>
      <dt>กำหนดส่ง (กรุงเทพฯ)</dt><dd>{task.dueDate??"ยังไม่กำหนด"}</dd>
      <dt>ประมาณการทั้งงาน</dt><dd>{hours(task.estimateMinutes)}</dd>
      <dt>แผนสัปดาห์นี้ในขอบเขต</dt><dd>{hours(task.plannedMinutes)}</dd>
      <dt>เวลาที่รายงานสัปดาห์นี้</dt><dd>{hours(task.reportedMinutes)}</dd>
      {task.assigneeCount!==null&&<><dt>ผู้รับผิดชอบ</dt><dd>{task.assigneeCount} คน</dd></>}
    </dl>
    {task.overdue&&<p className="mt-2 text-sm text-red-700">เลยกำหนดส่ง</p>}
    {task.stale&&<p className="mt-2 text-sm text-amber-700">ไม่มีการอัปเดตอย่างน้อย 24 ชั่วโมง</p>}
  </details>;
}
/** Read-only presentation contract. Caller must supply an authorized model, not raw database rows.
 * Do not mount against live data until hosted QA and identity boundaries pass.
 */
export function WorkTaskOverview({model,visibleIds}:{model:WorkReadModel;visibleIds?:readonly string[]}){
  if(model.state==="unavailable")return <section className="rounded-xl border border-sand p-4"><h2 className="font-semibold">งานและชั่วโมง</h2><p role="status" className="mt-2 text-sm text-muted">ยังไม่เชื่อมข้อมูล Work ที่ผ่านการตรวจสิทธิ์ — ไม่สามารถสรุปจำนวนงานหรือชั่วโมงได้</p></section>;
  const visible=visibleIds===undefined?null:new Set(visibleIds);
  const tasks=model.tasks.filter(t=>!visible||visible.has(t.id));
  const unassigned=model.unassigned.filter(t=>!visible||visible.has(t.id));
  return <section className="space-y-4 rounded-xl border border-sand p-4">
    <header><h2 className="text-lg font-semibold">{model.mode==="employee"?"งานของฉัน":"งานในโปรเจกต์ที่ดูแล"}</h2>
      <p className="text-sm text-muted">สรุปทั้งโปรเจกต์ในขอบเขตที่ได้รับอนุญาต · ตัวกรองมีผลกับรายการด้านล่าง · เวลาที่รายงานไม่ใช่เวลาที่อนุมัติหรือข้อมูลเงินเดือน</p></header>
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div><dt className="text-sm">กำหนดส่งสัปดาห์นี้</dt><dd className="font-semibold">{model.dueThisWeek}</dd></div>
      <div><dt className="text-sm">เกินเวลาพร้อมทำงาน</dt><dd className="font-semibold">{model.overloaded}</dd></div>
      <div><dt className="text-sm">ยังประเมินไม่ได้</dt><dd className="font-semibold">{model.unknownCapacity}</dd></div>
      {model.mode==="manager"&&<div><dt className="text-sm">งานรอมอบหมาย</dt><dd className="font-semibold">{model.unassigned.length}</dd></div>}
    </dl>
    {model.mode==="manager"&&<section aria-label="คิวงานรอมอบหมาย" className="space-y-2"><h3 className="font-semibold">คิวงานรอมอบหมาย</h3>
      {unassigned.length?unassigned.map(t=><Task key={t.id} task={t}/>):<p className="text-sm text-muted">ไม่มีงานรอมอบหมายตรงกับตัวกรอง</p>}
    </section>}
    <section aria-label="รายการงาน" className="space-y-2"><h3 className="font-semibold">รายการงาน</h3>
      {tasks.length?tasks.map(t=><Task key={t.id} task={t}/>):<p className="text-sm text-muted">ไม่มีงานตรงกับตัวกรอง</p>}
    </section>
  </section>;
}
