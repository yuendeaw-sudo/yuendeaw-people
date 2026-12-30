// DATA-05: one leave-balance calculation for the dashboard, /time-leave and the request guard.
// Synthetic data only, no network.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Intl,Date,Math,Number});return exports;}
const L=load("lib/leave.ts");
const TODAY="2026-12-25";
const pol=(type,et,days,rules)=>({annual_quota_days:days,rules:rules??{},leave_types:{key:type},employment_types:et?{key:et}:null});
const req=(type,status,days,start)=>({total_days:days,status,start_date:start,leave_types:{key:type}});
// Generic (all employment types) rows come first, the type-specific row later: the old guard
// took the first match (generic), the old display took the specific row. Now both take specific.
const policies=[
  pol("annual",null,6,{tiers:[{years:1,days:6},{years:3,days:8}]}),
  pol("personal",null,3),
  pol("sick",null,30),
  pol("personal","part_time",5),
  pol("annual","full_time",6,{tiers:[{years:1,days:6}]}),
];

test("guard and balance use the same number (available === limits.left)",async()=>{
  const requests=[req("personal","approved",1,"2026-03-02"),req("personal","pending",1,"2026-12-29"),req("annual","approved",2,"2026-12-30")];
  const s=L.summarizeLeave({policies,requests,startDate:"2022-01-10",employmentTypeKey:"full_time",today:TODAY});
  const lim=L.limitsFromSummary(s);
  assert.equal(lim.annual.left,s.annual.available);
  assert.equal(lim.personal.left,s.personal.available);
  assert.equal(s.personal.available,1); // 3 − 1 approved − 1 pending
  assert.equal(s.annual.entitled,6);    // full_time row wins over the generic 8-day tier
  assert.equal(s.annual.planned,2);
  assert.equal(s.annual.available,4);
  const hy=L.summarizeLeave({policies,requests,startDate:"2022-01-10",employmentTypeKey:"hybrid",today:TODAY});
  assert.equal(hy.annual.entitled,8);   // no hybrid row: generic tiers, 4 years
  // computeLeaveLimits (the guard) loads through the same function
  const fake=fakeClient(policies,requests);
  const g=await L.computeLeaveLimits(fake,"emp-1","2022-01-10","full_time");
  assert.equal(typeof g.personal.left,"number");
});

test("type-specific policy wins over the generic row for both screens",()=>{
  const s=L.summarizeLeave({policies,requests:[],startDate:"2025-01-01",employmentTypeKey:"part_time",today:TODAY});
  assert.equal(s.personal.entitled,5);
  assert.equal(L.limitsFromSummary(s).personal.entitled,5);
  assert.equal(L.pickLeavePolicy(policies,"personal","part_time").annual_quota_days,5);
});

test("generic policy (all employment types) applies when no specific row; full_time is the last fallback",()=>{
  assert.equal(L.pickLeavePolicy(policies,"personal","hybrid").employment_types,null);
  const onlyFT=[pol("personal","full_time",4)];
  assert.equal(L.pickLeavePolicy(onlyFT,"personal","intern").annual_quota_days,4);
  assert.equal(L.pickLeavePolicy([],"personal","intern"),null);
  const s=L.summarizeLeave({policies:[],requests:[],startDate:"2020-01-01",today:TODAY});
  assert.equal(s.personal.entitled,3); assert.equal(s.sick.cap,30); assert.equal(s.annual.entitled,6);
});

test("HR-keyed special leave waiting for the employee holds quota",()=>{
  const requests=[req("personal","awaiting_confirm",2,"2026-11-03")];
  const s=L.summarizeLeave({policies,requests,startDate:"2020-01-01",today:TODAY});
  assert.equal(s.personal.awaitingConfirm,2);
  assert.equal(s.personal.available,1);
  assert.equal(L.limitsFromSummary(s).personal.left,1);
});

