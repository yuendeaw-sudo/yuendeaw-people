// QA-only: run the real HR profile route against disposable full HR data.
// The candidate auth source is transformed ONLY in a temporary Next app.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawn} = require("node:child_process");
const {createServerClient} = require("@supabase/ssr");
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));

module.exports = async function hrRouteAuthority({cfg,api,admin,owner,member,outsider,ok,root,fixture}) {
  assert.equal(api.origin,"http://127.0.0.1:54321");
  assert.ok(path.isAbsolute(fixture));
  const temp=fs.realpathSync(fixture);
  const runner=fs.realpathSync(process.env.RUNNER_TEMP);
  assert.ok(temp.startsWith(runner+path.sep),"CI temporary directory required");
  const fullTime=await ok(admin.from("employment_types").select("id").eq("key","full_time").single(),"fixture staff type");
  for(const a of [owner,member,outsider]){
    await ok(admin.from("employees").update({employment_type_id:fullTime.id,status:"active"}).eq("id",a.employee),"fixture current staff");
    await ok(admin.from("app_users").update({is_active:true}).eq("id",a.user),"fixture active account");
  }
  const cookies=new Map();
  for(const a of [owner,member]){
    const jar=new Map();
    const ssr=createServerClient(api.origin,cfg.ANON_KEY,{cookies:{
      getAll:()=>[...jar].map(([name,value])=>({name,value})),
      setAll:values=>values.forEach(({name,value})=>value?jar.set(name,value):jar.delete(name))
    }});
    const session=(await ok(a.c.auth.getSession(),"local source session")).session;
    assert.ok(session);
    await ok(ssr.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token}),"local SSR session");
    assert.ok(jar.size>0);
    cookies.set(a,[...jar].map(([name,value])=>name+"="+encodeURIComponent(value)).join("; "));
  }
  const endpoint="http://127.0.0.1:4176/api/profile";
  const request=async(a,body)=>fetch(endpoint,{method:"PATCH",redirect:"manual",headers:{
    "content-type":"application/json",...(a?{cookie:cookies.get(a)}:{})
  },body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  const profile=async a=>ok(admin.from("employees").select("address,status").eq("id",a.employee).single(),"fixture profile readback");
  const auditCount=async a=>{
    const {count,error}=await admin.from("audit_logs").select("id",{head:true,count:"exact"}).eq("actor_id",a.user).eq("entity_id",a.employee).eq("action","self_update_profile");
    assert.ok(!error,"fixture audit count");
    assert.ok(Number.isInteger(count));
    return count;
  };
  const setActive=(a,value)=>ok(admin.from("app_users").update({is_active:value}).eq("id",a.user),"trusted account status");
  const patchCandidate=source=>{
    const select='select("is_owner, full_name, email")';
    const guard='  if (!isCurrentStaff(';
    assert.equal(source.split(select).length,2,"review changed HR account selection");
    assert.equal(source.split(guard).length,2,"review changed HR staff guard");
    return source.replace(select,'select("is_owner, is_active, full_name, email")')
      .replace(guard,'  if (appUser?.is_active !== true) return null;\n'+guard);
  };
  for(const candidate of [false,true]){
    const app=fs.mkdtempSync(path.join(temp,"hr-profile-"));
    const copy=rel=>{
      const dest=path.join(app,rel);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.copyFileSync(path.join(root,rel),dest);
    };
    for(const rel of ["package.json","tsconfig.json","lib/auth.ts","lib/office-policy.ts","lib/permissions.ts","lib/supabase/server.ts","lib/supabase/admin.ts","app/api/profile/route.ts","app/api/employee/status/route.ts"])copy(rel);
    if(candidate){
      const f=path.join(app,"lib/auth.ts");
      fs.writeFileSync(f,patchCandidate(fs.readFileSync(f,"utf8")));
    }
    fs.symlinkSync(path.join(root,"node_modules"),path.join(app,"node_modules"),"dir");
    const env=Object.fromEntries(["PATH","HOME","TMPDIR","LANG"].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    const child=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port","4176"],{
      cwd:app,env:{...env,NEXT_TELEMETRY_DISABLED:"1",NEXT_PUBLIC_SUPABASE_URL:api.origin,NEXT_PUBLIC_SUPABASE_ANON_KEY:cfg.ANON_KEY,SUPABASE_SERVICE_ROLE_KEY:cfg.SERVICE_ROLE_KEY},stdio:"ignore",detached:true
    });
    let spawnFailed=false;
    child.on("error",()=>{spawnFailed=true;});
    try{
      for(let i=0;i<60;i++){
        if(spawnFailed||child.exitCode!==null)throw Error("Isolated HR route process exited");
        try{
          const response=await request(null,{address:"Anonymous"});
          if(response.status===401)break;
        }catch{}
        if(i===59)throw Error("Isolated HR route unavailable");
        await delay(1000);
      }
      const other=await profile(outsider);
      for(const a of [member,owner]){
        const label=candidate?"candidate":"baseline";
        const beforeAudit=await auditCount(a);
        const normal=label+" ordinary profile";
        const success=await request(a,{address:normal,employee_id:outsider.employee,status:"inactive",is_owner:true});
        assert.equal(success.status,200,"active HR profile must succeed");
        assert.deepEqual((await success.json()).changed,["address"]);
        assert.deepEqual(await profile(a),{address:normal,status:"active"});
        assert.deepEqual(await profile(outsider),other,"other profile unchanged");
        assert.equal(await auditCount(a),beforeAudit+1,"ordinary audit recorded once");
        await setActive(a,false);
        assert.equal(await ok(a.c.rpc("work_project_directory"),"suspended Work directory"),null);
        const suspended=await request(a,{address:label+" suspended profile"});
        const after=await profile(a);
        const afterAudit=await auditCount(a);
        if(candidate){
          assert.equal(suspended.status,401,"candidate suspended HR route denied");
          assert.deepEqual(after,{address:normal,status:"active"},"candidate denied write unchanged");
          assert.equal(afterAudit,beforeAudit+1,"candidate no denied audit");
        }else{
          const wrote=after.address===label+" suspended profile";
          assert.ok([200,401].includes(suspended.status),"unexpected baseline status");
          assert.equal(wrote,suspended.status===200,"baseline HTTP/readback agreement");
          assert.equal(afterAudit,beforeAudit+1+Number(wrote),"baseline audit agreement");
          console.log("Full HR actual profile route suspended "+(a===owner?"owner":"member")+": "+(wrote?"write reproduced":"denied"));
        }
        await setActive(a,true);
        const restored=await request(a,{address:label+" restored profile"});
        assert.equal(restored.status,200,"same cookie restored");
        assert.equal((await profile(a)).address,label+" restored profile");
        await ok(admin.from("employees").update({status:"inactive"}).eq("id",a.employee),"trusted inactive employee");
        const inactive=await request(a,{address:"Should not change"});
        assert.equal(inactive.status,401,"inactive employee denied");
        assert.equal((await profile(a)).address,label+" restored profile");
        await ok(admin.from("employees").update({status:"active"}).eq("id",a.employee),"trusted employee restoration");
      }
      // Exercise a real owner-only service-role write through the same shared
      // auth guard. All mutations and audit rows are disposable fixture data.
      const statusRequest=async(a)=>fetch("http://127.0.0.1:4176/api/employee/status",{
        method:"POST",redirect:"manual",headers:{"content-type":"application/json",...(a?{cookie:cookies.get(a)}:{})},
        body:JSON.stringify({employeeId:outsider.employee,action:"reactivate"}),signal:AbortSignal.timeout(30000)
      });
      const statusAudit=async()=>{
        const {count,error}=await admin.from("audit_logs").select("id",{head:true,count:"exact"}).eq("entity_id",outsider.employee).eq("action","reactivate");
        assert.ok(!error&&Number.isInteger(count),"fixture employment audit count");
        return count;
      };
      const resetTarget=()=>ok(admin.from("employees").update({status:"inactive"}).eq("id",outsider.employee),"fixture target inactive");
      await resetTarget();
      const initialAudit=await statusAudit();
      assert.equal((await statusRequest(null)).status,401,"anonymous employment write denied");
      assert.equal((await statusRequest(member)).status,403,"ordinary member employment write denied");
      assert.equal((await profile(outsider)).status,"inactive");
      assert.equal(await statusAudit(),initialAudit);
      assert.equal((await statusRequest(owner)).status,200,"active owner employment write");
      assert.equal((await profile(outsider)).status,"active");
      assert.equal(await statusAudit(),initialAudit+1);
      await resetTarget();
      await setActive(owner,false);
      const suspended=await statusRequest(owner);
      const wrote=(await profile(outsider)).status==="active";
      assert.ok([200,401].includes(suspended.status),"employment route suspension response");
      assert.equal(wrote,suspended.status===200,"employment route response/readback agreement");
      assert.equal(await statusAudit(),initialAudit+1+Number(wrote),"employment route audit agreement");
      if(candidate)assert.equal(suspended.status,401,"candidate suspended owner employment write denied");
      else console.log("Full HR actual employment route suspended owner: "+(wrote?"write reproduced":"denied"));
      await setActive(owner,true);
      await resetTarget();
      assert.equal((await statusRequest(owner)).status,200,"same-cookie restored owner employment write");
      assert.equal((await profile(outsider)).status,"active");
      assert.equal(await statusAudit(),initialAudit+2+Number(wrote));
      console.log("Full HR actual employment route "+(candidate?"QA-only account guard candidate":"unchanged baseline")+": owner, ordinary member, anonymous, suspension, restoration and audit readback checked");
      console.log("Full HR actual profile route "+(candidate?"QA-only account guard candidate":"unchanged baseline")+": active profile, cross-profile isolation, audit and same-cookie restoration checked");
    }finally{
      if(child.pid&&child.exitCode===null&&child.signalCode===null){
        const done=new Promise(resolve=>{
          const timer=setTimeout(()=>resolve(false),10000);
          child.once("exit",()=>{clearTimeout(timer);resolve(true);});
        });
        try{process.kill(-child.pid,"SIGTERM");}catch{}
        if(!await done){try{process.kill(-child.pid,"SIGKILL");}catch{}throw Error("Isolated HR process did not exit");}
      }
    }
  }
};
