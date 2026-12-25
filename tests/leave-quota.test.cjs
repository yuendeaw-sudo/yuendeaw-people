// DATA-18: the forms count leave days like the database guard (0031) and show its Thai message.
// Synthetic data only, no network. The SQL side runs in tests/leave-quota/run.sh (throwaway Postgres).
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Intl,Date,Math,Number});return exports;}
const L=load("lib/leave.ts");
const E=load("lib/friendly-error.ts");
const read=(p)=>fs.readFileSync(p,"utf8");

// 2027-01-01 is a Friday
test("working days only: Fri → Mon = 2 (owner decision 3)",()=>{
  assert.equal(L.countLeaveDays("2027-01-08","2027-01-11"),2);
  assert.equal(L.countLeaveDays("2027-01-11","2027-01-15"),5);  // Mon–Fri
  assert.equal(L.countLeaveDays("2027-01-04","2027-01-17"),10); // two full weeks
  assert.equal(L.countLeaveDays("2027-01-08"),1);
  assert.equal(L.countLeaveDays("2027-01-08",""),1);
});
test("weekend-only and bad ranges count 0, half day is 0.5 on a weekday",()=>{
  assert.equal(L.countLeaveDays("2027-01-02","2027-01-03"),0);
  assert.equal(L.countLeaveDays("2027-01-11","2027-01-08"),0);
  assert.equal(L.countLeaveDays("nope","2027-01-08"),0);
  assert.equal(L.countLeaveDays("2027-01-08","2027-01-11",true),0.5); // half day ignores the end date
  assert.equal(L.countLeaveDays("2027-01-02","2027-01-02",true),0);
});
test("same rule as the SQL guard (leave_working_days: isodow < 6)",()=>{
  const sql=read("supabase/migrations/0031_leave_quota_guard.sql");
  assert.match(sql,/extract\(isodow from d\) < 6/);
  assert.match(sql,/new\.total_days := public\.leave_working_days\(new\.start_date, new\.end_date\)/);
  assert.match(sql,/new\.total_days := 0\.5/);
  // holding statuses match lib/leave.ts (decision 5)
  assert.deepEqual([...L.LEAVE_HOLDING_STATUSES],["approved","pending","awaiting_confirm"]);
  assert.match(sql,/r\.status in \('approved', 'pending', 'awaiting_confirm'\)/);
  // HR for someone else and status changes are not quota-checked (decisions 2 and 4)
  assert.match(sql,/new\.employee_id is distinct from _me then\s+return new;/);
  assert.match(sql,/if new\.status <> 'pending' then\s+return new;/);
  assert.match(sql,/revoke execute on function public\.guard_leave_quota\(\) from public, anon, authenticated;/);
  assert.doesNotMatch(sql,/create policy|alter policy|grant (insert|update|delete|select)/i);
});
test("the guard's Thai message reaches the user without the tag",()=>{
  const err={code:"P0001",message:"leave_quota: วันลาพักร้อนคงเหลือไม่พอ เหลือ 0 วัน (ขอ 1 วัน)"};
  assert.equal(E.friendlyError(err,"ส่งคำขอลาไม่สำเร็จ"),"วันลาพักร้อนคงเหลือไม่พอ เหลือ 0 วัน (ขอ 1 วัน)");
  assert.equal(E.friendlyError({message:"leave_quota: ลาครึ่งวันเลือกได้วันเดียว"},"x"),"ลาครึ่งวันเลือกได้วันเดียว");
  assert.equal(E.friendlyError({message:"some English error"},"fallback"),"fallback");
});
test("both forms use the shared counter, half day sends one date",()=>{
  for(const f of ["components/leave/LeaveRequestForm.tsx","components/leave/SpecialLeaveForm.tsx"]){
    const src=read(f);
    assert.doesNotMatch(src,/daysBetween/,f);
    assert.match(src,/countLeaveDays\(/,f);
  }
  const form=read("components/leave/LeaveRequestForm.tsx");
  assert.match(form,/const endDate = halfDay \? start : \(end \|\| start\);/);
  assert.match(form,/end_date: endDate,/);
  assert.match(form,/total_days: total,/);
  assert.match(form,/data-testid="leave-day-count"/);
  assert.match(form,/ไม่นับเสาร์และอาทิตย์/);
  // quota load failure no longer tells people to ask HR first: the database checks on submit
  assert.match(form,/ระบบจะตรวจวันคงเหลือให้ตอนกดส่ง/);
});
