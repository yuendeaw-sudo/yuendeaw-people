// Workroom P1-03: "งานถึงไหน" (groups), create in 3 fields, the task sheet's 4 steps and one main
// button per status and role, a project with nobody, and the late rules (team page vs PM overview).
// Both database versions: 0038 (work_schema_version 1) and 0039 (2). Fake data only. No database, no browser.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createLoader}=require("./work-ui-load.cjs");
const load=createLoader();
const status=load("lib/work-status.ts");
const {buildWorkRpc,executeWorkCommand}=load("lib/work-commands.ts");
const {dispatchSessionWorkCommand}=load("lib/work-session-command.ts");
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts");
const {buildWorkWorkspace}=load("lib/work-workspace.ts");
const board=load("lib/work-board.ts");
const labels=load("lib/work-labels.ts");
const sheets=load("components/work/WorkSheets.tsx");
const {WorkProgress}=load("components/work/WorkProgress.tsx");
const {WorkProjectWorkspace}=load("components/work/WorkProjectWorkspace.tsx");
const grid=load("components/work/WorkWeeklyGrid.tsx");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const h=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
const same=(a,b,m)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b,m);
const noop=()=>{};

const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const pm=id(1),staff=id(2),third=id(4),project=id(3);
const week="2026-12-07",now="2026-12-10T05:00:00Z",today="2026-12-10";
// due: a Bangkok date; 18:00 Bangkok = 11:00Z.
const task=(n,s,extra={})=>({id:id(100+n),project_id:project,title:"Fixture "+n,status:s,estimate_minutes:60,start_at:null,
  due_at:(extra.due??"2026-12-12")+"T11:00:00Z",updated_at:now,created_by:pm,self_editable:false,task_no:n,priority:"normal",requires_approval:true,
  ...Object.fromEntries(Object.entries(extra).filter(([k])=>k!=="due"))});
const as=(n,employee,role="primary")=>({task_id:id(100+n),employee_id:employee,allocation_minutes:60,role});
const raw=(tasks,assignments,{mode="manager",actor=mode==="manager"?pm:staff,people=true,v38=false}={})=>{
  const r={complete:true,actorId:actor,mode,projects:[{id:project,name:"Fixture project"}],tasks,
    memberIds:mode==="manager"?(people?[pm,staff,third]:[pm]):[actor],
    roster:mode==="manager"?(people?[{employee_id:pm,label:"Fixture A",assignable:true},{employee_id:staff,label:"Fixture B",assignable:true},{employee_id:third,label:"Fixture C",assignable:true}]
      :[{employee_id:pm,label:"Fixture A",assignable:false}]):[{employee_id:actor,label:"Fixture B",assignable:false}],
    assignments,days:[],reported:[]};
  if(v38){for(const t of r.tasks){delete t.task_no;delete t.priority;delete t.requires_approval;}for(const a of r.assignments)delete a.role;}
  return r;
};
const ready=(r,{set="workroom",version=2,owner=false}={})=>{
  const s=decode(r,project,r.actorId,week,now);
  assert.equal(s.state,"ready","snapshot");
  const w=buildWorkWorkspace(s,week,now,null,set,owner,version);
  assert.equal(w.state,"ready","workspace");
  return w;
};
// One task in each group, plus late ones. Today is 2026-12-10.
const mixedTasks=()=>[
  task(1,"in_progress",{is_blocked:true,blocked_reason:"รอไฟล์จากลูกค้า"}),
  task(2,"review",{due:"2026-12-08"}),                       // late, sent for a check
  task(3,"todo"),                                             // nobody on it
  task(4,"in_progress",{due:"2026-12-09"}),                   // late, doing
  task(5,"changes_requested",{due:"2026-12-01"}),             // late again after being sent back
  task(6,"todo",{due:"2026-12-20"}),
  task(7,"done",{due:"2026-12-01"}),                          // closed: never late
  task(8,"cancelled"),
  task(9,"waiting"),
];
const mixedAssign=()=>[as(1,staff),as(2,staff),as(4,staff),as(5,staff),as(6,third),as(7,staff),as(8,staff),as(9,third)];

