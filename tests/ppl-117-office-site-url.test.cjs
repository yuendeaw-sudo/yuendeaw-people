// PPL-117 — หน้าออฟฟิศ + ลิงก์ล็อกอินพลาด + digestSite ใช้ siteUrl ตัวเดียวกับ #71 (PPL-116)
// Production / เครื่องตัวเอง (VERCEL_ENV=development หรือไม่มีค่า) ต้องได้ลิงก์เดิมทุกตัวอักษร · ข้อมูลปลอม · ไม่ใช้เน็ต
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { loadEmail } = require("./site-url-dep.cjs");

const PROD = "https://people.yuendeaw.com";
const BRANCH = "qa-branch-git-fix-example.vercel.app";
const DEPLOY = "qa-deploy-abc123.vercel.app";
const QA_SITE = "https://qa.example.test";

const tx = (f, jsx) => ts.transpileModule(fs.readFileSync(f, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } : {}) },
}).outputText;
function load(file, env, deps, jsx) {
  const exports = {};
  vm.runInNewContext(tx(file, jsx), {
    exports, URL, URLSearchParams, String, Number, Array, Map, Set, Object, JSON, Error, Date, Math, Promise,
    process: { env },
    require: (n) => { if (n in deps) return deps[n]; if (jsx && n.startsWith("react")) return require(n); throw Error("Unexpected dependency: " + n); },
  });
  return exports;
}

// ชุดค่าตั้งที่ "ไม่ใช่ Preview": development / ไม่มีค่า / ค่าว่าง / production
const NON_PREVIEW = [
  {}, { VERCEL_ENV: "" }, { VERCEL_ENV: "development" }, { VERCEL_ENV: "production" },
  { VERCEL_ENV: "development", VERCEL_URL: DEPLOY, VERCEL_BRANCH_URL: BRANCH },
  { VERCEL_URL: DEPLOY, VERCEL_BRANCH_URL: BRANCH },
  { VERCEL_ENV: "", VERCEL_URL: DEPLOY },
  { VERCEL_ENV: "production", VERCEL_URL: DEPLOY, VERCEL_BRANCH_URL: BRANCH },
];

test("siteUrl: development / ไม่มีค่า / ค่าว่าง ไม่ใช้ VERCEL_URL · ได้ค่าที่ตั้งไว้หรือโดเมนจริง", () => {
  for (const env of NON_PREVIEW) {
    const E = loadEmail(env);
    assert.equal(E.siteUrl(), PROD, JSON.stringify(env));
    assert.equal(E.siteUrl(undefined), PROD, JSON.stringify(env));
    assert.equal(E.siteUrl(""), PROD, JSON.stringify(env));
    assert.equal(E.siteUrl(QA_SITE), QA_SITE, JSON.stringify(env));
  }
});

const groups = load("lib/people-groups.ts", {}, {});
const intern = load("lib/intern.ts", {}, {});
const digest = (env) => load("lib/reminders.ts", env, {
  "@/lib/people-groups": groups, "@/lib/intern": intern, "@/lib/utils": { formatThaiDate: (d) => d }, "@/lib/email": loadEmail(env),
}).digestSite();

test("digestSite: development / ไม่มีค่า ใช้ NEXT_PUBLIC_SITE_URL (เหลือ origin) หรือโดเมนจริง เหมือนเดิม", () => {
  for (const base of NON_PREVIEW) {
    const k = JSON.stringify(base);
    assert.equal(digest(base), PROD, k);
    assert.equal(digest({ ...base, NEXT_PUBLIC_SITE_URL: "" }), PROD, k);
    assert.equal(digest({ ...base, NEXT_PUBLIC_SITE_URL: "   " }), PROD, k);
    assert.equal(digest({ ...base, NEXT_PUBLIC_SITE_URL: `${QA_SITE}/x?y=1` }), QA_SITE, k);
    assert.equal(digest({ ...base, NEXT_PUBLIC_SITE_URL: " https://qa.example.test:8443/ " }), "https://qa.example.test:8443", k);
    assert.equal(digest({ ...base, NEXT_PUBLIC_SITE_URL: "javascript:alert(1)" }), PROD, k);
  }
});

