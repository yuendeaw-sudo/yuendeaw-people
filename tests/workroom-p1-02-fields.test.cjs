// Workroom P1-02 (N1): hours are optional after 0039. A task or a person without hours must load,
// show "ยังไม่มีข้อมูล" (never "0 ชม.") and never take the whole page down. Fake data only.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {createLoader}=require("./work-ui-load.cjs");
const load=createLoader();
const labels=load("lib/work-labels.ts");
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts");
const {buildWorkWorkspace:workspace}=load("lib/work-workspace.ts");
const {projectWeeklyWorkload}=load("lib/traffic-workload.ts");
const board=load("lib/work-board.ts");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const h=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
const noop=()=>{};

const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),other=id(2),project=id(3);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
// 0039 snapshot rows also carry task_no, priority, requires_approval and role; the web ignores them for now.
const task=(n,s,minutes,extra={})=>({id:id(100+n),project_id:project,title:"Fixture "+n,status:s,estimate_minutes:minutes,start_at:null,
  due_at:"2026-12-12T10:00:00Z",updated_at:now,created_by:actor,self_editable:false,task_no:n,priority:"normal",requires_approval:true,...extra});
const raw=(tasks,assignments,mode="manager",days=[])=>({complete:true,actorId:actor,mode,projects:[{id:project,name:"Fixture project"}],tasks,
  memberIds:mode==="manager"?[actor,other]:[actor],
  roster:mode==="manager"?[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:other,label:"Fixture B",assignable:true}]:[{employee_id:actor,label:"Fixture A",assignable:false}],
  assignments,days,reported:[]});
const as=(n,employee,minutes,role="primary")=>({task_id:id(100+n),employee_id:employee,allocation_minutes:minutes,role});
// One task without hours (1), one with hours (2). Person B holds task 1 without hours.
const mixed=(mode="manager")=>{
  const who=mode==="manager"?other:actor;
  return raw([task(1,"todo",null),task(2,"in_progress",120)],[as(1,who,null),as(2,who,120)],mode);
};
const ready=(r,mode="manager")=>{
  const s=decode(r,project,actor,week,now);
  assert.equal(s.state,"ready",mode+" snapshot");
  const w=workspace(s,week,now,null,"workroom");
  assert.equal(w.state,"ready",mode+" workspace");
  return {s,w};
};

