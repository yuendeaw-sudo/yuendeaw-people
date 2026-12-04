"use client";
import {useState} from "react";
import {WeekNavigator,mondayOf} from "@/components/work/WeekNavigator";
import {WorkloadMatrix} from "@/components/work/WorkloadMatrix";
export function TrafficBoardView(){
 const [week,setWeek]=useState<Date|null>(null);
 const selected=week??mondayOf(new Date());
 return <><WeekNavigator week={selected} onChange={setWeek}/><WorkloadMatrix week={selected}/></>;
}
