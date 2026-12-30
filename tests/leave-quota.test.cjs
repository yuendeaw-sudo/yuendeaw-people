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

// ---- PPL-37 / PPL-43: 0 or negative days, one wording, the quota year
test("the guard refuses 0 or negative days on every write, before the server-side bypass (owner seq 672)",()=>{
  const sql=read("supabase/migrations/0031_leave_quota_guard.sql");
  const zero=sql.indexOf("new.total_days <= 0"), bypass=sql.indexOf("_role = 'service_role' then");
  assert.ok(zero>0&&bypass>zero,"0-day check comes before the service-role return");
  assert.doesNotMatch(sql,/new\.total_days < 0/);
  // only on insert or when the number changes: a status-only update of an old row still passes
  assert.match(sql,/\(tg_op = 'INSERT' or new\.total_days is distinct from old\.total_days\)\s+and new\.total_days <= 0/);
  assert.match(sql,/raise exception 'leave_quota: จำนวนวันต้องมากกว่า 0'/);
  assert.match(sql,/_year <> extract\(year from _today\)::int then 'ปี ' \|\| \(_year \+ 543\)::text/);
  const guard=read("tests/leave-quota/guard.sql");
  for(const want of ["own request with 0 days is refused","own half day (0.5) on a weekday still passes","HR cannot record negative days","HR cannot record 0 days","HR cannot edit a request to 0 days","HR can still record half a day (0.5)","service role cannot write negative days either","service role cannot write 0 days either","service role can write half a day (0.5)","an old 0-day row can still be approved (status only)","another year: the message names that year"])
    assert.ok(guard.includes(want),want);
  assert.doesNotMatch(guard,/ต้องไม่ติดลบ/);
});
test("the database 0-day sentence is the same as the special-leave form (PPL-43)",()=>{
  const sql=read("supabase/migrations/0031_leave_quota_guard.sql");
  const db=/raise exception 'leave_quota: ([^']+)'[^;]*\n?[^;]*;\s*\n\s*end if;\s*\n[\s\S]*?_role = 'service_role' then/.exec(sql);
  assert.ok(db,"0-day raise found");
  assert.equal(db[1],"จำนวนวันต้องมากกว่า 0");
  assert.ok(read("components/leave/SpecialLeaveForm.tsx").includes(`"${db[1]}"`));
});
test("the form says it like the database (L3) and both use one sentence",()=>{
  assert.equal(L.leaveQuotaMessage("personal",1,2),"วันลากิจคงเหลือไม่พอ เหลือ 1 วัน (ขอ 2 วัน)");
  assert.equal(L.leaveQuotaMessage("annual",-1,1),"วันลาพักร้อนคงเหลือไม่พอ เหลือ 0 วัน (ขอ 1 วัน)");
  const form=read("components/leave/LeaveRequestForm.tsx");
  assert.doesNotMatch(form,/— เหลือ|— ต้องอยู่กับเรา/);
  assert.match(form,/ยังไม่มีสิทธิ์ลาพักร้อน ต้องทำงานครบ 1 ปีก่อน \(อีก/);
  assert.match(form,/leaveQuotaMessage\(selKey, left, workingDays\)/);
});
test("leave form: end before start in red (L1), next step on quota errors (L4), 0 days amber (L5), other year note",()=>{
  const form=read("components/leave/LeaveRequestForm.tsx");
  assert.match(form,/min=\{start \|\| undefined\}/);
  assert.match(form,/id=\{`\$\{uid\}-range`\} data-testid="leave-day-count" data-state="end-before-start" className="mt-2 text-sm text-rose">วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา/);
  assert.match(form,/\/คงเหลือไม่พอ\/\.test\(error\)[^\n]*ลดจำนวนวัน หรือเลือกลาประเภทอื่น/);
  assert.match(form,/data-state="no-working-day" className=\{`rounded-xl bg-amber-soft/);
  assert.match(form,/data-testid="leave-quota-year"/);
  assert.match(form,/limits && !quotaYear &&/); // this year's balance is not used for another year
});
test("special leave: days must be more than 0, end not before start (SNOW seq 609 / L2)",()=>{
  const src=read("components/leave/SpecialLeaveForm.tsx");
  assert.match(src,/if \(!\(total > 0\)\) \{\s+setError\(daysProblem \?\? "จำนวนวันต้องมากกว่า 0"\);[^\n]*\s+setNudge\(\(n\) => n \+ 1\);\s+return;/);
  assert.match(src,/if \(endBeforeStart\) \{\s+setError\("วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา"\);/);
  assert.match(src,/step="0\.5" min="0\.5"/);
  assert.match(src,/0 วันทำการ\) ถ้าต้องบันทึกจริงให้กรอกจำนวนวัน/);
  // the check runs before the insert
  assert.ok(src.indexOf("!(total > 0)")<src.indexOf('.from("leave_requests").insert('));
});

// ---- PPL-43: RAINBOW S1 / S2 / S3
test("S1: editing any field clears the old error; a typed 0 or less is always flagged",()=>{
  const sp=read("components/leave/SpecialLeaveForm.tsx");
  assert.match(sp,/function set<K[^{]+\{\s+setF\(\(s\) => \(\{ \.\.\.s, \[k\]: v \}\)\);\s+setError\(null\);/);
  // the 0-day warning no longer waits for the dates to be valid
  assert.match(sp,/const daysProblem = f\.days && !\(Number\(f\.days\) > 0\)\s+\? "จำนวนวันต้องมากกว่า 0"/);
  const lf=read("components/leave/LeaveRequestForm.tsx");
  assert.match(lf,/function edit<T>\(setter: \(v: T\) => void\) \{\s+return \(v: T\) => \{ setError\(null\); setter\(v\); \};/);
  for(const s of ["setTypeId","setStart","setEnd","setHalfDay","setReason","setFile"])
    assert.ok(lf.includes(`edit(${s})(`),s);
  // no field still calls its setter straight from onChange
  assert.doesNotMatch(lf,/onChange=\{\(e\) => set(TypeId|Start|End|HalfDay|Reason)\(/);
});
test("S2: the end date is marked invalid with a red border, its message right under the date row",()=>{
  for(const [file,msgId] of [["components/leave/LeaveRequestForm.tsx","`${uid}-range`"],["components/leave/SpecialLeaveForm.tsx","`${uid}-range`"]]){
    const src=read(file);
    assert.match(src,/aria-invalid=\{endBeforeStart \? true : undefined\} aria-describedby=\{endBeforeStart \? `\$\{uid\}-range` : undefined\}/,file);
    // red also while the field has focus (.input:focus would turn it yellow otherwise)
    assert.match(src,/\{`input\$\{endBeforeStart \? " border-rose ring-1 ring-rose focus:border-rose focus:ring-rose\/30" : ""\}`\}/,file);
    assert.ok(src.includes(`id={${msgId}}`),file);
  }
  const lf=read("components/leave/LeaveRequestForm.tsx");
  // the red line comes before the half-day checkbox, not after it
  assert.ok(lf.indexOf('data-state="end-before-start"')<lf.indexOf("ลาครึ่งวัน (นับ 0.5 วัน)"));
});
// PPL-64 RAINBOW P2: the sentence is now drawn once (amber) and read out from the alert; behaviour in ppl-64-polish
test("S3: a weekend-only range uses one sentence for the submit check and the amber box",()=>{
  const lf=read("components/leave/LeaveRequestForm.tsx");
  assert.match(lf,/const NO_WORKING_DAY = "ช่วงที่เลือกไม่มีวันทำการ \(เสาร์และอาทิตย์ไม่ต้องยื่นลา\)";/);
  assert.match(lf,/if \(workingDays === 0\) \{\s+setError\(noWorkingDay\);/);
  assert.match(lf,/data-state="no-working-day"[\s\S]{0,350}\{noWorkingDay\}/);
  assert.doesNotMatch(lf,/ทั้งหมด ไม่ต้องยื่นลา"/);
  const sp=read("components/leave/SpecialLeaveForm.tsx");
  assert.match(sp,/setError\(daysProblem \?\? "จำนวนวันต้องมากกว่า 0"\)/);
  // and the database says it the same way when it refuses a weekend-only request
  const sql=read("supabase/migrations/0031_leave_quota_guard.sql");
  const weekend=[...sql.matchAll(/raise exception 'leave_quota: ([^']*เสาร์[^']*)'/g)].map((m)=>m[1]);
  assert.equal(weekend.length,2);
  for(const w of weekend) assert.equal(w,"ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)");
});
test("N1: closing either form clears the red box, so it is not there when the form opens again",()=>{
  for(const file of ["components/leave/LeaveRequestForm.tsx","components/leave/SpecialLeaveForm.tsx"]){
    const src=read(file);
    assert.match(src,/const close = \(\) => \{ setOpen\(false\); setError\(null\); \};/,file);
    // the backdrop/Escape and the X button both use it; nothing closes the modal without clearing
    assert.ok(src.includes("<Modal onClose={close}>"),file);
    assert.match(src,/<button type="button" onClick=\{close\} aria-label="ปิด"/,file);
    assert.doesNotMatch(src,/onClose=\{\(\) => setOpen\(false\)\}|onClick=\{\(\) => setOpen\(false\)\}/,file);
  }
});
test("N4: special leave live messages sit in a wrapper that is always on the page (like the staff form)",()=>{
  const sp=read("components/leave/SpecialLeaveForm.tsx");
  // the messages that come and go carry no aria-live themselves
  assert.doesNotMatch(sp,/data-testid="special-leave-range"[^>]*aria-live/);
  assert.doesNotMatch(sp,/data-testid="special-leave-days"[^>]*aria-live/);
  // each sits inside an always-rendered aria-live wrapper
  // PPL-59 #52 L1: the wrappers carry no class at all (empty:hidden would make them display:none while empty)
  assert.match(sp,/<div aria-live="polite" data-testid="special-live-range">\s+\{endBeforeStart && <p id=\{`\$\{uid\}-range`\} data-testid="special-leave-range"/);
  assert.match(sp,/<div aria-live="polite" data-testid="special-live-days">\s+\{daysProblem && \(\s+<div data-testid="special-leave-days"/);
  // the staff form keeps the same pattern
  const lf=read("components/leave/LeaveRequestForm.tsx");
  assert.equal((lf.match(/<div aria-live="polite" data-testid="leave-live-(range|count)">/g)||[]).length,2);
});
