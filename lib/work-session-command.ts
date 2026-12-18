import { buildWorkRpc, executeWorkCommand, type WorkOperation, type WorkRpcExecutor, type WorkCommandResult } from "./work-commands";

// Session adapter must derive identity from a verified auth session and Work RPCs,
// not the legacy owner flag, browser mode or a supplied employee ID.
export type WorkCommandSession = {
  actor:()=>Promise<string|null>;
  taskProject:(taskId:string)=>Promise<string|null>;
  canManage:(projectId:string)=>Promise<boolean>;
  isMember:(projectId:string)=>Promise<boolean>;
  execute:WorkRpcExecutor;
};
export type WorkCommandScope={actorId:string;projectId:string;mode:"manager"|"employee"};
const denied=():WorkCommandResult=>({ok:false,message:"ไม่สามารถดำเนินการในขอบเขตสิทธิ์นี้ได้"});
export async function dispatchSessionWorkCommand(session:WorkCommandSession,op:WorkOperation,input:Record<string,unknown>,expected?:WorkCommandScope):Promise<WorkCommandResult>{
  // Validate before lookup; revalidate using authoritative per-project mode below.
  let checked;
  try{checked=buildWorkRpc("manager",op,input);}
  catch{return {ok:false,message:"ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง"};}
  try{
    const actor=await session.actor();
    if(!actor||(expected&&actor!==expected.actorId))return denied();
    const project=op==="create"?String(checked.args.p_project):await session.taskProject(String(checked.args.p_task));
    if(!project||(expected&&project!==expected.projectId))return denied();
    const manager=await session.canManage(project);
    if(expected&&expected.mode!==(manager?"manager":"employee"))return denied();
    if(!manager&&!await session.isMember(project))return denied();
    if(!manager&&op==="plan"&&checked.args.p_employee!==actor.toLowerCase())return denied();
    // SQL rechecks current session, membership, assignment and status atomically.
    return await executeWorkCommand(manager?"manager":"employee",op,input,session.execute);
  }catch{return denied();}
}
