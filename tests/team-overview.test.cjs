// DATA-07: team OT / upcoming leave on /time-leave are bounded by Thai dates, not row counts.
// Synthetic data only, no network.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Intl,Date,Math,Number,String});return exports;}
const T=load("lib/team-overview.ts");

test("Thai month window, including 06:00 on the 1st (still the previous day in UTC)",()=>{
  const now=new Date("2026-12-31T23:00:00Z"); // 2027-01-01 06:00 Asia/Bangkok
  assert.equal(now.toISOString().slice(0,10),"2026-12-31");
  assert.equal(T.bangkokToday(now),"2027-01-01");
  assert.deepEqual({...T.monthRange(T.bangkokToday(now))},{start:"2027-01-01",end:"2027-01-31"});
  assert.deepEqual({...T.monthRange("2028-02-10")},{start:"2028-02-01",end:"2028-02-29"});
  assert.deepEqual({...T.monthRange("2026-11-30")},{start:"2026-11-01",end:"2026-11-30"});
});

test("month total equals the sum of approved OT in the month, whatever the row count",()=>{
  const range=T.monthRange("2026-12-25");
  const rows=[];
  for(let i=0;i<70;i++) rows.push({status:"approved",work_date:`2026-12-${String(1+(i%28)).padStart(2,"0")}`,amount:String(100+i)});
  rows.push({status:"approved",work_date:"2026-11-30",amount:999}); // last month: excluded
  rows.push({status:"pending",work_date:"2026-12-10",amount:999});  // not approved: excluded
  const m=T.otMonthTotals(rows,range);
  assert.equal(m.count,70);
  assert.equal(m.total,Array.from({length:70},(_,i)=>100+i).reduce((a,b)=>a+b,0));
});

test("addDays crosses month and year boundaries",()=>{
  assert.equal(T.addDays("2026-12-25",365),"2027-12-25");
  assert.equal(T.addDays("2027-02-28",1),"2027-03-01");
});

test("queries are not cut by a row limit",()=>{
  const ot=fs.readFileSync("components/leave/TeamOTOverview.tsx","utf8");
  assert.doesNotMatch(ot,/limit\(60\)/);
  const pendingQ=ot.match(/\.eq\("status", "pending"\)[^\n]*/)[0];
  assert.doesNotMatch(pendingQ,/limit\(/,"pending OT must load every row");
  assert.match(ot,/\.gte\("work_date", range\.start\)/);
  assert.match(ot,/\.lte\("work_date", range\.end\)/);
  assert.doesNotMatch(ot,/toISOString\(\)\.slice\(0, 7\)/,"month must come from Thai time");
  const page=fs.readFileSync("app/(app)/time-leave/page.tsx","utf8");
  const team=page.slice(page.indexOf("async function loadTeamLeaves"),page.indexOf("return { teamLeaves, onLeaveToday }",page.indexOf("async function loadTeamLeaves")));
  assert.ok(team.length>0);
  assert.doesNotMatch(team,/\.limit\(/);
  assert.match(team,/bangkokToday\(\)/);
  assert.match(team,/\.lte\("start_date", addDays\(today, UPCOMING_LEAVE_WINDOW_DAYS\)\)/);
});
