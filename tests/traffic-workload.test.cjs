const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const exportsMap = {};
const source = fs.readFileSync("lib/traffic-workload.ts","utf8");
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsMap});
const project = exportsMap.projectWeeklyWorkload;
const week = "2027-04-12";
const dates = Array.from({length:7},(_,i)=>"2027-04-"+(12+i));
const person = (id="a",mins=[480,480,480,480,480,0,0]) => ({employeeId:id,capacity:dates.map((date,i)=>({date,minutes:mins[i]}))});
const task = (id="t",employeeId="a",allocationMinutes=480,days=[{date:week,minutes:480}]) => ({taskId:id,employeeId,allocationMinutes,days});
test("unconnected task source is unknown, verified empty source is zero",()=>{
 const missing=project(week,[person()],null)[0];
 assert.equal(missing.plannedMinutes,null);assert.equal(missing.loadRatio,null);assert.equal(missing.overloaded,null);
 assert.equal(missing.availableMinutes,2400);assert.equal(missing.unplannedMinutes,null);
 const empty=project(week,[person()],[])[0];
 assert.equal(empty.plannedMinutes,0);assert.equal(empty.loadRatio,0);assert.equal(empty.overloaded,false);
});
test("explicit allocations aggregate across tasks, not full task estimates",()=>{
 const row=project(week,[person()],[task("a","a",600,[{date:week,minutes:300}]),task("b","a",240,[{date:week,minutes:240}])])[0];
 assert.equal(row.plannedMinutes,540);assert.equal(row.days[0].plannedMinutes,540);
 assert.equal(row.unplannedMinutes,300);assert.equal(row.loadRatio,540/2400);
 assert.equal(row.overloaded,true);assert.equal(row.days[0].overloaded,true);
});
test("cross-week plans and unplanned effort never inflate the selected week",()=>{
 const assignment=task("a","a",900,[{date:"2027-04-11",minutes:300},{date:week,minutes:180},{date:"2027-04-19",minutes:120}]);
 const row=project(week,[person()],[assignment])[0];
 assert.equal(row.plannedMinutes,180);assert.equal(row.unplannedMinutes,300);
});
test("half-day and holiday capacity produce daily warning even if week has free hours",()=>{
 const row=project(week,[person("a",[240,0,480,480,480,0,0])],[task("a","a",300,[{date:week,minutes:300}]),task("b","a",60,[{date:dates[1],minutes:60}])])[0];
 assert.equal(row.availableMinutes,1680);assert.equal(row.overloaded,true);
 assert.equal(row.days[0].overloaded,true);assert.equal(row.days[1].overloaded,true);
});
test("zero capacity is never divided by zero",()=>{
 const p=person("a",[0,0,0,0,0,0,0]);
 const row=project(week,[p],[task()])[0];
 assert.equal(row.loadRatio,null);assert.equal(row.overloaded,true);
 assert.equal(project(week,[p],[])[0].overloaded,false);
});
test("unknown capacity propagates but known overloaded day remains actionable",()=>{
 const p=person("a",[null,480,480,480,480,0,0]);
 assert.equal(project(week,[p],[task()])[0].overloaded,null);
 const row=project(week,[p],[task("a","a",60,[{date:dates[5],minutes:60}])])[0];
 assert.equal(row.availableMinutes,null);assert.equal(row.loadRatio,null);assert.equal(row.overloaded,true);
});
test("multi-assignee task counts each allocation only for its own employee",()=>{
 const rows=project(week,[person(),person("b")],[task("same","a",120,[{date:week,minutes:120}]),task("same","b",300,[{date:week,minutes:300}])]);
 assert.equal(rows[0].plannedMinutes,120);assert.equal(rows[1].plannedMinutes,300);
});
test("reject duplicate, out-of-scope, invalid or overallocated records",()=>{
 for(const a of [
  [task(),task()], [task("x","unknown")], [task("x","a",100,[{date:week,minutes:101}])],
  [task("x","a",100,[{date:"2027-02-30",minutes:20}])],
  [task("x","a",100,[{date:week,minutes:20},{date:week,minutes:20}])],
  [task("x","a",100,[{date:week,minutes:-1}])],[task("x","a",NaN,[])],
 ]) assert.throws(()=>project(week,[person()],a));
 assert.throws(()=>project(week,[person(),person()],[]));
 assert.throws(()=>project("2027-04-13",[person()],[]));
 assert.throws(()=>project(week,[{employeeId:"a",capacity:[{date:week,minutes:480},{date:week,minutes:480}]}],[]));
});
test("missing capacity day is unknown, not a day off",()=>{
 const p=person();p.capacity.pop();
 const row=project(week,[p],[])[0];assert.equal(row.days[6].availableMinutes,null);
 assert.equal(row.availableMinutes,null);assert.equal(row.overloaded,null);
});
test("existing owner board uses explicit unavailable task source, no synthetic tasks",()=>{
 const matrix=fs.readFileSync("components/work/WorkloadMatrix.tsx","utf8");
 assert.ok(matrix.includes("})),null).map(row=>"));
 assert.ok(matrix.includes('minutes===null?"ยังไม่เชื่อม"'));
 assert.ok(matrix.includes("p.projection.days[i].availableMinutes"));
 assert.ok(matrix.includes("p.projection.days.map"));
 const page=fs.readFileSync("app/(app)/traffic-board/page.tsx","utf8");
 assert.ok(page.includes("if (!ctx.isOwner) redirect"));
 assert.ok(!page.includes('from("work_tasks")'));
});