// ---------- version signal ----------
test("version: 0 before 0038, the number on 0038/0039, unknown stays unknown",()=>{
  assert.equal(status.schemaVersionFromSignal({data:null,error:{code:"PGRST202"}}),0);
  assert.equal(status.schemaVersionFromSignal({data:1,error:null}),1);
  assert.equal(status.schemaVersionFromSignal({data:2,error:null}),2);
  for(const bad of [{data:null,error:{code:"500"}},{data:"2",error:null},{data:1.5,error:null},{data:0,error:null}])
    assert.equal(status.schemaVersionFromSignal(bad),null);
  assert.equal(status.hasTaskFields(2),true);assert.equal(status.hasTaskFields(1),false);assert.equal(status.hasTaskFields(null),false);
});

// ---------- commands ----------
test("createTask (0039): one step, hours optional, an employee never names a person",()=>{
  const m=buildWorkRpc("manager","createTask",{project,title:"งานใหม่",primary:staff,minutes:"",priority:"high",start:"",due:"2026-12-12T18:00"});
  assert.equal(m.name,"work_create_task");
  same(m.args,{p_project:project,p_title:"งานใหม่",p_primary:staff,p_estimate_minutes:null,p_priority:"high",p_start:null,p_due:"2026-12-12T18:00:00+07:00"});
  same(buildWorkRpc("manager","createTask",{project,title:"x",minutes:"90",start:"",due:""}).args,{p_project:project,p_title:"x",p_primary:null,p_estimate_minutes:90,p_priority:"normal",p_start:null,p_due:null});
  same(buildWorkRpc("employee","createTask",{project,title:"x",start:"",due:""}).args.p_primary,null);
  assert.throws(()=>buildWorkRpc("employee","createTask",{project,title:"x",primary:staff,start:"",due:""}));
  assert.throws(()=>buildWorkRpc("manager","createTask",{project,title:"x",priority:"now",start:"",due:""}));
  assert.throws(()=>buildWorkRpc("manager","createTask",{project,title:"x",minutes:"0",start:"",due:""}));
  assert.equal(buildWorkRpc("manager","createTask",{project,title:"x",start:"",due:""}).args.p_minutes,undefined,"never the old 5-arg overload");
});
test("done without a check (0039): offered only on the flag; an employee may send it only as direct",()=>{
  same(status.statusTransitions("workroom","employee","in_progress",false,false),["review","waiting"]);
  same(status.statusTransitions("workroom","employee","in_progress",false,true),["done","review","waiting"]);
  assert.ok(!status.statusTransitions("legacy","employee","in_progress",false,true).includes("done"));
  assert.ok(!status.statusTransitions("workroom","employee","todo",false,true).includes("done"));
  assert.throws(()=>buildWorkRpc("employee","status",{task:id(101),status:"done"},"workroom"));
  same(buildWorkRpc("employee","status",{task:id(101),status:"done",direct:"1"},"workroom").args,{p_task:id(101),p_status:"done"});
  assert.throws(()=>buildWorkRpc("employee","status",{task:id(101),status:"done",direct:"1"},"legacy"));
});
test("session: createTask goes only to a 0039 database; a page from another version reloads",async()=>{
  const calls=[];
  const session=version=>({actor:async()=>pm,taskProject:async()=>null,canManage:async()=>true,isMember:async()=>true,statusSet:async()=>"workroom",
    schemaVersion:async()=>version,execute:async call=>{calls.push([call.name,call.args]);return {data:id(150),error:null};}});
  const input={project,title:"x",start:"",due:""};
  assert.equal((await dispatchSessionWorkCommand(session(1),"createTask",input)).message,status.STATUS_SET_CHANGED);
  assert.match((await dispatchSessionWorkCommand(session(null),"createTask",input)).message,/โหลดหน้าใหม่/);
  assert.equal(calls.length,0);
  const ok=await dispatchSessionWorkCommand(session(2),"createTask",input,{actorId:pm,projectId:project,mode:"manager"});
  assert.equal(ok.ok,true);assert.equal(calls[0][0],"work_create_task");assert.equal(calls[0][1].p_project,project);
  // An employee naming someone else is refused before any call.
  const emp={...session(2),actor:async()=>staff,canManage:async()=>false};
  calls.length=0;
  assert.equal((await dispatchSessionWorkCommand(emp,"createTask",{...input,primary:pm})).ok,false);assert.equal(calls.length,0);
  assert.equal((await executeWorkCommand("employee","createTask",input,async call=>{calls.push([call.name,call.args]);return {data:id(151),error:null};})).ok,true);
});

