import "server-only";
import { createClient } from "@/lib/supabase/server";
import { decodeProjectSnapshot, type ProjectSnapshot } from "./work-project-snapshot";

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
