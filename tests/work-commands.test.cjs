const {test}=require("node:test");
// P1-00: the shared status module is pure; every loaded file gets the real one.
let statusApi;function workStatus(){return statusApi??=load("lib/work-status.ts");}
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={}){
 const exports={};
 const output=ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(output,{exports,require:id=>Object.hasOwn(imports,id)?imports[id]:id==="./work-status"?workStatus():require(id)});
 return exports;
}
const api=load("lib/work-commands.ts");
const {buildWorkRpc:build,executeWorkCommand:execute}=api;
const id="00000000-0000-4000-8000-000000000001";
const other="00000000-0000-4000-8000-000000000002";
const data={project:id,task:id,employee:other,title:" Work ",minutes:"120",start:"2026-12-07T09:30",due:"2026-12-07T17:00",date:"2026-12-07",status:"review"};
test("create and self-edit use explicit Bangkok timezone and no actor input",()=>{
 const a=build("employee","create",{...data,actor:"fake",role:"owner"});
 assert.equal(a.name,"work_create_task");assert.equal(a.args.p_title,"Work");
 assert.equal(a.args.p_start,"2026-12-07T09:30:00+07:00");assert.equal(a.args.p_minutes,120);
 assert.equal(Object.hasOwn(a.args,"actor"),false);assert.equal(Object.hasOwn(a.args,"role"),false);
 assert.equal(build("employee","editOwn",data).name,"work_edit_own_task");
});
test("all manager and time actions map exactly to SQL contract",()=>{
 for(const [op,name] of [["status","work_set_task_status"],["assign","work_assign_task"],["unassign","work_unassign_task"],["reschedule","work_reschedule_task"],["plan","work_set_assignment_day"],["report","work_set_reported_time"]]){
  assert.equal(build("manager",op,data).name,name);
 }
 assert.equal(Object.hasOwn(build("employee","report",data).args,"p_employee"),false);
 assert.equal(build("manager","plan",{...data,minutes:"0"}).args.p_minutes,0);
 assert.equal(build("employee","report",{...data,minutes:"0"}).args.p_minutes,0);
});
test("role display boundary and malformed input reject before execution",()=>{
 for(const op of ["assign","unassign","reschedule"]) assert.throws(()=>build("employee",op,data));
 for(const status of ["approved","done","revision","unknown"]) assert.throws(()=>build("employee","status",{...data,status}));
 for(const v of ["","0","-1","1.5","1e3","100801"]) assert.throws(()=>build("employee","create",{...data,minutes:v}));
 for(const start of ["2026-02-30T09:00","2026-12-07T24:00","2026-12-07T09:00Z","2026-12-08T09:00"]) assert.throws(()=>build("employee","create",{...data,start}));
 assert.throws(()=>build("employee","create",{...data,project:"invalid"}));
 assert.throws(()=>build("employee","report",{...data,minutes:"1441"}));
 assert.throws(()=>build("employee","report",{...data,date:"2026-02-29"}));
 assert.throws(()=>build("manager","create",{...data,title:" ".repeat(5)}));
});
test("executor makes one validated RPC only and sanitizes failures",async()=>{
 let calls=0;
 const ok=await execute("employee","create",data,async rpc=>{calls++;assert.equal(rpc.name,"work_create_task");return {error:null};});
 assert.equal(ok.ok,true);assert.equal(calls,1);
 const bad=await execute("employee","assign",data,async()=>{calls++;return {error:null};});
 assert.equal(bad.ok,false);assert.equal(calls,1);
 const denied=await execute("manager","assign",data,async()=>({error:{message:"internal private error"}}));
 assert.equal(denied.ok,false);assert.doesNotMatch(denied.message,/internal/);
 const lost=await execute("employee","create",data,async()=>{calls++;throw Error("secret");});
 assert.equal(lost.ok,false);assert.match(lost.message,/ยังยืนยันผลไม่ได้/);assert.equal(calls,2);
});
test("UI status buttons are derived from the same transitions",()=>{
 const labels=load("lib/work-labels.ts",{"./work-commands":api});
 for(const mode of ["employee","manager"])for(const s of ["backlog","ready","in_progress","review","revision","approved","done","blocked"]){
  const a=labels.statusActions(mode,s);
  for(const m of [a.primary,...a.secondary,a.block].filter(Boolean))assert.ok(api.nextWorkStatuses(mode,s).includes(m.status));
 }
 assert.equal(labels.statusActions("employee","review").primary,null);
});

test("next statuses mirror SQL and do not permit employee approval",()=>{
 assert.equal(Array.from(api.nextWorkStatuses("employee","review")).length,0);
 assert.equal(Array.from(api.nextWorkStatuses("manager","review")).join(","),"revision,approved");
 assert.equal(Array.from(api.nextWorkStatuses("employee","in_progress")).join(","),"review,blocked");
 assert.equal(Array.from(api.nextWorkStatuses("manager","done")).length,0);
});

const {dispatchSessionWorkCommand:dispatch}=load("lib/work-session-command.ts",{"./work-commands":api});
test("session dispatcher derives permission per task and never trusts browser role",async()=>{
 let calls=0;
 const session={actor:async()=>id,taskProject:async()=>id,canManage:async()=>false,isMember:async()=>true,execute:async()=>{calls++;return {error:null};}};
 assert.equal((await dispatch(session,"assign",{...data,mode:"manager",role:"owner"})).ok,false);
 assert.equal((await dispatch(session,"plan",data)).ok,false);
 assert.equal(calls,0);
 assert.equal((await dispatch(session,"plan",{...data,employee:id})).ok,true);
 assert.equal((await dispatch(session,"report",data)).ok,true);
 assert.equal(calls,2);
 const manager={...session,canManage:async p=>p===id};
 assert.equal((await dispatch(manager,"assign",data)).ok,true);
 assert.equal((await dispatch({...manager,taskProject:async()=>other},"assign",data)).ok,false);
 assert.equal(calls,3);
});
test("session dispatcher fails closed on missing identity, RLS row or permission error",async()=>{
 let calls=0;
 const session={actor:async()=>id,taskProject:async()=>id,canManage:async()=>true,isMember:async()=>true,execute:async()=>{calls++;return {error:null};}};
 for(const s of [{...session,actor:async()=>null},{...session,taskProject:async()=>null},{...session,canManage:async()=>{throw Error("private");}}]){
  const result=await dispatch(s,"assign",data);assert.equal(result.ok,false);assert.doesNotMatch(result.message,/private/);
 }
 assert.equal(calls,0);
 assert.equal((await dispatch({...session,canManage:async()=>false,isMember:async()=>false},"create",data)).ok,false);
 assert.equal(calls,0);
});

test("workspace command rejects stale actor, project or role before RPC",async()=>{
 let calls=0;
 const session={actor:async()=>id,taskProject:async()=>id,canManage:async()=>true,isMember:async()=>true,execute:async()=>{calls++;return {error:null};}};
 const scope={actorId:id,projectId:id,mode:"manager"};
 for(const expected of [{...scope,actorId:other},{...scope,projectId:other},{...scope,mode:"employee"}]){
   assert.equal((await dispatch(session,"assign",data,expected)).ok,false);
 }
 assert.equal((await dispatch(session,"create",{...data,project:other},scope)).ok,false);
 assert.equal((await dispatch({...session,canManage:async()=>false},"report",data,scope)).ok,false);
 assert.equal(calls,0);
 assert.equal((await dispatch(session,"assign",data,scope)).ok,true);
 assert.equal(calls,1);
});
