// Set A (A1–A5) + DATA-11: approval screens. Synthetic data only, no network.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path){const exports={};const errors=[];vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,console:{error:(...a)=>errors.push(a)},require});exports.__errors=errors;return exports;}
const lib=load("lib/leave-approval.ts");
const {visiblePendingLeave,showsApprovalBox,decisionSaved,decisionErrorMessage,decideLeaveRequest,DECISION_ERROR,NETWORK_ERROR}=lib;
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const STAFF=id(1),LEAD=id(2),HR=id(3),OWNER=id(4),OTHER=id(5);
const rows=[
  {id:"own-staff",employee_id:STAFF,employees:{manager_id:LEAD}},
  {id:"own-lead",employee_id:LEAD,employees:{manager_id:OWNER}},
  {id:"report-of-lead",employee_id:OTHER,employees:{manager_id:LEAD}},
  {id:"own-hr",employee_id:HR,employees:{manager_id:OWNER}},
  {id:"own-owner",employee_id:OWNER,employees:{manager_id:null}},
  {id:"unreadable",employee_id:id(9),employees:null},
];
const ids=list=>list.map(r=>r.id);

test("A1: plain employee (time_leave:view only) sees no approval box and no rows",()=>{
  const viewer={employeeId:STAFF,decideAll:false};
  assert.equal(showsApprovalBox(viewer,false),false);
  assert.deepEqual(ids(visiblePendingLeave(rows,viewer)),[]);
});
test("A1: own request is never decidable, even for owner / HR",()=>{
  assert.deepEqual(ids(visiblePendingLeave(rows,{employeeId:OWNER,decideAll:true})),["own-staff","own-lead","report-of-lead","own-hr"]);
  assert.deepEqual(ids(visiblePendingLeave(rows,{employeeId:HR,decideAll:true})),["own-staff","own-lead","report-of-lead","own-owner"]);
  assert.deepEqual(ids(visiblePendingLeave(rows,{employeeId:null,decideAll:true})).length,5);
});
test("A1: manager without approve/edit sees only direct reports, not self",()=>{
  const viewer={employeeId:LEAD,decideAll:false};
  assert.equal(showsApprovalBox(viewer,true),true);
  assert.deepEqual(ids(visiblePendingLeave(rows,viewer)),["own-staff","report-of-lead"]);
  assert.equal(showsApprovalBox({employeeId:null,decideAll:false},true),false);
});

test("decisionSaved needs no error AND the new status on every returned row",()=>{
  assert.equal(decisionSaved({data:[{status:"approved"}],error:null},"approved"),true);
  assert.equal(decisionSaved({data:[],error:null},"approved"),false,"RLS matched 0 rows");
  assert.equal(decisionSaved({data:null,error:null},"approved"),false);
  assert.equal(decisionSaved({data:[{status:"pending"}],error:null},"approved"),false,"status unchanged");
  assert.equal(decisionSaved({data:[{status:"approved"}],error:{message:"x"}},"approved"),false);
});
test("error messages are Thai only, network vs permission",()=>{
  for(const e of [new TypeError("Failed to fetch"),{message:"TypeError: NetworkError when attempting to fetch resource."},{message:"Load failed"},"fetch failed"])assert.equal(decisionErrorMessage(e),NETWORK_ERROR);
  for(const e of [{message:"new row violates row-level security policy",code:"42501"},{message:"leave_requests: you cannot decide your own request"},null,undefined])assert.equal(decisionErrorMessage(e),DECISION_ERROR);
  assert.match(DECISION_ERROR,/^บันทึกไม่สำเร็จ/);assert.match(NETWORK_ERROR,/^เชื่อมต่อไม่ได้/);
  assert.doesNotMatch(DECISION_ERROR+NETWORK_ERROR,/[A-Za-z]/);
});

function fakeClient(outcome){
  const calls=[];
  const chain={update(p){calls.push(["update",p]);return chain;},eq(c,v){calls.push(["eq",c,v]);return chain;},select(c){calls.push(["select",c]);return typeof outcome==="function"?outcome():Promise.resolve(outcome);}};
  return {calls,client:{auth:{getUser:async()=>({data:{user:{id:"approver"}}})},from:t=>{calls.push(["from",t]);return chain;}}};
}
const req={id:"leave-1",employee_id:STAFF,leave_types:{name:"ลาป่วย"},start_date:"2026-12-25"};

