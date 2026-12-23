const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={},jsx=false){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,...(jsx?{jsx:ts.JsxEmit.ReactJSX}:{})}}).outputText,{exports,process:{env:{}},require:id=>Object.hasOwn(imports,id)?imports[id]:require(id)});return exports;}
const navLib=load("lib/work-navigation.ts",{"./traffic-week":load("lib/traffic-week.ts"),"./work-directory":load("lib/work-directory.ts")});
const {resolveWorkNavigation:resolve,acceptWorkNavigationWorkspace:accept,workNavigationHref:href}=navLib;
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const p={id:id(1),name:"Fixture manager",mode:"manager"},q={id:id(2),name:"Fixture member",mode:"employee"},directory={state:"ready",actorId:id(8),projects:[p,q]},now=new Date("2026-12-06T17:00:00Z");
test("Bangkok week navigation preserves project",()=>{const n=resolve(directory,q.id,undefined,now);assert.equal(n.week,"2026-12-07");assert.equal(n.previous,"2026-11-30");assert.equal(n.next,"2026-12-14");assert.equal(href(n.project.id,n.next),"?project="+q.id+"&week=2026-12-14");});
test("unavailable empty and denied directory are distinct",()=>{assert.equal(resolve({state:"unavailable"},p.id,undefined,now).state,"unavailable");assert.equal(resolve({state:"ready",actorId:id(8),projects:[]},undefined,undefined,now).state,"empty");assert.equal(resolve(directory,id(9),undefined,now).state,"invalid");});
test("bounded dates and mismatched workspace rejected",()=>{const n=resolve(directory,p.id,"1900-01-01",now);assert.equal(n.previous,null);const w={state:"ready",actorId:id(8),projectId:p.id,weekStart:n.week,model:{mode:"manager"}};assert.equal(accept(n,w),w);for(const v of [{...w,actorId:id(9)},{...w,projectId:q.id},{...w,weekStart:"2026-12-07"},{...w,model:{mode:"employee"}}])assert.equal(accept(n,v).state,"unavailable");});
test("project picker and week links render (static only)",()=>{const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");const {WorkWorkspaceNavigation}=load("components/work/WorkWorkspaceNavigation.tsx",{"./WorkProjectWorkspace":{WorkProjectWorkspace:()=>null},"@/lib/work-navigation":navLib},true);const props={directory,navigation:resolve(directory,p.id,undefined,now),initial:{state:"unavailable"},submit:async()=>({ok:true}),reload:async()=>({state:"unavailable"})};const html=renderToStaticMarkup(React.createElement(WorkWorkspaceNavigation,props));assert.match(html,/method="get"/);assert.match(html,/name="week" value="2026-12-07"/);assert.match(html,/Fixture manager/);assert.match(html,/week=2026-12-14/);assert.doesNotMatch(renderToStaticMarkup(React.createElement(WorkWorkspaceNavigation,{...props,navigation:{state:"invalid"}})),/Fixture manager/);});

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

const {workPreviewEnabled}=load("lib/work-preview-gate.ts");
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
  assert.equal(next[0].items[1].href,"/work");
  assert.equal(next[1],groups[1]);assert.equal(groups[0].items.length,1);
  assert.equal(await navLib.withWorkShellLink(next,true,id(8),async()=>{throw Error("duplicate must not query");}),next);
 }
 for(const denied of [{state:"unavailable"},{...directory,actorId:id(9)}])
  assert.equal(await navLib.withWorkShellLink(groups,true,id(8),async()=>denied),groups);
 assert.equal(await navLib.withWorkShellLink(groups,true,id(8),async()=>{throw Error("unavailable");}),groups);
});

test("actual Work route mounts enrollment and schedule for verified zero-project owner only",async()=>{
 const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
 let state={directory:{state:"ready",actorId:id(8),projects:[]},navigation:{state:"empty"},initial:{state:"unavailable"}},roster={actorId:id(8),rows:[]},reads=0,scheduleReads=0,owner=true;
 const {default:Page}=load("app/(app)/work/page.tsx",{
  "next/navigation":{notFound:()=>{throw Error("disabled");}},
  "@/lib/work-preview-gate":{workPreviewEnabled:()=>true},
  "@/components/work/WorkWorkspaceNavigation":{WorkWorkspaceNavigation:()=>null},
  "@/lib/traffic-week":load("lib/traffic-week.ts"),
  "@/components/work/WorkOwnerRoles":{WorkOwnerRoles:()=>null,WorkOwnerEnrollment:()=>React.createElement("div",null,"Enrollment panel"),WorkOwnerProjectCreate:()=>React.createElement("div",null,"Project creation panel"),WorkOwnerSchedule:({initialWeek})=>React.createElement("div",null,"Schedule panel "+initialWeek)},
  "@/lib/work-project-read-server":{loadSessionWorkNavigation:async()=>state,loadSessionWorkOwner:async actor=>{assert.equal(actor,id(8));return owner;},loadSessionEnrollmentRoster:async actor=>{assert.equal(actor,id(8));reads++;return roster;},loadSessionScheduleRoster:async actor=>{assert.equal(actor,id(8));scheduleReads++;return roster;}},
  "@/lib/work-command-server":{}
 },true);
 // VM loader supplies an empty environment and no real database.
 const props={searchParams:Promise.resolve({week:"2027-02-01"})};
 const render=async()=>renderToStaticMarkup(await Page(props));
 const first=await render();assert.match(first,/Enrollment panel/);assert.match(first,/Project creation panel/);assert.match(first,/Schedule panel 2027-02-01/);
 roster=null;owner=false;const denied=await render();assert.doesNotMatch(denied,/Enrollment panel/);assert.doesNotMatch(denied,/Project creation panel/);assert.doesNotMatch(denied,/Schedule panel/);
 state={...state,navigation:{state:"invalid"}};assert.doesNotMatch(await render(),/Enrollment panel/);
 state={...state,directory:{state:"unavailable"},navigation:{state:"unavailable"}};assert.doesNotMatch(await render(),/Enrollment panel/);
 assert.equal(reads,2);assert.equal(scheduleReads,1);
});

test("project creation normalizes bounded nonempty names",()=>{
 const {normalizeWorkProjectName}=load("lib/work-owner-roles.ts");
 assert.equal(normalizeWorkProjectName("  Fixture A  "),"Fixture A");
 for(const value of [null,42,"  ","x".repeat(161),"a\n b"])assert.equal(normalizeWorkProjectName(value),null);
});
