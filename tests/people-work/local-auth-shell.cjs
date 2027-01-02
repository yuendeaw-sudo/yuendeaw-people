// Actual People layout + AppShell source in the disposable Next fixture only.
// The minimal HR schema below is synthetic, not production HR compatibility.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const origin="http://127.0.0.1:4174";

function prepare(fixture){
 const root=path.resolve(__dirname,"../..");
 const dest=fs.realpathSync(fixture);
 assert.equal(path.basename(dest),"next-app");
 assert.match(path.basename(path.dirname(dest)),/^work-auth\./);
 const copy=(from,to)=>{
  const target=path.join(dest,to);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(path.join(root,from),target);
 };
 copy("app/(app)/layout.tsx","app/(people-shell-qa)/layout.tsx");
 copy("app/(app)/work/page.tsx","app/(people-shell-qa)/shell-qa/page.tsx");
 // The actual layout redirects to /login when HR authority is absent. The
 // disposable fixture has no production login page; provide a public sentinel
 // outside the protected route group so we can assert the redirect, not a 404.
 const login=path.join(dest,"app/login/page.tsx");
 fs.mkdirSync(path.dirname(login),{recursive:true});
 fs.writeFileSync(login,'export default function Login(){return <h1>Fixture login boundary</h1>;}\n',{flag:"wx"});
 for(const name of ["AppShell","Icon","Logo","Modal","NotificationBell","StatusToast","ui"])
  copy("components/"+name+".tsx","components/"+name+".tsx");
}

