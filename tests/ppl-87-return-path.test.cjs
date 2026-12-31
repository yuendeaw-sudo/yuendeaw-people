// PPL-87 — ลิงก์พากลับหลังล็อกอินต้องอยู่ในโดเมนเราเสมอ แม้ path จะยุบ dot segment จนขึ้นต้นด้วย "//"
// รันโค้ดจริงของ lib/office-policy.ts · ไม่มี network
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const read = (f) => fs.readFileSync(f, "utf8");
const exports_ = {};
vm.runInNewContext(
  ts.transpileModule(read("lib/office-policy.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: exports_, URL, Set, Object, String }
);
const { localReturnPath } = exports_;
const ORIGIN = "https://people.yuendeaw.com";
// ปลายทางจริงที่ redirect จะพาไป (เหมือน NextResponse.redirect(new URL(path, origin)))
const landsOn = (p) => new URL(p, ORIGIN).origin;

const COLLAPSING = [
  "/a/..//evil.example",
  "/./%2e%2e//evil.example",
  "/%2e%2e//evil.example",
  "/%2E%2E//evil.example",
  "/a/b/../..//evil.example/x?y=1",
  "/a/%2e%2e//evil.example",
  "/a/.%2e//evil.example",
  "/a/../\\evil.example",
];

test("path ที่ยุบแล้วขึ้นต้น // หรือ /\\ ได้ค่า fallback เสมอ", () => {
  for (const p of COLLAPSING) {
    assert.equal(localReturnPath(p), "/office", p);
    assert.equal(localReturnPath(p, "/dashboard"), "/dashboard", p);
  }
});

test("ทุกผลลัพธ์ (รวมเคสแปลก) พาไปโดเมนเราเท่านั้น และไม่ขึ้นต้น // หรือ /\\", () => {
  const odd = [...COLLAPSING, "//evil.example", "/\\evil.example", "https://evil.example", "/%5c%5cevil.example", "/%2F%2Fevil.example",
    "/..", "/../..//evil.example", "/a/./b/../../../evil.example", "/ok?next=//evil.example", "/ok#//evil.example", "/@evil.example", "/a/..%2f/evil.example"];
  for (const p of odd) {
    const out = localReturnPath(p, "/dashboard");
    assert.equal(landsOn(out), ORIGIN, `${p} -> ${out}`);
    assert.ok(!/^\/[/\\]/.test(out), `${p} -> ${out}`);
    assert.ok(out.startsWith("/"), `${p} -> ${out}`);
  }
});

test("เคสเดิมที่ถูกปฏิเสธอยู่แล้วยังถูกปฏิเสธ", () => {
  // PPL-94: ใช้ fallback ที่ไม่ใช่ค่าตั้งต้นและไม่ใช่ path ที่อยู่ในค่าทดสอบ ถ้าโค้ดไปตัดช่องว่างหรือปล่อยค่าผ่าน
  // (เช่น " /office" กลายเป็น "/office") เทสต์จะเห็นทันที แทนที่จะบังเอิญได้ "/office" ตรงกับค่าตั้งต้น
  const FALLBACK = "/ppl94-fallback";
  for (const p of [null, "", "office", "https://evil.example", "//evil.example", "/\\evil.example", " /office", "/\noffice", "/off ice"]) {
    assert.equal(localReturnPath(p, FALLBACK), FALLBACK, String(p));
    assert.equal(localReturnPath(p), "/office", String(p));
  }
});

test("path ปกติยังผ่านครบ ทั้ง query และ hash", () => {
  assert.equal(localReturnPath("/office"), "/office");
  assert.equal(localReturnPath("/people/x?tab=intern#f"), "/people/x?tab=intern#f");
  assert.equal(localReturnPath("/people/a1?eval=2026-07-02&round=25&from=email", "/dashboard"), "/people/a1?eval=2026-07-02&round=25&from=email");
  assert.equal(localReturnPath("/oauth/consent?authorization_id=synthetic"), "/oauth/consent?authorization_id=synthetic");
  assert.equal(localReturnPath("/a/../dashboard"), "/dashboard", "dot segment ปกติยังยุบเป็น path ในโดเมน");
  assert.equal(localReturnPath("/dashboard?next=%2F%2Fx"), "/dashboard?next=%2F%2Fx", "// ใน query ไม่ใช่ปลายทาง");
});

test("ทุกจุด redirect หลังล็อกอินใช้ localReturnPath ตัวเดียวกัน", () => {
  // ปลายทางตั้งต้นขึ้นกับโดเมน (work.yuendeaw.com → "/", ที่อื่น → "/dashboard") ดู tests/work-site.test.cjs
  assert.match(read("app/login/page.tsx"), /localReturnPath\(params\.get\("next"\), defaultReturnPath\(window\.location\.host\)\)/);
  assert.match(read("app/auth/callback/route.ts"), /const next = localReturnPath\(searchParams\.get\("next"\), defaultReturnPath\(request\.headers\.get\("host"\)\)\);/);
  assert.match(read("app/auth/employee-check/route.ts"), /NextResponse\.redirect\(new URL\(localReturnPath\(url\.searchParams\.get\("next"\)\), url\.origin\)\)/);
  assert.match(read("app/auth/office/start/route.ts"), /next: localReturnPath\(incoming\.searchParams\.get\("next"\)/);
  assert.match(read("app/auth/office/callback/route.ts"), /NextResponse\.redirect\(new URL\(localReturnPath\(flow\.next\), config\.origin\)\)/);
});
