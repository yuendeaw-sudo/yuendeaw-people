const {test}=require("node:test");
// P1-00: the shared status module is pure; every loaded file gets the real one.
let statusApi;function workStatus(){return statusApi??=load("lib/work-status.ts");}
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={}){
 const exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>Object.hasOwn(imports,id)?imports[id]:id==="./work-status"?workStatus():require(id)});
 return exports;
}
const commands=load("lib/work-commands.ts");
const workload=load("lib/traffic-workload.ts");
const model=load("lib/work-read-model.ts",{"./traffic-workload":workload});
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts",{"./work-read-model":model});
const {buildWorkFormOptions:options}=load("lib/work-form-options.ts",{"./work-commands":commands});
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),other=id(2),inactive=id(3),project=id(4),task=id(5),historical=id(6);
const week="2026-12-07",now="2026-12-09T18:30:00Z";
const baseTask={id:task,project_id:project,title:"Fixture only",status:"in_progress",estimate_minutes:120,start_at:"2026-12-06T18:00:00Z",due_at:null,updated_at:now,created_by:actor,self_editable:false};
const base={complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],tasks:[baseTask],memberIds:[actor,other,inactive],roster:[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:other,label:"Fixture B",assignable:true},{employee_id:inactive,label:"Fixture C",assignable:false},{employee_id:historical,label:"Former",assignable:false}],assignments:[{task_id:task,employee_id:actor,allocation_minutes:120},{task_id:task,employee_id:inactive,allocation_minutes:120}],days:[{task_id:task,employee_id:actor,work_date:week,planned_minutes:60}],reported:[{task_id:task,employee_id:historical,work_date:week,reported_minutes:15},{task_id:task,employee_id:actor,work_date:week,reported_minutes:30}]};
const read=s=>options(decode(s,project,actor,week,now),now);
const ids=rows=>Array.from(rows,r=>r.id);
test("assignment eligibility, existing plans and withdrawal options differ",()=>{
 const f=read(base),t=f.tasks[0];
 assert.deepEqual(ids(t.employees.assign),[actor,other]);
 assert.deepEqual(ids(t.employees.plan),[actor,inactive]);
 assert.deepEqual(ids(t.employees.unassign),[inactive]);
 assert.equal(t.employees.assign[0].allocationMinutes,120);
 assert.equal(t.employees.plan[0].planned[0].minutes,60);
 assert.equal(t.reported.length,1);assert.equal(t.reported[0].minutes,30);
 assert.equal(t.start,"2026-12-07T01:00");assert.equal(f.today,"2026-12-10");
});
test("closed tasks cannot change allocations or time; SQL reschedule remains allowed",()=>{
 for(const status of ["approved","done"]){
  const t=read({...base,tasks:[{...baseTask,status}]}).tasks[0];
  for(const op of ["assign","unassign","plan","report","editOwn"])assert.equal(t.allowed.includes(op),false);
  assert.equal(t.allowed.includes("reschedule"),true);
  assert.equal(t.allowed.includes("status"),status==="approved");
 }
});
test("manager without own assignment cannot report, own data only",()=>{
 const t=read({...base,assignments:base.assignments.filter(a=>a.employee_id!==actor),days:[]}).tasks[0];
 assert.equal(t.allowed.includes("report"),false);
});
test("employee self-edit and plan stop after PM control or work starts",()=>{
 const own={...base,mode:"employee",memberIds:[actor],roster:[{employee_id:actor,label:"Fixture A",assignable:false}],assignments:[base.assignments[0]],reported:[]};
 const ready={...baseTask,status:"ready",self_editable:true};
 let t=read({...own,tasks:[ready]}).tasks[0];
 assert.equal(t.allowed.includes("editOwn"),true);assert.equal(t.allowed.includes("plan"),true);
 assert.deepEqual(ids(t.employees.plan),[actor]);assert.equal(t.employees.assign.length,0);
 for(const task of [{...ready,self_editable:false},{...ready,status:"in_progress"},{...ready,created_by:other}]){
  t=read({...own,tasks:[task]}).tasks[0];
  assert.equal(t.allowed.includes("editOwn"),false);assert.equal(t.allowed.includes("plan"),false);
 }
 t=read({...own,tasks:[{...ready,status:"review"}]}).tasks[0];
 assert.equal(t.allowed.includes("report"),true);assert.equal(t.allowed.includes("status"),false);
});
test("unavailable and denied snapshots never supply form options",()=>{
 assert.equal(read(null),null);assert.equal(read({...base,actorId:other}),null);
});

test("expanded form options reject oversized task × roster rather than return partial data",()=>{
 const verified=decode(base,project,actor,week,now);
 const oversized={...verified,taskDetails:Array(40000).fill(baseTask)};
 assert.equal(options(oversized,now),null);
});

test("unavailable assigned people have explicit manager cleanup-only options",()=>{
 const day={task_id:task,employee_id:inactive,work_date:week,planned_minutes:45};
 const t=read({...base,days:[...base.days,day]}).tasks[0];
 const cleanup=t.employees.plan.find(p=>p.id===inactive);
 assert.equal(cleanup.cleanupOnly,true);
 assert.match(cleanup.label,/ลดหรือล้างเวลาเดิมเท่านั้น/);
 assert.equal(cleanup.planned[0].minutes,45);
 assert.equal(t.employees.assign.some(p=>p.id===inactive),false);
 assert.equal(t.employees.unassign.some(p=>p.id===inactive),false);
 assert.equal(t.employees.plan.find(p=>p.id===actor).cleanupOnly,undefined);
 const cleared=read(base).tasks[0];
 assert.ok(cleared.employees.unassign.some(p=>p.id===inactive));
 const restored=read({...base,roster:base.roster.map(p=>p.employee_id===inactive?{...p,assignable:true}:p)}).tasks[0];
 assert.ok(restored.employees.assign.some(p=>p.id===inactive));
 assert.equal(restored.employees.plan.find(p=>p.id===inactive).cleanupOnly,undefined);
});
test("employee self-plan is not mistaken for manager cleanup-only roster entries",()=>{
 const own={...base,mode:"employee",memberIds:[actor],roster:[{employee_id:actor,label:"Fixture A",assignable:false}],assignments:[base.assignments[0]],reported:[],tasks:[{...baseTask,status:"ready",self_editable:true}]};
 const person=read(own).tasks[0].employees.plan[0];
 assert.equal(person.id,actor);
 assert.equal(person.cleanupOnly,undefined);
});
