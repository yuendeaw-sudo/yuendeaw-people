// Genuine Next Server Actions, browser cookies and local DB readback. No hosted access.
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
module.exports=async function browserActions({actors,cookies,projectA,projectB,week,reportedDate,workspace,ok,sql,uuid,admin,emptyOnly=false}){
 const [pm,member,outsider,owner,disabled]=actors;
 const stage=(label)=>console.log("Local browser QA stage: "+label);
 const {chromium}=require(process.env.WORK_BROWSER_DRIVER+"/node_modules/playwright");
 const origin="http://127.0.0.1:4174";
 const url=(project,selectedWeek=week)=>origin+"/work?week="+selectedWeek+(project?"&project="+encodeURIComponent(project):"");
 stage("launch Chromium");
 const browser=await chromium.launch({channel:"chrome",headless:true});
 const open=async(actor,width,project,selectedWeek=week)=>{
  const context=await browser.newContext({viewport:{width,height:900}});
  if(actor)await context.addCookies(cookies.get(actor).split("; ").map(pair=>{
   const i=pair.indexOf("=");return {name:pair.slice(0,i),value:pair.slice(i+1),url:origin};
  }));
  const page=await context.newPage();page.setDefaultTimeout(30000);
  const errors=[];page.on("pageerror",()=>errors.push("browser runtime error"));
  await page.goto(url(project,selectedWeek));
  await page.locator('body[data-work-hydrated="true"]').waitFor({state:"attached"});
  return {page,context,errors};
 };
 const ready=async(page,role,width)=>{
  // Employee overview also has an h2 named งานของฉัน; target the workspace h1 explicitly.
  await page.getByRole("heading",{name:role,exact:true,level:1}).waitFor();
  await page.getByRole("heading",{name:"ตารางงานรายสัปดาห์"}).waitFor();
  assert.equal(await page.locator("table").isVisible(),width>=1024);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"viewport overflow");
 };
 const form=(page,label)=>page.locator("form").filter({has:page.getByRole("button",{name:label,exact:true})});
 const refresh=async(page)=>{
  await page.getByText("บันทึกสำเร็จ กรุณาตรวจสอบข้อมูลล่าสุด",{exact:true}).waitFor();
  await page.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
  await page.getByRole("button",{name:"สร้างงาน",exact:true}).waitFor();
 };
 const create=async(page,title)=>{
  const f=form(page,"สร้างงาน");
  await f.locator("[name=project]").selectOption(projectA);
  await f.locator("[name=title]").fill(title);
  await f.locator("[name=minutes]").fill("120");
  await f.getByRole("button",{name:"สร้างงาน",exact:true}).click();
  await refresh(page);
 };
 const cmd=async(page,op,label,title,fields)=>{
  await page.locator("select").filter({has:page.getByRole("option",{name:label,exact:true})}).selectOption(op);
  const f=form(page,label);
  await f.locator("[name=task]").selectOption({label:title});
  for(const [name,value] of Object.entries(fields)){
   const field=f.locator("[name="+name+"]");
   if(name==="employee"||name==="status")await field.selectOption(value);else await field.fill(value);
  }
  await f.getByRole("button",{name:label,exact:true}).click();
  await refresh(page);
 };
 const tasks=async(actor)=> (await ok(workspace(actor.c,projectA),"browser database readback")).work;
 try{
  for(const width of [1280,390]){
   // Owner supplies explicit hours through actual Server Actions (even before first project).
   {
    stage("Owner explicit schedule "+width+(emptyOnly?" zero-project":""));
    const a=await open(owner,width,emptyOnly?undefined:projectA),b=await open(owner,width,emptyOnly?undefined:projectA);
    const scheduleWeek=emptyOnly?(width===1280?"2027-02-08":"2027-02-15"):(width===1280?"2027-02-22":"2027-03-01");
    const region=p=>p.getByRole("region",{name:"ตารางเวลาทำงาน (Owner)"});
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
    const pmDay=async(i)=>{
     await pmView.page.getByLabel("ผู้รับผิดชอบ",{exact:true}).selectOption(member.employee);
     if(width>=1024)return pmView.page.locator("table tbody tr").locator("td").nth(i);
     const day=pmView.page.locator("article:visible details").nth(i);
     await day.locator("summary").click();return day;
    };
    try{
     const first=await choose(a.page),stale=await choose(b.page);
     if(!emptyOnly){
      stage("PM reads unprovisioned week "+width);
      pmView=await open(pm,width,projectA,scheduleWeek);
      await ready(pmView.page,"PM Traffic Board",width);
      await (await pmDay(0)).getByText(/พร้อมทำงาน ไม่ทราบ/).waitFor();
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
      await ready(pmView.page,"PM Traffic Board",width);
      await (await pmDay(0)).getByText(/พร้อมทำงาน 8 ชม\./).waitFor();
      await (await pmDay(1)).getByText(/พร้อมทำงาน 0 ชม\./).waitFor();
      await (await pmDay(2)).getByText(/พร้อมทำงาน ไม่ทราบ/).waitFor();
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
      await ready(pmView.page,"PM Traffic Board",width);
      await (await pmDay(3)).getByText(/พร้อมทำงาน 2 ชม\./).waitFor();
      await (await pmDay(4)).getByText(/พร้อมทำงาน 4 ชม\./).waitFor();
      const scoped=await net(pm);
      assert.deepEqual(scoped.rows.filter(r=>r.employee_id===member.employee).map(r=>r.net_minutes),recoveredWeek);
      assert.deepEqual(pmView.errors,[]);
     }
     console.log("Actual browser concurrent schedule conflict, fresh reload and intentional recovery passed at "+width);
     assert.ok(await a.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"schedule viewport overflow");
     assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
     const nonowner=await open(member,width,emptyOnly?undefined:projectA);
     try{assert.equal(await region(nonowner.page).count(),0);}finally{await nonowner.context.close();}
     console.log("Actual owner schedule Server Actions, stale conflict, zero/unknown and role isolation passed at "+width);
    }finally{if(pmView)await pmView.context.close();await a.context.close();await b.context.close();}
   }

   {
   stage("Owner first-time enrollment "+width+(emptyOnly?" zero-project":""));
   const enrollmentEmployeeId=randomUUID(),created=await ok(admin.auth.admin.createUser({email:"browser-enrollment-"+randomUUID()+"@example.invalid",password:randomUUID()+"Aa1!",email_confirm:true}),"browser enrollment synthetic account");
   const enrollmentUserId=created.user.id;
   let enrollmentPage,stalePage;
   const region=page=>page.getByRole("region",{name:"เปิดสิทธิ์ People Work"});
   const selectCandidate=panel=>panel.locator("[name=enrollmentEmployee]").selectOption(enrollmentEmployeeId);
   const submitEnrollment=panel=>panel.getByRole("button",{name:"เปิดสิทธิ์พนักงาน",exact:true}).click();
   const assertDenied=panel=>panel.getByText("ไม่สามารถยืนยันการเปิดสิทธิ์ได้ กรุณาโหลดหน้าใหม่",{exact:true}).waitFor();
   const readAudit=()=>ok(owner.c.from("work_enrollment_events").select("employee_id,actor_employee_id").eq("employee_id",enrollmentEmployeeId),"browser enrollment audit readback");
   try{
    sql(`insert into public.employees(id,user_id,status,first_name) values (${uuid(enrollmentEmployeeId)},${uuid(enrollmentUserId)},'active','Fixture browser enrollment'); insert into public.app_users(id,is_owner,is_active) values (${uuid(enrollmentUserId)},false,true);`);
    enrollmentPage=await open(owner,width,projectA);
    if(emptyOnly){
     await enrollmentPage.page.getByRole("status").filter({hasText:"ยังไม่มีโปรเจกต์ในขอบเขตสิทธิ์ของคุณ"}).waitFor();
     assert.equal(await enrollmentPage.page.getByRole("region",{name:"จัดการสิทธิ์โปรเจกต์"}).count(),0);
     assert.equal(await enrollmentPage.page.getByRole("button",{name:"สร้างงาน",exact:true}).count(),0);
     const nonowner=await open(member,width);
     try{
      await nonowner.page.getByRole("status").filter({hasText:"ยังไม่มีโปรเจกต์ในขอบเขตสิทธิ์ของคุณ"}).waitFor();
      assert.equal(await region(nonowner.page).count(),0);
      assert.equal(await nonowner.page.getByRole("region",{name:"สร้างโปรเจกต์ Work"}).count(),0);
      assert.deepEqual(nonowner.errors,[]);
     }finally{await nonowner.context.close();}
    }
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
    enrollmentPage=await open(owner,width,projectA);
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
    enrollmentPage=await open(owner,width,projectA);
    stalePage=await open(owner,width,projectA);
    panel=region(enrollmentPage.page);
    const stalePanel=region(stalePage.page);
    await selectCandidate(panel);
    await selectCandidate(stalePanel);
    await submitEnrollment(panel);
    await panel.getByText("เปิดสิทธิ์ People Work สำเร็จ กรุณาโหลดหน้าใหม่",{exact:true}).waitFor();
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
    assert.ok(await enrollmentPage.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"enrollment panel overflow");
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
    const creator=await open(owner,width);
    let projectId;
    try{
     const panel=creator.page.getByRole("region",{name:"สร้างโปรเจกต์ Work"});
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
     await creator.page.getByRole("region",{name:"จัดการสิทธิ์โปรเจกต์"}).waitFor();
     assert.ok(await creator.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"first project panel overflow");
     assert.deepEqual(creator.errors,[]);
    }finally{
     await creator.context.close();
     if(projectId)sql("delete from public.work_project_creation_events where project_id="+uuid(projectId)+"; delete from public.work_projects where id="+uuid(projectId)+";");
    }
    console.log("Owner first project Server Action, stale denial and readback passed at "+width);
    continue;
   }
   stage("Owner project role administration "+width);
   const administrator=await open(owner,width,projectA);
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
    assert.ok(await administrator.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"owner role panel overflow");
    assert.deepEqual(administrator.errors,[]);
   }finally{
    sql("update public.work_project_members set role='member' where project_id="+uuid(projectA)+" and employee_id="+uuid(member.employee)+";");
    await administrator.context.close();
   }
   console.log("Owner project role Server Action and readback passed at "+width);

   stage("PM open and hydrate "+width);
   const manager=await open(pm,width,projectA);
   await ready(manager.page,"PM Traffic Board",width);
   assert.equal(await manager.page.getByRole("region",{name:"จัดการสิทธิ์โปรเจกต์"}).count(),0);
   assert.equal(await manager.page.getByRole("region",{name:"เปิดสิทธิ์ People Work"}).count(),0);
   assert.equal(await manager.page.getByRole("region",{name:"สร้างโปรเจกต์ Work"}).count(),0);
   const title="Action PM "+width;
   stage("PM create "+width);
   await create(manager.page,title);
   const saved=(await tasks(pm)).tasks.find(t=>t.title===title);
   assert.ok(saved,"PM create must persist");
   stage("PM assign "+width);
   await cmd(manager.page,"assign","มอบหมายงาน",title,{employee:member.employee,minutes:"120"});
   stage("PM plan "+width);
   await cmd(manager.page,"plan","จัดสรรเวลารายวัน",title,{employee:member.employee,date:week,minutes:"90"});
   const data=await tasks(pm);
   assert.ok(data.assignments.some(a=>a.task_id===saved.id&&a.employee_id===member.employee));
   assert.ok(data.days.some(d=>d.task_id===saved.id&&d.planned_minutes===90));
   assert.deepEqual(manager.errors,[]);await manager.context.close();
   stage("PM suspended assignee cleanup "+width);
   let cleaner;
   try{
    sql("update public.app_users set is_active=false where id="+uuid(member.id)+";");
    cleaner=await open(pm,width,projectA);
    await ready(cleaner.page,"PM Traffic Board",width);
    await cleaner.page.locator("select").filter({has:cleaner.page.getByRole("option",{name:"มอบหมายงาน",exact:true})}).selectOption("assign");
    const assignment=form(cleaner.page,"มอบหมายงาน");
    await assignment.locator("[name=task]").selectOption({label:title});
    assert.equal(await assignment.locator("[name=employee] option[value='"+member.employee+"']").count(),0);
    await cleaner.page.locator("select").filter({has:cleaner.page.getByRole("option",{name:"จัดสรรเวลารายวัน",exact:true})}).selectOption("plan");
    const plan=form(cleaner.page,"จัดสรรเวลารายวัน");
    await plan.locator("[name=task]").selectOption({label:title});
    await plan.locator("[name=employee]").selectOption(member.employee);
    await plan.locator("[name=date]").fill(week);
    await cleaner.page.getByText("ผู้รับผิดชอบไม่พร้อมรับงานเพิ่ม ลดหรือล้างเวลาเดิมเท่านั้น (สูงสุด 90 นาทีสำหรับวันที่เลือก)",{exact:true}).waitFor();
    const minutes=plan.locator("[name=minutes]");
    assert.equal(await minutes.getAttribute("max"),"90");
    await minutes.fill("91");
    assert.equal(await minutes.evaluate(el=>el.validity.rangeOverflow),true);
    const blocked=await pm.c.rpc("work_set_assignment_day",{p_task:saved.id,p_employee:member.employee,p_date:week,p_minutes:91});
    assert.equal(blocked.error?.code,"42501");
    assert.ok((await tasks(pm)).days.some(d=>d.task_id===saved.id&&d.employee_id===member.employee&&d.planned_minutes===90));
    const nextDate=new Date(week+"T00:00:00Z");nextDate.setUTCDate(nextDate.getUTCDate()+1);
    await plan.locator("[name=date]").fill(nextDate.toISOString().slice(0,10));
    assert.equal(await plan.locator("[name=minutes]").getAttribute("max"),"0");
    assert.equal(await plan.locator("[name=minutes]").inputValue(),"0");
    await plan.locator("[name=date]").fill(week);
    await plan.locator("[name=minutes]").fill("45");
    await plan.getByRole("button",{name:"จัดสรรเวลารายวัน",exact:true}).click();
    await refresh(cleaner.page);
    assert.ok((await tasks(pm)).days.some(d=>d.task_id===saved.id&&d.employee_id===member.employee&&d.planned_minutes===45));
    await cmd(cleaner.page,"plan","จัดสรรเวลารายวัน",title,{employee:member.employee,date:week,minutes:"0"});
    assert.ok(!(await tasks(pm)).days.some(d=>d.task_id===saved.id&&d.employee_id===member.employee));
    await cmd(cleaner.page,"unassign","ถอนผู้รับผิดชอบ",title,{employee:member.employee});
    assert.ok(!(await tasks(pm)).assignments.some(a=>a.task_id===saved.id&&a.employee_id===member.employee));
    assert.deepEqual(cleaner.errors,[]);
   }finally{
    sql("update public.app_users set is_active=true where id="+uuid(member.id)+";");
    if(cleaner)await cleaner.context.close();
   }
   const restored=await open(pm,width,projectA);
   try{
    await ready(restored.page,"PM Traffic Board",width);
    await restored.page.locator("select").filter({has:restored.page.getByRole("option",{name:"มอบหมายงาน",exact:true})}).selectOption("assign");
    const assignment=form(restored.page,"มอบหมายงาน");
    await assignment.locator("[name=task]").selectOption({label:title});
    assert.equal(await assignment.locator("[name=employee] option[value='"+member.employee+"']").count(),1);
    assert.deepEqual(restored.errors,[]);
   }finally{await restored.context.close();}
   console.log("Actual Server Action suspended assignee cleanup and restoration passed at "+width+"px");
   stage("employee open and hydrate "+width);
   const employee=await open(member,width,projectA);
   await ready(employee.page,"งานของฉัน",width);
   assert.equal(await employee.page.getByRole("option",{name:"มอบหมายงาน",exact:true}).count(),0);
   const ownTitle="Action employee "+width;
   stage("employee create "+width);
   await create(employee.page,ownTitle);
   const self=(await tasks(member)).tasks.find(t=>t.title===ownTitle);
   assert.ok(self,"employee create must persist");
   stage("employee status "+width);
   await cmd(employee.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"ready"});
   await cmd(employee.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"in_progress"});
   stage("employee report "+width);
   await cmd(employee.page,"report","บันทึกเวลาทำงาน",ownTitle,{date:reportedDate,minutes:"75"});
   const ownData=await tasks(member);
   assert.ok(ownData.assignments.some(a=>a.task_id===self.id&&a.employee_id===member.employee));
   assert.ok(ownData.reported.some(r=>r.task_id===self.id&&r.reported_minutes===75));
   const assertStatus=async(actor,status)=>{
    assert.equal((await tasks(actor)).tasks.find(t=>t.id===self.id)?.status,status,"persisted lifecycle status");
   };
   stage("employee submit for review "+width);
   await cmd(employee.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"review"});
   await assertStatus(member,"review");
   assert.deepEqual(employee.errors,[]);await employee.context.close();
   stage("PM return for revision "+width);
   const reviewer=await open(pm,width,projectA);
   await ready(reviewer.page,"PM Traffic Board",width);
   await cmd(reviewer.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"revision"});
   await assertStatus(pm,"revision");
   assert.deepEqual(reviewer.errors,[]);await reviewer.context.close();
   stage("employee revise and resubmit "+width);
   const reviser=await open(member,width,projectA);
   await ready(reviser.page,"งานของฉัน",width);
   await cmd(reviser.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"in_progress"});
   await assertStatus(member,"in_progress");
   await cmd(reviser.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"review"});
   await assertStatus(member,"review");
   assert.deepEqual(reviser.errors,[]);await reviser.context.close();
   stage("PM approve and close "+width);
   const closer=await open(pm,width,projectA);
   await ready(closer.page,"PM Traffic Board",width);
   await cmd(closer.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"approved"});
   await assertStatus(pm,"approved");
   await cmd(closer.page,"status","เปลี่ยนสถานะ",ownTitle,{status:"done"});
   await assertStatus(pm,"done");
   await closer.page.locator("select").filter({has:closer.page.getByRole("option",{name:"เปลี่ยนสถานะ",exact:true})}).selectOption("status");
   assert.equal(await form(closer.page,"เปลี่ยนสถานะ").locator("[name=task]").getByRole("option",{name:ownTitle,exact:true}).count(),0,"closed task must not be selectable for status change");
   assert.deepEqual(closer.errors,[]);await closer.context.close();
   console.log("Actual Server Action PM create/assign/plan and employee self-create/report and review lifecycle passed at "+width+"px");
  }
  if(emptyOnly)return;
  stage("anonymous outsider disabled denial");
  for(const actor of [null,outsider,disabled]){
   const denied=await open(actor,390,projectA);
   await denied.page.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ของโปรเจกต์ได้"}).waitFor();
   assert.equal(await denied.page.getByRole("heading",{name:"PM Traffic Board"}).count(),0);
   await denied.context.close();
  }
  stage("denied project recovery and empty project scope");
  for(const width of [1280,390]){
   stage("denied project initial state "+width);
   const restricted=await open(outsider,width,projectA);
   try{
    const page=restricted.page;
    const denied=page.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ของโปรเจกต์ได้"});
    await denied.waitFor();
    assert.equal(await page.locator("select[name=project]").count(),0);
    assert.equal(await page.getByRole("button",{name:"สร้างงาน",exact:true}).count(),0);
    stage("denied project explicit recovery navigation "+width);
    await page.getByRole("link",{name:"กลับไปยังโปรเจกต์ที่มีสิทธิ์"}).click();
    await ready(page,"งานของฉัน",width);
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
     const empty=page.getByRole("status").filter({hasText:"ยังไม่มีโปรเจกต์ในขอบเขตสิทธิ์ของคุณ"});
     await empty.waitFor();
     // Next's framework route announcer can have an alert role unrelated to
     // the Work state. Assert against the application section and known denial.
     stage("empty project absence of denial and commands "+width);
     const emptySection=page.locator("section").filter({has:empty});
     assert.equal(await emptySection.getByRole("alert").count(),0);
     assert.equal(await denied.count(),0);
     assert.equal(await page.locator("select[name=project]").count(),0);
     assert.equal(await page.getByRole("button",{name:"สร้างงาน",exact:true}).count(),0);
     assert.equal(await page.getByRole("heading",{name:"ตารางงานรายสัปดาห์"}).count(),0);
    }finally{
     sql("insert into public.work_project_members values ("+uuid(projectB)+","+uuid(outsider.employee)+",'member');");
    }
    stage("restored project after membership reinsert "+width);
    await page.goto(origin+"/work");
    await ready(page,"งานของฉัน",width);
    assert.equal(await picker.inputValue(),projectB);
    assert.equal(await picker.locator("option[value='"+projectA+"']").count(),0);
    stage("recovery browser error check "+width);
    assert.deepEqual(restricted.errors,[]);
   }finally{await restricted.context.close();}
  }
  console.log("Actual Work route: denied project recovery and empty scope/restoration passed on desktop and mobile");
  stage("owner workspace");
  const ownerPage=await open(owner,1280,projectB);
  await ready(ownerPage.page,"PM Traffic Board",1280);await ownerPage.context.close();
  stage("stale PM downgrade and readback");
  const stale=await open(pm,390,projectA);
  await ready(stale.page,"PM Traffic Board",390);
  try{
   sql("update public.work_project_members set role='member' where project_id="+uuid(projectA)+" and employee_id="+uuid(pm.employee)+";");
   const f=form(stale.page,"สร้างงาน");
   await f.locator("[name=project]").selectOption(projectA);
   await f.locator("[name=title]").fill("Must never persist");
   await f.locator("[name=minutes]").fill("120");
   await f.getByRole("button",{name:"สร้างงาน",exact:true}).click();
   await stale.page.getByRole("alert").waitFor();
   await stale.page.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
   await stale.page.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้"}).waitFor();
   assert.equal(await stale.page.getByRole("heading",{name:"PM Traffic Board"}).count(),0);
   assert.ok(!(await tasks(owner)).tasks.some(t=>t.title==="Must never persist"));
   assert.deepEqual(stale.errors,[]);
  }finally{
   sql("update public.work_project_members set role='pm' where project_id="+uuid(projectA)+" and employee_id="+uuid(pm.employee)+";");
   await stale.context.close();
  }
  // Retain the browser session while disabling only the legacy People account.
  // Re-enable in finally even when a test assertion fails.
  for(const [actor,width,heading] of [[pm,390,"PM Traffic Board"],[member,1280,"งานของฉัน"],[owner,390,"PM Traffic Board"]]){
   stage("People account suspension "+actor.label);
   const suspended=await open(actor,width,projectA);
   const title="Denied suspended account "+actor.label;
   try{
    await ready(suspended.page,heading,width);
    const f=form(suspended.page,"สร้างงาน");
    await f.locator("[name=project]").selectOption(projectA);
    await f.locator("[name=title]").fill(title);
    await f.locator("[name=minutes]").fill("120");
    sql("update public.app_users set is_active=false where id="+uuid(actor.id)+";");
    await f.getByRole("button",{name:"สร้างงาน",exact:true}).click();
    await suspended.page.getByRole("alert").waitFor();
    await suspended.page.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
    await suspended.page.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้"}).waitFor();
    assert.equal(await suspended.page.getByRole("heading",{name:heading,exact:true,level:1}).count(),0);
    await suspended.page.goto(url(projectA));
    await suspended.page.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ของโปรเจกต์ได้"}).waitFor();
    assert.equal(await suspended.page.getByRole("button",{name:"สร้างงาน",exact:true}).count(),0);
   }finally{
    sql("update public.app_users set is_active=true where id="+uuid(actor.id)+";");
   }
   try{
    assert.ok(!(await tasks(owner)).tasks.some(t=>t.title===title),"suspended write must not persist");
    await suspended.page.goto(url(projectA));
    await ready(suspended.page,heading,width);
    assert.deepEqual(suspended.errors,[]);
   }finally{await suspended.context.close();}
  }
  console.log("Actual Server Action browser: same-session People account suspension and restoration passed");
  console.log("Actual Server Action browser: owner, anonymous, outsider, disabled and stale PM denial/readback passed");
 }finally{await browser.close();}
};
