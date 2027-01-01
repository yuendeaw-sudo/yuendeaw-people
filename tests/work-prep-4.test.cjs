// WORK-PREP-4 (round-4 review of #36): "ครั้งนี้" never breaks (R4-1), the "ล้นวัน…" badge is light
// red like the red day cell and the assign warning starts with the same words (R4-2), a closed task
// says "กำหนดส่ง" (R4-3), the system-error text says what to do next (R4-4), and tests that /work is
// notFound when its gate is closed and that getAccessContext is wrapped in cache (SNOW proposal 3).
// No database, no browser.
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
const P=" (เฉพาะโปรเจกต์นี้)";

const actor=id(1),staff=id(2),project=id(3),doing=id(4),done=id(5),waiting=id(7),busy=id(8),dayer=id(9);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const datesOf=w=>Array.from({length:7},(_,i)=>new Date(Date.parse(w+"T00:00:00Z")+i*86400000).toISOString().slice(0,10));
const t=(tid,status,title,due="2026-12-11T10:00:00Z")=>({id:tid,project_id:project,title,status,estimate_minutes:600,start_at:null,due_at:due,updated_at:now,created_by:actor,self_editable:false});
// staff: 120 on days + pending → อาจล้น · busy: 720 on days → ล้นแล้ว · dayer: 180 on Monday only → ล้นวันจ.
// "Fixture done" is closed, due Wed 9 Dec (before today) and Mon 21 Dec on the open "Fixture ready".
function raw(){return {complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],
 tasks:[t(doing,"in_progress","Fixture doing"),t(waiting,"ready","Fixture ready","2026-12-21T10:00:00Z"),t(done,"done","Fixture done","2026-12-09T10:00:00Z")],
 memberIds:[actor,staff,busy,dayer],roster:[actor,staff,busy,dayer].map((employee_id,i)=>({employee_id,label:"Fixture "+["A","B","C","AA"][i],assignable:true})),
 assignments:[{task_id:doing,employee_id:staff,allocation_minutes:600},{task_id:waiting,employee_id:staff,allocation_minutes:240},{task_id:done,employee_id:staff,allocation_minutes:60},{task_id:doing,employee_id:busy,allocation_minutes:720},{task_id:doing,employee_id:dayer,allocation_minutes:180}],
 days:[{task_id:doing,employee_id:staff,work_date:week,planned_minutes:120},{task_id:done,employee_id:staff,work_date:"2026-12-08",planned_minutes:60},
  ...datesOf(week).slice(0,4).map(work_date=>({task_id:doing,employee_id:busy,work_date,planned_minutes:180})),
  {task_id:doing,employee_id:dayer,work_date:week,planned_minutes:180}],reported:[]};}
const cap=w=>({complete:true,schedule:[actor,staff,busy,dayer].flatMap(employee_id=>datesOf(w).map((work_date,i)=>({employee_id,work_date,scheduled_minutes:i<5?120:0}))),leave:[],holidays:datesOf(w).map(date=>({date,closed:false}))});
const read=()=>build(decode(raw(),project,actor,week,now),week,now,cap(week));
const dayOver=[{date:week,overloaded:true}];

// ---------- R4-1 ----------
test("R4-1: “ครั้งนี้” is kept whole, like (เฉพาะโปรเจกต์นี้) and “N ชม.”",()=>{
 same(labels.keepTogether("อาจล้นสัปดาห์หน้า 2 ชม. · ครั้งนี้ลด 2 ชม."+P),["อาจล้นสัปดาห์หน้า ","2 ชม."," · ","ครั้งนี้","ลด ","2 ชม."," ","(เฉพาะโปรเจกต์นี้)",""]);
 const sheets=load("components/work/WorkSheets.tsx");
 const task={id:waiting,title:"Fixture ready",estimateMinutes:600,option:{employees:{assign:[{id:staff,label:"Fixture B",planned:[],allocationMinutes:null}]}}};
 const html=h(sheets.AssignSheet,{task,candidates:board.assignCandidates(read(),task),week:"สัปดาห์หน้า",run:async()=>null,onClose(){}});
 const note=html.match(/<p role="note" data-assign-warning=""[^>]*>(.*?)<\/p>/);
 assert.ok(note,"warning shown");
 assert.match(note[1],/<span class="whitespace-nowrap">ครั้งนี้<\/span>/);
 assert.match(text(note[1]),/ครั้งนี้เพิ่ม 10 ชม\./,"plain text unchanged for screen readers");
 assert.doesNotMatch(note[1].replace(/<span class="whitespace-nowrap">[^<]*<\/span>/g,""),/ครั้งนี้|\d ชม\.|เฉพาะโปรเจกต์นี้/,"nothing left outside a kept piece");
});

