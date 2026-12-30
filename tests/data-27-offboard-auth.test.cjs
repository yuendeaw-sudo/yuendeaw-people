// DATA-27 — ปุ่ม "ออกจากงาน" ปิดบัญชี (is_active=false) + ระงับ Auth · "นำกลับเข้าทำงาน" เปิดคืน
// รัน route และ lib/account-access.ts จริง (transpile) · ฐานข้อมูลและ Auth เป็นตัวจำลองทั้งหมด
// รหัสทุกตัวเป็นค่าปลอม · ไม่ใช้เครือข่ายจริง
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const tx = (src) => ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const ROUTE_JS = tx(fs.readFileSync("app/api/employee/status/route.ts", "utf8"));
const ACCESS_JS = tx(fs.readFileSync("lib/account-access.ts", "utf8"));

const OWNER_CTX = { userId: "qa-owner-user", email: "qa-owner@example.test", isOwner: true, employeeId: null, perms: new Set() };
const EMP_ID = "qa-emp-27";
const USER_ID = "qa-user-27";

function fakeAdmin({ emp = { user_id: USER_ID }, appUser = { is_owner: false }, banError = null, flagError = null, empUpdateError = null, empReadError = null, auReadError = null } = {}) {
  const ops = [];
  const state = { banned: false, is_active: true, status: "active" };
  const admin = {
    ops,
    state,
    auth: {
      admin: {
        updateUserById: async (id, attrs) => {
          ops.push(["ban", id, attrs.ban_duration]);
          const err = typeof banError === "function" ? banError() : banError;
          if (err) return { data: null, error: err };
          state.banned = attrs.ban_duration !== "none";
          return { data: { user: { id } }, error: null };
        },
      },
    },
    from(table) {
      return {
        select(cols) {
          return {
            eq(col, val) {
              return {
                maybeSingle: async () => {
                  ops.push(["select", table, cols, val]);
                  if (table === "employees") return empReadError ? { data: null, error: empReadError } : { data: emp && { ...emp, status: state.status }, error: null };
                  if (table === "app_users") return auReadError ? { data: null, error: auReadError } : { data: appUser, error: null };
                  if (table === "employment_types") return { data: { id: "qa-et-" + val, name: "QA " + val }, error: null };
                  return { data: null, error: null };
                },
              };
            },
          };
        },
        update(patch) {
          return {
            eq: async (col, val) => {
              ops.push(["update", table, patch, val]);
              if (table === "app_users") {
                if (flagError) return { error: flagError };
                state.is_active = patch.is_active;
              }
              if (table === "employees") {
                const err = typeof empUpdateError === "function" ? empUpdateError() : empUpdateError;
                if (err) return { error: err };
                state.status = patch.status;
              }
              return { error: null };
            },
          };
        },
        insert: async (row) => {
          ops.push(["insert", table, row]);
          return { error: null };
        },
      };
    },
  };
  return admin;
}

