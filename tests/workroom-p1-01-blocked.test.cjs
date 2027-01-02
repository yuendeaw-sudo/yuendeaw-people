// Workroom P1-01: the "ติดปัญหา" flag (work_set_blocked) and the 0038 status table as the web
// sees them. Fake clients only: no database, no network.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {createLoader}=require("./work-ui-load.cjs");
const load=createLoader();
const status=load("lib/work-status.ts");
const commands=load("lib/work-commands.ts");
const labels=load("lib/work-labels.ts");
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts");
const {buildWorkWorkspace:workspace}=load("lib/work-workspace.ts");
const board=load("lib/work-board.ts");
const same=(a,b,m)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)),m);

const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const actor=id(1),other=id(2),project=id(3);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const task=(n,s,extra={})=>({id:id(100+n),project_id:project,title:"Fixture "+n,status:s,estimate_minutes:60,start_at:null,due_at:"2026-12-09T10:00:00Z",updated_at:now,created_by:actor,self_editable:false,...extra});
// mine: task numbers assigned to the actor (employee view) or to "other" (manager view).
const raw=(tasks,mode="manager",mine=tasks.map(t=>t.id))=>({complete:true,actorId:actor,mode,projects:[{id:project,name:"Fixture project"}],tasks,
  memberIds:mode==="manager"?[actor,other]:[actor],
  roster:mode==="manager"?[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:other,label:"Fixture B",assignable:true}]:[{employee_id:actor,label:"Fixture A",assignable:false}],
  assignments:tasks.filter(t=>mine.includes(t.id)).map(t=>({task_id:t.id,employee_id:mode==="manager"?other:actor,allocation_minutes:60})),days:[],reported:[]});
const build=(tasks,set,mode="manager",mine)=>workspace(decode(raw(tasks,mode,mine),project,actor,week,now),week,now,null,set);
const workroom=["backlog","todo","in_progress","waiting","review","changes_requested","done","cancelled"];
const flagged=(n,s,reason="รอไฟล์จากลูกค้า")=>task(n,s,{is_blocked:true,blocked_reason:reason});

// ---------- command contract ----------
test("flag command: Workroom only, reason 1-500 characters after trimming, clearing sends no reason",()=>{
  const rpc=(v,set="workroom",mode="employee")=>commands.buildWorkRpc(mode,"blocked",{task:id(9),...v},set);
  same(rpc({blocked:"1",reason:"  รอไฟล์  "}),{name:"work_set_blocked",args:{p_task:id(9),p_blocked:true,p_reason:"รอไฟล์"}});
  same(rpc({blocked:"0",reason:"ignored"},"workroom","manager"),{name:"work_set_blocked",args:{p_task:id(9),p_blocked:false,p_reason:null}});
  assert.equal(commands.BLOCKED_REASON_MAX,500);
  assert.equal(rpc({blocked:"1",reason:"ก".repeat(500)}).args.p_reason.length,500);
  // 500 emoji are 500 characters (code points), as char_length() counts them in SQL.
  assert.equal([...rpc({blocked:"1",reason:"😀".repeat(500)}).args.p_reason].length,500);
  for(const reason of ["","   ","\n\t ","ก".repeat(501),"😀".repeat(501),null,undefined,42]) assert.throws(()=>rpc({blocked:"1",reason}),String(reason));
  for(const blocked of [true,false,"true","yes",1,null,undefined]) assert.throws(()=>rpc({blocked,reason:"x"}),String(blocked));
  for(const set of ["legacy",null]) assert.throws(()=>rpc({blocked:"1",reason:"x"},set));
  assert.throws(()=>rpc({blocked:"1",reason:"x",task:"not-a-uuid"}));
  // Nothing in the arguments names an actor, a role or a time.
  assert.deepEqual(Object.keys(rpc({blocked:"1",reason:"x"}).args),["p_task","p_blocked","p_reason"]);
  assert.ok(commands.operationsFor("employee").includes("blocked"));
});
test("flag command reads the set on the server; legacy or unknown sends nothing",async()=>{
  const run=async version=>{
    const log=[];
    const session={
      statusSet:async()=>version,actor:async()=>actor,taskProject:async()=>project,
      canManage:async()=>false,isMember:async()=>true,
      execute:async rpc=>{log.push(rpc);return {data:null,error:null};},
    };
    const r=await load("lib/work-session-command.ts").dispatchSessionWorkCommand(session,"blocked",{task:id(101),blocked:"1",reason:"รอ"},{actorId:actor,projectId:project,mode:"employee"});
    return {ok:r.ok,message:r.message,log};
  };
  const ok=await run("workroom");
  assert.equal(ok.ok,true);same(ok.log,[{name:"work_set_blocked",args:{p_task:id(101),p_blocked:true,p_reason:"รอ"}}]);
  const legacy=await run("legacy");
  assert.equal(legacy.ok,false);same(legacy.log,[]);
  const unknown=await run(null);
  assert.equal(unknown.ok,false);same(unknown.log,[]);assert.match(unknown.message,/โหลดหน้าใหม่/);
});