test("digestSite: Preview ชี้ Preview ผ่าน siteUrl · ค่า host แปลกไม่ถูกใส่ลิงก์", () => {
  assert.equal(digest({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH, VERCEL_URL: DEPLOY, NEXT_PUBLIC_SITE_URL: PROD }), `https://${BRANCH}`);
  assert.equal(digest({ VERCEL_ENV: "preview", VERCEL_URL: DEPLOY }), `https://${DEPLOY}`);
  assert.equal(digest({ VERCEL_ENV: "preview", VERCEL_URL: "x\"><img src=x>" }), PROD);
  assert.equal(digest({ VERCEL_ENV: "preview" }), PROD);
});

test("digestSite ไม่คำนวณ Preview เอง เรียก siteUrl", () => {
  const src = fs.readFileSync("lib/reminders.ts", "utf8");
  assert.match(src, /import \{ siteUrl \} from "@\/lib\/email";/);
  assert.match(src, /siteUrl\(env\?\.NEXT_PUBLIC_SITE_URL\)/);
  assert.ok(!src.includes("VERCEL_BRANCH_URL"));
});

// ---- ลิงก์ล็อกอินพลาด (app/auth/office/callback/route.ts) ----
function callbackLocation(env) {
  const fakeResponse = (url) => ({ location: String(url), cookies: { set() {} }, headers: { set() {} } });
  const route = load("app/auth/office/callback/route.ts", env, {
    "next/headers": { cookies: async () => ({ get: () => undefined }) },
    "next/server": { NextResponse: { redirect: fakeResponse } },
    "@/lib/office-client": { officeConfig: () => { throw Error("no office config in QA"); }, cookieOptions: {}, FLOW_COOKIE: "f", SESSION_COOKIE: "s" },
    "@/lib/office-crypto": { seal: () => "", unseal: () => null },
    "@/lib/office-employee": { employeeForToken: async () => null },
    "@/lib/office-policy": { localReturnPath: () => "/office" },
    "@/lib/email": loadEmail(env),
  });
  return route.GET({ url: "https://www.yuendeaw.com/auth/office/callback?code=synthetic&state=synthetic" });
}

test("ล็อกอินพลาด: Production / development / ไม่มีค่า ส่งกลับลิงก์เดิมทุกตัวอักษร · Preview ส่งกลับ Preview", async () => {
  for (const env of NON_PREVIEW) {
    for (const extra of [{}, { NEXT_PUBLIC_SITE_URL: QA_SITE }]) {
      assert.equal((await callbackLocation({ ...env, ...extra })).location, `${PROD}/login?error=employee`, JSON.stringify(env));
    }
  }
  assert.equal((await callbackLocation({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH, VERCEL_URL: DEPLOY })).location, `https://${BRANCH}/login?error=employee`);
  assert.equal((await callbackLocation({ VERCEL_ENV: "preview", VERCEL_URL: "bad host/x" })).location, `${PROD}/login?error=employee`);
});

// ---- หน้าออฟฟิศ (app/office/page.tsx) ----
async function officeHtml(env, { host = "office.example.test", staff = false } = {}) {
  const page = load("app/office/page.tsx", env, {
    "next/image": ({ alt, src }) => React.createElement("img", { alt, src }),
    "next/link": ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children),
    "lucide-react": new Proxy({}, { get: () => () => null }),
    "@/lib/supabase/server": { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: staff ? { id: "u-qa" } : null } }) } }) },
    "@/lib/office-client": { getOfficeIdentity: async () => null },
    "@/lib/office-employee": { employeeForUser: async () => (staff ? { userId: "u-qa", employeeId: "e-qa", name: "QA", email: "qa@example.invalid", isOwner: false } : null) },
    "next/headers": { headers: async () => new Map([["host", host]]) },
    "./portal.module.css": new Proxy({}, { get: (_, p) => String(p) }),
    "@/lib/email": loadEmail(env),
  }, true);
  return renderToStaticMarkup(await page.default());
}
const peopleHrefs = (html) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&")).filter((h) => /people\.yuendeaw\.com|vercel\.app/.test(h)).sort();

