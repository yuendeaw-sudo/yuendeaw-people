import "server-only";
import { decodeOwnerWeekSchedule, normalizeScheduleMinutes, validScheduleWeek, type OwnerWeekSchedule, type OwnerScheduleResult, normalizeWorkProjectName, type CreateProjectResult, decodeEnrollmentRoster, type EnrollmentRoster, type EnrollmentResult, decodeOwnerRoster, validWorkId, validRole, canChangeProjectRole, type OwnerRoster, type OwnerRoleResult } from "./work-owner-roles";
import { loadWorkNavigationState } from "./work-navigation";
import { decodeWorkDirectory, type WorkDirectory } from "./work-directory";
import { createClient } from "@/lib/supabase/server";
import { workEnabled } from "./work-preview-gate";
import { decodeProjectSnapshot, type ProjectSnapshot } from "./work-project-snapshot";
import { COMPANY_HOLIDAYS } from "./company-calendar";
import { decodeScopedCapacity } from "./work-capacity-snapshot";
import { buildWorkWorkspace, type WorkWorkspace } from "./work-workspace";
import { schemaVersionFromSignal, statusSetFromSignal } from "./work-status";

// Defense in depth: a new route or Server Action must not bypass the preview boundary.
async function createWorkClient(){
  if(!workEnabled(process.env))throw new Error("Work preview disabled");
  return createClient();
}

/** Unmounted draft integration. No service role and no live invocation before hosted QA.
 * Auth and actor are verified independently; decoder rejects mismatched snapshot identity.
 */
export async function loadSessionProjectSnapshot(projectId:string,weekStart:string):Promise<ProjectSnapshot>{
  try{
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(projectId))return {state:"unavailable"};
    const supabase=await createWorkClient();
    const auth=await supabase.auth.getUser();
    if(auth.error||!auth.data.user)return {state:"unavailable"};
    const actor=await supabase.rpc("work_actor");
    if(actor.error||typeof actor.data!=="string")return {state:"unavailable"};
    const snapshot=await supabase.rpc("work_project_snapshot",{p_project:projectId});
    if(snapshot.error)return {state:"unavailable"};
    return decodeProjectSnapshot(snapshot.data,projectId,actor.data,weekStart,new Date().toISOString());
  }catch{return {state:"unavailable"};}
}

/** Draft server composition; no live route or hosted invocation until QA.
 * Both authorized reads execute inside one stable SQL statement. A malformed or
 * denied composite read never returns a prior view.
 */
export async function loadSessionProjectWorkspace(projectId:string,weekStart:string):Promise<WorkWorkspace>{
  try{
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(projectId))return {state:"unavailable"};
    const supabase=await createWorkClient();
    const auth=await supabase.auth.getUser();
    if(auth.error||!auth.data.user)return {state:"unavailable"};
    const actor=await supabase.rpc("work_actor");
    if(actor.error||typeof actor.data!=="string")return {state:"unavailable"};
    const now=new Date().toISOString();
    // P1-00: which status set the database accepts, asked once per page load and never
    // stored in a cookie. A failed answer only hides status buttons; reading still works.
    // D6: the Work owner is the one person who may approve work they also do; any failure = not owner.
    const [raw,version,owner]=await Promise.all([
      supabase.rpc("work_project_workspace_snapshot",{p_project:projectId,p_week_start:weekStart}),
      (async()=>{try{return await supabase.rpc("work_schema_version");}catch{return {data:null,error:{code:"unknown"}};}})(),
      (async()=>{try{const r=await supabase.rpc("work_can_manage",{p_project:null});return !r.error&&r.data===true;}catch{return false;}})(),
    ]);
    if(raw.error||!raw.data||typeof raw.data!=="object"||Array.isArray(raw.data))return {state:"unavailable"};
    const data=raw.data as Record<string,unknown>;
    const snapshot=decodeProjectSnapshot(data.work,projectId,actor.data,weekStart,now);
    if(snapshot.state!=="ready")return {state:"unavailable"};
    const scoped=decodeScopedCapacity(data.capacity,snapshot,weekStart,COMPANY_HOLIDAYS);
    if(scoped.state!=="ready")return {state:"unavailable"};
    return buildWorkWorkspace(snapshot,weekStart,now,scoped.source,statusSetFromSignal(version),owner,schemaVersionFromSignal(version));
  }catch{return {state:"unavailable"};}
}