// ---------- who gets the flag ----------
test("flag option: Workroom set, open work, PM or assignee only",()=>{
  const all=workroom.map((s,i)=>task(i,s));
  const allowed=(set,mode,mine)=>build(all,set,mode,mine).form.tasks.map(t=>t.allowed.includes("blocked"));
  const open=workroom.map(s=>s!=="done"&&s!=="cancelled");
  same(allowed("workroom","manager"),open);
  same(allowed("workroom","employee"),open);
  // An employee snapshot holds only the employee's own tasks; anything else fails closed,
  // and SQL answers 42501 to a non-assignee (tests/people-work/workroom-status.sql).
  assert.equal(build(all,"workroom","employee",[]).state,"unavailable");
  // A PM flags any open task in the project, assigned or not.
  same(allowed("workroom","manager",[]),open);
  for(const set of ["legacy",null]) assert.ok(build(all,set).form.tasks.every(t=>!t.allowed.includes("blocked")),String(set));
});

// ---------- snapshot ----------
test("snapshot: reason comes with the flag only; a bad reason fails closed",()=>{
  const w=build([flagged(1,"in_progress"),task(2,"todo"),task(3,"todo",{is_blocked:false,blocked_reason:null})],"workroom");
  assert.equal(w.state,"ready");
  same(w.model.tasks.map(t=>[t.blocked,t.blockedReason]),[[true,"รอไฟล์จากลูกค้า"],[false,null],[false,null]]);
  same(board.boardTasks(w).map(t=>t.blockedReason),["รอไฟล์จากลูกค้า",null,null]);
  // The legacy "blocked" status has no reason.
  assert.equal(build([task(1,"blocked")],"legacy").model.tasks[0].blockedReason,null);
  assert.equal(build([flagged(1,"todo","ก".repeat(500))],"workroom").state,"ready");
  for(const bad of [task(1,"todo",{blocked_reason:"x"}),task(1,"todo",{is_blocked:false,blocked_reason:"x"}),
    flagged(1,"todo","ก".repeat(501)),flagged(1,"todo",42),flagged(1,"todo",{})]){
    assert.equal(build([bad],"workroom").state,"unavailable",JSON.stringify(bad.blocked_reason));
  }
});

