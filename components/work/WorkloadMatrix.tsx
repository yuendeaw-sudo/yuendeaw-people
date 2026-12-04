"use client";

import { useMemo, useState } from "react";
import { mondayOf } from "@/components/work/WeekNavigator";

type Assignment = { title: string; project: string; day: number; hours: number; status: "doing" | "review" | "blocked" };
type Person = { id: string; name: string; capacity: number; assignments: Assignment[]; leaveDays?: number[]; workingDays?: number[] };
/** Preview-only capacity. A leave day or holiday removes available hours, not assigned hours. */
function weeklyCapacity(person: Person, holidays: number[] = []): number {
  const working = new Set(person.workingDays ?? [0, 1, 2, 3, 4]);
  const unavailable = new Set([...holidays, ...(person.leaveDays ?? [])]);
  const scheduledDays = [...working].filter(day => Number.isInteger(day) && day >= 0 && day <= 6);
  const dailyHours = scheduledDays.length ? person.capacity / scheduledDays.length : 0;
  return Math.max(0, scheduledDays.filter(day => !unavailable.has(day)).length * dailyHours);
}

const sample: Person[] = [
  { id: "a", name: "พนักงาน A", capacity: 40, leaveDays: [1], assignments: [
    { title: "วางแผนคอนเทนต์", project: "Show", day: 0, hours: 8, status: "doing" },
    { title: "เขียนสคริปต์", project: "Show", day: 2, hours: 8, status: "review" },
  ] },
  { id: "b", name: "พนักงาน B", capacity: 40, assignments: [
    { title: "เตรียมกองถ่าย", project: "Studio", day: 0, hours: 16, status: "doing" },
    { title: "ถ่ายทำ", project: "Studio", day: 2, hours: 16, status: "doing" },
    { title: "ส่งไฟล์", project: "Studio", day: 4, hours: 12, status: "blocked" },
  ] },
  { id: "c", name: "พนักงาน C", capacity: 40, assignments: [
    { title: "ตัดต่อคลิป", project: "Post", day: 1, hours: 16, status: "doing" },
    { title: "แก้ซับ", project: "Post", day: 3, hours: 8, status: "review" },
  ] },
];
const days = ["จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const statusLabel = { doing: "กำลังทำ", review: "รอตรวจ", blocked: "ติดปัญหา" };

export function WorkloadMatrix({ week }: { week: Date }) {
  const [onlyOverloaded, setOnlyOverloaded] = useState(false);
  const isDemoWeek = week.getTime() === mondayOf(new Date()).getTime();
  const rows = useMemo(() => (isDemoWeek ? sample : []).filter(p => !onlyOverloaded || p.assignments.reduce((sum, a) => sum + a.hours, 0) > weeklyCapacity(p)), [onlyOverloaded, isDemoWeek]);
  return (
    <section className="rounded-2xl border border-sand bg-surface p-4 md:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">ภาระงานรายสัปดาห์</h2>
          <p className="text-xs text-muted">ข้อมูลจำลองเพื่อทดสอบหน้าจอ ไม่ใช่ข้อมูลพนักงานจริง · หักวันลาตัวอย่างแล้ว (วันหยุดจริงยังไม่เชื่อม)</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={onlyOverloaded} onChange={e => setOnlyOverloaded(e.target.checked)} />
          เฉพาะคนที่งานเกินกำลัง
        </label>
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[760px] table-fixed border-separate border-spacing-1 text-left">
          <thead><tr><th scope="col" className="w-44 p-2 text-sm text-muted">พนักงาน</th>{days.map(d => <th scope="col" key={d} className="p-2 text-center text-xs text-muted">{d}</th>)}</tr></thead>
          <tbody>{rows.map(p => {
            const total = p.assignments.reduce((sum,a) => sum + a.hours,0);
            return <tr key={p.id}>
              <th scope="row" className="rounded-xl bg-sand/30 p-2 align-top text-sm font-medium text-ink">
                {p.name}{p.leaveDays?.length ? <div className="mt-1 text-xs text-muted">ลาตัวอย่าง {p.leaveDays.length} วัน</div> : null}<div className={total>weeklyCapacity(p) ? "mt-1 text-xs text-red-700" : "mt-1 text-xs text-muted"}>{total}/{weeklyCapacity(p)} ชม.{total>weeklyCapacity(p) ? " · เกินกำลัง" : ""}</div>
              </th>
              {days.map((d,i) => <td key={d} className="h-20 rounded-lg bg-sand/20 p-1 align-top">
                {p.assignments.filter(a=>a.day===i).map((a,j) => <div key={j} className="mb-1 rounded-lg border border-sand bg-surface p-2 text-xs text-ink">
                  <div className="font-medium">{a.title}</div>
                  <div className="mt-1 text-muted">{a.project} · {a.hours} ชม.</div>
                  <div className={a.status==="blocked"?"mt-1 text-red-700":"mt-1 text-muted"}>{statusLabel[a.status]}</div>
                </div>)}
              </td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div className="space-y-3 md:hidden">{rows.map(p=>{
        const total=p.assignments.reduce((sum,a)=>sum+a.hours,0);
        return <details key={p.id} className="rounded-xl border border-sand p-3">
          <summary className="cursor-pointer font-medium text-ink">{p.name} · {total}/{weeklyCapacity(p)} ชม.{total>weeklyCapacity(p)?" · เกินกำลัง":""}</summary>
          <div className="mt-3 space-y-2">{p.assignments.map((a,i)=><div key={i} className="rounded-lg bg-sand/30 p-2 text-sm"><span className="font-medium">{days[a.day]} {a.title}</span><div className="text-xs text-muted">{a.project} · {a.hours} ชม. · {statusLabel[a.status]}</div></div>)}</div>
        </details>;
      })}</div>
      {rows.length===0&&<p className="py-8 text-center text-sm text-muted">{isDemoWeek ? "ไม่มีพนักงานตามตัวกรอง" : "สัปดาห์นี้ยังไม่มีข้อมูลจำลอง — ข้อมูลตัวอย่างแสดงเฉพาะสัปดาห์ปัจจุบัน"}</p>}
    </section>
  );
}
