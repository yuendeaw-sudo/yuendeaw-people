// PPL-97 — เก็บตกอีเมลสรุปเช้า "ภารกิจเช้านี้" (RAINBOW PPL-86 + SNOW PPL-85)
// รันโค้ดจริงของ lib/reminders.ts และ lib/reminder-focus.ts · ข้อมูลปลอมทั้งหมด · ไม่ส่งอีเมล ไม่ใช้เน็ต
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const noFetch = () => { throw Error("network is not allowed in tests"); };
function load(file, deps = {}, extra = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (n) => { if (n in deps) return deps[n]; throw Error("Unexpected dependency: " + n); },
    Date, Math, Number, Array, Set, Map, Promise, Object, String, JSON, Error, URL, fetch: noFetch,
    console: { error: () => {}, log: () => {}, warn: () => {}, info: () => {} },
    ...extra,
  });
  return exports;
}
const groups = load("lib/people-groups.ts");
const intern = load("lib/intern.ts");
const deps = { "@/lib/people-groups": groups, "@/lib/intern": intern, "@/lib/utils": { formatThaiDate: (d) => `TH(${d})` }, "@/lib/email": require("./site-url-dep.cjs").loadEmail() };
const R = load("lib/reminders.ts", deps);
const F = load("lib/reminder-focus.ts", deps);
const read = (f) => fs.readFileSync(f, "utf8");

const U = "u-qa-owner";
const rem = (i, kind, link) => ({ user_id: U, kind, title: "t", body: "b", link });
function digest(site = "https://people.yuendeaw.com") {
  const list = [
    [rem(1, "intern_eval", "/people/qa1?eval=2026-07-02&round=1"), { type: "intern_eval", name: "QA-Nung", due: "2026-07-02", days: -178 }],
    [rem(2, "probation", "/people/qa2?probation=2027-01-01&round=1"), { type: "probation", name: "QA-Plai", due: "2027-01-01", days: 5 }],
  ];
  return R.renderDigest(list.map((x) => x[0]), new Map(list.map(([r, m]) => [R.reminderKey(r), m])), site);
}
// หัวอีเมล = ตั้งแต่แถวที่มี border-radius:22px จนจบบรรทัด "แตะการ์ดไหนก็ได้…"
const header = (html) => html.match(/<tr><td bgcolor="[^"]*" style="background:[^"]*;border-radius:22px[\s\S]*?ทำทันที<\/div>/)?.[0] ?? "";

test("RAINBOW #1 โหมดมืด: หัวอีเมลเป็นพื้นเข้ม ink ตัวหนังสือเหลือง/ขาว ไม่มีตัวหนังสือ ink บนพื้นเหลืองแล้ว", () => {
  const { html } = digest();
  const h = header(html);
  assert.ok(h, "หาหัวอีเมลเจอ");
  assert.match(h, /^<tr><td bgcolor="#1C1A17" style="background:#1C1A17;border-radius:22px/);
  assert.match(h, /<div style="font-size:15px;font-weight:700;color:#F7BE00">อรุณสวัสดิ์ครับพี่ ☀️<\/div>/);
  assert.match(h, /<div style="font-size:28px;font-weight:800;color:#FFFFFF;[^"]*">เช้านี้มี 2 เรื่องรอพี่อยู่<\/div>/);
  assert.match(h, /<div style="font-size:13px;color:#F1ECE2;[^"]*">แตะการ์ดไหนก็ได้ ระบบจะพาไปหน้าที่ต้องทำทันที<\/div>/);
  // ชิปเลยกำหนดเป็นพื้นแดง ตัวขาว (6.09:1) เพราะชิปดำจะกลืนกับหัวที่เป็นพื้นดำ
  assert.match(h, /<td style="background:#B92B30;color:#FFFFFF;[^"]*">🔥 เลยกำหนด 1<\/td>/);
  // RAINBOW ยืนยัน (PPL-97): ชิป ⏰ พื้นโปร่ง ขอบ+ตัวหนังสือเหลือง (10.19 บนพื้น ink) หน้าตาเท่ากันทั้งโหมดสว่างและมืด
  assert.match(h, /<td style="background:transparent;border:1px solid #F7BE00;color:#F7BE00;font-size:13px;font-weight:700;padding:7px 12px;[^"]*">⏰ ใกล้ถึง 1<\/td>/);
  assert.ok(!html.includes("background:#F7BE00;border-radius:22px"), "ไม่มีหัวพื้นเหลืองแบบเดิม");
  // ถ้อยคำหลักไม่เปลี่ยน
  assert.ok(html.includes('<meta name="color-scheme" content="light only">'));
});

test("RAINBOW #2 Outlook: แถบปุ่มในการ์ดมีลิงก์ซ้ำไปที่เดียวกับการ์ด และไม่มี <a> ซ้อนใน <a>", () => {
  const { html } = digest();
  const top = [...html.matchAll(/<a href="([^"]+)" style="display:block;text-decoration:none/g)].map((m) => m[1]);
  const btn = [...html.matchAll(/<a href="([^"]+)" style="display:block;padding:11px 14px[^"]*">([^<]+) <span/g)].map((m) => [m[1], m[2]]);
  assert.equal(top.length, 2);
  assert.deepEqual(btn.map((b) => b[0]), top, "ลิงก์ปุ่ม = ลิงก์การ์ด ทีละใบ");
  assert.deepEqual(btn.map((b) => b[1]), ["ประเมินน้องฝึก", "สรุปผลทดลองงาน"], "ข้อความปุ่มเดิม");
  assert.equal(top[0], "https://people.yuendeaw.com/people/qa1?eval=2026-07-02&amp;round=1&amp;from=email");
  // ไม่มีลิงก์ซ้อน: ระหว่าง <a ...> กับ </a> ต้องไม่มี <a อีก
  let depth = 0;
  for (const m of html.matchAll(/<a\s|<\/a>/g)) {
    depth += m[0] === "</a>" ? -1 : 1;
    assert.ok(depth === 0 || depth === 1, "ลิงก์ซ้อนกัน");
  }
  assert.equal(depth, 0);
  // แถบปุ่มมี bgcolor ให้ Outlook ที่ไม่อ่าน background ใน style
  assert.match(html, /<td bgcolor="#FFF1C2" style="background:#FFF1C2;border-radius:12px(;mso-padding-alt:11px 14px)?"><a href=/); // PPL-101 เพิ่ม mso-padding-alt
});

