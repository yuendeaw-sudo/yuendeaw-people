// PPL-116 — ลิงก์บน Vercel Preview ต้องชี้ Preview ของสาขานั้นเอง ไม่ชี้เว็บจริง
// Production และเครื่องตัวเองต้องเหมือนเดิมทุกตัวอักษร · ข้อมูลปลอมทั้งหมด · ไม่ใช้เน็ต
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const tx = (f) => ts.transpileModule(fs.readFileSync(f, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function load(file, env, deps = {}) {
  const exports = {};
  vm.runInNewContext(tx(file), {
    exports, URL, String, Number, Array, Map, Set, Object, JSON, Error, Date, Math, Promise,
    process: { env },
    require: (n) => { if (n in deps) return deps[n]; throw Error("Unexpected dependency: " + n); },
  });
  return exports;
}
const PROD = "https://people.yuendeaw.com";
const BRANCH = "qa-branch-git-fix-example.vercel.app";
const DEPLOY = "qa-deploy-abc123.vercel.app";

test("siteUrl: Production / เครื่องตัวเอง เหมือนเดิม", () => {
  const E = (env) => load("lib/email.ts", env);
  assert.equal(E({}).siteUrl(undefined), PROD);
  assert.equal(E({}).siteUrl("https://qa.example.test"), "https://qa.example.test");
  assert.equal(E({ VERCEL_ENV: "production", VERCEL_URL: DEPLOY }).siteUrl(PROD), PROD);
  assert.equal(E({ VERCEL_ENV: "development", VERCEL_URL: DEPLOY }).siteUrl(undefined), PROD);
});

test("siteUrl: Preview ใช้ลิงก์สาขาก่อน แล้วลิงก์ deploy แม้ตั้งค่าโดเมนจริงไว้", () => {
  const E = (env) => load("lib/email.ts", env);
  assert.equal(E({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH, VERCEL_URL: DEPLOY }).siteUrl(PROD), `https://${BRANCH}`);
  assert.equal(E({ VERCEL_ENV: "preview", VERCEL_URL: DEPLOY }).siteUrl(PROD), `https://${DEPLOY}`);
  // ค่าแปลก → ไม่เอามาใส่ลิงก์ ใช้ค่าเดิม
  assert.equal(E({ VERCEL_ENV: "preview", VERCEL_URL: "x\"><img src=x>" }).siteUrl(undefined), PROD);
  assert.equal(E({ VERCEL_ENV: "preview" }).siteUrl(undefined), PROD);
});

test("emailShell บน Preview ใช้โลโก้และลิงก์ของ Preview", () => {
  const E = load("lib/email.ts", { VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH });
  const html = E.emailShell("<p>QA</p>");
  assert.ok(html.includes(`https://${BRANCH}/brand/logo.png`));
  assert.ok(!html.includes(`href="${PROD}"`));
});

test("digestSite (อีเมลสรุปเช้า) บน Preview ชี้ Preview · Production เหมือนเดิม", () => {
  const groups = load("lib/people-groups.ts", {});
  const intern = load("lib/intern.ts", {});
  const deps = { "@/lib/people-groups": groups, "@/lib/intern": intern, "@/lib/utils": { formatThaiDate: (d) => d } };
  const R = (env) => load("lib/reminders.ts", env, { ...deps, "@/lib/email": load("lib/email.ts", env) });
  assert.equal(R({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH }).digestSite(), `https://${BRANCH}`);
  assert.equal(R({ VERCEL_ENV: "production", VERCEL_URL: DEPLOY }).digestSite(), PROD);
  assert.equal(R({ VERCEL_ENV: "preview", VERCEL_URL: "bad host/x" }).digestSite(), PROD);
});

test("ทุกจุดที่สร้างลิงก์เว็บใช้ siteUrl ไม่อ่านโดเมนตรง ๆ", () => {
  for (const f of [
    "app/layout.tsx", "app/api/invite/route.ts", "app/api/applications/[id]/route.ts",
    "app/api/applications/[id]/homework/route.ts", "app/api/applications/submit/route.ts",
  ]) {
    const s = fs.readFileSync(f, "utf8");
    assert.ok(s.includes("siteUrl(process.env."), f);
    assert.ok(!/process\.env\.NEXT_PUBLIC_(SITE|APP)_URL\s*\|\|/.test(s), f);
  }
});
