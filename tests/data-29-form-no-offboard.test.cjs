// DATA-29 — ฟอร์มแก้ไขพนักงานตั้งสถานะ "ออกจากงาน" (alumni / inactive) ไม่ได้ ต้องผ่านปุ่มออกจากงาน
// รัน lib/employee-form-status.ts จริง (transpile) + ตรวจโค้ดฟอร์ม · ไม่ใช้เครือข่าย ไม่แตะฐาน
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const tx = (src) => ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const lib = {};
vm.runInNewContext(tx(fs.readFileSync("lib/employee-form-status.ts", "utf8")), { exports: lib, Set, String });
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
      const r = plain(lib.formStatusPayload(orig, to, true));
      assert.equal(r.ok, false);
      assert.match(r.message, /จัดการสถานะ → บันทึกการออกจากงาน/);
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
  assert.match(submit, /formStatusPayload\(mode === "edit" \? e\.status : undefined, f\.status, canManageStatus\)/);
});

test("ฟอร์ม: คนที่ออกแล้วเห็นสถานะแบบอ่านอย่างเดียว พร้อมข้อความชี้ไปปุ่มจัดการสถานะ", () => {
  assert.match(FORM, /mode === "edit" && isDeparted\(e\.status\) \?/);
  assert.match(FORM, /aria-readonly="true">\{departedLabel\(e\.status\)\}/);
  assert.match(FORM, /\{hints\.departed\}/);
  assert.match(FORM, /\{hints\.offboard\}/);
  assert.match(lib.DEPARTED_HINT, /นำกลับเข้าทำงาน/);
  assert.match(lib.OFFBOARD_HINT, /ระงับการเข้าระบบ/);
});

