const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path){
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require});return exports;
}
const {decodeScopedCapacity:decode}=load("lib/work-capacity-snapshot.ts");
const {buildPersonalCapacity:capacity}=load("lib/work-capacity.ts");
const actor="fixture-actor",project="fixture-project",week="2026-12-28";
const snapshot={state:"ready",scope:{actorId:actor,mode:"manager",projectIds:[project]},roster:[{employeeId:actor,assignable:true}]};
const dates=["2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-01","2027-01-02","2027-01-03"];
const raw={complete:true,actorId:actor,mode:"manager",projectId:project,weekStart:week,rows:dates.map((work_date,i)=>({employee_id:actor,work_date,net_minutes:[480,0,null,240,480,0,120][i]}))};
test("net approved leave is not deducted twice, published holiday closes, unpublished year is unknown",()=>{
 const decoded=decode(raw,snapshot,week,{2027:[{date:"2027-01-01",name:"Fixture holiday"}]});
 assert.equal(decoded.state,"ready");assert.equal(decoded.source.leave.length,0);
 const row=capacity(week,snapshot.roster,decoded.source)[0];
 assert.deepEqual(Array.from(row.capacity,d=>d.minutes),[null,0,null,null,0,0,120]);
});
test("exact roster and seven dates are required; denied, stale or malformed reads fail closed",()=>{
 for(const s of [null,{...raw,complete:false},{...raw,actorId:"other"},{...raw,mode:"employee"},{...raw,projectId:"other"},{...raw,weekStart:"2027-01-04"},{...raw,rows:raw.rows.slice(1)},
 {...raw,rows:[...raw.rows.slice(1),raw.rows[1]]},{...raw,rows:[{...raw.rows[0],employee_id:"other"},...raw.rows.slice(1)]},
 {...raw,rows:[{...raw.rows[0],net_minutes:1441},...raw.rows.slice(1)]}])
 assert.equal(decode(s,snapshot,week,{}).state,"unavailable");
});

test("manager capacity rejects numeric minutes for historical or suspended roster entries",()=>{
 const historical={...snapshot,roster:[{employeeId:actor,assignable:false}]};
 assert.equal(decode(raw,historical,week,{}).state,"unavailable");
 const unknown={...raw,rows:raw.rows.map(r=>({...r,net_minutes:null}))};
 assert.equal(decode(unknown,historical,week,{}).state,"ready");
 // Employee self roster is intentionally non-assignable, not ineligible.
 assert.equal(decode({...raw,mode:"employee"},{...historical,scope:{...snapshot.scope,mode:"employee"}},week,{}).state,"ready");
});
