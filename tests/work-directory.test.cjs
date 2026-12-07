const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
const exportsObj={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/work-directory.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObj});
const {decodeWorkDirectory:decode,selectWorkProject:select}=exportsObj;
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const a=id(1),p={id:id(2),name:"Fixture",mode:"manager"},q={id:id(3),name:"Fixture 2",mode:"employee"},raw={complete:true,actorId:a,projects:[p,q]};
test("directory preserves per-project mode and defaults only when unspecified",()=>{const d=decode(raw,a);assert.equal(d.state,"ready");assert.equal(select(d,undefined).id,p.id);assert.equal(select(d,q.id).mode,"employee");});
test("invalid explicit selection never falls back",()=>{const d=decode(raw,a);for(const x of ["",id(9),[p.id],null])assert.equal(select(d,x),null);});
test("directory fails closed for wrong actor or malformed rows",()=>{for(const x of [{...raw,actorId:id(8)},{...raw,complete:false},{...raw,projects:[p,p]},{...raw,projects:[{...p,mode:"owner"}]},{...raw,projects:[{...p,name:" "}]}])assert.equal(decode(x,a).state,"unavailable");});
test("valid empty directory differs from unavailable and limit is enforced",()=>{const d=decode({...raw,projects:[]},a);assert.equal(d.state,"ready");assert.equal(select(d,undefined),null);assert.equal(decode({...raw,projects:Array(2001).fill(p)},a).state,"unavailable");});

const ownerExports={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/work-owner-roles.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:ownerExports});
test("owner roster is bound to actor/project, strips extra fields and rejects duplicates or invalid rows",()=>{
 const row={employeeId:id(4),label:"Fixture",role:"member",active:true,private:"never serialize"};
 const r={complete:true,actorId:a,projectId:p.id,rows:[row]};
 const d=ownerExports.decodeOwnerRoster(r,a,p.id);
 assert.equal(d.rows[0].private,undefined);
 for(const bad of [{...r,actorId:id(8)},{...r,projectId:q.id},{...r,rows:[row,row]},{...r,rows:[{...row,role:"owner"}]},{...r,rows:[{...row,role:null,active:false}]}])assert.equal(ownerExports.decodeOwnerRoster(bad,a,p.id),null);
});
test("owner role form allows only real changes and suspended PM downgrade",()=>{
 const row={employeeId:id(4),label:"Fixture",role:"pm",active:false};
 assert.equal(ownerExports.canChangeProjectRole(row,"member"),true);
 assert.equal(ownerExports.canChangeProjectRole(row,"pm"),false);
 assert.equal(ownerExports.canChangeProjectRole({...row,role:"member"},"pm"),false);
 assert.equal(ownerExports.canChangeProjectRole({...row,role:null,active:true},"pm"),true);
});

test("enrollment roster is actor-bound, minimal and fails closed",()=>{
 const row={employeeId:id(4),label:"Fixture",private:"never serialize"};
 const r={complete:true,actorId:a,rows:[row]};
 const d=ownerExports.decodeEnrollmentRoster(r,a);
 assert.equal(d.rows[0].private,undefined);
 assert.equal(d.rows[0].employeeId,row.employeeId);
 assert.equal(ownerExports.decodeEnrollmentRoster({...r,rows:[]},a).rows.length,0);
 for(const bad of [null,{...r,actorId:id(8)},{...r,complete:false},{...r,rows:[row,row]},{...r,rows:[{...row,employeeId:"bad"}]},{...r,rows:[{...row,label:" "}]},{...r,rows:Array(2001).fill(row)}])assert.equal(ownerExports.decodeEnrollmentRoster(bad,a),null);
});