// ---------- snapshot ----------
test("snapshot reads the 0039 fields and still reads a 0038 snapshot",()=>{
  const s=decode(raw([task(1,"todo",{requires_approval:false,priority:"urgent"})],[as(1,staff)]),project,pm,week,now);
  assert.equal(s.state,"ready");
  same([s.taskDetails[0].requires_approval,s.taskDetails[0].priority,s.taskDetails[0].task_no,s.assignments[0].role],[false,"urgent",1,"primary"]);
  const old=decode(raw([task(1,"todo")],[as(1,staff)],{v38:true}),project,pm,week,now);
  same([old.taskDetails[0].requires_approval,old.taskDetails[0].priority,old.assignments[0].role],[null,null,null]);
  for(const bad of [{priority:"now"},{requires_approval:"no"},{task_no:"1"}])
    assert.equal(decode(raw([task(1,"todo",bad)],[as(1,staff)]),project,pm,week,now).state,"unavailable",JSON.stringify(bad));
  assert.equal(decode(raw([task(1,"todo")],[as(1,staff,"owner")]),project,pm,week,now).state,"unavailable","unknown role");
  assert.equal(decode(raw([task(1,"todo")],[as(1,staff),as(1,third)]),project,pm,week,now).state,"unavailable","two primaries");
  assert.equal(decode(raw([task(1,"todo")],[as(1,staff),as(1,third,"collaborator")]),project,pm,week,now).state,"ready");
});
test("form options: direct done only on 0039, on the task's flag, for a PM or a person on it",()=>{
  const r=()=>raw([task(1,"in_progress",{requires_approval:false}),task(2,"in_progress")],[as(1,staff),as(2,staff)]);
  const w2=ready(r());
  same(w2.form.tasks.map(t=>t.directDone),[true,false]);
  same(w2.form.tasks.map(t=>t.requiresApproval),[false,true]);
  assert.equal(w2.form.tasks[0].primaryId,staff);
  same(w2.form.createPeople.map(p=>p.label),["Fixture A","Fixture B","Fixture C"]);
  assert.equal(w2.schemaVersion,2);assert.equal(w2.form.schemaVersion,2);
  same(ready(r(),{version:1}).form.tasks.map(t=>t.directDone),[false,false],"0038 page never offers it");
  const emp=ready(raw([task(1,"in_progress",{requires_approval:false})],[as(1,staff)],{mode:"employee"}));
  assert.equal(emp.form.tasks[0].directDone,true);same(emp.form.createPeople,[]);
  // Defaults when the version is not passed: legacy → 0, workroom → 1.
  const s=decode(r(),project,pm,week,now);
  assert.equal(buildWorkWorkspace(s,week,now,null,"legacy").schemaVersion,0);
  assert.equal(buildWorkWorkspace(s,week,now,null,"workroom").schemaVersion,1);
  assert.equal(buildWorkWorkspace(s,week,now,null,null).schemaVersion,null);
});