function loadRoute(admin, ctx = OWNER_CTX) {
  const access = {};
  vm.runInNewContext(ACCESS_JS, { exports: access, require: (n) => { throw Error("Unexpected dependency: " + n); } });
  const deps = {
    "@/lib/auth": { getAccessContext: async () => ctx },
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/utils": { todayBangkok: () => "2026-12-30" },
    "@/lib/account-access": access,
  };
  const exports = {};
  vm.runInNewContext(ROUTE_JS, {
    exports, Response, Request, JSON, String, Object, Promise,
    require: (n) => { if (!(n in deps)) throw Error("Unexpected dependency: " + n); return deps[n]; },
  });
  return (body) => exports.POST(new Request("http://localhost/api/employee/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ employeeId: EMP_ID, ...body }) }));
}

const offboard = { action: "offboard", reason: "resigned" };
const reactivate = { action: "reactivate" };
const bans = (a) => a.ops.filter((o) => o[0] === "ban");
const updates = (a, t) => a.ops.filter((o) => o[0] === "update" && o[1] === t);
const audits = (a) => a.ops.filter((o) => o[0] === "insert" && o[1] === "audit_logs").map((o) => o[2]);

test("offboard: ระงับ Auth + is_active=false + status alumni", async () => {
  const a = fakeAdmin();
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 200);
  assert.deepEqual(bans(a), [["ban", USER_ID, "876000h"]]);
  assert.deepEqual(updates(a, "app_users").map((o) => JSON.stringify(o[2])), ['{"is_active":false}']);
  assert.equal(a.state.status, "alumni");
  assert.equal(a.state.is_active, false);
  assert.equal(a.state.banned, true);
  assert.equal(audits(a).at(-1).meta.account, "locked");
});

test("offboard: ระงับ Auth ก่อน แล้วจึงเปลี่ยนสถานะพนักงาน", async () => {
  const a = fakeAdmin();
  await loadRoute(a)(offboard);
  const iBan = a.ops.findIndex((o) => o[0] === "ban");
  const iFlag = a.ops.findIndex((o) => o[0] === "update" && o[1] === "app_users");
  const iEmp = a.ops.findIndex((o) => o[0] === "update" && o[1] === "employees");
  assert.ok(iBan < iFlag && iFlag < iEmp, JSON.stringify(a.ops));
});

test("reactivate: ยกเลิกระงับ + is_active=true + status active", async () => {
  const a = fakeAdmin();
  const post = loadRoute(a);
  await post(offboard);
  const res = await post(reactivate);
  assert.equal(res.status, 200);
  assert.deepEqual(bans(a).at(-1), ["ban", USER_ID, "none"]);
  assert.equal(a.state.banned, false);
  assert.equal(a.state.is_active, true);
  assert.equal(a.state.status, "active");
  assert.equal(audits(a).at(-1).meta.account, "unlocked");
});

test("ทำซ้ำได้ไม่พัง: offboard 2 ครั้ง / reactivate 2 ครั้ง ตอบ 200 และค่าเดิม", async () => {
  const a = fakeAdmin();
  const post = loadRoute(a);
  for (const b of [offboard, offboard]) assert.equal((await post(b)).status, 200);
  assert.equal(a.state.banned, true);
  assert.equal(a.state.is_active, false);
  for (const b of [reactivate, reactivate]) assert.equal((await post(b)).status, 200);
  assert.equal(a.state.banned, false);
  assert.equal(a.state.is_active, true);
});

test("ระงับ Auth ไม่สำเร็จ → ตอบ error ภาษาไทย ไม่บันทึกการออก ไม่ปิด is_active", async () => {
  const a = fakeAdmin({ banError: { status: 500, message: "upstream down" } });
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.match(text, /ระงับการเข้าระบบไม่สำเร็จ/);
  assert.doesNotMatch(text, /upstream|qa-|@/);
  assert.equal(updates(a, "employees").length, 0);
  assert.equal(updates(a, "app_users").length, 0);
  assert.equal(a.state.status, "active");
  assert.equal(audits(a).at(-1).action, "offboard_access_failed");
  assert.deepEqual(Object.keys(audits(a).at(-1).meta).sort(), ["step", "title"]);
});

test("กดซ้ำหลังพลาด → สำเร็จ", async () => {
  let n = 0;
  const a = fakeAdmin({ banError: () => (n++ === 0 ? { status: 500, message: "x" } : null) });
  const post = loadRoute(a);
  assert.equal((await post(offboard)).status, 502);
  assert.equal((await post(offboard)).status, 200);
  assert.equal(a.state.status, "alumni");
  assert.equal(a.state.banned, true);
});

test("ปิด is_active ไม่สำเร็จ → ตอบ error ไม่บันทึกการออก", async () => {
  const a = fakeAdmin({ flagError: { message: "db" } });
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 500);
  assert.match(await res.text(), /ปิดบัญชีในระบบไม่สำเร็จ/);
  assert.equal(updates(a, "employees").length, 0);
});

