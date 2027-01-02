// Full tracked HR + People Work migration chain; disposable loopback Supabase only.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {randomUUID} = require("node:crypto");
const {createClient} = require("@supabase/supabase-js");

const cfg = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const api = new URL(cfg.API_URL), db = new URL(cfg.DB_URL);
assert.equal(api.origin, "http://127.0.0.1:54321");
assert.equal(api.pathname, "/");
assert.equal(db.hostname, "127.0.0.1");
assert.equal(db.port, "54322");
assert.equal(db.pathname, "/postgres");
assert.ok(["postgres:", "postgresql:"].includes(db.protocol));
assert.ok(cfg.ANON_KEY && cfg.SERVICE_ROLE_KEY);
const options = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const client = () => createClient(api.origin,cfg.ANON_KEY,options);
const admin = createClient(api.origin,cfg.SERVICE_ROLE_KEY,options);
const root = path.resolve(__dirname,"../..");
function sql(input, file, label) {
  const result = spawnSync("psql",[cfg.DB_URL,"-X","-v","ON_ERROR_STOP=1","-f",file||"-"],{input,encoding:"utf8"});
  // Never print raw SQL errors or connection values.
  if(result.status!==0) throw Error("Disposable SQL failed: "+(file?path.basename(file):label||"fixture assertion"));
}
function id(value) {
  assert.match(value,/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  return "'"+value+"'::uuid";
}
async function ok(query,label) {
  const {data,error}=await query;
  assert.ok(!error,label+" failed ("+(error?.code||"api")+")");
  return data;
}
async function denied(query,label) {
  const {error}=await query;
  assert.ok(error,label+" unexpectedly succeeded");
}
async function actor(label) {
  const email=label+"-"+randomUUID()+"@example.invalid", password=randomUUID()+"Aa1!";
  const created=await ok(admin.auth.admin.createUser({email,password,email_confirm:true}),"fixture auth creation");
  const user=created.user.id, employee=randomUUID(), c=client();
  // The real HR trigger links an existing account by email; no manual app_users insertion.
  await ok(admin.from("employees").insert({id:employee,email,first_name:"Fixture "+label,status:"active"}),"HR employee creation");
  const linked=await ok(admin.from("employees").select("user_id").eq("id",employee).single(),"HR identity link");
  assert.equal(linked.user_id,user);
  await ok(c.auth.signInWithPassword({email,password}),"fixture password login");
  assert.equal((await ok(c.auth.getUser(),"verified user")).user.id,user);
  return {user,employee,c};
}
const directory = a => a.c.rpc("work_project_directory");
const create = (a,p) => a.c.rpc("work_create_task",{p_project:p,p_title:"Fixture task",p_minutes:120});
async function main() {
  const hr=path.join(root,"supabase/migrations"), work=path.join(root,"db/people-work");
  const migrations=fs.readdirSync(hr).filter(f=>f.endsWith(".sql")).sort();
  assert.deepEqual(migrations.map(f=>f.slice(0,4)),["0001","0002","0003","0004","0005","0006","0007","0008","0009","0010","0011","0012","0013","0015","0016","0017","0018","0019","0020","0021","0024","0025","0026","0027","0028","0031","0036","0037","0038","0039"],"Migration chain changed; review before applying");
  const workMigration="0027_people_work_initial.sql";
  // 0028 (M1 owner account guard) only replaces the 0024 trigger body and comes right after Work;
  // 0031 (DATA-18 leave quota guard) comes after it.
  assert.equal(migrations[migrations.indexOf("0028_owner_account_guard.sql")-1],workMigration);
  assert.equal(migrations[migrations.indexOf("0031_leave_quota_guard.sql")-1],"0028_owner_account_guard.sql");
  // 0036 (WORK-TYPES-1 project types) only adds tables/RPCs on top of the Work schema.
  assert.equal(migrations[migrations.indexOf("0036_work_project_types.sql")-1],"0031_leave_quota_guard.sql");
  // 0037 (WORK-TYPES-2) only replaces the two 0036 functions and adds settings_defaults.
  assert.equal(migrations[migrations.indexOf("0037_work_project_type_fixes.sql")-1],"0036_work_project_types.sql");
  // 0038 (WORKROOM-P1-01) converts the task statuses to the Workroom set: todo replaces ready.
  assert.equal(migrations[migrations.indexOf("0038_workroom_task_status.sql")-1],"0037_work_project_type_fixes.sql");
  // 0039 (WORKROOM-P1-02) adds task fields and primary/collaborator roles on top of the 0038 statuses.
  assert.equal(migrations[migrations.indexOf("0039_workroom_task_fields.sql")-1],"0038_workroom_task_status.sql");
  const drafts=fs.readdirSync(work).filter(f=>/^draft-(?:00[1-9]|010)-.*\.sql$/.test(f)).sort();
  assert.deepEqual(drafts,["draft-001-task-boundary.sql","draft-002-daily-plan.sql","draft-003-reported-time.sql","draft-004-project-snapshot.sql","draft-005-capacity.sql","draft-006-project-directory.sql","draft-007-project-role-admin.sql","draft-008-enrollment.sql","draft-009-project-creation.sql","draft-010-schedule-provisioning.sql"]);
  // Full HR exercises the exact tracked migration, not a substituted draft.
  // Keep isolated minimal-schema tests on drafts and fail if their SQL diverges.
  const expected="-- People Work initial schema: release candidate, isolated QA only until owner release acceptance.\n-- Derived from the ten reviewed Work drafts, preserving order and SQL statements.\n-- No enrollment, seed data, or production activation. One atomic transaction.\nbegin;\n"+drafts.map(f=>{
    const lines=fs.readFileSync(path.join(work,f),"utf8").trimEnd().split("\n");
    const a=lines.indexOf("begin;"), b=lines.lastIndexOf("commit;");
    assert.ok(a>=0 && b===lines.length-1 && lines.filter(l=>l==="begin;"||l==="commit;").length===2 && lines.slice(0,a).every(l=>l.startsWith("--")),"Unexpected draft transaction boundary: "+f);
    return "\n-- Source: "+f+"\n"+lines.slice(a+1,b).join("\n")+"\n";
  }).join("")+"\nnotify pgrst, 'reload schema';\ncommit;\n";
  assert.equal(fs.readFileSync(path.join(hr,workMigration),"utf8"),expected,"Tracked Work migration diverges from reviewed drafts");
  console.log("Tracked Work migration matches all ten ordered draft SQL bodies");
  if(process.env.WORK_QA_TRACKED_CLI==="1"){
    // Validate the actual CLI ledger and empty synthetic identity/work tables
    // before creating any test actors. Connection is still pinned to loopback.
    const versions=migrations.map(f=>"'"+f.slice(0,4)+"'").join(",");
    sql("do $workqa$ begin "+
      "if (select array_agg(version::text order by version) from supabase_migrations.schema_migrations) is distinct from array["+versions+"]::text[] then raise exception 'Unexpected CLI migration ledger'; end if; "+
      "if exists(select 1 from auth.users) or exists(select 1 from public.employees) or exists(select 1 from public.work_principals) or exists(select 1 from public.work_projects) then raise exception 'Expected empty synthetic identity and Work tables'; end if; "+
      "end $workqa$;","", "CLI ledger and empty identities");
    console.log("Tracked CLI migration ledger exact; replay successful; no pre-existing synthetic identities or Work projects");
  }else{
    sql("do $workqa$ begin if to_regclass('public.app_users') is not null then raise exception 'Expected fresh database'; end if; end $workqa$;","", "fresh database before raw migration");
    for(const f of migrations){sql(undefined,path.join(hr,f));console.log("Tracked migration applied: "+f);}
  }
  sql("notify pgrst, 'reload schema';");
  for(let i=0;i<30;i++){
    const probe=await admin.from("employees").select("id").limit(1);
    if(!probe.error)break;
    if(i===29)throw Error("Full HR schema cache not ready");
    await new Promise(r=>setTimeout(r,1000));
  }
  const owner=await actor("owner"), pm=await actor("pm"), member=await actor("member"),
    outsider=await actor("outsider"), pending=await actor("pending"), legacy=await actor("legacy");
  const a=randomUUID(), b=randomUUID(), week="2026-12-07";
  sql("update public.app_users set is_owner=true where id in ("+id(owner.user)+","+id(legacy.user)+");");
  sql([owner,pm,member,outsider].map(x=>"insert into public.work_principals(user_id,employee_id,enabled,is_work_owner) values ("+id(x.user)+","+id(x.employee)+",true,"+(x===owner)+");").join("\n"));
  sql("insert into public.work_projects(id,name) values ("+id(a)+",'Fixture A'),("+id(b)+",'Fixture B');"+
    "insert into public.work_project_members values ("+id(a)+","+id(pm.employee)+",'pm'),("+id(a)+","+id(member.employee)+",'member'),("+id(b)+","+id(outsider.employee)+",'member');"+
    "insert into public.work_capacity_schedule values ("+id(member.employee)+",'"+week+"',480);"+
    "insert into public.leave_requests(employee_id,leave_type_id,start_date,end_date,is_half_day,total_days,status,reason) select "+id(member.employee)+",id,'"+week+"','"+week+"',true,0.5,'approved','Fixture private reason' from public.leave_types where key='annual';");
  assert.equal(await ok(directory(legacy),"legacy owner without Work enrollment"),null);
  assert.deepEqual((await ok(directory(pm),"PM directory")).projects.map(x=>x.id),[a]);
  assert.equal(await ok(directory(pending),"pending directory"),null);
  await denied(create(pm,b),"cross-project creation");
  const task=await ok(create(pm,a),"PM create");
  await ok(pm.c.rpc("work_assign_task",{p_task:task,p_employee:member.employee,p_minutes:120}),"PM assignment");
  await ok(pm.c.rpc("work_set_assignment_day",{p_task:task,p_employee:member.employee,p_date:week,p_minutes:90}),"PM plan");
  const own=await ok(create(member,a),"employee task");
  for(const status of ["todo","in_progress"])await ok(member.c.rpc("work_set_task_status",{p_task:own,p_status:status}),"employee status");
  await ok(member.c.rpc("work_set_reported_time",{p_task:own,p_date:"2026-12-01",p_minutes:75}),"employee time");
  const snapshot=await ok(pm.c.rpc("work_project_workspace_snapshot",{p_project:a,p_week_start:week}),"full HR workspace");
  assert.ok(snapshot.capacity.rows.some(x=>x.employee_id===member.employee&&x.work_date===week&&x.net_minutes===240),"actual HR half-day capacity");
  assert.ok(snapshot.work.reported.some(x=>x.task_id===own&&x.reported_minutes===75));
  assert.ok(!JSON.stringify(snapshot).includes("Fixture private reason"));
  assert.equal(await ok(outsider.c.rpc("work_project_workspace_snapshot",{p_project:a,p_week_start:week}),"cross-project snapshot"),null);
  await denied(pm.c.rpc("work_enroll_employee",{p_employee:pending.employee}),"PM enrollment");
  await ok(owner.c.rpc("work_enroll_employee",{p_employee:pending.employee}),"owner enrollment");
  assert.deepEqual((await ok(directory(pending),"same-session enrolled")).projects,[]);
  // Actual PostgREST/Auth round-trip for the owner-only schedule boundary.
  const scheduleArgs={p_employee:member.employee,p_week_start:week};
  const initial=[480,null,null,null,null,null,null], planned=[480,0,360,null,null,null,null];
  const readSchedule=c=>c.rpc("work_owner_week_schedule",scheduleArgs);
  const setSchedule=(c,expected,minutes)=>c.rpc("work_set_week_schedule",{...scheduleArgs,p_expected:expected,p_minutes:minutes});
  assert.deepEqual((await ok(readSchedule(owner.c),"owner schedule")).minutes,initial);
  assert.equal(await ok(readSchedule(pm.c),"PM raw schedule denial"),null);
  assert.equal(await ok(readSchedule(member.c),"employee raw schedule denial"),null);
  await denied(setSchedule(pm.c,initial,planned),"PM schedule mutation");
  await denied(setSchedule(member.c,initial,planned),"employee schedule mutation");
  await ok(setSchedule(owner.c,initial,planned),"owner explicit weekly schedule");
  assert.deepEqual((await ok(readSchedule(owner.c),"owner schedule readback")).minutes,planned);
  await ok(setSchedule(owner.c,planned,planned),"owner no-op schedule");
  const stale=await setSchedule(owner.c,initial,[null,0,360,null,null,null,null]);
  assert.equal(stale.error?.code,"PT409","stale expected schedule must conflict");
  assert.deepEqual((await ok(readSchedule(owner.c),"stale schedule readback")).minutes,planned);
  const capacity=await ok(pm.c.rpc("work_project_week_capacity",{p_project:a,p_week_start:week}),"PM net schedule");
  assert.deepEqual(capacity.rows.filter(x=>x.employee_id===member.employee).map(x=>x.net_minutes),[240,0,360,null,null,null,null]);
  assert.equal(await ok(outsider.c.rpc("work_project_week_capacity",{p_project:a,p_week_start:week}),"outsider capacity"),null);
  await ok(setSchedule(owner.c,planned,initial),"restore initial schedule");
  assert.deepEqual((await ok(readSchedule(owner.c),"restored schedule")).minutes,initial);
  const audit=await ok(owner.c.from("work_capacity_schedule_events").select("actor_employee_id,old_minutes,new_minutes").eq("employee_id",member.employee).order("id"),"schedule audit");
  assert.deepEqual(audit.map(x=>[x.actor_employee_id,x.old_minutes,x.new_minutes]),[[owner.employee,null,0],[owner.employee,null,360],[owner.employee,0,null],[owner.employee,360,null]]);
  assert.deepEqual(await ok(pm.c.from("work_capacity_schedule_events").select("id"),"PM audit isolation"),[]);
  console.log("Full HR owner schedule API: explicit zero/unknown, scoped net leave, stale conflict and audit passed");
  // Concurrent HTTP transactions (not merely sequential stale submissions).
  // Same verified owner in two independent Supabase clients, one snapshot.
  const secondOwner=client();
  const session=(await ok(owner.c.auth.getSession(),"owner QA session")).session;
  assert.ok(session,"owner QA session missing");
  await ok(secondOwner.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token}),"second owner QA client");
  const raceExpected=initial.slice();
  const left=[480,120,0,null,null,null,null], right=[480,null,240,0,null,null,null];
  const outcomes=await Promise.all([setSchedule(owner.c,raceExpected,left),setSchedule(secondOwner,raceExpected,right)]);
  const winners=outcomes.map((x,i)=>x.error?-1:i).filter(i=>i>=0);
  assert.equal(winners.length,1,"exactly one concurrent weekly schedule write must succeed");
  const winner=winners[0], loser=1-winner, winningValues=[left,right][winner];
  assert.equal(outcomes[loser].error?.code,"PT409","losing concurrent write must be stale");
  assert.deepEqual((await ok(readSchedule(owner.c),"concurrent schedule readback")).minutes,winningValues,"no mixed or partially committed week");
  const racedAudit=await ok(owner.c.from("work_capacity_schedule_events").select("actor_employee_id,work_date,old_minutes,new_minutes").eq("employee_id",member.employee).order("id"),"concurrent schedule audit");
  const changed=winningValues.flatMap((v,i)=>v===initial[i]?[]:[[owner.employee,new Date(Date.parse(week+"T00:00:00Z")+i*86400000).toISOString().slice(0,10),initial[i],v]]);
  assert.equal(racedAudit.length,audit.length+changed.length,"loser must not append audit events");
  assert.deepEqual(racedAudit.slice(audit.length).map(x=>[x.actor_employee_id,x.work_date,x.old_minutes,x.new_minutes]),changed);
  const raceCapacity=await ok(pm.c.rpc("work_project_week_capacity",{p_project:a,p_week_start:week}),"PM concurrent schedule readback");
  assert.deepEqual(raceCapacity.rows.filter(x=>x.employee_id===member.employee).map(x=>x.net_minutes),[240,...winningValues.slice(1)]);
  await ok(setSchedule(owner.c,winningValues,initial),"restore concurrent schedule");
  assert.deepEqual((await ok(readSchedule(owner.c),"restored concurrent schedule")).minutes,initial);
  console.log("Full HR concurrent schedule API: one winner, PT409 loser, atomic week/audit and scoped PM readback passed");

  console.log("Full HR schema: Auth auto-link, scoped tasks/time/capacity, enrollment and legacy owner separation passed");

  // Test the tracked shared account migration without any fixture-only policy patches.
  await ok(admin.from("app_users").update({is_active:false}).eq("id",pm.user),"trusted suspension");
  assert.equal(await ok(directory(pm),"suspended Work"),null);
  const prior=await pm.c.from("app_users").update({is_active:true}).eq("id",pm.user).select("is_active");
  const observed=await ok(admin.from("app_users").select("is_active").eq("id",pm.user).single(),"baseline account readback");
  assert.equal(observed.is_active,Boolean(!prior.error&&prior.data?.some(x=>x.is_active===true)));
  console.log("Full HR baseline self-reactivation: "+(observed.is_active?"reproduced":"not reproduced"));
  // Before any QA-only HR patch, prove the downstream effect on actual Work
  // RPCs using the same suspended session and an independently authorized readback.
  const probeWorkAfterAccountWrite=async()=>{
    const visible=await ok(directory(pm),"Work directory after account write");
    const workspace=await ok(pm.c.rpc("work_project_workspace_snapshot",{p_project:a,p_week_start:week}),"Work workspace after account write");
    const title="Fixture authority probe "+randomUUID();
    const mutation=await pm.c.rpc("work_create_task",{p_project:a,p_title:title,p_minutes:15});
    const rows=await ok(owner.c.from("work_tasks").select("id").eq("project_id",a).eq("title",title),"independent Work task readback");
    assert.ok(rows.length<=1,"unexpected duplicate authority probe");
    const taskCreated=rows.length===1;
    if(taskCreated){
      assert.ok(!mutation.error,"created task must agree with response");
      assert.equal(mutation.data,rows[0].id,"created task identity readback");
    }else{
      assert.ok(mutation.error,"denied task must agree with response");
    }
    return {directoryVisible:visible!==null,workspaceVisible:workspace!==null,taskCreated};
  };
  const trackedWorkAuthority={selfReactivated:observed.is_active,...await probeWorkAfterAccountWrite()};
  console.log("Tracked Work authority after self-reactivation attempt: "+JSON.stringify(trackedWorkAuthority));
  sql("update public.app_users set is_active=false where id="+id(pm.user)+";");
  // Allow schema propagation; never patch the tracked migration.
  let profile;
  for(let i=0;i<30;i++){
    profile=await member.c.from("app_users").update({full_name:"Fixture profile"}).eq("id",member.user).select("full_name");
    if(!profile.error)break;
    if(i===29)throw Error("Tracked profile update failed ("+(profile.error?.code||"api")+")");
    await new Promise(r=>setTimeout(r,1000));
  }
  assert.deepEqual(profile.data,[{full_name:"Fixture profile"}]);
  // 0026 keeps the 0024 is_active column grant, so RLS filters the suspended row
  // (0 rows, no error) and the 0024 trigger blocks own-row changes. Either way: no change.
  {
    const self=await pm.c.from("app_users").update({is_active:true}).eq("id",pm.user).select("is_active");
    assert.ok(self.error||(self.data??[]).length===0,"self-reactivation unexpectedly succeeded");
    const still=await ok(admin.from("app_users").select("is_active").eq("id",pm.user).single(),"self-reactivation readback");
    assert.equal(still.is_active,false,"self-reactivation changed the account");
  }
  assert.deepEqual(await probeWorkAfterAccountWrite(),{directoryVisible:false,workspaceVisible:false,taskCreated:false},"candidate must deny downstream Work access after attempted self-reactivation");
  console.log("Tracked account migration: downstream Work directory, workspace and task creation denied");
  await denied(member.c.from("app_users").update({is_owner:true}).eq("id",member.user),"self-promotion");
  // 0024 (production) lets an active HR owner change another account's is_active; 0026 keeps that.
  assert.deepEqual(await ok(legacy.c.from("app_users").update({is_active:true}).eq("id",pm.user).select("is_active"),"HR owner reactivation (0024)"),[{is_active:true}]);
  await ok(admin.from("app_users").update({is_active:false}).eq("id",pm.user),"trusted re-suspension");
  await denied(member.c.from("app_users").update({email:"changed@example.invalid"}).eq("id",member.user),"identity email write");
  await denied(member.c.from("app_users").update({created_at:"2026-01-01T00:00:00Z"}).eq("id",member.user),"creation timestamp write");
  const otherBefore=await ok(admin.from("app_users").select("full_name,avatar_url").eq("id",outsider.user).single(),"other profile baseline");
  const cross=await member.c.from("app_users").update({full_name:"Disallowed cross-profile write"}).eq("id",outsider.user).select("full_name");
  assert.ok(cross.error||cross.data?.length===0,"cross-profile write returned rows");
  assert.deepEqual(await ok(admin.from("app_users").select("full_name,avatar_url").eq("id",outsider.user).single(),"other profile readback"),otherBefore);
  const avatar="https://example.invalid/fixture-avatar.png";
  assert.deepEqual(await ok(member.c.from("app_users").update({avatar_url:avatar}).eq("id",member.user).select("avatar_url"),"ordinary avatar write"),[{avatar_url:avatar}]);
  assert.deepEqual(await ok(admin.from("app_users").select("avatar_url").eq("id",member.user).single(),"avatar readback"),{avatar_url:avatar});
  const unchanged=await ok(admin.from("app_users").select("is_active").eq("id",pm.user).single(),"suspension readback");
  assert.equal(unchanged.is_active,false);
  assert.equal(await ok(directory(pm),"same-session suspended Work"),null);
  await denied(create(pm,a),"suspended task creation");
  const ordinary=await ok(admin.from("app_users").select("is_owner,full_name").eq("id",member.user).single(),"profile readback");
  assert.deepEqual(ordinary,{is_owner:false,full_name:"Fixture profile"});
  await ok(admin.from("app_users").update({is_active:true}).eq("id",pm.user),"trusted restoration");
  assert.ok(await ok(directory(pm),"same-session restored Work"));
  await ok(admin.from("employees").update({status:"inactive"}).eq("id",pm.employee),"trusted HR employee inactive");
  assert.equal(await ok(directory(pm),"same-session inactive employee Work"),null);
  await denied(create(pm,a),"inactive employee task creation");
  await ok(admin.from("employees").update({status:"active"}).eq("id",pm.employee),"trusted HR employee restore");
  assert.ok(await ok(directory(pm),"same-session HR employee restored"));
  console.log("Full HR tracked: protected account columns, profile and avatar isolation, trusted account/employee suspension and restoration passed");
  const request=randomUUID(), projectName="Fixture new project";
  await denied(pm.c.rpc("work_create_project",{p_request:request,p_name:projectName}),"full HR scoped PM project creation");
  assert.equal(await ok(owner.c.rpc("work_create_project",{p_request:request,p_name:projectName}),"full HR owner project creation"),request);
  assert.equal(await ok(owner.c.rpc("work_create_project",{p_request:request,p_name:projectName}),"full HR owner project retry"),request);
  assert.deepEqual(await ok(owner.c.from("work_project_creation_events").select("project_id,actor_employee_id").eq("project_id",request),"full HR project audit"),[{project_id:request,actor_employee_id:owner.employee}]);
  assert.deepEqual(await ok(owner.c.from("work_project_members").select("employee_id").eq("project_id",request),"full HR new project membership"),[]);
  assert.ok((await ok(directory(owner),"full HR owner new project directory")).projects.some(p=>p.id===request&&p.name===projectName));
  console.log("Full HR owner project creation and idempotent audit passed");
  const typed=randomUUID(), typedArgs={p_request:typed,p_name:"Fixture typed show",p_template:"show",p_has_production:true,p_anchor:"2027-02-14",p_categories:null,p_settings:{venue:"Fixture venue"}};
  await denied(pm.c.rpc("work_create_typed_project",typedArgs),"full HR scoped PM typed project creation");
  assert.equal(await ok(owner.c.rpc("work_create_typed_project",typedArgs),"full HR owner typed project creation"),typed);
  assert.equal(await ok(owner.c.rpc("work_create_typed_project",typedArgs),"full HR owner typed project retry"),typed);
  assert.deepEqual(await ok(owner.c.from("work_project_profiles").select("template_key,has_production,anchor_date").eq("project_id",typed),"full HR typed profile"),[{template_key:"show",has_production:true,anchor_date:"2027-02-14"}]);
  assert.equal((await ok(owner.c.from("work_tasks").select("id").eq("project_id",typed),"full HR typed starter tasks")).length,12);
  assert.equal((await ok(member.c.from("work_project_types").select("key"),"full HR member type catalog")).length,4);
  assert.deepEqual(await ok(member.c.from("work_project_profiles").select("project_id").eq("project_id",typed),"full HR outsider typed profile"),[]);
  console.log("Full HR typed project creation (0036): owner-only, idempotent, 12 starter tasks, scoped profile read passed");
  await require("./full-hr-route-authority.cjs")({cfg,api,admin,owner,member,outsider,ok,root,fixture:path.dirname(process.argv[2])});
  await require("./full-hr-privileged-rls.cjs")({admin,owner,pm,member,outsider,ok,sql,root});
  // M1 (0028): people:edit alone cannot change an owner account's is_active; other accounts and owners are unchanged.
  const hrAdmin=await actor("hr-admin");
  for(const x of [owner,legacy,outsider]) await ok(admin.from("app_users").update({is_active:true}).eq("id",x.user),"trusted M1 fixture status");
  const hrRole=await ok(admin.from("roles").select("id").eq("key","hr_admin").single(),"hr_admin role");
  await ok(admin.from("employee_roles").insert({employee_id:hrAdmin.employee,role_id:hrRole.id}),"hr_admin role assignment");
  const ownerSuspend=await hrAdmin.c.from("app_users").update({is_active:false}).eq("id",owner.user).select("is_active");
  assert.ok(ownerSuspend.error,"people:edit suspended an owner account");
  assert.equal(ownerSuspend.error.code,"42501");
  assert.equal((await ok(admin.from("app_users").select("is_active").eq("id",owner.user).single(),"owner readback after HR attempt")).is_active,true);
  assert.deepEqual(await ok(hrAdmin.c.from("app_users").update({is_active:false}).eq("id",outsider.user).select("is_active"),"people:edit suspends a non-owner"),[{is_active:false}]);
  assert.deepEqual(await ok(hrAdmin.c.from("app_users").update({is_active:true}).eq("id",outsider.user).select("is_active"),"people:edit restores a non-owner"),[{is_active:true}]);
  assert.deepEqual(await ok(legacy.c.from("app_users").update({is_active:false}).eq("id",owner.user).select("is_active"),"owner suspends another owner"),[{is_active:false}]);
  await ok(admin.from("app_users").update({is_active:true}).eq("id",owner.user),"trusted owner restoration");
  await denied(owner.c.from("app_users").update({is_active:false}).eq("id",owner.user),"owner self-suspension");
  await denied(hrAdmin.c.from("app_users").update({is_owner:false}).eq("id",owner.user),"people:edit owner flag write");
  assert.deepEqual(await ok(admin.from("app_users").select("is_owner,is_active").eq("id",owner.user).single(),"owner final readback"),{is_owner:true,is_active:true});
  console.log("Full HR M1 (0028): people:edit cannot change an owner account's is_active; non-owner accounts and owners unchanged");
  // Write only the tracked observation, never substitute candidate results.
  if(process.argv[3]) fs.writeFileSync(process.argv[3],JSON.stringify(trackedWorkAuthority),{mode:0o600,flag:"wx"});
}
main().catch(e=>{console.error("Full HR QA failed: "+(e instanceof Error?e.message:"unknown"));process.exitCode=1;});
