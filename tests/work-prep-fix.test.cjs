// WORK-PREP-1 review fixes: page gate render, pending (unscheduled) hours (A1),
// viewed-week wording (A2) and the "this project only" scope label (A3). No database, no browser.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const {createLoader}=require("./work-ui-load.cjs");
const load=createLoader();
const labels=load("lib/work-labels.ts");
const board=load("lib/work-board.ts");
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts");
const {buildWorkWorkspace:build}=load("lib/work-workspace.ts");
const h=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");

// ---------- page gate ----------
const NOT_FOUND="NEXT_NOT_FOUND_SENTINEL";
const PROD="https://bhvbkqcporxbfobehvns.supabase.co";
function pages(gate,env={}){
 const reads=[];
 const server=new Proxy({},{get:(_,name)=>async()=>{reads.push(String(name));throw Error("must not read "+String(name));}});
 const mocks={
  "next/navigation":{notFound:()=>{throw Error(NOT_FOUND);}},
  "@/lib/work-project-read-server":server,
  "@/lib/work-command-server":new Proxy({},{get:(_,name)=>async()=>{reads.push(String(name));throw Error("must not run "+String(name));}}),
  "@/lib/work-project-types-server":server,
  ...(gate?{"@/lib/work-preview-gate":{workEnabled:gate}}:{})
 };
 const l=createLoader(mocks,env);
 return {work:l("app/(app)/work/page.tsx").default,settings:l("app/(app)/work/settings/page.tsx").default,reads};
}
const props={searchParams:Promise.resolve({view:"team"})};
test("gate closed: /work and /work/settings are 404 before any data read",async()=>{
 const p=pages(()=>false);
 await assert.rejects(p.work(props),new RegExp(NOT_FOUND));
 await assert.rejects(p.settings(props),new RegExp(NOT_FOUND));
 assert.deepEqual(p.reads,[]);
});
test("real gate: production stays 404 without PEOPLE_WORK_LIVE=1, the exact DB URL and VERCEL_ENV=production",async()=>{
 const live={PEOPLE_WORK_LIVE:"1",NEXT_PUBLIC_SUPABASE_URL:PROD,VERCEL_ENV:"production",VERCEL:"1"};
 const closed=[{},{...live,PEOPLE_WORK_LIVE:undefined},{...live,PEOPLE_WORK_LIVE:"true"},{...live,NEXT_PUBLIC_SUPABASE_URL:PROD+"/"},{...live,VERCEL_ENV:undefined},{...live,VERCEL_ENV:"preview"},
  {PEOPLE_WORK_QA:"1",NEXT_PUBLIC_SUPABASE_URL:PROD,VERCEL_ENV:"preview"}];
 for(const env of closed){
  const p=pages(null,env);
  await assert.rejects(p.work(props),new RegExp(NOT_FOUND),JSON.stringify(env));
  await assert.rejects(p.settings(props),new RegExp(NOT_FOUND),JSON.stringify(env));
  assert.deepEqual(p.reads,[]);
 }
 // Control: with every condition met the gate opens and the page goes on to read (the mock refuses).
 const open=pages(null,live);
 await assert.rejects(open.work(props),/must not read/);
 await assert.rejects(open.settings(props),/must not read/);
});

// ---------- A1: pending hours ----------
const actor=id(1),staff=id(2),project=id(3),doing=id(4),closed=id(5),approved=id(6),waiting=id(7);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const datesOf=w=>Array.from({length:7},(_,i)=>new Date(Date.parse(w+"T00:00:00Z")+i*86400000).toISOString().slice(0,10));
const t=(tid,status,title)=>({id:tid,project_id:project,title,status,estimate_minutes:600,start_at:null,due_at:"2026-12-11T10:00:00Z",updated_at:now,created_by:actor,self_editable:false});
const raw={complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],
 tasks:[t(doing,"in_progress","Fixture doing"),t(closed,"done","Fixture done"),t(approved,"approved","Fixture approved"),t(waiting,"ready","Fixture ready")],
 memberIds:[actor,staff],roster:[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:staff,label:"Fixture B",assignable:true}],
 assignments:[{task_id:doing,employee_id:staff,allocation_minutes:600},{task_id:closed,employee_id:staff,allocation_minutes:900},{task_id:approved,employee_id:staff,allocation_minutes:300},{task_id:waiting,employee_id:staff,allocation_minutes:240}],
 days:[{task_id:doing,employee_id:staff,work_date:week,planned_minutes:120},{task_id:doing,employee_id:staff,work_date:"2026-12-15",planned_minutes:60}],reported:[]};