// ---------- R4-2 ----------
test("R4-2: the ล้นวัน… badge is light red like the day cell; counting is unchanged",()=>{
 const l=labels.loadInfo(180,600,dayOver);
 assert.equal(l.label,"ล้นวันจ.");assert.equal(l.tone,"day");assert.equal(l.rank,0,"still counts with ล้นแล้ว");
 assert.equal(labels.loadInfo(50,100,[],80).tone,"warn","อาจล้น stays yellow");
 assert.equal(labels.loadInfo(700,600,dayOver).tone,"over","week over stays strong red");
 const {LoadBadge}=load("components/work/WorkWeeklyGrid.tsx");
 const badge=h(LoadBadge,{load:l});
 assert.match(badge,/bg-rose-soft\/60 text-red-800/);assert.doesNotMatch(badge,/amber/);
 assert.match(h(LoadBadge,{load:labels.loadInfo(50,100,[],80)}),/bg-amber-soft text-amber-ink/);
 // The red day cell uses the same light red.
 const {WorkWeeklyGrid}=load("components/work/WorkWeeklyGrid.tsx");
 const w=read(),people=board.teamPeople(w);
 assert.match(h(WorkWeeklyGrid,{people,weekStart:week,week:"สัปดาห์นี้",today:"2026-12-08"}),/bg-rose-soft\/60/);
 // Counting rule and order unchanged: week over, then day over, then at risk.
 const counts=board.teamCounts(w);
 assert.equal(counts.over,2);assert.equal(counts.risk,1);
 same(people.slice(0,3).map(p=>p.row.employeeId),[busy,dayer,staff]);
 const {WorkTeam}=load("components/work/WorkTeam.tsx");
 assert.match(h(WorkTeam,{people,counts,weekStart:week,week:"สัปดาห์นี้",today:"2026-12-10",onOpen(){},onQueue(){}}),/ล้นวัน… \(ป้ายสีแดงอ่อน\)/);
});
test("R4-2: the assign warning never disagrees with the badge (SNOW work-labels.ts:151)",()=>{
 const W=labels.assignWarning;
 // Badge ล้นวันจ.; the week can still run over with pending or new hours → same words first.
 assert.equal(W(180,600,dayOver,600,"สัปดาห์นี้"),"ล้นวันจ. อยู่แล้ว · อาจล้นสัปดาห์นี้ 3 ชม. ถ้ารวมชั่วโมงที่ยังไม่ลงวัน"+P);
 assert.equal(W(180,600,dayOver,0,"สัปดาห์นี้",600),"ล้นวันจ. อยู่แล้ว · อาจล้นสัปดาห์นี้อยู่แล้ว 3 ชม. · ครั้งนี้ไม่เพิ่มชั่วโมง"+P);
 assert.equal(W(180,600,dayOver,60,"สัปดาห์นี้"),"ล้นวันจ. อยู่แล้ว"+P,"week fine → day words only");
 for(const p of [0,180,600,601,900])for(const pend of [0,120,900])for(const add of [-120,0,60,600])for(const days of [[],dayOver]){
  const s=W(p,600,days,add,"สัปดาห์นี้",pend),b=labels.loadInfo(p,600,days,pend);
  if(b.rank===0)assert.ok(s&&s.startsWith(b.label),[p,pend,add,days.length,s].join("/")+" starts with "+b.label);
 }
});

// ---------- R4-3 ----------
test("R4-3: a closed task says กำหนดส่ง, an open task keeps ส่ง",()=>{
 same(labels.dueLabel("2026-12-21","2026-12-10",true),{text:"กำหนดส่ง จ. 21 ธ.ค.",overdue:false});
 same(labels.dueLabel("2026-12-10","2026-12-10",true),{text:"กำหนดส่งวันนี้",overdue:false});
 same(labels.dueLabel("2026-12-11","2026-12-10",true),{text:"กำหนดส่งพรุ่งนี้",overdue:false});
 same(labels.dueLabel("2026-12-01","2026-12-10",true),{text:"กำหนดส่ง อ. 1 ธ.ค.",overdue:false},"closed late is not overdue");
 same(labels.dueLabel(null,"2026-12-10",true),{text:"ยังไม่กำหนดส่ง",overdue:false});
 same(labels.dueLabel("2026-12-21","2026-12-10"),{text:"ส่ง จ. 21 ธ.ค.",overdue:false});
 same(labels.dueLabel("2026-12-01","2026-12-10"),{text:"เลยกำหนด 9 วัน",overdue:true});
 const {WorkWeeklyGrid}=load("components/work/WorkWeeklyGrid.tsx");
 const html=h(WorkWeeklyGrid,{people:board.teamPeople(read()),weekStart:week,week:"สัปดาห์นี้",today:"2026-12-10"});
 const rows=[...html.matchAll(/data-task-due=""[^>]*>([^<]*)</g)].map(m=>m[1]);
 assert.ok(rows.includes("กำหนดส่ง พ. 9 ธ.ค."),"closed task: "+rows.join(" | "));
 assert.ok(rows.includes("ส่ง จ. 21 ธ.ค."),"open task");
 assert.ok(!rows.includes("ส่ง พ. 9 ธ.ค."),"closed task never reads as sent");
});