/** Draft only; use the cookie session, never a service key. */
export async function loadSessionWorkDirectory():Promise<WorkDirectory>{
 try{
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return {state:"unavailable"};
  const actor=await supabase.rpc("work_actor");
  if(actor.error||typeof actor.data!=="string")return {state:"unavailable"};
  const result=await supabase.rpc("work_project_directory");
  return result.error?{state:"unavailable"}:decodeWorkDirectory(result.data,actor.data);
 }catch{return {state:"unavailable"};}
}

/** Unmounted server boundary for the future workspace route. No hosted invocation until QA. */
export async function loadSessionWorkNavigation(project:unknown,week:unknown){
  return loadWorkNavigationState(loadSessionWorkDirectory,loadSessionProjectWorkspace,project,week);
}

// Owner-only roster and compare-and-set command. Cookie session is authoritative.
export async function loadSessionOwnerRoster(projectId:string,expectedActor:string):Promise<OwnerRoster|null>{
 try{
  if(!validWorkId(projectId)||!validWorkId(expectedActor))return null;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return null;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return null;
  const result=await supabase.rpc("work_owner_project_roster",{p_project:projectId});
  return result.error?null:decodeOwnerRoster(result.data,expectedActor,projectId);
 }catch{return null;}
}
export async function changeSessionProjectRole(projectId:string,expectedActor:string,employeeId:unknown,role:unknown,previous:unknown):Promise<OwnerRoleResult>{
 const denied={ok:false,message:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้ กรุณาโหลดหน้าใหม่",roster:null};
 try{
  if(!validWorkId(employeeId)||!validRole(role)||(previous!==null&&!validRole(previous)))return denied;
  const before=await loadSessionOwnerRoster(projectId,expectedActor);
  if(!before)return denied;
  const row=before.rows.find(r=>r.employeeId===employeeId);
  if(!row||row.role!==previous||!canChangeProjectRole(row,role))return {ok:false,message:"ข้อมูลสิทธิ์เปลี่ยนแล้ว กรุณาตรวจสอบใหม่",roster:before};
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return denied;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return denied;
  const result=await supabase.rpc("work_change_project_role",{p_project:projectId,p_employee:employeeId,p_role:role,p_expected_role:previous});
  const after=await loadSessionOwnerRoster(projectId,expectedActor);
  if(!after)return denied;
  if(result.error||after.rows.find(r=>r.employeeId===employeeId)?.role!==role)return {ok:false,message:"ไม่สามารถยืนยันการเปลี่ยนสิทธิ์ได้ กรุณาตรวจสอบใหม่",roster:after};
  return {ok:true,message:"บันทึกสิทธิ์สำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน",roster:after};
 }catch{return denied;}
}

/** Enrollment is global to Work, not to a project; only the verified Work owner RPC may grant it. */
export async function loadSessionEnrollmentRoster(expectedActor:string):Promise<EnrollmentRoster|null>{
 try{
  if(!validWorkId(expectedActor))return null;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return null;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return null;
  const result=await supabase.rpc("work_owner_enrollment_candidates");
  return result.error?null:decodeEnrollmentRoster(result.data,expectedActor);
 }catch{return null;}
}
export async function enrollSessionEmployee(expectedActor:string,employeeId:unknown):Promise<EnrollmentResult>{
 const denied={ok:false,message:"ไม่สามารถยืนยันการเปิดสิทธิ์ได้ กรุณาโหลดหน้าใหม่"};
 try{
  if(!validWorkId(employeeId))return denied;
  const before=await loadSessionEnrollmentRoster(expectedActor);
  if(!before?.rows.some(r=>r.employeeId===employeeId))return denied;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return denied;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return denied;
  const result=await supabase.rpc("work_enroll_employee",{p_employee:employeeId});
  if(result.error)return denied;
  const after=await loadSessionEnrollmentRoster(expectedActor);
  if(!after||after.rows.some(r=>r.employeeId===employeeId))return denied;
  return {ok:true,message:"เปิดสิทธิ์ใช้ระบบงานสำเร็จ กรุณาโหลดหน้าใหม่"};
 }catch{return denied;}
}

/** Work-only project bootstrap, independent of the HR owner flag and existing project membership. */
export async function loadSessionWorkOwner(expectedActor:string):Promise<boolean>{
 try{
  if(!validWorkId(expectedActor))return false;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return false;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return false;
  const owner=await supabase.rpc("work_can_manage",{p_project:null});
  return !owner.error&&owner.data===true;
 }catch{return false;}
}
export async function createSessionWorkProject(expectedActor:string,rawName:unknown,requestId:unknown):Promise<CreateProjectResult>{
 const denied={ok:false,message:"ไม่สามารถยืนยันการสร้างโปรเจกต์ได้ กรุณาลองอีกครั้ง",projectId:null};
 try{
  const name=normalizeWorkProjectName(rawName);
  if(!name||!validWorkId(requestId)||!validWorkId(expectedActor))return denied;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return denied;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return denied;
  const owner=await supabase.rpc("work_can_manage",{p_project:null});
  if(owner.error||owner.data!==true)return denied;
  const result=await supabase.rpc("work_create_project",{p_request:requestId,p_name:name});
  if(result.error||result.data!==requestId)return denied;
  const row=await supabase.from("work_projects").select("id,name").eq("id",requestId).maybeSingle();
  if(row.error||row.data?.id!==requestId||row.data?.name!==name)return denied;
  return {ok:true,message:"สร้างโปรเจกต์สำเร็จ",projectId:requestId};
 }catch{return denied;}
}

/** Global Work-owner schedule boundary. Cookie identity and SQL are both authoritative. */
export async function loadSessionScheduleRoster(expectedActor:string):Promise<EnrollmentRoster|null>{
 try{
  if(!validWorkId(expectedActor))return null;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return null;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return null;
  const result=await supabase.rpc("work_owner_schedule_roster");
  return result.error?null:decodeEnrollmentRoster(result.data,expectedActor);
 }catch{return null;}
}
export async function loadSessionOwnerSchedule(expectedActor:string,employeeId:unknown,weekStart:unknown):Promise<OwnerWeekSchedule|null>{
 try{
  if(!validWorkId(expectedActor)||!validWorkId(employeeId)||!validScheduleWeek(weekStart))return null;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return null;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return null;
  const result=await supabase.rpc("work_owner_week_schedule",{p_employee:employeeId,p_week_start:weekStart});
  return result.error?null:decodeOwnerWeekSchedule(result.data,expectedActor,employeeId,weekStart);
 }catch{return null;}
}
export async function saveSessionOwnerSchedule(expectedActor:string,employeeId:unknown,weekStart:unknown,previous:unknown,minutes:unknown):Promise<OwnerScheduleResult>{
 const denied={ok:false,message:"ไม่สามารถยืนยันตารางเวลาล่าสุดได้ กรุณาโหลดตารางใหม่",schedule:null};
 try{
  const expected=normalizeScheduleMinutes(previous),desired=normalizeScheduleMinutes(minutes);
  if(!validWorkId(expectedActor)||!validWorkId(employeeId)||!validScheduleWeek(weekStart)||!expected||!desired)return denied;
  const supabase=await createWorkClient();
  const auth=await supabase.auth.getUser();
  if(auth.error||!auth.data.user)return denied;
  const actor=await supabase.rpc("work_actor");
  if(actor.error||actor.data!==expectedActor)return denied;
  const result=await supabase.rpc("work_set_week_schedule",{p_employee:employeeId,p_week_start:weekStart,p_expected:expected,p_minutes:desired});
  if(result.error)return denied;
  const after=await loadSessionOwnerSchedule(expectedActor,employeeId,weekStart);
  if(!after||after.minutes.some((v,i)=>v!==desired[i]))return denied;
  return {ok:true,message:"บันทึกตารางเวลาทำงานสำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน",schedule:after};
 }catch{return denied;}
}
