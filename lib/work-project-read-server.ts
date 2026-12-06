import "server-only";
import { loadWorkNavigationState } from "./work-navigation";
import { decodeWorkDirectory, type WorkDirectory } from "./work-directory";
import { createClient } from "@/lib/supabase/server";
import { decodeProjectSnapshot, type ProjectSnapshot } from "./work-project-snapshot";
import { COMPANY_HOLIDAYS } from "./company-calendar";
import { decodeScopedCapacity } from "./work-capacity-snapshot";
import { buildWorkWorkspace, type WorkWorkspace } from "./work-workspace";

/** Unmounted draft integration. No service role and no live invocation before hosted QA.
 * Auth and actor are verified independently; decoder rejects mismatched snapshot identity.
 */
export async function loadSessionProjectSnapshot(projectId:string,weekStart:string):Promise<ProjectSnapshot>{
  try{
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(projectId))return {state:"unavailable"};
    const supabase=await createClient();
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
    const supabase=await createClient();
    const auth=await supabase.auth.getUser();
    if(auth.error||!auth.data.user)return {state:"unavailable"};
    const actor=await supabase.rpc("work_actor");
    if(actor.error||typeof actor.data!=="string")return {state:"unavailable"};
    const now=new Date().toISOString();
    const raw=await supabase.rpc("work_project_workspace_snapshot",{p_project:projectId,p_week_start:weekStart});
    if(raw.error||!raw.data||typeof raw.data!=="object"||Array.isArray(raw.data))return {state:"unavailable"};
    const data=raw.data as Record<string,unknown>;
    const snapshot=decodeProjectSnapshot(data.work,projectId,actor.data,weekStart,now);
    if(snapshot.state!=="ready")return {state:"unavailable"};
    const scoped=decodeScopedCapacity(data.capacity,snapshot,weekStart,COMPANY_HOLIDAYS);
    if(scoped.state!=="ready")return {state:"unavailable"};
    return buildWorkWorkspace(snapshot,weekStart,now,scoped.source);
  }catch{return {state:"unavailable"};}
}

/** Draft only; use the cookie session, never a service key. */
export async function loadSessionWorkDirectory():Promise<WorkDirectory>{
 try{
  const supabase=await createClient();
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
