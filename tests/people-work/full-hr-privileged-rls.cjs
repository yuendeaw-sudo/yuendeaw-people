// QA only: verify legacy privileged RLS with synthetic users in the full HR fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {randomUUID} = require("node:crypto");

module.exports = async ({admin,owner,pm,member,outsider,ok,sql,root}) => {
  const department=randomUUID(), role=randomUUID();
  const edit={p_module:"admin_settings",p_action:"edit"};
  // The legacy RPC uses underscore-prefixed named parameters.
  const perm=a=>ok(a.c.rpc("auth_has_perm",{_module:edit.p_module,_action:edit.p_action}),"HR edit permission");
  const isOwner=a=>ok(a.c.rpc("auth_is_owner"),"HR owner permission");
  const setActive=(a,value)=>ok(admin.from("app_users").update({is_active:value}).eq("id",a.user),"trusted fixture status");
  const override=(a,allow)=>ok(admin.from("permission_overrides").upsert({
    employee_id:a.employee,module:"admin_settings",action:"edit",allow
  },{onConflict:"employee_id,module,action"}),"fixture override");
  const read=()=>ok(admin.from("departments").select("description").eq("id",department).single(),"fixture department readback");
  const write=async(a,expected,label)=>{
    const before=await read(), marker=randomUUID();
    const response=await a.c.from("departments").update({description:marker}).eq("id",department).select("id");
    const after=await read();
    if(expected){
      assert.ok(!response.error,label+" expected write");
      assert.deepEqual(response.data,[{id:department}],label+" update result");
      assert.deepEqual(after,{description:marker},label+" readback");
    }else{
      assert.ok(response.error||response.data?.length===0,label+" denied response");
      assert.deepEqual(after,before,label+" denied readback");
    }
  };
  await ok(admin.from("departments").insert({id:department,name:"Fixture RLS department",description:"initial"}),"fixture department");
  const permission=await ok(admin.from("permissions").select("id").eq("module","admin_settings").eq("action","edit").single(),"fixture permission");
  await ok(admin.from("roles").insert({id:role,key:"fixture-"+role,name:"Fixture role"}),"fixture role");
  await ok(admin.from("role_permissions").insert({role_id:role,permission_id:permission.id}),"fixture role permission");
  await ok(admin.from("employee_roles").insert({employee_id:pm.employee,role_id:role}),"fixture role assignment");
  await override(member,true);
  await override(outsider,false);
  const cases=[[owner,"owner"],[pm,"role"],[member,"explicit grant"]];
  for(const [a] of cases)await setActive(a,true);
  assert.equal(await isOwner(owner),true);
  assert.equal(await isOwner(pm),false);
  assert.equal(await perm(outsider),false);
  await write(outsider,false,"explicit deny");
  // Explicit revoke must take precedence over a role grant.
  await override(pm,false);
  assert.equal(await perm(pm),false);
  await write(pm,false,"role with explicit revoke");
  await ok(admin.from("permission_overrides").delete().eq("employee_id",pm.employee).eq("module","admin_settings").eq("action","edit"),"remove fixture revoke");
  for(const [a,label] of cases){
    assert.equal(await perm(a),true);
    await write(a,true,"baseline active "+label);
    await setActive(a,false);
    assert.equal(await ok(a.c.rpc("work_project_directory"),"suspended Work directory"),null);
    const granted=await perm(a);
    assert.equal(typeof granted,"boolean");
    await write(a,granted,"baseline suspended "+label);
    if(a===owner)assert.equal(await isOwner(a),granted);
    console.log("Full HR privileged RLS baseline suspended "+label+": "+(granted?"write reproduced":"denied"));
    await setActive(a,true);
  }
  // Reuse the actual legacy definitions, modifying only the account-status guard.
  // Never apply to hosted DB; caller has already verified the disposable loopback fixture.
  const source=fs.readFileSync(path.join(root,"supabase/migrations/0002_rls.sql"),"utf8");
  const extract=name=>{
    const start=source.indexOf("create or replace function public."+name+"(");
    assert.ok(start>=0,"legacy helper missing");
    const end=source.indexOf("$$;",start);
    assert.ok(end>start,"legacy helper terminator missing");
    return source.slice(start,end+3);
  };
  const ownerHelper=extract("auth_is_owner"), permissionHelper=extract("auth_has_perm");
  const ownerGuard="where id = auth.uid()";
  assert.equal(ownerHelper.split(ownerGuard).length,2,"review legacy owner helper");
  const caseGuard="select case";
  assert.equal(permissionHelper.split(caseGuard).length,2,"review legacy permission helper");
  const candidateOwner=ownerHelper.replace(ownerGuard,ownerGuard+" and is_active is true");
  const candidatePerm=permissionHelper.replace(caseGuard,caseGuard+
    "\n    when not exists (select 1 from public.app_users where id = auth.uid() and is_active is true) then false");
  sql("begin;\n"+candidateOwner+"\n"+candidatePerm+"\nnotify pgrst, 'reload schema';\ncommit;");
  for(const [a,label] of cases){
    assert.equal(await perm(a),true,"candidate active "+label);
    await write(a,true,"candidate active "+label);
    await setActive(a,false);
    assert.equal(await isOwner(a),false);
    assert.equal(await perm(a),false,"candidate suspended "+label);
    await write(a,false,"candidate suspended "+label);
    await setActive(a,true);
    assert.equal(await perm(a),true,"same-session restored "+label);
    await write(a,true,"candidate restored "+label);
  }
  assert.equal(await isOwner(owner),true);
  await override(pm,false);
  assert.equal(await perm(pm),false);
  await write(pm,false,"candidate explicit revoke over role");
  assert.equal(await perm(outsider),false);
  await write(outsider,false,"candidate explicit deny");
  await ok(admin.from("departments").update({description:"trusted service write"}).eq("id",department),"trusted service write");
  assert.deepEqual(await read(),{description:"trusted service write"});
  console.log("Full HR privileged RLS QA-only candidate: owner/role/override suspension, precedence, same-session restoration and trusted writes passed");
};
