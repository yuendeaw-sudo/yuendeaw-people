// Workroom P1-00: the web reads both status sets and writes only the set the database
// reports through work_schema_version(). Fake clients only: no database, no network.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createLoader}=require("./work-ui-load.cjs");
const load=createLoader();
const status=load("lib/work-status.ts");
const commands=load("lib/work-commands.ts");
const labels=load("lib/work-labels.ts");
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts");
const {buildWorkWorkspace:workspace}=load("lib/work-workspace.ts");
const same=(a,b,m)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b,m);

const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),other=id(2),project=id(3);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const task=(n,s,extra={})=>({id:id(100+n),project_id:project,title:"Fixture "+n,status:s,estimate_minutes:60,start_at:null,due_at:"2026-12-09T10:00:00Z",updated_at:now,created_by:actor,self_editable:false,...extra});
const raw=(tasks,mode="manager")=>({complete:true,actorId:actor,mode,projects:[{id:project,name:"Fixture project"}],tasks,
  memberIds:mode==="manager"?[actor,other]:[actor],
  roster:mode==="manager"?[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:other,label:"Fixture B",assignable:true}]:[{employee_id:actor,label:"Fixture A",assignable:false}],
  assignments:tasks.map(t=>({task_id:t.id,employee_id:mode==="manager"?other:actor,allocation_minutes:60})),days:[],reported:[]});
const build=(tasks,set,mode="manager")=>workspace(decode(raw(tasks,mode),project,actor,week,now),week,now,null,set);
const legacy=["backlog","ready","in_progress","review","revision","approved","done","blocked"];
const workroom=["backlog","todo","in_progress","waiting","review","changes_requested","done","cancelled"];
const shared=["backlog","in_progress","review","done"];

