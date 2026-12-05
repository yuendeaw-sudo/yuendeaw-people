"use client";
import {useMemo, useState} from "react";
import type {CompanyHoliday} from "@/lib/company-calendar";
import {projectWeeklyWorkload} from "@/lib/traffic-workload";

export type TrafficEmployee = {id:string;name:string;capacity:number};
export type TrafficLeave = {employeeId:string;start:string;end:string;days:number};
const DAY = 86400000;
const dateKey = (date:Date) => date.toISOString().slice(0,10);
const weekdays = ["จ.","อ.","พ.","พฤ.","ศ.","ส.","อา."];

/** Dates are UTC calendar dates; do not interpret date-only strings in browser local time. */
function weekDates(week:Date) {
 return Array.from({length:7},(_,i)=>dateKey(new Date(week.getTime()+i*DAY)));
}
export function availability(employee:TrafficEmployee, dates:string[], leaves:TrafficLeave[], holidays:CompanyHoliday[], publishedYears?:ReadonlySet<number>) {
 const workDates=dates.slice(0,5);
 const holidaySet=new Set(holidays.map(h=>h.date));
 const holidayDays=workDates.filter(d=>holidaySet.has(d));
 const eligible=workDates.filter(d=>!holidaySet.has(d));
 const dayHours=employee.capacity/5; // Temporary standard schedule; personal schedules not configured yet.
 let leaveDays=0;
 let uncertain=false;
 const leaveByDate=new Map<string,number>();
 for(const leave of leaves.filter(l=>l.employeeId===employee.id)) {
   const covered=eligible.filter(d=>d>=leave.start && d<=leave.end);
   if(!covered.length) continue;
   // Do not silently clamp invalid totals or truncate long ranges.
   const first=Date.parse(leave.start+"T00:00:00Z"), last=Date.parse(leave.end+"T00:00:00Z");
   const span=(last-first)/DAY+1;
   if(!Number.isFinite(leave.days)||leave.days<=0||!Number.isInteger(span)||span<1||span>366||
      !Number.isFinite(first)||!Number.isFinite(last)) { uncertain=true; continue; }
   const range=Array.from({length:span},(_,i)=>dateKey(new Date(first+i*DAY)));
   if(span>1&&publishedYears&&range.some(d=>!publishedYears.has(Number(d.slice(0,4))))) { uncertain=true; continue; }
   const allWorking=range.filter(d=>{const day=new Date(d+"T00:00:00Z").getUTCDay();return day!==0&&day!==6&&!holidaySet.has(d);});
   const exact = span===1 ? leave.days<=1 : allWorking.length>0 && leave.days===allWorking.length;
   if (!exact) { uncertain=true; continue; }
   const perDay=span===1 ? leave.days : 1;
   for(const d of covered) leaveByDate.set(d,Math.min(1,(leaveByDate.get(d)??0)+perDay));
 }
 leaveDays=[...leaveByDate.values()].reduce((a,b)=>a+b,0);
 const dailyCapacity=dates.map(date=>({date,minutes:uncertain?null:eligible.includes(date)?
   Math.max(0,Math.round(dayHours*60*(1-(leaveByDate.get(date)??0)))):0}));
 const total=dailyCapacity.reduce((sum,day)=>sum+(day.minutes??0),0);
 return {hours:uncertain?null:Math.round(total/6)/10,leaveDays:Math.round(leaveDays*10)/10,holidayDays,leaveByDate,uncertain,dailyCapacity};
}
export function WorkloadMatrix({week,employees,leaves,holidays,loadError}:{
 week:Date;employees:TrafficEmployee[];leaves:TrafficLeave[];holidays:Record<number,CompanyHoliday[]>;loadError:boolean;
}){
 const [onlyUnavailable,setOnlyUnavailable]=useState(false);
 const dates=useMemo(()=>weekDates(week),[week]);
 const published=Object.values(holidays).flat();
 const publishedYears=new Set(Object.keys(holidays).map(Number));
 const hasCalendar=dates.every(d=>holidays[Number(d.slice(0,4))]!==undefined);
 const hoursLabel=(hours:number|null)=>!hasCalendar?"รอปฏิทินวันหยุด":hours===null?"รอตรวจวันลา":`${hours} ชม.`;
 const availableRows=employees.map(person=>({...person,...availability(person,dates,leaves,published,publishedYears)}));
 // The Work task store is deliberately not connected until hosted role/RLS QA passes.
 // null is an unavailable source, not an empty workload.
 const projections=new Map(projectWeeklyWorkload(dates[0],availableRows.map(person=>({
   employeeId:person.id,capacity:person.dailyCapacity.map(day=>({...day,minutes:hasCalendar?day.minutes:null}))
 })),null).map(row=>[row.employeeId,row]));
 const rows=availableRows.map(person=>({...person,projection:projections.get(person.id)!}))
  .filter(p=>!onlyUnavailable||p.leaveDays>0||p.uncertain||p.holidayDays.length>0);
 const dailyLabel=(minutes:number|null)=>minutes===null?"—":`${Number((minutes/60).toFixed(2))} ชม.`;
 const workLabel=(minutes:number|null)=>minutes===null?"ยังไม่เชื่อม":dailyLabel(minutes);
 return <section className="rounded-2xl border border-sand bg-surface p-4 md:p-6">
  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
   <div><h2 className="text-lg font-semibold text-ink">กำลังทำงานที่พร้อมใช้รายสัปดาห์</h2>
    <p className="text-xs text-muted">วันลาที่อนุมัติจาก People และวันหยุดที่บริษัทประกาศ · สมมติฐาน 5 วัน/สัปดาห์ 40 ชม. · ยังไม่เชื่อมงานที่มอบหมาย</p>
    {!hasCalendar&&<p className="mt-1 text-xs text-amber-700">ยังไม่ประกาศปฏิทินวันหยุดครบสำหรับสัปดาห์นี้ — จึงยังไม่แสดงชั่วโมงพร้อมทำงาน</p>}
   </div>
   <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={onlyUnavailable} onChange={e=>setOnlyUnavailable(e.target.checked)}/>เฉพาะผู้ที่มีวันลาหรือวันหยุด</label>
  </div>
  {loadError?<p role="alert" className="py-6 text-sm text-red-700">โหลดข้อมูล People ไม่สำเร็จ จึงไม่แสดงค่าประมาณที่อาจผิดพลาด</p>:
  <><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[720px] text-left text-sm">
   <thead><tr><th className="p-2">พนักงาน</th>{weekdays.map((d,i)=><th key={d} className="p-2 text-center">{d} {dates[i].slice(8)}</th>)}<th className="p-2 text-right">พร้อมทำงาน</th><th className="p-2 text-right">งานที่วางแผน</th></tr></thead>
   <tbody>{rows.map(p=><tr key={p.id} className="border-t border-sand"><th className="p-2 font-medium">{p.name}</th>
    {dates.map((d,i)=><td key={d} className="p-2 text-center">{p.holidayDays.includes(d)?"หยุดบริษัท":i>=5?"—":p.leaveByDate.has(d)?(p.leaveByDate.get(d)===0.5?"ลาครึ่งวัน":`ลา ${p.leaveByDate.get(d)} วัน`):p.uncertain&&leaves.some(l=>l.employeeId===p.id&&l.start<=d&&l.end>=d)?"รอตรวจวันลา":"·"}<div className="mt-1 text-xs text-muted">{dailyLabel(p.projection.days[i].availableMinutes)}</div></td>)}
    <td className="p-2 text-right font-semibold">{hoursLabel(p.hours)}</td><td className="p-2 text-right text-xs text-muted">{workLabel(p.projection.plannedMinutes)}</td></tr>)}</tbody>
  </table></div>
  <div className="space-y-2 md:hidden">{rows.map(p=><div key={p.id} className="rounded-xl border border-sand p-3">
   <div className="flex justify-between gap-3"><strong>{p.name}</strong><span>{hoursLabel(p.hours)}</span></div>
   <p className="text-xs text-muted">วันลาที่ระบุรายวันได้ {p.leaveDays} วัน{p.uncertain?" · มีวันลาที่ต้องตรวจรายละเอียด":""} · วันหยุดบริษัท {p.holidayDays.length} วัน</p>
   <p className="mt-1 text-xs text-muted">งานที่วางแผน: {workLabel(p.projection.plannedMinutes)}</p>
   <details className="mt-2 border-t border-sand pt-2"><summary className="cursor-pointer py-2 text-sm font-medium">เวลาพร้อมทำงานรายวัน</summary>
    <div className="grid grid-cols-2 gap-2 text-xs">{p.projection.days.map((day,i)=><div key={day.date} className="flex justify-between rounded bg-sand/30 p-2"><span>{weekdays[i]} {day.date.slice(8)}</span><span>{dailyLabel(day.availableMinutes)}</span></div>)}</div>
   </details>
  </div>)}</div>
  {!rows.length&&<p className="py-8 text-center text-sm text-muted">ไม่มีพนักงานตามตัวกรอง</p>}</>}
  <p className="mt-4 text-xs text-muted">จำนวนชั่วโมงเป็นค่าประมาณสำหรับวางแผน ไม่ใช่ชั่วโมงที่บันทึกงานจริง · วันลาหลายวันที่มีเศษวันต้องตรวจตารางรายวันก่อนใช้ตัดสินใจ</p>
 </section>;
}
