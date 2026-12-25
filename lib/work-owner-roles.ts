export type ProjectRole="pm"|"member";
export type OwnerRoleRow={employeeId:string;label:string;role:ProjectRole|null;active:boolean};
export type OwnerRoster={actorId:string;projectId:string;rows:OwnerRoleRow[]};
export const validRole=(v:unknown):v is ProjectRole=>v==="pm"||v==="member";
export const validWorkId=(v:unknown):v is string=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function decodeOwnerRoster(raw:unknown,actorId:string,projectId:string):OwnerRoster|null{
 if(!validWorkId(actorId)||!validWorkId(projectId)||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const x=raw as Record<string,unknown>;
 if(x.complete!==true||x.actorId!==actorId||x.projectId!==projectId||!Array.isArray(x.rows)||x.rows.length>2000)return null;
 const rows:OwnerRoleRow[]=[],seen=new Set<string>();
 for(const value of x.rows){
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const r=value as Record<string,unknown>;
  if(!validWorkId(r.employeeId)||seen.has(r.employeeId)||typeof r.label!=="string"||!r.label.trim()||(r.role!==null&&!validRole(r.role))||typeof r.active!=="boolean"||(!r.active&&r.role===null))return null;
  seen.add(r.employeeId);rows.push({employeeId:r.employeeId,label:r.label,role:r.role,active:r.active});
 }
 return {actorId,projectId,rows};
}
export function canChangeProjectRole(row:OwnerRoleRow,next:ProjectRole):boolean{
 return validRole(next)&&row.role!==next&&(row.active||(row.role==="pm"&&next==="member"));
}
export type OwnerRoleResult={ok:boolean;message:string;roster:OwnerRoster|null};

export type EnrollmentCandidate={employeeId:string;label:string};
export type EnrollmentRoster={actorId:string;rows:EnrollmentCandidate[]};
export type EnrollmentResult={ok:boolean;message:string};
export function decodeEnrollmentRoster(raw:unknown,actorId:string):EnrollmentRoster|null{
 if(!validWorkId(actorId)||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const x=raw as Record<string,unknown>;
 if(x.complete!==true||x.actorId!==actorId||!Array.isArray(x.rows)||x.rows.length>2000)return null;
 const rows:EnrollmentCandidate[]=[],seen=new Set<string>();
 for(const value of x.rows){
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const row=value as Record<string,unknown>;
  if(!validWorkId(row.employeeId)||seen.has(row.employeeId)||typeof row.label!=="string"||!row.label.trim())return null;
  seen.add(row.employeeId);rows.push({employeeId:row.employeeId,label:row.label});
 }
 return {actorId,rows};
}

export type CreateProjectResult={ok:boolean;message:string;projectId:string|null};
export function normalizeWorkProjectName(raw:unknown):string|null{
 if(typeof raw!=="string")return null;
 const name=raw.trim();
 const hasControl=Array.from(name).some(c=>{const code=c.charCodeAt(0);return code<=31||(code>=127&&code<=159);});
 return name.length>=1&&name.length<=160&&!hasControl?name:null;
}

export type ScheduleMinutes=(number|null)[];
export type OwnerWeekSchedule={actorId:string;employeeId:string;weekStart:string;minutes:ScheduleMinutes};
export type OwnerScheduleResult={ok:boolean;message:string;schedule:OwnerWeekSchedule|null};
export function validScheduleWeek(v:unknown):v is string{
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<"1900-01-01"||v>"9998-12-25")return false;
 const d=new Date(v+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v&&d.getUTCDay()===1;
}
export function normalizeScheduleMinutes(v:unknown):ScheduleMinutes|null{
 if(!Array.isArray(v)||v.length!==7)return null;
 const values=Array.from(v);
 return values.every(n=>n===null||(typeof n==="number"&&Number.isSafeInteger(n)&&n>=0&&n<=1440))?values:null;
}
export function parseScheduleFields(fields:string[]):ScheduleMinutes|null{
 if(!Array.isArray(fields)||fields.length!==7)return null;
 const values=Array.from(fields,s=>s===""?null:typeof s==="string"&&/^(0|[1-9][0-9]{0,3})$/.test(s)?Number(s):NaN);
 return normalizeScheduleMinutes(values);
}
export function decodeOwnerWeekSchedule(raw:unknown,actorId:string,employeeId:string,weekStart:string):OwnerWeekSchedule|null{
 if(!validWorkId(actorId)||!validWorkId(employeeId)||!validScheduleWeek(weekStart)||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const x=raw as Record<string,unknown>;
 if(x.complete!==true||x.actorId!==actorId||x.employeeId!==employeeId||x.weekStart!==weekStart)return null;
 const minutes=normalizeScheduleMinutes(x.minutes);
 return minutes?{actorId,employeeId,weekStart,minutes}:null;
}

/** Client action responses must match the requested actor, employee and week.
 * A successful write also requires exact readback of the submitted values.
 */
export function acceptOwnerScheduleSnapshot(raw:unknown,actorId:string,employeeId:string,weekStart:string,desired?:ScheduleMinutes):OwnerWeekSchedule|null{
 if(!validWorkId(actorId)||!validWorkId(employeeId)||!validScheduleWeek(weekStart)||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const x=raw as Record<string,unknown>;
 if(x.actorId!==actorId||x.employeeId!==employeeId||x.weekStart!==weekStart)return null;
 const minutes=normalizeScheduleMinutes(x.minutes);
 if(!minutes)return null;
 if(desired!==undefined){
  const expected=normalizeScheduleMinutes(desired);
  if(!expected||minutes.some((v,i)=>v!==expected[i]))return null;
 }
 return {actorId,employeeId,weekStart,minutes};
}

/** Confirm a role mutation against its scoped, normalized server readback. */
export function confirmOwnerRoleWrite(raw:unknown,actorId:string,projectId:string,employeeId:string,role:ProjectRole):boolean{
 if(!validWorkId(employeeId)||!validRole(role)||!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const result=raw as Record<string,unknown>;
 if(result.ok!==true||!result.roster||typeof result.roster!=="object"||Array.isArray(result.roster))return false;
 const roster=decodeOwnerRoster({...result.roster,complete:true},actorId,projectId);
 return roster?.rows.find(row=>row.employeeId===employeeId)?.role===role;
}

/** A created project must be the same project as the submitted idempotency key. */
export function confirmOwnerProjectWrite(raw:unknown,requestId:string):boolean{
 if(!validWorkId(requestId)||!raw||typeof raw!=="object"||Array.isArray(raw))return false;
 const result=raw as Record<string,unknown>;
 return result.ok===true&&result.projectId===requestId;
}
