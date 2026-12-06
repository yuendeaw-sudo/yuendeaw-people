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
   await page.getByRole("link",{name:"สัปดาห์ถัดไป"}).click();
   await page.waitForURL(/week=2026-12-14/);
   await ready(page);
   assert.deepEqual(errors,[]);
   await page.close();
   console.log("Synthetic browser manager flow passed at "+width+"px");
  }
  const denied=await browser.newPage();
  await denied.goto(url+"?deny=1");await ready(denied);await fillCreate(denied,"Fixture denied");
  await denied.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
  await denied.getByRole("alert").filter({hasText:"ไม่สามารถยืนยันสิทธิ์ล่าสุดได้"}).waitFor();
  assert.equal(await denied.getByText("Fixture only project",{exact:true}).count(),0);
  assert.equal(await denied.getByRole("heading",{name:"PM Traffic Board"}).count(),0);
  await denied.close();
  const own=await browser.newPage({viewport:{width:390,height:900}});
  await own.goto(url+"?mode=employee");await ready(own);
  assert.equal(await own.getByRole("option",{name:"มอบหมายงาน"}).count(),0);
  assert.equal(await own.getByText("Fixture A",{exact:true}).count(),0);
  await fillCreate(own,"Fixture employee created");
  await own.getByRole("button",{name:"โหลดข้อมูลล่าสุด",exact:true}).click();
  await own.getByRole("region",{name:"รายการงาน"}).getByText("Fixture employee created",{exact:false}).waitFor();
  const operation=own.locator("select").filter({has:own.getByRole("option",{name:"แก้ไขงานของตัวเอง",exact:true})});
  await operation.selectOption("editOwn");
  const ownForm=own.locator("form").filter({has:own.getByRole("button",{name:"แก้ไขงานของตัวเอง",exact:true})});
  await ownForm.locator("[name=task]").selectOption({label:"Fixture employee created"});
  assert.equal(await ownForm.locator("[name=minutes]").inputValue(),"120");
  assert.equal(await own.getByRole("option",{name:"มอบหมายงาน"}).count(),0);
  await own.close();
  console.log("Synthetic browser denied refresh and employee scope passed");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