test("schedule week and minute validation keeps explicit zero distinct from unknown",()=>{
 const expected=[480,0,null,240,null,null,null];
 assert.equal(ownerExports.validScheduleWeek("2027-02-01"),true);
 for(const bad of ["2027-02-02","2027-02-30","9998-12-28",null])assert.equal(ownerExports.validScheduleWeek(bad),false);
 assert.equal(JSON.stringify(ownerExports.parseScheduleFields(["480","0","","240","","",""])),JSON.stringify(expected));
 for(const bad of [[480,0,null,240,null,null,1441],[480,0,null,240,null,null,"0"],new Array(7),[null]])assert.equal(ownerExports.normalizeScheduleMinutes(bad),null);
 assert.equal(ownerExports.parseScheduleFields(["480","0","","240","","","1e2"]),null);
});
test("owner schedule read is bound to actor, target and week and strips extra data",()=>{
 const employeeId=id(4),weekStart="2027-02-01",minutes=[480,0,null,240,null,null,null],r={complete:true,actorId:a,employeeId,weekStart,minutes,private:"discard"};
 const d=ownerExports.decodeOwnerWeekSchedule(r,a,employeeId,weekStart);
 assert.equal(d.private,undefined);assert.equal(JSON.stringify(d.minutes),JSON.stringify(minutes));
 for(const bad of [{...r,actorId:id(8)},{...r,employeeId:id(9)},{...r,weekStart:"2027-02-08"},{...r,complete:false},{...r,minutes:[0]}])assert.equal(ownerExports.decodeOwnerWeekSchedule(bad,a,employeeId,weekStart),null);
});

test("schedule editor accepts only matching valid snapshots and exact submitted write readback",()=>{
 const employeeId=id(4),weekStart="2027-02-01",minutes=[480,0,null,240,null,null,null];
 const raw={actorId:a,employeeId,weekStart,minutes,private:"discard"};
 const accept=(v,desired)=>ownerExports.acceptOwnerScheduleSnapshot(v,a,employeeId,weekStart,desired);
 assert.equal(JSON.stringify(accept(raw).minutes),JSON.stringify(minutes));
 assert.equal(accept(raw,minutes).private,undefined);
 for(const bad of [null,{...raw,actorId:id(8)},{...raw,employeeId:id(9)},{...raw,weekStart:"2027-02-08"},{...raw,minutes:[0]},{...raw,minutes:[480,0,null,240,null,null,1441]},{...raw,minutes:[480,null,null,240,null,null,null]}]){
  assert.equal(accept(bad,minutes),null);
 }
 assert.equal(accept(raw,[480,null,null,240,null,null,null]),null);
 assert.equal(accept(raw,[0]),null);
 assert.equal(accept({...raw,minutes:[0]},undefined),null);
});

test("owner role write confirms only the scoped target and desired role",()=>{
 const row={employeeId:id(4),label:"Fixture",role:"pm",active:true};
 const roster={actorId:a,projectId:p.id,rows:[row]};
 const result={ok:true,roster};
 const confirm=v=>ownerExports.confirmOwnerRoleWrite(v,a,p.id,row.employeeId,"pm");
 assert.equal(confirm(result),true);
 for(const bad of [null,{...result,ok:false},{...result,ok:"true"},{...result,roster:null},{...result,roster:{...roster,actorId:id(8)}},{...result,roster:{...roster,projectId:q.id}},{...result,roster:{...roster,rows:[]}},{...result,roster:{...roster,rows:[row,row]}},{...result,roster:{...roster,rows:[{...row,role:"member"}]}}])assert.equal(confirm(bad),false);
 assert.equal(ownerExports.confirmOwnerRoleWrite({ok:true,roster:{...roster,rows:[{...row,role:"member",active:false}]}},a,p.id,row.employeeId,"member"),true);
});
test("project creation accepts only explicit success with the submitted idempotency key",()=>{
 const key=id(7),confirm=v=>ownerExports.confirmOwnerProjectWrite(v,key);
 assert.equal(confirm({ok:true,projectId:key}),true);
 for(const bad of [null,{ok:false,projectId:key},{ok:"true",projectId:key},{ok:true,projectId:p.id},{ok:true,projectId:"javascript:bad"},{ok:true,projectId:null}])assert.equal(confirm(bad),false);
 assert.equal(ownerExports.confirmOwnerProjectWrite({ok:true,projectId:"bad"},"bad"),false);
});