test("a snapshot with 1 task without hours decodes; hours stay empty, never 0",()=>{
  for(const mode of ["manager","employee"]){
    const {s,w}=ready(mixed(mode),mode);
    const t1=s.model.tasks.find(t=>t.id===id(101));
    assert.equal(t1.estimateMinutes,null);assert.equal(s.assignments.find(a=>a.task_id===id(101)).allocation_minutes,null);
    assert.equal(s.model.tasks.find(t=>t.id===id(102)).estimateMinutes,120);
    const mine=w.rows.find(r=>r.employeeId===(mode==="manager"?other:actor));
    assert.deepEqual({...mine.taskHours[id(101)]},{assignedMinutes:null,pendingMinutes:0});
    assert.equal(mine.pendingMinutes,120,"only the task with hours is pending");
    // Days need hours first (0039 work_set_assignment_day answers 22023), so no plan option for task 1.
    const f1=w.form.tasks.find(t=>t.id===id(101));
    assert.equal(f1.minutes,null);
    assert.ok(!f1.allowed.includes("plan"),mode);
    if(mode==="manager"){
      assert.ok(w.form.tasks.find(t=>t.id===id(102)).allowed.includes("plan"));
      // The person is still on the task (undefined = not on it, null = on it without hours).
      assert.equal(f1.employees.unassign.find(p=>p.id===other).allocationMinutes,null);
    }
  }
});
test("a snapshot from before 0039 (numbers only) reads the same as before",()=>{
  const r=raw([task(1,"todo",60)],[as(1,other,60)]);
  for(const x of r.tasks){delete x.task_no;delete x.priority;delete x.requires_approval;}
  for(const x of r.assignments) delete x.role;
  const {s}=ready(r);
  assert.equal(s.model.tasks[0].estimateMinutes,60);assert.equal(s.assignments[0].allocation_minutes,60);
});
test("bad hours still fail closed: 0, negative, text, fractions, over the limit",()=>{
  for(const bad of [0,-5,"60",1.5,100801,undefined]){
    assert.equal(decode(raw([task(1,"todo",bad)],[as(1,other,60)]),project,actor,week,now).state,"unavailable","task "+bad);
    assert.equal(decode(raw([task(1,"todo",60)],[as(1,other,bad)]),project,actor,week,now).state,"unavailable","person "+bad);
  }
});
test("weekly load: a person without hours adds nothing unplanned and cannot hold planned days",()=>{
  const people=[{employeeId:other,capacity:[]}];
  const [row]=projectWeeklyWorkload(week,people,[{taskId:id(101),employeeId:other,allocationMinutes:null,days:[]},{taskId:id(102),employeeId:other,allocationMinutes:120,days:[{date:week,minutes:30}]}]);
  assert.equal(row.unplannedMinutes,90);assert.equal(row.plannedMinutes,30);
  assert.throws(()=>projectWeeklyWorkload(week,people,[{taskId:id(101),employeeId:other,allocationMinutes:null,days:[{date:week,minutes:30}]}]),/without assignment allocation/);
  // A snapshot that has days on a person without hours is not trusted.
  const r=raw([task(1,"todo",null)],[as(1,other,null)],"manager",[{task_id:id(101),employee_id:other,work_date:week,planned_minutes:30}]);
  assert.equal(workspace(decode(r,project,actor,week,now),week,now,null,"workroom").state,"unavailable");
});
test("labels: empty hours say ยังไม่มีข้อมูล; unknown capacity keeps ไม่ทราบ",()=>{
  assert.equal(labels.estimateText(null),"ยังไม่มีข้อมูล");
  assert.equal(labels.estimateText(null,true),"ชั่วโมง: ยังไม่มีข้อมูล");
  assert.equal(labels.estimateText(90),"1.5 ชม.");
  assert.equal(labels.hoursText(null),"ไม่ทราบ");
});

// ---------- screen (static markup only) ----------
const estimates=html=>[...html.matchAll(/data-task-estimate=""[^>]*>([^<]*)</g)].map(m=>m[1]);
test("page: one task without hours, the page still loads in every view and shows ยังไม่มีข้อมูล, not 0 ชม.",()=>{
  const {WorkProjectWorkspace}=load("components/work/WorkProjectWorkspace.tsx");
  const base={submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};
  for(const [mode,views] of [["manager",["mine","team","queue"]],["employee",["mine"]]]){
    const {w}=ready(mixed(mode),mode);
    for(const view of views){
      const html=h(WorkProjectWorkspace,{...base,initial:w,view});
      assert.doesNotMatch(html,/โหลดข้อมูลไม่สำเร็จ/,mode+" "+view);
      // The PM's own list ("mine") holds only their own tasks; task 1 is person B's.
      if(mode==="employee"||view==="team") assert.match(html,/Fixture 1/,mode+" "+view);
      for(const text of estimates(html)) assert.notEqual(text,"0 ชม.",mode+" "+view);
    }
  }
  // The board card of the task says it in words.
  const {BoardCard}=load("components/work/WorkBoard.tsx");
  const {w}=ready(mixed());
  const [t1,t2]=board.boardTasks(w);
  const card=t=>h(BoardCard,{task:t,status:t.status,mode:"manager",today:"2026-12-10",disabled:false,moving:false,popped:false,move:noop,open:noop,report:noop,flag:noop,nextColumn:noop});
  assert.deepEqual(estimates(card(t1)),["ชั่วโมง: ยังไม่มีข้อมูล"]);
  assert.deepEqual(estimates(card(t2)),["2 ชม."]);
  // Task facts and the team list.
  const {WorkTaskFacts}=load("components/work/WorkTaskOverview.tsx");
  assert.deepEqual(estimates(h(WorkTaskFacts,{task:t1,today:"2026-12-10",people:null,week})),["ยังไม่มีข้อมูล"]);
  // The page with only a task without hours (nothing else to fall back on).
  const lone=ready(raw([task(1,"todo",null)],[]));
  assert.match(h(WorkProjectWorkspace,{...base,initial:lone.w,view:"queue"}),/Fixture 1/);
  assert.deepEqual(estimates(h(WorkProjectWorkspace,{...base,initial:lone.w,view:"queue"})),["ชั่วโมง: ยังไม่มีข้อมูล"]);
});
test("forms: assigning or editing a task without hours starts with an empty hours box",()=>{
  const sheets=load("components/work/WorkSheets.tsx");
  const lone=ready(raw([task(1,"todo",null)],[]));
  const q=board.queueTasks(lone.w)[0];
  const assign=h(sheets.AssignSheet,{task:q,candidates:board.assignCandidates(lone.w,q),week:"สัปดาห์นี้",run:async()=>null,onClose:noop});
  assert.match(assign,/name="hours"[^>]*value=""|value=""[^>]*name="hours"/);
  assert.doesNotMatch(assign,/value="0"/);
});