test("ปุ่มออกจากงานยังเป็นทางเดียวที่ตั้ง alumni (route DATA-27)", () => {
  const route = fs.readFileSync("app/api/employee/status/route.ts", "utf8");
  assert.match(route, /status: "alumni"/);
  assert.match(route, /setAccountAccess\(admin, employeeId, false/);
});

// ---- DATA-29 รอบแก้ (SNOW seq 1506) ----
test("payload: ตัวพิมพ์ใหญ่ / ช่องว่างของสถานะออกจากงาน → ปฏิเสธด้วยข้อความชี้ไปปุ่มออกจากงาน", () => {
  for (const orig of [undefined, "active", "probation", "intern", "freelance"]) {
    for (const to of ["Alumni", "ALUMNI", " inactive", "inactive ", " Inactive\t", "\nalumni"]) {
      const r = plain(lib.formStatusPayload(orig, to, true));
      assert.deepEqual(r, { ok: false, message: lib.DEPARTED_BLOCKED }, `${orig} → ${JSON.stringify(to)}`);
      const n = plain(lib.formStatusPayload(orig, to));
      assert.deepEqual(n, { ok: false, message: lib.DEPARTED_BLOCKED_NON_OWNER }, `ไม่ใช่เจ้าของ ${orig} → ${JSON.stringify(to)}`);
    }
  }
});

test("payload: ค่าที่ไม่อยู่ในรายการของฟอร์ม → ปฏิเสธด้วยข้อความไทย ไม่ส่ง status", () => {
  const cases = [
    [undefined, "Active"], [undefined, " active"], [undefined, "intern"], [undefined, "candidate"], [undefined, "x"],
    ["active", "Probation"], ["active", "probation "], ["active", "freelance"], ["active", "deleted"], ["active", "<b>"],
    ["probation", "intern"], ["intern", "freelance"], ["freelance", "intern"], ["intern", "Intern"],
  ];
  for (const [orig, to] of cases) {
    const r = plain(lib.formStatusPayload(orig, to));
    assert.deepEqual(r, { ok: false, message: lib.STATUS_NOT_ALLOWED }, `${orig} → ${JSON.stringify(to)}`);
    assert.match(r.message, /เลือกจากรายการ/);
  }
});

test("payload: ทุกค่าที่รับได้ต้องอยู่ใน formStatusOptions(original) เท่านั้น", () => {
  const origs = [undefined, null, "", "active", "probation", "intern", "freelance", "candidate"];
  const tries = ["", "active", "probation", "intern", "freelance", "candidate", "alumni", "inactive", "Active", " x "];
  for (const orig of origs) {
    const allowed = lib.formStatusOptions(orig).map((o) => o.v);
    for (const to of tries) {
      const r = plain(lib.formStatusPayload(orig, to));
      if (r.ok) assert.ok(allowed.includes(r.status), `${orig} → ${to} ได้ ${r.status}`);
    }
  }
});

test("คนที่ออกแล้วด้วยค่าสะกดต่าง (\"Alumni\", \" inactive\") ถือว่าออกแล้ว: ไม่ส่ง status และไม่มีตัวเลือกออกจากงาน", () => {
  for (const orig of ["Alumni", " inactive", "INACTIVE "]) {
    assert.equal(lib.isDeparted(orig), true);
    assert.deepEqual(plain(lib.formStatusPayload(orig, "active")), { ok: true });
    assert.deepEqual(plain(lib.formStatusOptions(orig).map((o) => o.v)), ["active", "probation"]);
  }
  for (const v of ["active", "probation", "intern", "freelance", "candidate", "", null, undefined]) assert.equal(lib.isDeparted(v), false, String(v));
});

test("ป้ายไทยของค่าเดิม: ฝึกงาน / ฟรีแลนซ์ / ผู้สมัคร (ไม่โชว์คำอังกฤษ)", () => {
  const label = (cur) => lib.formStatusOptions(cur).find((o) => o.v === cur).label;
  assert.equal(label("intern"), "ฝึกงาน");
  assert.equal(label("freelance"), "ฟรีแลนซ์");
  assert.equal(label("candidate"), "ผู้สมัคร");
  assert.deepEqual(plain(lib.formStatusOptions("active")), [{ v: "active", label: "ทำงานอยู่" }, { v: "probation", label: "ทดลองงาน" }]);
  assert.deepEqual(plain(lib.formStatusPayload("candidate", "candidate")), { ok: true, status: "candidate" });
});

test("ป้ายอ่านอย่างเดียว: alumni = ออกจากงานแล้ว (ศิษย์เก่า) · inactive = ออกจากงานแล้ว", () => {
  assert.equal(lib.departedLabel("alumni"), "ออกจากงานแล้ว (ศิษย์เก่า)");
  assert.equal(lib.departedLabel(" Alumni"), "ออกจากงานแล้ว (ศิษย์เก่า)");
  assert.equal(lib.departedLabel("inactive"), "ออกจากงานแล้ว");
  assert.equal(lib.departedLabel("INACTIVE "), "ออกจากงานแล้ว");
  assert.match(FORM, /aria-readonly="true">\{departedLabel\(e\.status\)\}<\/div>/);
  assert.doesNotMatch(FORM, /aria-readonly="true">ออกจากงานแล้ว \(ศิษย์เก่า\)/);
});

// ---- DATA-29 รอบข้อความ (RAINBOW seq 1544 R1 + R5) ----
const STATUS_UI = fs.readFileSync("components/people/EmployeeStatusActions.tsx", "utf8");
const DETAIL = fs.readFileSync("app/(app)/people/[id]/page.tsx", "utf8");
const EDIT_PAGE = fs.readFileSync("app/(app)/people/[id]/edit/page.tsx", "utf8");
const NEW_PAGE = fs.readFileSync("app/(app)/people/new/page.tsx", "utf8");
const ALL_TEXT = ["OFFBOARD_HINT", "DEPARTED_HINT", "DEPARTED_BLOCKED", "OFFBOARD_OWNER_ONLY", "DEPARTED_HINT_NON_OWNER", "DEPARTED_BLOCKED_NON_OWNER"];

test("R1 เจ้าของ: ข้อความชี้ไปปุ่มจัดการสถานะ (ทั้งใต้ช่องและข้อความปฏิเสธ)", () => {
  const h = plain(lib.statusHints(true));
  assert.deepEqual(h, { offboard: lib.OFFBOARD_HINT, departed: lib.DEPARTED_HINT, blocked: lib.DEPARTED_BLOCKED });
  for (const t of Object.values(h)) assert.match(t, /ปุ่ม “จัดการสถานะ → /);
  assert.match(h.offboard, /ระงับการเข้าระบบ/);
  for (const orig of [undefined, "active", "probation", "intern"]) {
    for (const to of ["inactive", "alumni", "Alumni"]) {
      assert.deepEqual(plain(lib.formStatusPayload(orig, to, true)), { ok: false, message: lib.DEPARTED_BLOCKED });
    }
  }
});

test("R1 ไม่ใช่เจ้าของ: ไม่มีข้อความไหนชี้ไปปุ่มจัดการสถานะ และบอกว่าทำได้เฉพาะเจ้าของ", () => {
  for (const h of [plain(lib.statusHints(false)), plain(lib.statusHints())]) {
    assert.deepEqual(h, { offboard: lib.OFFBOARD_OWNER_ONLY, departed: lib.DEPARTED_HINT_NON_OWNER, blocked: lib.DEPARTED_BLOCKED_NON_OWNER });
    for (const t of Object.values(h)) {
      assert.doesNotMatch(t, /จัดการสถานะ/);
      assert.match(t, /เฉพาะเจ้าของระบบ/);
    }
  }
  assert.equal(lib.OFFBOARD_OWNER_ONLY, "การบันทึกออกจากงานทำได้เฉพาะเจ้าของระบบ เพราะต้องระงับการเข้าระบบด้วย");
  assert.match(lib.DEPARTED_BLOCKED_NON_OWNER, /เฉพาะเจ้าของระบบ เพราะต้องระงับการเข้าระบบด้วย$/);
  for (const orig of [undefined, "active", "probation", "intern", "freelance"]) {
    for (const to of ["inactive", "alumni", " Inactive"]) {
      for (const r of [plain(lib.formStatusPayload(orig, to)), plain(lib.formStatusPayload(orig, to, false))]) {
        assert.deepEqual(r, { ok: false, message: lib.DEPARTED_BLOCKED_NON_OWNER }, `${orig} → ${JSON.stringify(to)}`);
      }
    }
  }
});

test("R1 สิทธิ์ไม่เปลี่ยนผลบันทึก: เจ้าของกับไม่ใช่เจ้าของได้ payload เหมือนกันเมื่อค่าถูกต้อง", () => {
  const cases = [["active", "probation"], ["probation", "active"], ["intern", "intern"], [undefined, ""], ["alumni", "active"], ["inactive", "inactive"], ["active", "x"]];
  for (const [orig, to] of cases) {
    assert.deepEqual(plain(lib.formStatusPayload(orig, to, true)), plain(lib.formStatusPayload(orig, to, false)), `${orig} → ${to}`);
  }
});

test("R1 ฟอร์มและหน้า: ส่ง canManageStatus={ctx.isOwner} ตรงกับเงื่อนไขที่ปุ่มจัดการสถานะแสดง", () => {
  assert.match(DETAIL, /\{ctx\.isOwner && \(\s*<div[^>]*>\s*<EmployeeStatusActions/);
  assert.match(EDIT_PAGE, /<EmployeeForm[\s\S]*canManageStatus=\{ctx\.isOwner\}[\s\S]*\/>/);
  assert.match(NEW_PAGE, /<EmployeeForm[\s\S]*canManageStatus=\{ctx\.isOwner\}[\s\S]*\/>/);
  assert.match(FORM, /canManageStatus = false,/);
  assert.match(FORM, /const hints = statusHints\(canManageStatus\);/);
  assert.match(FORM, /formStatusPayload\(mode === "edit" \? e\.status : undefined, f\.status, canManageStatus\)/);
  assert.doesNotMatch(FORM, /\{(OFFBOARD_HINT|DEPARTED_HINT|DEPARTED_BLOCKED)\}/);
});

test("R5 ชื่อปุ่มในทุกข้อความตรงกับที่หน้าจอจัดการสถานะแสดงจริง", () => {
  const shown = new Set([...STATUS_UI.matchAll(/(?:\/>|>)\s*([^<>{}\n]+?)\s*(?=<\/)/g)].map((m) => m[1].trim()));
  for (const name of ["จัดการสถานะ", "บันทึกการออกจากงาน", "นำกลับเข้าทำงาน"]) assert.ok(shown.has(name), `หน้าจอไม่มี “${name}”`);
  for (const k of ALL_TEXT) {
    const t = lib[k];
    assert.equal(typeof t, "string", k);
    for (const m of t.matchAll(/“([^”]+)”/g)) {
      for (const part of m[1].split(" → ")) assert.ok(shown.has(part), `${k}: “${part}” ไม่ตรงชื่อบนหน้าจอ`);
    }
  }
  for (const k of ALL_TEXT) assert.doesNotMatch(lib[k], /จัดการสถานะ → ออกจากงาน/, k);
});
