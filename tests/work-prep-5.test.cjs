// WORK-PREP-5 (RAINBOW's round-5 Preview check of #36): the task sheet names the viewed week for
// plan and report hours (R5-2), the assign warning sits in a live region tied to the hours box
// (R5-3), "ยังไม่ลงวัน" never breaks (R5-1), focus stays on the undo bar and comes back to the task
// (R5-4), smoother warning words and the app's own text for bad hours (R5-5), and the "ค่าเริ่มต้น"
// hint says what the box really starts at (R5-6). Counting rules are unchanged. No database, no browser.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
const {createLoader}=require("./work-ui-load.cjs");
const load=createLoader();
const labels=load("lib/work-labels.ts");
const board=load("lib/work-board.ts");
const {decodeProjectSnapshot:decode}=load("lib/work-project-snapshot.ts");
const {buildWorkWorkspace:build}=load("lib/work-workspace.ts");
const sheets=load("components/work/WorkSheets.tsx");
const {WorkTaskFacts}=load("components/work/WorkTaskOverview.tsx");
const h=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
const text=html=>html.replace(/<[^>]+>/g,"");
const src=f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8");
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const P=" (เฉพาะโปรเจกต์นี้)";
const KT=s=>Array.from(labels.keepTogether(s)); // vm-realm array -> this realm

const actor=id(1),staff=id(2),project=id(3),doing=id(4),waiting=id(7);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const datesOf=w=>Array.from({length:7},(_,i)=>new Date(Date.parse(w+"T00:00:00Z")+i*86400000).toISOString().slice(0,10));
const t=(tid,status,title)=>({id:tid,project_id:project,title,status,estimate_minutes:600,start_at:null,due_at:"2026-12-11T10:00:00Z",updated_at:now,created_by:actor,self_editable:false});
// staff: 120 on Monday of 600 available + 720 pending → อาจล้น
function raw(){return {complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],
 tasks:[t(doing,"in_progress","Fixture doing"),t(waiting,"ready","Fixture ready")],
 memberIds:[actor,staff],roster:[actor,staff].map((employee_id,i)=>({employee_id,label:"Fixture "+["A","B"][i],assignable:true})),
 assignments:[{task_id:doing,employee_id:staff,allocation_minutes:600},{task_id:waiting,employee_id:staff,allocation_minutes:240}],
 days:[{task_id:doing,employee_id:staff,work_date:week,planned_minutes:120}],reported:[]};}
const cap=w=>({complete:true,schedule:[actor,staff].flatMap(employee_id=>datesOf(w).map((work_date,i)=>({employee_id,work_date,scheduled_minutes:i<5?120:0}))),leave:[],holidays:datesOf(w).map(date=>({date,closed:false}))});
const read=()=>build(decode(raw(),project,actor,week,now),week,now,cap(week));
const assignTask=(allocationMinutes,estimateMinutes=600)=>({id:waiting,title:"Fixture ready",estimateMinutes,option:{employees:{assign:[{id:staff,label:"Fixture B",planned:[],allocationMinutes}]}}});
const assignHtml=(task,w="สัปดาห์หน้า")=>h(sheets.AssignSheet,{task,candidates:board.assignCandidates(read(),task),week:w,run:async()=>null,onClose(){}});
const facts=html=>[...html.matchAll(/<dt[^>]*>([^<]*)<\/dt>/g)].map(m=>m[1]);
const card={id:doing,projectId:project,projectName:"Fixture only",title:"Fixture doing",status:"in_progress",dueDate:"2026-12-11",estimateMinutes:600,plannedMinutes:600,reportedMinutes:60,assigneeCount:1,stale:false};

