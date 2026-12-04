"use client";
import {useState} from "react";
import {WeekNavigator,mondayOf} from "@/components/work/WeekNavigator";
import {WorkloadMatrix, type TrafficEmployee, type TrafficLeave} from "@/components/work/WorkloadMatrix";
import type {CompanyHoliday} from "@/lib/company-calendar";
export function TrafficBoardView({employees,leaves,holidays,loadError}:{
 employees:TrafficEmployee[]; leaves:TrafficLeave[]; holidays:Record<number,CompanyHoliday[]>; loadError:boolean;
}){
 const [week,setWeek]=useState<Date|null>(null);
 const selected=week??mondayOf(new Date());
 return <><WeekNavigator week={selected} onChange={setWeek}/><WorkloadMatrix week={selected} employees={employees} leaves={leaves} holidays={holidays} loadError={loadError}/></>;
}
