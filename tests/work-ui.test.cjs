// Stage B Work UI: words, view selectors and static markup. No database, no browser.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const {createLoader}=require("./work-ui-load.cjs");
const load=createLoader();
const labels=load("lib/work-labels.ts");
const board=load("lib/work-board.ts");
const {nextWorkStatuses}=load("lib/work-commands.ts");
// Values from the VM realm: compare as plain JSON.
const same=(a,b,m)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b,m);
const h=(c,p)=>renderToStaticMarkup(React.createElement(c,p));

const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const week="2026-12-21",today="2026-12-23";
const dates=Array.from({length:7},(_,i)=>new Date(Date.parse(week+"T00:00:00Z")+i*86400000).toISOString().slice(0,10));
const pm=id(1),ann=id(2),bee=id(3),cat=id(4),project=id(9);
function row(employeeId,label,planned,available,overDay=-1){
 return {employeeId,label,availableMinutes:available,plannedMinutes:planned,reportedMinutes:0,unplannedMinutes:0,pendingMinutes:0,taskHours:{},overloaded:available!==null&&(planned>available||overDay>=0),
  days:dates.map((date,i)=>({date,availableMinutes:available===null?null:i<5?available/5:0,plannedMinutes:i===overDay?600:0,reportedMinutes:0,overloaded:i===overDay?true:available===null?null:false,blocks:[]}))};
}
const person=(pid,label,extra={})=>({id:pid,label,planned:[],...extra});
function task(n,status,extra={}){
 const tid=id(100+n);
 return {card:{id:tid,projectId:project,projectName:"Fixture project",title:"Task "+n,status,blocked:status==="blocked",estimateMinutes:120,dueDate:"2026-12-24",overdue:false,stale:false,assigneeCount:1,plannedMinutes:0,reportedMinutes:0,...extra.card},
  option:{id:tid,label:"Task "+n,title:"Task "+n,status,statusSet:extra.set??"legacy",minutes:120,start:"",due:"2026-12-24T18:00",allowed:extra.allowed??["status"],employees:{assign:extra.assign??[],unassign:[],plan:[]},reported:[]},people:extra.people??[ann]};
}
function workspace(mode="manager",list=[task(1,"ready",{people:[pm]}),task(2,"review"),task(3,"blocked",{people:[bee]}),task(4,"backlog",{people:[],card:{assigneeCount:0,dueDate:"2026-12-22"},allowed:["status","assign"],assign:[person(ann,"Ann"),person(bee,"Bee"),person(cat,"Cat")]})]){
 const tasks=list.map(t=>t.card);
 return {state:"ready",actorId:mode==="manager"?pm:ann,projectId:project,weekStart:week,statusSet:"legacy",
  model:{state:"ready",mode,projects:[{id:project,name:"Fixture project"}],tasks,unassigned:mode==="manager"?tasks.filter(t=>t.assigneeCount===0):[],workload:[],dueThisWeek:3,overloaded:1,unknownCapacity:0,reportedByEmployee:[]},
  form:{mode,statusSet:"legacy",schemaVersion:0,projects:[{id:project,label:"Fixture project"}],tasks:list.map(t=>t.option),today,createPeople:mode==="manager"?[person(ann,"Ann"),person(bee,"Bee"),person(cat,"Cat")]:[]},
  rows:[row(ann,"Ann",600,2400,3),row(bee,"Bee",2700,2400),row(cat,"Cat",600,2400),row(pm,"Pm",null,null)],
  taskPeople:Object.fromEntries(list.map(t=>[t.card.id,t.people]))};
}

