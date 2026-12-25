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

// ---- PPL-37: negative days, one wording, the quota year
test("the guard refuses negative days on every write, before the server-side bypass",()=>{
  const sql=read("supabase/migrations/0031_leave_quota_guard.sql");
  const neg=sql.indexOf("new.total_days < 0"), bypass=sql.indexOf("_role = 'service_role' then");
  assert.ok(neg>0&&bypass>neg,"negative check comes before the service-role return");
  assert.match(sql,/raise exception 'leave_quota: จำนวนวันลาต้องไม่ติดลบ'/);
  assert.match(sql,/_year <> extract\(year from _today\)::int then 'ปี ' \|\| \(_year \+ 543\)::text/);
  const guard=read("tests/leave-quota/guard.sql");
  for(const want of ["HR cannot record negative days","HR cannot edit a request to negative days","service role cannot write negative days either","another year: the message names that year"])
    assert.ok(guard.includes(want),want);
});
test("the form says it like the database (L3) and both use one sentence",()=>{
  assert.equal(L.leaveQuotaMessage("personal",1,2),"วันลากิจคงเหลือไม่พอ เหลือ 1 วัน (ขอ 2 วัน)");
  assert.equal(L.leaveQuotaMessage("annual",-1,1),"วันลาพักร้อนคงเหลือไม่พอ เหลือ 0 วัน (ขอ 1 วัน)");
  const form=read("components/leave/LeaveRequestForm.tsx");
  assert.doesNotMatch(form,/— เหลือ|— ต้องอยู่กับเรา/);
  assert.match(form,/ยังไม่มีสิทธิ์ลาพักร้อน ต้องทำงานครบ 1 ปีก่อน \(อีก/);
  assert.match(form,/leaveQuotaMessage\(selKey, left, totalPre\)/);
});
test("leave form: end before start in red (L1), next step on quota errors (L4), 0 days amber (L5), other year note",()=>{
  const form=read("components/leave/LeaveRequestForm.tsx");
  assert.match(form,/min=\{start \|\| undefined\}/);
  assert.match(form,/data-state="end-before-start" className="text-sm text-rose">วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา/);
  assert.match(form,/\/คงเหลือไม่พอ\/\.test\(error\)[^\n]*ลดจำนวนวัน หรือเลือกลาประเภทอื่น/);
  assert.match(form,/data-state="no-working-day" className="rounded-xl bg-amber-soft/);
  assert.match(form,/data-testid="leave-quota-year"/);
  assert.match(form,/limits && !quotaYear &&/); // this year's balance is not used for another year
});
test("special leave: days must be more than 0, end not before start (SNOW seq 609 / L2)",()=>{
  const src=read("components/leave/SpecialLeaveForm.tsx");
  assert.match(src,/if \(!\(total > 0\)\) \{\s+setError\("จำนวนวันต้องมากกว่า 0"\);\s+return;/);
  assert.match(src,/if \(endBeforeStart\) \{\s+setError\("วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา"\);/);
  assert.match(src,/step="0\.5" min="0\.5"/);
  assert.match(src,/0 วันทำการ\) ถ้าต้องบันทึกจริงให้กรอกจำนวนวัน/);
  // the check runs before the insert
  assert.ok(src.indexOf("!(total > 0)")<src.indexOf('.from("leave_requests").insert('));
});
