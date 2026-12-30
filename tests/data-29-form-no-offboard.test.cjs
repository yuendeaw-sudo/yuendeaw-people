// DATA-29 — ฟอร์มแก้ไขพนักงานตั้งสถานะ "ออกจากงาน" (alumni / inactive) ไม่ได้ ต้องผ่านปุ่มออกจากงาน
// รัน lib/employee-form-status.ts จริง (transpile) + ตรวจโค้ดฟอร์ม · ไม่ใช้เครือข่าย ไม่แตะฐาน
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const tx = (src) => ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const lib = {};
vm.runInNewContext(tx(fs.readFileSync("lib/employee-form-status.ts", "utf8")), { exports: lib, Set });
const FORM = fs.readFileSync("components/people/EmployeeForm.tsx", "utf8");
const plain = (v) => JSON.parse(JSON.stringify(v));

test("ตัวเลือกสถานะของฟอร์มไม่มี alumni / inactive", () => {
  for (const cur of [undefined, null, "", "active", "probation", "intern", "freelance", "alumni", "inactive"]) {
    const vs = lib.formStatusOptions(cur).map((o) => o.v);
    assert.ok(!vs.includes("inactive") && !vs.includes("alumni"), `${cur}: ${vs}`);
    assert.ok(vs.includes("active") && vs.includes("probation"));
  }
});

test("สถานะอื่นที่มีอยู่แล้ว (intern / freelance) ยังเลือกคงค่าเดิมได้", () => {
  assert.ok(lib.formStatusOptions("intern").some((o) => o.v === "intern"));
  assert.ok(lib.formStatusOptions("freelance").some((o) => o.v === "freelance"));
  assert.equal(lib.formStatusOptions("active").length, 2);
});

test("payload: คนที่ยังทำงาน เปลี่ยนเป็น inactive / alumni → ปฏิเสธพร้อมข้อความไทยชี้ไปปุ่มออกจากงาน", () => {
  for (const orig of [undefined, "active", "probation", "intern"]) {
    for (const to of ["inactive", "alumni"]) {
      const r = plain(lib.formStatusPayload(orig, to));
      assert.equal(r.ok, false);
      assert.match(r.message, /จัดการสถานะ → ออกจากงาน/);
    }
  }
});

test("payload: เปลี่ยนระหว่างสถานะที่ยังทำงาน → ส่ง status ตามที่เลือก", () => {
  assert.deepEqual(plain(lib.formStatusPayload("active", "probation")), { ok: true, status: "probation" });
  assert.deepEqual(plain(lib.formStatusPayload("probation", "active")), { ok: true, status: "active" });
  assert.deepEqual(plain(lib.formStatusPayload("intern", "intern")), { ok: true, status: "intern" });
  assert.deepEqual(plain(lib.formStatusPayload(undefined, "active")), { ok: true, status: "active" });
  assert.deepEqual(plain(lib.formStatusPayload(undefined, "")), { ok: true, status: "active" });
});

test("payload: คนที่ออกแล้ว (inactive / alumni) แก้ข้อมูลอื่นได้ และไม่ส่ง status เลย (คงค่าเดิม)", () => {
  for (const orig of ["inactive", "alumni"]) {
    for (const chosen of [orig, "active", "probation", "inactive", "alumni"]) {
      assert.deepEqual(plain(lib.formStatusPayload(orig, chosen)), { ok: true }, `${orig} → ${chosen}`);
    }
  }
});

test("ฟอร์ม: ไม่มีตัวเลือก inactive ค้างในโค้ด และใช้ lib กลาง", () => {
  assert.doesNotMatch(FORM, /v: "inactive"/);
  assert.doesNotMatch(FORM, /ไม่ได้ทำงานแล้ว/);
  assert.doesNotMatch(FORM, /const STATUS\b/);
  assert.match(FORM, /from "@\/lib\/employee-form-status"/);
});

test("ฟอร์ม: ตรวจ status ก่อนเขียนฐาน และ payload ใส่ status เฉพาะเมื่อ lib อนุญาต", () => {
  const submit = FORM.slice(FORM.indexOf("async function submit"), FORM.indexOf("function fail"));
  const iCheck = submit.indexOf("formStatusPayload(");
  const iWrite = submit.indexOf('from("employees")');
  assert.ok(iCheck > 0 && iCheck < iWrite, "ตรวจก่อน insert/update");
  assert.match(submit, /if \(!st\.ok\) \{\s*setError\(st\.message\);\s*return;/);
  assert.match(submit, /\.\.\.\(st\.status \? \{ status: st\.status \} : \{\}\)/);
  assert.doesNotMatch(submit, /status: f\.status/);
  assert.match(submit, /formStatusPayload\(mode === "edit" \? e\.status : undefined, f\.status\)/);
});

test("ฟอร์ม: คนที่ออกแล้วเห็นสถานะแบบอ่านอย่างเดียว พร้อมข้อความชี้ไปปุ่มจัดการสถานะ", () => {
  assert.match(FORM, /mode === "edit" && isDeparted\(e\.status\) \?/);
  assert.match(FORM, /aria-readonly="true">ออกจากงานแล้ว/);
  assert.match(FORM, /\{DEPARTED_HINT\}/);
  assert.match(FORM, /\{OFFBOARD_HINT\}/);
  assert.match(lib.DEPARTED_HINT, /นำกลับเข้าทำงาน/);
  assert.match(lib.OFFBOARD_HINT, /ระงับการเข้าระบบ/);
});

test("ปุ่มออกจากงานยังเป็นทางเดียวที่ตั้ง alumni (route DATA-27)", () => {
  const route = fs.readFileSync("app/api/employee/status/route.ts", "utf8");
  assert.match(route, /status: "alumni"/);
  assert.match(route, /setAccountAccess\(admin, employeeId, false/);
});
