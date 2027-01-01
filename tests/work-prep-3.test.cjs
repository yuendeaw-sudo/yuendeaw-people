// WORK-PREP-3 (round-3 review of #36): warning text that never breaks mid-word (R3-1), "ส่ง" before
// a due date (R3-2), one chip per person with day-over counted as over (R3-3), fewer hours lower the
// warning (R3-4), "ล้นแล้ว" instead of "จะล้น" (R3-5), "อาจ" in the wrong-password text (R3-6), a
// temporary read failure that still blocks but says "ระบบขัดข้อง" (SNOW layout.tsx:13), and the
// is_active check in getAccessContext (SNOW auth.ts:28). No database, no browser.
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
const text=html=>html.replace(/<[^>]+>/g,"");
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const same=(a,b,m)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b,m);

const actor=id(1),staff=id(2),project=id(3),doing=id(4),waiting=id(7),busy=id(8),dayer=id(9);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const datesOf=w=>Array.from({length:7},(_,i)=>new Date(Date.parse(w+"T00:00:00Z")+i*86400000).toISOString().slice(0,10));
const t=(tid,status,title,due="2026-12-11T10:00:00Z")=>({id:tid,project_id:project,title,status,estimate_minutes:600,start_at:null,due_at:due,updated_at:now,created_by:actor,self_editable:false});
// staff: 120 on days + 660 pending on 600 → อาจล้น · busy: 720 on days → ล้นแล้ว
// dayer: 180 on Monday only (120 that day) → ล้นวันจ. (week 180 / 600 is fine); its label sorts before busy
function raw(){return {complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],
 tasks:[t(doing,"in_progress","Fixture doing"),t(waiting,"ready","Fixture ready","2026-12-21T10:00:00Z")],
 memberIds:[actor,staff,busy,dayer],roster:[actor,staff,busy,dayer].map((employee_id,i)=>({employee_id,label:"Fixture "+["A","B","C","AA"][i],assignable:true})),
 assignments:[{task_id:doing,employee_id:staff,allocation_minutes:600},{task_id:waiting,employee_id:staff,allocation_minutes:240},{task_id:doing,employee_id:busy,allocation_minutes:720},{task_id:doing,employee_id:dayer,allocation_minutes:180}],
 days:[{task_id:doing,employee_id:staff,work_date:week,planned_minutes:120},{task_id:doing,employee_id:staff,work_date:"2026-12-15",planned_minutes:60},
  ...datesOf(week).slice(0,4).map(work_date=>({task_id:doing,employee_id:busy,work_date,planned_minutes:180})),
  {task_id:doing,employee_id:dayer,work_date:week,planned_minutes:180}],reported:[]};}
const cap=w=>({complete:true,schedule:[actor,staff,busy,dayer].flatMap(employee_id=>datesOf(w).map((work_date,i)=>({employee_id,work_date,scheduled_minutes:i<5?120:0}))),leave:[],holidays:datesOf(w).map(date=>({date,closed:false}))});
const read=()=>build(decode(raw(),project,actor,week,now),week,now,cap(week));
const P=" (เฉพาะโปรเจกต์นี้)";

// ---------- R3-1 ----------
test("R3-1: the assign warning keeps (เฉพาะโปรเจกต์นี้) and every “N ชม.” on one line",()=>{
 same(labels.keepTogether("อาจล้นสัปดาห์หน้า 26 ชม. · ครั้งนี้เพิ่ม 0.5 ชม."+P),["อาจล้นสัปดาห์หน้า ","26 ชม."," · ","ครั้งนี้","เพิ่ม ","0.5 ชม."," ","(เฉพาะโปรเจกต์นี้)",""]);
 const sheets=load("components/work/WorkSheets.tsx");
 const w=read();
 const task={id:waiting,title:"Fixture ready",estimateMinutes:600,option:{employees:{assign:[{id:staff,label:"Fixture B",planned:[],allocationMinutes:null}]}}};
 const html=h(sheets.AssignSheet,{task,candidates:board.assignCandidates(w,task),week:"สัปดาห์หน้า",run:async()=>null,onClose(){}});
 const note=html.match(/<p role="note" data-assign-warning=""[^>]*>(.*?)<\/p>/);
 assert.ok(note,"warning shown");
 // Screen readers and copy/paste still get one plain sentence.
 assert.equal(text(note[1]),"⚠︎ อาจล้นสัปดาห์หน้า 13 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน · ครั้งนี้เพิ่ม 10 ชม."+P+" · ยังมอบได้");
 assert.match(note[1],/<span class="whitespace-nowrap">\(เฉพาะโปรเจกต์นี้\)<\/span>/);
 assert.match(note[1],/<span class="whitespace-nowrap">13 ชม\.<\/span>/);assert.match(note[1],/<span class="whitespace-nowrap">10 ชม\.<\/span>/);
 assert.doesNotMatch(note[1].replace(/<span class="whitespace-nowrap">[^<]*<\/span>/g,""),/\d ชม\.|เฉพาะโปรเจกต์นี้/,"nothing left outside a kept piece");
 // Other places that show (เฉพาะโปรเจกต์นี้) keep it whole too.
 assert.match(html,/นับสัปดาห์หน้า <span class="whitespace-nowrap">\(เฉพาะโปรเจกต์นี้\)<\/span>/);
 const {LoadBadge}=load("components/work/WorkWeeklyGrid.tsx");
 // RAINBOW PR81 A: the badge says only the load words; the heading says (เฉพาะโปรเจกต์นี้) once.
 assert.doesNotMatch(h(LoadBadge,{load:labels.loadInfo(100,600)}),/เฉพาะโปรเจกต์นี้/);
 // A week with no short name keeps a space before "อยู่แล้ว".
 assert.match(labels.assignWarning(120,600,[],0,labels.weekPhrase("2027-01-11","2026-12-07"),660),/^อาจล้นสัปดาห์ 11–17 ม\.ค\. 2570 อยู่แล้ว 3 ชม\./);
});

