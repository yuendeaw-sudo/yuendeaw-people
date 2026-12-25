// DATA-09: "today / this month / this year" follow Asia/Bangkok on every listed page.
// Simulates 06:00 on the 1st of the month in Thailand (still the previous day in UTC). No network.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,DateImpl=Date){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require,Intl,Date:DateImpl,Math,Number,String});return exports;}
function frozen(iso){const t=Date.parse(iso);return class extends Date{constructor(...a){super(...(a.length?a:[t]));}static now(){return t;}};}
const AT_0600_DEC1="2026-11-30T23:00:00Z"; // 2026-12-01 06:00 Asia/Bangkok
const AT_0600_JAN1="2026-12-31T23:00:00Z"; // 2027-01-01 06:00 Asia/Bangkok

test("06:00 Thai time on the 1st is the 1st, not the previous day",()=>{
  const U=load("lib/utils.ts");
  const dec=new Date(AT_0600_DEC1),jan=new Date(AT_0600_JAN1);
  assert.equal(dec.toISOString().slice(0,10),"2026-11-30"); // what the old code used
  assert.equal(U.todayBangkok(dec),"2026-12-01");
  assert.deepEqual({...U.bangkokYearMonth(dec)},{year:2026,month:12});
  assert.equal(U.todayBangkok(jan),"2027-01-01");
  assert.deepEqual({...U.bangkokYearMonth(jan)},{year:2027,month:1});
  assert.equal(U.hourBangkok(dec),6);
});

test("default clock (no argument) also uses Thai time",()=>{
  const U=load("lib/utils.ts",frozen(AT_0600_JAN1));
  assert.equal(U.todayBangkok(),"2027-01-01");
  assert.deepEqual({...U.bangkokYearMonth()},{year:2027,month:1});
  assert.equal(U.tenureLabel("2026-12-01"),"1 เดือน"); // UTC would still say 0
  assert.equal(U.tenureLabel("2024-01-01"),"3 ปี 0 เดือน");
});

test("day and month helpers",()=>{
  const U=load("lib/utils.ts");
  assert.equal(U.addDaysYmd("2026-12-28",7),"2027-01-04");
  assert.equal(U.addDaysYmd("2028-02-28",1),"2028-02-29");
  assert.equal(U.fullMonthsBetween("2026-11-15","2026-12-14"),0);
  assert.equal(U.fullMonthsBetween("2026-11-15","2026-12-15"),1);
  assert.equal(U.fullMonthsBetween("2027-01-01","2026-12-31"),0);
});

const FILES=[
  "app/(app)/dashboard/page.tsx","app/(app)/time-leave/page.tsx","app/(app)/my-interns/page.tsx",
  "app/(app)/people/[id]/page.tsx","app/(app)/profile/page.tsx","app/(app)/subscriptions/page.tsx",
  "app/(app)/payroll/page.tsx","lib/payroll.ts","components/leave/OvertimeCard.tsx","components/leave/WorkArrangement.tsx",
  "app/api/intern/log/route.ts","app/api/intern/evaluate/route.ts",
  // SNOW review (seq 448): component inside /subscriptions, plus 4 date defaults outside the card
  "components/subscriptions/RenewControls.tsx",
  "app/api/employee/status/route.ts","app/api/comp/route.ts","app/api/applications/[id]/convert/route.ts",
  "components/people/EmployeeForm.tsx",
];
test("no UTC 'today' left in the listed pages",()=>{
  const bad=[/new Date\(\)\.toISOString\(\)\.slice/,/Date\.now\(\)[^;\n]*toISOString/,/new Date\(\)\.getFullYear\(\)/,/now\.getFullYear\(\)/,/now\.getMonth\(\)/,/now\.getDate\(\)/];
  for(const f of FILES){
    const src=fs.readFileSync(f,"utf8");
    for(const re of bad) assert.doesNotMatch(src,re,`${f} still uses ${re}`);
  }
});
