const {test}=require("node:test");
// P1-00: the shared status module is pure; every loaded file gets the real one.
let statusApi;function workStatus(){return statusApi??=load("lib/work-status.ts");}
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={}){
 const exports={};
 const output=ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(output,{exports,require:id=>Object.hasOwn(imports,id)?imports[id]:id==="./work-status"?workStatus():require(id)});
 return exports;
}
const workload=load("lib/traffic-workload.ts");
const model=load("lib/work-read-model.ts",{"./traffic-workload":workload});
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts",{"./work-read-model":model});
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),other=id(2),historical=id(3),project=id(4),task=id(5);
const week="2026-12-07",now="2026-12-10T10:00:00+07:00";
const empty={complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],tasks:[],assignments:[],days:[],reported:[],memberIds:[actor,other],roster:[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:other,label:"Fixture B",assignable:true}]};
const read=s=>decode(s,project,actor,week,now);
const t={id:task,project_id:project,title:"Fixture task",status:"in_progress",estimate_minutes:120,start_at:"2026-12-07T02:00:00+00:00",due_at:null,updated_at:now,created_by:actor,self_editable:false};
test("verified empty snapshot stays ready but unknown capacity is not zero",()=>{
 const result=read(empty);assert.equal(result.state,"ready");assert.equal(result.model.tasks.length,0);
 assert.equal(result.model.workload.length,2);assert.equal(result.model.workload[0].availableMinutes,null);
 assert.equal(result.model.workload[0].plannedMinutes,0);assert.equal(result.model.workload[0].overloaded,null);
});
test("atomic snapshot joins all plans, weekly totals and historical reported people",()=>{
 const result=read({...empty,tasks:[t],assignments:[{task_id:task,employee_id:other,allocation_minutes:120}],
 days:[{task_id:task,employee_id:other,work_date:week,planned_minutes:60},{task_id:task,employee_id:other,work_date:"2026-12-14",planned_minutes:30}],
 reported:[{task_id:task,employee_id:historical,work_date:week,reported_minutes:20}],roster:[...empty.roster,{employee_id:historical,label:"Fixture former",assignable:false}]});
 assert.equal(result.state,"ready");assert.equal(result.model.tasks[0].plannedMinutes,60);assert.equal(result.model.tasks[0].reportedMinutes,20);
 assert.equal(result.model.workload.find(x=>x.employeeId===other).unplannedMinutes,30);
 assert.equal(result.model.reportedByEmployee.find(x=>x.employeeId===historical).minutes,20);
 assert.equal(result.memberIds.includes(historical),false);
});
test("denied, malformed, mismatched, partial or orphaned snapshot is unavailable",()=>{
 for(const s of [null,{}, {...empty,complete:false},{...empty,actorId:other},{...empty,projects:[{id:other,name:"Outside"}]},
 {...empty,memberIds:[actor,actor]},{...empty,tasks:[{...t,project_id:other}]},{...empty,tasks:[{...t,self_editable:"false"}]},
 {...empty,tasks:[t],assignments:[{task_id:task,employee_id:historical,allocation_minutes:20}]},
 {...empty,days:[{task_id:task,employee_id:other,work_date:week,planned_minutes:20}]}])
 assert.equal(read(s).state,"unavailable");
});
test("employee snapshot cannot contain other members, assignments or reported records",()=>{
 const own={...empty,mode:"employee",memberIds:[actor],roster:[{employee_id:actor,label:"Fixture A",assignable:false}],tasks:[t],assignments:[{task_id:task,employee_id:actor,allocation_minutes:120}]};
 assert.equal(read(own).state,"ready");
 assert.equal(read({...own,memberIds:[actor,other]}).state,"unavailable");
 assert.equal(read({...own,reported:[{task_id:task,employee_id:other,work_date:week,reported_minutes:20}]}).state,"unavailable");
 assert.equal(read({...own,assignments:[]}).state,"unavailable");
});

test("minimal roster is complete, scoped and never treats historical IDs as eligible",()=>{
 assert.equal(read({...empty,roster:[]}).state,"unavailable");
 assert.equal(read({...empty,roster:[...empty.roster,{employee_id:historical,label:"Outside",assignable:false}]}).state,"unavailable");
 assert.equal(read({...empty,roster:[...empty.roster,empty.roster[0]]}).state,"unavailable");
 const own={...empty,mode:"employee",memberIds:[actor],roster:[{employee_id:actor,label:"Fixture",assignable:true}]};
 assert.equal(read(own).state,"unavailable");
 const result=read(empty);assert.equal(result.state,"ready");assert.equal(result.roster.length,2);
});
