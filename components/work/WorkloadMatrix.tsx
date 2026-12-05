"use client";
import {useMemo, useState} from "react";
import type {CompanyHoliday} from "@/lib/company-calendar";

export type TrafficEmployee = {id:string;name:string;capacity:number};
export type TrafficLeave = {employeeId:string;start:string;end:string;days:number};
const DAY = 86400000;
const dateKey = (date:Date) => date.toISOString().slice(0,10);
const weekdays = ["จ.","อ.","พ.","พฤ.","ศ.","ส.","อา."];

/** Dates are UTC calendar dates; do not interpret date-only strings in browser local time. */
function weekDates(week:Date) {
 return Array.from({length:7},(_,i)=>dateKey(new Date(week.getTime()+i*DAY)));
}
export function availability(employee:TrafficEmployee, dates:string[], leaves:TrafficLeave[], holidays:CompanyHoliday[]) {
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
   // A single-day fractional leave is supported. Multi-day partial allocations
   // cannot be reconstructed from a date range and total alone: show an estimate.
   const allWorking=Array.from({length:Math.max(0,Math.min(366,Math.round((Date.parse(leave.end+"T00:00:00Z")-Date.parse(leave.start+"T00:00:00Z"))/DAY)+1))},(_,i)=>dateKey(new Date(Date.parse(leave.start+"T00:00:00Z")+i*DAY)))
     .filter(d=>{const day=new Date(d+"T00:00:00Z").getUTCDay();return day!==0&&day!==6&&!holidaySet.has(d);});
   // Only exact day allocations can be displayed as exact capacity. A multi-day
   // fractional request has no reliable per-date breakdown in People.
   const exact = leave.start===leave.end || (allWorking.length>0 && leave.days===allWorking.length);
   if (!exact) { uncertain=true; continue; }
   const perDay=leave.start===leave.end ? Math.min(1,Math.max(0,leave.days)) : 1;
   for(const d of covered) leaveByDate.set(d,Math.min(1,(leaveByDate.get(d)??0)+perDay));
 }
 leaveDays=[...leaveByDate.values()].reduce((a,b)=>a+b,0);
 return {hours:uncertain?null:Math.max(0,Math.round((eligible.length-leaveDays)*dayHours*10)/10),leaveDays:Math.round(leaveDays*10)/10,holidayDays,leaveByDate,uncertain};
}
export function WorkloadMatrix({week,employees,leaves,holidays,loadError}:{
 week:Date;employees:TrafficEmployee[];leaves:TrafficLeave[];holidays:Record<number,CompanyHoliday[]>;loadError:boolean;
}){
 const [onlyUnavailable,setOnlyUnavailable]=useState(false);
 const dates=useMemo(()=>weekDates(week),[week]);
 const year=Number(dates[0].slice(0,4));
 const published=[...(holidays[year-1]??[]),...(holidays[year]??[]),...(holidays[year+1]??[])];
 const hasCalendar=dates.every(d=>holidays[Number(d.slice(0,4))]!==undefined);
 const rows=employees.map(person=>({...person,...availability(person,dates,leaves,published)}))
  .filter(p=>!onlyUnavailable||p.leaveDays>0||p.uncertain||p.holidayDays.length>0);
 return <section className="rounded-2xl border border-sand bg-surface p-4 md:p-6">
  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
   <div><h2 className="text-lg font-semibold text-ink">กำลังทำงานที่พร้อมใช้รายสัปดาห์</h2>
    <p className="text-xs text-muted">วันลาที่อนุมัติจาก People และวันหยุดที่บริษัทประกาศ · สมมติฐาน 5 วัน/สัปดาห์ 40 ชม. · ยังไม่เชื่อมงานที่มอบหมาย</p>
    {!hasCalendar&&<p className="mt-1 text-xs text-amber-700">ยังไม่ประกาศปฏิทินวันหยุดครบสำหรับสัปดาห์นี้ — ชั่วโมงที่แสดงอาจสูงกว่าความจริง</p>}
   </div>
   <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={onlyUnavailable} onChange={e=>setOnlyUnavailable(e.target.checked)}/>เฉพาะผู้ที่มีวันลาหรือวันหยุด</label>
  </div>
  {loadError?<p role="alert" className="py-6 text-sm text-red-700">โหลดข้อมูล People ไม่สำเร็จ จึงไม่แสดงค่าประมาณที่อาจผิดพลาด</p>:
  <><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[720px] text-left text-sm">
   <thead><tr><th className="p-2">พนักงาน</th>{weekdays.map((d,i)=><th key={d} className="p-2 text-center">{d} {dates[i].slice(8)}</th>)}<th className="p-2 text-right">พร้อมทำงาน</th></tr></thead>
   <tbody>{rows.map(p=><tr key={p.id} className="border-t border-sand"><th className="p-2 font-medium">{p.name}</th>
    {dates.map((d,i)=><td key={d} className="p-2 text-center">{p.holidayDays.includes(d)?"หยุดบริษัท":i>=5?"—":p.leaveByDate.has(d)?(p.leaveByDate.get(d)===0.5?"ลาครึ่งวัน":`ลา ${p.leaveByDate.get(d)} วัน`):p.uncertain&&leaves.some(l=>l.employeeId===p.id&&l.start<=d&&l.end>=d)?"รอตรวจวันลา":"·"}</td>)}
    <td className="p-2 text-right font-semibold">{p.hours===null?"รอตรวจวันลา":`${p.hours} ชม.`}</td></tr>)}</tbody>
  </table></div>
  <div className="space-y-2 md:hidden">{rows.map(p=><div key={p.id} className="rounded-xl border border-sand p-3">
   <div className="flex justify-between gap-3"><strong>{p.name}</strong><span>{p.hours} ชม.</span></div>
   <p className="text-xs text-muted">วันลาที่ระบุรายวันได้ {p.leaveDays} วัน{p.uncertain?" · มีวันลาที่ต้องตรวจรายละเอียด":""} · วันหยุดบริษัท {p.holidayDays.length} วัน</p>
  </div>)}</div>
  {!rows.length&&<p className="py-8 text-center text-sm text-muted">ไม่มีพนักงานตามตัวกรอง</p>}</>}
  <p className="mt-4 text-xs text-muted">จำนวนชั่วโมงเป็นค่าประมาณสำหรับวางแผน ไม่ใช่ชั่วโมงที่บันทึกงานจริง · วันลาหลายวันที่มีเศษวันต้องตรวจตารางรายวันก่อนใช้ตัดสินใจ</p>
 </section>;
}
