const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
const mod={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/work-capacity.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:mod});
const build=mod.buildPersonalCapacity,week="2026-12-07";
const dates=Array.from({length:7},(_,i)=>"2026-12-"+String(7+i).padStart(2,"0"));
const people=[{employeeId:"a"},{employeeId:"b"}];
const source=()=>({complete:true,schedule:people.flatMap((p,i)=>dates.map((date,d)=>({employee_id:p.employeeId,work_date:date,scheduled_minutes:i===0?[240,360,0,480,0,480,0][d]:[480,480,480,480,480,0,0][d]}))),holidays:dates.map(date=>({date,closed:false})),leave:[]});
const cap=(s=source())=>build(week,people,s);
const leave=(date,kind="leave",fraction=0.5,approved=true)=>({employee_id:"a",work_date:date,kind,fraction,approved});
test("individual schedule supports nonstandard hours and Saturday without guessing",()=>{
 const r=cap();assert.equal(r[0].capacity[0].minutes,240);assert.equal(r[0].capacity[5].minutes,480);assert.equal(r[1].capacity[5].minutes,0);
});
test("half day uses personal schedule; WFH and pending leave do not reduce capacity",()=>{
 const s=source();s.leave=[leave(dates[0]),leave(dates[1],"wfh"),leave(dates[3],"leave",1,false)];
 const r=cap(s)[0];assert.equal(r.capacity[0].minutes,120);assert.equal(r.capacity[1].minutes,360);assert.equal(r.capacity[3].minutes,480);
});
test("holiday closure and duplicate overlapping leave never reduce below zero",()=>{
 const s=source();s.holidays[0].closed=true;s.leave=[leave(dates[0]),leave(dates[1],"leave",1),leave(dates[1])];
 const r=cap(s)[0];assert.equal(r.capacity[0].minutes,0);assert.equal(r.capacity[1].minutes,0);
});
test("unknown schedule or incomplete calendar/leave stays unknown; known day off remains zero",()=>{
 const s=source();s.schedule.shift();s.holidays.splice(1,1);s.leave=[leave(dates[3],"leave",null),leave(dates[3])];
 const r=cap(s)[0];assert.equal(r.capacity[0].minutes,null);assert.equal(r.capacity[1].minutes,null);assert.equal(r.capacity[2].minutes,0);assert.equal(r.capacity[3].minutes,null);
 assert.ok(cap(null).every(p=>p.capacity.every(d=>d.minutes===null)));
});
test("reject invalid or out-of-scope calendar entries and schedules",()=>{
 for(const change of [s=>s.schedule.push(s.schedule[0]),s=>s.schedule[0].scheduled_minutes=1441,s=>s.schedule[0].employee_id="private",s=>s.holidays.push(s.holidays[0]),s=>s.leave.push(leave(dates[0],"leave",1.5)),s=>s.leave.push(leave("2026-12-20"))]){
  const s=source();change(s);assert.throws(()=>cap(s));
 }
 assert.throws(()=>cap({...source(),complete:false}));assert.throws(()=>build("2026-12-08",people,source()));
});