// ---------- SQL parity ----------
test("0038 status table matches the web table, move for move, in both roles",()=>{
  const sql=fs.readFileSync(path.join(__dirname,"..","supabase/migrations/0038_workroom_task_status.sql"),"utf8");
  const body=sql.slice(sql.indexOf("create or replace function public.work_set_task_status"));
  const fn=body.slice(0,body.indexOf("end $$;"));
  const list=s=>s.split(",").map(x=>x.trim().replace(/^'|'$/g,""));
  const table={};
  for(const m of fn.matchAll(/when '(\w+)' then p_status in \(([^)]*)\)/g)) table[m[1]]=list(m[2]);
  same(Object.keys(table).sort(),[...workroom].sort());
  const rule=fn.match(/not manager and \(t\.status in \(([^)]*)\) or p_status in \(([^)]*)\)\)/);
  assert.ok(rule,"employee rule not found");
  const frozen=list(rule[1]),denied=list(rule[2]);
  for(const s of workroom){
    same([...table[s]].sort(),status.statusTransitions("workroom","manager",s).sort(),"manager "+s);
    const employee=frozen.includes(s)?[]:table[s].filter(x=>!denied.includes(x));
    same(employee.sort(),status.statusTransitions("workroom","employee",s).sort(),"employee "+s);
  }
  // The employee time and self-edit windows match the SQL lists too.
  assert.match(sql,/t\.status not in \('in_progress','waiting','review','changes_requested'\)/);
  for(const s of workroom) assert.equal(status.reportableStatus(s),["in_progress","waiting","review","changes_requested"].includes(s),s);
  for(const s of workroom) assert.equal(status.selfEditableStatus(s),s==="backlog"||s==="todo",s);
  // The web reason limit is the SQL limit.
  assert.match(sql,/between 1 and 500/);
});
test("D6: 0038 refuses review decisions by the people on the task and the latest sender, except the Work owner",()=>{
  const sql=fs.readFileSync(path.join(__dirname,"..","supabase/migrations/0038_workroom_task_status.sql"),"utf8");
  const body=sql.slice(sql.indexOf("create or replace function public.work_set_task_status"));
  const fn=body.slice(0,body.indexOf("end $$;"));
  const rule=fn.match(/if t\.status='review' and p_status in \(([^)]*)\) and not public\.work_can_manage\(null::uuid\) and \(([\s\S]*?)\) then\s*raise exception 'Work reviewer cannot review own work' using errcode='42501'/);
  assert.ok(rule,"D6 rule not found");
  same(rule[1].split(",").map(x=>x.trim().replace(/^'|'$/g,"")),[...status.reviewDecisions]);
  assert.match(rule[2],/work_task_assignments a where a\.task_id=p_task and a\.employee_id=actor/);
  assert.match(rule[2],/e\.event_type='status' and e\.new_value->>'status'='review'\s*order by e\.id desc limit 1/);
  // D6 runs after the table check: a refused pair stays 22023, a D6 refusal is 42501.
  assert.ok(fn.indexOf("'Invalid Work status transition'")<fn.indexOf("cannot review own work"));
});