test("read: every value of both sets loads; unknown values and a bad is_blocked still fail closed",()=>{
  const all=[...new Set([...legacy,...workroom])];
  const w=build(all.map((s,i)=>task(i,s)),"legacy");
  assert.equal(w.state,"ready");
  same(w.model.tasks.map(t=>t.status),all);
  assert.equal(build([task(1,"unknown")],"legacy").state,"unavailable");
  assert.equal(build([task(1,"todo",{is_blocked:"yes"})],"workroom").state,"unavailable");
  assert.equal(build([task(1,"todo",{is_blocked:true})],"workroom").state,"ready");
});
test("read: blocked is the legacy status or the Workroom flag; cancelled counts as closed",()=>{
  const w=build([task(1,"blocked"),task(2,"todo",{is_blocked:true}),task(3,"in_progress"),task(4,"cancelled"),task(5,"done")],"workroom");
  same(w.model.tasks.map(t=>t.blocked),[true,true,false,false,false]);
  same(w.model.tasks.map(t=>t.overdue),[true,true,true,false,false]);
  // P1-01: cancelled is on no board column (listed behind "ดูงานที่ยกเลิก (n)").
  same(w.model.tasks.map(t=>labels.kanbanColumn(t.status)),["todo","todo","doing",null,"done"]);
  const board=load("lib/work-board.ts");
  assert.equal(board.teamCounts(w).blocked,2);
  for(const s of ["waiting","changes_requested"]) assert.equal(labels.kanbanColumn(s),"doing");
  assert.equal(labels.statusLabel("todo"),"ต้องทำ");assert.equal(labels.statusLabel("waiting"),"รอคนอื่น");
  assert.equal(labels.statusLabel("changes_requested"),"ส่งกลับแก้");assert.equal(labels.statusLabel("cancelled"),"ยกเลิก");
  // Legacy words stay as they are before 0038 (nothing changes on screen).
  assert.equal(labels.statusLabel("ready"),"พร้อมทำ");assert.equal(labels.statusLabel("backlog"),"งานใหม่");
});
test("signal: Workroom version → new set, PGRST202 → legacy set, anything else → unknown",()=>{
  const sig=status.statusSetFromSignal;
  assert.equal(sig({data:1,error:null}),"workroom");
  assert.equal(sig({data:7,error:null}),"workroom");
  assert.equal(sig({data:null,error:{code:"PGRST202",message:"not in schema cache"}}),"legacy");
  for(const r of [{data:null,error:{code:"42501"}},{data:null,error:{code:"PGRST301"}},{data:null,error:"boom"},
    {data:0,error:null},{data:-1,error:null},{data:1.5,error:null},{data:"1",error:null},{data:null,error:null},{data:undefined,error:undefined}]){
    assert.equal(sig(r),null,JSON.stringify(r));
  }
});
test("write: each set sends only its own values; unknown set sends no status change",()=>{
  const rpc=(mode,s,set)=>commands.buildWorkRpc(mode,"status",{task:id(9),status:s},set);
  for(const s of legacy) assert.equal(rpc("manager",s,"legacy").args.p_status,s);
  for(const s of ["todo","waiting","changes_requested","cancelled"]) assert.throws(()=>rpc("manager",s,"legacy"));
  for(const s of workroom) assert.equal(rpc("manager",s,"workroom").args.p_status,s);
  for(const s of ["ready","revision","approved","blocked"]) assert.throws(()=>rpc("manager",s,"workroom"));
  for(const s of [...legacy,...workroom]) assert.throws(()=>rpc("manager",s,null));
  // Employees never send PM-only targets in either set.
  for(const s of ["approved","done","revision"]) assert.throws(()=>rpc("employee",s,"legacy"));
  for(const s of ["done","changes_requested","cancelled","backlog"]) assert.throws(()=>rpc("employee",s,"workroom"));
  // Other operations do not depend on the set.
  assert.equal(commands.buildWorkRpc("employee","report",{task:id(9),date:"2026-12-07",minutes:"30"},null).name,"work_set_reported_time");
});
test("write: every button of every status is valid for its set, in both roles",()=>{
  for(const [set,values] of [["legacy",legacy],["workroom",workroom]]){
    const allowed=status.statusesFor(set);
    for(const mode of ["manager","employee"]) for(const s of values){
      for(const next of commands.nextWorkStatuses(mode,s,set)) assert.ok(allowed.includes(next),set+" "+mode+" "+s+"→"+next);
      const a=labels.statusActions(mode,s,set);
      for(const x of [a.primary,a.block,...a.secondary].filter(Boolean)) assert.ok(allowed.includes(x.status),set+" "+s+" button "+x.status);
    }
    same(commands.nextWorkStatuses("manager","backlog",null),[]);
  }
  // Workroom employee: cannot reopen, restore, cancel or approve.
  for(const s of ["done","cancelled"]) same(commands.nextWorkStatuses("employee",s,"workroom"),[]);
  same(commands.nextWorkStatuses("employee","review","workroom"),["in_progress"]);
  assert.equal(labels.statusActions("employee","review","workroom").waiting,"รอหัวหน้าตรวจ");
  assert.equal(labels.statusActions("manager","review","workroom").primary.status,"done");
  assert.equal(labels.statusActions("manager","todo","workroom").block,null);
});
test("shared values only (backlog, in_progress, review, done): the signal alone picks what is sent",()=>{
  const tasks=shared.map((s,i)=>task(i,s));
  const sent=set=>{
    const w=build(tasks,set);assert.equal(w.state,"ready");assert.equal(w.statusSet,set);
    return w.form.tasks.flatMap(t=>t.allowed.includes("status")?commands.nextWorkStatuses("manager",t.status,t.statusSet):[]);
  };
  const l=sent("legacy"),n=sent("workroom");
  assert.ok(l.includes("ready")&&!l.includes("todo"));
  assert.ok(n.includes("todo")&&!n.includes("ready")&&!n.includes("approved"));
  for(const s of l) assert.ok(legacy.includes(s));
  for(const s of n) assert.ok(workroom.includes(s));
  const unknown=build(tasks,null);
  assert.equal(unknown.state,"ready");assert.equal(unknown.statusSet,null);
  assert.ok(unknown.form.tasks.every(t=>!t.allowed.includes("status")&&t.statusSet===null));
  // Reading and time entry keep working while the set is unknown.
  assert.equal(unknown.model.tasks.length,4);
});
test("empty project loads in every signal case",()=>{
  for(const set of ["legacy","workroom",null]){
    const w=build([],set);
    assert.equal(w.state,"ready");assert.equal(w.statusSet,set);assert.equal(w.model.tasks.length,0);
  }
});
test("Workroom self-edit and time windows follow SCHEMA 3.3 (todo editable, waiting/changes_requested reportable)",()=>{
  const mine=s=>task(1,s,{self_editable:true});
  const w=s=>build([mine(s)],"workroom","employee").form.tasks[0].allowed;
  assert.ok(w("todo").includes("editOwn"));assert.ok(!w("in_progress").includes("editOwn"));
  for(const s of ["waiting","changes_requested","in_progress","review"]) assert.ok(w(s).includes("report"),s);
  for(const s of ["todo","done","cancelled"]) assert.ok(!w(s).includes("report"),s);
});

