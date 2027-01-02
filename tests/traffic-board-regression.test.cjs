const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

// Compile the actual TSX implementation, rather than duplicating its algorithm.
const source = fs.readFileSync("components/work/WorkloadMatrix.tsx", "utf8");
const js = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
}}).outputText;
const modelExports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/traffic-workload.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:modelExports,Date,Map,Set,Number,Array,JSON});
const moduleExports = {};
vm.runInNewContext(js, { exports: moduleExports, require: (name) => {
  if (name === "@/lib/traffic-workload") return modelExports;
  if (name === "react") return { useMemo: () => {}, useState: () => {} };
  if (name === "react/jsx-runtime") return { jsx: () => {}, jsxs: () => {} };
  throw Error("Unexpected dependency: " + name);
}, Date, Set, Map, Math, Number, Array });
const capacity = (dates, leaves, holidays = [], publishedYears) =>
  moduleExports.availability({ id: "employee-1", name: "Test", capacity: 40 }, dates,
    leaves.map(l => ({ employeeId: "employee-1", ...l })), holidays, publishedYears);
const week = ["2027-04-12","2027-04-13","2027-04-14","2027-04-15","2027-04-16","2027-04-17","2027-04-18"];
const holidays = ["2027-04-13","2027-04-14","2027-04-15"].map(date => ({ date, name: "Songkran" }));

test("half-day leave deducts four hours and is marked as half day", () => {
  const result = capacity(week, [{ start:"2027-04-12", end:"2027-04-12", days:0.5 }]);
  assert.equal(result.leaveByDate.get("2027-04-12"), 0.5);
  assert.equal(result.hours, 36);
});
test("holiday overlapping approved leave is never deducted twice", () => {
  const result = capacity(week, [{ start:"2027-04-13", end:"2027-04-13", days:1 }], holidays);
  assert.equal(result.hours, 16);
  assert.equal(result.leaveDays, 0);
  assert.equal(result.leaveByDate.has("2027-04-13"), false);
});
test("full-day leave crossing weeks is allocated to the displayed week", () => {
  const first = ["2027-03-29","2027-03-30","2027-03-31","2027-04-01","2027-04-02","2027-04-03","2027-04-04"];
  const second = ["2027-04-05","2027-04-06","2027-04-07","2027-04-08","2027-04-09","2027-04-10","2027-04-11"];
  const leave = [{start:"2027-04-02",end:"2027-04-06",days:3}];
  assert.equal(capacity(first, leave).hours, 32);
  assert.equal(capacity(second, leave).hours, 24);
});
test("fractional multi-day leave across weeks is withheld instead of falsely allocated", () => {
  const result = capacity(week, [{start:"2027-04-12",end:"2027-04-16",days:2.5}]);
  assert.equal(result.uncertain, true);
  assert.equal(result.hours, null);
});
test("owner-only guard runs before any Supabase data query", () => {
  const page = fs.readFileSync("app/(app)/traffic-board/page.tsx", "utf8");
  assert.ok(page.indexOf("if (!ctx.isOwner) redirect") > -1);
  assert.ok(page.indexOf("if (!ctx.isOwner) redirect") < page.indexOf("const supabase = await createClient()"));
  assert.ok(!page.includes("leave_reason") && !page.includes("evidence_url"));
});

