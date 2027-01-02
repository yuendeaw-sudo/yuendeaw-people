// Genuine Next Server Actions, browser cookies and local DB readback. No hosted access.
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
module.exports=async function browserActions({actors,cookies,projectA,projectB,week,reportedDate,workspace,ok,sql,uuid,admin,emptyOnly=false}){
 const [pm,member,outsider,owner,disabled]=actors;
 const stage=(label)=>console.log("Local browser QA stage: "+label);
 const {chromium}=require(process.env.WORK_BROWSER_DRIVER+"/node_modules/playwright");
 const origin="http://127.0.0.1:4174";
 const url=(project,selectedWeek=week,path="/work",view)=>origin+path+"?week="+selectedWeek+(project?"&project="+encodeURIComponent(project):"")+(view?"&view="+view:"");
 stage("launch Chromium");
 const browser=await chromium.launch({channel:"chrome",headless:true});
 const open=async(actor,width,project,selectedWeek=week,path="/work",view)=>{
  const context=await browser.newContext({viewport:{width,height:900}});
  if(actor)await context.addCookies(cookies.get(actor).split("; ").map(pair=>{
   const i=pair.indexOf("=");return {name:pair.slice(0,i),value:pair.slice(i+1),url:origin};
  }));
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const errors=[];page.on("pageerror",()=>errors.push("browser runtime error"));
  await page.goto(url(project,selectedWeek,path,view));
  await page.locator('body[data-work-hydrated="true"]').waitFor({state:"attached"});
  return {page,context,errors};
 };
 const settings=(actor,width,project,selectedWeek=week)=>open(actor,width,project,selectedWeek,"/work/settings");
 const noOverflow=async(page,label)=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+" viewport overflow");
 // kind: "pm" (has the มุมมอง tabs, opens on งานถึงไหน since P1-03) or "employee" (only งานฉัน).
 const ready=async(page,kind,width,view="progress")=>{
  await page.getByRole("heading",{name:"งาน",exact:true,level:1}).waitFor();
  if(kind==="pm"){
   await page.getByRole("tablist",{name:"มุมมอง"}).waitFor();
   if(view==="progress")await page.locator("[data-work-progress]").waitFor({state:"attached"});
   if(view==="team"){
    await page.locator("#work-team-heading").waitFor({state:"attached"});
    // An empty project shows the first-task card instead of the team (RAINBOW simplify #2).
    const team=page.locator("section[aria-labelledby=work-team-heading]");
    if(await team.getAttribute("data-work-team")==="empty")assert.equal(await team.getByRole("status").filter({hasText:"ยังไม่มีงานให้สรุป"}).count(),1);
    else assert.equal(await team.locator("details[data-work-week-table]").isVisible(),width>=1024);
   }
  }else assert.equal(await page.getByRole("tablist",{name:"มุมมอง"}).count(),0,"employee must not get team/queue tabs");
  await noOverflow(page,"work");
 };
 const DENIED=/เปิดโปรเจกต์นี้ไม่ได้ อาจไม่มีสิทธิ์แล้ว|โหลดรายการโปรเจกต์ไม่สำเร็จ/;
 const sheetOf=page=>page.locator("[data-work-sheet]");
 const fact=(sheet,name)=>sheet.locator(`xpath=.//dt[normalize-space()="${name}"]/following-sibling::dd[1]`);
 const cardOf=(page,title)=>page.locator("article[data-task-card]").filter({has:page.getByText(title,{exact:true})});
 const idle=page=>page.waitForFunction(()=>!document.querySelector("[aria-busy=true]"));
 const closed=async page=>{await sheetOf(page).waitFor({state:"detached"});await idle(page);};
 const view=(page,name)=>page.getByRole("tablist",{name:"มุมมอง"}).getByRole("tab",{name}).click();
 const fillCreate=async(page,title)=>{
  await page.locator("button:visible",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).click();
  const sheet=sheetOf(page);
  // P1-03: the project field shows only when there is more than one project to choose.
  const project=sheet.locator("select[name=project]");
  if(await project.count())await project.selectOption(projectA);
  else assert.equal(await sheet.locator("input[type=hidden][name=project]").inputValue(),projectA);
  await sheet.locator("[name=title]").fill(title);
  // P1-03: hours sit under "เพิ่มเติม" (folded).
  await sheet.locator("[data-create-more] summary").click();
  await sheet.locator("[name=hours]").fill("2");
  return sheet;
 };
 const create=async(page,title)=>{
  const sheet=await fillCreate(page,title);
  await sheet.getByRole("button",{name:"สร้างงาน",exact:true}).click();
  await closed(page);
 };
 // Team view: open a person's task (desktop row or mobile card), then the task sheet.
 const openFromTeam=async(page,width,label,title)=>{
  await view(page,"ทีม");
  // Person cards on every width (RAINBOW simplify); the wide daily table is folded.
  const person=page.locator("section[aria-labelledby=work-team-heading] article").filter({hasText:label});
  const toggle=person.locator("button[aria-expanded]");
  if(await toggle.getAttribute("aria-expanded")!=="true")await toggle.click();
  await person.locator("[id^=work-person-]").getByRole("button",{name:title}).first().click();
  await sheetOf(page).waitFor();
  return sheetOf(page);
 };
 const plan=async(page,sheet,employee,date,hours)=>{
  await sheet.getByRole("button",{name:"จัดเวลารายวัน",exact:true}).click();
  const f=sheet.getByRole("form",{name:"จัดเวลารายวัน"});
  await f.locator("[name=employee]").selectOption(employee);
  await f.locator("[name=date]").fill(date);
  await f.locator("[name=hours]").fill(hours);
  await f.getByRole("button",{name:"บันทึกเวลารายวัน",exact:true}).click();
  await closed(page);
 };
 const assignFromQueue=async(page,title,employee,hours)=>{
  await view(page,/^งานถึงไหน/);
  await page.getByRole("button",{name:"เลือกคนทำ "+title,exact:true}).click();
  const sheet=sheetOf(page);
  await sheet.locator("input[type=radio][value='"+employee+"']").check();
  await sheet.locator("[name=hours]").fill(hours);
  await sheet.getByRole("button",{name:"มอบงาน",exact:true}).click();
  await closed(page);
 };
 const status=async(page,title)=>(await cardOf(page,title).locator("p span").first().innerText()).trim();
 // Card button → 4-second undo window → automatic submit and reload.
 const move=async(page,title,label,expected)=>{
  await cardOf(page,title).getByRole("button",{name:label,exact:true}).click();
  const undo=page.getByRole("button",{name:"เลิกทำ",exact:true});
  await undo.waitFor();
  await undo.waitFor({state:"detached",timeout:20000});
  await idle(page);
  if(expected)assert.equal(await status(page,title),expected);
 };
 const tasks=async(actor)=> (await ok(workspace(actor.c,projectA),"browser database readback")).work;
 try{
  for(const width of [1280,390]){
   // Owner supplies explicit hours on /work/settings (even before the first project).
   {
    stage("Owner explicit schedule "+width+(emptyOnly?" zero-project":""));
    const a=await settings(owner,width,emptyOnly?undefined:projectA),b=await settings(owner,width,emptyOnly?undefined:projectA);
    const scheduleWeek=emptyOnly?(width===1280?"2027-02-08":"2027-02-15"):(width===1280?"2027-02-22":"2027-03-01");
    const region=p=>p.getByRole("region",{name:"ตารางเวลาทำงาน"});
    const choose=async p=>{
     const panel=region(p);
     await panel.locator("[name=scheduleEmployee]").selectOption(member.employee);
     await panel.locator("[name=scheduleWeek]").fill(scheduleWeek);
     await panel.getByRole("button",{name:"โหลดตารางเวลาทำงาน",exact:true}).click();
     await panel.locator("[name=scheduleDay0]").waitFor();
     return panel;
    };
    const read=()=>ok(owner.c.rpc("work_owner_week_schedule",{p_employee:member.employee,p_week_start:scheduleWeek}),"browser schedule readback");
    let pmView;
    const net=async actor=>await ok(actor.c.rpc("work_project_week_capacity",{p_project:projectA,p_week_start:scheduleWeek}),"schedule scoped capacity readback");
    // Day i of the member in the PM team view; the cell carries "แผน X / พร้อม Y" for screen readers.
    const pmDay=async(i)=>{
     const page=pmView.page,team=page.locator("section[aria-labelledby=work-team-heading]");
     const person=team.locator("article").filter({hasText:"Fixture member"});
     const toggle=person.locator("button[aria-expanded]");
     if(await toggle.getAttribute("aria-expanded")!=="true")await toggle.click();
     return person.locator("ol li").nth(i);
    };
    const dayHas=async(i,pattern)=>{await (await pmDay(i)).getByText(pattern).waitFor({state:"attached"});};
    try{
     const first=await choose(a.page),stale=await choose(b.page);
     if(!emptyOnly){
      stage("PM reads unprovisioned week "+width);
      pmView=await open(pm,width,projectA,scheduleWeek,"/work","team");
      await ready(pmView.page,"pm",width,"team");
      await dayHas(0,/พร้อม ไม่ทราบ/);
     }
     await first.locator("[name=scheduleDay0]").fill("480");
     await first.locator("[name=scheduleDay1]").fill("0");
     await first.getByRole("button",{name:"บันทึกตารางเวลาทำงาน",exact:true}).click();
     await first.getByText("บันทึกตารางเวลาทำงานสำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน",{exact:true}).waitFor();
     assert.deepEqual((await read()).minutes,[480,0,null,null,null,null,null]);
     await stale.locator("[name=scheduleDay2]").fill("360");
     await stale.getByRole("button",{name:"บันทึกตารางเวลาทำงาน",exact:true}).click();
     await stale.getByText("ไม่สามารถยืนยันตารางเวลาล่าสุดได้ กรุณาโหลดตารางใหม่",{exact:true}).waitFor();
     assert.deepEqual((await read()).minutes,[480,0,null,null,null,null,null]);
     if(pmView){
      stage("PM refresh sees owner-provisioned scoped capacity "+width);
      await pmView.page.reload();
      await pmView.page.locator('body[data-work-hydrated="true"]').waitFor({state:"attached"});
      await ready(pmView.page,"pm",width,"team");
      await dayHas(0,/พร้อม 8 ชม\./);
      await dayHas(1,/พร้อม 0 ชม\./);
      await dayHas(2,/พร้อม ไม่ทราบ/);
      const scoped=await net(pm);
      assert.deepEqual(scoped.rows.filter(r=>r.employee_id===member.employee).map(r=>r.net_minutes),[480,0,null,null,null,null,null]);
      const raw=await pm.c.rpc("work_owner_week_schedule",{p_employee:member.employee,p_week_start:scheduleWeek});
      assert.ok(raw.error||raw.data===null,"PM must not read owner schedule");
      const outside=await outsider.c.rpc("work_project_week_capacity",{p_project:projectA,p_week_start:scheduleWeek});
      assert.ok(outside.error||outside.data===null,"out-of-scope capacity must be denied");
      assert.deepEqual(pmView.errors,[]);
     }
     // Two independent browser sessions submit the same verified snapshot concurrently.
     // The rejected editor must discard stale fields, reload the winner and allow
     // the owner to intentionally reapply their change without losing the winner.
     stage("Owner browser schedule race and recovery "+width+(emptyOnly?" zero-project":""));
     assert.equal(await stale.locator("[name=scheduleDay0]").count(),0,"stale editor must be cleared");
     await choose(b.page);
     assert.equal(await stale.locator("[name=scheduleDay0]").inputValue(),"480");
     assert.equal(await stale.locator("[name=scheduleDay1]").inputValue(),"0");
     await first.locator("[name=scheduleDay3]").fill("120");
     await stale.locator("[name=scheduleDay4]").fill("240");
     const panels=[first,stale];
     const save=panel=>panel.getByRole("button",{name:"บันทึกตารางเวลาทำงาน",exact:true}).click();
     await Promise.all(panels.map(save));
     const successText="บันทึกตารางเวลาทำงานสำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน";
     const failureText="ไม่สามารถยืนยันตารางเวลาล่าสุดได้ กรุณาโหลดตารางใหม่";
     const messages=await Promise.all(panels.map(async panel=>{
      const status=panel.getByRole("status");
      await status.waitFor();
      return (await status.innerText()).trim();
     }));
     assert.equal(messages.filter(m=>m===successText).length,1,"exactly one browser save must win");
     assert.equal(messages.filter(m=>m===failureText).length,1,"losing browser must require fresh read");
     const winner=messages.indexOf(successText),loser=1-winner;
     const winningWeek=winner===0?[480,0,null,120,null,null,null]:[480,0,null,null,240,null,null];
     assert.deepEqual((await read()).minutes,winningWeek,"browser race must preserve the complete winning week");
     assert.equal(await panels[loser].locator("[name=scheduleDay0]").count(),0,"conflict must discard stale edit");
     await choose([a.page,b.page][loser]);
     for(let i=0;i<7;i++)assert.equal(await panels[loser].locator("[name=scheduleDay"+i+"]").inputValue(),winningWeek[i]===null?"":String(winningWeek[i]));
     await panels[loser].locator("[name=scheduleDay"+(loser===0?3:4)+"]").fill(loser===0?"120":"240");
     await save(panels[loser]);
     await panels[loser].getByText(successText,{exact:true}).waitFor();
     const recoveredWeek=[480,0,null,120,240,null,null];
     assert.deepEqual((await read()).minutes,recoveredWeek,"recovery must preserve both intentional changes");
     if(pmView){
      await pmView.page.reload();
      await pmView.page.locator('body[data-work-hydrated="true"]').waitFor({state:"attached"});
      await ready(pmView.page,"pm",width,"team");
      await dayHas(3,/พร้อม 2 ชม\./);
      await dayHas(4,/พร้อม 4 ชม\./);
      const scoped=await net(pm);
      assert.deepEqual(scoped.rows.filter(r=>r.employee_id===member.employee).map(r=>r.net_minutes),recoveredWeek);
      assert.deepEqual(pmView.errors,[]);
     }
     console.log("Actual browser concurrent schedule conflict, fresh reload and intentional recovery passed at "+width);
     await noOverflow(a.page,"schedule");
     assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
     for(const path of ["/work","/work/settings"]){
      const nonowner=await open(member,width,emptyOnly?undefined:projectA,week,path);
      try{assert.equal(await region(nonowner.page).count(),0);}finally{await nonowner.context.close();}
     }
     console.log("Actual owner schedule Server Actions, stale conflict, zero/unknown and role isolation passed at "+width);
    }finally{if(pmView)await pmView.context.close();await a.context.close();await b.context.close();}
   }

   {
   stage("Owner first-time enrollment "+width+(emptyOnly?" zero-project":""));
   const enrollmentEmployeeId=randomUUID(),created=await ok(admin.auth.admin.createUser({email:"browser-enrollment-"+randomUUID()+"@example.invalid",password:randomUUID()+"Aa1!",email_confirm:true}),"browser enrollment synthetic account");
   const enrollmentUserId=created.user.id;
   let enrollmentPage,stalePage;
   const region=page=>page.getByRole("region",{name:"เปิดสิทธิ์ใช้ระบบงาน"});
   const selectCandidate=panel=>panel.locator("[name=enrollmentEmployee]").selectOption(enrollmentEmployeeId);
   const submitEnrollment=panel=>panel.getByRole("button",{name:"เปิดสิทธิ์พนักงาน",exact:true}).click();
   const assertDenied=panel=>panel.getByText("ไม่สามารถยืนยันการเปิดสิทธิ์ได้ กรุณาโหลดหน้าใหม่",{exact:true}).waitFor();
   const readAudit=()=>ok(owner.c.from("work_enrollment_events").select("employee_id,actor_employee_id").eq("employee_id",enrollmentEmployeeId),"browser enrollment audit readback");
   try{
    sql(`insert into public.employees(id,user_id,status,first_name) values (${uuid(enrollmentEmployeeId)},${uuid(enrollmentUserId)},'active','Fixture browser enrollment'); insert into public.app_users(id,is_owner,is_active) values (${uuid(enrollmentUserId)},false,true);`);
    if(emptyOnly){
     // /work itself shows only the empty state; the owner reaches settings from its link.
     const home=await open(owner,width);
     try{
      await home.page.getByRole("status").filter({hasText:"ยังไม่มีโปรเจกต์ที่คุณอยู่"}).waitFor();
      assert.equal(await home.page.getByRole("region",{name:"เปิดสิทธิ์ใช้ระบบงาน"}).count(),0);
      assert.equal(await home.page.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
      assert.equal(await home.page.getByRole("link",{name:"⚙︎ ตั้งค่างาน"}).getAttribute("href"),"/work/settings");
     }finally{await home.context.close();}
     for(const path of ["/work","/work/settings"]){
      const nonowner=await open(member,width,undefined,week,path);
      try{
       if(path==="/work"){
        await nonowner.page.getByRole("status").filter({hasText:"ยังไม่มีโปรเจกต์ที่คุณอยู่"}).waitFor();
        assert.equal(await nonowner.page.getByRole("link",{name:/ตั้งค่างาน/}).count(),0);
       }
       assert.equal(await region(nonowner.page).count(),0);
       assert.equal(await nonowner.page.getByRole("region",{name:"สร้างโปรเจกต์งาน"}).count(),0);
       assert.deepEqual(nonowner.errors,[]);
      }finally{await nonowner.context.close();}
     }
    }
    enrollmentPage=await settings(owner,width,projectA);
    if(emptyOnly)assert.equal(await enrollmentPage.page.getByRole("region",{name:"จัดการสิทธิ์โปรเจกต์"}).count(),0);
    let panel=region(enrollmentPage.page);
    await selectCandidate(panel);
    stage("Enrollment stale target suspension "+width);
    sql("update public.app_users set is_active=false where id="+uuid(enrollmentUserId)+";");
    try{
     await submitEnrollment(panel);
     await assertDenied(panel);
     assert.deepEqual(await readAudit(),[]);
    }finally{sql("update public.app_users set is_active=true where id="+uuid(enrollmentUserId)+";");}
    await enrollmentPage.context.close();
    enrollmentPage=await settings(owner,width,projectA);
    panel=region(enrollmentPage.page);
    await selectCandidate(panel);
    stage("Enrollment stale owner suspension "+width);
    sql("update public.app_users set is_active=false where id="+uuid(owner.id)+";");
    try{
     await submitEnrollment(panel);
     await assertDenied(panel);
    }finally{sql("update public.app_users set is_active=true where id="+uuid(owner.id)+";");}
    assert.deepEqual(await readAudit(),[]);
    assert.ok((await ok(owner.c.rpc("work_owner_enrollment_candidates"),"eligible after denied enrollment")).rows.some(r=>r.employeeId===enrollmentEmployeeId));
    await enrollmentPage.context.close();
    enrollmentPage=await settings(owner,width,projectA);
    stalePage=await settings(owner,width,projectA);
    panel=region(enrollmentPage.page);
    const stalePanel=region(stalePage.page);
    await selectCandidate(panel);
    await selectCandidate(stalePanel);
    await submitEnrollment(panel);
    await panel.getByText("เปิดสิทธิ์ใช้ระบบงานสำเร็จ กรุณาโหลดหน้าใหม่",{exact:true}).waitFor();
    const audit=await readAudit();
    assert.equal(audit.length,1);assert.equal(audit[0].actor_employee_id,owner.employee);
    stage("Enrollment stale duplicate submission "+width);
    await submitEnrollment(stalePanel);
    await assertDenied(stalePanel);
    assert.deepEqual(await readAudit(),audit);
    assert.deepEqual(stalePage.errors,[]);
    console.log("Stale target, suspended owner and duplicate enrollment denied with unchanged audit at "+width);
    const roster=await ok(owner.c.rpc("work_owner_enrollment_candidates"),"browser enrollment roster readback");
    assert.ok(!roster.rows.some(r=>r.employeeId===enrollmentEmployeeId));
    if(emptyOnly){
     const directory=await ok(owner.c.rpc("work_project_directory"),"zero-project owner readback");
     assert.deepEqual(directory.projects,[]);
    }else{
     const projectRoster=await ok(owner.c.rpc("work_owner_project_roster",{p_project:projectA}),"browser enrollment project readback");
     assert.ok(projectRoster.rows.some(r=>r.employeeId===enrollmentEmployeeId&&r.role===null));
    }
    await noOverflow(enrollmentPage.page,"enrollment panel");
    assert.deepEqual(enrollmentPage.errors,[]);
   }finally{
    if(stalePage)await stalePage.context.close();
    if(enrollmentPage)await enrollmentPage.context.close();
    // Synthetic local fixture only, never hosted; keep later independent audit tests isolated.
    sql(`delete from public.work_enrollment_events where employee_id=${uuid(enrollmentEmployeeId)}; delete from public.work_principals where employee_id=${uuid(enrollmentEmployeeId)}; delete from public.employees where id=${uuid(enrollmentEmployeeId)}; delete from public.app_users where id=${uuid(enrollmentUserId)};`);
    await ok(admin.auth.admin.deleteUser(enrollmentUserId),"remove synthetic enrollment fixture");
   }
   console.log("Owner first enrollment Server Action and database readback passed at "+width+(emptyOnly?" zero-project":""));
   }
   if(emptyOnly){
    stage("Owner first project creation "+width);
    const creator=await settings(owner,width);
    let projectId;
    try{
     const panel=creator.page.getByRole("region",{name:"สร้างโปรเจกต์งาน"});
     await panel.locator("[name=workProjectName]").fill("Fixture first project "+width);
     sql("update public.app_users set is_active=false where id="+uuid(owner.id)+";");
     try{
      await panel.getByRole("button",{name:"สร้างโปรเจกต์",exact:true}).click();
      await panel.getByText("ไม่สามารถยืนยันการสร้างโปรเจกต์ได้ กรุณาลองอีกครั้ง",{exact:true}).waitFor();
     }finally{sql("update public.app_users set is_active=true where id="+uuid(owner.id)+";");}
     assert.deepEqual((await ok(owner.c.rpc("work_project_directory"),"stale owner project denial")).projects,[]);
     await panel.getByRole("button",{name:"ลองสร้างโปรเจกต์อีกครั้ง",exact:true}).click();
     await panel.getByText("สร้างโปรเจกต์สำเร็จ",{exact:true}).waitFor();
     const directory=await ok(owner.c.rpc("work_project_directory"),"browser first project readback");
     assert.equal(directory.projects.length,1);
     assert.equal(directory.projects[0].name,"Fixture first project "+width);
     projectId=directory.projects[0].id;
     assert.deepEqual(await ok(owner.c.from("work_project_creation_events").select("project_id,actor_employee_id"),"browser first project audit"),[{project_id:projectId,actor_employee_id:owner.employee}]);
     assert.deepEqual(await ok(owner.c.from("work_project_members").select("employee_id").eq("project_id",projectId),"browser first project membership"),[]);
     await panel.getByRole("link",{name:"เปิดโปรเจกต์ใหม่"}).click();
     await creator.page.waitForURL(/\/work\/settings\?project=/);
     await creator.page.getByRole("region",{name:"จัดการสิทธิ์โปรเจกต์"}).waitFor();
     await noOverflow(creator.page,"first project panel");
     assert.deepEqual(creator.errors,[]);
    }finally{
     await creator.context.close();
     if(projectId)sql("delete from public.work_project_creation_events where project_id="+uuid(projectId)+"; delete from public.work_projects where id="+uuid(projectId)+";");
    }
    console.log("Owner first project Server Action, stale denial and readback passed at "+width);
    continue;
   }
   stage("Owner project role administration "+width);
   const administrator=await settings(owner,width,projectA);
   try{
    const panel=administrator.page.getByRole("region",{name:"จัดการสิทธิ์โปรเจกต์"});
    await panel.waitFor();
    const roster=async()=>ok(owner.c.rpc("work_owner_project_roster",{p_project:projectA}),"owner UI roster readback");
    await panel.locator("[name=roleEmployee]").selectOption(member.employee);
    await panel.locator("[name=projectRole]").selectOption("pm");
    await panel.getByRole("button",{name:"บันทึกสิทธิ์โปรเจกต์",exact:true}).click();
    await panel.getByText("บันทึกสิทธิ์สำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน",{exact:true}).waitFor();
    assert.ok((await roster()).rows.some(r=>r.employeeId===member.employee&&r.role==="pm"));
    await panel.getByRole("button",{name:"โหลดหน้าใหม่หลังเปลี่ยนสิทธิ์"}).click();
    await administrator.page.locator('body[data-work-hydrated="true"]').waitFor({state:"attached"});
    await panel.locator("[name=roleEmployee]").selectOption(member.employee);
    await panel.locator("[name=projectRole]").selectOption("member");
    await panel.getByRole("button",{name:"บันทึกสิทธิ์โปรเจกต์",exact:true}).click();
    await panel.getByText("บันทึกสิทธิ์สำเร็จ กรุณาโหลดหน้าใหม่เพื่ออัปเดตตารางงาน",{exact:true}).waitFor();
    assert.ok((await roster()).rows.some(r=>r.employeeId===member.employee&&r.role==="member"));
    await noOverflow(administrator.page,"owner role panel");
    assert.deepEqual(administrator.errors,[]);
   }finally{
    sql("update public.work_project_members set role='member' where project_id="+uuid(projectA)+" and employee_id="+uuid(member.employee)+";");
    await administrator.context.close();
   }
   console.log("Owner project role Server Action and readback passed at "+width);

   stage("PM open and hydrate "+width);
   const manager=await open(pm,width,projectA);
   await ready(manager.page,"pm",width);
   for(const name of ["จัดการสิทธิ์โปรเจกต์","เปิดสิทธิ์ใช้ระบบงาน","สร้างโปรเจกต์งาน"])assert.equal(await manager.page.getByRole("region",{name}).count(),0);
   const title="Action PM "+width;
   stage("PM create "+width);
   await create(manager.page,title);
   const saved=(await tasks(pm)).tasks.find(t=>t.title===title);
   assert.ok(saved,"PM create must persist");
   assert.equal(saved.estimate_minutes,120,"hours are stored as minutes");
   stage("PM assign from queue "+width);
   await assignFromQueue(manager.page,title,member.employee,"2");
   stage("PM plan from team "+width);
   await plan(manager.page,await openFromTeam(manager.page,width,"Fixture member",title),member.employee,week,"1.5");
   const data=await tasks(pm);
   assert.ok(data.assignments.some(a=>a.task_id===saved.id&&a.employee_id===member.employee&&a.allocation_minutes===120));
   assert.ok(data.days.some(d=>d.task_id===saved.id&&d.planned_minutes===90));
   assert.deepEqual(manager.errors,[]);await manager.context.close();
   stage("PM suspended assignee cleanup "+width);
   let cleaner;
   try{
    sql("update public.app_users set is_active=false where id="+uuid(member.id)+";");
    cleaner=await open(pm,width,projectA);
    await ready(cleaner.page,"pm",width);
    let sheet=await openFromTeam(cleaner.page,width,"Fixture member",title);
    await sheet.getByRole("button",{name:"มอบหมาย",exact:true}).click();
    await sheetOf(cleaner.page).getByRole("button",{name:"มอบงาน",exact:true}).waitFor();
    assert.equal(await sheetOf(cleaner.page).locator("input[type=radio][value='"+member.employee+"']").count(),0,"suspended person must not be offered");
    await cleaner.page.keyboard.press("Escape");
    await sheetOf(cleaner.page).waitFor({state:"detached"});
    sheet=await openFromTeam(cleaner.page,width,"Fixture member",title);
    await sheet.getByRole("button",{name:"จัดเวลารายวัน",exact:true}).click();
    const f=sheet.getByRole("form",{name:"จัดเวลารายวัน"});
    await f.locator("[name=employee]").selectOption(member.employee);
    await f.locator("[name=date]").fill(week);
    await f.getByText("คนนี้ไม่พร้อมรับงานเพิ่ม ลดหรือล้างเวลาเดิมได้เท่านั้น",{exact:true}).waitFor();
    const hours=f.locator("[name=hours]");
    assert.equal(await hours.getAttribute("max"),"1.5");
    await hours.fill("1.75");
    assert.equal(await hours.evaluate(el=>el.validity.rangeOverflow),true);
    const blocked=await pm.c.rpc("work_set_assignment_day",{p_task:saved.id,p_employee:member.employee,p_date:week,p_minutes:91});
    assert.equal(blocked.error?.code,"42501");
    assert.ok((await tasks(pm)).days.some(d=>d.task_id===saved.id&&d.employee_id===member.employee&&d.planned_minutes===90));
    const nextDate=new Date(week+"T00:00:00Z");nextDate.setUTCDate(nextDate.getUTCDate()+1);
    await f.locator("[name=date]").fill(nextDate.toISOString().slice(0,10));
    assert.equal(await hours.getAttribute("max"),"0");
    assert.equal(await hours.inputValue(),"0");
    await f.locator("[name=date]").fill(week);
    await hours.fill("0.75");
    await f.getByRole("button",{name:"บันทึกเวลารายวัน",exact:true}).click();
    await closed(cleaner.page);
    assert.ok((await tasks(pm)).days.some(d=>d.task_id===saved.id&&d.employee_id===member.employee&&d.planned_minutes===45));
    await plan(cleaner.page,await openFromTeam(cleaner.page,width,"Fixture member",title),member.employee,week,"0");
    assert.ok(!(await tasks(pm)).days.some(d=>d.task_id===saved.id&&d.employee_id===member.employee));
    sheet=await openFromTeam(cleaner.page,width,"Fixture member",title);
    await sheet.getByRole("button",{name:"ถอนผู้รับผิดชอบ",exact:true}).click();
    const u=sheet.getByRole("form",{name:"ถอนผู้รับผิดชอบ"});
    await u.locator("[name=employee]").selectOption(member.employee);
    await u.getByRole("button",{name:"ถอนออกจากงาน",exact:true}).click();
    await closed(cleaner.page);
    assert.ok(!(await tasks(pm)).assignments.some(a=>a.task_id===saved.id&&a.employee_id===member.employee));
    assert.deepEqual(cleaner.errors,[]);
   }finally{
    sql("update public.app_users set is_active=true where id="+uuid(member.id)+";");
    if(cleaner)await cleaner.context.close();
   }
   const restored=await open(pm,width,projectA,week,"/work","progress");
   try{
    await ready(restored.page,"pm",width,"progress");
    await restored.page.getByRole("button",{name:"เลือกคนทำ "+title,exact:true}).click();
    await sheetOf(restored.page).locator("input[type=radio][value='"+member.employee+"']").waitFor();
    assert.deepEqual(restored.errors,[]);
   }finally{await restored.context.close();}
   console.log("Actual Server Action suspended assignee cleanup and restoration passed at "+width+"px");
   stage("employee open and hydrate "+width);
   // ?view=team is ignored for employees: no team data, no tabs.
   const employee=await open(member,width,projectA,week,"/work","team");
   await ready(employee.page,"employee",width);
   assert.equal(await employee.page.locator("#work-team-heading").count(),0,"employee must not get the team grid");
   assert.equal(await employee.page.getByText("Fixture pm",{exact:true}).count(),0,"employee must not see other people");
   const ownTitle="Action employee "+width;
   stage("employee create "+width);
   await create(employee.page,ownTitle);
   const self=(await tasks(member)).tasks.find(t=>t.title===ownTitle);
   assert.ok(self,"employee create must persist");
   const assertStatus=async(actor,status)=>{
    assert.equal((await tasks(actor)).tasks.find(t=>t.id===self.id)?.status,status,"persisted lifecycle status");
   };
   stage("employee status with undo "+width);
   await move(employee.page,ownTitle,"พร้อมทำ","พร้อมทำ");
   await assertStatus(member,"ready");
   await employee.page.getByText(ownTitle,{exact:true}).waitFor();
   await cardOf(employee.page,ownTitle).getByRole("button",{name:"เริ่ม ▶",exact:true}).click();
   await employee.page.getByRole("button",{name:"เลิกทำ",exact:true}).click();
   await new Promise(resolve=>setTimeout(resolve,5000));
   await assertStatus(member,"ready");
   await move(employee.page,ownTitle,"เริ่ม ▶","กำลังทำ");
   await assertStatus(member,"in_progress");
   stage("employee report "+width);
   await employee.page.getByRole("button",{name:"ตัวเลือกเพิ่มเติม: "+ownTitle,exact:true}).click();
   await employee.page.getByRole("menuitem",{name:"บันทึกเวลา",exact:true}).click();
   const report=sheetOf(employee.page);
   await report.locator("[name=date]").fill(reportedDate);
   await report.getByRole("button",{name:"1 ชม.",exact:true}).click();
   await report.locator("[name=hours]").fill("1.25");
   await report.getByRole("button",{name:"บันทึกเวลา",exact:true}).click();
   await closed(employee.page);
   const ownData=await tasks(member);
   assert.ok(ownData.assignments.some(a=>a.task_id===self.id&&a.employee_id===member.employee));
   assert.ok(ownData.reported.some(r=>r.task_id===self.id&&r.reported_minutes===75));
   stage("employee submit for review "+width);
   await move(employee.page,ownTitle,"ส่งตรวจ","รอตรวจ");
   await assertStatus(member,"review");
   await cardOf(employee.page,ownTitle).getByText("รอหัวหน้าตรวจ",{exact:true}).waitFor();
   assert.equal(await cardOf(employee.page,ownTitle).getByRole("button",{name:/ผ่าน|ปิดงาน|ส่งกลับแก้/}).count(),0);
   assert.deepEqual(employee.errors,[]);await employee.context.close();
   stage("PM return for revision "+width);
   const reviewer=await open(pm,width,projectA,week,"/work","mine");
   await ready(reviewer.page,"pm",width,"mine");
   // Revision goes back to the assignee, so it leaves the PM's own board.
   await move(reviewer.page,ownTitle,"ส่งกลับแก้");
   await assertStatus(pm,"revision");
   await cardOf(reviewer.page,ownTitle).waitFor({state:"detached"});
   assert.deepEqual(reviewer.errors,[]);await reviewer.context.close();
   stage("employee revise and resubmit "+width);
   const reviser=await open(member,width,projectA);
   await ready(reviser.page,"employee",width);
   await move(reviser.page,ownTitle,"แก้ต่อ","กำลังทำ");
   await assertStatus(member,"in_progress");
   await move(reviser.page,ownTitle,"ส่งตรวจ","รอตรวจ");
   await assertStatus(member,"review");
   assert.deepEqual(reviser.errors,[]);await reviser.context.close();
   stage("PM approve and close "+width);
   const closer=await open(pm,width,projectA,week,"/work","mine");
   await ready(closer.page,"pm",width,"mine");
   await move(closer.page,ownTitle,"ผ่าน ✓","ผ่านแล้ว");
   await assertStatus(pm,"approved");
   await move(closer.page,ownTitle,"ปิดงาน");
   await assertStatus(pm,"done");
   assert.equal(await cardOf(closer.page,ownTitle).getByRole("button",{name:/พร้อมทำ|เริ่ม|ส่งตรวจ|ผ่าน|ปิดงาน|ส่งกลับแก้/}).count(),0,"closed task has no status buttons");
   assert.deepEqual(closer.errors,[]);await closer.context.close();
   console.log("Actual Server Action PM create/queue assign/plan and employee self-create/undo/report and review lifecycle passed at "+width+"px");
  }
  if(emptyOnly)return;
  stage("anonymous outsider disabled denial");
  for(const actor of [null,outsider,disabled]){
   const denied=await open(actor,390,projectA);
   await denied.page.locator("[role=alert],[role=status]").filter({hasText:DENIED}).first().waitFor();
   assert.equal(await denied.page.getByRole("tablist",{name:"มุมมอง"}).count(),0);
   assert.equal(await denied.page.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
   await denied.context.close();
  }
  stage("denied project recovery and empty project scope");
  for(const width of [1280,390]){
   stage("denied project initial state "+width);
   const restricted=await open(outsider,width,projectA);
   try{
    const page=restricted.page;
    const denied=page.getByRole("alert").filter({hasText:"เปิดโปรเจกต์นี้ไม่ได้ อาจไม่มีสิทธิ์แล้ว"});
    await denied.waitFor();
    assert.equal(await page.locator("select[name=project]").count(),0);
    assert.equal(await page.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
    stage("denied project explicit recovery navigation "+width);
    await page.getByRole("link",{name:"กลับไปหน้างาน"}).click();
    await ready(page,"employee",width);
    stage("recovered project picker authorization "+width);
    const picker=page.getByRole("navigation",{name:"เลือกโปรเจกต์และสัปดาห์"}).locator("select[name=project]");
    await picker.waitFor({state:"visible"});
    assert.equal(await picker.inputValue(),projectB);
    assert.equal(await picker.locator("option[value='"+projectA+"']").count(),0);
    stage("remove last scoped membership "+width);
    sql("delete from public.work_project_members where project_id="+uuid(projectB)+" and employee_id="+uuid(outsider.employee)+";");
    try{
     await page.goto(origin+"/work");
     stage("empty project status "+width);
     const empty=page.getByRole("status").filter({hasText:"ยังไม่มีโปรเจกต์ที่คุณอยู่ ขอให้หัวหน้าเพิ่มชื่อคุณเข้าโปรเจกต์"});
     await empty.waitFor();
     // Next's framework route announcer can have an alert role unrelated to
     // the Work state. Assert against the application section and known denial.
     stage("empty project absence of denial and commands "+width);
     const emptySection=page.locator("section").filter({has:empty});
     assert.equal(await emptySection.getByRole("alert").count(),0);
     assert.equal(await denied.count(),0);
     assert.equal(await page.locator("select[name=project]").count(),0);
     assert.equal(await page.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
     assert.equal(await page.locator("#work-team-heading").count(),0);
    }finally{
     sql("insert into public.work_project_members values ("+uuid(projectB)+","+uuid(outsider.employee)+",'member');");
    }
    stage("restored project after membership reinsert "+width);
    await page.goto(origin+"/work");
    await ready(page,"employee",width);
    assert.equal(await picker.inputValue(),projectB);
    assert.equal(await picker.locator("option[value='"+projectA+"']").count(),0);
    stage("recovery browser error check "+width);
    assert.deepEqual(restricted.errors,[]);
   }finally{await restricted.context.close();}
  }
  console.log("Actual Work route: denied project recovery and empty scope/restoration passed on desktop and mobile");
  stage("owner workspace");
  const ownerPage=await open(owner,1280,projectB);
  await ready(ownerPage.page,"pm",1280);await ownerPage.context.close();
  stage("stale PM downgrade and readback");
  const stale=await open(pm,390,projectA);
  await ready(stale.page,"pm",390);
  try{
   sql("update public.work_project_members set role='member' where project_id="+uuid(projectA)+" and employee_id="+uuid(pm.employee)+";");
   const sheet=await fillCreate(stale.page,"Must never persist");
   await sheet.getByRole("button",{name:"สร้างงาน",exact:true}).click();
   await stale.page.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้"}).waitFor();
   assert.equal(await stale.page.getByRole("tablist",{name:"มุมมอง"}).count(),0);
   assert.ok(!(await tasks(owner)).tasks.some(t=>t.title==="Must never persist"));
   assert.deepEqual(stale.errors,[]);
  }finally{
   sql("update public.work_project_members set role='pm' where project_id="+uuid(projectA)+" and employee_id="+uuid(pm.employee)+";");
   await stale.context.close();
  }
  // Retain the browser session while disabling only the legacy People account.
  // Re-enable in finally even when a test assertion fails.
  for(const [actor,width,kind] of [[pm,390,"pm"],[member,1280,"employee"],[owner,390,"pm"]]){
   stage("People account suspension "+actor.label);
   const suspended=await open(actor,width,projectA);
   const title="Denied suspended account "+actor.label;
   try{
    await ready(suspended.page,kind,width);
    const sheet=await fillCreate(suspended.page,title);
    sql("update public.app_users set is_active=false where id="+uuid(actor.id)+";");
    await sheet.getByRole("button",{name:"สร้างงาน",exact:true}).click();
    await suspended.page.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้"}).waitFor();
    assert.equal(await suspended.page.locator("[data-task-card]").count(),0);
    await suspended.page.goto(url(projectA));
    await suspended.page.locator("[role=alert],[role=status]").filter({hasText:DENIED}).first().waitFor();
    assert.equal(await suspended.page.locator("button",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).count(),0);
   }finally{
    sql("update public.app_users set is_active=true where id="+uuid(actor.id)+";");
   }
   try{
    assert.ok(!(await tasks(owner)).tasks.some(t=>t.title===title),"suspended write must not persist");
    await suspended.page.goto(url(projectA));
    await ready(suspended.page,kind,width);
    assert.deepEqual(suspended.errors,[]);
   }finally{await suspended.context.close();}
  }
  console.log("Actual Server Action browser: same-session People account suspension and restoration passed");
  console.log("Actual Server Action browser: owner, anonymous, outsider, disabled and stale PM denial/readback passed");
 }finally{await browser.close();}
};