// ---------- R3-2 ----------
test("R3-2: a due date in a task list says ส่ง, so it is not read as a planned day",()=>{
 same(labels.dueLabel("2026-12-21","2026-12-10"),{text:"ส่ง จ. 21 ธ.ค.",overdue:false});
 same(labels.dueLabel("2026-12-10","2026-12-10"),{text:"ส่งวันนี้",overdue:false});
 same(labels.dueLabel("2026-12-11","2026-12-10"),{text:"ส่งพรุ่งนี้",overdue:false});
 same(labels.dueLabel("2026-12-01","2026-12-10"),{text:"เลยกำหนด 9 วัน",overdue:true});
 same(labels.dueLabel(null,"2026-12-10"),{text:"ยังไม่กำหนดส่ง",overdue:false});
 const {WorkWeeklyGrid}=load("components/work/WorkWeeklyGrid.tsx");
 const html=h(WorkWeeklyGrid,{people:board.teamPeople(read()),weekStart:week,week:"สัปดาห์นี้",today:"2026-12-08"});
 const dues=[...html.matchAll(/data-task-due=""[^>]*>([^<]*)</g)].map(m=>m[1]);
 assert.ok(dues.length>=4,"task lists on desktop and mobile");
 for(const d of dues)assert.match(d,/^(ส่ง|เลยกำหนด|ยังไม่กำหนดส่ง)/,d);
 // Mobile line from the review: hours, then the due date with ส่ง.
 assert.match(text(html),/ค้าง 4 ชม\.ส่ง จ\. 21 ธ\.ค\./);
});

// ---------- R3-3 ----------
test("R3-3: ล้นแล้ว counts people over on a day too; อาจล้น only pending; one chip per person",()=>{
 const w=read(),people=board.teamPeople(w);
 const by=Object.fromEntries(people.map(p=>[p.row.employeeId,p.load.label]));
 assert.equal(by[busy],"ล้นแล้ว");assert.equal(by[dayer],"ล้นวันจ.");assert.equal(by[staff],"อาจล้น");
 same(people.slice(0,3).map(p=>p.row.employeeId),[busy,dayer,staff],"week over, then day over, then at risk");
 const counts=board.teamCounts(w);
 assert.equal(counts.over,2);assert.equal(counts.risk,1);
 const over=board.filterTeam(people,"over",week).map(p=>p.row.employeeId),risk=board.filterTeam(people,"risk",week).map(p=>p.row.employeeId);
 same(over,[busy,dayer]);same(risk,[staff]);
 assert.ok(!over.some(e=>risk.includes(e)),"never on both chips");
 // Same rule straight from the load words.
 assert.equal(labels.loadInfo(50,100,[{date:"2026-12-24",overloaded:true}]).rank,0);
 assert.equal(labels.loadInfo(50,100,[{date:"2026-12-24",overloaded:true}],80).rank,0,"day over wins over pending");
 assert.equal(labels.loadInfo(50,100,[],80).rank,1);
 const {WorkTeam,TeamLegend}=load("components/work/WorkTeam.tsx");
 const html=h(WorkTeam,{people,counts,focus:board.teamFocus(w),weekStart:week,week:"สัปดาห์นี้",today:"2026-12-10",onOpen(){},onQueue(){}});
 assert.match(html,/<\/span>ล้น 2<\/button>/);assert.match(html,/<\/span>อาจล้น 1<\/button>/);
 const legend=h(TeamLegend,{week:"สัปดาห์นี้"});
 assert.match(legend,/ชิป “ล้น” นับคนที่ล้นทั้งสัปดาห์และคนที่ล้นบางวัน/);
 assert.match(legend,/ชิป “อาจล้น” นับเฉพาะคนที่เกินเพราะชั่วโมงค้างยังไม่ลงวัน/);
 assert.doesNotMatch(html+legend,/นับทั้งคนที่อาจล้นและคนที่ล้นบางวัน/);
});