// ---------- D6 on the web: no approve / return buttons on work the PM does ----------
const pmOn=(tasks,owner=false)=>{
  const r=raw(tasks,"manager");
  r.assignments=[...r.assignments,...tasks.map(t=>({task_id:t.id,employee_id:actor,allocation_minutes:30}))];
  return workspace(decode(r,project,actor,week,now),week,now,null,"workroom",owner);
};
test("D6 buttons: a PM assigned to the task gets no approve / return; the Work owner and other PMs do",()=>{
  same(status.statusTransitions("workroom","manager","review",true),["in_progress","cancelled"]);
  same(status.statusTransitions("workroom","manager","review",false),["done","changes_requested","in_progress","cancelled"]);
  // Only review work changes; the legacy set and employees are as before.
  for(const s of workroom.filter(x=>x!=="review")) same(status.statusTransitions("workroom","manager",s,true),status.statusTransitions("workroom","manager",s),s);
  same(status.statusTransitions("legacy","manager","review",true),status.statusTransitions("legacy","manager","review"));
  same(status.statusTransitions("workroom","employee","review",true),status.statusTransitions("workroom","employee","review"));
  const own=pmOn([task(1,"review")]).form.tasks[0],owner=pmOn([task(1,"review")],true).form.tasks[0],other=build([task(1,"review")],"workroom").form.tasks[0];
  assert.equal(own.ownWork,true);assert.equal(owner.ownWork,false);assert.equal(other.ownWork,false);
  const a=labels.statusActions("manager","review","workroom",own.ownWork);
  assert.equal(a.primary,null);assert.equal(a.waiting,"รอหัวหน้าคนอื่นตรวจ (คุณเป็นคนทำงานนี้)");
  same(a.secondary.map(x=>x.status),["in_progress","cancelled"]);
  assert.equal(labels.statusActions("manager","review","workroom",false).primary.status,"done");
  // Card and sheet follow the option.
  const [card]=board.boardTasks(pmOn([task(1,"review")]));
  const html=h(BoardCard,{task:card,status:"review",mode:"manager",today:"2026-12-10",disabled:false,moving:false,popped:false,move:noop,open:noop,report:noop,nextColumn:noop});
  assert.doesNotMatch(html,/ผ่าน ✓|ส่งกลับแก้/);assert.match(html,/รอหัวหน้าคนอื่นตรวจ/);
  const sheet=h(TaskSheetD6,sheetProps(card));
  assert.doesNotMatch(sheet,/ผ่าน ✓|ส่งกลับแก้/);assert.match(sheet,/ถอนการส่งตรวจ/);
  const [mine]=board.boardTasks(pmOn([task(1,"review")],true));
  assert.match(h(BoardCard,{task:mine,status:"review",mode:"manager",today:"2026-12-10",disabled:false,moving:false,popped:false,move:noop,open:noop,report:noop,nextColumn:noop}),/ผ่าน ✓/);
});
test("D6 message: SQL's own-work refusal gets its own words; other refusals keep the general text",async()=>{
  const run=(error,value="done")=>commands.executeWorkCommand("manager","status",{task:id(101),status:value},async()=>({error}),"workroom");
  const d6={code:"42501",message:"Work reviewer cannot review own work"};
  assert.equal((await run(d6)).message,commands.SELF_REVIEW_MESSAGE);
  assert.equal((await run(d6,"changes_requested")).message,commands.SELF_REVIEW_MESSAGE);
  for(const [error,value] of [[{code:"42501",message:"Work access denied"},"done"],[{code:"22023",message:"Invalid Work status transition"},"done"],[d6,"in_progress"]])
    assert.match((await run(error,value)).message,/บันทึกไม่สำเร็จ/);
});
test("D6 N1: 0038 refuses an assigned PM taking themselves off work under review, except the Work owner",()=>{
  const sql=fs.readFileSync(path.join(__dirname,"..","supabase/migrations/0038_workroom_task_status.sql"),"utf8");
  const body=sql.slice(sql.indexOf("create or replace function public.work_unassign_task"));
  const fn=body.slice(0,body.indexOf("end $$;"));
  assert.match(fn,/if t\.status='review' and p_employee=actor and not public\.work_can_manage\(null::uuid\) then\s*raise exception 'Work reviewer cannot leave work under review' using errcode='42501'/);
  // The guard runs before anything is deleted or logged.
  assert.ok(fn.indexOf("cannot leave work under review")<fn.indexOf("delete from public.work_task_assignments"));
  // The web hides the actor's own name from "ถอนชื่อ" on that work; other people, other statuses,
  // the Work owner and the legacy set are as before.
  const unassign=(tasks,owner=false,set="workroom")=>{
    const r=raw(tasks,"manager");
    r.assignments=[...r.assignments,...tasks.map(t=>({task_id:t.id,employee_id:actor,allocation_minutes:30}))];
    return Array.from(workspace(decode(r,project,actor,week,now),week,now,null,set,owner).form.tasks[0].employees.unassign,p=>p.id).sort();
  };
  same(unassign([task(1,"review")]),[other]);
  same(unassign([task(1,"review")],true),[actor,other].sort());
  same(unassign([task(1,"in_progress")]),[actor,other].sort());
  same(unassign([task(1,"review")],false,"legacy"),[actor,other].sort());
});
test("D6 N1 message: SQL's self-removal refusal gets its own words; other refusals keep the general text",async()=>{
  const run=(error,op="unassign")=>commands.executeWorkCommand("manager",op,{task:id(101),employee:actor,status:"done"},async()=>({error}),"workroom");
  const n1={code:"42501",message:"Work reviewer cannot leave work under review"};
  assert.equal((await run(n1)).message,commands.LEAVE_REVIEW_MESSAGE);
  assert.match((await run({code:"42501",message:"Work access denied"})).message,/บันทึกไม่สำเร็จ/);
  assert.match((await run(n1,"status")).message,/บันทึกไม่สำเร็จ/);
});
test("page load asks the server once whether the actor is the Work owner (the one D6 exemption)",async()=>{
  const run=async owner=>{
    const log=[];
    const client={auth:{getUser:async()=>({data:{user:{id:"fixture"}},error:null})},
      rpc:async(name,args)=>{
        log.push([name,args]);
        if(name==="work_actor")return {data:actor,error:null};
        if(name==="work_schema_version")return {data:1,error:null};
        if(name==="work_can_manage")return owner;
        if(name==="work_project_workspace_snapshot"){const r=raw([task(1,"review")],"manager");r.assignments=[{task_id:id(101),employee_id:actor,allocation_minutes:30}];return {data:{work:r,capacity:{}},error:null};}
        return {data:null,error:null};
      }};
    const w=await createLoader({"server-only":{},"./work-preview-gate":{workEnabled:()=>true},"@/lib/supabase/server":{createClient:async()=>client},
      "./work-capacity-snapshot":{decodeScopedCapacity:()=>({state:"ready",source:null})}})("lib/work-project-read-server.ts").loadSessionProjectWorkspace(project,week);
    same(log.filter(([n])=>n==="work_can_manage").map(([,a])=>a),[{p_project:null}]);
    return w.form.tasks[0].ownWork;
  };
  assert.equal(await run({data:true,error:null}),false);
  assert.equal(await run({data:false,error:null}),true);
  assert.equal(await run({data:null,error:{code:"XX000"}}),true);
});

