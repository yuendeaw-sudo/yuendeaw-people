const {test}=require("node:test");
// P1-00: the shared status module is pure; every loaded file gets the real one.
let statusApi;function workStatus(){return statusApi??=load("lib/work-status.ts");}
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={},jsx=false){
 const exports={};
 const compilerOptions={module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,...(jsx?{jsx:ts.JsxEmit.ReactJSX}:{})};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions}).outputText,{exports,require:id=>Object.hasOwn(imports,id)?imports[id]:id==="./work-status"?workStatus():require(id)});
 return exports;
}
const commands=load("lib/work-commands.ts");
const workload=load("lib/traffic-workload.ts");
const model=load("lib/work-read-model.ts",{"./traffic-workload":workload});
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts",{"./work-read-model":model});
const capacity=load("lib/work-capacity.ts");
const form=load("lib/work-form-options.ts",{"./work-commands":commands});
const labels=load("lib/work-labels.ts",{"./work-commands":commands});
const {buildWorkWorkspace:build,filterWorkspaceTasks:filter}=load("lib/work-workspace.ts",{"./work-capacity":capacity,"./work-read-model":model,"./work-form-options":form,"./work-labels":labels});
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),other=id(2),project=id(3),task=id(4),unassigned=id(5);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const t={id:task,project_id:project,title:"Fixture planned",status:"in_progress",estimate_minutes:180,start_at:null,due_at:"2026-12-09T10:00:00Z",updated_at:now,created_by:actor,self_editable:false};
const raw={complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],tasks:[t,{...t,id:unassigned,title:"Fixture queue",status:"backlog"}],memberIds:[actor,other],roster:[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:other,label:"Fixture B",assignable:true}],assignments:[{task_id:task,employee_id:other,allocation_minutes:180}],days:[{task_id:task,employee_id:other,work_date:week,planned_minutes:120},{task_id:task,employee_id:other,work_date:"2026-12-14",planned_minutes:30}],reported:[{task_id:task,employee_id:other,work_date:week,reported_minutes:90}]};
const dates=Array.from({length:7},(_,i)=>"2026-12-"+String(i+7).padStart(2,"0"));
const source={complete:true,schedule:[actor,other].flatMap(employee_id=>dates.map(work_date=>({employee_id,work_date,scheduled_minutes:120}))),leave:[{employee_id:other,work_date:week,kind:"leave",approved:true,fraction:.5}],holidays:dates.map(date=>({date,closed:false}))};
const read=(s=raw,cap=source)=>build(decode(s,project,actor,week,now),week,now,cap);
test("weekly blocks, reported time, unplanned remainder and leave overload share the same scoped model",()=>{
 const w=read(),row=w.rows[0];
 assert.equal(w.state,"ready");assert.equal(row.employeeId,other);assert.equal(row.overloaded,true);
 assert.equal(row.days[0].blocks[0].id,task);assert.equal(row.days[0].plannedMinutes,120);
 assert.equal(row.days[0].availableMinutes,60);assert.equal(row.days[0].reportedMinutes,90);
 assert.equal(row.reportedMinutes,90);assert.equal(row.unplannedMinutes,30);
 assert.equal(w.model.unassigned[0].id,unassigned);
 assert.equal(w.form.tasks.find(t=>t.id===task).reported.length,0);
});
test("filters do not recalculate project-wide workload or treat unassigned as assigned",()=>{
 const w=read();
 assert.deepEqual(Array.from(filter(w,"in_progress",other)),[task]);
 assert.deepEqual(Array.from(filter(w,"backlog","")),[unassigned]);
 assert.deepEqual(Array.from(filter(w,"backlog",other)),[]);
 assert.equal(w.rows[0].plannedMinutes,120);
});
test("unknown capacity and unauthorized capacity source fail safely",()=>{
 const w=read(raw,null);assert.equal(w.state,"ready");assert.equal(w.rows.find(x=>x.employeeId===other).availableMinutes,null);
 assert.equal(read(raw,{...source,schedule:[...source.schedule,{employee_id:id(90),work_date:week,scheduled_minutes:60}]}).state,"unavailable");
 assert.equal(read({...raw,actorId:other}).state,"unavailable");
});
test("employee view contains only own time and assignment blocks",()=>{
 const own={...raw,actorId:other,mode:"employee",memberIds:[other],roster:[{employee_id:other,label:"Fixture B",assignable:false}],tasks:[t]};
 const w=build(decode(own,project,other,week,now),week,now,null);
 assert.equal(w.state,"ready");assert.equal(w.rows.length,1);assert.equal(w.rows[0].employeeId,other);
 assert.equal(w.form.tasks[0].reported[0].minutes,90);assert.equal(w.model.unassigned.length,0);
});
const ui=require("./work-ui-load.cjs").createLoader();
const team=w=>ui("lib/work-board.ts").teamPeople(w);
test("weekly grid renders desktop and mobile summaries with explicit warnings (static markup only)",()=>{
 const {WorkWeeklyGrid}=ui("components/work/WorkWeeklyGrid.tsx");
 const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
 const w=read();
 const html=renderToStaticMarkup(React.createElement(WorkWeeklyGrid,{people:team(w),weekStart:week,today:"2026-12-10"}));
 assert.match(html,/<table/);assert.match(html,/<article/);assert.match(html,/Fixture planned/);
 assert.match(html,/ล้น/);assert.doesNotMatch(html,/Fixture queue/);
});

