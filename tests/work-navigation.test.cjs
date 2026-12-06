const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),ts=require("typescript");
function load(path,imports={},jsx=false){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,...(jsx?{jsx:ts.JsxEmit.ReactJSX}:{})}}).outputText,{exports,require:id=>Object.hasOwn(imports,id)?imports[id]:require(id)});return exports;}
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
