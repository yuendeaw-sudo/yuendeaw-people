// DATA-04 — เตือนประจำวันไม่ตกหล่น
// รันโค้ดจริงของ lib/reminders.ts กับฐานจำลองในหน่วยความจำ และตัวส่งอีเมลจำลอง
// fetch ถูกแทนด้วยตัวที่ throw ทุกครั้ง → พิสูจน์ว่าไม่มีการเรียกเครือข่าย/ส่งอีเมลจริง
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

let fetchCalls = 0;
const logged = [];
const fakeConsole = { error: (...a) => logged.push(a.join(" ")), log: () => {}, warn: () => {} };
const noFetch = () => { fetchCalls++; throw Error("network is not allowed in tests"); };
function load(file, deps = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (n) => { if (n in deps) return deps[n]; throw Error("Unexpected dependency: " + n); },
    Date, Math, Number, Array, Set, Map, Promise, Object, String, JSON, Error, fetch: noFetch, console: fakeConsole,
  });
  return exports;
}
const groups = load("lib/people-groups.ts");
const intern = load("lib/intern.ts");
const { loadEmail } = require("./site-url-dep.cjs"); // PPL-117: reminders.ts เรียก siteUrl จาก lib/email.ts
const R = load("lib/reminders.ts", {
  "@/lib/email": loadEmail(),
  "@/lib/people-groups": groups,
  "@/lib/intern": intern,
  "@/lib/utils": { formatThaiDate: (d) => `TH(${d})` },
});