// ---------- 0039 SQL (source checks; behaviour is in tests/people-work/workroom-task-fields.sql) ----------
const root=path.join(__dirname,"..");
const up=fs.readFileSync(path.join(root,"supabase/migrations/0039_workroom_task_fields.sql"),"utf8");
const down=fs.readFileSync(path.join(root,"supabase/rollback/0039_workroom_task_fields_down.sql"),"utf8");
test("0039: hours optional, one primary per task, in_progress → done only without a check, version 2",()=>{
  assert.match(up,/alter column estimate_minutes drop not null/);
  assert.match(up,/alter column allocation_minutes drop not null/);
  assert.match(up,/create unique index work_task_assignments_one_primary on public\.work_task_assignments\s*\(task_id\) where role\s*=\s*'primary'/);
  assert.match(up,/direct_done\s*:?=\s*t\.status\s*=\s*'in_progress' and p_status\s*=\s*'done' and not t\.requires_approval/);
  assert.match(up,/requires_approval boolean not null default true/);
  assert.match(up,/select 2/);
  assert.match(up,/^begin;/m);assert.match(up,/^commit;/m);
  // capacity is left alone (it reads no hours)
  assert.doesNotMatch(up,/function public\.work_project_week_capacity/);
  assert.match(down,/select 1/);assert.match(down,/drop column role/);assert.match(down,/alter column estimate_minutes set not null/);
});

test("0039 F1: the 0027 and 0037 creators record the number and the check; the rollback brings their bodies back",()=>{
  const body=(src,start)=>{const i=src.indexOf(start);assert.ok(i>=0,start);return src.slice(i,src.indexOf("end $$;",i)+7);};
  const oldCreate="create or replace function public.work_create_task(p_project uuid,p_title text,p_minutes integer,";
  const typed="create or replace function public.work_create_typed_project(";
  for(const b of [body(up,oldCreate),body(up,typed)]){
    assert.match(b,/'created',jsonb_build_object\('status','backlog','task_no',v_number/);
    assert.match(b,/'requires_approval',v_approval\)\);/);
  }
  const m27=fs.readFileSync(path.join(root,"supabase/migrations/0027_people_work_initial.sql"),"utf8");
  const m37=fs.readFileSync(path.join(root,"supabase/migrations/0037_work_project_type_fixes.sql"),"utf8");
  assert.equal(body(down,oldCreate),body(m27,"create function public.work_create_task(").replace("create function","create or replace function"));
  assert.equal(body(down,typed),body(m37,typed));
});
