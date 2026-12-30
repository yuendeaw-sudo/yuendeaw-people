// PPL-84 — อีเมลสรุปเช้าแบบใหม่ "ภารกิจเช้านี้" + หน้าที่ไปถึงหลังกด
// รันโค้ดจริงของ lib/reminders.ts และ lib/reminder-focus.ts กับฐานจำลองในหน่วยความจำ
// fetch ถูกแทนด้วยตัวที่ throw · ตัวส่งอีเมลเป็นตัวจำลอง · ข้อมูลปลอมทั้งหมด (qa-*@example.com)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

let fetchCalls = 0;
const noFetch = () => { fetchCalls++; throw Error("network is not allowed in tests"); };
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
const utils = { formatThaiDate: (d) => `TH(${d})` };
const { loadEmail } = require("./site-url-dep.cjs"); // PPL-117: reminders.ts เรียก siteUrl จาก lib/email.ts
const deps = { "@/lib/people-groups": groups, "@/lib/intern": intern, "@/lib/utils": utils, "@/lib/email": loadEmail() };
const R = load("lib/reminders.ts", deps);
const F = load("lib/reminder-focus.ts", deps);
const read = (f) => fs.readFileSync(f, "utf8");
const plain = (v) => JSON.parse(JSON.stringify(v));

// ---- ฐานจำลองแบบย่อ (filter ที่ lib/reminders.ts ใช้) ----
function fakeDb(seed) {
  const db = { app_users: [], employees: [], subscriptions: [], notifications: [], ...structuredClone(seed) };
  const get = (row, path) => path.split(".").reduce((v, k) => (Array.isArray(v) ? v[0] : v)?.[k], row);
  const admin = {
    from(table) {
      const st = { filters: [], from: 0, to: null };
      const b = {
        select() { return b; },
        eq(c, v) { st.filters.push((r) => get(r, c) === v); return b; },
        neq(c, v) { st.filters.push((r) => get(r, c) !== v); return b; },
        in(c, vs) { st.filters.push((r) => vs.includes(get(r, c))); return b; },
        is(c, v) { st.filters.push((r) => (get(r, c) ?? null) === v); return b; },
        not(c, op, v) { st.filters.push((r) => (get(r, c) ?? null) !== v); return b; },
        gte(c, v) { st.filters.push((r) => get(r, c) != null && get(r, c) >= v); return b; },
        lte(c, v) { st.filters.push((r) => get(r, c) != null && get(r, c) <= v); return b; },
        or() { st.filters.push((r) => r.status == null || r.status !== "cancelled"); return b; },
        order() { return b; },
        range(a, z) { st.from = a; st.to = z; return b; },
        async insert(rows) { for (const r of rows) db[table].push(structuredClone(r)); return { error: null }; },
        then(res, rej) {
          const rows = db[table].filter((r) => st.filters.every((f) => f(r)));
          const end = Math.min(st.to == null ? rows.length : st.to + 1, st.from + 1000);
          return Promise.resolve({ data: rows.slice(st.from, end), error: null }).then(res, rej);
        },
      };
      return b;
    },
  };
  return { db, admin };
}
function mockSender() {
  const sent = [];
  return { sent, send: async (to, subject, html) => { sent.push({ to, subject, html }); } };
}
const OWNER = { id: "u-owner", email: "qa-owner@example.com", is_owner: true };
const MENTOR = { id: "u-lead", email: "qa-lead@example.com", is_owner: false };
const TODAY = "2026-12-27";
const day = (s) => new Date(s + "T01:00:00Z");
const add = (n) => R.addDaysYmd(TODAY, n);
// น้องฝึก: กำหนดประเมิน = evalDueFromStart(start) → หา start ที่ให้ due ตามต้องการ
function startForDue(due) {
  for (let k = 0; k < 400; k++) {
    const s = R.addDaysYmd(due, -k);
    if (intern.evalDueFromStart(s) === due) return s;
  }
  throw Error("no start for " + due);
}
const internRow = (id, nickname, due, mentor = null) => ({
  id, first_name: "QA " + id, nickname, start_date: startForDue(due), status: "intern", stipend_start_date: null,
  employment_types: { key: "intern" }, manager: mentor ? { user_id: mentor } : null,
});
const probRow = (id, nickname, end) => ({ id, first_name: "QA " + id, nickname, status: "probation", probation_end_date: end, employment_types: { key: "probation" } });

