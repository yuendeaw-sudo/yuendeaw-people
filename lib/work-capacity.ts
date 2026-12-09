import type { WeeklyPerson } from "./traffic-workload";

export type SchedulePerson={employeeId:string};
export type CapacityDay={employee_id:string;work_date:string;scheduled_minutes:number|null};
export type LeaveDay={employee_id:string;work_date:string;kind:"leave"|"wfh"|"onsite"|"event";approved:boolean;fraction:number|null};
export type CapacitySource={
  // Complete authorized weekly snapshot. Missing schedule is unknown, not a day off.
  complete:true;
  schedule:readonly CapacityDay[];
  leave:readonly LeaveDay[];
  // Explicit known holiday calendar entries; null means unavailable for the whole week.
  holidays:readonly {date:string;closed:boolean}[]|null;
};
const fail=()=>{throw new Error("Invalid or incomplete capacity snapshot");};
const key=(employee:string,date:string)=>JSON.stringify([employee,date]);
function datesForWeek(start:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start))fail();
  const time=Date.parse(start+"T00:00:00Z");
  if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==start||new Date(time).getUTCDay()!==1)fail();
  return Array.from({length:7},(_,i)=>new Date(time+i*86400000).toISOString().slice(0,10));
}
/** Date-specific schedule, no assumed 40h or Mon-Fri. Daily leave fraction must be verified;
 * a multi-day aggregate with no exact breakdown must be passed as null for affected dates.
 * Holidays are closures; known closed days are zero even when schedule is unknown.
 * WFH/onsite/event never deduct capacity. No live HR data or role authorization here.
 */
export function buildPersonalCapacity(weekStart:string,people:readonly SchedulePerson[],source:CapacitySource|null):WeeklyPerson[]{
  const dates=datesForWeek(weekStart),dateSet=new Set(dates),ids=new Set(people.map(p=>p.employeeId));
  if(ids.size!==people.length||people.some(p=>!p.employeeId))fail();
  if(source===null)return people.map(p=>({employeeId:p.employeeId,capacity:dates.map(date=>({date,minutes:null}))}));
  if(source.complete!==true)fail();
  const scoped=(employee:string,date:string)=>{if(!ids.has(employee)||!dateSet.has(date))fail();};
  const schedule=new Map<string,number|null>();
  for(const s of source.schedule){
    scoped(s.employee_id,s.work_date);
    const k=key(s.employee_id,s.work_date);
    if(schedule.has(k)|| (s.scheduled_minutes!==null&&(!Number.isSafeInteger(s.scheduled_minutes)||s.scheduled_minutes<0||s.scheduled_minutes>1440)))fail();
    schedule.set(k,s.scheduled_minutes);
  }
  const holiday=new Map<string,boolean>();
  for(const h of source.holidays??[]){
    if(!dateSet.has(h.date)||holiday.has(h.date)||typeof h.closed!=="boolean")fail();
    holiday.set(h.date,h.closed);
  }
  const leave=new Map<string,number|null>();
  for(const l of source.leave){
    scoped(l.employee_id,l.work_date);
    if(!["leave","wfh","onsite","event"].includes(l.kind)||typeof l.approved!=="boolean")fail();
    if(!l.approved||l.kind!=="leave")continue;
    if(l.fraction!==null&&(!Number.isFinite(l.fraction)||l.fraction<=0||l.fraction>1))fail();
    const k=key(l.employee_id,l.work_date),prev=leave.get(k)??0;
    // Once an approved entry is uncertain, never overwrite the unknown with a numeric sum.
    leave.set(k,l.fraction===null||leave.get(k)===null?null:Math.min(1,prev+l.fraction));
  }
  return people.map(p=>({employeeId:p.employeeId,capacity:dates.map(date=>{
    const k=key(p.employeeId,date),base=schedule.get(k)??null;
    if(holiday.get(date)===true||base===0)return {date,minutes:0};
    const fraction=leave.has(k)?leave.get(k):0;
    if(base===null||holiday.get(date)!==false||fraction===null||fraction===undefined)return {date,minutes:null};
    return {date,minutes:Math.round(base*(1-fraction))};
  })}));
}
