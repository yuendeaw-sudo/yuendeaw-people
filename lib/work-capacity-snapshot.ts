import type { CapacitySource } from "./work-capacity";
import type { ProjectSnapshot } from "./work-project-snapshot";
import type { CompanyHoliday } from "./company-calendar";

export type ScopedCapacity={state:"unavailable"}|{state:"ready";source:CapacitySource};
const unavailable=():ScopedCapacity=>({state:"unavailable"});
function check(x:unknown):asserts x{if(!x)throw new Error("Invalid scoped capacity");}
function record(x:unknown):Record<string,unknown>{check(x!==null&&typeof x==="object"&&!Array.isArray(x));return x as Record<string,unknown>;}
/** The SQL read has already deducted approved leave, but not company holidays.
 * Treat net minutes as the input base and never deduct leave a second time.
 * Missing published calendar dates remain unknown; no default Mon–Fri schedule.
 * A denied or mismatched response is unavailable, not a verified empty source.
 */
export function decodeScopedCapacity(raw:unknown,snapshot:ProjectSnapshot,weekStart:string,calendar:Record<number,CompanyHoliday[]>):ScopedCapacity{
  if(snapshot.state!=="ready")return unavailable();
  try{
    const t=Date.parse(weekStart+"T00:00:00Z");
    check(/^\d{4}-\d{2}-\d{2}$/.test(weekStart)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===weekStart&&new Date(t).getUTCDay()===1);
    const dates=Array.from({length:7},(_,i)=>new Date(t+i*86400000).toISOString().slice(0,10));
    const ids=new Set(snapshot.roster.map(r=>r.employeeId)),dateSet=new Set(dates),seen=new Set<string>();
    const ineligible=new Set(snapshot.scope.mode==="manager"?snapshot.roster.filter(p=>!p.assignable).map(p=>p.employeeId):[]);
    const data=record(raw);
    check(data.complete===true&&data.actorId===snapshot.scope.actorId&&data.mode===snapshot.scope.mode&&data.projectId===snapshot.scope.projectIds[0]&&data.weekStart===weekStart&&Array.isArray(data.rows)&&data.rows.length===ids.size*7&&ids.size<=2000);
    const schedule=data.rows.map(x=>{
      const row=record(x),employee=row.employee_id,date=row.work_date,minutes=row.net_minutes;
      check(typeof employee==="string"&&ids.has(employee)&&typeof date==="string"&&dateSet.has(date));
      check(minutes===null||(typeof minutes==="number"&&Number.isSafeInteger(minutes)&&minutes>=0&&minutes<=1440));
      // A historical or suspended roster row must not carry personal availability.
      check(!ineligible.has(employee)||minutes===null);
      const key=employee+":"+date;check(!seen.has(key));seen.add(key);
      return {employee_id:employee,work_date:date,scheduled_minutes:minutes};
    });
    const holidays=dates.flatMap(date=>{
      const year=Number(date.slice(0,4));
      return Object.hasOwn(calendar,year)?[{date,closed:calendar[year].some(h=>h.date===date)}]:[];
    });
    return {state:"ready",source:{complete:true,schedule,leave:[],holidays}};
  }catch{return unavailable();}
}