// ---------- R4-4 ----------
test("R4-4: ระบบขัดข้อง says what to do if retrying does not help; text only, no hint about accounts",()=>{
 const m=load("lib/login-messages.ts");
 assert.equal(m.ACCESS_UNAVAILABLE,"ระบบขัดข้อง ตรวจสิทธิ์เข้าระบบไม่สำเร็จชั่วคราว ลองใหม่อีกครั้ง ถ้ายังไม่ได้ แจ้งแอดมินหรือ HR");
 assert.equal(m.loginPageError("unavailable"),m.ACCESS_UNAVAILABLE);
 assert.doesNotMatch(m.ACCESS_UNAVAILABLE,/ปิด|@/,"not a closed-account text");
 assert.notEqual(m.ACCESS_UNAVAILABLE,m.ACCESS_CLOSED);
 assert.equal(m.loginPageError("<b>x</b>"),null,"only fixed texts");
});

// ---------- SNOW proposal 3 ----------
test("/work calls notFound when the gate is closed, before reading anything",async()=>{
 const NF="NOT_FOUND";
 const page=env=>{
  const calls=[];
  const spy=name=>async()=>{calls.push(name);return {directory:{state:"unavailable"},navigation:{state:"unavailable"},initial:{state:"unavailable"}};};
  const mod=createLoader({
   "next/navigation":{notFound:()=>{throw Error(NF);}},
   "@/lib/work-project-read-server":{loadSessionWorkNavigation:spy("navigation"),loadSessionWorkOwner:spy("owner")},
   "@/lib/work-command-server":{runSessionWorkCommand:spy("command")},
   "@/lib/work-project-types-server":{loadSessionProjectProfiles:spy("profiles"),loadSessionProjectTypeCatalog:spy("catalog")},
   "@/components/work/WorkWorkspaceNavigation":{WorkWorkspaceNavigation:()=>null},
  },env)("app/(app)/work/page.tsx");
  return {run:()=>mod.default({searchParams:Promise.resolve({})}),calls};
 };
 const qa="https://tijwqmrcbudokiyixlzz.supabase.co",prod="https://bhvbkqcporxbfobehvns.supabase.co";
 for(const env of [{},{PEOPLE_WORK_QA:"1"},{PEOPLE_WORK_QA:"1",NEXT_PUBLIC_SUPABASE_URL:qa,VERCEL_ENV:"production"},
  {PEOPLE_WORK_QA:"1",NEXT_PUBLIC_SUPABASE_URL:prod},{NEXT_PUBLIC_SUPABASE_URL:prod,VERCEL_ENV:"production"}]){
  const p=page(env);
  await assert.rejects(p.run(),new RegExp(NF),JSON.stringify(env));
  same(p.calls,[],"nothing read when closed");
 }
 // Open gate (hosted QA, or live production) goes on to read the session's work data.
 for(const env of [{PEOPLE_WORK_QA:"1",NEXT_PUBLIC_SUPABASE_URL:qa,VERCEL_ENV:"preview"},{PEOPLE_WORK_LIVE:"1",NEXT_PUBLIC_SUPABASE_URL:prod,VERCEL_ENV:"production"}]){
  const p=page(env);
  await p.run();
  assert.ok(p.calls.includes("navigation"),JSON.stringify(env));
 }
});
test("getAccessContext and getAccessResult are wrapped in React cache (one read per request)",async()=>{
 const wrapped=new Set();let reads=0;
 const cache=f=>{let memo;const g=()=>(memo??=f());wrapped.add(g);return g;};
 const user={id:"u1",email:"fixture@example.test"};
 const q=table=>{const b={select:()=>b,eq:()=>b,in:()=>b,
  maybeSingle:async()=>({data:table==="app_users"?{is_owner:false,is_active:true,full_name:"Fixture",email:user.email}:{id:"e1",user_id:"u1",status:"active",employment_types:{key:"full_time"}},error:null}),
  then:(ok,bad)=>Promise.resolve({data:[],error:null}).then(ok,bad)};return b;};
 const auth=createLoader({react:{cache},"@/lib/supabase/server":{createClient:async()=>{reads++;return {auth:{getUser:async()=>({data:{user}})},from:q};}}})("lib/auth.ts");
 assert.ok(wrapped.has(auth.getAccessContext),"getAccessContext is a cache() result");
 assert.ok(wrapped.has(auth.getAccessResult),"getAccessResult is a cache() result");
 const a=await auth.getAccessContext(),b=await auth.getAccessContext(),r=await auth.getAccessResult();
 assert.ok(a&&a===b&&a===r.ctx,"same context within one request");
 assert.equal(reads,1,"session read once");
});
