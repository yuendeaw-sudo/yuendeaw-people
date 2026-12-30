// PPL-101 — เก็บตกหลังผลตรวจ #66 (SNOW PPL-99 + RAINBOW PPL-100)
// 1) ปุ่มลูกศรแท็บหน้าพนักงาน: เทสต์พฤติกรรมจริงของ lib/employee-tabs.ts
// 2) วงโฟกัสแท็บสีแบรนด์ 3) mso-padding-alt ในแถบปุ่มการ์ดอีเมล (Outlook Windows)
// ข้อมูลปลอมทั้งหมด · ไม่ส่งอีเมล ไม่ใช้เน็ต
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const noFetch = () => { throw Error("network is not allowed in tests"); };
function load(file, deps = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (n) => { if (n in deps) return deps[n]; throw Error("Unexpected dependency: " + n); },
    Date, Math, Number, Array, Set, Map, Promise, Object, String, JSON, Error, URL, fetch: noFetch,
    console: { error: () => {}, log: () => {}, warn: () => {}, info: () => {} },
  });
  return exports;
}
const T = load("lib/employee-tabs.ts");
const read = (f) => fs.readFileSync(f, "utf8");

// แท็บจริงของหน้าพนักงาน (มี/ไม่มีแท็บฝึกงาน)
const KEYS6 = ["personal", "employment", "comp", "documents", "intern", "history"];
const KEYS5 = ["personal", "employment", "comp", "documents", "history"];
const OTHER_KEYS = ["Enter", " ", "Tab", "ArrowUp", "ArrowDown", "PageDown", "Escape", "a", "Shift", ""];

test("nextTabIndex: ลูกศรขวาไปแท็บถัดไป และจากแท็บสุดท้ายวนกลับแท็บแรก", () => {
  for (const n of [6, 5, 2]) {
    for (let i = 0; i < n; i++) assert.equal(T.nextTabIndex("ArrowRight", i, n), (i + 1) % n, `n=${n} i=${i}`);
    assert.equal(T.nextTabIndex("ArrowRight", n - 1, n), 0, `n=${n} วนรอบ`);
  }
  assert.equal(T.nextTabIndex("ArrowRight", 2, 6), 3, "ขวาต้องไปทางขวา ไม่ใช่ซ้าย");
});

test("nextTabIndex: ลูกศรซ้ายไปแท็บก่อนหน้า และจากแท็บแรกวนไปแท็บสุดท้าย", () => {
  for (const n of [6, 5, 2]) {
    for (let i = 1; i < n; i++) assert.equal(T.nextTabIndex("ArrowLeft", i, n), i - 1, `n=${n} i=${i}`);
    assert.equal(T.nextTabIndex("ArrowLeft", 0, n), n - 1, `n=${n} วนรอบ`);
  }
  assert.equal(T.nextTabIndex("ArrowLeft", 3, 6), 2, "ซ้ายต้องไปทางซ้าย ไม่ใช่ขวา");
});

test("nextTabIndex: Home ไปแท็บแรก End ไปแท็บสุดท้าย จากทุกตำแหน่ง", () => {
  for (const n of [6, 5]) {
    for (let i = 0; i < n; i++) {
      assert.equal(T.nextTabIndex("Home", i, n), 0, `Home n=${n} i=${i}`);
      assert.equal(T.nextTabIndex("End", i, n), n - 1, `End n=${n} i=${i}`);
    }
  }
});

test("nextTabIndex: ปุ่มอื่นไม่ทำอะไร (-1) และไม่มีแท็บก็ไม่ทำอะไร", () => {
  for (const k of OTHER_KEYS) for (let i = 0; i < 6; i++) assert.equal(T.nextTabIndex(k, i, 6), -1, JSON.stringify(k));
  for (const k of ["ArrowRight", "ArrowLeft", "Home", "End"]) assert.equal(T.nextTabIndex(k, 0, 0), -1, k);
  assert.equal(T.nextTabIndex("ArrowRight", 0, 1), 0);
  assert.equal(T.nextTabIndex("ArrowLeft", 0, 1), 0);
});

function press(key, keys, current) {
  const calls = { prevented: 0, selected: [], focused: [] };
  const ev = { key, preventDefault: () => { calls.prevented++; } };
  const out = T.handleTabKey(ev, keys, current, (k) => calls.selected.push(k), (id) => calls.focused.push(id));
  return { out, ...calls };
}