// ---------- R3-4 ----------
test("R3-4: fewer hours lower the warning; the cut is said; totals never go below zero",()=>{
 const W=labels.assignWarning;
 // 120 on days + 780 pending − 600 = 5 h over; cutting 4 h leaves 1 h.
 assert.equal(W(120,600,[],-240,"สัปดาห์นี้",780),"อาจล้นสัปดาห์นี้ 1 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน · ครั้งนี้ลด 4 ชม."+P);
 assert.equal(W(120,600,[],-300,"สัปดาห์นี้",780),null,"cut enough → no warning");
 // A cut only removes hours not on a day yet: this task had 1 h pending, so 4 h over stay over.
 assert.equal(W(120,600,[],-240,"สัปดาห์นี้",780,60),"อาจล้นสัปดาห์นี้ 4 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน · ครั้งนี้ลด 4 ชม. (ชั่วโมงที่ลงวันแล้วยังนับอยู่)"+P);
 // Pending never goes below zero: hours on days still count.
 assert.equal(W(700,600,[],-600,"สัปดาห์นี้",100),"ล้นแล้วสัปดาห์นี้ · ลดแล้วยังเกิน 1.67 ชม. · ครั้งนี้ลด 10 ชม. (ชั่วโมงที่ลงวันแล้วยังนับอยู่)"+P);
 for(const add of [-1e6,-600,-1])assert.doesNotMatch(String(W(0,600,[],add,"สัปดาห์นี้",0)),/-/,String(add));
 // Real sheet: Fixture B holds 4 h on "Fixture ready" (all pending); typing 2 h is a 2 h cut.
 let first=true;
 const R={...React,useState:init=>{if(init===null&&first){first=false;return ["2",()=>{}];}return React.useState(init);}};
 const sheets=createLoader({react:R})("components/work/WorkSheets.tsx");
 const w=read();
 const task={id:waiting,title:"Fixture ready",estimateMinutes:600,option:{employees:{assign:[{id:staff,label:"Fixture B",planned:[],allocationMinutes:240}]}}};
 const html=text(h(sheets.AssignSheet,{task,candidates:board.assignCandidates(w,task),week:"สัปดาห์นี้",run:async()=>null,onClose(){}}));
 assert.match(html,/อาจล้นสัปดาห์นี้ 1 ชม\. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน · ครั้งนี้ลด 2 ชม\. \(เฉพาะโปรเจกต์นี้\)/);
 assert.doesNotMatch(html,/ครั้งนี้ไม่เพิ่มชั่วโมง|อยู่แล้ว 3 ชม\./);
});

// ---------- R3-5 ----------
test("R3-5: someone already over gets ล้นแล้ว in the warning, like the badge; never จะล้น",()=>{
 const W=labels.assignWarning;
 assert.equal(W(700,600,[],60,"สัปดาห์นี้"),"ล้นแล้วสัปดาห์นี้ · รวมงานนี้เกิน 2.67 ชม. · ครั้งนี้เพิ่ม 1 ชม."+P);
 assert.equal(W(700,600,[],0,"สัปดาห์นี้"),"ล้นแล้วสัปดาห์นี้ เกิน 1.67 ชม. · ครั้งนี้ไม่เพิ่มชั่วโมง"+P);
 for(const p of [0,300,600,601,900])for(const pend of [0,120,900])for(const add of [-120,0,60,600]){
  const s=W(p,600,[],add,"สัปดาห์นี้",pend);
  assert.doesNotMatch(String(s),/จะล้น/,[p,pend,add].join("/"));
  if(s&&p>600)assert.equal(s.slice(0,7),labels.loadInfo(p,600,[],pend).label,"warning starts with the badge word");
 }
});

// ---------- R3-6 ----------
test("R3-6: the wrong-password text says อาจ like the closed-account text, and is the same for both",()=>{
 const m=load("lib/login-messages.ts");
 const invalid=m.translateAuthError("Invalid login credentials"),banned=m.translateAuthError("User is banned");
 assert.equal(invalid,banned,"must not reveal which email has an account");
 assert.equal(invalid,m.SIGN_IN_FAILED);
 assert.match(invalid,/อาจถูกปิดการเข้าระบบแล้ว/);assert.match(m.ACCESS_CLOSED,/อาจถูกปิดการเข้าระบบแล้ว/);
 assert.doesNotMatch(invalid,/(?<!อาจ)ถูกปิด|@|banned/i);
});