// ---------- R5-2 ----------
test("R5-2: plan and report facts name the viewed week, never a fixed สัปดาห์นี้",()=>{
 for(const [viewed,name] of [["2026-12-14","สัปดาห์หน้า"],["2026-11-30","สัปดาห์ก่อน"],["2026-12-07","สัปดาห์นี้"],["2027-01-11","สัปดาห์ 11–17 ม.ค. 2570"]]){
  const w=labels.weekPhrase(viewed,"2026-12-07");
  assert.equal(w,name);
  const dts=facts(h(WorkTaskFacts,{task:card,today:"2026-12-10",people:null,week:w}));
  assert.ok(dts.includes("แผน"+name),dts.join(" | "));
  assert.ok(dts.includes("รายงาน"+name),dts.join(" | "));
  if(name!=="สัปดาห์นี้")assert.ok(!dts.some(d=>d.includes("สัปดาห์นี้")),"no สัปดาห์นี้ while viewing "+name);
 }
 // The numbers themselves are unchanged; only the labels follow the week.
 const html=h(WorkTaskFacts,{task:card,today:"2026-12-10",people:null,week:"สัปดาห์หน้า"});
 assert.match(text(html),/แผนสัปดาห์หน้า10 ชม\./);assert.match(text(html),/รายงานสัปดาห์หน้า1 ชม\./);
});
test("R5-2: the task sheet passes the workspace week down to the facts",()=>{
 const task={...card,people:[],option:{allowed:[],employees:{assign:[],plan:[],unassign:[]},reported:[]}};
 const html=h(sheets.TaskSheet,{task,mode:"manager",today:"2026-12-10",weekStart:"2026-12-14",week:"สัปดาห์หน้า",people:[],disabled:false,run:async()=>null,move(){},assign(){},onClose(){}});
 assert.ok(facts(html).includes("แผนสัปดาห์หน้า"));assert.doesNotMatch(html,/แผนสัปดาห์นี้|รายงานสัปดาห์นี้/);
 const ws=src("components/work/WorkProjectWorkspace.tsx");
 assert.match(ws,/<TaskSheet [^>]*week=\{week\}/,"workspace hands its weekPhrase to TaskSheet");
 assert.match(ws,/const week = weekPhrase\(data\.weekStart, data\.todayWeek\)/);
});

// ---------- R5-3 ----------
test("R5-3: the assign warning is inside a polite live region tied to the hours box",()=>{
 const html=assignHtml(assignTask(null));
 const live=html.match(/<div id="work-assign-check" aria-live="polite" aria-atomic="true" data-assign-live="">(.*?)<\/div>/);
 assert.ok(live,"live region present");
 assert.match(live[1],/data-assign-warning=""/,"warning rendered inside it");
 assert.match(html,/<input(?=[^>]*name="hours")[^>]*aria-describedby="work-assign-check"/);
 // The region exists even with no warning, so the first warning is still announced.
 const quiet=assignHtml({...assignTask(null),option:{employees:{assign:[]}}}); // nobody chosen yet = no warning
 assert.match(quiet,/<div id="work-assign-check" aria-live="polite"[^>]*><\/div>/);
 assert.doesNotMatch(quiet,/data-assign-warning/);
});

// ---------- R5-1 ----------
test("R5-1: “ยังไม่ลงวัน” / “ลงวัน” never break across lines",()=>{
 assert.deepEqual(KT("อาจล้นสัปดาห์หน้า 3 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน"+P),
  ["อาจล้นสัปดาห์หน้า ","3 ชม."," ถ้ารวมชั่วโมงที่","ยังไม่ลงวัน"," ","(เฉพาะโปรเจกต์นี้)",""]);
 assert.deepEqual(KT("ลงวัน 2 ชม."),["","ลงวัน"," ","2 ชม.",""]);
 assert.deepEqual(KT("ล้นวันจ. อยู่แล้ว"),["ล้นวันจ. อยู่แล้ว"],"ล้นวัน is a different word");
 const note=assignHtml(assignTask(null)).match(/<p role="note" data-assign-warning=""[^>]*>(.*?)<\/p>/);
 assert.ok(note);
 assert.match(note[1],/<span class="whitespace-nowrap">ยังไม่ลงวัน<\/span>/);
 assert.match(text(note[1]),/ถ้ารวมชั่วโมงที่ยังไม่ลงวัน/,"plain text unchanged for screen readers");
});

