// WORK-PREP-2 (round-2 review of #36): reason next to its button (N1), "อาจล้น" vs "จะล้น" (N2),
// re-assigning the same hours (N3), separate over / at-risk chips (N4), real hours in task lists (N5)
// and a neutral reason on the login page when access is closed (item 7). No database, no browser.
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

const actor=id(1),staff=id(2),project=id(3),doing=id(4),closed=id(5),waiting=id(7),busy=id(8);
const week="2026-12-07",now="2026-12-10T12:00:00Z";
const datesOf=w=>Array.from({length:7},(_,i)=>new Date(Date.parse(w+"T00:00:00Z")+i*86400000).toISOString().slice(0,10));
const t=(tid,status,title)=>({id:tid,project_id:project,title,status,estimate_minutes:600,start_at:null,due_at:"2026-12-11T10:00:00Z",updated_at:now,created_by:actor,self_editable:false});
// staff: 120 planned this week + 660 pending (doing 600-120-60, waiting 240) on 600 available → อาจล้น.
// busy: 720 planned this week on 600 available → ล้นแล้ว.
function raw(){return {complete:true,actorId:actor,mode:"manager",projects:[{id:project,name:"Fixture only"}],
 tasks:[t(doing,"in_progress","Fixture doing"),t(closed,"done","Fixture done"),t(waiting,"ready","Fixture ready")],
 memberIds:[actor,staff,busy],roster:[{employee_id:actor,label:"Fixture A",assignable:true},{employee_id:staff,label:"Fixture B",assignable:true},{employee_id:busy,label:"Fixture C",assignable:true}],
 assignments:[{task_id:doing,employee_id:staff,allocation_minutes:600},{task_id:closed,employee_id:staff,allocation_minutes:900},{task_id:waiting,employee_id:staff,allocation_minutes:240},{task_id:doing,employee_id:busy,allocation_minutes:720}],
 days:[{task_id:doing,employee_id:staff,work_date:week,planned_minutes:120},{task_id:doing,employee_id:staff,work_date:"2026-12-15",planned_minutes:60},
  ...datesOf(week).slice(0,4).map(work_date=>({task_id:doing,employee_id:busy,work_date,planned_minutes:180}))],reported:[]};}
const cap=w=>({complete:true,schedule:[actor,staff,busy].flatMap(employee_id=>datesOf(w).map((work_date,i)=>({employee_id,work_date,scheduled_minutes:i<5?120:0}))),leave:[],holidays:datesOf(w).map(date=>({date,closed:false}))});
const read=(w=week)=>build(decode(raw(),project,actor,w,now),w,now,cap(w));
const rowOf=(w,e)=>w.rows.find(r=>r.employeeId===e);
// Values built inside the loader's vm context: compare as plain data.
const same=(a,b,m)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b,m);

// ---------- N2 ----------
test("N2: อาจล้น when the excess comes from pending hours; ล้นแล้ว (R3-5) only when hours on days are over",()=>{
 const W=" ถ้ารวมชั่วโมงที่ยังไม่ลงวัน";
 // 120 on days + 660 pending + 60 new − 600 = 4 h, but days alone are under → อาจล้น.
 assert.equal(labels.assignWarning(120,600,[],60,"สัปดาห์นี้",660),"อาจล้นสัปดาห์นี้ 4 ชม."+W+" · ครั้งนี้เพิ่ม 1 ชม. (เฉพาะโปรเจกต์นี้)");
 // A new assignment is not on any day yet, so it can only make it "อาจล้น".
 assert.equal(labels.assignWarning(500,600,[],240,"สัปดาห์หน้า"),"อาจล้นสัปดาห์หน้า 2.33 ชม."+W+" (เฉพาะโปรเจกต์นี้)");
 // Days alone are over → ล้นแล้ว like the badge (R3-5), never the pending wording.
 const sure=labels.assignWarning(700,600,[],60,"สัปดาห์นี้",120);
 assert.equal(sure,"ล้นแล้วสัปดาห์นี้ · รวมงานนี้เกิน 4.67 ชม. · ครั้งนี้เพิ่ม 1 ชม. (เฉพาะโปรเจกต์นี้)");
 assert.doesNotMatch(sure,/อาจ|ยังไม่ลงวัน/);
 for(const [p,pend] of [[120,660],[0,700],[600,1]])assert.doesNotMatch(labels.assignWarning(p,600,[],60,"สัปดาห์นี้",pend),/จะล้น/,p+"+"+pend);
 // Badge and warning agree.
 assert.equal(labels.loadInfo(120,600,[],660).label,"อาจล้น");assert.equal(labels.loadInfo(700,600,[],0).label,"ล้นแล้ว");
});