// ---- ฐานจำลอง (รองรับเฉพาะ filter ที่ lib/reminders.ts ใช้ + ตัดที่ 1,000 แถว) ----
function fakeDb(seed, fail = {}) {
  const db = { app_users: [], employees: [], subscriptions: [], notifications: [], ...structuredClone(seed) };
  const get = (row, path) => path.split(".").reduce((v, k) => (Array.isArray(v) ? v[0] : v)?.[k], row);
  const admin = {
    inserts: 0,
    from(table) {
      const st = { filters: [], orders: [], from: 0, to: null };
      const b = {
        select() { return b; },
        eq(c, v) { st.filters.push((r) => get(r, c) === v); return b; },
        neq(c, v) { st.filters.push((r) => get(r, c) !== v); return b; },
        in(c, vs) { st.filters.push((r) => vs.includes(get(r, c))); return b; },
        is(c, v) { st.filters.push((r) => (get(r, c) ?? null) === v); return b; },
        not(c, op, v) { assert.equal(op, "is"); st.filters.push((r) => (get(r, c) ?? null) !== v); return b; },
        gte(c, v) { st.filters.push((r) => get(r, c) != null && get(r, c) >= v); return b; },
        lte(c, v) { st.filters.push((r) => get(r, c) != null && get(r, c) <= v); return b; },
        or(expr) {
          assert.equal(expr, "status.is.null,status.neq.cancelled");
          st.filters.push((r) => r.status == null || r.status !== "cancelled");
          return b;
        },
        order(c, o = {}) { st.orders.push([c, o.ascending !== false]); return b; },
        range(a, z) { st.from = a; st.to = z; return b; },
        async insert(rows) {
          admin.inserts++;
          for (const r of rows) db[table].push({ ...r, id: "n" + db[table].length, is_read: false, created_at: new Date().toISOString() });
          return { error: null };
        },
        then(res, rej) {
          if (fail[table]) return Promise.resolve({ data: null, error: { message: fail[table] } }).then(res, rej);
          let rows = db[table].filter((r) => st.filters.every((f) => f(r)));
          rows.sort((x, y) => { for (const [c, asc] of st.orders) { if (x[c] < y[c]) return asc ? -1 : 1; if (x[c] > y[c]) return asc ? 1 : -1; } return 0; });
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
const day = (s) => new Date(s + "T01:00:00Z"); // cron รัน 01:00 UTC
const emp = (id, key, status, extra = {}) => ({ id, first_name: "ทดสอบ " + id, nickname: id, status, employment_types: key ? { key } : null, ...extra });

test("เกณฑ์ตรวจรับ: 3 รายการครบกำหนดในสัปดาห์เดียว ได้ 3 แจ้งเตือน และรันซ้ำวันเดียวกันไม่เพิ่ม", async () => {
  const { db, admin } = fakeDb({
    app_users: [OWNER, MENTOR],
    subscriptions: [
      { id: "s1", service_name: "QA Fake A", renewal_date: "2027-01-05", status: "active" },
      { id: "s2", service_name: "QA Fake B", renewal_date: "2027-01-06", status: "active" },
      { id: "s3", service_name: "QA Fake C", renewal_date: "2027-01-07", status: null },
      { id: "s4", service_name: "QA Cancelled", renewal_date: "2027-01-06", status: "cancelled" },
    ],
  });
  const m = mockSender();
  const r1 = await R.runDailyReminders({ admin, today: day("2027-01-04"), send: m.send });
  assert.equal(r1.created, 3);
  assert.equal(db.notifications.length, 3);
  assert.deepEqual(db.notifications.map((n) => n.link).sort(), [
    "/subscriptions?item=s1&due=2027-01-05",
    "/subscriptions?item=s2&due=2027-01-06",
    "/subscriptions?item=s3&due=2027-01-07",
  ]);
  assert.equal(m.sent.length, 1, "1 อีเมลสรุปถึงเจ้าของ (ตัวจำลอง)");
  assert.equal(m.sent[0].to, "qa-owner@example.com");
  assert.match(m.sent[0].subject, /มี 3 เรื่อง/);

  const r2 = await R.runDailyReminders({ admin, today: day("2027-01-04"), send: m.send });
  assert.equal(r2.created, 0);
  assert.equal(db.notifications.length, 3);
  assert.equal(m.sent.length, 1, "รันซ้ำไม่มีอีเมลเพิ่ม");
  assert.equal(admin.inserts, 1);
});

test("ค่าบริการที่ครบทีหลังในเดือนเดียวกันยังได้เตือน (เดิมเงียบ 30 วันเพราะลิงก์ซ้ำ)", async () => {
  const { db, admin } = fakeDb({
    app_users: [OWNER],
    subscriptions: [
      { id: "s1", service_name: "A", renewal_date: "2027-01-05", status: "active" },
      { id: "s2", service_name: "B", renewal_date: "2027-01-20", status: "active" },
    ],
  });
  const m = mockSender();
  assert.equal((await R.runDailyReminders({ admin, today: day("2027-01-02"), send: m.send })).created, 1);
  assert.equal((await R.runDailyReminders({ admin, today: day("2027-01-03"), send: m.send })).created, 0);
  assert.equal((await R.runDailyReminders({ admin, today: day("2027-01-14"), send: m.send })).created, 1, "B เข้าช่วง 7 วันแล้วต้องเตือน");
  // รอบต่ออายุถัดไปของ A (เดือนหน้า) เป็นรอบใหม่
  db.subscriptions[0].renewal_date = "2027-02-05";
  assert.equal((await R.runDailyReminders({ admin, today: day("2027-02-01"), send: m.send })).created, 1);
});

test("ทดลองงานเลยกำหนด: เตือน และเตือนซ้ำทุก 7 วัน จนกว่าจะเปลี่ยนสถานะ", async () => {
  const { db, admin } = fakeDb({
    app_users: [OWNER],
    employees: [emp("p1", "probation", "active", { probation_end_date: "2026-12-20" })],
  });
  const m = mockSender();
  const d = (s) => R.runDailyReminders({ admin, today: day(s), send: m.send });
  assert.equal((await d("2026-12-25")).created, 1);
  assert.match(db.notifications[0].title, /ทดลองงานเลยกำหนด/);
  assert.match(db.notifications[0].body, /เลยมา 5 วัน/);
  assert.equal(db.notifications[0].link, "/people/p1?probation=2026-12-20&round=0");
  assert.equal((await d("2026-12-26")).created, 0, "วันเดียวกัน/รอบเดียวกันไม่ซ้ำ");
  assert.equal((await d("2026-12-26")).created, 0);
  assert.equal((await d("2026-12-27")).created, 1, "ครบ 7 วัน → รอบใหม่");
  assert.equal(db.notifications[1].link, "/people/p1?probation=2026-12-20&round=1");
  assert.equal((await d("2027-01-02")).created, 0);
  db.employees[0].employment_types = { key: "full_time" }; // HR สรุปผ่านแล้ว
  assert.equal((await d("2027-01-10")).created, 0, "พ้นทดลองงานแล้วหยุดเตือน");
});

test("ทดลองงานใกล้ครบ: เตือนครั้งเดียวต่อรอบ แล้วเมื่อเลยกำหนดเปลี่ยนเป็นเตือนเลยกำหนด", async () => {
  const { db, admin } = fakeDb({ app_users: [OWNER], employees: [emp("p2", "full_time", "probation", { probation_end_date: "2027-01-08" })] });
  const m = mockSender();
  const d = (s) => R.runDailyReminders({ admin, today: day(s), send: m.send });
  assert.equal((await d("2027-01-01")).created, 1);
  assert.equal(db.notifications[0].link, "/people/p2?probation=2027-01-08");
  assert.match(db.notifications[0].title, /ทดลองงานใกล้ครบ/);
  assert.equal((await d("2027-01-05")).created, 0);
  assert.equal((await d("2027-01-09")).created, 1);
  assert.match(db.notifications[1].title, /เลยกำหนด/);
});

test("นิยามทดลองงานตรงกับ lib/people-groups.ts (isOnProbation)", async () => {
  const { db, admin } = fakeDb({
    app_users: [OWNER],
    employees: [
      emp("a", "probation", "active", { probation_end_date: "2027-01-03" }), // ใช่ (ประเภท)
      emp("b", "full_time", "probation", { probation_end_date: "2027-01-03" }), // ใช่ (สถานะ)
      emp("c", "full_time", "active", { probation_end_date: "2026-06-01" }), // ผ่านไปแล้ว ไม่ใช่
      emp("d", "probation", "alumni", { probation_end_date: "2026-12-01" }), // ศิษย์เก่า ไม่ใช่
      emp("e", "probation", "inactive", { probation_end_date: "2027-01-02" }), // ออกแล้ว ไม่ใช่
      emp("f", "probation", "active", { probation_end_date: "2027-01-30" }), // ยังไม่ถึง 7 วัน
      emp("g", "probation", "active", { probation_end_date: null }),
    ],
  });
  await R.runDailyReminders({ admin, today: day("2027-01-01"), send: mockSender().send });
  assert.deepEqual(db.notifications.map((n) => n.link.split("?")[0]).sort(), ["/people/a", "/people/b"]);
});

test("SNOW: full_time+active ที่วันครบยังไม่ถึง ได้เตือนใกล้ครบ แต่เลยกำหนดแล้วไม่เตือนซ้ำ", async () => {
  const { db, admin } = fakeDb({
    app_users: [OWNER],
    employees: [
      emp("ft", "full_time", "active", { probation_end_date: "2027-01-05" }), // ใกล้ครบ → เตือน
      emp("nt", null, "active", { probation_end_date: "2027-01-04" }), // ไม่มีประเภท → เตือน
      emp("al", "full_time", "alumni", { probation_end_date: "2027-01-05" }), // ศิษย์เก่า → ไม่เตือน
      emp("in", "full_time", "inactive", { probation_end_date: "2027-01-05" }), // ออกแล้ว → ไม่เตือน
    ],
  });
  const m = mockSender();
  const d = (s) => R.runDailyReminders({ admin, today: day(s), send: m.send });
  const r = await d("2027-01-01");
  assert.equal(r.created, 2);
  assert.deepEqual(db.notifications.map((n) => n.link).sort(), ["/people/ft?probation=2027-01-05", "/people/nt?probation=2027-01-04"]);
  assert.ok(db.notifications.every((n) => n.title.startsWith("ทดลองงานใกล้ครบ")));
  // เลยกำหนดไปแล้ว: ไม่ได้อยู่ระหว่างทดลองงาน (full_time+active) → ไม่เตือนซ้ำ
  assert.equal((await d("2027-01-08")).created, 0);
  assert.equal((await d("2027-01-15")).created, 0);
  assert.equal(db.notifications.length, 2);
  // เทียบ: ถ้ายังเป็นสถานะทดลองงาน เลยกำหนดแล้วเตือนซ้ำ
  db.employees[0].status = "probation";
  const late = await d("2027-01-15");
  assert.equal(late.created, 1);
  assert.equal(db.notifications.at(-1).link, "/people/ft?probation=2027-01-05&round=1");
});

test("อ่านเจ้าของไม่ได้ → คืน error ไม่บันทึก ไม่ส่ง และมี log", async () => {
  logged.length = 0;
  const { db, admin } = fakeDb({ app_users: [OWNER], subscriptions: [{ id: "s1", service_name: "A", renewal_date: "2027-01-03" }] }, { app_users: "boom-owner" });
  const m = mockSender();
  const r = await R.runDailyReminders({ admin, today: day("2027-01-01"), send: m.send });
  assert.match(r.error, /owners: boom-owner/);
  assert.equal(db.notifications.length, 0);
  assert.equal(m.sent.length, 0);
  assert.ok(logged.some((l) => l.includes("boom-owner")));
});

test("อ่านค่าบริการไม่ได้ → ยังเตือนทดลองงาน แต่คืน error และมี log (ไม่ข้ามเงียบ)", async () => {
  logged.length = 0;
  const { db, admin } = fakeDb(
    { app_users: [OWNER], employees: [emp("p9", "probation", "active", { probation_end_date: "2027-01-03" })] },
    { subscriptions: "boom-subs" }
  );
  const r = await R.runDailyReminders({ admin, today: day("2027-01-01"), send: mockSender().send });
  assert.equal(r.created, 1);
  assert.match(r.error, /subscriptions: boom-subs/);
  assert.equal(db.notifications[0].link, "/people/p9?probation=2027-01-03");
  assert.ok(logged.some((l) => l.includes("boom-subs")));
  // ไม่มีอะไรใหม่ แต่อ่านไม่ได้ ก็ยังคืน error
  const again = await R.runDailyReminders({ admin, today: day("2027-01-01"), send: mockSender().send });
  assert.equal(again.created, 0);
  assert.match(again.error, /boom-subs/);
});

test("อีเมลสรุป: ชื่อเล่นและชื่อบริการถูก escape ไม่กลายเป็น HTML", async () => {
  const { admin } = fakeDb({
    app_users: [OWNER],
    employees: [emp("x", "probation", "active", { nickname: '<img src=x onerror="a()">', probation_end_date: "2027-01-03" })],
    subscriptions: [{ id: "s2", service_name: "A&B <script>", renewal_date: "2027-01-03" }],
  });
  const m = mockSender();
  await R.runDailyReminders({ admin, today: day("2027-01-01"), send: m.send });
  assert.equal(m.sent.length, 1);
  const html = m.sent[0].html;
  // PPL-84: อีเมลใหม่มีโลโก้ <img> ของเราเอง 1 รูป แต่ <img> จากชื่อเล่นต้องไม่หลุด
  assert.equal((html.match(/<img/g) || []).length, 1, html);
  assert.ok(!html.includes("<img src=x"), html);
  assert.ok(!/onerror="/.test(html), html);
  assert.ok(!html.includes("<script>"), html);
  assert.ok(html.includes("&lt;img src=x onerror=&quot;a()&quot;&gt;"));
  assert.ok(html.includes("A&amp;B &lt;script&gt;"));
  assert.equal(R.escapeHtml(`<a href='x'>&</a>`), "&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;");
});

test("น้องฝึก: เตือนพี่เลี้ยง+เจ้าของ ไม่ซ้ำคนเดียวกัน และเลยกำหนดเตือนซ้ำเป็นรอบ", async () => {
  const internRow = (id, mentor) => ({
    id, first_name: id, nickname: id, start_date: "2026-11-20", status: "intern", stipend_start_date: null,
    employment_types: { key: "intern" }, manager: mentor ? { user_id: mentor } : null,
  });
  const { db, admin } = fakeDb({ app_users: [OWNER, MENTOR], employees: [internRow("i1", MENTOR.id), internRow("i2", OWNER.id)] });
  const m = mockSender();
  const d = (s) => R.runDailyReminders({ admin, today: day(s), send: m.send });
  const r = await d("2026-12-25"); // กำหนดประเมิน 2026-12-20 เลยมาแล้ว
  assert.equal(r.created, 3, "i1: พี่เลี้ยง+เจ้าของ, i2: เจ้าของ (เป็นพี่เลี้ยงด้วย) ครั้งเดียว");
  assert.ok(db.notifications.every((n) => n.link.endsWith("?eval=2026-12-20&round=0")));
  assert.equal((await d("2026-12-26")).created, 0);
  assert.equal((await d("2026-12-27")).created, 3, "เลยกำหนดครบ 7 วัน → เตือนรอบใหม่");
  assert.equal(m.sent.filter((s) => s.to === MENTOR.email).length, 0, "อีเมลสรุปส่งเฉพาะเจ้าของเหมือนเดิม");
});

test("ไม่มีเรื่องใหม่ → ไม่บันทึก ไม่ส่งอีเมล และไม่มีการเรียกเครือข่าย", async () => {
  const { db, admin } = fakeDb({ app_users: [OWNER] });
  const m = mockSender();
  const r = await R.runDailyReminders({ admin, today: day("2027-01-01"), send: m.send });
  assert.equal(r.created, 0);
  assert.equal(db.notifications.length, 0);
  assert.equal(m.sent.length, 0);
  assert.equal(fetchCalls, 0, "ไม่มี fetch ระหว่างเทสต์ทั้งหมด");
});

test("ฟังก์ชันช่วย: overdueRound / reminderKey / filterFresh", () => {
  assert.equal(R.overdueRound("2026-12-20", "2026-12-20"), 0);
  assert.equal(R.overdueRound("2026-12-20", "2026-12-26"), 0);
  assert.equal(R.overdueRound("2026-12-20", "2026-12-27"), 1);
  const a = { user_id: "u", kind: "k", link: "/x?item=1&due=2027-01-01" };
  const b = { ...a, link: "/x?item=2&due=2027-01-01" };
  assert.equal(R.filterFresh([a, b], [a]).length, 1);
  assert.equal(R.reminderKey(a), "u|k|/x?item=1&due=2027-01-01");
});

const route = fs.readFileSync("app/api/cron/notifications/route.ts", "utf8");
test("route: ใช้ runDailyReminders, ส่งอีเมลเฉพาะเมื่อมี RESEND_API_KEY+RESEND_FROM, สิทธิ์เรียกเหมือนเดิม", () => {
  // PPL-106: send ห่อ sendEmail เดิมเพื่อนับผลต่อรอบ · ไม่มี RESEND_* → ข้าม (นับ skipped) ไม่ส่ง
  assert.match(route, /runDailyReminders\(\{\s*admin: createAdminClient\(\),\s*today: new Date\(\),\s*send: \(to, subject, html\) => sendEmail\(to, subject, html, mail\),\s*\}\)/);
  assert.match(route, /if \(!key \|\| !from\) \{\s*stats\.skipped\+\+;\s*return;\s*\}/);
  assert.match(route, /const secret = process\.env\.CRON_SECRET;/);
  assert.match(route, /return !!ctx\?\.isOwner;/);
  assert.equal((route.match(/fetch\(/g) || []).length, 1, "มี fetch จุดเดียว (Resend) เหมือนเดิม");
});

test("ไม่มี migration ใหม่ และ lib/reminders.ts ไม่เพิ่มช่องในตาราง notifications", () => {
  const src = fs.readFileSync("lib/reminders.ts", "utf8");
  const ins = src.match(/insert\(fresh\)/g) || [];
  assert.equal(ins.length, 1);
  assert.deepEqual(Object.keys(R.buildReminders({ todayYmd: "2027-01-01", owners: [OWNER], probation: [], interns: [], subs: [{ id: "s", service_name: "x", renewal_date: "2027-01-02" }] })[0]).sort(), ["body", "kind", "link", "title", "user_id"]);
});

// ---- PPL-81: route log 1 บรรทัดต่อรอบ มีแค่ตัวเลข {created, scanned, digests, ms} ----
// รัน route.ts จริง (transpile) กับฐานจำลองด้านบน · CRON_SECRET เป็นค่าปลอมในเทสต์ · ไม่มี RESEND_* → ไม่ส่งอีเมล · fetch ถูกบล็อก
const FAKE_SECRET = "ppl81-fake-secret";
function loadRoute({ admin, reminders = R, env = { CRON_SECRET: FAKE_SECRET } }) {
  const js = ts.transpileModule(fs.readFileSync("app/api/cron/notifications/route.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const info = [];
  const errors = [];
  const routeConsole = {
    info: (...a) => info.push(a.join(" ")),
    log: (...a) => info.push(a.join(" ")),
    warn: (...a) => info.push(a.join(" ")),
    error: (...a) => errors.push(a.join(" ")),
  };
  const deps = {
    "@/lib/auth": { getAccessContext: async () => null },
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/reminders": reminders,
  };
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (n) => { if (n in deps) return deps[n]; throw Error("Unexpected dependency: " + n); },
    Date, Math, Number, Array, Set, Map, Promise, Object, String, JSON, Error, URL, Response,
    fetch: noFetch, console: routeConsole, process: { env },
  });
  // ข้อความ error เดิมของ lib/reminders.ts ไปที่ fakeConsole ของไฟล์นี้ (logged)
  return { GET: exports.GET, info, errors };
}
const cronReq = (secret = FAKE_SECRET) =>
  new Request("https://example.test/api/cron/notifications", { headers: secret ? { authorization: `Bearer ${secret}` } : {} });
const SUMMARY = "[reminders] summary ";
function summaryOf(info) {
  const lines = info.filter((l) => l.startsWith("[reminders]"));
  assert.equal(lines.length, 1, "log สรุป 1 บรรทัดต่อรอบ: " + JSON.stringify(info));
  assert.ok(lines[0].startsWith(SUMMARY), lines[0]);
  assert.ok(!lines[0].includes("\n"));
  const obj = JSON.parse(lines[0].slice(SUMMARY.length));
  // PPL-91: เพิ่ม ok (true/false) · ตัวเลขที่ไม่รู้ (รอบ throw ก่อนได้ผล) เป็น null · ms เป็นตัวเลขเสมอ
  // PPL-106: เพิ่มผลส่งอีเมลจริง digests_sent/failed/skipped + fail_status/fail_types (รหัสเท่านั้น)
  assert.deepEqual(Object.keys(obj), ["ok", "created", "scanned", "digests", "digests_sent", "digests_failed", "digests_skipped", "fail_status", "fail_types", "ms"], "มีเฉพาะ key ที่กำหนด");
  for (const k of ["digests_sent", "digests_failed", "digests_skipped"]) assert.ok(Number.isInteger(obj[k]) && obj[k] >= 0, `${k} ต้องเป็นตัวเลข: ${obj[k]}`);
  for (const k of ["fail_status", "fail_types"]) for (const [c, n] of Object.entries(obj[k])) assert.ok(/^[a-z0-9_]{1,40}$/.test(c) && Number.isInteger(n) && n > 0, `${k} มีแค่รหัส: ${c}`);
  assert.equal(typeof obj.ok, "boolean");
  assert.ok(Number.isInteger(obj.ms) && obj.ms >= 0, `ms ต้องเป็นตัวเลข: ${obj.ms}`);
  for (const k of ["created", "scanned", "digests"]) assert.ok(obj[k] === null || (Number.isInteger(obj[k]) && obj[k] >= 0), `${k} ต้องเป็นตัวเลขหรือ null: ${obj[k]}`);
  return { line: lines[0], obj };
}
const PII = ["qa-owner@example.com", "u-owner", "ppl81-nick", "ทดสอบ ppl81", "PPL81-Service", "s81", "/people/", "@"];

test("PPL-81: รอบปกติ → 200 และ log 1 บรรทัด มีแค่ created/scanned/digests/ms ตรงกับผล ไม่มีชื่อ อีเมล id หรือเนื้อหา", async () => {
  const before = fetchCalls;
  const soon = R.addDaysYmd(R.ymd(new Date()), 2); // route ใช้ new Date() จริง จึงตั้งวันครบเป็น "อีก 2 วัน"
  const { db, admin } = fakeDb({
    app_users: [OWNER],
    employees: [emp("ppl81", "probation", "active", { nickname: "ppl81-nick", probation_end_date: soon })],
    subscriptions: [{ id: "s81", service_name: "PPL81-Service", renewal_date: soon }],
  });
  const { GET, info, errors } = loadRoute({ admin });
  const res = await GET(cronReq());
  assert.equal(res.status, 200);
  const body = await res.json();
  const { line, obj } = summaryOf(info);
  assert.equal(obj.created, body.created);
  assert.equal(obj.scanned, body.scanned);
  assert.equal(obj.digests, body.digests);
  assert.equal(obj.created, 2);
  assert.equal(obj.digests, 1);
  assert.equal(obj.ok, true, "PPL-91: รอบปกติ ok:true");
  assert.equal(db.notifications.length, 2);
  for (const s of PII) assert.ok(!line.includes(s), `log ต้องไม่มี ${s}: ${line}`);
  for (const n of db.notifications) for (const v of [n.title, n.body, n.link, n.user_id]) assert.ok(!line.includes(v));
  assert.equal(errors.length, 0);
  assert.equal(fetchCalls, before, "ไม่มี RESEND_* → ไม่เรียกเครือข่าย");
});

test("PPL-81: ผลมี field อื่นหรือค่าไม่ใช่ตัวเลข → log ยังมีแค่ 4 key ตัวเลข ไม่หลุด", async () => {
  const leaky = {
    runDailyReminders: async () => ({
      created: 3, scanned: "7", digests: NaN, error: "boom qa-x@example.com", email: "qa-x@example.com", user_id: "u-x", items: [{ title: "secret title" }],
    }),
  };
  const { GET, info } = loadRoute({ admin: {}, reminders: leaky });
  const res = await GET(cronReq());
  assert.equal(res.status, 500, "มี error ยังตอบ 500 เหมือนเดิม");
  const { line, obj } = summaryOf(info);
  assert.equal(obj.created, 3);
  assert.equal(obj.scanned, 0);
  assert.equal(obj.digests, 0);
  assert.equal(obj.ok, false, "PPL-91: ผลมี error → ok:false");
  for (const s of ["qa-x", "u-x", "secret title", "boom", "error", "email", "items"]) assert.ok(!line.includes(s), line);
});

test("PPL-81: รอบที่อ่านเจ้าของไม่ได้ → ยังตอบ 500 พร้อม error และ log error แบบเดิม + log สรุปตัวเลขเป็น 0", async () => {
  logged.length = 0;
  const { db, admin } = fakeDb({ app_users: [OWNER] }, { app_users: "boom-owner" });
  const { GET, info } = loadRoute({ admin });
  const res = await GET(cronReq());
  assert.equal(res.status, 500);
  const body = await res.json();
  assert.match(body.error, /owners: boom-owner/);
  assert.ok(logged.some((l) => l.startsWith("[reminders] read failed") && l.includes("boom-owner")), "log error เดิมยังอยู่");
  const { line, obj } = summaryOf(info);
  assert.deepEqual(obj.created + obj.scanned + obj.digests, 0);
  assert.equal(obj.ok, false, "PPL-91: อ่านเจ้าของไม่ได้ → ok:false");
  assert.ok(!line.includes("boom-owner"), "ข้อความ error ไม่ลงบรรทัดสรุป");
  assert.equal(db.notifications.length, 0);
});

test("PPL-81: ไม่มีสิทธิ์ → 403 เหมือนเดิม ไม่รันและไม่มี log สรุป", async () => {
  let ran = 0;
  const { GET, info } = loadRoute({ admin: {}, reminders: { runDailyReminders: async () => { ran++; return { created: 0, scanned: 0, digests: 0 }; } } });
  const res = await GET(cronReq("wrong"));
  assert.equal(res.status, 403);
  assert.equal(ran, 0);
  assert.equal(info.length, 0);
});

// ---- PPL-91: บรรทัดสรุปพิมพ์ทุกรอบ แม้ runDailyReminders throw กลางทาง ----
// error เดิมยังหลุดออกจาก GET (Next/Vercel บันทึกและตอบ 500 เหมือนเดิม) · บรรทัดสรุปไม่มีข้อความ error ชื่อ อีเมล หรือ id
const BOOM = "boom ppl91 qa-x@example.com u-ppl91 ทดสอบ ppl91";
test("PPL-91: runDailyReminders throw → ยัง throw error ตัวเดิมออกจาก GET + มีบรรทัดสรุป ok:false ตัวเลขเป็น null ms เป็นตัวเลข", async () => {
  const err = new Error(BOOM);
  const { GET, info, errors } = loadRoute({ admin: {}, reminders: { runDailyReminders: async () => { throw err; } } });
  await assert.rejects(GET(cronReq()), (e) => e === err, "error ตัวเดิมหลุดออกไปเหมือนเดิม (ไม่ถูกกลืน ไม่ถูกแปลงเป็น 200)");
  const { line, obj } = summaryOf(info);
  assert.deepEqual({ ...obj, ms: 0 }, { ok: false, created: null, scanned: null, digests: null, digests_sent: 0, digests_failed: 0, digests_skipped: 0, fail_status: {}, fail_types: {}, ms: 0 });
  for (const s of ["boom", "ppl91", "qa-x", "@", "u-ppl91", "ทดสอบ", "error", "Error"]) assert.ok(!line.includes(s), `บรรทัดสรุปต้องไม่มี ${s}: ${line}`);
  assert.equal(errors.length, 0, "route ไม่ log error เพิ่มเอง (Vercel บันทึกจาก error ที่หลุดออกไป)");
  console.log("example log line (throw):", line);
});

test("PPL-91: throw หลังใช้เวลาไป · ms นับจริง (ไม่ใช่ null)", async () => {
  const realNow = Date.now;
  let t = 1_000_000;
  const { GET, info } = loadRoute({ admin: {}, reminders: { runDailyReminders: async () => { t += 1234; throw new Error("x"); } } });
  Date.now = () => t;
  try { await assert.rejects(GET(cronReq())); } finally { Date.now = realNow; }
  assert.equal(summaryOf(info).obj.ms, 1234);
});

test("PPL-91: createAdminClient throw (เช่นไม่มีค่า env) → ยัง throw เหมือนเดิม + มีบรรทัดสรุป ok:false", async () => {
  const err = new Error("missing env ppl91");
  const js = { runDailyReminders: async () => ({ created: 0, scanned: 0, digests: 0 }) };
  // โหลด route ด้วย createAdminClient ที่ throw
  const src = ts.transpileModule(fs.readFileSync("app/api/cron/notifications/route.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const info = [], exports = {};
  vm.runInNewContext(src, {
    exports, Date, Math, Number, Object, String, JSON, Error, URL, Response, fetch: noFetch,
    console: { info: (...a) => info.push(a.join(" ")), error: () => {} }, process: { env: { CRON_SECRET: FAKE_SECRET } },
    require: (n) => ({ "@/lib/auth": { getAccessContext: async () => null }, "@/lib/supabase/admin": { createAdminClient: () => { throw err; } }, "@/lib/reminders": js })[n],
  });
  await assert.rejects(exports.GET(cronReq()), (e) => e === err);
  const { line, obj } = summaryOf(info);
  assert.equal(obj.ok, false);
  assert.equal(obj.created, null);
  assert.ok(!line.includes("missing env"));
});

test("PPL-91: บรรทัดสรุปของรอบปกติ/รอบมี error/รอบ throw เป็นรูปเดียวกัน (5 key) · 403 ยังไม่มีบรรทัดสรุป", async () => {
  const run = async (fn) => { const { GET, info } = loadRoute({ admin: {}, reminders: { runDailyReminders: fn } }); try { await GET(cronReq()); } catch { /* the throw case */ } return summaryOf(info).obj; };
  const ok = await run(async () => ({ created: 1, scanned: 2, digests: 1 }));
  const bad = await run(async () => ({ created: 0, scanned: 0, digests: 0, error: "x" }));
  const thrown = await run(async () => { throw new Error("x"); });
  assert.deepEqual([ok.ok, bad.ok, thrown.ok], [true, false, false]);
  assert.deepEqual([ok.created, bad.created, thrown.created], [1, 0, null]);
  console.log("example log line (ok):", SUMMARY + JSON.stringify({ ...ok, ms: 0 }), "· ms set to 0 for the example");
  const { GET, info } = loadRoute({ admin: {}, reminders: { runDailyReminders: async () => { throw new Error("never"); } } });
  assert.equal((await GET(cronReq("wrong"))).status, 403);
  assert.equal(info.length, 0);
});

test("PPL-91 static: try/finally รอบ runDailyReminders · ไม่มี catch ที่กลืน error · สถานะ 500/200 เดิม", () => {
  const src = fs.readFileSync("app/api/cron/notifications/route.ts", "utf8");
  assert.match(src, /try \{\s*result = await runDailyReminders\(/);
  assert.match(src, /\} finally \{[\s\S]*console\.info\("\[reminders\] summary"/);
  assert.doesNotMatch(src, /\bcatch \(/, "ไม่มี catch (e) ใน route: error หลุดออกไปเหมือนเดิม");
  assert.match(src, /if \("error" in result && result\.error\) return Response\.json\(result, \{ status: 500 \}\);/);
  assert.match(src, /return new Response\("forbidden", \{ status: 403 \}\);/);
});