test("invalid leave totals never become NaN or silently clamp to one day", () => {
  for (const days of [NaN, Infinity, -1, 0, 1.5]) {
    const result = capacity(week, [{start:week[0],end:week[0],days}]);
    assert.equal(result.hours,null);
    assert.equal(result.uncertain,true);
  }
});
test("long or cross-calendar leave is uncertain instead of truncated", () => {
  assert.equal(capacity(week,[{start:"2026-01-01",end:"2027-04-16",days:300}]).hours,null);
  assert.equal(capacity(week,[{start:"2026-12-31",end:"2027-04-16",days:76}],[],new Set([2027])).hours,null);
});
test("overlapping leave cannot deduct more than one working day", () => {
  assert.equal(capacity(week,[{start:week[0],end:week[0],days:1},{start:week[0],end:week[0],days:0.5}]).hours,32);
});
test("week queries retain owner guard and bound leave by both overlap dates", () => {
  const page=fs.readFileSync("app/(app)/traffic-board/page.tsx","utf8");
  assert.ok(page.includes('.lte("start_date", weekEnd).gte("end_date", weekStart)'));
  assert.ok(page.includes('.order("start_date", { ascending: false }).order("id")'));
  assert.ok(page.includes('["wfh", "onsite", "event"].includes(type.key)'));
  const view=fs.readFileSync("components/work/TrafficBoardView.tsx","utf8");
  assert.ok(view.includes('router.push("/traffic-board?week="'));
  assert.ok(view.includes('new Date(weekStart+"T00:00:00Z")'));
});
test("Bangkok week boundary and invalid URL week fallback", () => {
  const source=fs.readFileSync("lib/traffic-week.ts","utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const helpers={};
  vm.runInNewContext(js,{exports:helpers,Date,Intl,Number});
  const now=new Date("2027-04-11T17:00:00Z");
  assert.equal(helpers.weekKey(helpers.selectedMonday(undefined,now)),"2027-04-12");
  assert.equal(helpers.weekKey(helpers.selectedMonday("2027-04-05",now)),"2027-04-05");
  for(const input of ["2027-02-30","2027-04-13","garbage",["2027-04-05"]])
    assert.equal(helpers.weekKey(helpers.selectedMonday(input,now)),"2027-04-12");
});
test("desktop and mobile use the same unknown-capacity label", () => {
  const matrix=fs.readFileSync("components/work/WorkloadMatrix.tsx","utf8");
  assert.equal((matrix.match(/hoursLabel\(p\.hours\)/g)||[]).length,2);
});

test("legacy Traffic Board shares local-only Work gate before any identity or employee query", async () => {
  const compile = path => ts.transpileModule(fs.readFileSync(path,"utf8"), {compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022
  }}).outputText;
  const gate={};
  vm.runInNewContext(compile("lib/work-preview-gate.ts"),{exports:gate});
  const local={NODE_ENV:"development",WORK_COOKIE_QA:"1",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321"};
  const closed=[
    {},{...local,NODE_ENV:"production"},{...local,VERCEL_ENV:"preview"},
    {...local,NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid"},
    {...local,SUPABASE_SERVICE_ROLE_KEY:"fixture-only"},{...local,WORK_COOKIE_QA:"0"},
    // /work production release flag must not open the legacy Traffic Board.
    {PEOPLE_WORK_LIVE:"1",NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co",VERCEL_ENV:"production"}
  ];
  async function inspect(env,ctx,expected,authCount,clientCount){
    const exports={};let authReads=0,clientReads=0;
    const deps={
      "next/navigation":{notFound:()=>{throw Error("notFound");},redirect:target=>{throw Error(target);}},
      "@/lib/work-preview-gate":gate,
      "@/lib/auth":{getAccessContext:async()=>{authReads++;return ctx;}},
      "@/lib/supabase/server":{createClient:async()=>{clientReads++;throw Error("local owner reached client");}},
      "@/lib/traffic-week":{},"@/lib/company-calendar":{},"@/components/work/TrafficBoardView":{},
      "react/jsx-runtime":{}
    };
    vm.runInNewContext(compile("app/(app)/traffic-board/page.tsx"),{exports,process:{env},require:name=>{
      if(!Object.hasOwn(deps,name))throw Error("Unexpected import "+name);
      return deps[name];
    }});
    assert.equal(exports.dynamic,"force-dynamic");
    await assert.rejects(()=>exports.default({searchParams:Promise.resolve({})}),e=>e.message===expected);
    assert.equal(authReads,authCount);
    assert.equal(clientReads,clientCount);
  }
  for(const env of closed)await inspect(env,{isOwner:true},"notFound",0,0);
  await inspect(local,null,"/login",1,0);
  await inspect(local,{isOwner:false},"/dashboard",1,0);
  await inspect(local,{isOwner:true},"local owner reached client",1,1);
});


test("every Work session adapter fails closed before creating a hosted client", async () => {
  const compile=path=>ts.transpileModule(fs.readFileSync(path,"utf8"),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
  }}).outputText;
  const gate={},roles={};
  vm.runInNewContext(compile("lib/work-preview-gate.ts"),{exports:gate});
  vm.runInNewContext(compile("lib/work-owner-roles.ts"),{exports:roles});
  const local={NODE_ENV:"development",WORK_COOKIE_QA:"1",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321"};
  const live={PEOPLE_WORK_LIVE:"1",NEXT_PUBLIC_SUPABASE_URL:"https://bhvbkqcporxbfobehvns.supabase.co",VERCEL_ENV:"production"};
  const id="00000000-0000-0000-0000-000000000001",week="2027-04-12",minutes=Array(7).fill(null);
  const reads={
    loadSessionProjectSnapshot:[id,week],loadSessionProjectWorkspace:[id,week],
    loadSessionWorkDirectory:[],loadSessionWorkNavigation:[id,week],
    loadSessionOwnerRoster:[id,id],changeSessionProjectRole:[id,id,id,"pm",null],
    loadSessionEnrollmentRoster:[id],enrollSessionEmployee:[id,id],
    loadSessionWorkOwner:[id],createSessionWorkProject:[id,"Fixture",id],
    loadSessionScheduleRoster:[id],loadSessionOwnerSchedule:[id,id,week],
    saveSessionOwnerSchedule:[id,id,week,minutes,minutes],
  };
  const unavailable=()=>({state:"unavailable"});
  for(const env of [{}, {...local,NODE_ENV:"production"}, {...local,VERCEL:"1"},
    {...local,VERCEL_ENV:"preview"}, {...local,NEXT_PUBLIC_VERCEL_ENV:"preview"},
    {...local,NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid"},
    {...local,SUPABASE_SERVICE_ROLE_KEY:"fixture-only"}, {...local,WORK_COOKIE_QA:"0"},
    {...live,VERCEL_ENV:"preview"}, {...live,PEOPLE_WORK_LIVE:"0"},
    {...live,NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid"},local,live]){
    const open=env===local||env===live;
    let clientReads=0;
    const deps={
      "server-only":{},"./work-preview-gate":gate,"./work-owner-roles":roles,
      "@/lib/supabase/server":{createClient:async()=>{clientReads++;throw Error("fixture client reached");}},
      "./work-navigation":{loadWorkNavigationState:async load=>({directory:await load(),navigation:unavailable(),initial:unavailable()})},
      "./work-directory":{},"./work-project-snapshot":{},"./company-calendar":{},
      "./work-capacity-snapshot":{},"./work-workspace":{},"./work-session-command":{},
      "./work-status":{statusSetFromSignal:()=>null}
    };
    const load=path=>{
      const exports={};
      vm.runInNewContext(compile(path),{exports,process:{env},require:name=>{
        if(!Object.hasOwn(deps,name))throw Error("Unexpected import "+name);
        return deps[name];
      }});
      return exports;
    };
    const adapters=load("lib/work-project-read-server.ts");
    assert.deepEqual(Object.keys(adapters).sort(),Object.keys(reads).sort(),"cover every exported read/write adapter");
    for(const [name,args] of Object.entries(reads)){
      const before=clientReads;
      const result=await adapters[name](...args);
      assert.equal(clientReads-before,open?1:0,name);
      assert.ok(result===null||result===false||result.ok===false||result.state==="unavailable"||
        (result.directory?.state==="unavailable"&&result.initial?.state==="unavailable"),name);
    }
    const command=load("lib/work-command-server.ts");
    const before=clientReads;
    assert.equal((await command.runSessionWorkCommand("create",{},{
      actorId:id,projectId:id,mode:"manager"
    })).ok,false);
    assert.equal(clientReads-before,open?1:0);
  }
});