// ---------- a page opened before 0038 (or before its rollback) ----------
test("stale page: the other set's value or a flag after rollback says the system changed, sends nothing",async()=>{
  const run=async(version,op,input)=>{
    const log=[];
    const session={statusSet:async()=>version,actor:async()=>actor,taskProject:async()=>project,
      canManage:async()=>true,isMember:async()=>true,execute:async rpc=>{log.push(rpc);return {error:null};}};
    const r=await load("lib/work-session-command.ts").dispatchSessionWorkCommand(session,op,{task:id(101),...input});
    return {message:r.message,sent:log.length};
  };
  const changed="ระบบงานอัปเดตแล้ว กรุณาลองอีกครั้ง";
  assert.equal(status.STATUS_SET_CHANGED,changed);
  for(const [version,op,input] of [["workroom","status",{status:"ready"}],["workroom","status",{status:"approved"}],
    ["legacy","status",{status:"todo"}],["legacy","status",{status:"cancelled"}],["legacy","blocked",{blocked:"1",reason:"รอ"}]])
    same(await run(version,op,input),{message:changed,sent:0},version+" "+JSON.stringify(input));
  // A value from no set, or a bad flag, is still just invalid input.
  for(const [op,input] of [["status",{status:"bogus"}],["blocked",{blocked:"yes",reason:"x"}]])
    same(await run("workroom",op,input),{message:"ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง",sent:0},JSON.stringify(input));
});

// ---------- cancelled work is off the board, one link away ----------
test("board: cancelled work sits on no column; a link under เสร็จ shows the count and opens the list",()=>{
  const w=build([task(1,"todo"),task(2,"cancelled"),task(3,"done"),task(4,"cancelled")],"workroom");
  const tasks=board.boardTasks(w),cols=board.boardColumns(tasks);
  same(Object.values(cols).flat().map(t=>t.id).sort(),[id(101),id(103)]);
  same(board.cancelledTasks(tasks).map(t=>t.id),[id(102),id(104)]);
  // A pending move to cancelled leaves the column at once (the undo bar still shows).
  same(board.cancelledTasks(tasks,t=>t.id===id(101)?"cancelled":t.status).map(t=>t.id),[id(101),id(102),id(104)]);
  assert.equal(labels.cancelledLink(2),"ดูงานที่ยกเลิก (2)");
  const props={mode:"manager",tasks,today:"2026-12-10",disabled:false,pending:null,popped:null,move:noop,open:noop,report:noop};
  const shut=h(WorkBoardD6,props);
  assert.match(shut,/data-work-cancelled=""[\s\S]*aria-expanded="false"[^>]*>ดูงานที่ยกเลิก \(2\)</);
  assert.doesNotMatch(shut,/Fixture 2|Fixture 4/);assert.match(shut,/Fixture 1/);
  // Opened (the first useState(false) of the board is the list): the cards come back with กู้คืนงาน.
  let first=true;
  const openReact={...React,useState:init=>{const r=React.useState(init);if(init===false&&first){first=false;return [true,r[1]];}return r;}};
  const {WorkBoard:OpenBoard}=createLoader({react:openReact})("components/work/WorkBoard.tsx");
  const opened=h(OpenBoard,props);
  assert.match(opened,/aria-expanded="true"/);assert.match(opened,/Fixture 2[\s\S]*Fixture 4/);
  // No cancelled work, no link.
  assert.doesNotMatch(h(WorkBoardD6,{...props,tasks:board.boardTasks(build([task(1,"todo")],"workroom"))}),/data-work-cancelled/);
});