test("SNOW PPL-85: ค่า site จาก env เหลือแค่ origin และถูก escape ทุกจุดใน HTML", () => {
  const withEnv = (v) => load("lib/reminders.ts", deps, { process: { env: { NEXT_PUBLIC_SITE_URL: v } } });
  assert.equal(withEnv("https://qa.example.com/some/path?x=1#y").digestSite(), "https://qa.example.com");
  assert.equal(withEnv("https://qa.example.com:8443/").digestSite(), "https://qa.example.com:8443");
  assert.equal(withEnv('https://qa.example.com/"><img src=x>').digestSite(), "https://qa.example.com");
  assert.equal(withEnv('https://qa"x.example.com').digestSite(), "https://people.yuendeaw.com", "โดเมนผิดรูป → โดเมนจริง");
  assert.equal(withEnv("ftp://qa.example.com").digestSite(), "https://people.yuendeaw.com");
  // ถ้ามีค่าแปลกหลุดมาถึง renderDigest ตรง ๆ ก็ยัง escape ทั้ง img src, href และข้อความท้ายอีเมล
  const { html } = digest('https://qa.example.com"x');
  assert.ok(!html.includes('qa.example.com"x'), "ไม่มี \" ดิบจากค่า site");
  assert.ok(html.includes('<img src="https://qa.example.com&quot;x/brand/logo.png"'));
  assert.ok(html.includes('<a href="https://qa.example.com&quot;x" style="color:#8A6800'));
});

test("SNOW PPL-85: แถบแจ้ง — ยังเป็นน้องฝึก (pending) แต่เริ่มเบี้ยเลี้ยงแล้ว นับว่าบันทึกแล้ว", () => {
  const focus = { type: "eval", due: "2026-07-02", fromEmail: true };
  const base = { todayYmd: "2026-12-27", employee: {}, canManageStatus: true };
  const started = F.reminderFocusBanner(focus, { ...base, intern: { stage: "pending", dueDate: "2026-07-02", canEvaluate: true, stipend: { stipendStart: "2026-07-03" } } });
  assert.equal(started.tone, "done");
  assert.equal(started.title, "ประเมินน้องฝึก · บันทึกแล้ว ✓");
  const notYet = F.reminderFocusBanner(focus, { ...base, intern: { stage: "pending", dueDate: "2026-07-02", canEvaluate: true, stipend: { stipendStart: null } } });
  assert.equal(notYet.tone, "todo");
  const noStipend = F.reminderFocusBanner(focus, { ...base, intern: { stage: "mentor_passed", dueDate: "2026-07-02", canEvaluate: false } });
  assert.equal(noStipend.tone, "todo");
  assert.match(noStipend.detail, /พี่เลี้ยงผ่านแล้ว รอเจ้าของอนุมัติ$/);
});

test("RAINBOW #3 กรอบที่ต้องทำ: มีเส้น gold #8A6800 ซ้อนด้านใน และไม่หายตอนกะพริบ", () => {
  const css = read("app/globals.css");
  assert.match(css, /\.reminder-target \{ border-radius: 1rem; outline: 2px solid #F7BE00; outline-offset: 4px; box-shadow: 0 0 0 2px #8A6800; \}/);
  const kf = css.match(/@keyframes reminder-glow \{([^\n]*)\}/)[1];
  assert.equal((kf.match(/0 0 0 2px #8A6800/g) || []).length, 2, "ทั้งจุดเริ่มและจุดจบของการกะพริบมีเส้น gold");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.reminder-glow \{ animation: none; \}/);
});

test("RAINBOW #6 แท็บโปรไฟล์: role=tablist/tab/tabpanel + aria-selected + ลูกศรสลับแท็บ", () => {
  const t = read("components/people/EmployeeTabs.tsx");
  assert.doesNotMatch(t, /aria-pressed/);
  assert.match(t, /role="tablist" aria-label="ข้อมูลพนักงาน" onKeyDown=\{onTabKey\}/);
  assert.match(t, /role="tab"\s+aria-selected=\{tab === t\.key\}\s+aria-controls="employee-tabpanel"\s+tabIndex=\{tab === t\.key \? 0 : -1\}/);
  assert.match(t, /id=\{`employee-tab-\$\{t\.key\}`\}/);
  assert.match(t, /id="employee-tabpanel" role="tabpanel" aria-labelledby=\{`employee-tab-\$\{tab\}`\}/);
  // PPL-101: ปุ่มลูกศรย้ายไป lib/employee-tabs.ts · เทสต์พฤติกรรมอยู่ใน tests/ppl-101-tabs-outlook.test.cjs
  assert.match(t, /handleTabKey\(ev, TABS\.map\(\(t\) => t\.key\), tab, setTab, \(id\) => document\.getElementById\(id\)\?\.focus\(\)\)/);
});