// ---------- groups and late rules ----------
test("งานถึงไหน: fixed group order, every task in exactly one group, late first",()=>{
  const w=ready(raw(mixedTasks(),mixedAssign()));
  const groups=board.progressGroups(w);
  same(groups.map(g=>g.key),["blocked","review","noone","doing","notStarted","done","cancelled"]);
  same(groups.map(g=>g.tasks.map(t=>t.title)),[["Fixture 1"],["Fixture 2"],["Fixture 3"],["Fixture 5","Fixture 4","Fixture 9"],["Fixture 6"],["Fixture 7"],["Fixture 8"]]);
  const all=groups.flatMap(g=>g.tasks.map(t=>t.id));
  assert.equal(all.length,new Set(all).size);assert.equal(all.length,w.model.tasks.length);
  same(board.PROGRESS_FOLDED,["done","cancelled"]);
  // Legacy statuses land in the same groups.
  const legacy=ready(raw([task(1,"ready"),task(2,"revision"),task(3,"approved"),task(4,"blocked")],[as(1,staff),as(2,staff),as(3,staff),as(4,staff)],{v38:true}),{set:"legacy",version:0});
  same(board.progressGroups(legacy).map(g=>[g.key,g.tasks.map(t=>t.title)]),[["blocked",["Fixture 4"]],["doing",["Fixture 2"]],["notStarted",["Fixture 1"]],["done",["Fixture 3"]]]);
});
test("late: the PM overview counts work sent for a check (with a badge); the team page does not",()=>{
  const w=ready(raw(mixedTasks(),mixedAssign()));
  same(board.progressSummary(w),{blocked:1,review:1,noone:1,late:3,lateReview:1});
  const t=board.boardTasks(w),by=n=>t.find(x=>x.title==="Fixture "+n);
  assert.equal(board.isLateTask(by(2),today),true);assert.equal(board.isLateForDoer(by(2),today),false);
  assert.equal(board.isLateForDoer(by(5),today),true,"sent back and still late counts again");
  assert.equal(board.isLateTask(by(7),today),false,"closed work is never late");
  assert.equal(board.isLateTask({status:"todo",dueDate:today},today),false,"due today is not late");
  const staffCard=board.teamPeople(w).find(p=>p.row.employeeId===staff);
  same(board.personStats(staffCard,today),{open:4,doing:3,notStarted:0,late:2});
  same(grid.teamDue(by(2),today),{text:"ส่งแล้ว · เลยวันส่ง 2 วัน",overdue:false});
  assert.equal(grid.teamDue(by(4),today).overdue,true);
  const cards=h(grid.PeopleCards,{people:[staffCard],weekStart:week,today,onOpen:noop});
  assert.match(cards,/data-person-late="2"/);assert.match(cards,/ส่งแล้ว · เลยวันส่ง 2 วัน/);
  const {WorkTeam}=load("components/work/WorkTeam.tsx");
  const team=h(WorkTeam,{people:board.teamPeople(w),counts:board.teamCounts(w),focus:board.teamFocus(w),weekStart:week,week:"สัปดาห์นี้",today,onOpen:noop,onQueue:noop});
  assert.match(team,/“เลยกำหนด” ไม่นับงานที่ส่งตรวจแล้ว/);
  const html=h(WorkProgress,{groups:board.progressGroups(w),summary:board.progressSummary(w),today,names:()=>"Fixture B",empty:false,noPeople:false,onOpen:noop,onAssign:noop});
  assert.match(html,/เลยกำหนด 3<span data-late-review="" [^>]*>· รวมรอตรวจ 1<\/span>/);
  assert.match(html,/data-task-late="review"[^>]*>เลย 2 วัน<span [^>]*>รอตรวจ<\/span>/);
});
test("งานถึงไหน renders groups in order; done and cancelled folded; nobody's work gets เลือกคนทำ",()=>{
  const w=ready(raw(mixedTasks(),mixedAssign().filter(a=>a.task_id!==id(103))));
  const html=h(WorkProgress,{groups:board.progressGroups(w),summary:board.progressSummary(w),today,names:t=>t.people.length?"Fixture B":"",empty:false,noPeople:false,onOpen:noop,onAssign:noop});
  const at=k=>html.indexOf('data-progress-group="'+k+'"');
  const order=["blocked","review","noone","doing","notStarted","done","cancelled"].map(at);
  assert.ok(order.every(i=>i>=0));assert.deepEqual([...order].sort((a,b)=>a-b),order);
  for(const [k,title] of [["blocked","ติดปัญหา"],["review","รอพี่ตรวจ"],["noone","ยังไม่มีคนทำ"],["doing","กำลังทำ"],["notStarted","ยังไม่เริ่ม"],["done","เสร็จแล้ว"]])assert.match(html,new RegExp(title));
  assert.match(html,/<details data-progress-group="done"/);assert.match(html,/<details data-progress-group="cancelled"/);
  assert.match(html,/<section data-progress-group="blocked"/);
  assert.match(html,/aria-label="เลือกคนทำ Fixture 3"/);
  assert.equal((html.match(/>เลือกคนทำ</g)||[]).length,1,"only in the nobody group");
  assert.match(html,/⚠ รอไฟล์จากลูกค้า/);
});

