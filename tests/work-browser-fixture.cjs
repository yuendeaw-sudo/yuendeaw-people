const assert=require("node:assert/strict");
const {chromium}=require(process.env.WORK_BROWSER_DRIVER+"/node_modules/playwright");
const url=process.env.WORK_BROWSER_URL||"http://127.0.0.1:4173/";
const manager="00000000-0000-4000-8000-000000000001";
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const sheetOf=page=>page.locator("[data-work-sheet]");
const fact=(sheet,name)=>sheet.locator(`xpath=.//dt[normalize-space()="${name}"]/following-sibling::dd[1]`);
const cardOf=(page,title)=>page.locator("article[data-task-card]").filter({has:page.getByText(title,{exact:true})});
async function ready(page){
 await page.locator("[data-fixture-ready=true]").waitFor();
 await page.locator("body[data-work-hydrated=true]").waitFor();
 await page.getByRole("heading",{level:1,name:"งาน",exact:true}).waitFor();
}
async function idle(page){await page.waitForFunction(()=>!document.querySelector("[aria-busy=true]"));}
async function closed(page){await sheetOf(page).waitFor({state:"detached"});await idle(page);}
async function noOverflow(page,label){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+" must not overflow viewport");}
async function create(page,title,hours="2"){
 await page.locator("button:visible",{hasText:/^\+ (งานใหม่|สร้างงานแรก)$/}).click();
 const sheet=sheetOf(page);
 await sheet.getByLabel("ชื่องาน",{exact:true}).fill(title);
 // P1-03: hours sit under "เพิ่มเติม" (folded).
 if(hours!==null){await sheet.locator("[data-create-more] summary").click();await sheet.locator("[name=hours]").fill(hours);}
 await sheet.getByRole("button",{name:"สร้างงาน",exact:true}).click();
}
async function view(page,name){await page.getByRole("tablist",{name:"มุมมอง"}).getByRole("tab",{name}).click();}
const groupOf=(page,key)=>page.locator(`[data-progress-group=${key}]`);
const rowOf=(page,title)=>page.locator("article[data-progress-task]").filter({has:page.getByText(title,{exact:true})});
async function openTask(page,title){
 const button=cardOf(page,title).getByRole("button",{name:title,exact:true});
 await button.click();
 await sheetOf(page).waitFor();
 return button;
}
async function manage(page,title,label){await openTask(page,title);await sheetOf(page).getByRole("button",{name:label,exact:true}).click();return sheetOf(page);}
async function status(page,title){return (await cardOf(page,title).locator("p span").first().innerText()).trim();}
async function column(page,title){return (await cardOf(page,title).locator("xpath=ancestor::section[1]/h2/span[1]").innerText()).trim();}
/** Press a card button, wait out the 4-second undo window and the reload. */
async function move(page,title,label,expected){
 await cardOf(page,title).getByRole("button",{name:label,exact:true}).click();
 await page.getByRole("button",{name:"เลิกทำ",exact:true}).waitFor();
 await page.getByRole("button",{name:"เลิกทำ",exact:true}).waitFor({state:"detached",timeout:15000});
 await idle(page);
 assert.equal(await status(page,title),expected);
}
async function undoMove(page,title,label,still){
 await cardOf(page,title).getByRole("button",{name:label,exact:true}).click();
 await page.getByRole("button",{name:"เลิกทำ",exact:true}).click();
 await sleep(5000);
 await idle(page);
 assert.equal(await status(page,title),still,"undo must leave the status unchanged");
}
async function watchConfetti(page){
 await page.evaluate(()=>{window.__confetti=false;new MutationObserver(()=>{if(document.querySelector("[data-work-confetti=on]"))window.__confetti=true;}).observe(document.body,{subtree:true,childList:true,attributes:true});});
}
(async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try{
  for(const width of [1280,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   await page.goto(url);await ready(page);
   assert.equal(await page.getByRole("tab",{name:/^งานถึงไหน/}).getAttribute("aria-selected"),"true","PM opens on งานถึงไหน");
   await page.locator("[data-work-progress]").waitFor();
   await noOverflow(page,"progress view");
   await view(page,"ทีม");
   await page.waitForURL(/view=team/);
   await page.locator("[data-work-late-note]").waitFor();
   const grid=page.locator("section[aria-labelledby=work-team-heading]");
   // RAINBOW simplify: one "ทำอันนี้ก่อน" card, person cards on every width; the daily table is folded on wide screens only.
   await grid.locator("[data-work-focus]").waitFor();
   assert.ok(await grid.locator("article").first().isVisible());
   const table=grid.locator("details[data-work-week-table]");
   assert.equal(await table.isVisible(),width>=1024);
   assert.equal(await table.locator("table").isVisible(),false,"daily table starts folded");
   if(width>=1024){await table.locator("summary").click();assert.ok(await table.locator("table").isVisible());await table.locator("summary").click();}
   await noOverflow(page,"team view");
   assert.equal(await page.getByRole("button",{name:"เปิดโปรเจกต์"}).count(),0);
   const name="Fixture created "+width;
   await create(page,name);
   // Navigation is locked while a write is in flight.
   await page.waitForFunction(()=>document.querySelector("#work-navigation-project")?.disabled===true);
   assert.equal(await page.locator('a[aria-label="สัปดาห์ถัดไป"]').count(),0,"week links are disabled while saving");
   await closed(page);
   await page.waitForFunction(()=>document.querySelector("#work-navigation-project")?.disabled===false);
   await view(page,/^งานถึงไหน/);
   await page.waitForURL(/view=progress/);
   await groupOf(page,"noone").getByRole("article",{name}).waitFor();
   await noOverflow(page,"progress view with work nobody has");
   // Nobody's work → assign in 3 taps or fewer: เลือกคนทำ, (pick person), มอบงาน.
   await page.getByRole("button",{name:"เลือกคนทำ "+name,exact:true}).click();
   let sheet=sheetOf(page);
   await sheet.getByRole("radio",{name:/Fixture A/}).check();
   assert.equal(await sheet.locator("[name=hours]").inputValue(),"2","hours default to the estimate");
   await sheet.getByRole("button",{name:"มอบงาน",exact:true}).click();
   await closed(page);
   await groupOf(page,"noone").waitFor({state:"detached"});
   await groupOf(page,"notStarted").getByRole("article",{name}).waitFor();
   await view(page,"งานฉัน");
   await cardOf(page,name).waitFor();
   assert.equal(await column(page,name),"ต้องทำ");
   assert.equal(await status(page,name),"งานใหม่");
   // Esc closes the sheet and focus returns to the card that opened it.
   const opener=await openTask(page,name);
   assert.equal(await fact(sheetOf(page),"ผู้รับผิดชอบ").innerText(),"Fixture A");
   await page.keyboard.press("Escape");
   await sheetOf(page).waitFor({state:"detached"});
   assert.equal(await opener.evaluate(el=>el===document.activeElement),true,"focus returns to the opener");
   sheet=await manage(page,name,"จัดเวลารายวัน");
   let form=sheet.getByRole("form",{name:"จัดเวลารายวัน"});
   await form.locator("[name=employee]").selectOption(manager);
   await form.locator("[name=date]").fill("2026-12-07");
   await form.locator("[name=hours]").fill("1.5");
   await form.getByRole("button",{name:"บันทึกเวลารายวัน",exact:true}).click();
   await closed(page);
   await openTask(page,name);
   assert.equal(await fact(sheetOf(page),"แผนสัปดาห์นี้").innerText(),"1.5 ชม.");
   // A plan above the 2-hour allocation is refused by the server and nothing changes.
   await sheetOf(page).getByRole("button",{name:"จัดเวลารายวัน",exact:true}).click();
   form=sheetOf(page).getByRole("form",{name:"จัดเวลารายวัน"});
   await form.locator("[name=employee]").selectOption(manager);
   await form.locator("[name=date]").fill("2026-12-08");
   await form.locator("[name=hours]").fill("0.75");
   await form.getByRole("button",{name:"บันทึกเวลารายวัน",exact:true}).click();
   await sheetOf(page).getByRole("alert").filter({hasText:"Fixture only"}).waitFor();
   await idle(page);
   assert.equal(await fact(sheetOf(page),"แผนสัปดาห์นี้").innerText(),"1.5 ชม.");
   await sheetOf(page).getByRole("button",{name:"ปิด",exact:true}).click();
   await sheetOf(page).waitFor({state:"detached"});
   console.log("Synthetic browser PM progress assign, daily plan and refused plan passed at "+width+"px");
   sheet=await manage(page,name,"เปลี่ยนกำหนดส่ง");
   form=sheet.getByRole("form",{name:"เปลี่ยนกำหนดส่ง"});
   await form.locator("[name=start]").fill("2026-12-07T09:00");
   await form.locator("[name=dueDate]").fill("2026-12-11");
   await form.locator("[name=dueTime]").fill("17:30");
   await form.getByRole("button",{name:"บันทึกกำหนดส่ง",exact:true}).click();
   await closed(page);
   sheet=await manage(page,name,"เปลี่ยนกำหนดส่ง");
   form=sheet.getByRole("form",{name:"เปลี่ยนกำหนดส่ง"});
   assert.equal(await form.locator("[name=start]").inputValue(),"2026-12-07T09:00");
   assert.equal(await form.locator("[name=dueDate]").inputValue(),"2026-12-11");
   assert.equal(await form.locator("[name=dueTime]").inputValue(),"17:30");
   await form.locator("[name=dueDate]").fill("2026-12-06");
   await form.getByRole("button",{name:"บันทึกกำหนดส่ง",exact:true}).click();
   await sheet.getByRole("alert").filter({hasText:"ข้อมูลไม่ถูกต้อง"}).waitFor();
   await form.locator("[name=start]").fill("");
   await form.locator("[name=dueDate]").fill("");
   await form.getByRole("button",{name:"บันทึกกำหนดส่ง",exact:true}).click();
   await closed(page);
   await openTask(page,name);
   assert.equal(await fact(sheetOf(page),"กำหนดส่ง").innerText(),"ยังไม่กำหนดส่ง");
   await page.keyboard.press("Escape");
   sheet=await manage(page,name,"จัดเวลารายวัน");
   form=sheet.getByRole("form",{name:"จัดเวลารายวัน"});
   await form.locator("[name=employee]").selectOption(manager);
   await form.locator("[name=date]").fill("2026-12-07");
   await form.locator("[name=hours]").fill("0");
   await form.getByRole("button",{name:"บันทึกเวลารายวัน",exact:true}).click();
   await closed(page);
   sheet=await manage(page,name,"ถอนผู้รับผิดชอบ");
   form=sheet.getByRole("form",{name:"ถอนผู้รับผิดชอบ"});
   await form.locator("[name=employee]").selectOption(manager);
   await form.getByRole("button",{name:"ถอนออกจากงาน",exact:true}).click();
   await closed(page);
   assert.equal(await cardOf(page,name).count(),0);
   await view(page,/^งานถึงไหน/);
   await groupOf(page,"noone").getByRole("article",{name}).waitFor();
   console.log("Synthetic browser PM schedule round-trip, invalid date, clear and withdrawal passed at "+width+"px");
   await page.getByRole("button",{name:"เลือกคนทำ "+name,exact:true}).click();
   await sheetOf(page).getByRole("radio",{name:/Fixture A/}).check();
   await sheetOf(page).getByRole("button",{name:"มอบงาน",exact:true}).click();
   await closed(page);
   await view(page,"งานฉัน");
   if(width<1024){
    await page.getByRole("button",{name:/^(✨ ลูกเล่น|⚙︎ ตั้งค่า)$/}).click();
    await sheetOf(page).getByRole("switch").check();
    await page.keyboard.press("Escape");
    await sheetOf(page).waitFor({state:"detached"});
    assert.equal(await page.evaluate(()=>localStorage.getItem("people-work-effects-off")),"1");
   }
   await move(page,name,"พร้อมทำ","พร้อมทำ");
   await undoMove(page,name,"เริ่ม ▶","พร้อมทำ");
   await move(page,name,"เริ่ม ▶","กำลังทำ");
   assert.equal(await column(page,name),"กำลังทำ");
   await move(page,name,"ส่งตรวจ","รอตรวจ");
   await move(page,name,"ส่งกลับแก้","ส่งกลับแก้");
   await move(page,name,"แก้ต่อ","กำลังทำ");
   await move(page,name,"ส่งตรวจ","รอตรวจ");
   await watchConfetti(page);
   await move(page,name,"ผ่าน ✓","ผ่านแล้ว");
   assert.equal(await page.evaluate(()=>window.__confetti),width>=1024,"confetti only when effects are on");
   await move(page,name,"ปิดงาน","เสร็จ");
   assert.equal(await column(page,name),"เสร็จ");
   assert.equal(await cardOf(page,name).getByRole("button",{name:/พร้อมทำ|เริ่ม|ส่งตรวจ|ผ่าน|ปิดงาน/}).count(),0);
   console.log("Synthetic browser PM status flow, undo and effects switch passed at "+width+"px");
   await page.getByRole("link",{name:"สัปดาห์ถัดไป"}).click();
   await page.waitForURL(/week=2026-12-14/);
   assert.match(page.url(),/view=mine/);
   await ready(page);
   assert.deepEqual(errors,[]);
   await page.close();
   console.log("Synthetic browser manager flow passed at "+width+"px");
  }
  for(const width of [1280,390]){
   const revoked=await browser.newPage({viewport:{width,height:900}});
   const errors=[];revoked.on("pageerror",e=>errors.push(String(e)));
   await revoked.goto(url+"?revoke=1");await ready(revoked);
   const choices=revoked.locator("#work-navigation-project");
   const optionLabels=()=>choices.locator("option").allTextContents();
   assert.deepEqual(await optionLabels(),["Fixture only project","Fixture revoked project"]);
   await create(revoked,"Fixture scope refresh");
   await closed(revoked);
   await revoked.waitForFunction(()=>{
    const select=document.querySelector("#work-navigation-project");
    return select&&!select.disabled&&Array.from(select.options).every(o=>o.textContent!=="Fixture revoked project");
   });
   assert.deepEqual(await optionLabels(),["Fixture only project"]);
   assert.deepEqual(errors,[]);
   await revoked.close();
   console.log("Synthetic browser refreshed directory removes revoked project at "+width+"px");
  }
  const denied=await browser.newPage();
  await denied.goto(url+"?deny=1");await ready(denied);await create(denied,"Fixture denied");
  await denied.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้"}).waitFor();
  assert.equal(await denied.getByText("Fixture only project",{exact:true}).count(),0);
  await denied.close();
  for(const width of [1280,390]){
   const own=await browser.newPage({viewport:{width,height:900}});
   const errors=[];own.on("pageerror",e=>errors.push(String(e)));
   // An employee asking for ?view=team still only gets their own board.
   await own.goto(url+"?mode=employee&view=team");await ready(own);
   assert.equal(await own.getByRole("tablist",{name:"มุมมอง"}).count(),0);
   assert.equal(await own.getByText("Fixture A",{exact:false}).count(),0);
   assert.equal(await own.locator("section[aria-labelledby=work-team-heading]").count(),0);
   assert.equal(await own.getByRole("button",{name:/^(ส่งให้|เลือกคนทำ)/}).count(),0);
   await cardOf(own,"Fixture task").waitFor();
   assert.equal(await status(own,"Fixture task"),"กำลังทำ");
   await noOverflow(own,"employee page");
   await create(own,"Fixture employee created");
   await closed(own);
   assert.equal(await column(own,"Fixture employee created"),"ต้องทำ");
   const edit=await manage(own,"Fixture employee created","แก้ไข");
   const form=edit.getByRole("form",{name:"แก้ไขงาน"});
   assert.equal(await form.locator("[name=hours]").inputValue(),"2");
   for(const label of ["มอบหมาย","ถอนผู้รับผิดชอบ","เปลี่ยนกำหนดส่ง"])assert.equal(await edit.getByRole("button",{name:label,exact:true}).count(),0);
   await form.locator("[name=title]").fill("Fixture employee edited");
   await form.locator("[name=hours]").fill("2.5");
   await form.getByRole("button",{name:"บันทึกการแก้ไข",exact:true}).click();
   await closed(own);
   await openTask(own,"Fixture employee edited");
   assert.equal(await fact(sheetOf(own),"ประมาณการทั้งงาน").innerText(),"2.5 ชม.");
   await own.keyboard.press("Escape");
   await sheetOf(own).waitFor({state:"detached"});
   // Record 1 hour from the ⋯ menu.
   await own.getByRole("button",{name:"ตัวเลือกเพิ่มเติม: Fixture task",exact:true}).click();
   await own.getByRole("menuitem",{name:"บันทึกเวลา",exact:true}).click();
   const report=sheetOf(own);
   assert.equal(await report.locator("[name=date]").inputValue(),"2026-12-10","date defaults to today");
   await report.getByRole("button",{name:"1 ชม.",exact:true}).click();
   assert.equal(await report.locator("[name=hours]").inputValue(),"1");
   await report.getByRole("button",{name:"บันทึกเวลา",exact:true}).click();
   await closed(own);
   await openTask(own,"Fixture task");
   assert.equal(await fact(sheetOf(own),"รายงานสัปดาห์นี้").innerText(),"1 ชม.");
   for(const label of ["ผ่าน ✓","ปิดงาน","ส่งกลับแก้"])assert.equal(await sheetOf(own).getByRole("button",{name:label,exact:true}).count(),0);
   await own.keyboard.press("Escape");
   await sheetOf(own).waitFor({state:"detached"});
   console.log("Synthetic browser employee edit and report passed at "+width+"px");
   await undoMove(own,"Fixture task","ส่งตรวจ","กำลังทำ");
   await move(own,"Fixture task","ส่งตรวจ","รอตรวจ");
   assert.equal(await column(own,"Fixture task"),"รอตรวจ");
   await cardOf(own,"Fixture task").getByText("รอหัวหน้าตรวจ",{exact:true}).waitFor();
   assert.equal(await cardOf(own,"Fixture task").getByRole("button",{name:/ผ่าน|ส่งกลับแก้|ปิดงาน/}).count(),0);
   console.log("Synthetic browser employee review, undo and restricted status passed at "+width+"px");
   assert.deepEqual(errors,[]);
   await own.close();
  }
  console.log("Synthetic browser denied refresh and employee scope passed");
  // P1-03 on a 0039 database: 3-field create with a person, folded extras, groups, 4 steps, direct done.
  for(const width of [1280,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   await page.goto(url+"?v=2");await ready(page);
   await page.locator("[data-work-progress]").waitFor();
   await page.locator("button:visible",{hasText:/^\+ งานใหม่$/}).click();
   let sheet=sheetOf(page);
   await sheet.getByLabel("ชื่องาน",{exact:true}).fill("Fixture v2 "+width);
   assert.equal(await sheet.locator("[name=hours]").isVisible(),false,"hours start folded under เพิ่มเติม");
   const who=sheet.getByRole("radiogroup",{name:"ใครทำ"});
   await who.getByText("Fixture B",{exact:true}).click();
   assert.equal(await who.getByRole("radio",{name:"Fixture B",exact:true}).isChecked(),true);
   await sheet.getByRole("button",{name:"พรุ่งนี้",exact:true}).click();
   assert.equal(await sheet.locator("[name=dueDate]").inputValue(),"2026-12-11");
   await noOverflow(page,"create sheet v2");
   if(width===390&&process.env.WORK_BROWSER_SHOTS)await page.screenshot({path:process.env.WORK_BROWSER_SHOTS+"/create-390.png",fullPage:false});
   await sheet.getByRole("button",{name:"สร้างงาน",exact:true}).click();
   await page.getByText("สร้าง “Fixture v2 "+width+"” และส่งให้ Fixture B แล้ว ✓").first().waitFor();
   await closed(page);
   const row=groupOf(page,"notStarted").getByRole("article",{name:"Fixture v2 "+width});
   await row.waitFor();
   assert.match(await row.innerText(),/Fixture B/);
   assert.match(await row.innerText(),/พรุ่งนี้/);
   await noOverflow(page,"progress view v2");
   if(width===390&&process.env.WORK_BROWSER_SHOTS)await page.screenshot({path:process.env.WORK_BROWSER_SHOTS+"/progress-390.png",fullPage:true});
   // Task sheet: 4 steps, one main button for a PM on someone else's work.
   await row.getByRole("button").first().click();
   sheet=sheetOf(page);
   await sheet.locator("[data-task-steps=todo]").waitFor();
   assert.deepEqual((await sheet.locator("[data-task-steps] li").allInnerTexts()).map(t=>t.replace(/\s*\(ตอนนี้\)/,"").trim()),["ยังไม่เริ่ม","กำลังทำ","รอตรวจ","เสร็จ"]);
   assert.equal(await sheet.locator("[data-task-main] [role=group][aria-label=เปลี่ยนสถานะ] button").count(),1);
   await noOverflow(page,"task sheet v2");
   if(width===390&&process.env.WORK_BROWSER_SHOTS)await page.screenshot({path:process.env.WORK_BROWSER_SHOTS+"/task-sheet-390.png",fullPage:false});
   await page.keyboard.press("Escape");
   await sheetOf(page).waitFor({state:"detached"});
   assert.deepEqual(errors,[]);
   await page.close();
   console.log("Synthetic browser 0039 create, progress groups and task sheet passed at "+width+"px");
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