test("status words and kanban columns follow spec B2/B6",()=>{
 // P1-00: words for both status sets (legacy 8 + Workroom 8, 4 shared).
 same(Object.keys(labels.STATUS_LABEL).sort(),["approved","backlog","blocked","cancelled","changes_requested","done","in_progress","ready","review","revision","todo","waiting"]);
 assert.equal(labels.statusLabel("review"),"รอตรวจ");assert.equal(labels.statusLabel("revision"),"ส่งกลับแก้");
 const col=s=>labels.kanbanColumn(s);
 same(["backlog","ready","blocked"].map(col),["todo","todo","todo"]);
 assert.equal(col("in_progress"),"doing");same(["review","revision"].map(col),["review","review"]);
 same(["approved","done"].map(col),["done","done"]);
 same(labels.KANBAN_COLUMNS.map(c=>c.label),["ต้องทำ","กำลังทำ","รอตรวจ","เสร็จ"]);
});
test("card buttons come only from nextWorkStatuses and never add a transition",()=>{
 const a=(m,s)=>labels.statusActions(m,s);
 const primary=(m,s)=>a(m,s).primary?.label??null;
 assert.equal(primary("employee","backlog"),"พร้อมทำ");assert.equal(primary("employee","ready"),"เริ่ม ▶");
 assert.equal(primary("employee","in_progress"),"ส่งตรวจ");assert.equal(primary("employee","revision"),"แก้ต่อ");
 assert.equal(primary("employee","blocked"),"กลับมาทำ");
 assert.equal(primary("employee","review"),null);assert.equal(a("employee","review").waiting,"รอหัวหน้าตรวจ");
 assert.equal(primary("manager","review"),"ผ่าน ✓");same(a("manager","review").secondary.map(x=>x.label),["ส่งกลับแก้"]);
 assert.equal(primary("manager","approved"),"ปิดงาน");assert.equal(primary("manager","done"),null);
 assert.equal(a("employee","blocked").secondary[0].label,"กลับไปพร้อมทำ");
 for(const mode of ["employee","manager"])for(const s of Object.keys(labels.STATUS_LABEL)){
  const x=a(mode,s),moves=[x.primary,...x.secondary,x.block].filter(Boolean).map(m=>m.status);
  for(const m of moves)assert.ok(nextWorkStatuses(mode,s).includes(m),mode+" "+s+"→"+m);
  if(mode==="employee")assert.ok(!moves.some(m=>["approved","done","revision"].includes(m)));
 }
});
test("hours, due words, week range and load words",()=>{
 assert.equal(labels.hoursText(90),"1.5 ชม.");assert.equal(labels.hoursText(null),"ไม่ทราบ");assert.equal(labels.hoursText(0),"0 ชม.");assert.equal(labels.hoursText(20),"20 น.");
 assert.equal(labels.hoursToMinutes("1.25"),75);assert.equal(labels.hoursToMinutes("0.5"),30);assert.equal(labels.hoursToMinutes("abc"),null);assert.equal(labels.hoursToMinutes("-1"),null);
 same(labels.dueWords("2026-12-23",today),{text:"วันนี้",overdue:false});
 assert.equal(labels.dueWords("2026-12-24",today).text,"พรุ่งนี้");
 assert.equal(labels.dueWords("2026-12-25",today).text,"ศ. 25 ธ.ค.");
 same(labels.dueWords("2026-12-21",today),{text:"เลยกำหนด 2 วัน",overdue:true});
 assert.equal(labels.dueWords("2026-12-21",today,true).overdue,false);
 assert.equal(labels.weekRange("2026-12-21",today),"21–27 ธ.ค.");
 assert.equal(labels.weekRange("2026-12-28",today),"28 ธ.ค. – 3 ม.ค. 2570");
 assert.equal(labels.weekName("2026-12-28","2026-12-21"),"สัปดาห์หน้า");assert.equal(labels.weekName("2026-12-21","2026-12-21"),"สัปดาห์นี้");
 const l=(p,av,d)=>labels.loadInfo(p,av,d).label;
 assert.equal(l(60,100),"รับเพิ่มได้");assert.equal(l(70,100),"กำลังดี");assert.equal(l(100,100),"กำลังดี");assert.equal(l(101,100),"ล้นแล้ว");
 assert.equal(l(null,100),"ยังประเมินไม่ได้");assert.equal(l(50,100,[{date:"2026-12-24",overloaded:true}]),"ล้นวันพฤ.");
 assert.equal(labels.assignWarning(2300,2400,[],240,"สัปดาห์นี้"),"อาจล้นสัปดาห์นี้ 2.33 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน (เฉพาะโปรเจกต์นี้)");
 assert.equal(labels.assignWarning(2500,2400,[],240,"สัปดาห์นี้"),"ล้นแล้วสัปดาห์นี้ · รวมงานนี้เกิน 5.67 ชม. · ครั้งนี้เพิ่ม 4 ชม. (เฉพาะโปรเจกต์นี้)");
 assert.equal(labels.userMessage("QA disabled"),"ระบบงานยังไม่เปิดใช้");
});
test("employees only get งานฉัน; managers start on งานถึงไหน (P1-03)",()=>{
 same(board.viewsFor("employee"),["mine"]);same(board.viewsFor("manager"),["progress","mine","team"]);
 for(const v of [undefined,"team","queue","progress","mine","x"])assert.equal(board.resolveView("employee",v),"mine");
 assert.equal(board.resolveView("manager",undefined),"progress");assert.equal(board.resolveView("manager","x"),"progress");
 // An old link to the queue tab opens "งานถึงไหน" (its "ยังไม่มีคนทำ" group).
 assert.equal(board.resolveView("manager","queue"),"progress");assert.equal(board.resolveView("manager","team"),"team");
});
test("team: overloaded first, counts, filters; queue by due; assign by most room",()=>{
 const w=workspace();
 same(board.teamPeople(w).map(p=>p.row.label),["Bee","Ann","Cat","Pm"]);
 same(board.teamPeople(w).map(p=>p.load.label),["ล้นแล้ว","ล้นวันพฤ.","รับเพิ่มได้","ยังประเมินไม่ได้"]);
 same(board.teamCounts(w),{due:3,over:2,risk:0,blocked:1,waiting:1});
 same(board.filterTeam(board.teamPeople(w),"blocked",week).map(p=>p.row.label),["Bee"]);
 same(board.queueTasks(w).map(t=>t.title),["Task 4"]);
 same(board.assignCandidates(w,board.queueTasks(w)[0]).map(c=>c.label),["Ann","Cat","Bee"]);
 // PM "งานฉัน": own assignments plus work waiting for their check.
 same(board.mineTasks(w).map(t=>t.title).sort(),["Task 1","Task 2"]);
});
test("board renders four columns, tabs, and role-correct buttons",()=>{
 const {WorkBoard}=load("components/work/WorkBoard.tsx");
 const props=(mode,w)=>({mode,tasks:board.mineTasks(w),today,disabled:false,pending:null,popped:null,move(){},open(){},report(){}});
 const staff=workspace("employee",[task(1,"ready"),task(2,"review"),task(3,"blocked")]);
 const html=h(WorkBoard,props("employee",staff));
 assert.equal((html.match(/role="tabpanel"/g)||[]).length,4);assert.match(html,/role="tablist"/);
 assert.match(html,/เริ่ม ▶/);assert.match(html,/รอหัวหน้าตรวจ/);assert.match(html,/กลับมาทำ/);assert.doesNotMatch(html,/ผ่าน ✓/);
 assert.match(html,/พรุ่งนี้/);assert.match(html,/2 ชม\./);
 const lead=h(WorkBoard,props("manager",workspace()));assert.match(lead,/ผ่าน ✓/);assert.match(lead,/ส่งกลับแก้/);
 assert.match(h(WorkBoard,{...props("employee",staff),tasks:[]}),/โต๊ะว่าง ☕ ยังไม่มีงานในสัปดาห์นี้/);
});
test("team grid shows words, plan / ready, and company holidays without scores",()=>{
 const {WorkTeam}=load("components/work/WorkTeam.tsx");
 const w=workspace();
 const html=h(WorkTeam,{people:board.teamPeople(w),counts:board.teamCounts(w),focus:board.teamFocus(w),weekStart:week,week:"สัปดาห์นี้",today,onOpen(){},onQueue(){}});
 for(const chip of ["ล้น 2","ติดปัญหา 1"])assert.match(html,new RegExp("</span>"+chip+"</button>"));
 assert.doesNotMatch(html,/อาจล้น 0|ส่งสัปดาห์นี้ 3/,"zero chips and the due chip stay hidden");
 assert.match(html,/ทำอันนี้ก่อน · ติดปัญหา/);assert.match(html,/ยังไม่มีคนทำ/);
 assert.match(html,/<table/);assert.match(html,/<article/);assert.match(html,/แผน 10 ชม\. \/ พร้อม 8 ชม\./);assert.match(html,/ป้ายในหน้านี้หมายถึงอะไร/);
 assert.ok(html.indexOf("Bee")<html.indexOf("Ann"));assert.doesNotMatch(html,/คะแนน|อันดับ|score/i);
 const {WorkWeeklyGrid}=load("components/work/WorkWeeklyGrid.tsx");
 const nyw="2026-12-28",ny=board.teamPeople({...w,rows:[row(ann,"Ann",0,2400)].map(r=>({...r,days:r.days.map((d,i)=>({...d,date:new Date(Date.parse(nyw+"T00:00:00Z")+i*86400000).toISOString().slice(0,10)}))}))});
 assert.match(h(WorkWeeklyGrid,{people:ny,weekStart:nyw,today}),/หยุดบริษัท 1 วัน/);
});
test("sheets use hours, due date first with 18:00 default, and daily-total time",()=>{
 const sheets=load("components/work/WorkSheets.tsx");
 const w=workspace();
 const create=h(sheets.CreateSheet,{projects:w.form.projects,projectId:project,run:async()=>null,onClose(){},today});
 assert.match(create,/name="hours"/);assert.match(create,/step="0.25"/);assert.match(create,/type="date"/);assert.match(create,/value="18:00"/);assert.doesNotMatch(create,/นาที\)/);
 const t={...board.boardTasks(w)[0],option:{...board.boardTasks(w)[0].option,allowed:["status","report"],status:"in_progress"},status:"in_progress"};
 const report=h(sheets.ReportForm,{task:t,today,run:async()=>null,done(){}});
 for(const s of ["30 น.","1 ชม.","2 ชม.","อื่น ๆ","รวมเวลาของวันนี้"])assert.match(report,new RegExp(s));assert.match(report,new RegExp('max="'+today+'"'));
 const q=board.queueTasks(w)[0];
 const assign=h(sheets.AssignSheet,{task:q,candidates:board.assignCandidates(w,q),week:"สัปดาห์นี้",run:async()=>null,onClose(){}});
 assert.match(assign,/มอบงาน/);assert.match(assign,/value="2"/);assert.ok(assign.indexOf("Ann")<assign.indexOf("Bee"));
 const detail=h(sheets.TaskSheet,{task:q,mode:"manager",today,weekStart:week,people:[],disabled:false,run:async()=>null,move(){},assign(){},onClose(){}});
 assert.match(detail,/role="dialog"/);assert.match(detail,/มอบหมาย/);assert.match(detail,/ประมาณการทั้งงาน/);
 const own=h(sheets.TaskSheet,{task:{...q,option:{...q.option,allowed:["status"]}},mode:"employee",today,weekStart:week,people:null,disabled:false,run:async()=>null,move(){},assign(){},onClose(){}});
 assert.doesNotMatch(own,/มอบหมาย|ถอนผู้รับผิดชอบ|เปลี่ยนกำหนดส่ง/);
});
test("workspace: employee sees no team or queue, even when asked; manager sees view tabs",()=>{
 const {WorkProjectWorkspace}=load("components/work/WorkProjectWorkspace.tsx");
 const base={submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};
 const staff=h(WorkProjectWorkspace,{...base,initial:workspace("employee",[task(1,"ready")]),view:"team"});
 assert.doesNotMatch(staff,/aria-label="มุมมอง"/);assert.doesNotMatch(staff,/กรองคน|ทำอันนี้ก่อน|คิวรอคนรับ|Bee/);assert.match(staff,/คอลัมน์งาน/);
 const lead=h(WorkProjectWorkspace,{...base,initial:workspace()});
 assert.match(lead,/aria-label="มุมมอง"/);assert.match(lead,/aria-selected="true"[^>]*>งานถึงไหน/);assert.match(lead,/data-work-progress=""/);
 const team=h(WorkProjectWorkspace,{...base,initial:workspace(),view:"team"});
 assert.match(team,/aria-selected="true"[^>]*>ทีม/);assert.match(team,/aria-label="กรองคน"/);assert.match(team,/ทำอันนี้ก่อน/);
 assert.match(lead,/\+ งานใหม่/);assert.match(lead,/aria-live="polite"/);
 assert.match(h(WorkProjectWorkspace,{...base,initial:{state:"unavailable"}}),/โหลดข้อมูลไม่สำเร็จ/);
});

