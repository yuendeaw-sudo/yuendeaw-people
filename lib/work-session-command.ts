import { buildWorkRpc, executeWorkCommand, type WorkOperation, type WorkRpcExecutor, type WorkCommandResult } from "./work-commands";
import { STATUS_SET_CHANGED, hasTaskFields, isWorkStatus, statusesFor, type StatusSet } from "./work-status";

// Session adapter must derive identity from a verified auth session and Work RPCs,
// not the legacy owner flag, browser mode or a supplied employee ID.
export type WorkCommandSession = {
  actor:()=>Promise<string|null>;
  taskProject:(taskId:string)=>Promise<string|null>;
  canManage:(projectId:string)=>Promise<boolean>;
  isMember:(projectId:string)=>Promise<boolean>;
  /** work_schema_version() read on the server for this request; never taken from the browser. */
  statusSet:()=>Promise<StatusSet|null>;
  /** P1-03: work_schema_version() as a number (0 before 0038). Asked only for createTask. */
  schemaVersion?:()=>Promise<number|null>;
  execute:WorkRpcExecutor;
};
export type WorkCommandScope={actorId:string;projectId:string;mode:"manager"|"employee"};
const denied=():WorkCommandResult=>({ok:false,message:"ไม่สามารถดำเนินการในขอบเขตสิทธิ์นี้ได้"});
const unknownSet=():WorkCommandResult=>({ok:false,message:"ยังยืนยันรุ่นของระบบงานไม่ได้ กรุณาโหลดหน้าใหม่ก่อนเปลี่ยนสถานะ"});
export async function dispatchSessionWorkCommand(session:WorkCommandSession,op:WorkOperation,input:Record<string,unknown>,expected?:WorkCommandScope):Promise<WorkCommandResult>{
  // Only status and flag changes depend on the status set; ask the database, never the browser.
  let set:StatusSet|null="legacy";
  if(op==="status"||op==="blocked"){
    try{set=await session.statusSet();}catch{set=null;}
    if(set===null)return unknownSet();
  }
  // createTask needs 0039 (the overload with p_primary). A page from another version reloads.
  if(op==="createTask"){
    let version:number|null=null;
    try{version=session.schemaVersion?await session.schemaVersion():null;}catch{version=null;}
    if(version===null)return {ok:false,message:"ยังยืนยันรุ่นของระบบงานไม่ได้ กรุณาโหลดหน้าใหม่ก่อนสร้างงาน"};
    if(!hasTaskFields(version))return {ok:false,message:STATUS_SET_CHANGED};
  }
  // Validate before lookup; revalidate using authoritative per-project mode below.
  let checked;
  try{checked=buildWorkRpc("manager",op,input,set);}
  catch{
    // A page from before 0038 (or before its rollback) sends the other set: say so, the page reloads.
    const other=(op==="status"&&isWorkStatus(input.status)&&!statusesFor(set).includes(input.status))||(op==="blocked"&&set!=="workroom");
    return {ok:false,message:other?STATUS_SET_CHANGED:"ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง"};
  }
  try{
    const actor=await session.actor();
    if(!actor||(expected&&actor!==expected.actorId))return denied();
    const project=op==="create"||op==="createTask"?String(checked.args.p_project):await session.taskProject(String(checked.args.p_task));
    if(!project||(expected&&project!==expected.projectId))return denied();
    const manager=await session.canManage(project);
    if(expected&&expected.mode!==(manager?"manager":"employee"))return denied();
    if(!manager&&!await session.isMember(project))return denied();
    if(!manager&&op==="plan"&&checked.args.p_employee!==actor.toLowerCase())return denied();
    // SQL rechecks current session, membership, assignment and status atomically.
    return await executeWorkCommand(manager?"manager":"employee",op,input,session.execute,set);
  }catch{return denied();}
}