// ---------- empty project / nobody in the project ----------
test("a project with nobody: a note and an add-people button, never a dead end",()=>{
  const w=ready(raw([task(3,"todo")],[],{people:false}));
  assert.equal(w.form.createPeople.length,0);
  const base={submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};
  const owner=h(WorkProjectWorkspace,{...base,initial:w,isOwner:true});
  assert.match(owner,/data-work-no-people=""/);assert.match(owner,/โปรเจกต์นี้ยังไม่มีคนในทีม/);
  assert.match(owner,/href="\/work\/settings\?project=00000000-0000-4000-8000-000000000003"[^>]*>\+ เพิ่มคนในโปรเจกต์</);
  const lead=h(WorkProjectWorkspace,{...base,initial:w,isOwner:false});
  assert.match(lead,/ขอให้เจ้าของระบบงานเพิ่มคนเข้าโปรเจกต์นี้/);assert.doesNotMatch(lead,/\/work\/settings\?project/);
  const t=board.boardTasks(w)[0];
  const add=React.createElement(sheets.AddPeople,{isOwner:true,projectId:project});
  const assign=h(sheets.AssignSheet,{task:t,candidates:[],week:"สัปดาห์นี้",run:async()=>null,onClose:noop,noPeople:true,addPeople:add});
  assert.match(assign,/โปรเจกต์นี้ยังไม่มีคนในทีม/);assert.match(assign,/\+ เพิ่มคนในโปรเจกต์/);assert.doesNotMatch(assign,/มอบงาน/);
  const create=h(sheets.CreateSheet,{projects:w.form.projects,projectId:project,run:async()=>null,onClose:noop,mode:"manager",schemaVersion:2,people:[],today,addPeople:add});
  assert.match(create,/โปรเจกต์นี้ยังไม่มีคน งานจะรอคนทำไว้ก่อน/);assert.match(create,/\+ เพิ่มคนในโปรเจกต์/);
  // A project with no task at all opens on the first-task card.
  const empty=h(WorkProjectWorkspace,{...base,initial:ready(raw([],[]))});
  assert.match(empty,/data-work-progress="empty"/);assert.match(empty,/\+ สร้างงานแรก/);
});