test("ยกเลิกระงับไม่สำเร็จ → ตอบ error ไม่คืนสถานะ", async () => {
  const a = fakeAdmin({ banError: { status: 500, message: "x" } });
  a.state.status = "alumni";
  const res = await loadRoute(a)(reactivate);
  assert.equal(res.status, 502);
  assert.match(await res.text(), /ยกเลิกการระงับการเข้าระบบไม่สำเร็จ/);
  assert.equal(updates(a, "employees").length, 0);
  assert.equal(a.state.status, "alumni");
});

test("พนักงานไม่เคยเข้าระบบ (user_id ว่าง) → ออกจากงานได้ ไม่เรียก Auth", async () => {
  const a = fakeAdmin({ emp: { user_id: null } });
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 200);
  assert.equal(bans(a).length, 0);
  assert.equal(updates(a, "app_users").length, 0);
  assert.equal(a.state.status, "alumni");
  assert.equal(audits(a).at(-1).meta.account, "no_account");
});

test("ผู้ใช้ Auth ไม่มีแล้ว (404) → ถือว่าไม่มีบัญชี ปิด is_active และออกจากงานได้", async () => {
  const a = fakeAdmin({ banError: { status: 404, code: "user_not_found", message: "User not found" } });
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 200);
  assert.equal(a.state.is_active, false);
  assert.equal(a.state.status, "alumni");
  assert.equal(audits(a).at(-1).meta.account, "no_account");
});

test("บัญชีเจ้าของระบบ → ไม่ระงับ ไม่บันทึกการออก", async () => {
  const a = fakeAdmin({ appUser: { is_owner: true } });
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 400);
  assert.match(await res.text(), /เจ้าของระบบ/);
  assert.equal(bans(a).length, 0);
  assert.equal(updates(a, "employees").length, 0);
});

test("ปิดบัญชีตัวเองไม่ได้", async () => {
  const a = fakeAdmin({ emp: { user_id: OWNER_CTX.userId } });
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 400);
  assert.equal(bans(a).length, 0);
});

