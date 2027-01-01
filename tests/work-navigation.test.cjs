const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={},jsx=false){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,...(jsx?{jsx:ts.JsxEmit.ReactJSX}:{})}}).outputText,{exports,process:{env:{}},require:id=>Object.hasOwn(imports,id)?imports[id]:require(id)});return exports;}
const navLib=load("lib/work-navigation.ts",{"./traffic-week":load("lib/traffic-week.ts"),"./work-directory":load("lib/work-directory.ts")});
const {resolveWorkNavigation:resolve,acceptWorkNavigationWorkspace:accept,workNavigationHref:href}=navLib;
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const p={id:id(1),name:"Fixture manager",mode:"manager"},q={id:id(2),name:"Fixture member",mode:"employee"},directory={state:"ready",actorId:id(8),projects:[p,q]},now=new Date("2026-12-06T17:00:00Z");
test("Bangkok week navigation preserves project",()=>{const n=resolve(directory,q.id,undefined,now);assert.equal(n.week,"2026-12-07");assert.equal(n.previous,"2026-11-30");assert.equal(n.next,"2026-12-14");assert.equal(href(n.project.id,n.next),"?project="+q.id+"&week=2026-12-14");});
test("unavailable empty and denied directory are distinct",()=>{assert.equal(resolve({state:"unavailable"},p.id,undefined,now).state,"unavailable");assert.equal(resolve({state:"ready",actorId:id(8),projects:[]},undefined,undefined,now).state,"empty");assert.equal(resolve(directory,id(9),undefined,now).state,"invalid");});
test("bounded dates and mismatched workspace rejected",()=>{const n=resolve(directory,p.id,"1900-01-01",now);assert.equal(n.previous,null);const w={state:"ready",actorId:id(8),projectId:p.id,weekStart:n.week,model:{mode:"manager"}};assert.equal(accept(n,w),w);for(const v of [{...w,actorId:id(9)},{...w,projectId:q.id},{...w,weekStart:"2026-12-07"},{...w,model:{mode:"employee"}}])assert.equal(accept(n,v).state,"unavailable");});
test("project picker and week links render (static only)",()=>{const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");const {WorkWorkspaceNavigation}=require("./work-ui-load.cjs").createLoader({"./WorkProjectWorkspace":{WorkProjectWorkspace:({toolbar})=>toolbar}})("components/work/WorkWorkspaceNavigation.tsx");const props={directory,navigation:resolve(directory,p.id,undefined,now),initial:{state:"unavailable"},submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};const html=renderToStaticMarkup(React.createElement(WorkWorkspaceNavigation,props));assert.match(html,/method="get"/);assert.match(html,/name="week" value="2026-12-07"/);assert.match(html,/Fixture manager/);assert.match(html,/week=2026-12-14/);assert.match(html,/สัปดาห์นี้/);assert.match(html,/7–13 ธ\.ค\./);assert.doesNotMatch(html,/เปิดโปรเจกต์/);assert.match(renderToStaticMarkup(React.createElement(WorkWorkspaceNavigation,{...props,view:"queue"})),/week=2026-12-14&amp;view=queue/);const invalid=renderToStaticMarkup(React.createElement(WorkWorkspaceNavigation,{...props,navigation:{state:"invalid"}}));assert.doesNotMatch(invalid,/Fixture manager/);assert.match(invalid,/เปิดโปรเจกต์นี้ไม่ได้ อาจไม่มีสิทธิ์แล้ว/);assert.match(invalid,/กลับไปหน้างาน/);assert.match(renderToStaticMarkup(React.createElement(WorkWorkspaceNavigation,{...props,navigation:{state:"unavailable"}})),/โหลดรายการโปรเจกต์ไม่สำเร็จ/);});

test("navigation boundary does not read denied or empty projects",async()=>{
 let calls=0;
 const read=async()=>{calls++;return {state:"unavailable"};};
 for(const [d,project] of [[directory,id(9)],[{state:"ready",actorId:id(8),projects:[]},undefined],[{state:"unavailable"},undefined]]){
  const result=await navLib.loadWorkNavigationState(async()=>d,read,project,undefined,now);
  assert.notEqual(result.navigation.state,"ready");
 }
 assert.equal(calls,0);
});
test("navigation boundary clears directory on mismatched or denied workspace",async()=>{
 const n=resolve(directory,p.id,undefined,now);
 const w={state:"ready",actorId:id(8),projectId:p.id,weekStart:n.week,model:{mode:"manager"}};
 let calls=0;
 const read=async(project,week)=>{calls++;assert.equal(project,p.id);assert.equal(week,n.week);return w;};
 const ok=await navLib.loadWorkNavigationState(async()=>directory,read,p.id,undefined,now);
 assert.equal(ok.initial,w);assert.equal(calls,1);
 for(const value of [{...w,actorId:id(9)},{...w,model:{mode:"employee"}},{state:"unavailable"}]){
  const result=await navLib.loadWorkNavigationState(async()=>directory,async()=>value,p.id,undefined,now);
  assert.equal(result.directory.state,"unavailable");assert.equal(result.navigation.state,"unavailable");assert.equal(result.initial.state,"unavailable");
 }
});

test("refresh uses fresh authorized directory and rejects stale scope or missing selection",()=>{
 const n=resolve(directory,p.id,undefined,now);
 const w={state:"ready",actorId:id(8),projectId:p.id,weekStart:n.week,model:{mode:"manager"}};
 const fresh={...directory,projects:[p]};
 const next={directory:fresh,navigation:n,initial:w};
 assert.equal(navLib.acceptWorkNavigationRefresh(n,next),next);
 assert.equal(navLib.acceptWorkNavigationRefresh(n,next).directory.projects.length,1);
 for(const candidate of [
  {...next,directory:{state:"unavailable"}},
  {...next,directory:{...fresh,actorId:id(9)}},
  {...next,directory:{...fresh,projects:[q]}},
  {...next,directory:{...fresh,projects:[{...p,mode:"employee"}]}},
  {...next,navigation:{...n,actorId:id(9)}},
  {...next,navigation:{...n,week:n.next}},
  {...next,navigation:{...n,project:q}},
  {...next,initial:{...w,actorId:id(9)}},
  {...next,initial:{state:"unavailable"}}
 ]) assert.equal(navLib.acceptWorkNavigationRefresh(n,candidate),null);
});

const {workPreviewEnabled,workLiveEnabled,workEnabled}=load("lib/work-preview-gate.ts");
test("Work route requires explicit disposable local development gate",()=>{
 const local={NODE_ENV:"development",WORK_COOKIE_QA:"1",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321"};
 assert.equal(workPreviewEnabled(local),true);
 assert.equal(workPreviewEnabled({}),false);
 for(const patch of [
  {NODE_ENV:"production"},{NODE_ENV:"test"},{WORK_COOKIE_QA:undefined},{WORK_COOKIE_QA:"0"},
  {NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid"},{NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321/"},
  {VERCEL:"1"},{VERCEL_ENV:"preview"},{VERCEL_ENV:"production"},{NEXT_PUBLIC_VERCEL_ENV:"preview"},
  {SUPABASE_SERVICE_ROLE_KEY:"synthetic-not-a-secret"}
 ])assert.equal(workPreviewEnabled({...local,...patch}),false);
});
test("Hosted Work opens only on people-qa with its own flag, never on production",()=>{
 const qa={PEOPLE_WORK_QA:"1",NEXT_PUBLIC_SUPABASE_URL:"https://tijwqmrcbudokiyixlzz.supabase.co"};
 assert.equal(workPreviewEnabled(qa),true);
 assert.equal(workPreviewEnabled({...qa,NODE_ENV:"production",VERCEL:"1",VERCEL_ENV:"preview",SUPABASE_SERVICE_ROLE_KEY:"synthetic"}),true);
 for(const patch of [
  {PEOPLE_WORK_QA:undefined},{PEOPLE_WORK_QA:"0"},{PEOPLE_WORK_QA:"true"},
  {VERCEL_ENV:"production"},{NEXT_PUBLIC_VERCEL_ENV:"production"},
  {NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co"},
  {NEXT_PUBLIC_SUPABASE_URL:"https://tijwqmrcbudokiyixlzz.supabase.co/"},
  {NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid"}
 ])assert.equal(workPreviewEnabled({...qa,...patch}),false);
 for(const env of [{...qa,NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co",WORK_COOKIE_QA:"1",NODE_ENV:"development"}])
  assert.equal(workPreviewEnabled(env),false);
});

test("shell never reads Work when local gate is off or employee is missing",async()=>{
 const groups=[{section:"ของฉัน",items:[{key:"dashboard",label:"หน้าหลัก",href:"/dashboard",icon:"LayoutDashboard"}]}];
 let reads=0;const read=async()=>{reads++;return directory;};
 assert.equal(await navLib.withWorkShellLink(groups,false,id(8),read),groups);
 assert.equal(await navLib.withWorkShellLink(groups,true,null,read),groups);
 assert.equal(reads,0);
});
test("shell Work entry requires matching active directory, not legacy role or project count",async()=>{
 const groups=[{section:"ของฉัน",items:[{key:"dashboard",label:"หน้าหลัก",href:"/dashboard",icon:"LayoutDashboard"}]},{section:"เครื่องมือ",items:[]}];
 for(const authorized of [directory,{...directory,projects:[]},{...directory,projects:[q]}]){
  const next=await navLib.withWorkShellLink(groups,true,id(8),async()=>authorized);
  assert.equal(next[0].items.length,2);
  assert.equal(next[0].items[1].href,"/work");assert.equal(next[0].items[1].label,"งาน");
  assert.equal(next[1],groups[1]);assert.equal(groups[0].items.length,1);
  assert.equal(await navLib.withWorkShellLink(next,true,id(8),async()=>{throw Error("duplicate must not query");}),next);
 }
 for(const denied of [{state:"unavailable"},{...directory,actorId:id(9)}])
  assert.equal(await navLib.withWorkShellLink(groups,true,id(8),async()=>denied),groups);
 assert.equal(await navLib.withWorkShellLink(groups,true,id(8),async()=>{throw Error("unavailable");}),groups);
});

test("Production /work opens only with PEOPLE_WORK_LIVE=1 on the production project in Vercel production",()=>{
 const live={PEOPLE_WORK_LIVE:"1",NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co",VERCEL_ENV:"production"};
 assert.equal(workLiveEnabled(live),true);
 assert.equal(workEnabled(live),true);
 assert.equal(workPreviewEnabled(live),false,"preview gate (and /traffic-board) stays closed on production");
 assert.equal(workEnabled({}),false);
 for(const patch of [
  {PEOPLE_WORK_LIVE:undefined},{PEOPLE_WORK_LIVE:"0"},{PEOPLE_WORK_LIVE:"true"},{PEOPLE_WORK_LIVE:"1 "},
  {VERCEL_ENV:undefined},{VERCEL_ENV:"preview"},{VERCEL_ENV:"development"},
  {NEXT_PUBLIC_SUPABASE_URL:"https://tijwqmrcbudokiyixlzz.supabase.co"},
  {NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co/"},
  {NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid"},{NEXT_PUBLIC_SUPABASE_URL:undefined}
 ]){assert.equal(workLiveEnabled({...live,...patch}),false);assert.equal(workEnabled({...live,...patch}),false);}
 // QA flag never opens production; live flag never opens a Preview.
 assert.equal(workEnabled({PEOPLE_WORK_QA:"1",NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co",VERCEL_ENV:"production"}),false);
 assert.equal(workEnabled({PEOPLE_WORK_LIVE:"1",NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co",VERCEL_ENV:"preview"}),false);
 const qa={PEOPLE_WORK_QA:"1",NEXT_PUBLIC_SUPABASE_URL:"https://tijwqmrcbudokiyixlzz.supabase.co",VERCEL_ENV:"preview"};
 assert.equal(workEnabled(qa),true,"existing people-qa Preview keeps working");
 assert.equal(workEnabled({...qa,PEOPLE_WORK_LIVE:"1"}),true);
});
test("actual Work routes: /work links owner settings only; /work/settings is owner-only",async()=>{
 const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
 const {createLoader}=require("./work-ui-load.cjs");
 let state={directory:{state:"ready",actorId:id(8),projects:[]},navigation:{state:"empty"},initial:{state:"unavailable"}},roster={actorId:id(8),rows:[]},reads=0,scheduleReads=0,owner=true,ownerReads=0;
 const server={loadSessionWorkNavigation:async()=>state,loadSessionWorkDirectory:async()=>state.directory,loadSessionWorkOwner:async actor=>{assert.equal(actor,id(8));ownerReads++;return owner;},loadSessionEnrollmentRoster:async actor=>{assert.equal(actor,id(8));reads++;return roster;},loadSessionScheduleRoster:async actor=>{assert.equal(actor,id(8));scheduleReads++;return roster;},loadSessionOwnerRoster:async()=>null};
 const mocks={
  "next/navigation":{notFound:()=>{throw Error("not found");}},
  "@/lib/work-preview-gate":{workEnabled:()=>true},
  "@/components/work/WorkWorkspaceNavigation":{WorkWorkspaceNavigation:({view,isOwner})=>React.createElement("div",null,"Workspace "+view+" owner="+isOwner)},
  "@/components/work/WorkOwnerRoles":{WorkOwnerRoles:()=>null,WorkOwnerEnrollment:()=>React.createElement("div",null,"Enrollment panel"),WorkOwnerProjectCreate:()=>React.createElement("div",null,"Project creation panel"),WorkOwnerSchedule:({initialWeek})=>React.createElement("div",null,"Schedule panel "+initialWeek)},
  "@/lib/work-project-read-server":server,
  "@/lib/work-command-server":{},
  // WORK-TYPES-1: before 0036 the catalog is null → the name-only create panel stays.
  "@/lib/work-project-types-server":{loadSessionProjectTypeCatalog:async actor=>{assert.equal(actor,id(8));return null;},loadSessionProjectProfiles:async()=>({profiles:new Map(),catalog:null}),createSessionTypedProject:async()=>null},
  "@/components/work/WorkTypedProjectCreate":{WorkTypedProjectCreate:()=>React.createElement("div",null,"Typed creation panel")}
 };
 const load=createLoader(mocks);
 const {default:Page}=load("app/(app)/work/page.tsx");
 const {default:Settings}=load("app/(app)/work/settings/page.tsx");
 const props={searchParams:Promise.resolve({week:"2027-02-01",view:"team"})};
 const render=async P=>renderToStaticMarkup(await P(props));
 // /work no longer mounts owner panels; it only links to settings for an owner.
 const first=await render(Page);assert.match(first,/ยังไม่มีโปรเจกต์ที่คุณอยู่/);assert.match(first,/\/work\/settings/);assert.doesNotMatch(first,/Enrollment panel/);
 const settings=await render(Settings);assert.match(settings,/Enrollment panel/);assert.match(settings,/Project creation panel/);assert.doesNotMatch(settings,/Typed creation panel/);assert.match(settings,/Schedule panel 2027-02-01/);
 owner=false;assert.doesNotMatch(await render(Page),/\/work\/settings/);await assert.rejects(render(Settings),/not found/);
 assert.equal(reads,1);assert.equal(scheduleReads,1);
 // Employees get "mine" whatever ?view= says; owner data is never read on invalid/unavailable navigation.
 const proj={id:id(1),name:"P",mode:"employee"};
 state={directory:{state:"ready",actorId:id(8),projects:[proj]},navigation:{state:"ready",actorId:id(8),project:proj,week:"2027-02-01"},initial:{state:"ready"}};
 assert.match(await render(Page),/Workspace mine owner=false/);
 state={...state,navigation:{...state.navigation,project:{...proj,mode:"manager"}}};owner=true;
 assert.match(await render(Page),/Workspace team owner=true/);
 const before=ownerReads;
 state={...state,navigation:{state:"invalid"}};assert.match(await render(Page),/เปิดโปรเจกต์นี้ไม่ได้/);
 state={directory:{state:"unavailable"},navigation:{state:"unavailable"},initial:{state:"unavailable"}};assert.match(await render(Page),/โหลดรายการโปรเจกต์ไม่สำเร็จ/);
 assert.equal(ownerReads,before);
});

test("project creation normalizes bounded nonempty names",()=>{
 const {normalizeWorkProjectName}=load("lib/work-owner-roles.ts");
 assert.equal(normalizeWorkProjectName("  Fixture A  "),"Fixture A");
 for(const value of [null,42,"  ","x".repeat(161),"a\n b"])assert.equal(normalizeWorkProjectName(value),null);
});
test("WORK-TYPES-1: People 'งาน' menu can point at work.yuendeaw.com and is never added twice",async()=>{
 const groups=[{section:"ของฉัน",items:[{key:"dashboard",label:"หน้าหลัก",href:"/dashboard",icon:"LayoutDashboard"}]}];
 const live="https://work.yuendeaw.com/work";
 const next=await navLib.withWorkShellLink(groups,true,id(8),async()=>directory,live);
 assert.equal(next[0].items[1].href,live);assert.equal(next[0].items[1].label,"งาน");
 assert.equal(await navLib.withWorkShellLink(next,true,id(8),async()=>{throw Error("duplicate must not query");},live),next);
 assert.equal((await navLib.withWorkShellLink(groups,true,id(8),async()=>directory)).at(0).items[1].href,"/work");
});