// ---------- create in 3 fields ----------
const createHtml=p=>h(sheets.CreateSheet,{projects:[{id:project,label:"Fixture project"}],projectId:project,run:async()=>null,onClose:noop,today,...p});
test("create: ชื่องาน · ใครทำ · ส่งวันไหน, then hours under เพิ่มเติม (0039)",()=>{
  const html=createHtml({mode:"manager",schemaVersion:2,people:[{id:staff,label:"Fixture B"},{id:third,label:"Fixture C"}]});
  const pos=["ชื่องาน","ใครทำ","ส่งวันไหน","<details","name=\"hours\""].map(x=>html.indexOf(x));
  assert.ok(pos.every(i=>i>=0));assert.deepEqual([...pos].sort((a,b)=>a-b),pos,"order");
  for(const s of ["ยังไม่เลือก","Fixture B","Fixture C","วันนี้","พรุ่งนี้","ศ. หน้า","อีก 2 สัปดาห์","ไม่กำหนด","▲▲ ด่วนมาก","ปกติ"])assert.match(html,new RegExp(s));
  assert.doesNotMatch(html,/name="hours"[^>]*required|required[^>]*name="hours"/,"hours are optional on 0039");
  assert.doesNotMatch(html,/<details[^>]* open/,"เพิ่มเติม starts folded");
  assert.doesNotMatch(html,/<select/,"one project: no project field");
  same(sheets.dueChoices(today).map(c=>c.date),["2026-12-10","2026-12-11","2026-12-18","2026-12-24",""]);
});
test("create on 0038: the old create (hours required, default 1); a PM picks the person afterwards; an employee is the doer",()=>{
  const old=createHtml({mode:"manager",schemaVersion:1,people:[{id:staff,label:"Fixture B"}]});
  assert.match(old,/name="hours"[^>]*required|required[^>]*name="hours"/);assert.match(old,/value="1"/);
  assert.match(old,/สร้างงานก่อน แล้วเลือกคนทำ/);assert.doesNotMatch(old,/ยังไม่เลือก|ด่วนมาก/);
  const emp=createHtml({mode:"employee",schemaVersion:2});
  assert.match(emp,/คนทำ: คุณ/);assert.doesNotMatch(emp,/name="primary"/);
});
test("create sends createTask on 0039 and create on 0038",async()=>{
  // Pure check of what each version builds; the sheet calls run() with these ops.
  const v2=buildWorkRpc("manager","createTask",{project,title:"x",primary:"",minutes:"",priority:"normal",start:"",due:""});
  assert.equal(v2.args.p_primary,null);
  const v1=buildWorkRpc("manager","create",{project,title:"x",minutes:"60",start:"",due:""});
  same(Object.keys(v1.args).sort(),["p_due","p_minutes","p_project","p_start","p_title"]);
});

