import type { WorkspaceDay, WorkspaceRow } from "@/lib/work-workspace";
import type { WorkStatus } from "@/lib/work-read-model";

const names:Record<WorkStatus,string>={backlog:"งานใหม่",ready:"พร้อมทำ",in_progress:"กำลังทำ",review:"ส่งตรวจ",revision:"แก้ไข",approved:"อนุมัติ",done:"เสร็จ",blocked:"ติดปัญหา"};
const hrs=(minutes:number|null)=>minutes===null?"ไม่ทราบ":String(Number((minutes/60).toFixed(2)));
const durationLabel=(minutes:number|null)=>minutes===null?"ไม่ทราบ":`${hrs(minutes)} ชม.`;
const dayNames=["จ.","อ.","พ.","พฤ.","ศ.","ส.","อา."];
function Day({day,visible}:{day:WorkspaceDay;visible:Set<string>}){
  return <div className="min-w-0 space-y-1 text-xs">
    <div>แผน {durationLabel(day.plannedMinutes)} / พร้อมทำงาน {durationLabel(day.availableMinutes)}</div>
    <div className="text-muted">รายงาน {durationLabel(day.reportedMinutes)}</div>
    {day.overloaded===true&&<p className="font-semibold text-red-700">เกินเวลาพร้อมทำงาน</p>}
    {day.blocks.filter(t=>visible.has(t.id)).map(t=><div key={t.id} className="break-words rounded border border-sand p-1.5"><p className="font-semibold">{t.title}</p><p>{durationLabel(t.minutes)} · {names[t.status]}</p></div>)}
  </div>;
}
function Total({row}:{row:WorkspaceRow}){
  return <div className="space-y-1 text-xs">
    <p className="break-words text-sm font-semibold">{row.label}</p>
    <p>แผน {durationLabel(row.plannedMinutes)} / พร้อมทำงาน {durationLabel(row.availableMinutes)}</p>
    <p>รายงาน {durationLabel(row.reportedMinutes)}</p>
    <p>ยังไม่ลงวัน (ทุกช่วง) {durationLabel(row.unplannedMinutes)}</p>
    {row.overloaded===true?<p className="font-semibold text-red-700">เกินเวลาพร้อมทำงาน</p>:row.overloaded===null?<p className="text-muted">ยังประเมินไม่ได้</p>:<p>ไม่พบงานเกินในขอบเขตนี้</p>}
  </div>;
}
export function WorkWeeklyGrid({rows,visibleIds}:{rows:readonly WorkspaceRow[];visibleIds:readonly string[]}){
  const visible=new Set(visibleIds);
  return <section className="space-y-3 rounded-xl border border-sand p-3">
    <h2 className="font-semibold">ตารางงานรายสัปดาห์</h2>
    <p className="text-sm text-muted">เฉพาะโปรเจกต์ที่เลือก · พร้อมทำงาน = เวลาหลังหักวันลาและวันหยุด แต่ยังไม่หักแผนงาน · ไม่รวมแผนจากโปรเจกต์อื่น · ตัวเลขรวมไม่เปลี่ยนตามตัวกรองสถานะ · เวลารายงานไม่ใช่เวลาที่อนุมัติ</p>
    {!rows.length?<p role="status" className="text-sm text-muted">ไม่มีพนักงานตรงกับขอบเขตนี้</p>:<>
      <div className="hidden overflow-x-auto lg:block"><table className="w-full table-fixed border-collapse text-left"><caption className="sr-only">ตารางงานรายสัปดาห์ (ชั่วโมง)</caption><thead><tr><th scope="col" className="w-40 border border-sand p-2 text-sm">พนักงาน</th>{rows[0].days.map((d,i)=><th scope="col" key={d.date} className="border border-sand p-2 text-xs">{dayNames[i]} {d.date.slice(8,10)}/{d.date.slice(5,7)}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.employeeId}><th scope="row" className="border border-sand p-2 align-top font-normal"><Total row={row}/></th>{row.days.map(day=><td key={day.date} className="border border-sand p-2 align-top"><Day day={day} visible={visible}/></td>)}</tr>)}</tbody></table></div>
      <div className="space-y-3 lg:hidden">{rows.map(row=><article key={row.employeeId} className="space-y-2 rounded-lg border border-sand p-3"><Total row={row}/>{row.days.map((day,i)=><details key={day.date} className="border-t border-sand py-2"><summary className="cursor-pointer text-sm">{dayNames[i]} {day.date.slice(8,10)}/{day.date.slice(5,7)} · {durationLabel(day.plannedMinutes)}{day.overloaded===true?" · เกินเวลา":""}</summary><Day day={day} visible={visible}/></details>)}</article>)}</div>
    </>}
  </section>;
}