// ---------- N3 ----------
test("N3: assigning the same hours again only counts the difference",()=>{
 const W=labels.assignWarning;
 assert.equal(W(120,600,[],0,"สัปดาห์นี้",660),"อาจล้นสัปดาห์นี้อยู่แล้ว 3 ชม. · ครั้งนี้ไม่เพิ่มชั่วโมง (เฉพาะโปรเจกต์นี้)");
 assert.equal(W(700,600,[],0,"สัปดาห์นี้"),"ล้นแล้วสัปดาห์นี้ เกิน 1.67 ชม. · ครั้งนี้ไม่เพิ่มชั่วโมง (เฉพาะโปรเจกต์นี้)");
 assert.equal(W(120,600,[],-120,"สัปดาห์นี้"),null,"less than before is never a warning by itself");
 // Real sheet: Fixture B already holds 4 h on "Fixture ready"; the default value is those same 4 h.
 const sheets=load("components/work/WorkSheets.tsx");
 const w=read();
 const task={id:waiting,title:"Fixture ready",estimateMinutes:600,option:{employees:{assign:[{id:staff,label:"Fixture B",planned:[],allocationMinutes:240}]}}};
 const html=h(sheets.AssignSheet,{task,candidates:board.assignCandidates(w,task),week:"สัปดาห์นี้",run:async()=>null,onClose(){}});
 assert.match(html,/value="4"/);
 assert.match(html.replace(/<[^>]+>/g,""),/อาจล้นสัปดาห์นี้อยู่แล้ว 3 ชม\. · ครั้งนี้ไม่เพิ่มชั่วโมง/);
 assert.doesNotMatch(html,/จะล้น|ครั้งนี้เพิ่ม /);
});

// ---------- N4 ----------
test("N4: the over chip counts only people already over; at-risk people get their own chip and filter",()=>{
 const w=read();
 const people=board.teamPeople(w);
 same(people.map(p=>[p.row.employeeId,p.load.label]).slice(0,2),[[busy,"ล้นแล้ว"],[staff,"อาจล้น"]]);
 const counts=board.teamCounts(w);
 assert.equal(counts.over,1);assert.equal(counts.risk,1);
 same(board.filterTeam(people,"over",week).map(p=>p.row.employeeId),[busy]);
 same(board.filterTeam(people,"risk",week).map(p=>p.row.employeeId),[staff]);
 const {WorkTeam}=load("components/work/WorkTeam.tsx");
 const html=h(WorkTeam,{people,counts,focus:board.teamFocus(w),weekStart:week,week:"สัปดาห์นี้",today:"2026-12-10",onOpen(){},onQueue(){}});
 assert.match(html,/<\/span>ล้น 1<\/button>/);assert.match(html,/<\/span>อาจล้น 1<\/button>/);
 assert.doesNotMatch(html,/>ล้น 2</);
});

// ---------- N5 ----------
test("N5: per-task hours come from the assignment, not from this week's blocks",()=>{
 const w=read(),r=rowOf(w,staff);
 same(r.taskHours[doing],{assignedMinutes:600,pendingMinutes:420});
 same(r.taskHours[waiting],{assignedMinutes:240,pendingMinutes:0+240});
 same(r.taskHours[closed],{assignedMinutes:900,pendingMinutes:0});
 // A past week carries no pending, like the summary line.
 assert.equal(rowOf(read("2026-11-30"),staff).taskHours[waiting].pendingMinutes,0);
 const {WorkWeeklyGrid}=load("components/work/WorkWeeklyGrid.tsx");
 const html=h(WorkWeeklyGrid,{people:board.teamPeople(w),weekStart:week,week:"สัปดาห์หน้า",today:"2026-12-10"});
 // Desktop list of work with no day: same words as the mobile list.
 assert.match(html,/งานที่ไม่มีวันในสัปดาห์หน้า/);
 assert.match(html,/งานที่มอบ · ลงวัน = ชั่วโมงในสัปดาห์หน้า · ค้าง = ยังไม่ลงวัน/);
 const ready=[...html.matchAll(/Fixture ready<\/span><span[^>]*>(.*?)<\/(?:button|div)>/g)].map(m=>m[1]);
 assert.ok(ready.length>=2,"listed on desktop and mobile");
 for(const s of ready){assert.match(s,/ค้าง 4 ชม\./);assert.doesNotMatch(s,/>0 ชม\.</);}
 const doingText=[...html.matchAll(/Fixture doing<\/span><span[^>]*>(.*?)<\/(?:button|div)>/g)].map(m=>m[1]).join(" ");
 assert.match(doingText,/ลงวัน 2 ชม\./);assert.match(doingText,/ค้าง 7 ชม\./);
 assert.doesNotMatch(html,/>0 ชม\.</);
});