// ---------- screen (static markup only) ----------
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const h=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
const noop=()=>{};
const {BoardCard,WorkBoard:WorkBoardD6}=load("components/work/WorkBoard.tsx");
const {TaskSheet:TaskSheetD6}=load("components/work/WorkSheets.tsx");
const sheetProps=t=>({task:t,mode:"manager",today:"2026-12-10",weekStart:week,week,people:null,disabled:false,run:async()=>({ok:true}),move:noop,assign:noop,onClose:noop});
test("screen: flag form asks for a reason; a flagged task shows it and can be cleared",()=>{
  const {TaskSheet,BlockedForm}=load("components/work/WorkSheets.tsx");
  const {WorkTaskFacts}=load("components/work/WorkTaskOverview.tsx");
  const [plain,raised]=board.boardTasks(build([task(1,"in_progress"),flagged(2,"in_progress")],"workroom"));
  const closed=h(TaskSheet,sheetProps(plain));
  assert.match(closed,/ติดปัญหา…/);assert.doesNotMatch(closed,/<textarea/);
  const form=h(TaskSheet,{...sheetProps(plain),initialPanel:"blocked"});
  assert.match(form,/<textarea[^>]*required=""[^>]*maxLength="500"/);
  assert.match(form,/0\/500 ตัวอักษร/);assert.match(form,/ติดป้ายติดปัญหา/);assert.doesNotMatch(form,/ปลดป้าย/);
  assert.match(form,/ป้ายนี้ไม่เปลี่ยนสถานะงาน/);
  const edit=h(BlockedForm,{task:raised,run:async()=>({ok:true}),done:noop});
  assert.match(edit,/รอไฟล์จากลูกค้า<\/textarea>/);assert.match(edit,/บันทึกเหตุผลใหม่/);assert.match(edit,/ปลดป้าย · ไปต่อได้แล้ว/);
  assert.match(h(TaskSheet,sheetProps(raised)),/แก้\/ปลดป้ายติดปัญหา/);
  const facts=h(WorkTaskFacts,{task:raised,today:"2026-12-10",people:null,week});
  assert.match(facts,/ติดปัญหาเพราะ[\s\S]*data-work-blocked-reason=""[^>]*>รอไฟล์จากลูกค้า/);
  assert.doesNotMatch(h(WorkTaskFacts,{task:plain,today:"2026-12-10",people:null,week}),/data-work-blocked-reason/);
  // Closed work and the legacy set have no flag button.
  for(const t of board.boardTasks(build([task(1,"done"),task(2,"cancelled")],"workroom"))) assert.doesNotMatch(h(TaskSheet,sheetProps(t)),/ติดปัญหา…/);
  assert.doesNotMatch(h(TaskSheet,sheetProps(board.boardTasks(build([task(1,"in_progress")],"legacy"))[0])),/ติดปัญหา…/);
});
test("screen: ⋯ menu has the flag, รอคนอื่น for everyone on the task and ยกเลิกงาน for the PM only",()=>{
  // Render the menu open: the first useState(false) (the menu) starts as true.
  const openReact={...React,useState:init=>{const r=React.useState(init);return init===false?[true,r[1]]:r;}};
  const {BoardCard}=createLoader({react:openReact})("components/work/WorkBoard.tsx");
  const menu=(mode,s,flag=noop)=>{
    const card=board.boardTasks(build([task(1,s)],"workroom",mode))[0];
    return h(BoardCard,{task:card,status:card.status,mode,today:"2026-12-10",disabled:false,moving:false,popped:false,move:noop,open:noop,report:noop,flag,nextColumn:noop});
  };
  const items=html=>[...html.matchAll(/role="menuitem"[^>]*>([^<]*)</g)].map(m=>m[1]);
  const pm=items(menu("manager","in_progress")),member=items(menu("employee","in_progress"));
  for(const x of ["ติดปัญหา…","รอคนอื่น","ยกเลิกงาน"]) assert.ok(pm.includes(x),"PM "+x);
  for(const x of ["ติดปัญหา…","รอคนอื่น"]) assert.ok(member.includes(x),"member "+x);
  assert.ok(!member.includes("ยกเลิกงาน"));
  // "ติดปัญหา" appears once: the flag, never a status move.
  assert.equal(pm.filter(x=>x.startsWith("ติดปัญหา")).length,1);
  assert.ok(!items(menu("manager","done")).some(x=>x.startsWith("ติดปัญหา")));
  assert.ok(!items(menu("manager","in_progress",null)).some(x=>x.startsWith("ติดปัญหา")));
  assert.equal(labels.flagLabel(true),"แก้/ปลดป้ายติดปัญหา");
});