test("ไม่ลบข้อมูล: ไม่มีการเรียก delete / deleteUser", async () => {
  const src = fs.readFileSync("lib/account-access.ts", "utf8") + fs.readFileSync("app/api/employee/status/route.ts", "utf8");
  assert.doesNotMatch(src, /\.delete\(|deleteUser/);
});

test("ไม่ใช่เจ้าของ → 403 ไม่แตะ Auth", async () => {
  const a = fakeAdmin();
  const res = await loadRoute(a, { ...OWNER_CTX, isOwner: false })(offboard);
  assert.equal(res.status, 403);
  assert.equal(a.ops.length, 0);
});

test("เหตุผลไม่ถูกต้อง → 400 ก่อนแตะ Auth", async () => {
  const a = fakeAdmin();
  const res = await loadRoute(a)({ action: "offboard", reason: "nope" });
  assert.equal(res.status, 400);
  assert.equal(bans(a).length, 0);
});

test("UI: error จาก route โผล่ในหน้าต่างหลัก (ปิดหน้าต่างยืนยัน) และเน็ตหลุดไม่เงียบ", () => {
  const ui = fs.readFileSync("components/people/EmployeeStatusActions.tsx", "utf8");
  const call = ui.slice(ui.indexOf("async function call"), ui.indexOf("const convert"));
  assert.match(call, /if \(!r\.ok\) \{[\s\S]*setErr\([\s\S]*setConfirm\(null\)[\s\S]*return;/);
  assert.match(call, /catch \{[\s\S]*setErr\(/);
  assert.match(ui, /ระงับการเข้าระบบของคนนี้ทันที/);
});

// ---- รอบแก้ตามผลตรวจ SNOW (seq 1478) ----

test("offboard: ระงับแล้วแต่อัปเดต employees ล้ม → ภาษาไทย + audit offboard_failed · กดซ้ำ 200 และเป็น alumni", async () => {
  let n = 0;
  const a = fakeAdmin({ empUpdateError: () => (n++ === 0 ? { message: "raw db error in english" } : null) });
  const post = loadRoute(a);
  const r1 = await post(offboard);
  assert.equal(r1.status, 500);
  const t1 = await r1.text();
  assert.equal(t1, "ระงับการเข้าระบบแล้ว แต่ยังบันทึกการออกไม่สำเร็จ กดซ้ำอีกครั้ง");
  assert.doesNotMatch(t1, /raw db error/);
  const fail = audits(a).at(-1);
  assert.equal(fail.action, "offboard_failed");
  assert.equal(fail.meta.step, "employees");
  assert.equal(a.state.banned, true);
  assert.equal(a.state.status, "active");
  const r2 = await post(offboard);
  assert.equal(r2.status, 200);
  assert.equal(a.state.status, "alumni");
  assert.equal(a.state.banned, true);
  assert.equal(a.state.is_active, false);
  assert.equal(audits(a).at(-1).action, "offboard");
});

test("reactivate: ยกเลิกระงับแล้วแต่อัปเดต employees ล้ม → ภาษาไทย + audit reactivate_failed · กดซ้ำ 200 และเป็น active", async () => {
  let n = 0;
  const a = fakeAdmin({ empUpdateError: () => (n++ === 1 ? { message: "raw db error in english" } : null) });
  const post = loadRoute(a);
  assert.equal((await post(offboard)).status, 200);
  const r1 = await post(reactivate);
  assert.equal(r1.status, 500);
  assert.equal(await r1.text(), "เปิดการเข้าระบบแล้ว แต่ยังคืนสถานะไม่สำเร็จ กดซ้ำอีกครั้ง");
  const fail = audits(a).at(-1);
  assert.equal(fail.action, "reactivate_failed");
  assert.equal(fail.meta.step, "employees");
  assert.equal(a.state.status, "alumni");
  const r2 = await post(reactivate);
  assert.equal(r2.status, 200);
  assert.equal(a.state.status, "active");
  assert.equal(a.state.banned, false);
  assert.equal(a.state.is_active, true);
  assert.equal(audits(a).at(-1).action, "reactivate");
});

test("อ่าน employees ล้ม → 500 ภาษาไทย ไม่ระงับ ไม่เปลี่ยนอะไร", async () => {
  for (const body of [offboard, reactivate]) {
    const a = fakeAdmin({ empReadError: { message: "read fail" } });
    const res = await loadRoute(a)(body);
    assert.equal(res.status, 500);
    assert.equal(await res.text(), "อ่านข้อมูลพนักงานไม่สำเร็จ ลองใหม่อีกครั้ง");
    assert.equal(bans(a).length, 0);
    assert.equal(updates(a, "app_users").length + updates(a, "employees").length, 0);
  }
});

test("อ่าน app_users ล้ม (ตอนออกจากงาน) → 500 ภาษาไทย ไม่ระงับ ไม่เปลี่ยนอะไร", async () => {
  const a = fakeAdmin({ auReadError: { message: "read fail" } });
  const res = await loadRoute(a)(offboard);
  assert.equal(res.status, 500);
  assert.equal(await res.text(), "อ่านข้อมูลบัญชีไม่สำเร็จ ลองใหม่อีกครั้ง");
  assert.equal(bans(a).length, 0);
  assert.equal(updates(a, "app_users").length + updates(a, "employees").length, 0);
});

test("reactivate ไม่ติดเงื่อนไขเจ้าของระบบ", async () => {
  const a = fakeAdmin({ appUser: { is_owner: true } });
  a.state.status = "alumni";
  const res = await loadRoute(a)(reactivate);
  assert.equal(res.status, 200);
  assert.deepEqual(bans(a), [["ban", USER_ID, "none"]]);
  assert.equal(a.state.status, "active");
});

test("reactivate ไม่ติดเงื่อนไขบัญชีตัวเอง", async () => {
  const a = fakeAdmin({ emp: { user_id: OWNER_CTX.userId } });
  a.state.status = "alumni";
  const res = await loadRoute(a)(reactivate);
  assert.equal(res.status, 200);
  assert.deepEqual(bans(a), [["ban", OWNER_CTX.userId, "none"]]);
  assert.equal(a.state.status, "active");
});

test("convert: คนที่เป็น alumni/inactive → 400 ไม่เปลี่ยนสถานะ", async () => {
  for (const st of ["alumni", "inactive"]) {
    const a = fakeAdmin();
    a.state.status = st;
    const res = await loadRoute(a)({ action: "convert", toKey: "full_time" });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /นำกลับเข้าทำงาน/);
    assert.equal(updates(a, "employees").length, 0);
    assert.equal(a.state.status, st);
  }
});

test("convert: คนที่ยังทำงานอยู่ (intern) → 200 ตามเดิม", async () => {
  const a = fakeAdmin();
  a.state.status = "intern";
  const res = await loadRoute(a)({ action: "convert", toKey: "full_time" });
  assert.equal(res.status, 200);
  assert.equal(a.state.status, "active");
  assert.equal(bans(a).length, 0);
});

test("convert: อ่าน employees ล้ม → 500 ภาษาไทย ไม่เปลี่ยนรูปแบบการจ้าง ไม่บันทึก audit ไม่แตะ Auth", async () => {
  for (const toKey of ["full_time", "freelance", "intern"]) {
    const a = fakeAdmin({ empReadError: { message: "read fail" } });
    a.state.status = "intern";
    const res = await loadRoute(a)({ action: "convert", toKey });
    assert.equal(res.status, 500);
    assert.equal(await res.text(), "อ่านข้อมูลพนักงานไม่สำเร็จ ลองใหม่อีกครั้ง");
    assert.equal(updates(a, "employees").length, 0);
    assert.equal(updates(a, "app_users").length, 0);
    assert.equal(audits(a).length, 0);
    assert.equal(bans(a).length, 0);
    assert.equal(a.state.status, "intern");
  }
});

test("convert: ไม่พบพนักงาน → 404 ภาษาไทย (เดิมตอบ 200 ทั้งที่ไม่มีแถวให้แก้) ไม่เปลี่ยน ไม่บันทึก audit", async () => {
  for (const toKey of ["full_time", "freelance", "intern"]) {
    const a = fakeAdmin({ emp: null });
    const res = await loadRoute(a)({ action: "convert", toKey });
    assert.equal(res.status, 404);
    assert.equal(await res.text(), "ไม่พบพนักงานคนนี้");
    assert.equal(updates(a, "employees").length, 0);
    assert.equal(audits(a).length, 0);
    assert.equal(bans(a).length, 0);
  }
});

test("convert: ตรวจรูปแบบการจ้างก่อนอ่านพนักงาน · toKey ผิด → 400 ไม่อ่าน employees", async () => {
  const a = fakeAdmin({ empReadError: { message: "read fail" } });
  const res = await loadRoute(a)({ action: "convert", toKey: "owner" });
  assert.equal(res.status, 400);
  assert.equal(await res.text(), "ประเภทไม่ถูกต้อง");
  assert.equal(a.ops.filter((o) => o[0] === "select" && o[1] === "employees").length, 0);
  assert.equal(updates(a, "employees").length, 0);
});

test("UI: ลงวันสุดท้ายล่วงหน้า → หน้าต่างยืนยันบอกว่าระงับตั้งแต่วันนี้", () => {
  const ui = fs.readFileSync("components/people/EmployeeStatusActions.tsx", "utf8");
  assert.match(ui, /timeZone: "Asia\/Bangkok"/);
  assert.match(ui, /endDate > todayTH[\s\S]*เข้าระบบไม่ได้ตั้งแต่วันนี้ ไม่ใช่วันที่ \$\{endDate\}/);
});
