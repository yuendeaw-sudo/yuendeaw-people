const assert=require("node:assert/strict");
const {chromium}=require(process.env.WORK_BROWSER_DRIVER+"/node_modules/playwright");
const url="http://127.0.0.1:4173/";
async function fillCreate(page,title){
 const form=page.locator("form").filter({has:page.getByRole("button",{name:"สร้างงาน",exact:true})});
 await form.locator('[name=project]').selectOption({label:"Fixture only project"});
 await form.locator('[name=title]').fill(title);
 await form.locator('[name=minutes]').fill("120");
 await form.getByRole("button",{name:"สร้างงาน",exact:true}).click();
}
async function command(page,op,label,task,fields={}){
 const operation=page.locator("select").filter({has:page.getByRole("option",{name:label,exact:true})});
 await operation.selectOption(op);
 const form=page.locator("form").filter({has:page.getByRole("button",{name:label,exact:true})});
 await form.locator("[name=task]").selectOption({label:task});
 for(const [name,value] of Object.entries(fields)){
  const field=form.locator("[name="+name+"]");
  if(name==="employee"||name==="status")await field.selectOption({label:value});
  else await field.fill(value);
 }
 await form.getByRole("button",{name:label,exact:true}).click();
 await page.getByText("บันทึกสำเร็จ กรุณาตรวจสอบข้อมูลล่าสุด",{exact:true}).waitFor();
 await page.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
 await page.getByRole("button",{name:"สร้างงาน",exact:true}).waitFor();
}
async function statusIs(page,task,status){
 const card=page.getByRole("region",{name:"รายการงาน"}).locator("details").filter({hasText:task});
 await card.locator("summary").filter({hasText:task+" · "+status}).waitFor();
}
async function rejectPlan(page,task){
 const label="จัดสรรเวลารายวัน";
 await page.locator("select").filter({has:page.getByRole("option",{name:label,exact:true})}).selectOption("plan");
 const form=page.locator("form").filter({has:page.getByRole("button",{name:label,exact:true})});
 await form.locator("[name=task]").selectOption({label:task});
 await form.locator("[name=employee]").selectOption({label:"Fixture A"});
 await form.locator("[name=date]").fill("2026-12-08");
 await form.locator("[name=minutes]").fill("31");
 await form.getByRole("button",{name:label,exact:true}).click();
 await page.getByRole("alert").filter({hasText:"Fixture only"}).waitFor();
 assert.equal(await form.getByRole("button",{name:label,exact:true}).isDisabled(),true);
 await page.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
 await page.getByRole("button",{name:"สร้างงาน",exact:true}).waitFor();
 const card=page.getByRole("region",{name:"รายการงาน"}).locator("details").filter({hasText:task});
 if(await card.getAttribute("open")===null)await card.locator("summary").click();
 assert.equal(await card.locator("dd").nth(3).innerText(),"1.5 ชม.");
}
async function ready(page){
 await page.locator('[data-fixture-ready=true]').waitFor();
 await page.getByRole("heading",{name:"ตารางงานรายสัปดาห์"}).waitFor();
}
(async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try{
  for(const width of [1280,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   await page.goto(url);await ready(page);
   assert.equal(await page.locator("table").isVisible(),width>=1024);
   assert.equal(await page.locator("article").first().isVisible(),width<1024);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page must not overflow viewport");
   const status=page.getByLabel("สถานะงาน",{exact:true});
   await status.selectOption("backlog");
   await fillCreate(page,"Fixture created "+width);
   const open=page.getByRole("button",{name:"เปิดโปรเจกต์"});
   await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="เปิดโปรเจกต์"&&b.disabled));
   assert.equal(await open.isDisabled(),true);
   assert.equal(await page.getByRole("link",{name:"สัปดาห์ถัดไป"}).count(),0);
   await page.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
   await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="เปิดโปรเจกต์"&&!b.disabled));
   assert.equal(await status.inputValue(),"backlog");
   await page.getByRole("region",{name:"รายการงาน"}).getByText("Fixture created "+width,{exact:false}).waitFor();
   const name="Fixture created "+width;
   const queue=page.getByRole("region",{name:"คิวงานรอมอบหมาย"});
   await queue.getByText(name,{exact:false}).waitFor();
   await command(page,"assign","มอบหมายงาน",name,{employee:"Fixture A",minutes:"120"});
   await queue.getByText("ไม่มีงานรอมอบหมายตรงกับตัวกรอง",{exact:true}).waitFor();
   await command(page,"plan","จัดสรรเวลารายวัน",name,{employee:"Fixture A",date:"2026-12-07",minutes:"90"});
   const card=page.getByRole("region",{name:"รายการงาน"}).locator("details").filter({hasText:name});
   await card.locator("summary").click();
   assert.equal(await card.locator("dd").nth(3).innerText(),"1.5 ชม.");
   assert.equal(await card.locator("dd").nth(5).innerText(),"1 คน");
   if(width>=1024)await page.locator("table").getByText(name,{exact:true}).waitFor();
   else{
    const row=page.locator("article").filter({hasText:"Fixture A"});
    await row.locator("summary").first().click();
    await row.getByText(name,{exact:true}).waitFor();
   }
   console.log("Synthetic browser PM assign and daily plan passed at "+width+"px");
   await rejectPlan(page,name);
   // A person with a saved plan must not be offered for withdrawal.
   await page.locator("select").filter({has:page.getByRole("option",{name:"ถอนผู้รับผิดชอบ",exact:true})}).selectOption("unassign");
   assert.equal(await page.locator("form [name=task] option").filter({hasText:name}).count(),0);
   await command(page,"reschedule","เปลี่ยนกำหนดเวลา",name,{start:"2026-12-07T09:00",due:"2026-12-11T17:30"});
   const scheduled=page.getByRole("region",{name:"รายการงาน"}).locator("details").filter({hasText:name});
   if(await scheduled.getAttribute("open")===null)await scheduled.locator("summary").click();
   assert.equal(await scheduled.locator("dd").nth(1).innerText(),"2026-12-11");
   await page.locator("select").filter({has:page.getByRole("option",{name:"เปลี่ยนกำหนดเวลา",exact:true})}).selectOption("reschedule");
   const scheduleForm=page.locator("form").filter({has:page.getByRole("button",{name:"เปลี่ยนกำหนดเวลา",exact:true})});
   await scheduleForm.locator("[name=task]").selectOption({label:name});
   assert.equal(await scheduleForm.locator("[name=start]").inputValue(),"2026-12-07T09:00");
   assert.equal(await scheduleForm.locator("[name=due]").inputValue(),"2026-12-11T17:30");
   await scheduleForm.locator("[name=due]").fill("2026-12-06T17:30");
   await scheduleForm.getByRole("button",{name:"เปลี่ยนกำหนดเวลา",exact:true}).click();
   await page.getByRole("alert").filter({hasText:"ข้อมูลไม่ถูกต้อง"}).waitFor();
   assert.equal(await scheduled.locator("dd").nth(1).innerText(),"2026-12-11");
   await command(page,"reschedule","เปลี่ยนกำหนดเวลา",name,{start:"",due:""});
   if(await scheduled.getAttribute("open")===null)await scheduled.locator("summary").click();
   assert.equal(await scheduled.locator("dd").nth(1).innerText(),"ยังไม่กำหนด");
   await command(page,"plan","จัดสรรเวลารายวัน",name,{employee:"Fixture A",date:"2026-12-07",minutes:"0"});
   await command(page,"unassign","ถอนผู้รับผิดชอบ",name,{employee:"Fixture A"});
   await queue.getByText(name,{exact:false}).waitFor();
   if(await scheduled.getAttribute("open")===null)await scheduled.locator("summary").click();
   assert.equal(await scheduled.locator("dd").nth(3).innerText(),"0 ชม.");
   assert.equal(await scheduled.locator("dd").nth(5).innerText(),"0 คน");
   assert.equal(await page.locator(width>=1024?"table":"article").getByText(name,{exact:true}).count(),0);
   console.log("Synthetic browser PM schedule round-trip, invalid date, clear and safe withdrawal passed at "+width+"px");
   await status.selectOption("");
   for(const [choice,visible] of [["ส่งตรวจ","ส่งตรวจ"],["ส่งกลับแก้ไข","แก้ไข"],["กำลังทำ","กำลังทำ"],["ส่งตรวจ","ส่งตรวจ"],["อนุมัติ","อนุมัติ"],["เสร็จ","เสร็จ"]]){
    await command(page,"status","เปลี่ยนสถานะ","Fixture task",{status:choice});
    await statusIs(page,"Fixture task",visible);
   }
   await page.locator("select").filter({has:page.getByRole("option",{name:"เปลี่ยนสถานะ",exact:true})}).selectOption("status");
   assert.equal(await page.locator("form [name=task] option").filter({hasText:"Fixture task"}).count(),0);
   console.log("Synthetic browser PM review/revision/approval/close and rejected plan passed at "+width+"px");
   await page.getByRole("link",{name:"สัปดาห์ถัดไป"}).click();
   await page.waitForURL(/week=2026-12-14/);
   await ready(page);
   assert.deepEqual(errors,[]);
   await page.close();
   console.log("Synthetic browser manager flow passed at "+width+"px");
  }
  for(const width of [1280,390]){
   const revoked=await browser.newPage({viewport:{width,height:900}});
   const errors=[];revoked.on("pageerror",e=>errors.push(String(e)));
   await revoked.goto(url+"?revoke=1");await ready(revoked);
   const choices=revoked.getByRole("navigation",{name:"เลือกโปรเจกต์และสัปดาห์"}).getByLabel("โปรเจกต์",{exact:true});
   const optionLabels=()=>choices.locator("option").allTextContents();
   assert.deepEqual(await optionLabels(),["Fixture only project","Fixture revoked project"]);
   await revoked.getByLabel("สถานะงาน",{exact:true}).selectOption("backlog");
   await fillCreate(revoked,"Fixture scope refresh");
   await revoked.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
   await revoked.getByRole("region",{name:"รายการงาน"}).getByText("Fixture scope refresh",{exact:false}).waitFor();
   await revoked.waitForFunction(()=>{
    const select=document.querySelector('nav[aria-label="เลือกโปรเจกต์และสัปดาห์"] select[name="project"]');
    return select&&!select.disabled&&Array.from(select.options).every(o=>o.textContent!=="Fixture revoked project");
   });
   assert.deepEqual(await optionLabels(),["Fixture only project"]);
   assert.equal(await revoked.getByLabel("สถานะงาน",{exact:true}).inputValue(),"backlog");
   assert.deepEqual(errors,[]);
   await revoked.close();
   console.log("Synthetic browser refreshed directory removes revoked project at "+width+"px");
  }
  const denied=await browser.newPage();
  await denied.goto(url+"?deny=1");await ready(denied);await fillCreate(denied,"Fixture denied");
  await denied.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
  await denied.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้"}).waitFor();
  assert.equal(await denied.getByText("Fixture only project",{exact:true}).count(),0);
  assert.equal(await denied.getByRole("heading",{name:"PM Traffic Board"}).count(),0);
  await denied.close();
  for(const width of [1280,390]){
  const own=await browser.newPage({viewport:{width,height:900}});
  const errors=[];own.on("pageerror",e=>errors.push(String(e)));
  await own.goto(url+"?mode=employee");await ready(own);
  assert.equal(await own.getByRole("option",{name:"มอบหมายงาน"}).count(),0);
  assert.equal(await own.getByText("Fixture A",{exact:true}).count(),0);
  for(const label of ["ถอนผู้รับผิดชอบ","เปลี่ยนกำหนดเวลา"])assert.equal(await own.getByRole("option",{name:label,exact:true}).count(),0);
  assert.ok(await own.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"employee page must not overflow viewport");
  await fillCreate(own,"Fixture employee created");
  await own.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
  await own.getByRole("region",{name:"รายการงาน"}).getByText("Fixture employee created",{exact:false}).waitFor();
  const operation=own.locator("select").filter({has:own.getByRole("option",{name:"แก้ไขงานของตัวเอง",exact:true})});
  await operation.selectOption("editOwn");
  const ownForm=own.locator("form").filter({has:own.getByRole("button",{name:"แก้ไขงานของตัวเอง",exact:true})});
  await ownForm.locator("[name=task]").selectOption({label:"Fixture employee created"});
  assert.equal(await ownForm.locator("[name=minutes]").inputValue(),"120");
  assert.equal(await own.getByRole("option",{name:"มอบหมายงาน"}).count(),0);
  await ownForm.locator("[name=title]").fill("Fixture employee edited");
  await ownForm.locator("[name=minutes]").fill("150");
  await ownForm.getByRole("button",{name:"แก้ไขงานของตัวเอง",exact:true}).click();
  await own.getByText("บันทึกสำเร็จ กรุณาตรวจสอบข้อมูลล่าสุด",{exact:true}).waitFor();
  await own.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
  const edited=own.getByRole("region",{name:"รายการงาน"}).locator("details").filter({hasText:"Fixture employee edited"});
  await edited.locator("summary").click();
  assert.equal(await edited.locator("dd").nth(2).innerText(),"2.5 ชม.");
  await command(own,"report","บันทึกเวลาทำงาน","Fixture task",{date:"2026-12-07",minutes:"75"});
  const reported=own.getByRole("region",{name:"รายการงาน"}).locator("details").filter({hasText:"Fixture task"});
  if(!(await reported.getAttribute("open")!==null))await reported.locator("summary").click();
  assert.equal(await reported.locator("dd").nth(4).innerText(),"1.25 ชม.");
  assert.equal(await own.getByRole("option",{name:"มอบหมายงาน"}).count(),0);
  console.log("Synthetic browser employee edit and report passed at "+width+"px");
  await own.locator("select").filter({has:own.getByRole("option",{name:"เปลี่ยนสถานะ",exact:true})}).selectOption("status");
  await own.locator("form [name=task]").selectOption({label:"Fixture task"});
  for(const label of ["อนุมัติ","เสร็จ","ส่งกลับแก้ไข"])assert.equal(await own.locator("form [name=status] option").filter({hasText:label}).count(),0);
  await command(own,"status","เปลี่ยนสถานะ","Fixture task",{status:"ส่งตรวจ"});
  await statusIs(own,"Fixture task","ส่งตรวจ");
  await own.locator("select").filter({has:own.getByRole("option",{name:"เปลี่ยนสถานะ",exact:true})}).selectOption("status");
  assert.equal(await own.locator("form [name=task] option").filter({hasText:"Fixture task"}).count(),0);
  console.log("Synthetic browser employee review and restricted status passed at "+width+"px");
  assert.deepEqual(errors,[]);
  await own.close();
  }
  console.log("Synthetic browser denied refresh and employee scope passed");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
