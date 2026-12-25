// Calendar dates are represented as UTC midnight, but "today" is in Bangkok.
const DAY = 86400000;
export function mondayOf(date:Date){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 const get=(type:string)=>Number(parts.find(p=>p.type===type)?.value);
 const utc=new Date(Date.UTC(get("year"),get("month")-1,get("day")));
 utc.setUTCDate(utc.getUTCDate()-((utc.getUTCDay()+6)%7));
 return utc;
}
export function shift(date:Date,days:number){return new Date(date.getTime()+days*DAY);}

export function selectedMonday(value: string | string[] | undefined, now = new Date()): Date {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + "T00:00:00Z");
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value &&
        date.getUTCFullYear() >= 1900 && date.getUTCFullYear() <= 9998 && date.getUTCDay() === 1) return date;
  }
  return mondayOf(now);
}
export function weekKey(date: Date): string { return date.toISOString().slice(0, 10); }