// ---------- RAINBOW work-board-simplify ----------
test("simplify #1: one thing first, in order blocked → over → waiting → risk → due; calm when nothing is urgent",()=>{
 const w=workspace();
 same(board.teamFocus(w).map(f=>f.kind),["blocked","over","waiting","due"]);
 const f=board.teamFocus(w);assert.equal(f[0].task.title,"Task 3");assert.equal(f[1].person.row.label,"Bee");assert.equal(f[1].overMinutes,300);assert.equal(f[1].count,2);
 const {FocusCard}=load("components/work/WorkTeam.tsx");
 const props={names:()=>"Bee",today,week:"สัปดาห์นี้",onOpen(){},onQueue(){},onPerson(){},onDue(){}};
 const html=h(FocusCard,{...props,focus:f});
 assert.match(html,/data-work-focus="blocked"/);assert.match(html,/ทำอันนี้ก่อน · ติดปัญหา/);assert.match(html,/เปิดงานนี้/);
 assert.equal((html.match(/border-t border-sand py-2/g)||[]).length,2,"at most 2 next rows");
 const calm=board.teamFocus({...w,model:{...w.model,tasks:[w.model.tasks[0]],unassigned:[]},rows:[row(ann,"Ann",600,2400)]});
 assert.ok(!calm.some(x=>board.URGENT_FOCUS.includes(x.kind)));
 const c=h(FocusCard,{...props,focus:calm});
 assert.match(c,/data-work-focus="calm"/);assert.match(c,/ทีมเดินงานได้ตามแผน/);assert.doesNotMatch(c,/ทำอันนี้ก่อน/);
});
test("simplify #2/#5: an empty project shows the first-task card and hides the floating button; empty words depend on the filter",()=>{
 const {WorkProjectWorkspace}=load("components/work/WorkProjectWorkspace.tsx");
 const base={submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};
 const w=workspace("manager",[]);
 assert.ok(board.projectIsEmpty(w));assert.ok(!board.projectIsEmpty(workspace()));
 const first=h(WorkProjectWorkspace,{...base,initial:w});
 assert.match(first,/data-work-progress="empty"/);assert.match(first,/\+ สร้างงานแรก/);assert.doesNotMatch(first,/\+ งานใหม่/);
 const html=h(WorkProjectWorkspace,{...base,initial:w,view:"team"});
 assert.match(html,/โปรเจกต์นี้ยังไม่มีงาน/);assert.match(html,/\+ สร้างงานแรก/);assert.match(html,/ขั้นตอนเริ่มโปรเจกต์/);
 assert.match(html,/ยังไม่มีงานให้สรุป/);assert.doesNotMatch(html,/\+ งานใหม่/);assert.doesNotMatch(html,/role="group" aria-label="กรองคน"/);
 const {PeopleCards,TEAM_FILTER_EMPTY}=load("components/work/WorkWeeklyGrid.tsx");
 assert.match(h(PeopleCards,{people:[],weekStart:week,week:"สัปดาห์นี้",today,onOpen(){}}),/ยังไม่มีงานให้สรุป/);
 assert.match(h(PeopleCards,{people:[],weekStart:week,week:"สัปดาห์นี้",today,onOpen(){},emptyText:TEAM_FILTER_EMPTY}),/ไม่มีคนตรงกับตัวกรองนี้/);
});
test("simplify #6/#8: no duplicate visible project title; person cards say hours in words with the nearest task",()=>{
 const {WorkProjectWorkspace}=load("components/work/WorkProjectWorkspace.tsx");
 const base={submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};
 const html=h(WorkProjectWorkspace,{...base,initial:workspace(),toolbar:React.createElement("nav",null,"TOOLBAR")});
 assert.match(html,/<h1 class="sr-only">งาน<\/h1>/);
 assert.equal((html.match(/Fixture project<\/p>/g)||[]).length,0,"the project select is the visible heading");
 assert.match(html,/TOOLBAR/);assert.match(html,/>✨ ลูกเล่น</);
 const team=h(load("components/work/WorkWeeklyGrid.tsx").PeopleCards,{people:board.teamPeople(workspace()),weekStart:week,week:"สัปดาห์นี้",today,onOpen(){}});
 assert.match(team,/งาน 45 \/ 40 ชม\./);assert.match(team,/เกิน 5 ชม\./);assert.match(team,/⚠ ติดปัญหา · <\/em>Task 3/);assert.match(team,/ดูรายวัน ▾/);
});
test("PR81 A/B/C/D: no scope on cards, the daily table shows ▾/▴, same-rank people by work hours, count pill (P1-03: on งานถึงไหน)",()=>{
 const grid=load("components/work/WorkWeeklyGrid.tsx");
 const many=board.teamPeople({...workspace(),rows:[row(ann,"Amy",480,2400),row(bee,"Zed",2100,2400),row(cat,"Kay",2100,2400)]});
 same(many.map(p=>p.row.label),["Kay","Zed","Amy"],"most work hours first, then by name");
 same(many.map(p=>p.load.label),["กำลังดี","กำลังดี","รับเพิ่มได้"]);
 const cards=h(grid.PeopleCards,{people:many,weekStart:week,week:"สัปดาห์นี้",today,onOpen(){}});
 assert.doesNotMatch(cards,/เฉพาะโปรเจกต์นี้/);
 const fold=h(grid.WeekTableDetails,{children:"x"});
 assert.match(fold,/<details[^>]*class="group hidden[^"]*lg:block"/);
 assert.match(fold,/ตารางรายวันทั้งทีม<span aria-hidden="true" data-fold="closed" class="group-open:hidden">▾<\/span><span aria-hidden="true" data-fold="open" class="hidden group-open:inline">▴<\/span><\/summary>/);
 const {WorkProjectWorkspace}=load("components/work/WorkProjectWorkspace.tsx");
 const html=h(WorkProjectWorkspace,{submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"}),initial:workspace()});
 // blocked (Task 3) + waiting for a check (Task 2)
 assert.match(html,/>งานถึงไหน <span data-work-progress-count="" aria-label="ต้องดู 2 งาน" class="[^"]*bg-brand[^"]*">2<\/span><\/button>/);
 const calm=workspace("manager",[task(1,"ready",{people:[pm]})]);
 assert.doesNotMatch(h(WorkProjectWorkspace,{submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"}),initial:calm}),/data-work-progress-count/);
});