function seedMorning() {
  return fakeDb({
    app_users: [OWNER, MENTOR],
    employees: [
      internRow("a1", "QA-Nung", add(-178), MENTOR.id),
      internRow("a2", "QA-Pop", add(-108)),
      probRow("a3", "QA-Kaew", add(-58)),
      internRow("a6", "QA-Plai", add(5)),
      probRow("a7", "QA-Today", TODAY),
    ],
    subscriptions: [{ id: "s1", service_name: "QA Fake Cloud", renewal_date: add(3), status: "active" }],
  });
}
// ลิงก์ส่วนบนของการ์ด (1 ใบ = 1 ลิงก์นี้) · PPL-97 แถบปุ่มในการ์ดมีลิงก์ซ้ำอีกจุด (ดู buttonLinks)
const cardLinks = (html) => [...html.matchAll(/<a href="([^"]+)" style="display:block;text-decoration:none/g)].map((m) => m[1].replace(/&amp;/g, "&"));
const buttonLinks = (html) => [...html.matchAll(/<a href="([^"]+)" style="display:block;padding:11px 14px/g)].map((m) => m[1].replace(/&amp;/g, "&"));

test("อีเมลใหม่: ทุกการ์ดเป็นลิงก์ https เต็ม + from=email ครบทุกเรื่อง และปุ่มท้ายอีเมลไป dashboard", async () => {
  const { db, admin } = seedMorning();
  const m = mockSender();
  const r = await R.runDailyReminders({ admin, today: day(TODAY), send: m.send });
  const mine = db.notifications.filter((n) => n.user_id === OWNER.id);
  assert.equal(r.digests, 1);
  assert.equal(m.sent.length, 1, "ส่งเฉพาะเจ้าของ (พี่เลี้ยงไม่ได้อีเมล เหมือนเดิม)");
  assert.equal(m.sent[0].to, OWNER.email);
  const links = cardLinks(m.sent[0].html);
  assert.equal(links.length, mine.length, "การ์ด 1 ใบต่อ 1 เรื่อง");
  assert.deepEqual([...links].sort(), mine.map((n) => `https://people.yuendeaw.com${n.link}&from=email`).sort());
  for (const l of links) assert.match(l, /^https:\/\/people\.yuendeaw\.com\/[a-z]/);
  assert.ok(m.sent[0].html.includes('href="https://people.yuendeaw.com/dashboard?from=email"'));
  assert.equal(fetchCalls, 0);
});