// ---------- task sheet: 4 steps and one main button ----------
const sheet=(w,n,mode="manager")=>{
  const t=board.boardTasks(w).find(x=>x.title==="Fixture "+n);
  return h(sheets.TaskSheet,{task:t,mode,today,weekStart:week,week:"สัปดาห์นี้",people:null,disabled:false,run:async()=>null,move:noop,assign:noop,onClose:noop});
};
const mainButtons=html=>{const from=html.indexOf("data-task-main=");const seg=html.slice(from).split(/<details data-task-more-status|<div class="mt-4">/)[0];return [...seg.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(x=>x[1]);};
test("task sheet: 4 steps; ไม่ต้องตรวจ when the task needs no check; cancelled has no step",()=>{
  const w=ready(raw([task(1,"todo"),task(2,"in_progress",{requires_approval:false}),task(3,"review"),task(4,"done"),task(5,"cancelled")],[1,2,3,4,5].map(n=>as(n,staff))));
  const steps=html=>[...html.matchAll(/<li( aria-current="step")?[^>]*>.*?<span class="mt-1[^"]*">([^<]*)/g)].map(m=>(m[1]?"*":"")+m[2]);
  same(steps(sheet(w,1)),["*ยังไม่เริ่ม","กำลังทำ","รอตรวจ","เสร็จ"]);
  same(steps(sheet(w,2)),["ยังไม่เริ่ม","*กำลังทำ","ไม่ต้องตรวจ","เสร็จ"]);
  same(steps(sheet(w,3)),["ยังไม่เริ่ม","กำลังทำ","*รอตรวจ","เสร็จ"]);
  same(steps(sheet(w,4)),["ยังไม่เริ่ม","กำลังทำ","รอตรวจ","*เสร็จ"]);
  assert.match(sheet(w,5),/data-task-steps="cancelled"[^>]*>ยกเลิกแล้ว/);
});
test("task sheet: one main button per status and role; others folded",()=>{
  const tasks=[task(1,"todo"),task(2,"in_progress"),task(3,"in_progress",{requires_approval:false}),task(4,"review"),task(5,"waiting"),task(6,"changes_requested"),task(7,"todo")];
  const staffView=ready(raw(tasks.slice(0,6),[1,2,3,4,5,6].map(n=>as(n,staff)),{mode:"employee"}));
  same(mainButtons(sheet(staffView,1,"employee")),["เริ่ม ▶"]);
  same(mainButtons(sheet(staffView,2,"employee")),["รอคนอื่น","ส่งตรวจ"]);
  same(mainButtons(sheet(staffView,3,"employee")),["รอคนอื่น","เสร็จแล้ว ✓"]);
  assert.doesNotMatch(sheet(staffView,3,"employee"),/ส่งตรวจ/,"no check: no send-for-check");
  same(mainButtons(sheet(staffView,5,"employee")),["กลับมาทำ"]);
  same(mainButtons(sheet(staffView,6,"employee")),["ส่งตรวจอีกครั้ง"]);
  const review=sheet(staffView,4,"employee");
  assert.match(review,/data-task-waiting=""/);same(mainButtons(review),["ถอนการส่งตรวจ"]);
  const lead=ready(raw(tasks,[1,2,3,4,5,6].map(n=>as(n,staff))));
  same(mainButtons(sheet(lead,4)),["ส่งกลับแก้","ผ่าน ✓"]);
  assert.match(sheet(lead,4),/data-task-more-status=""/,"other moves are folded");
  same(mainButtons(sheet(lead,7)),["เลือกคนทำ"],"nobody on it: the PM picks a person first");
  // D6: a PM who does the work waits for someone else.
  const own=ready(raw([task(4,"review")],[as(4,pm)]));
  assert.ok(sheet(own,4).includes(labels.WORK_TEXT.waitingOtherReview));assert.doesNotMatch(sheet(own,4),/ผ่าน ✓/);
  // 0038: the same sheet, Workroom set, no direct done.
  const v1=ready(raw([task(3,"in_progress",{requires_approval:false})],[as(3,staff)]),{version:1});
  same(mainButtons(sheet(v1,3)),["รอคนอื่น","ส่งตรวจ"]);
  // Direct done carries its flag to the command.
  const a=labels.statusActions("employee","in_progress","workroom",false,true).primary;
  same(a,{status:"done",label:"เสร็จแล้ว ✓",direct:true});
});
test("task sheet: someone who cannot move the work is told so",()=>{
  const w=ready(raw([task(1,"todo")],[as(1,staff)]),{set:null,version:null});
  const html=sheet(w,1);
  assert.doesNotMatch(html,/data-task-readonly/,"unknown set: the page banner asks for a reload instead");
  const t={...board.boardTasks(ready(raw([task(1,"todo")],[as(1,staff)]))).at(0)};
  t.option={...t.option,allowed:[]};
  const ro=h(sheets.TaskSheet,{task:t,mode:"employee",today,weekStart:week,week:"สัปดาห์นี้",people:null,disabled:false,run:async()=>null,move:noop,assign:noop,onClose:noop});
  assert.match(ro,/คุณดูงานนี้ได้ แต่เปลี่ยนสถานะไม่ได้/);
});

// ---------- the page on both versions ----------
test("the page opens on งานถึงไหน for a PM on 0038 and on 0039",()=>{
  const base={submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};
  for(const [set,version,v38] of [["workroom",1,true],["workroom",2,false],["legacy",0,true]]){
    const w=ready(raw(mixedTasks().filter(t=>set==="workroom"||!["todo","waiting","changes_requested","cancelled"].includes(t.status)).map(t=>set==="legacy"&&t.status==="done"?{...t,status:"approved"}:t),mixedAssign().filter(a=>set==="workroom"||[id(102),id(104),id(107)].includes(a.task_id)),{v38}),{set,version});
    const html=h(WorkProjectWorkspace,{...base,initial:w});
    assert.match(html,/aria-selected="true"[^>]*>งานถึงไหน/,set+version);assert.match(html,/data-work-progress=""/,set+version);
  }
});
