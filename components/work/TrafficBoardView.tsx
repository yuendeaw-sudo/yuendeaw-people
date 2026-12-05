"use client";
import {useTransition} from "react";
import {useRouter} from "next/navigation";
import {WeekNavigator} from "@/components/work/WeekNavigator";
import {weekKey} from "@/lib/traffic-week";
import {WorkloadMatrix, type TrafficEmployee, type TrafficLeave} from "@/components/work/WorkloadMatrix";
import type {CompanyHoliday} from "@/lib/company-calendar";
export function TrafficBoardView({weekStart,employees,leaves,holidays,loadError}:{
 weekStart:string; employees:TrafficEmployee[]; leaves:TrafficLeave[]; holidays:Record<number,CompanyHoliday[]>; loadError:boolean;
}){
 const router=useRouter();
 const [pending,startTransition]=useTransition();
 const selected=new Date(weekStart+"T00:00:00Z");
 return <div className="space-y-6" aria-busy={pending}>
  <WeekNavigator week={selected} disabled={pending} onChange={date=>startTransition(()=>router.push("/traffic-board?week="+weekKey(date),{scroll:false}))}/>
  {pending&&<p role="status" className="text-sm text-muted">กำลังโหลดสัปดาห์ใหม่…</p>}
  <WorkloadMatrix week={selected} employees={employees} leaves={leaves} holidays={holidays} loadError={loadError}/>
 </div>;
}