test("handleTabKey: ปุ่มที่รองรับ → preventDefault ครั้งเดียว + เปลี่ยนแท็บ + ย้ายโฟกัสไปแท็บใหม่", () => {
  const cases = [
    ["ArrowRight", KEYS6, "comp", "documents"],
    ["ArrowRight", KEYS6, "history", "personal"],
    ["ArrowLeft", KEYS6, "comp", "employment"],
    ["ArrowLeft", KEYS6, "personal", "history"],
    ["Home", KEYS6, "documents", "personal"],
    ["End", KEYS6, "employment", "history"],
    ["End", KEYS5, "personal", "history"],
    ["ArrowRight", KEYS5, "documents", "history"],
  ];
  for (const [key, keys, cur, want] of cases) {
    const r = press(key, keys, cur);
    const label = `${key} จาก ${cur}`;
    assert.equal(r.prevented, 1, `${label}: ต้อง preventDefault (กันหน้าเลื่อน)`);
    assert.deepEqual(r.selected, [want], `${label}: ต้องเปลี่ยนแท็บเป็น ${want}`);
    assert.deepEqual(r.focused, [`employee-tab-${want}`], `${label}: โฟกัสต้องตามไปแท็บใหม่`);
    assert.equal(r.out, want);
  }
});

test("handleTabKey: ปุ่มอื่นไม่ preventDefault ไม่เปลี่ยนแท็บ ไม่ย้ายโฟกัส (Tab/Enter/Space ใช้งานได้ตามปกติ)", () => {
  for (const k of OTHER_KEYS) {
    const r = press(k, KEYS6, "comp");
    assert.equal(r.prevented, 0, JSON.stringify(k));
    assert.deepEqual(r.selected, [], JSON.stringify(k));
    assert.deepEqual(r.focused, [], JSON.stringify(k));
    assert.equal(r.out, null);
  }
});

test("EmployeeTabs ต่อสาย handleTabKey กับ setTab จริง และ id ของแท็บตรงกับที่โฟกัส", () => {
  const t = read("components/people/EmployeeTabs.tsx");
  assert.match(t, /import \{ handleTabKey \} from "@\/lib\/employee-tabs";/);
  assert.match(t, /const onTabKey = \(ev: KeyboardEvent<HTMLDivElement>\) => \{\s*handleTabKey\(ev, TABS\.map\(\(t\) => t\.key\), tab, setTab, \(id\) => document\.getElementById\(id\)\?\.focus\(\)\);\s*\};/);
  assert.match(t, /role="tablist" aria-label="ข้อมูลพนักงาน" onKeyDown=\{onTabKey\}/);
  assert.match(t, /id=\{`employee-tab-\$\{t\.key\}`\}/);
  assert.equal(T.employeeTabId("intern"), "employee-tab-intern");
  assert.doesNotMatch(t, /ev\.key ===/, "ไม่มีการคำนวณปุ่มซ้ำในคอมโพเนนต์");
});

test("RAINBOW ข.: วงโฟกัสแท็บเป็น ring-gold แบบ focus-visible · คลาสเดิมไม่เปลี่ยน", () => {
  const t = read("components/people/EmployeeTabs.tsx");
  assert.ok(t.includes(
    'className={`flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium rounded-t-xl whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold ${\n' +
    '              tab === t.key ? "bg-brand-soft text-gold" : "text-muted hover:text-ink hover:bg-sand/40"\n' +
    '            }`}'
  ));
  assert.match(read("tailwind.config.ts"), /gold: "#8A6800"/);
});

test("RAINBOW ก.: แถบปุ่มทุกการ์ดมี mso-padding-alt:11px 14px · ลิงก์และถ้อยคำปุ่มเดิม", () => {
  const groups = load("lib/people-groups.ts");
  const intern = load("lib/intern.ts");
  const R = load("lib/reminders.ts", { "@/lib/people-groups": groups, "@/lib/intern": intern, "@/lib/utils": { formatThaiDate: (d) => `TH(${d})` }, "@/lib/email": require("./site-url-dep.cjs").loadEmail() });
  const rem = (kind, link) => ({ user_id: "u-qa-owner", kind, title: "t", body: "b", link });
  const list = [
    [rem("intern_eval", "/people/qa1?eval=2026-07-02&round=1"), { type: "intern_eval", name: "QA-Nung", due: "2026-07-02", days: -178 }],
    [rem("probation", "/people/qa2?probation=2027-01-01&round=1"), { type: "probation", name: "QA-Plai", due: "2027-01-01", days: 5 }],
  ];
  const { html } = R.renderDigest(list.map((x) => x[0]), new Map(list.map(([r, m]) => [R.reminderKey(r), m])), "https://people.yuendeaw.com");
  const strips = [...html.matchAll(/<td bgcolor="#FFF1C2" style="([^"]*)"><a href="([^"]*)" style="display:block;padding:11px 14px;[^"]*">([^<]*)/g)];
  assert.equal(strips.length, 2, "การ์ดละ 1 แถบปุ่ม");
  for (const [, style] of strips) assert.equal(style, "background:#FFF1C2;border-radius:12px;mso-padding-alt:11px 14px");
  assert.deepEqual(strips.map((m) => m[2].replace(/&amp;/g, "&")), [
    "https://people.yuendeaw.com/people/qa1?eval=2026-07-02&round=1&from=email",
    "https://people.yuendeaw.com/people/qa2?probation=2027-01-01&round=1&from=email",
  ]);
  assert.equal((html.match(/mso-padding-alt/g) || []).length, 2, "ไม่ใส่ที่อื่น");
});