// ---------- N1 ----------
test("N1: each disabled button's reason sits in the button's own column and is linked by aria-describedby",()=>{
 const {WorkOwnerRoles,WorkOwnerEnrollment}=load("components/work/WorkOwnerRoles.tsx");
 const htmls=[
  h(WorkOwnerRoles,{initial:{actorId:actor,projectId:project,rows:[{employeeId:staff,label:"Fixture B",role:null,active:true}]},submit:async()=>null}),
  h(WorkOwnerEnrollment,{initial:{actorId:actor,rows:[{employeeId:staff,label:"Fixture B"}]},submit:async()=>null}),
 ];
 for(const html of htmls){
  const m=html.match(/<div data-work-action="" class="([^"]*)"><button type="submit" aria-describedby="([^"]+)"[^>]*>[^<]*<\/button><p id="([^"]+)"[^>]*>([^<]+)<\/p><\/div>/);
  assert.ok(m,"button and reason share one wrapper");
  assert.equal(m[2],m[3]);assert.match(m[4],/^เลือกพนักงานก่อน/);
  assert.doesNotMatch(m[1],/col-span|self-end/);
 }
});

// ---------- item 7: closed account on the login page ----------
test("7: wrong password and a closed account get the same neutral words; raw errors never show",()=>{
 const m=load("lib/login-messages.ts");
 const invalid=m.translateAuthError("Invalid login credentials"),banned=m.translateAuthError("User is banned");
 assert.equal(invalid,banned,"must not reveal which email has an account");
 assert.match(banned,/ถูกปิดการเข้าระบบ/);assert.match(banned,/ติดต่อ HR/);assert.doesNotMatch(banned,/banned/i);
 assert.equal(m.loginPageError("access"),m.ACCESS_CLOSED);assert.match(m.ACCESS_CLOSED,/ติดต่อ HR/);
 assert.match(m.loginPageError("oauth"),/อาจถูกปิดการเข้าระบบ/);
 for(const c of [null,"","x","toString","__proto__"])assert.equal(m.loginPageError(c),null,String(c));
 // Login page shows the reason from ?error=access.
 const l=createLoader({
  "next/navigation":{useRouter:()=>({push(){}}),useSearchParams:()=>new URLSearchParams("error=access")},
  "@/lib/supabase/client":{createClient:()=>({})},
 });
 const html=h(l("app/login/page.tsx").default,{});
 assert.ok(html.includes(m.ACCESS_CLOSED));assert.match(html,/role="alert"/);
});
test("7: a session without access is sent to /login with a reason; the guard itself is unchanged",async()=>{
 const R="REDIRECT:";
 for(const [file,extra] of [["app/(app)/layout.tsx",{"@/components/AppShell":{AppShell:()=>null},"@/lib/supabase/server":{createClient:async()=>{throw Error("no read");}},"@/lib/permissions":{visibleNav:()=>[]},"@/lib/work-preview-gate":{workEnabled:()=>false},"@/lib/work-navigation":{withWorkShellLink:async n=>n},"@/lib/work-project-read-server":{loadSessionWorkDirectory:async()=>null}}],["app/pending/page.tsx",{"@/components/SignOutButton":{SignOutButton:()=>null}}]]){
  const go=ctx=>createLoader({"next/navigation":{redirect:u=>{throw Error(R+u);}},"@/lib/auth":{getAccessResult:async()=>({ctx,unavailable:false})},...extra})(file).default({children:null});
  await assert.rejects(go(null),new RegExp(R+"/login\\?error=access$"),file);
  if(file.includes("pending"))await assert.rejects(go({isOwner:true,employeeId:null}),new RegExp(R+"/dashboard$"));
  else await assert.rejects(go({isOwner:false,employeeId:null}),new RegExp(R+"/pending$"));
 }
});