test("หน้าออฟฟิศ: Production / development / ไม่มีค่า ลิงก์ People เหมือนเดิมทุกตัวอักษร", async () => {
  for (const env of NON_PREVIEW) {
    const guest = await officeHtml({ ...env, NEXT_PUBLIC_SITE_URL: QA_SITE });
    assert.deepEqual(JSON.parse(JSON.stringify(peopleHrefs(guest))), [`${PROD}/apply/team`, `${PROD}/internship`, `${PROD}/login?next=%2Foffice`], JSON.stringify(env));
    const staff = await officeHtml(env, { host: "www.yuendeaw.com", staff: true });
    assert.deepEqual(JSON.parse(JSON.stringify(peopleHrefs(staff))), [`${PROD}/apply/team`, `${PROD}/dashboard`, `${PROD}/internship`], JSON.stringify(env));
  }
});

test("หน้าออฟฟิศบน Preview: ลิงก์ People ชี้ Preview ของสาขา ไม่มีลิงก์เว็บจริง", async () => {
  const env = { VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH, VERCEL_URL: DEPLOY, NEXT_PUBLIC_SITE_URL: PROD };
  const guest = await officeHtml(env);
  assert.deepEqual(JSON.parse(JSON.stringify(peopleHrefs(guest))), [`https://${BRANCH}/apply/team`, `https://${BRANCH}/internship`, `https://${BRANCH}/login?next=%2Foffice`]);
  const staff = await officeHtml(env, { staff: true });
  assert.ok(staff.includes(`href="https://${BRANCH}/dashboard"`));
  assert.ok(!/href="https:\/\/people\.yuendeaw\.com/.test(guest + staff));
});

test("ไม่เหลือลิงก์ People แบบพิมพ์ตรงในหน้าออฟฟิศและลิงก์ล็อกอินพลาด", () => {
  for (const f of ["app/office/page.tsx", "app/auth/office/callback/route.ts"]) {
    const s = fs.readFileSync(f, "utf8");
    assert.ok(!s.includes("https://people.yuendeaw.com"), f);
    assert.match(s, /import \{ siteUrl \} from "@\/lib\/email";/, f);
  }
});

// ---- PPL-117 ข้อเสนอ SNOW seq 1546: ข้อความโดเมนบนการ์ด People ตรงกับลิงก์ ----
const cardDomain = (html) => {
  const i = html.indexOf("/dashboard\"");
  assert.ok(i > 0, "ไม่มีการ์ด People");
  const m = html.slice(i).match(/>((?:[a-z0-9-]+\.)+[a-z0-9-]+)</i);
  return m && m[1];
};

test("การ์ด People: Production / development / ไม่มีค่า แสดง people.yuendeaw.com เหมือนเดิม", async () => {
  for (const env of NON_PREVIEW) {
    for (const extra of [{}, { NEXT_PUBLIC_SITE_URL: QA_SITE }]) {
      const staff = await officeHtml({ ...env, ...extra }, { host: "www.yuendeaw.com", staff: true });
      assert.equal(cardDomain(staff), "people.yuendeaw.com", JSON.stringify(env));
    }
  }
});

test("การ์ด People บน Preview: ข้อความโดเมนเป็น host ของ Preview ตรงกับลิงก์ · host แปลกกลับเป็นโดเมนจริง", async () => {
  const s1 = await officeHtml({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: BRANCH, VERCEL_URL: DEPLOY }, { staff: true });
  assert.equal(cardDomain(s1), BRANCH);
  assert.ok(s1.includes(`href="https://${BRANCH}/dashboard"`));
  assert.ok(!s1.includes(">people.yuendeaw.com<"));
  const s2 = await officeHtml({ VERCEL_ENV: "preview", VERCEL_URL: DEPLOY }, { staff: true });
  assert.equal(cardDomain(s2), DEPLOY);
  const s3 = await officeHtml({ VERCEL_ENV: "preview", VERCEL_URL: "bad host/x" }, { staff: true });
  assert.equal(cardDomain(s3), "people.yuendeaw.com");
  assert.ok(s3.includes(`href="${PROD}/dashboard"`));
});

test("การ์ด People: โค้ดใช้ host จาก siteUrl() ไม่พิมพ์โดเมนตรงใน domain", () => {
  const s = fs.readFileSync("app/office/page.tsx", "utf8");
  assert.match(s, /href: `\$\{PEOPLE\}\/dashboard`, domain: PEOPLE_HOST,/);
  assert.match(s, /new URL\(PEOPLE\)\.host/);
  assert.doesNotMatch(s, /domain: "people\.yuendeaw\.com"/);
});