test("rejected, cancelled and other-year requests are ignored; never below 0",()=>{
  const requests=[req("personal","rejected",3,"2026-02-02"),req("personal","cancelled",3,"2026-02-03"),req("personal","approved",3,"2025-12-31"),req("personal","approved",9,"2026-01-05")];
  const s=L.summarizeLeave({policies,requests,startDate:"2020-01-01",today:TODAY});
  assert.equal(s.personal.used,9);
  assert.equal(s.personal.available,0);
});

test("annual leave locked before 1 year, unlocks on the anniversary (Thai date)",()=>{
  const locked=L.summarizeLeave({policies,requests:[],startDate:"2026-01-26",today:TODAY});
  assert.equal(locked.annual.locked,true); assert.equal(locked.months,10); assert.equal(locked.annual.monthsToUnlock,2); assert.equal(locked.annual.entitled,0);
  const open=L.summarizeLeave({policies,requests:[],startDate:"2025-12-25",today:TODAY});
  assert.equal(open.annual.locked,false); assert.equal(open.annual.entitled,6);
});

test("today and year come from Thai time, not UTC",()=>{
  // 2026-12-31 23:30 UTC = 2027-01-01 06:30 in Bangkok
  assert.equal(L.bangkokToday(new Date("2026-12-31T23:30:00Z")),"2027-01-01");
  const s=L.summarizeLeave({policies,requests:[req("personal","approved",1,"2026-12-30")],startDate:"2020-01-01",today:"2027-01-01"});
  assert.equal(s.year,2027); assert.equal(s.personal.used,0);
  assert.equal(L.tenureMonths("2026-01-01","2027-01-01"),12);
  assert.equal(L.tenureMonths("2026-01-02","2027-01-01"),11);
  assert.equal(L.tenureMonths(null,"2027-01-01"),0);
});

test("no screen reads leave_balances any more",()=>{
  for(const f of ["app/(app)/dashboard/page.tsx","components/leave/LeaveBalances.tsx","lib/leave.ts","app/(app)/time-leave/page.tsx"]){
    const src=fs.readFileSync(f,"utf8").split("\n").filter(l=>!l.trim().startsWith("//")).join("\n");
    assert.ok(!/from\("leave_balances"\)/.test(src),f);
  }
  assert.match(fs.readFileSync("app/(app)/dashboard/page.tsx","utf8"),/loadLeaveSummary/);
  assert.match(fs.readFileSync("components/leave/LeaveBalances.tsx","utf8"),/loadLeaveSummary/);
});

test("guard gets null, not the full quota, when the leave load fails (SNOW seq 448)",async()=>{
  const failing=(which)=>({from:(t)=>{const err=t===which?{message:"boom"}:null;const rows=t==="leave_policies"?policies:[];const b={select:()=>b,order:()=>b,eq:()=>b,in:()=>b,gte:()=>b,lte:()=>b,then:(r)=>r({data:err?null:rows,error:err})};return b;}});
  assert.equal(await L.computeLeaveLimits(failing("leave_requests"),"emp-1","2022-01-10","full_time"),null);
  assert.equal(await L.computeLeaveLimits(failing("leave_policies"),"emp-1","2022-01-10","full_time"),null);
  const ok=await L.computeLeaveLimits(fakeClient(policies,[]),"emp-1","2022-01-10","full_time");
  assert.equal(ok.personal.left,3);
  // the page passes the failure on and the form says it could not check remaining days
  const page=fs.readFileSync("app/(app)/time-leave/page.tsx","utf8");
  assert.match(page,/limitsError: limits === null/);
  assert.match(page,/limitsError=\{limitsError\}/);
  const form=fs.readFileSync("components/leave/LeaveRequestForm.tsx","utf8");
  assert.match(form,/const quotaUnknown = limitsError && \(selKey === "annual" \|\| selKey === "personal"\)/);
  assert.match(form,/โหลดสิทธิ์วันลาไม่สำเร็จ/);
});

function fakeClient(policies,requests){
  const q=(rows)=>{const b={select:()=>b,order:()=>b,eq:()=>b,in:()=>b,gte:()=>b,lte:()=>b,then:(r)=>r({data:rows,error:null})};return b;};
  return {from:(t)=>q(t==="leave_policies"?policies:requests)};
}