// ---------- SNOW layout.tsx:13 ----------
test("layout: a failed account read still blocks, but says ระบบขัดข้อง instead of a closed account",async()=>{
 const m=load("lib/login-messages.ts");
 assert.equal(m.loginPageError("unavailable"),m.ACCESS_UNAVAILABLE);
 assert.match(m.ACCESS_UNAVAILABLE,/ระบบขัดข้อง/);assert.match(m.ACCESS_UNAVAILABLE,/ลองใหม่/);assert.doesNotMatch(m.ACCESS_UNAVAILABLE,/ปิด|@/);
 const l=createLoader({
  "next/navigation":{useRouter:()=>({push(){}}),useSearchParams:()=>new URLSearchParams("error=unavailable")},
  "@/lib/supabase/client":{createClient:()=>({})},
 });
 const page=h(l("app/login/page.tsx").default,{});
 assert.ok(page.includes(m.ACCESS_UNAVAILABLE));assert.ok(!page.includes(m.ACCESS_CLOSED));
 const R="REDIRECT:",shell="SHELL-RENDERED";
 const extra={"@/components/AppShell":{AppShell:()=>shell},"@/lib/supabase/server":{createClient:async()=>{throw Error("no read");}},"@/lib/permissions":{visibleNav:()=>[]},"@/lib/work-preview-gate":{workEnabled:()=>false},"@/lib/work-navigation":{withWorkShellLink:async n=>n},"@/lib/work-project-read-server":{loadSessionWorkDirectory:async()=>null},"@/components/SignOutButton":{SignOutButton:()=>null}};
 for(const file of ["app/(app)/layout.tsx","app/pending/page.tsx"]){
  const go=result=>createLoader({"next/navigation":{redirect:u=>{throw Error(R+u);}},"@/lib/auth":{getAccessResult:async()=>result},...extra})(file).default({children:shell});
  await assert.rejects(go({ctx:null,unavailable:true}),new RegExp(R+"/login\\?error=unavailable$"),file+": still blocked");
  await assert.rejects(go({ctx:null,unavailable:false}),new RegExp(R+"/login\\?error=access$"),file);
 }
});

// ---------- SNOW auth.ts:28 ----------
function fakeSupabase({account,accountError=null,employee,employeeError=null}){
 const rows={app_users:[account,accountError],employees:[employee,employeeError]};
 const q=table=>{const b={select:()=>b,eq:()=>b,in:()=>b,
  maybeSingle:async()=>{const [data,error]=rows[table]??[null,null];return {data:data??null,error};},
  then:(ok,bad)=>Promise.resolve({data:table==="role_permissions"?[{permissions:{module:"people",action:"view"}}]:table==="employee_roles"?[{role_id:"r"}]:[],error:null}).then(ok,bad)};return b;};
 return {auth:{getUser:async()=>({data:{user:{id:"u1",email:"fixture@example.test"}}})},from:q};
}
function auth(opts){
 return createLoader({react:{cache:f=>f},"@/lib/supabase/server":{createClient:async()=>fakeSupabase(opts)}})("lib/auth.ts");
}
const staffRow={id:"e1",user_id:"u1",status:"active",employment_types:{key:"full_time"}};
test("auth: getAccessContext lets in only an active account of current staff (is_active must be true)",async()=>{
 const ok=await auth({account:{is_owner:false,is_active:true,full_name:"Fixture",email:"fixture@example.test"},employee:staffRow}).getAccessContext();
 assert.ok(ok,"active staff gets in");assert.equal(ok.employeeId,"e1");assert.ok(ok.perms.has("people:view"));
 for(const is_active of [false,null,undefined,"true",1]){
  const a=auth({account:{is_owner:true,is_active,full_name:"Fixture",email:"fixture@example.test"},employee:staffRow});
  assert.equal(await a.getAccessContext(),null,"is_active="+String(is_active));
  same(await a.getAccessResult(),{ctx:null,unavailable:false},"a closed account is not a system error");
 }
 assert.equal(await auth({account:null,employee:staffRow}).getAccessContext(),null,"no account row");
 assert.equal(await auth({account:{is_active:true},employee:{...staffRow,status:"resigned"}}).getAccessContext(),null,"not current staff");
 // A failed read is blocked too, and marked as a temporary error.
 for(const opts of [{account:null,accountError:{message:"timeout"},employee:staffRow},{account:{is_active:true},employee:null,employeeError:{message:"timeout"}}]){
  const a=auth(opts);
  assert.equal(await a.getAccessContext(),null);
  same(await a.getAccessResult(),{ctx:null,unavailable:true});
 }
});