test("historical or suspended manager row stays unknown on company holidays; reported history is preserved",()=>{
 const historical={...raw,roster:raw.roster.map(p=>p.employee_id===other?{...p,assignable:false}:p)};
 const cap={...source,schedule:source.schedule.map(s=>s.employee_id===other?{...s,scheduled_minutes:null}:s),holidays:source.holidays.map((h,i)=>({...h,closed:i===0}))};
 const w=read(historical,cap);assert.equal(w.state,"ready");
 const row=w.rows.find(p=>p.employeeId===other);
 assert.equal(row.availableMinutes,null);assert.equal(row.overloaded,null);
 assert.ok(row.days.every(d=>d.availableMinutes===null));
 assert.equal(row.days[0].reportedMinutes,90);assert.equal(row.days[0].plannedMinutes,120);
 assert.equal(w.rows.find(p=>p.employeeId===actor).days[0].availableMinutes,0);
 // The employee self-view still gets the holiday closure, despite assignable:false.
 const own={...raw,actorId:other,mode:"employee",memberIds:[other],roster:[{employee_id:other,label:"Fixture B",assignable:false}],tasks:[t]};
 const ownCap={...cap,schedule:cap.schedule.filter(s=>s.employee_id===other),leave:cap.leave.filter(l=>l.employee_id===other)};
 const self=build(decode(own,project,other,week,now),week,now,ownCap);
 assert.equal(self.state,"ready");assert.equal(self.rows[0].days[0].availableMinutes,0);
});

test("weekly grid labels net capacity, not free time, and distinguishes explicit zero from unknown on both layouts",()=>{
 const {WorkWeeklyGrid}=ui("components/work/WorkWeeklyGrid.tsx");
 const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
 const cap={...source,schedule:source.schedule.map(s=>s.employee_id===other&&s.work_date===dates[1]?{...s,scheduled_minutes:0}:s.employee_id===other&&s.work_date===dates[2]?{...s,scheduled_minutes:null}:s)};
 const w=read(raw,cap);assert.equal(w.state,"ready");
 const row=w.rows.find(r=>r.employeeId===other);
 assert.equal(row.days[1].availableMinutes,0);assert.equal(row.days[2].availableMinutes,null);
 const html=renderToStaticMarkup(React.createElement(WorkWeeklyGrid,{people:team({...w,rows:[row]}),weekStart:week,today:"2026-12-10"}));
 for(const layout of [html.match(/<table[\s\S]*?<\/table>/)[0],html.match(/<article[\s\S]*?<\/article>/)[0]]){
  assert.match(layout,/แผน 2 ชม\. \/ พร้อม 1 ชม\./);
  assert.match(layout,/พร้อม 0 ชม\./);assert.match(layout,/พร้อม ไม่ทราบ/);
  assert.doesNotMatch(layout,/ว่าง|ไม่ทราบ ชม\./u);
 }
});
