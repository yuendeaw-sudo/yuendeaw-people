// QA only: verify legacy privileged RLS with synthetic users in the full HR fixture.
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");

module.exports = async ({admin,owner,pm,member,outsider,ok}) => {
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
    assert.equal(await perm(a),true,"tracked active "+label);
    await write(a,true,"tracked active "+label);
    await setActive(a,false);
    assert.equal(await isOwner(a),false);
    assert.equal(await perm(a),false,"tracked suspended "+label);
    await write(a,false,"tracked suspended "+label);
    await setActive(a,true);
    assert.equal(await perm(a),true,"same-session restored "+label);
    await write(a,true,"tracked restored "+label);
  }
  assert.equal(await isOwner(owner),true);
  await override(pm,false);
  assert.equal(await perm(pm),false);
  await write(pm,false,"tracked explicit revoke over role");
  assert.equal(await perm(outsider),false);
  await write(outsider,false,"tracked explicit deny");
  await ok(admin.from("departments").update({description:"trusted service write"}).eq("id",department),"trusted service write");
  assert.deepEqual(await read(),{description:"trusted service write"});
  console.log("Full HR privileged RLS tracked migration: owner/role/override suspension, precedence, same-session restoration and trusted writes passed");

  // Check the self/manager paths that bypass the privileged permission helper.
  // The existing fixture leave is synthetic; only its reason is changed here.
  await ok(admin.from("employees").update({manager_id:pm.employee}).eq("id",member.employee),"fixture manager");
  const leave=await ok(admin.from("leave_requests").select("id,status").eq("employee_id",member.employee).single(),"fixture leave");
  // 0024 (main) lets a requester edit only a still-pending own request, so the
  // self/manager write checks run on a pending copy of the status and restore it after.
  await ok(admin.from("leave_requests").update({status:"pending"}).eq("id",leave.id),"fixture leave pending");
  const current=a=>ok(a.c.rpc("current_employee_id"),"HR current employee");
  const manager=a=>ok(a.c.rpc("is_manager_of",{_emp:member.employee}),"HR manager relation");
  const visible=async a=>(await ok(a.c.from("leave_requests").select("id").eq("id",leave.id),"fixture leave visibility")).length===1;
  const readLeave=()=>ok(admin.from("leave_requests").select("reason").eq("id",leave.id).single(),"trusted leave readback");
  const writeLeave=async(a,expected,label)=>{
    const before=await readLeave(), marker=randomUUID();
    const response=await a.c.from("leave_requests").update({reason:marker}).eq("id",leave.id).select("id");
    const after=await readLeave();
    if(expected){
      assert.ok(!response.error,label+" expected leave write");
      assert.deepEqual(response.data,[{id:leave.id}],label+" result");
      assert.deepEqual(after,{reason:marker},label+" readback");
    }else{
      assert.ok(response.error||response.data?.length===0,label+" denied response");
      assert.deepEqual(after,before,label+" denied readback");
    }
  };
  assert.equal(await manager(pm),true);
  assert.equal(await manager(outsider),false);
  assert.equal(await visible(outsider),false);
  await writeLeave(outsider,false,"unrelated employee");
  for(const [a,label] of [[member,"self"],[pm,"manager"]]){
    assert.equal(await current(a),a.employee);
    if(a===pm)assert.equal(await manager(a),true);
    assert.equal(await visible(a),true);
    await writeLeave(a,true,"tracked active "+label);
    await setActive(a,false);
    assert.equal(await current(a),null);
    if(a===pm)assert.equal(await manager(a),false);
    assert.equal(await visible(a),false,"tracked suspended "+label);
    await writeLeave(a,false,"tracked suspended "+label);
    await setActive(a,true);
    assert.equal(await current(a),a.employee);
    if(a===pm)assert.equal(await manager(a),true);
    assert.equal(await visible(a),true);
    await writeLeave(a,true,"tracked restored "+label);
  }
  assert.equal(await visible(outsider),false);
  await writeLeave(outsider,false,"tracked unrelated employee");
  await ok(admin.from("leave_requests").update({reason:"trusted fixture leave",status:leave.status}).eq("id",leave.id),"trusted leave write");
  assert.deepEqual(await readLeave(),{reason:"trusted fixture leave"});
  console.log("Full HR self/manager leave tracked migration: suspension, scope, same-session restoration and trusted readback passed");

  // Direct profile writes use a separate self-row policy. Isolate this gap
  // after the column grants and permission helper candidates are in place.
  const profileRead=a=>ok(admin.from("app_users").select("full_name,avatar_url,is_active,is_owner").eq("id",a.user).single(),"trusted profile readback");
  const profileWrite=async(actor,target,field,expected,label)=>{
    const before=await profileRead(target);
    const marker=field==="avatar_url"?"https://example.invalid/"+randomUUID()+".png":"Fixture "+randomUUID();
    const response=await actor.c.from("app_users").update({[field]:marker}).eq("id",target.user).select(field);
    const after=await profileRead(target);
    const wrote=after[field]===marker;
    assert.equal(wrote,Boolean(!response.error&&response.data?.length===1),label+" response/readback");
    assert.deepEqual(after,wrote?{...before,[field]:marker}:before,label+" readback");
    if(expected!==null)assert.equal(wrote,expected,label+" authorization");
    return wrote;
  };
  await profileWrite(member,outsider,"full_name",false,"ordinary cross-profile");
  await profileWrite(owner,outsider,"full_name",true,"active HR owner cross-profile");
  for(const [a,label] of [[member,"member"],[owner,"owner"]]){
    for(const field of ["full_name","avatar_url"])await profileWrite(a,a,field,true,"tracked active "+label);
    await setActive(a,false);
    for(const field of ["full_name","avatar_url"])await profileWrite(a,a,field,false,"tracked suspended "+label);
    if(a===owner)await profileWrite(a,outsider,"full_name",false,"tracked suspended owner cross-profile");
    const before=await profileRead(a);
    // 0026 keeps the 0024 is_active grant: a suspended own row is filtered by RLS
    // (0 rows) and the 0024 trigger blocks own-row is_active; the readback proves no change.
    const privilege=await a.c.from("app_users").update({is_active:true}).eq("id",a.user).select("is_active");
    assert.ok(privilege.error||(privilege.data??[]).length===0,"tracked protected status column");
    assert.deepEqual(await profileRead(a),before,"protected status readback");
    await setActive(a,true);
    await profileWrite(a,a,"full_name",true,"tracked restored "+label);
  }
  await profileWrite(member,outsider,"full_name",false,"tracked ordinary cross-profile");
  await profileWrite(owner,outsider,"full_name",true,"tracked active HR owner cross-profile");
  await ok(admin.from("app_users").update({full_name:"Trusted fixture profile"}).eq("id",outsider.user),"trusted profile write");
  assert.equal((await profileRead(outsider)).full_name,"Trusted fixture profile");
  console.log("Full HR direct account profile tracked migration: active name/avatar, suspended self/cross denial, protected columns, same-session restoration and trusted readback passed");

};