async function run({actors,cookies,projectA,projectB,week,sql,uuid}){
 const [pm,member,outsider,owner,disabled]=actors;
 const stage=label=>console.log("Local actual shell QA stage: "+label);
 const {chromium}=require(process.env.WORK_BROWSER_DRIVER+"/node_modules/playwright");
 stage("synthetic HR read boundary");
 // Only SELECT is granted, own-row RLS on identity tables. No HR writes are
 // exposed. Existing core API/browser tests ran before this fixture extension.
 sql(`
  begin;
  create table public.employment_types(id uuid primary key,key text not null,name text not null);
  insert into public.employment_types values ('60000000-0000-0000-0000-000000000001','full_time','Fixture staff');
  alter table public.employees add column employment_type_id uuid references public.employment_types(id),
    add column position_title text, add column manager_id uuid references public.employees(id);
  update public.employees set employment_type_id='60000000-0000-0000-0000-000000000001';
  alter table public.app_users add column email text;
  create table public.employee_roles(employee_id uuid references public.employees(id),role_id uuid);
  create table public.permission_overrides(employee_id uuid references public.employees(id),module text,action text,allow boolean);
  create table public.notifications(id uuid primary key,user_id uuid,title text,body text,link text,kind text,is_read boolean,created_at timestamptz);
  revoke all on public.employment_types,public.employee_roles,public.permission_overrides,public.notifications from public,anon,authenticated;
  alter table public.employees enable row level security;
  alter table public.app_users enable row level security;
  alter table public.employment_types enable row level security;
  alter table public.employee_roles enable row level security;
  alter table public.permission_overrides enable row level security;
  alter table public.notifications enable row level security;
  create policy fixture_shell_employee on public.employees for select to authenticated using(user_id=auth.uid());
  create policy fixture_shell_account on public.app_users for select to authenticated using(id=auth.uid());
  create policy fixture_shell_type on public.employment_types for select to authenticated using(true);
  create policy fixture_shell_roles on public.employee_roles for select to authenticated using(employee_id in (select id from public.employees where user_id=auth.uid()));
  create policy fixture_shell_overrides on public.permission_overrides for select to authenticated using(employee_id in (select id from public.employees where user_id=auth.uid()));
  create policy fixture_shell_notifications on public.notifications for select to authenticated using(user_id=auth.uid());
  grant select on public.employees,public.app_users,public.employment_types,public.employee_roles,public.permission_overrides,public.notifications to authenticated;
  notify pgrst, 'reload schema';
  commit;
 `);
 let browser;
 try{
  // Schema-cache timing must not make the shell fixture fail spuriously.
  for(let i=0;i<30;i++){
   const [emp,user]=await Promise.all([
    pm.c.from("employees").select("id,user_id,status,employment_types(key)").eq("user_id",pm.id).single(),
    pm.c.from("app_users").select("is_owner,full_name,email").eq("id",pm.id).single()
   ]);
   if(!emp.error&&!user.error&&emp.data?.employment_types?.key==="full_time")break;
   if(i===29)throw Error("Synthetic HR read schema unavailable");
   await new Promise(resolve=>setTimeout(resolve,1000));
  }
  browser=await chromium.launch({channel:"chrome",headless:true});
  const href=project=>origin+"/shell-qa"+(project?"?project="+encodeURIComponent(project)+"&week="+week:"");
  const open=async(actor,width,project)=>{
   const context=await browser.newContext({viewport:{width,height:900}});
   if(actor)await context.addCookies(cookies.get(actor).split("; ").map(pair=>{
    const i=pair.indexOf("=");return {name:pair.slice(0,i),value:pair.slice(i+1),url:origin};
   }));
   const page=await context.newPage();page.setDefaultTimeout(30000);
   const errors=[];page.on("pageerror",()=>errors.push("browser runtime error"));
   try{
    await page.goto(href(project));
    await page.locator('body[data-work-hydrated="true"]').waitFor({state:"attached"});
    return {context,page,errors};
   }catch(e){await context.close();throw e;}
  };
  const menu=async(page,width)=>{
   if(width<1024){
    const header=page.locator("header").filter({hasText:"People OS"});
    await header.getByRole("button").first().click();
   }
   return page.locator("aside").filter({has:page.getByRole("link",{name:"หน้าหลัก",exact:true})});
  };
  const inspect=async(actor,width,project,heading,hasLink)=>{
   const view=await open(actor,width,project);
   try{
    const {page}=view;
    const main=page.getByRole("main");
    await main.waitFor();
    if(heading){
     await main.getByRole("heading",{name:"งาน",exact:true,level:1}).waitFor();
     if(heading==="pm"){
      await main.getByRole("tablist",{name:"มุมมอง"}).waitFor();
      // P1-03: a PM opens on "งานถึงไหน".
      await main.locator("[data-work-progress]").waitFor({state:"attached"});
     }else{
      assert.equal(await main.getByRole("tablist",{name:"มุมมอง"}).count(),0,"employee must not get team/queue tabs");
      assert.equal(await main.locator("#work-team-heading").count(),0);
      assert.equal(await main.locator("[data-work-progress]").count(),0);
     }
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"shell viewport overflow");
    }else{
     await main.locator("[role=alert],[role=status]").filter({hasText:/เปิดโปรเจกต์นี้ไม่ได้ อาจไม่มีสิทธิ์แล้ว|โหลดรายการโปรเจกต์ไม่สำเร็จ/}).first().waitFor();
     assert.equal(await main.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
    }
    const sidebar=await menu(page,width);
    const link=sidebar.getByRole("link",{name:"งาน",exact:true});
    if(hasLink){
     await link.waitFor({state:"visible"});
     assert.equal(await link.getAttribute("href"),"/work");
    }else assert.equal(await link.count(),0);
    assert.deepEqual(view.errors,[]);
   }finally{await view.context.close();}
  };
  for(const width of [1280,390]){
   for(const [actor,project,heading,link] of [
    [pm,projectA,"pm",true],[member,projectA,"employee",true],
    [owner,projectB,"pm",true],[disabled,projectA,null,false],
    [outsider,projectA,null,true]
   ]){
    stage("actual shell "+actor.label+" "+width);
    await inspect(actor,width,project,heading,link);
   }
  }
  // HR-level suspension is different from a Work-only disabled principal:
  // getAccessContext now denies the entire People shell before rendering.
  for(const width of [1280,390]){
   for(const [actor,project,heading] of [
    [pm,projectA,"pm"],[member,projectA,"employee"],[owner,projectB,"pm"]
   ]){
    stage("same-session People suspension in actual shell "+actor.label+" "+width);
    const cookie=cookies.get(actor);
    sql("update public.app_users set is_active=false where id="+uuid(actor.id)+";");
    try{
     const view=await open(actor,width,project);
     try{
      const {page}=view;
      await page.waitForURL(url=>url.origin===origin&&url.pathname==="/login");
      await page.getByRole("heading",{name:"Fixture login boundary",exact:true}).waitFor();
      assert.equal(await page.getByRole("main").count(),0,"protected shell rendered");
      assert.equal(await page.locator("aside").count(),0,"protected sidebar rendered");
      assert.equal(await page.getByRole("link",{name:"งาน",exact:true}).count(),0);
      assert.equal(await page.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
      assert.deepEqual(view.errors,[]);
     }finally{await view.context.close();}
    }finally{sql("update public.app_users set is_active=true where id="+uuid(actor.id)+";");}
    assert.equal(cookies.get(actor),cookie,"restoration must use original session");
    await inspect(actor,width,project,heading,true);
   }
  }
  console.log("Actual shell: HR suspension redirects to public login without protected content and original session restores PM/member/owner at both widths");
  stage("empty directory remains an authorized shell entry");
  sql("delete from public.work_project_members where project_id="+uuid(projectB)+" and employee_id="+uuid(outsider.employee)+";");
  try{
   const view=await open(outsider,1280);
   try{
    const main=view.page.getByRole("main");
    await main.getByRole("status").filter({hasText:"ยังไม่มีโปรเจกต์ที่คุณอยู่ ขอให้หัวหน้าเพิ่มชื่อคุณเข้าโปรเจกต์"}).waitFor();
    assert.equal(await main.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
    await (await menu(view.page,1280)).getByRole("link",{name:"งาน",exact:true}).waitFor();
    assert.deepEqual(view.errors,[]);
   }finally{await view.context.close();}
  }finally{sql("insert into public.work_project_members values ("+uuid(projectB)+","+uuid(outsider.employee)+",'member');");}
  console.log("Actual People layout/AppShell source: role-scoped menu, desktop/mobile and suspension/empty scope passed in synthetic HR fixture");
 }finally{
  if(browser)await browser.close();
  // Restore the identity table baseline before the independent legacy candidate.
  sql(`
   revoke select on public.employees,public.app_users,public.employment_types,public.employee_roles,public.permission_overrides,public.notifications from authenticated;
   drop policy fixture_shell_employee on public.employees;
   drop policy fixture_shell_account on public.app_users;
   alter table public.employees disable row level security;
   alter table public.app_users disable row level security;
   notify pgrst, 'reload schema';
  `);
 }
}
module.exports={prepare,run};