// ---------- R5-4 ----------
test("R5-4: the undo bar takes focus, Esc undoes, and focus comes back to the task",()=>{
 const ws=src("components/work/WorkProjectWorkspace.tsx");
 assert.match(ws,/<button ref=\{undoButton\} type="button" onClick=\{undo\}/);
 assert.match(ws,/if \(pendingId\) \{[\s\S]*?undoButton\.current\?\.focus\(\);/,"focus moves to เลิกทำ when a move starts");
 assert.match(ws,/onKeyDown=\{e => \{ if \(e\.key === "Escape"\) \{ e\.preventDefault\(\); undo\(\); \} \}\}/,"Esc on the bar = เลิกทำ");
 assert.match(ws,/\[data-task-card="' \+ back\.taskId \+ '"\] button/,"falls back to the task card");
 assert.match(ws,/if \(active && active !== document\.body && active\.isConnected\) return;/,"never steals focus the person moved");
 assert.match(ws,/focus\(\{ preventScroll: !back\.undone \}\)/,"a saved move does not scroll the board");
 assert.match(ws,/function undo\(\) \{\n    if \(returnTo\.current\) returnTo\.current\.undone = true;/);
 // The 4-second window itself is unchanged.
 assert.match(ws,/const UNDO_MS = 4000;/);
});

// ---------- R5-5 ----------
test("R5-5: same hours read as one phrase; a date range keeps its space",()=>{
 const W=labels.assignWarning;
 assert.equal(W(120,600,[],0,"สัปดาห์หน้า",720),"อาจล้นสัปดาห์หน้าอยู่แล้ว 4 ชม. · ครั้งนี้ไม่เพิ่มชั่วโมง"+P);
 assert.match(W(120,600,[],0,labels.weekPhrase("2027-01-11","2026-12-07"),660),/^อาจล้นสัปดาห์ 11–17 ม\.ค\. 2570 อยู่แล้ว 3 ชม\./);
 assert.match(W(120,600,[],0,labels.weekPhrase("2026-12-21","2026-12-07"),660),/^อาจล้นสัปดาห์ 21–27 ธ\.ค\. อยู่แล้ว 3 ชม\./);
 assert.doesNotMatch(W(120,600,[],0,"สัปดาห์นี้",660),/สัปดาห์นี้ อยู่แล้ว/);
});
test("R5-5: bad hours get the app's own Thai text instead of the browser's, and no load warning",()=>{
 const msg="ใส่ชั่วโมงเป็นตัวเลข ตั้งแต่ 0.25 ถึง 1680 ชม.";
 for(const v of ["-3","0","","0.1","abc","1680.25"])assert.equal(labels.assignHoursProblem(v),msg,JSON.stringify(v));
 for(const v of ["0.25","2","8","1680"])assert.equal(labels.assignHoursProblem(v),null,v);
 const html=assignHtml(assignTask(null,0));
 assert.match(html,/<form novalidate="">/i,"browser bubble off; the app checks on submit");
 assert.match(html,/data-assign-problem=""[^>]*>ใส่ชั่วโมงเป็นตัวเลข ตั้งแต่ 0\.25 ถึง 1680 ชม\./);
 assert.match(html,/aria-invalid="true"/);
 assert.doesNotMatch(html,/ครั้งนี้ไม่เพิ่มชั่วโมง|data-assign-warning/);
 assert.match(src("components/work/WorkSheets.tsx"),/if \(problem\) return setError\(problem\);/,"submit refuses with the same words");
});

// ---------- R5-6 ----------
test("R5-6: the ค่าเริ่มต้น hint matches the value the box starts with",()=>{
 assert.equal(labels.assignHoursHint(480),"ค่าเริ่มต้น = ชั่วโมงที่มอบไว้ตอนนี้ 8 ชม.");
 assert.equal(labels.assignHoursHint(null),"ค่าเริ่มต้น = ประมาณการของงาน");
 assert.equal(labels.assignHoursHint(undefined),"ค่าเริ่มต้น = ประมาณการของงาน");
 const held=assignHtml(assignTask(480));
 assert.match(held,/name="hours"[^>]*value="8"/);assert.match(held,/ค่าเริ่มต้น = ชั่วโมงที่มอบไว้ตอนนี้ 8 ชม\./);
 const fresh=assignHtml(assignTask(null));
 assert.match(fresh,/name="hours"[^>]*value="10"/);assert.match(fresh,/ค่าเริ่มต้น = ประมาณการของงาน/);
});

// ---------- scope ----------
test("WORK-PREP-5 keeps the counting rules: badge and warning still agree",()=>{
 for(const p of [0,180,600,601])for(const pend of [0,120,900])for(const add of [-120,0,60,600])for(const days of [[],[{date:week,overloaded:true}]]){
  const s=labels.assignWarning(p,600,days,add,"สัปดาห์หน้า",pend),b=labels.loadInfo(p,600,days,pend);
  if(b.rank===0)assert.ok(s&&s.startsWith(b.label),[p,pend,add,s].join("/"));
 }
});