test("A2: refused by database (0024 guard) → Thai error, NO notification",async()=>{
  const sent=[];const {client}=fakeClient({data:null,error:{message:"leave_requests: approvers cannot decide their own request",code:"42501"}});
  assert.equal(await decideLeaveRequest(client,req,"approved",async(...a)=>{sent.push(a);}),DECISION_ERROR);
  assert.equal(sent.length,0);
});
test("A2: RLS matched 0 rows → Thai error, NO notification",async()=>{
  const sent=[];const {client}=fakeClient({data:[],error:null});
  assert.equal(await decideLeaveRequest(client,req,"rejected",async(...a)=>{sent.push(a);}),DECISION_ERROR);
  assert.equal(sent.length,0);
});
test("A2: offline → network message, NO notification",async()=>{
  const sent=[];
  const {client:c1}=fakeClient(()=>Promise.reject(new TypeError("Failed to fetch")));
  assert.equal(await decideLeaveRequest(c1,req,"approved",async(...a)=>{sent.push(a);}),NETWORK_ERROR);
  const {client:c2}=fakeClient({data:null,error:{message:"TypeError: Failed to fetch"}});
  assert.equal(await decideLeaveRequest(c2,req,"approved",async(...a)=>{sent.push(a);}),NETWORK_ERROR);
  assert.equal(sent.length,0);
});
test("A2: saved → exactly one notification to the requester",async()=>{
  const sent=[];const {client,calls}=fakeClient({data:[{id:"leave-1",status:"approved"}],error:null});
  assert.equal(await decideLeaveRequest(client,req,"approved",async(...a)=>{sent.push(a);}),null);
  assert.equal(sent.length,1);assert.equal(sent[0][0],STAFF);assert.equal(sent[0][1].title,"อนุมัติการลาแล้ว ✅");
  assert.deepEqual(calls.find(c=>c[0]==="select"),["select","id, status"]);
  assert.equal(calls.find(c=>c[0]==="update")[1].decided_by,"approver");
});

const src=p=>fs.readFileSync(p,"utf8");
test("A1: page no longer opens the box with time_leave:view",()=>{
  // set B moved the A1 loader into lib/pending-decisions.ts (shared with /dashboard)
  const page=src("app/(app)/time-leave/page.tsx")+src("lib/pending-decisions.ts");
  assert.doesNotMatch(page,/can\(ctx, "time_leave", "view"\)/);
  assert.match(page,/visiblePendingLeave\(/);
  assert.match(page,/manager_id\)"/);
  assert.match(page,/can\(ctx, "time_leave", "edit"\)/);
});
test("A2/A3/DATA-11: every approval component checks the result and shows role=alert",()=>{
  const row=src("components/leave/ApprovalRow.tsx");
  assert.match(row,/decideLeaveRequest\(/);assert.doesNotMatch(row,/notifyEmployee\(/,"notify only inside decideLeaveRequest");
  const ot=src("components/leave/OTApprovalRow.tsx");
  assert.doesNotMatch(ot,/r\.text\(\)/);assert.match(ot,/catch \(e\)/);assert.match(ot,/decisionErrorMessage/);
  for(const p of ["components/leave/ConfirmLeaveRow.tsx","components/rewards/BonusActions.tsx"]){const s=src(p);assert.match(s,/decisionSaved\(result/,p);assert.match(s,/\.select\("id, status"\)/,p);}
  for(const p of ["components/leave/ApprovalRow.tsx","components/leave/OTApprovalRow.tsx","components/leave/ConfirmLeaveRow.tsx","components/rewards/BonusActions.tsx"])assert.match(src(p),/role="alert"/,p);
});
test("A4/A5: shared buttons, reject asks first, 44px on mobile",()=>{
  const b=src("components/leave/DecisionButtons.tsx");
  assert.match(b,/min-h-\[44px\]/);assert.match(b,/sm:min-h-\[36px\]/);assert.match(b,/flex-1/);assert.match(b,/gap-2/);
  assert.match(b,/ไม่อนุมัติคำขอของ \{name\}\?/);assert.match(b,/ยืนยันไม่อนุมัติ/);assert.match(b,/ยกเลิก/);
  assert.match(b,/cancelRef\.current\?\.focus\(\)/);assert.match(b,/e\.key === "Escape"/);
  assert.match(b,/REJECT_CLASS = `\$\{DECISION_BTN\} bg-rose-soft text-rose`/);assert.match(b,/APPROVE_CLASS = `\$\{DECISION_BTN\} bg-mint text-white`/);
  for(const p of ["components/leave/ApprovalRow.tsx","components/leave/OTApprovalRow.tsx"]){const s=src(p);assert.match(s,/<DecisionButtons/,p);assert.doesNotMatch(s,/text-xs px-3 py-1\.5/,p);}
  assert.doesNotMatch(src("components/leave/OTApprovalRow.tsx"),/btn-outline/);
  assert.match(src("components/leave/ConfirmLeaveRow.tsx"),/APPROVE_CLASS/);
});