test("อีเมลใหม่: เรียงเลยกำหนดนานสุดก่อน แล้วใกล้ถึง ใกล้สุดก่อน + ป้าย เลย/อีก/วันนี้", async () => {
  const { admin } = seedMorning();
  const m = mockSender();
  await R.runDailyReminders({ admin, today: day(TODAY), send: m.send });
  const html = m.sent[0].html;
  const order = ["QA-Nung", "QA-Pop", "QA-Kaew", "QA-Today", "QA Fake Cloud", "QA-Plai"].map((n) => html.indexOf(`>${n}<`));
  assert.ok(order.every((i) => i > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "ลำดับการ์ด");
  for (const b of ["เลย 178 วัน", "เลย 108 วัน", "เลย 58 วัน", "วันนี้", "อีก 3 วัน", "อีก 5 วัน"]) assert.ok(html.includes(`>${b}</span>`), b);
  assert.ok(html.indexOf("🔥 เลยกำหนดแล้ว · 3 เรื่อง") < html.indexOf("⏰ ใกล้ถึงใน 7 วัน · 3 เรื่อง"));
  assert.ok(html.includes("ประเมินน้องฝึก <span"), "ปุ่มบอกสิ่งที่ต้องทำ");
  assert.ok(html.includes("สรุปผลทดลองงาน <span"));
  assert.ok(html.includes("ดูรายการต่ออายุ <span"));
  assert.ok(html.includes("เช้านี้มี 6 เรื่องรอพี่อยู่"));
  assert.ok(html.includes('<meta name="color-scheme" content="light only">'));
  assert.ok(html.includes("เตือนซ้ำทุก 7 วัน"));
  assert.ok(!/<script/i.test(html) && !/ on[a-z]+=/i.test(html), "ไม่มี JS ในอีเมล");
});

test("หัวเรื่องอีเมล + preheader บอกเรื่องด่วนสุด · ไม่มีเรื่องเลยกำหนดใช้หัวเรื่อง ⏰", async () => {
  const a = seedMorning();
  const m = mockSender();
  await R.runDailyReminders({ admin: a.admin, today: day(TODAY), send: m.send });
  assert.equal(m.sent[0].subject, "🔥 เช้านี้มี 6 เรื่องรอพี่ · เลยกำหนด 3 — YuenDeaw People");
  assert.match(m.sent[0].html, /<div style="display:none;[^"]*">🔥 เลยกำหนด 3 เรื่อง · เรื่องแรก: QA-Nung ประเมินน้องฝึก เลยมา 178 วัน/);

  const b = fakeDb({ app_users: [OWNER], subscriptions: [{ id: "s9", service_name: "QA Soon", renewal_date: add(2) }] });
  const m2 = mockSender();
  await R.runDailyReminders({ admin: b.admin, today: day(TODAY), send: m2.send });
  assert.equal(m2.sent[0].subject, "⏰ เช้านี้มี 1 เรื่องใกล้ถึง — YuenDeaw People");
  assert.ok(!m2.sent[0].html.includes("เลยกำหนดแล้ว ·"), "ไม่มีกลุ่มเลยกำหนดเมื่อไม่มีเรื่องเลย");
});

test("ไม่มีช่อง meta หลุดลงตาราง notifications · ประเมินน้องฝึกที่เลยกำหนดบอกจำนวนวัน", async () => {
  const { db, admin } = seedMorning();
  await R.runDailyReminders({ admin, today: day(TODAY), send: mockSender().send });
  assert.ok(db.notifications.length >= 6);
  for (const n of db.notifications) assert.deepEqual(Object.keys(n).sort(), ["body", "kind", "link", "title", "user_id"]);
  const nung = db.notifications.find((n) => n.link.startsWith("/people/a1?eval="));
  assert.match(nung.body, /^กำหนดประเมิน TH\(\d{4}-\d{2}-\d{2}\) \(เลยมา 178 วัน\) — กรุณาประเมินในระบบ$/);
  const plai = db.notifications.find((n) => n.link.startsWith("/people/a6?eval="));
  assert.ok(!plai.body.includes("เลยมา"), "ยังไม่ถึงกำหนด ไม่บอกเลย");
  // ลิงก์ (ตัวกันซ้ำ) ไม่เปลี่ยน
  assert.match(nung.link, /^\/people\/a1\?eval=\d{4}-\d{2}-\d{2}&round=25$/);
});

test("ชื่อที่มี < > & \" ถูก escape ทั้งในการ์ดและ preheader", () => {
  const evil = '<b onclick="x()">QA&</b>';
  const rem = { user_id: OWNER.id, kind: "probation", title: "t", body: "b", link: "/people/z?probation=2026-12-01&round=3" };
  const meta = new Map([[R.reminderKey(rem), { type: "probation", name: evil, due: "2026-12-01", days: -26 }]]);
  const [d] = R.ownerDigests([OWNER], [rem], meta);
  assert.ok(!d.html.includes(evil));
  assert.ok(!d.html.includes("<b onclick"));
  assert.ok(d.html.includes("&lt;b onclick=&quot;x()&quot;&gt;QA&amp;&lt;/b&gt;"));
  assert.ok(d.html.includes('href="https://people.yuendeaw.com/people/z?probation=2026-12-01&amp;round=3&amp;from=email"'));
});

test("เกิน 30 เรื่อง: แสดง 30 การ์ดเรื่องด่วนสุด + บอกจำนวนที่เหลือ และอีเมลไม่ยาวจน Gmail ตัด", async () => {
  const subs = Array.from({ length: 36 }, (_, k) => ({ id: "s" + k, service_name: "QA Sub " + k, renewal_date: add(k % 7) }));
  const { admin } = fakeDb({ app_users: [OWNER], subscriptions: subs });
  const m = mockSender();
  await R.runDailyReminders({ admin, today: day(TODAY), send: m.send });
  const html = m.sent[0].html;
  assert.equal(cardLinks(html).length, R.DIGEST_MAX_CARDS);
  assert.ok(html.includes("และอีก <b>6</b> เรื่อง"));
  assert.ok(html.includes("เช้านี้มี 36 เรื่องรอพี่อยู่"));
  assert.ok(Buffer.byteLength(html) < 90 * 1024, `ขนาด ${Buffer.byteLength(html)} ไบต์`);
});

test("ไม่มี meta (เรียก ownerDigests แบบเดิม) ยังส่งได้ ใช้ชื่อเรื่อง/รายละเอียดเดิม", () => {
  const rem = { user_id: OWNER.id, kind: "info", title: "QA เรื่องเก่า", body: "รายละเอียด", link: "/subscriptions?item=x&due=2027-01-01" };
  const [d] = R.ownerDigests([OWNER, { id: "u-x", email: null }], [rem]);
  assert.ok(d.html.includes(">QA เรื่องเก่า<"));
  assert.ok(d.html.includes(">รายละเอียด<"));
  assert.equal(d.subject, "⏰ เช้านี้มี 1 เรื่องใกล้ถึง — YuenDeaw People");
});

test("โดเมนลิงก์: ใช้ NEXT_PUBLIC_SITE_URL ถ้าเป็น http(s) ไม่งั้นใช้โดเมนจริง · ลิงก์ที่ไม่ใช่ path ภายในไปหน้า dashboard", () => {
  const withEnv = (v) => load("lib/reminders.ts", deps, { process: { env: { NEXT_PUBLIC_SITE_URL: v } } });
  assert.equal(withEnv("https://qa.example.com/").digestSite(), "https://qa.example.com");
  assert.equal(withEnv("javascript:alert(1)").digestSite(), "https://people.yuendeaw.com");
  assert.equal(withEnv("").digestSite(), "https://people.yuendeaw.com");
  assert.equal(R.digestSite(), "https://people.yuendeaw.com", "ไม่มี process (เทสต์) → โดเมนจริง");
  assert.equal(R.emailLink("/people/a?eval=2026-01-01", "https://s"), "https://s/people/a?eval=2026-01-01&from=email");
  assert.equal(R.emailLink("//evil.example.com/x", "https://s"), "https://s/dashboard?from=email");
  assert.equal(R.emailLink("https://evil.example.com", "https://s"), "https://s/dashboard?from=email");
});

// ---- หน้าที่ไปถึง ----
test("parseReminderFocus: อ่าน ?eval= / ?probation= / from=email และไม่รับวันที่ผิดรูปแบบ", () => {
  assert.deepEqual(plain(F.parseReminderFocus({ eval: "2026-07-02", round: "25", from: "email" })), { type: "eval", due: "2026-07-02", fromEmail: true });
  assert.deepEqual(plain(F.parseReminderFocus({ probation: "2026-09-30" })), { type: "probation", due: "2026-09-30", fromEmail: false });
  assert.deepEqual(plain(F.parseReminderFocus({ eval: ["2026-07-02", "x"] })), { type: "eval", due: "2026-07-02", fromEmail: false });
  assert.equal(F.parseReminderFocus({ eval: "<script>" }), null);
  assert.equal(F.parseReminderFocus({ eval: "2026-99-99" }), null);
  assert.equal(F.parseReminderFocus({}), null);
  assert.equal(F.parseReminderFocus(undefined), null);
});

test("reminderFocusTab: eval → ฝึกงาน (ถ้ามีแท็บ) · probation → การจ้างงาน · อื่น ๆ → ข้อมูลพนักงาน", () => {
  assert.equal(F.reminderFocusTab({ type: "eval", due: "2026-07-02" }, true), "intern");
  assert.equal(F.reminderFocusTab({ type: "eval", due: "2026-07-02" }, false), "personal");
  assert.equal(F.reminderFocusTab({ type: "probation", due: "2026-07-02" }, false), "employment");
  assert.equal(F.reminderFocusTab(null, true), "personal");
});

test("แถบแจ้ง: ประเมินน้องฝึกที่ยังต้องทำ / รอพี่เลี้ยง / บันทึกแล้ว / ไม่ใช่น้องฝึกแล้ว", () => {
  const focus = { type: "eval", due: "2026-07-02", fromEmail: true };
  const base = { todayYmd: TODAY, employee: {}, canManageStatus: true };
  const todo = F.reminderFocusBanner(focus, { ...base, intern: { stage: "pending", dueDate: "2026-07-02", canEvaluate: true, stipend: { stipendStart: null } } });
  assert.deepEqual(
    { tone: todo.tone, kicker: todo.kicker, title: todo.title, action: todo.action, targetId: todo.targetId, tab: todo.tab },
    { tone: "todo", kicker: "🔔 จากอีเมลสรุปเช้า", title: "ประเมินน้องฝึก · เลยกำหนด 178 วัน", action: "ไปที่ฟอร์มประเมิน ↓", targetId: "reminder-target-eval", tab: "intern" }
  );
  assert.equal(todo.detail, "กำหนดประเมิน TH(2026-07-02) · ฟอร์มประเมินอยู่ด้านล่าง");
  const wait = F.reminderFocusBanner({ ...focus, fromEmail: false }, { ...base, intern: { stage: "pending", dueDate: add(2), canEvaluate: false, stipend: {} } });
  assert.equal(wait.kicker, "🔔 จากการแจ้งเตือน");
  assert.equal(wait.title, "ประเมินน้องฝึก · อีก 2 วัน");
  assert.equal(wait.action, "ดูสถานะการประเมิน ↓");
  assert.match(wait.detail, /รอพี่เลี้ยงประเมินก่อน$/);
  const done = F.reminderFocusBanner(focus, { ...base, intern: { stage: "passed", dueDate: "2026-07-02", canEvaluate: false, stipend: { stipendStart: "2026-07-03" } } });
  assert.equal(done.tone, "done");
  assert.equal(done.title, "ประเมินน้องฝึก · บันทึกแล้ว ✓");
  const gone = F.reminderFocusBanner(focus, { ...base, intern: null });
  assert.equal(gone.tone, "done");
  assert.equal(gone.targetId, null);
  assert.equal(F.reminderFocusBanner(null, { ...base, intern: null }), null);
});

test("แถบแจ้ง: ทดลองงานที่ยังต้องสรุป (เจ้าของ / คนอื่น) และที่ปรับสถานะแล้ว", () => {
  const focus = { type: "probation", due: "2026-09-30", fromEmail: true };
  const onProb = { status: "probation", probation_end_date: "2026-09-30", employment_types: { key: "probation" } };
  const owner = F.reminderFocusBanner(focus, { todayYmd: TODAY, employee: onProb, intern: null, canManageStatus: true });
  assert.equal(owner.title, "ทดลองงาน · เลยกำหนด 88 วัน");
  assert.equal(owner.action, "ไปที่ปุ่มจัดการสถานะ ↑");
  assert.equal(owner.targetId, "reminder-target-probation");
  assert.equal(owner.tab, "employment");
  const viewer = F.reminderFocusBanner(focus, { todayYmd: TODAY, employee: onProb, intern: null, canManageStatus: false });
  assert.equal(viewer.targetId, "reminder-target-employment");
  const passed = F.reminderFocusBanner(focus, { todayYmd: TODAY, employee: { status: "active", probation_end_date: "2026-09-30", employment_types: { key: "full_time" } }, intern: null, canManageStatus: true });
  assert.equal(passed.tone, "done");
  assert.equal(passed.title, "ทดลองงาน · บันทึกแล้ว ✓");
});

test("หน้าโปรไฟล์ + แท็บ + middleware + กระดิ่ง ต่อสายครบ", () => {
  const page = read("app/(app)/people/[id]/page.tsx");
  assert.match(page, /parseReminderFocus\(await searchParams\)/);
  assert.match(page, /\{banner && <ReminderFocusBanner banner=\{banner\} \/>\}/);
  assert.match(page, /initialTab=\{initialTab\} highlight=\{highlight\}/);
  assert.match(page, /<div id=\{FOCUS_TARGET\.probation\}/);
  const tabs = read("components/people/EmployeeTabs.tsx");
  assert.match(tabs, /useState\(initialTab\)/);
  assert.match(tabs, /window\.addEventListener\(FOCUS_EVENT, onFocus\)/);
  assert.match(tabs, /<div id=\{FOCUS_TARGET\.eval\} className=\{`mb-5 \$\{mark\("eval"\) \?\? ""\}`\}>\s*<InternEvaluation/);
  assert.match(tabs, /id=\{FOCUS_TARGET\.employment\}/);
  const banner = read("components/people/ReminderFocusBanner.tsx");
  assert.match(banner, /role="status"/);
  assert.match(banner, /min-h-\[44px\]/);
  assert.match(banner, /prefers-reduced-motion: reduce/);
  const css = read("app/globals.css");
  assert.match(css, /\.reminder-glow \{ animation: reminder-glow 1\.4s ease-out 2; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.reminder-glow \{ animation: none; \}/);
  assert.match(read("middleware.ts"), /url\.searchParams\.set\("next", path \+ request\.nextUrl\.search\);/);
  assert.match(read("components/NotificationBell.tsx"), /intern_eval: "GraduationCap",/);
});

test("login ยังคืน query เดิมหลังล็อกอิน (localReturnPath)", () => {
  const P = load("lib/office-policy.ts", {}, { URL });
  assert.equal(P.localReturnPath("/people/a1?eval=2026-07-02&round=25&from=email", "/dashboard"), "/people/a1?eval=2026-07-02&round=25&from=email");
  assert.equal(P.localReturnPath("//evil.example.com/x", "/dashboard"), "/dashboard");
});

test("แถบแจ้ง: สีเหลือง text-brand ใช้เฉพาะบนพื้น bg-ink (คอนทราสต์ผ่าน)", () => {
  const b = read("components/people/ReminderFocusBanner.tsx");
  assert.match(b, /done \? "bg-mint-soft text-ink" : "bg-ink text-white"/);
  assert.match(b, /done \? "text-mint" : "text-brand"/);
});
