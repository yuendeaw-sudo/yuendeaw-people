// Real local Supabase Auth + PostgREST, synthetic users only. Never use against hosted People.
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { spawnSync, spawn } = require("node:child_process");
const { createServerClient } = require("@supabase/ssr");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { createClient } = require("@supabase/supabase-js");
const config = JSON.parse(readFileSync(process.argv[2], "utf8"));
const api = new URL(config.API_URL);
const db = new URL(config.DB_URL);
assert.equal(api.origin, "http://127.0.0.1:54321", "local API required");
assert.equal(api.pathname, "/");
assert.equal(db.hostname, "127.0.0.1", "local database required");
assert.equal(db.port, "54322");
assert.equal(db.pathname, "/postgres");
assert.ok(["postgres:", "postgresql:"].includes(db.protocol));
assert.ok(config.ANON_KEY && config.SERVICE_ROLE_KEY, "local test keys required");
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const client = () => createClient(api.origin, config.ANON_KEY, options);
const admin = createClient(api.origin, config.SERVICE_ROLE_KEY, options);
const sql = (input, file) => {
  const args = [config.DB_URL, "-X", "-v", "ON_ERROR_STOP=1", ...(file ? ["-f", file] : ["-f", "-"])];
  const result = spawnSync("psql", args, { input, encoding: "utf8" });
  if (result.status !== 0) throw Error("Disposable schema/seed SQL failed");
};
const uuid = value => {
  assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  return "'" + value + "'::uuid";
};
const ok = async (request, label) => {
  const { data, error } = await request;
  assert.ok(!error, label + " failed (" + (error?.code || "auth/api") + ")");
  return data;
};
const denied = async (request, label) => {
  const { error } = await request;
  assert.ok(error, label + " unexpectedly succeeded");
};
const projectA = "30000000-0000-0000-0000-000000000001";
const projectB = "30000000-0000-0000-0000-000000000002";
const week = "2026-12-07";
const reportedDate = "2026-12-01";
const directory = c => c.rpc("work_project_directory");
const workspace = (c, p) => c.rpc("work_project_workspace_snapshot", { p_project: p, p_week_start: week });
const create = (c,p,title) => c.rpc("work_create_task", { p_project:p,p_title:title,p_minutes:120 });
// Browser-equivalent SSR cookies are minted from genuine local password sessions.
// Only the anon key enters the temporary Next process. No hosted env is inherited.
async function cookieBoundary(actors, task, own, fixture, emptyOnly=false) {
  const [pm,member,outsider,owner,disabled] = actors;
  const cookies = new Map();
  for (const actor of actors) {
    const jar = new Map();
    const ssr = createServerClient(api.origin, config.ANON_KEY, {
      cookies: {
        getAll: () => [...jar].map(([name,value]) => ({name,value})),
        setAll: values => values.forEach(({name,value}) => value ? jar.set(name,value) : jar.delete(name))
      }
    });
    const session = (await ok(actor.c.auth.getSession(),"source local session")).session;
    assert.ok(session);
    await ok(ssr.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token}),"SSR cookie session");
    assert.ok(jar.size>0,"SSR session must emit cookies");
    cookies.set(actor, [...jar].map(([name,value])=>name+"="+encodeURIComponent(value)).join("; "));
  }
  const env = Object.fromEntries(["PATH","HOME","TMPDIR","LANG"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  const shellQA=process.env.WORK_BROWSER_DRIVER?require("./local-auth-shell.cjs"):null;
  if(shellQA&&!emptyOnly)shellQA.prepare(fixture);
  const child = spawn(process.execPath,[require.resolve("next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port","4174"],{
    cwd:fixture,env:{...env,NEXT_TELEMETRY_DISABLED:"1",WORK_COOKIE_QA:"1",NEXT_PUBLIC_SUPABASE_URL:api.origin,NEXT_PUBLIC_SUPABASE_ANON_KEY:config.ANON_KEY},
    stdio:"ignore",detached:true
  });
  let spawnFailed=false;
  child.on("error",()=>{spawnFailed=true;});
  const endpoint="http://127.0.0.1:4174/api/work-qa";
  const request = async (actor,project,body) => {
    const url=endpoint+"?project="+encodeURIComponent(project)+"&week="+week;
    const response=await fetch(url,{method:body?"POST":"GET",headers:{...(actor?{cookie:cookies.get(actor)}:{}),...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
    assert.equal(response.status,200,"cookie boundary HTTP status");
    assert.equal(response.headers.get("cache-control"),"no-store");
    return response.json();
  };
  const scope=(actor,mode="manager",projectId=projectA)=>({actorId:actor.employee,projectId,mode});
  const command=(actor,op,input,expected)=>request(actor,projectA,{op,input,scope:expected});
  const good=async(actor,op,input,expected)=>assert.equal((await command(actor,op,input,expected)).ok,true,"cookie "+op+" must succeed");
  const bad=async(actor,op,input,expected)=>assert.equal((await command(actor,op,input,expected)).ok,false,"cookie "+op+" must fail");
  const ready=async(actor,project,mode)=>{
    const state=await request(actor,project);
    assert.equal(state.navigation.state,"ready","cookie navigation ready");
    assert.equal(state.initial.state,"ready","cookie workspace ready");
    assert.equal(state.initial.actorId,actor.employee);
    assert.equal(state.initial.model.mode,mode);
    return state;
  };
  try {
    for(let i=0;i<90;i++){
      if(spawnFailed||child.exitCode!==null)throw Error("isolated Next process exited");
      try {await request(null,projectA);break;} catch {if(i===89)throw Error("isolated Next endpoint unavailable");}
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    if(emptyOnly){
      assert.ok(process.env.WORK_BROWSER_DRIVER,"empty owner browser driver required");
      await require("./local-auth-browser.cjs")({actors,cookies,week,reportedDate,workspace,ok,sql,uuid,admin,emptyOnly:true});
      console.log("Actual Work route: zero-project owner enrollment and nonowner denial passed before any projects seeded");
      return;
    }
    assert.equal((await request(null,projectA)).initial.state,"unavailable");
    assert.equal((await request(disabled,projectA)).initial.state,"unavailable");
    assert.equal((await request(outsider,projectA)).initial.state,"unavailable");
    await ready(outsider,projectB,"employee");
    const managerView=await ready(pm,projectA,"manager");
    assert.ok(!JSON.stringify(managerView).includes("Fixture private reason"));
    assert.deepEqual(managerView.directory.projects.map(p=>p.id),[projectA]);
    const employeeView=await ready(member,projectA,"employee");
    assert.ok(employeeView.initial.rows.every(row=>row.employeeId===member.employee));
    await ready(owner,projectB,"manager");
    await good(pm,"create",{project:projectA,title:"Cookie PM task",minutes:"60",start:"",due:""},scope(pm));
    const created=(await ready(pm,projectA,"manager")).initial.model.tasks.find(t=>t.title==="Cookie PM task");
    assert.ok(created,"cookie command persisted in readback");
    await good(pm,"assign",{task:created.id,employee:member.employee,minutes:"60"},scope(pm));
    await good(pm,"plan",{task:created.id,employee:member.employee,date:week,minutes:"45"},scope(pm));
    const planned=(await ready(pm,projectA,"manager")).initial.rows.find(row=>row.employeeId===member.employee);
    assert.ok(planned?.days.some(d=>d.date===week&&d.blocks.some(b=>b.id===created.id&&b.minutes===45)));
    await good(member,"create",{project:projectA,title:"Cookie employee task",minutes:"30",start:"",due:""},scope(member,"employee"));
    const self=(await ready(member,projectA,"employee")).initial.model.tasks.find(t=>t.title==="Cookie employee task");
    assert.ok(self);
    await bad(member,"assign",{task:self.id,employee:pm.employee,minutes:"30"},scope(member,"employee"));
    await bad(member,"status",{task:own,status:"approved"},scope(member,"employee"));
    await bad(pm,"create",{project:projectB,title:"Forbidden",minutes:"30",start:"",due:""},scope(pm));
    await bad(pm,"assign",{task:created.id,employee:member.employee,minutes:"60"},scope(member));
    await bad(null,"assign",{task:created.id,employee:member.employee,minutes:"60"},scope(pm));
      console.log("Local cookie API read/write and pre-browser denial assertions passed");
    if(process.env.WORK_BROWSER_DRIVER){
      await require("./local-auth-browser.cjs")({actors,cookies,projectA,projectB,week,reportedDate,workspace,ok,sql,uuid,admin});
      await shellQA.run({actors,cookies,projectA,projectB,week,sql,uuid});
    }
    // Real existing-token role change: same cookie string, no sign-in or token refresh.
    sql("update public.work_project_members set role='member' where project_id="+uuid(projectA)+" and employee_id="+uuid(pm.employee)+";");
    await ready(pm,projectA,"employee");
    await bad(pm,"assign",{task,employee:member.employee,minutes:"120"},scope(pm));
    sql("update public.work_principals set enabled=false where employee_id="+uuid(pm.employee)+";");
    assert.equal((await request(pm,projectA)).initial.state,"unavailable");
    await bad(pm,"assign",{task,employee:member.employee,minutes:"120"},scope(pm));
    console.log("Local Next cookie boundary: scoped reads, PM create/assign/plan, employee self-create, cross-project/stale actor/anonymous/disabled denial and same-cookie downgrade/disable passed");
  } finally {
    // Only the process group created by this test; never touch a hosted app.
    if(child.pid){
      if(child.exitCode===null&&child.signalCode===null){
        const exited=new Promise(resolve=>{
          const timer=setTimeout(()=>resolve(false),10000);
          child.once("exit",()=>{clearTimeout(timer);resolve(true);});
        });
        try{process.kill(-child.pid,"SIGTERM");}catch{}
        if(!await exited){
          try{process.kill(-child.pid,"SIGKILL");}catch{}
          throw Error("Isolated Next process did not exit");
        }
      }
    }
  }
}

async function main() {
  // Use the actual local auth schema, not the synthetic auth.uid() shim.
  sql(`
    create table public.employees(id uuid primary key,user_id uuid,status text not null,first_name text,nickname text);
    create table public.app_users(id uuid primary key,is_owner boolean not null,is_active boolean not null default true,full_name text);
    create table public.leave_types(id uuid primary key,key text not null);
    create table public.leave_requests(id uuid primary key default gen_random_uuid(),employee_id uuid not null references public.employees(id),
      leave_type_id uuid not null references public.leave_types(id),start_date date not null,end_date date not null,
      is_half_day boolean not null default false,total_days numeric(5,1) not null,status text not null,reason text);
    revoke all on public.employees,public.app_users,public.leave_types,public.leave_requests from public,anon,authenticated;
  `);
  const root = path.resolve(__dirname, "../../db/people-work");
  const drafts = readdirSync(root).filter(f => /^draft-(?:00[1-9]|010)-.*\.sql$/.test(f)).sort();
  assert.equal(drafts.length,10);
  for (const file of drafts) sql(undefined,path.join(root,file));
  sql("notify pgrst, 'reload schema';");
  const actors = [];
  for (const label of ["pm","member","outsider","owner","disabled"]) {
    const email = label + "-" + randomUUID() + "@example.invalid";
    const password = randomUUID() + "Aa1!";
    const created = await ok(admin.auth.admin.createUser({email,password,email_confirm:true}), "fixture account creation");
    const id = created.user.id, employee = randomUUID(), c = client();
    await ok(c.auth.signInWithPassword({email,password}), "password login");
    const user = await ok(c.auth.getUser(), "verified auth user");
    assert.equal(user.user.id,id);
    actors.push({c,id,employee,label});
  }
  const [pm,member,outsider,owner,disabled] = actors;
  sql(actors.map(a => `
    insert into public.employees values (${uuid(a.employee)},${uuid(a.id)},'active','Fixture ${a.label}',null);
    insert into public.app_users(id,is_owner,is_active) values (${uuid(a.id)},${a===owner},true);
    insert into public.work_principals(user_id,employee_id,enabled,is_work_owner)
      values (${uuid(a.id)},${uuid(a.employee)},${a!==disabled},${a===owner});
  `).join("\n"));
  if(process.argv[3]&&process.env.WORK_BROWSER_DRIVER){
    for(let i=0;i<30;i++){
      const probe=await directory(owner.c);
      if(!probe.error&&probe.data?.actorId===owner.employee){
        assert.deepEqual(probe.data.projects,[]);
        break;
      }
      if(i===29)throw Error("Local zero-project directory not ready");
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    await cookieBoundary(actors,null,null,process.argv[3],true);
  }
  for(let i=0;i<30;i++){
    const probe=await directory(owner.c);
    if(!probe.error&&probe.data?.actorId===owner.employee)break;
    if(i===29)throw Error("Local project creation schema cache not ready");
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  const projectRequest=randomUUID();
  const createProject=(actor,name,request=projectRequest)=>actor.c.rpc("work_create_project",{p_request:request,p_name:name});
  for(const actor of [pm,member,disabled])await denied(createProject(actor,"Forbidden"),"nonowner project creation");
  assert.equal(await ok(createProject(owner,"  Fixture first project  "),"owner project creation"),projectRequest);
  assert.equal(await ok(createProject(owner,"Fixture first project"),"idempotent project retry"),projectRequest);
  assert.equal((await createProject(owner,"Different")).error?.code,"PT409");
  assert.deepEqual((await ok(directory(owner.c),"first project directory")).projects,[{id:projectRequest,name:"Fixture first project",mode:"manager"}]);
  assert.deepEqual(await ok(owner.c.from("work_project_members").select("employee_id").eq("project_id",projectRequest),"new project membership"),[]);
  assert.deepEqual(await ok(owner.c.from("work_project_creation_events").select("project_id,actor_employee_id").eq("project_id",projectRequest),"project audit"),[{project_id:projectRequest,actor_employee_id:owner.employee}]);
  assert.deepEqual(await ok(member.c.from("work_project_creation_events").select("project_id"),"nonowner audit"),[]);
  sql("delete from public.work_project_creation_events where project_id="+uuid(projectRequest)+"; delete from public.work_projects where id="+uuid(projectRequest)+";");
  console.log("Local Auth owner first project creation, retry, scope and audit passed");
  sql(`
    insert into public.work_projects(id,name) values (${uuid(projectA)},'Fixture A'),(${uuid(projectB)},'Fixture B');
    insert into public.work_project_members values
      (${uuid(projectA)},${uuid(pm.employee)},'pm'),(${uuid(projectA)},${uuid(member.employee)},'member'),
      (${uuid(projectB)},${uuid(outsider.employee)},'member'),(${uuid(projectA)},${uuid(disabled.employee)},'member');
    insert into public.work_capacity_schedule values (${uuid(member.employee)},'${week}',480);
    insert into public.leave_types values ('40000000-0000-0000-0000-000000000001','annual');
    insert into public.leave_requests(employee_id,leave_type_id,start_date,end_date,is_half_day,total_days,status,reason)
      values (${uuid(member.employee)},'40000000-0000-0000-0000-000000000001','${week}','${week}',true,0.5,'approved','Fixture private reason');
    notify pgrst, 'reload schema';
  `);
  // Wait for PostgREST schema cache after the local-only DDL.
  for (let i=0;i<30;i++) {
    const probe=await directory(pm.c);
    if (!probe.error) break;
    if(i===29) throw Error("Local PostgREST schema cache not ready");
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  const pmDir=await ok(directory(pm.c),"PM directory");
  assert.equal(pmDir.actorId,pm.employee);
  assert.deepEqual(pmDir.projects.map(p=>[p.id,p.mode]),[[projectA,"manager"]]);
  assert.deepEqual((await ok(directory(member.c),"employee directory")).projects.map(p=>[p.id,p.mode]),[[projectA,"employee"]]);
  assert.deepEqual((await ok(directory(outsider.c),"other project directory")).projects.map(p=>p.id),[projectB]);
  assert.deepEqual((await ok(directory(owner.c),"work owner directory")).projects.map(p=>p.id),[projectA,projectB]);
  assert.equal(await ok(directory(disabled.c),"disabled directory"),null);
  await denied(directory(client()),"anonymous directory");
  await denied(create(pm.c,projectB,"Forbidden"),"PM cross-project creation");
  const task=await ok(create(pm.c,projectA,"Fixture PM task"),"PM create");
  await denied(pm.c.rpc("work_assign_task",{p_task:task,p_employee:outsider.employee,p_minutes:120}),"cross-project assignment");
  await ok(pm.c.rpc("work_assign_task",{p_task:task,p_employee:member.employee,p_minutes:120}),"PM assign");
  await ok(pm.c.rpc("work_set_assignment_day",{p_task:task,p_employee:member.employee,p_date:week,p_minutes:90}),"PM allocate day");
  const own=await ok(create(member.c,projectA,"Fixture employee task"),"employee create");
  await denied(member.c.rpc("work_assign_task",{p_task:own,p_employee:pm.employee,p_minutes:120}),"employee reassignment");
  for(const status of ["ready","in_progress"])
    await ok(member.c.rpc("work_set_task_status",{p_task:own,p_status:status}),"employee status");
  await ok(member.c.rpc("work_set_reported_time",{p_task:own,p_date:reportedDate,p_minutes:75}),"employee report time");
  await denied(pm.c.rpc("work_set_reported_time",{p_task:own,p_date:reportedDate,p_minutes:75}),"PM reporting another employee time");
  await ok(member.c.rpc("work_set_task_status",{p_task:own,p_status:"review"}),"employee submit");
  await denied(member.c.rpc("work_set_task_status",{p_task:own,p_status:"approved"}),"employee approval");
  await denied(member.c.from("work_tasks").update({title:"Forbidden"}).eq("id",own),"direct task update");
  await ok(owner.c.rpc("work_set_task_status",{p_task:own,p_status:"approved"}),"work owner approval");
  const employeeView=await ok(workspace(member.c,projectA),"employee workspace");
  assert.equal(employeeView.work.mode,"employee");
  assert.equal(employeeView.work.actorId,member.employee);
  assert.ok(employeeView.work.tasks.some(t=>t.id===own));
  assert.ok(employeeView.work.assignments.some(a=>a.task_id===own&&a.employee_id===member.employee));
  assert.ok(employeeView.capacity.rows.length>0);
  assert.ok(employeeView.capacity.rows.every(row=>row.employee_id===member.employee));
  assert.ok(employeeView.capacity.rows.some(row=>row.work_date===week&&row.net_minutes===240));
  assert.ok(employeeView.work.reported.some(row=>row.task_id===own&&row.reported_minutes===75));
  const managerView=await ok(workspace(pm.c,projectA),"manager workspace");
  assert.ok(managerView.work.reported.some(row=>row.task_id===own&&row.reported_minutes===75));
  assert.ok(!JSON.stringify(managerView).includes("Fixture private reason"));
  assert.equal(managerView.work.mode,"manager");
  assert.ok(managerView.work.days.some(d=>d.task_id===task&&d.planned_minutes===90));
  assert.equal(await ok(workspace(outsider.c,projectA),"cross-project workspace"),null);
  assert.deepEqual(await ok(outsider.c.from("work_tasks").select("id").eq("project_id",projectA),"cross-project table read"),[]);
  await denied(create(disabled.c,projectA,"Forbidden"),"disabled creation");
  // Disable at the People account layer while retaining the exact existing Auth sessions.
  for(const actor of [pm,member,owner]){
    sql("update public.app_users set is_active=false where id="+uuid(actor.id)+";");
    try{
      assert.equal(await ok(directory(actor.c),"same-token People account suspension"),null);
      assert.equal(await ok(workspace(actor.c,projectA),"suspended People workspace"),null);
      assert.deepEqual(await ok(actor.c.from("work_tasks").select("id"),"suspended People table read"),[]);
      await denied(create(actor.c,projectA,"Forbidden"),"suspended People account write");
    }finally{sql("update public.app_users set is_active=true where id="+uuid(actor.id)+";");}
    assert.ok(await ok(directory(actor.c),"same-token People account restored"));
  }
  assert.equal(await ok(directory(disabled.c),"active People account cannot grant disabled Work"),null);
  console.log("Local Auth/API baseline read/write, scope, privacy and People suspension assertions passed");
  if(process.argv[3]){
    await cookieBoundary(actors,task,own,process.argv[3]);
    // Restore synthetic role for independent API same-token controls below.
    sql("update public.work_principals set enabled=true where employee_id="+uuid(pm.employee)+";");
    sql("update public.work_project_members set role='pm' where project_id="+uuid(projectA)+" and employee_id="+uuid(pm.employee)+";");
  }
  // Reproduce only the observed legacy own-row policy branch in a disposable database.
  // A row policy is not a column authorization boundary. This experiment is not a
  // production migration and deliberately does not model all HR/admin profile flows.
  console.log("Local legacy account authority candidate QA");
  sql(`
    alter table public.app_users enable row level security;
    create policy fixture_self_read on public.app_users for select to authenticated using (id=auth.uid());
    create policy fixture_self_update on public.app_users for update to authenticated using (id=auth.uid()) with check (id=auth.uid());
    grant select,update on public.app_users to authenticated;
    update public.app_users set is_active=false where id=${uuid(pm.id)};
    notify pgrst, 'reload schema';
  `);
  try {
    // Wait for PostgREST to see the fixture relation and the initial grants.
    for(let i=0;i<30;i++){
      const probe=await pm.c.from("app_users").select("full_name").eq("id",pm.id);
      if(!probe.error)break;
      if(i===29)throw Error("Legacy fixture schema cache not ready");
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    assert.equal(await ok(directory(pm.c),"legacy suspended Work"),null);
    const restored=await ok(pm.c.from("app_users").update({is_active:true}).eq("id",pm.id).select("is_active").single(),"synthetic legacy self-reactivation");
    assert.equal(restored.is_active,true);
    assert.ok(await ok(directory(pm.c),"synthetic legacy reactivation bypass"));
    console.log("Local legacy own-row policy reproduction: suspension bypass confirmed in synthetic fixture");
    // Candidate: deny direct client writes to authorization columns; preserve
    // ordinary profile writes. Any real administrative changes must be reviewed
    // independently and use a trusted server path.
    sql(`
      update public.app_users set is_active=false where id=${uuid(pm.id)};
      revoke update on public.app_users from public,anon,authenticated;
      revoke update(id,is_active,is_owner,full_name) on public.app_users from public,anon,authenticated;
      grant update(full_name) on public.app_users to authenticated;
      do $check$
      begin
        if has_column_privilege('authenticated','public.app_users','is_active','UPDATE')
          or has_column_privilege('authenticated','public.app_users','is_owner','UPDATE')
          or has_column_privilege('authenticated','public.app_users','id','UPDATE')
          or not has_column_privilege('authenticated','public.app_users','full_name','UPDATE') then
          raise exception 'Unexpected effective candidate column privileges';
        end if;
      end $check$;
      notify pgrst, 'reload schema';
    `);
    console.log("Local legacy candidate: effective SQL column privileges verified");
    const permissionDenied = async (request) => {
      const {error} = await request;
      assert.equal(error?.code,"42501","expected database permission denial");
    };
    console.log("Local legacy candidate: protected active field");
    await permissionDenied(pm.c.from("app_users").update({is_active:true}).eq("id",pm.id).select("is_active").single());
    console.log("Local legacy candidate: protected owner field");
    await permissionDenied(pm.c.from("app_users").update({is_owner:true}).eq("id",pm.id).select("is_owner").single());
    // Distinguish underlying PostgreSQL column policy from PostgREST request/return semantics.
    // The SQL probe rolls back and uses the same authenticated role and synthetic identity.
    console.log("Local legacy candidate: safe profile SQL role probe");
    sql(`
      begin;
      set local role authenticated;
      select set_config('request.jwt.claim.sub', ${uuid(pm.id)}::text, true);
      do $probe$
      declare edited text;
      begin
        update public.app_users set full_name='SQL probe' where id=auth.uid() returning full_name into edited;
        if edited is distinct from 'SQL probe' then raise exception 'Safe profile SQL probe failed'; end if;
      end $probe$;
      rollback;
    `);
    const safeProfileResult = async (request, label) => {
      const result=await request;
      if(result.error){
        const code=result.error.code;
        const safeCode=["42501","PGRST116","PGRST204","PGRST205","PGRST301","PGRST302","23502","42703"].includes(code)?code:"other";
        console.log("Local legacy profile API denial code: "+safeCode);
      }
      assert.ok(!result.error,label);
      return result.data;
    };
    console.log("Local legacy candidate: safe profile API minimal update");
    // PGRST204 means PostgREST rejected the payload before a SQL write. A SELECT
    // probe alone does not prove the PATCH schema cache is ready after GRANT/REVOKE.
    // Retry only this pre-execution cache error, with a strict bound; all other
    // failures and the final readback remain fatal.
    const minimalWrite=async()=>{
      for(let i=0;i<15;i++){
        const result=await pm.c.from("app_users").update({full_name:"Minimal fixture profile"}).eq("id",pm.id);
        if(result.error?.code!=="PGRST204"||i===14)return result;
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
      throw Error("Unreachable cache probe");
    };
    await safeProfileResult(minimalWrite(),"safe profile minimal write");
    const minimal=await ok(pm.c.from("app_users").select("full_name").eq("id",pm.id).single(),"safe profile minimal readback");
    assert.equal(minimal.full_name,"Minimal fixture profile");
    console.log("Local legacy candidate: safe profile API returning update");
    const profile=await safeProfileResult(pm.c.from("app_users").update({full_name:"Fixture profile"}).eq("id",pm.id).select("full_name").single(),"safe profile returning write");
    assert.equal(profile.full_name,"Fixture profile");
    console.log("Local legacy candidate: account readback");
    const account=await ok(pm.c.from("app_users").select("is_active,is_owner,full_name").eq("id",pm.id).single(),"protected account readback");
    assert.deepEqual(account,{is_active:false,is_owner:false,full_name:"Fixture profile"});
    console.log("Local legacy candidate: Work suspension read and write");
    assert.equal(await ok(directory(pm.c),"candidate preserves Work suspension"),null);
    await denied(create(pm.c,projectA,"Forbidden"),"candidate suspended Work write");
    console.log("Local legacy candidate: protected fields denied, safe profile update and Work suspension preserved");
  } finally {
    sql(`
      revoke all on public.app_users from authenticated;
      revoke update(full_name) on public.app_users from authenticated;
      drop policy fixture_self_read on public.app_users;
      drop policy fixture_self_update on public.app_users;
      alter table public.app_users disable row level security;
      update public.app_users set full_name=null where id=${uuid(pm.id)};
      update public.app_users set is_active=true where id=${uuid(pm.id)};
      notify pgrst, 'reload schema';
    `);
  }
  assert.ok(await ok(directory(pm.c),"fixture restored after account authority experiment"));
  console.log("Local owner-only project role administration QA");
  const initialAudit=await ok(owner.c.from("work_membership_events").select("id"),"initial owner audit");
  const setRole=(c,project,employee,role)=>c.rpc("work_set_project_role",{p_project:project,p_employee:employee,p_role:role});
  await denied(setRole(pm.c,projectA,member.employee,"pm"),"PM cannot grant roles");
  await denied(setRole(client(),projectA,member.employee,"pm"),"anonymous cannot grant roles");
  await denied(setRole(owner.c,projectA,disabled.employee,"pm"),"owner cannot promote disabled principal");
  await ok(setRole(owner.c,projectB,member.employee,"member"),"owner enrolls existing principal");
  await ok(setRole(owner.c,projectA,member.employee,"pm"),"owner promotes scoped PM");
  await ok(setRole(owner.c,projectA,member.employee,"pm"),"idempotent role update");
  const promoted=await ok(directory(member.c),"same-token promotion");
  assert.deepEqual(promoted.projects.map(p=>[p.id,p.mode]),[[projectA,"manager"],[projectB,"employee"]]);
  await denied(setRole(member.c,projectB,member.employee,"pm"),"project PM cannot self promote");
  await ok(setRole(owner.c,projectA,member.employee,"member"),"owner restores member role");
  await ok(setRole(owner.c,projectA,pm.employee,"member"),"owner downgrades PM");
  const audit=await ok(owner.c.from("work_membership_events").select("old_role,new_role,actor_user_id"),"owner membership audit");
  assert.equal(audit.length,initialAudit.length+4);
  assert.ok(audit.every(e=>e.actor_user_id===owner.id));
  assert.deepEqual(await ok(pm.c.from("work_membership_events").select("id"),"PM cannot read role audit"),[]);
  console.log("Local owner-only project role administration, audit and same-token promotion/downgrade passed");
  console.log("Local owner roster: non-owner denial");
  const ownerRoster=(c,project)=>c.rpc("work_owner_project_roster",{p_project:project});
  assert.equal(await ok(ownerRoster(pm.c,projectA),"PM roster denial"),null);
  assert.equal(await ok(ownerRoster(member.c,projectA),"member roster denial"),null);
  assert.equal(await ok(ownerRoster(disabled.c,projectA),"disabled roster denial"),null);
  console.log("Local owner roster: minimal active membership read");
  const roster=await ok(ownerRoster(owner.c,projectA),"owner roster");
  assert.equal(roster.projectId,projectA);
  assert.equal(roster.actorId,owner.employee);
  assert.ok(roster.rows.some(r=>r.employeeId===member.employee&&r.role==="member"&&r.active));
  assert.ok(roster.rows.every(r=>Object.keys(r).sort().join(",")==="active,employeeId,label,role"));
  const change=(c,role,expected)=>c.rpc("work_change_project_role",{p_project:projectA,p_employee:member.employee,p_role:role,p_expected_role:expected});
  console.log("Local owner roster: compare-and-set denial and promotion");
  await denied(change(pm.c,"pm","member"),"PM compare-and-set denial");
  await ok(change(owner.c,"pm","member"),"owner compare-and-set promotion");
  const beforeConflict=await ok(owner.c.from("work_membership_events").select("id"),"pre-conflict audit");
  console.log("Local owner roster: stale write HTTP conflict");
  const stale=await change(owner.c,"member","member");
  assert.equal(stale.status,409);
  assert.equal(stale.error?.code,"PT409");
  assert.ok((await ok(ownerRoster(owner.c,projectA),"stale role readback")).rows.some(r=>r.employeeId===member.employee&&r.role==="pm"));
  const afterConflict=await ok(owner.c.from("work_membership_events").select("id"),"post-conflict audit");
  assert.deepEqual(afterConflict.map(r=>r.id).sort(),beforeConflict.map(r=>r.id).sort());
  console.log("Local owner roster: restore current role");
  await ok(change(owner.c,"member","pm"),"owner compare-and-set restoration");
  console.log("Local owner minimal roster and stale role change denial passed");
  const downgraded=await ok(directory(pm.c),"same-token role downgrade");
  assert.equal(downgraded.projects[0].mode,"employee");
  await denied(pm.c.rpc("work_assign_task",{p_task:task,p_employee:member.employee,p_minutes:120}),"downgraded PM assignment");
  sql("update public.work_principals set enabled=false where employee_id="+uuid(pm.employee)+";");
  assert.equal(await ok(directory(pm.c),"same-token disable"),null);
  assert.equal(await ok(workspace(pm.c,projectA),"same-token disabled workspace"),null);
  console.log("Local genuine Auth + PostgREST: PM, employee, outsider, Work owner, disabled, anonymous, role downgrade and revocation passed");
  await require("./local-auth-enrollment.cjs")({admin,client,owner,member,disabled,ok,denied,sql,uuid,directory});
}
main().catch(error=>{
  // Do not emit browser call logs, URLs, headers, credentials, or arbitrary exception text.
  const kind=error instanceof assert.AssertionError?"assertion":error?.name==="TimeoutError"?"timeout":error instanceof TypeError?"type error":"setup/runtime error";
  console.error("Local Auth/API QA failed ("+kind+"); see last fixed stage label");
  process.exitCode=1;
});
