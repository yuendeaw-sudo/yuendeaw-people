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
