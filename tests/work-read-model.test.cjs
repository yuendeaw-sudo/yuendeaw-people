const {test}=require("node:test");
// P1-00: the shared status module is pure; every loaded file gets the real one.
let statusApi;function workStatus(){return statusApi??=load("lib/work-status.ts");}
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const ts=require("typescript");
function load(path,imports={}){
  const exports={};
  const output=ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(output,{exports,require:id=>Object.hasOwn(imports,id)?imports[id]:id==="./work-status"?workStatus():require(id)});
  return exports;
}
const projection=load("lib/traffic-workload.ts");
const {buildWorkReadModel:build}=load("lib/work-read-model.ts",{"./traffic-workload":projection});
const {WorkTaskFacts}=require("./work-ui-load.cjs").createLoader()("components/work/WorkTaskOverview.tsx");
const {renderToStaticMarkup}=require("react-dom/server");
const React=require("react");
const week="2026-12-07",now="2026-12-09T12:00:00Z";
const person=id=>({employeeId:id,capacity:Array.from({length:7},(_,i)=>({date:"2026-12-"+String(7+i).padStart(2,"0"),minutes:i<5?480:0}))});
const scope={mode:"manager",actorId:"pm",projectIds:["p"]};
const people=[person("a"),person("b")];
const task=(id,status="in_progress")=>({id,project_id:"p",title:id,status,estimate_minutes:600,due_at:"2026-12-13T18:00:00Z",updated_at:"2026-12-08T10:00:00Z"});
const source=()=>({complete:true,projects:[{id:"p",name:"Project"}],tasks:[task("assigned"),task("queue","backlog")],assignments:[{task_id:"assigned",employee_id:"a",allocation_minutes:600}],days:[{task_id:"assigned",employee_id:"a",work_date:week,planned_minutes:540}],reported:[{task_id:"assigned",employee_id:"a",work_date:week,reported_minutes:120}]});
const model=(s=source())=>build(week,now,scope,people,s);
test("unavailable is distinct from complete empty",()=>{
 assert.equal(model(null).state,"unavailable");
 const s=source();s.tasks=[];s.assignments=[];s.days=[];s.reported=[];
 const m=model(s);assert.equal(m.state,"ready");assert.equal(m.tasks.length,0);assert.equal(m.workload[0].plannedMinutes,0);
 assert.throws(()=>model({...s,complete:false}));
});
test("manager queue, Bangkok due dates, staleness, planned and reported are separate",()=>{
 const m=model();assert.equal(m.unassigned.length,1);assert.equal(m.overloaded,1);
 assert.equal(m.tasks[0].dueDate,"2026-12-14");assert.equal(m.dueThisWeek,0);
 assert.equal(m.tasks[0].plannedMinutes,540);assert.equal(m.tasks[0].reportedMinutes,120);
 assert.equal(m.tasks[0].stale,true);assert.equal(m.tasks[0].overdue,false);
 assert.equal(m.workload[0].unplannedMinutes,60);
});
test("historical time survives removal from manager-visible assignment",()=>{
 const s=source();s.reported.push({task_id:"assigned",employee_id:"b",work_date:week,reported_minutes:60});
 const m=model(s);assert.equal(m.tasks[0].reportedMinutes,180);assert.equal(m.reportedByEmployee[1].minutes,60);
 assert.equal(m.workload[1].plannedMinutes,0);
});
test("employee scope cannot expose manager queue or another employee's rows",()=>{
 const employee={mode:"employee",actorId:"a",projectIds:["p"]};
 const s=source();s.tasks.pop();
 const m=build(week,now,employee,[person("a")],s);
 assert.equal(m.tasks[0].assigneeCount,null);assert.equal(m.unassigned.length,0);
 assert.throws(()=>build(week,now,employee,[person("a")],source()));
 s.reported[0].employee_id="b";assert.throws(()=>build(week,now,employee,[person("a")],s));
});
test("reject duplicates, invalid minutes, incomplete joins and cross-scope rows",()=>{
 for(const change of [
  s=>s.projects.push({id:"private",name:"Private"}),
  s=>s.tasks[0].project_id="private",
  s=>s.tasks.push(s.tasks[0]),
  s=>s.assignments.push(s.assignments[0]),
  s=>s.days[0].task_id="missing",
  s=>s.days[0].planned_minutes=601,
  s=>s.reported.push(s.reported[0]),
  s=>s.reported[0].reported_minutes=1441,
  s=>s.reported[0].work_date="2026-12-10",
  s=>s.tasks[0].due_at="2026-12-09T10:00:00",
 ]){const s=source();change(s);assert.throws(()=>model(s));}
});
test("selected week excludes cross-week plan and reported time",()=>{
 const s=source();s.days.push({task_id:"assigned",employee_id:"a",work_date:"2026-12-06",planned_minutes:60});
 s.reported.push({task_id:"assigned",employee_id:"a",work_date:"2026-12-06",reported_minutes:30});
 const m=model(s);assert.equal(m.tasks[0].plannedMinutes,540);assert.equal(m.tasks[0].reportedMinutes,120);assert.equal(m.workload[0].unplannedMinutes,0);
});
test("rendered task facts distinguish unknown from zero and keep people manager-only",()=>{
 const render=(task,people)=>renderToStaticMarkup(React.createElement(WorkTaskFacts,{task,today:"2026-12-09",people}));
 const m=model();const html=render(m.tasks.find(t=>t.id==="assigned"),["Fixture A"]);
 assert.match(html,/9 ชม\./);assert.match(html,/2 ชม\./);assert.match(html,/10 ชม\./);assert.match(html,/Fixture A/);assert.match(html,/กำลังทำ/);
 const s=source();s.tasks.pop();
 const own=build(week,now,{mode:"employee",actorId:"a",projectIds:["p"]},[person("a")],s);
 assert.doesNotMatch(render(own.tasks[0],null),/ผู้รับผิดชอบ/);
 assert.match(html,/ไม่มีการอัปเดตอย่างน้อย 24 ชั่วโมง/);assert.match(render({...m.tasks[0],plannedMinutes:0},null),/0 ชม\./);
});
