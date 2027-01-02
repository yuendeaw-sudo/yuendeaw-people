import "server-only";
import { createClient } from "@/lib/supabase/server";
import { workEnabled } from "./work-preview-gate";
import { dispatchSessionWorkCommand, type WorkCommandScope } from "./work-session-command";
import type { WorkOperation, WorkCommandResult } from "./work-commands";
import { schemaVersionFromSignal, statusSetFromSignal } from "./work-status";

// Defense in depth: a new route or Server Action must not bypass the preview boundary.
async function createWorkClient(){
  if(!workEnabled(process.env))throw new Error("Work preview disabled");
  return createClient();
}

/** Draft server integration; intentionally not a Server Action or route.
 * Do not call from a live route until hosted schema, policies, and role runtime pass.
 * The existing cookie-session anon client carries user authentication; no service client.
 */
export async function runSessionWorkCommand(op:WorkOperation,input:Record<string,unknown>,expected:WorkCommandScope):Promise<WorkCommandResult>{
  try{
    if(!expected||!expected.actorId||!expected.projectId||(expected.mode!=="manager"&&expected.mode!=="employee"))return {ok:false,message:"ไม่สามารถยืนยันขอบเขตงานได้"};
    const supabase=await createWorkClient();
    return await dispatchSessionWorkCommand({
      actor:async()=>{
        const auth=await supabase.auth.getUser();
        if(auth.error||!auth.data.user)return null;
        const result=await supabase.rpc("work_actor");
        return !result.error&&typeof result.data==="string"?result.data:null;
      },
      taskProject:async taskId=>{
        const result=await supabase.from("work_tasks").select("project_id").eq("id",taskId).maybeSingle();
        return !result.error&&typeof result.data?.project_id==="string"?result.data.project_id:null;
      },
      canManage:async projectId=>{
        const result=await supabase.rpc("work_can_manage",{p_project:projectId});
        if(result.error)throw new Error("Work permission unavailable");
        return result.data===true;
      },
      isMember:async projectId=>{
        const result=await supabase.rpc("work_is_member",{p_project:projectId});
        if(result.error)throw new Error("Work permission unavailable");
        return result.data===true;
      },
      statusSet:async()=>statusSetFromSignal(await supabase.rpc("work_schema_version")),
      schemaVersion:async()=>schemaVersionFromSignal(await supabase.rpc("work_schema_version")),
      execute:async rpc=>{
        const result=await supabase.rpc(rpc.name,rpc.args);
        return {error:result.error};
      },
    },op,input,expected);
  }catch{return {ok:false,message:"ไม่สามารถยืนยันสิทธิ์หรือเชื่อมระบบงานได้"};}
}