const cap=w=>({complete:true,schedule:[actor,staff].flatMap(employee_id=>datesOf(w).map((work_date,i)=>({employee_id,work_date,scheduled_minutes:i<5?120:0}))),leave:[],holidays:datesOf(w).map(date=>({date,closed:false}))});
const read=(w=week,n=now)=>build(decode(raw,project,actor,w,n),w,n,cap(w));
const rowOf=(w,e)=>w.rows.find(r=>r.employeeId===e);
test("A1: pending = assigned minus all scheduled days, open tasks only; closed work is not load",()=>{
 const w=read(),r=rowOf(w,staff);
 assert.equal(w.state,"ready");assert.equal(w.todayWeek,week);
 // doing: 600 - (120 + 60) = 420 · ready: 240 · done/approved never count.
 assert.equal(r.pendingMinutes,660);
 assert.ok(r.unplannedMinutes>r.pendingMinutes,"unplannedMinutes still includes closed tasks; pending must not");
 assert.equal(r.plannedMinutes,120);assert.equal(r.availableMinutes,600);
 // Next week still carries the backlog; a past week does not.
 assert.equal(rowOf(read("2026-12-14"),staff).pendingMinutes,660);
 assert.equal(rowOf(read("2026-11-30"),staff).pendingMinutes,0);
});
test("A1: load words, team order and assign order count planned + pending",()=>{
 const L=(p,a,pend)=>labels.loadInfo(p,a,[],pend);
 assert.equal(L(120,600).label,"รับเพิ่มได้");
 assert.equal(L(120,600,660).label,"อาจล้น");assert.equal(L(120,600,660).tone,"warn");assert.equal(L(120,600,660).rank,1);
 assert.equal(L(120,600,320).label,"กำลังดี");
 assert.equal(L(700,600,0).label,"ล้นแล้ว");assert.equal(L(0,0,60).label,"อาจล้น");
 const w=read();
 const ppl=board.teamPeople(w);
 assert.equal(ppl[0].row.employeeId,staff);assert.equal(ppl[0].load.label,"อาจล้น");
 assert.equal(board.teamCounts(w).over,0);assert.equal(board.teamCounts(w).risk,1);
 // Same planned hours, different pending: the one with less pending is offered first.
 const r=rowOf(w,staff),other=rowOf(w,actor);
 const fake={...w,rows:[{...r,employeeId:id(8),label:"Fixture C",pendingMinutes:400},{...r,employeeId:id(9),label:"Fixture D",pendingMinutes:0}]};
 const task={option:{employees:{assign:[{id:id(8),label:"Fixture C",planned:[]},{id:id(9),label:"Fixture D",planned:[]}]}}};
 // Name order alone would put C first; D has room once pending counts.
 assert.deepEqual(board.assignCandidates(fake,task).map(c=>c.label),["Fixture D","Fixture C"]);
 assert.equal(other.pendingMinutes,0);
 // Warning counts pending too: 120 planned + 660 pending + 60 new - 600 = 4 h over.
 assert.equal(labels.assignWarning(120,600,[],60,"สัปดาห์นี้",660),"อาจล้นสัปดาห์นี้ 4 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน · ครั้งนี้เพิ่ม 1 ชม. (เฉพาะโปรเจกต์นี้)");
 assert.equal(labels.assignWarning(120,600,[],60,"สัปดาห์นี้"),null);
});
test("A1: grid and team show +N ค้างยังไม่ลงวัน with a striped bar",()=>{
 const {WorkTeam}=load("components/work/WorkTeam.tsx");
 const w=read();
 const html=h(WorkTeam,{people:board.teamPeople(w),counts:board.teamCounts(w),focus:board.teamFocus(w),weekStart:week,week:"สัปดาห์นี้",today:"2026-12-10",onOpen(){},onQueue(){}});
 assert.match(html,/\+11 ชม\. ค้างยังไม่ลงวัน/);
 assert.match(html,/\+ งานค้าง 11 ชม\. ยังไม่ลงวัน/);
 assert.match(html,/data-load-pending="/);assert.match(html,/repeating-linear-gradient/);
 assert.match(html,/อาจล้น/);
});

// ---------- A2: viewed week in words ----------
test("A2: warnings and chips name the viewed week, not a fixed สัปดาห์นี้",()=>{
 assert.equal(labels.mondayOf("2026-12-31"),"2026-12-28");assert.equal(labels.mondayOf("2027-01-03"),"2026-12-28");assert.equal(labels.mondayOf("2026-12-28"),"2026-12-28");
 assert.equal(labels.weekPhrase("2027-01-04","2026-12-28"),"สัปดาห์หน้า");
 assert.equal(labels.weekPhrase("2026-12-28","2026-12-28"),"สัปดาห์นี้");
 assert.equal(labels.weekPhrase("2027-01-11","2026-12-28"),"สัปดาห์ 11–17 ม.ค. 2570");
 assert.equal(labels.assignWarning(2300,2400,[],240,"สัปดาห์หน้า"),"อาจล้นสัปดาห์หน้า 2.33 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน (เฉพาะโปรเจกต์นี้)");
 const sheets=load("components/work/WorkSheets.tsx");
 const w=read("2026-12-14");
 const task={id:waiting,title:"Fixture ready",estimateMinutes:600,option:{employees:{assign:[{id:staff,label:"Fixture B",planned:[]}]}}};
 const html=h(sheets.AssignSheet,{task,candidates:board.assignCandidates(w,task),week:"สัปดาห์หน้า",run:async()=>null,onClose(){}});
 assert.match(html,/ล้นสัปดาห์หน้า/);assert.doesNotMatch(html,/สัปดาห์นี้/);
 const {WorkTeam}=load("components/work/WorkTeam.tsx");
 const team=h(WorkTeam,{people:board.teamPeople(w),counts:board.teamCounts(w),focus:board.teamFocus(w),weekStart:"2026-12-14",week:"สัปดาห์หน้า",today:"2026-12-10",onOpen(){},onQueue(){}});
 assert.match(team,/ต้องส่งสัปดาห์หน้า|ทีมสัปดาห์หน้า/);assert.doesNotMatch(team,/สัปดาห์นี้/);assert.match(h(load("components/work/WorkTeam.tsx").TeamLegend,{week:"สัปดาห์หน้า"}),/จัดลงวันในสัปดาห์หน้า/);
});

// ---------- A3 (path 2): visible "this project only" ----------
test("A3: headers and warnings say (เฉพาะโปรเจกต์นี้); badges under them do not repeat it (RAINBOW PR81 A)",()=>{
 const {LoadBadge}=load("components/work/WorkWeeklyGrid.tsx");
 for(const [p,pend] of [[100,0],[450,0],[700,0]])assert.doesNotMatch(h(LoadBadge,{load:labels.loadInfo(p,600,[],pend)}),/เฉพาะโปรเจกต์นี้/);
 const {WorkTeam}=load("components/work/WorkTeam.tsx");
 const w=read();
 const html=h(WorkTeam,{people:board.teamPeople(w),counts:board.teamCounts(w),focus:board.teamFocus(w),weekStart:week,week:"สัปดาห์นี้",today:"2026-12-10",onOpen(){},onQueue(){}});
 assert.match(html,/data-work-scope="[^"]*"[^>]*>งานล้นอยู่บนสุด · \(เฉพาะโปรเจกต์นี้\)/);
 assert.equal((html.match(/เฉพาะโปรเจกต์นี้/g)||[]).length,2,"once in the team heading, once in the daily table header");
 assert.match(h(load("components/work/WorkTeam.tsx").TeamLegend,{week:"สัปดาห์นี้"}),/นับ\(เฉพาะโปรเจกต์นี้\) ยังไม่รวมงานจากโปรเจกต์อื่น/);
 assert.match(html,/แผน \/ พร้อม \(ชม\.\) <span class="block whitespace-nowrap font-normal">\(เฉพาะโปรเจกต์นี้\)/);
 assert.match(labels.assignWarning(0,60,[{date:"2026-12-10",overloaded:true}],0,"สัปดาห์นี้"),/^ล้นวันพฤ\. อยู่แล้ว \(เฉพาะโปรเจกต์นี้\)$/);
});