// ---------- server paths with a fake session client ----------
function fakeClient(version,log){
  return {
    auth:{getUser:async()=>({data:{user:{id:"fixture"}},error:null})},
    rpc:async(name,args)=>{
      log.push(name);
      if(name==="work_actor")return {data:actor,error:null};
      if(name==="work_schema_version")return version;
      if(name==="work_project_workspace_snapshot")return {data:{work:raw([task(1,"backlog")]),capacity:{}},error:null};
      if(name==="work_can_manage"||name==="work_is_member")return {data:true,error:null};
      return {data:null,error:null,args};
    },
    from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{project_id:project},error:null})})})}),
  };
}
function server(version,log){
  return createLoader({"server-only":{},"./work-preview-gate":{workEnabled:()=>true},
    "@/lib/supabase/server":{createClient:async()=>fakeClient(version,log)},
    "./work-capacity-snapshot":{decodeScopedCapacity:()=>({state:"ready",source:null})}});
}
const missing={data:null,error:{code:"PGRST202",message:"not in schema cache"}};
test("page load asks work_schema_version once and carries the answer to the buttons",async()=>{
  for(const [version,set] of [[{data:1,error:null},"workroom"],[missing,"legacy"],[{data:null,error:{code:"XX000"}},null]]){
    const log=[];
    const w=await server(version,log)("lib/work-project-read-server.ts").loadSessionProjectWorkspace(project,week);
    assert.equal(w.state,"ready");assert.equal(w.statusSet,set);assert.equal(w.form.statusSet,set);
    assert.equal(log.filter(n=>n==="work_schema_version").length,1);
  }
  const log=[];
  const thrown=createLoader({"server-only":{},"./work-preview-gate":{workEnabled:()=>true},
    "@/lib/supabase/server":{createClient:async()=>({...fakeClient(null,log),rpc:async name=>{if(name==="work_schema_version")throw Error("network");return fakeClient(null,log).rpc(name);}})},
    "./work-capacity-snapshot":{decodeScopedCapacity:()=>({state:"ready",source:null})}});
  const w=await thrown("lib/work-project-read-server.ts").loadSessionProjectWorkspace(project,week);
  assert.equal(w.state,"ready");assert.equal(w.statusSet,null);
});
test("status command reads the set on the server and never trusts the browser",async()=>{
  const run=async(version,value,extra={})=>{
    const log=[];
    const r=await server(version,log)("lib/work-command-server.ts").runSessionWorkCommand("status",{task:id(101),status:value,...extra},{actorId:actor,projectId:project,mode:"manager"});
    return {ok:r.ok,message:r.message,sent:log.includes("work_set_task_status"),asked:log.includes("work_schema_version")};
  };
  assert.deepEqual(await run(missing,"ready"),{ok:true,message:undefined,sent:true,asked:true});
  assert.equal((await run(missing,"todo")).sent,false);
  assert.equal((await run({data:1,error:null},"todo")).sent,true);
  const stale=await run({data:1,error:null},"ready",{statusSet:"legacy"});
  assert.equal(stale.ok,false);assert.equal(stale.sent,false);
  assert.equal(stale.message,"ระบบงานอัปเดตแล้ว กรุณาลองอีกครั้ง");
  const unknown=await run({data:null,error:{code:"XX000"}},"backlog");
  assert.equal(unknown.ok,false);assert.equal(unknown.sent,false);assert.match(unknown.message,/โหลดหน้าใหม่/);
  // Non-status operations do not ask for the version.
  const log=[];
  await server({data:1,error:null},log)("lib/work-command-server.ts").runSessionWorkCommand("report",{task:id(101),date:"2026-12-07",minutes:"30"},{actorId:actor,projectId:project,mode:"manager"});
  assert.equal(log.includes("work_schema_version"),false);assert.equal(log.includes("work_set_reported_time"),true);
});

// ---------- screen (static markup only) ----------
test("screen: unknown set hides status buttons and asks for a reload; the blocked flag shows as a word",()=>{
  const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
  const h=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
  const {WorkProjectWorkspace}=load("components/work/WorkProjectWorkspace.tsx");
  const {BoardCard}=load("components/work/WorkBoard.tsx");
  const {StatusBadge}=load("components/work/WorkTaskOverview.tsx");
  const base={submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"}),view:"mine"};
  const tasks=[task(1,"todo"),task(2,"in_progress")];
  assert.doesNotMatch(h(WorkProjectWorkspace,{...base,initial:build(tasks,"workroom","employee")}),/data-work-status-unknown/);
  const unknown=h(WorkProjectWorkspace,{...base,initial:build(tasks,null,"employee")});
  assert.match(unknown,/data-work-status-unknown=""[^>]*>[\s\S]*ยังยืนยันรุ่นของระบบงานไม่ได้/);
  assert.match(unknown,/โหลดหน้าใหม่/);
  assert.match(h(StatusBadge,{status:"todo",blocked:true}),/data-work-blocked-flag=""[^>]*>⚠ ติดปัญหา/);
  assert.doesNotMatch(h(StatusBadge,{status:"todo"}),/ติดปัญหา/);
  const w=build(tasks,"workroom"),board=load("lib/work-board.ts");
  const card=board.boardTasks(w).find(t=>t.status==="in_progress");
  const props={task:card,status:card.status,mode:"manager",today:"2026-12-10",disabled:false,moving:false,popped:false,move(){},open(){},report(){},nextColumn(){}};
  assert.match(h(BoardCard,props),/ส่งตรวจ/);
  assert.doesNotMatch(h(BoardCard,{...props,task:{...card,option:{...card.option,statusSet:null}}}),/ส่งตรวจ/);
});
