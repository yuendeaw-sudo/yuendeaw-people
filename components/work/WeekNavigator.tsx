"use client";
const DAY=86400000;
const thaiDate=new Intl.DateTimeFormat("th-TH",{day:"numeric",month:"short",timeZone:"UTC"});
const thaiYear=new Intl.DateTimeFormat("th-TH",{year:"numeric",timeZone:"UTC"});
export function mondayOf(date:Date){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 const get=(type:string)=>Number(parts.find(p=>p.type===type)?.value);
 const utc=new Date(Date.UTC(get("year"),get("month")-1,get("day")));
 utc.setUTCDate(utc.getUTCDate()-((utc.getUTCDay()+6)%7));
 return utc;
}
export function shift(date:Date,days:number){return new Date(date.getTime()+days*DAY);}
export function WeekNavigator({week,onChange}:{week:Date;onChange:(week:Date)=>void}){
 const end=shift(week,6);
 const label=`${thaiDate.format(week)} – ${thaiDate.format(end)} ${thaiYear.format(end)}`;
 return <section aria-label="เลือกสัปดาห์" className="rounded-2xl border border-sand bg-surface p-4 shadow-sm">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs text-muted">มุมมองหลัก · รายสัปดาห์</p><h2 className="mt-1 text-lg font-semibold text-ink" aria-live="polite">{label}</h2></div>
  <div className="flex items-center gap-2"><button type="button" aria-label="สัปดาห์ก่อนหน้า" onClick={()=>onChange(shift(week,-7))} className="rounded-xl border border-sand px-3 py-2">←</button><button type="button" onClick={()=>onChange(mondayOf(new Date()))} className="rounded-xl border border-sand px-4 py-2 text-sm">สัปดาห์นี้</button><button type="button" aria-label="สัปดาห์ถัดไป" onClick={()=>onChange(shift(week,7))} className="rounded-xl border border-sand px-3 py-2">→</button></div></div>
  <div className="mt-4 grid grid-cols-7 gap-1.5">{["จ.","อ.","พ.","พฤ.","ศ.","ส.","อา."].map((day,i)=><div key={day} className="rounded-lg bg-sand/40 py-2 text-center"><div className="text-xs text-muted">{day}</div><div className="mt-1 text-sm font-semibold text-ink">{shift(week,i).getUTCDate()}</div></div>)}</div>
 </section>;
}
