const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={}){
 const exports={};
 const output=ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(output,{exports,require:id=>Object.hasOwn(imports,id)?imports[id]:require(id)});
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
test("rendered command form distinguishes employee and manager operations",()=>{
 const {WorkCommandForm}=load("components/work/WorkCommandForm.tsx",{"@/lib/work-commands":api});
 const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
 const render=mode=>renderToStaticMarkup(React.createElement(WorkCommandForm,{mode,projects:[{id,label:"Fixture project"}],tasks:[],submit:async()=>({ok:true})}));
 const own=render("employee"),manager=render("manager");
 assert.match(own,/จัดการงานของฉัน/);assert.doesNotMatch(own,/มอบหมายงาน/);assert.match(manager,/มอบหมายงาน/);
 assert.match(own,/Fixture project/);assert.match(own,/datetime-local/);assert.match(own,/required/);
});

test("next statuses mirror SQL and do not permit employee approval",()=>{
 assert.equal(Array.from(api.nextWorkStatuses("employee","review")).length,0);
 assert.equal(Array.from(api.nextWorkStatuses("manager","review")).join(","),"revision,approved");
 assert.equal(Array.from(api.nextWorkStatuses("employee","in_progress")).join(","),"review,blocked");
 assert.equal(Array.from(api.nextWorkStatuses("manager","done")).length,0);
});
