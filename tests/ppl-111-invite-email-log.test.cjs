// PPL-111 — /api/invite ส่งอีเมลเชิญผ่าน sendEmail (lib/email.ts) · ส่งไม่ผ่าน → log รหัสอย่างเดียว
// + lib/email.ts อ่าน body ตอน Resend ตอบไม่ใช่ 2xx แบบมีเวลาจำกัด
// รัน route และ lib/email.ts จริง (transpile) · fetch / auth / ฐานข้อมูล เป็นตัวจำลองทั้งหมด
// คีย์ ผู้ส่ง ชื่อ อีเมล เป็นค่าปลอม · ไม่ใช้เครือข่ายจริง ไม่ส่งอีเมล
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const tx = (src) => ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const EMAIL_SRC = fs.readFileSync("lib/email.ts", "utf8");
const ROUTE_SRC = fs.readFileSync("app/api/invite/route.ts", "utf8");
const EMAIL_JS = tx(EMAIL_SRC);
const ROUTE_JS = tx(ROUTE_SRC);

const FAKE_KEY = "re_ppl111_fake_key_0000";
const FAKE_FROM = "QA Sender <qa-sender@example.test>";
const SITE = "https://qa-site.example.test";
const ENV = { RESEND_API_KEY: FAKE_KEY, RESEND_FROM: FAKE_FROM, NEXT_PUBLIC_SITE_URL: SITE };
const EMP = { id: "qa-emp-id-111", first_name: "QAFirst", nickname: "QANick", email: "qa-employee@example.test", user_id: null };
const SUBJECT = "คุณได้รับเชิญเข้าใช้งาน YuenDeaw People OS 💛";
// ห้ามโผล่ใน log ทุกบรรทัด: คีย์ ผู้ส่ง ผู้รับ ชื่อ ลิงก์เชิญ หัวเรื่อง เนื้อหา ข้อความ error ดิบ รหัสพนักงาน
const PRIVATE = [FAKE_KEY, "re_", "Bearer", "QA Sender", "qa-sender", "qa-employee", "@", "QAFirst", "QANick", "qa-site", "http", "YuenDeaw", "เชิญ", "<", "domain is not verified", "ECONNRESET", "qa-emp-id"];

const OWNER = { userId: "qa-user", email: "qa-owner@example.test", fullName: null, isOwner: true, employeeId: null, perms: new Set() };

function timers() {
  const pending = new Set();
  return {
    pending,
    setTimeout: (fn, ms) => { const h = setTimeout(() => { pending.delete(h); fn(); }, ms); pending.add(h); return h; },
    clearTimeout: (h) => { pending.delete(h); clearTimeout(h); },
  };
}
function sandbox({ env, fetch, logs, t }) {
  const push = (k) => (...a) => logs[k].push(a.join(" "));
  return {
    Set, Array, Object, String, Number, JSON, Error, Promise, Date, Response, Request,
    setTimeout: t.setTimeout, clearTimeout: t.clearTimeout,
    fetch, process: { env },
    console: { info: push("info"), log: push("log"), warn: push("warn"), error: push("error"), debug: push("debug") },
  };
}
function newLogs() { return { info: [], log: [], warn: [], error: [], debug: [] }; }

function loadEmail({ env = ENV, fetch }) {
  const logs = newLogs();
  const t = timers();
  const exports = {};
  vm.runInNewContext(EMAIL_JS, { ...sandbox({ env, fetch, logs, t }), exports, require: (n) => { throw Error("Unexpected dependency: " + n); } });
  return { sendEmail: exports.sendEmail, logs, all: () => Object.values(logs).flat(), t };
}

function fakeAdmin(emp) {
  const ops = [];
  return {
    ops,
    from(table) {
      return {
        select(cols) {
          return { eq(col, val) { return { maybeSingle: async () => { ops.push(["select", table, cols, col, val]); return { data: emp }; } }; } };
        },
        update(patch) {
          return { eq: async (col, val) => { ops.push(["update", table, Object.keys(patch), col, val]); return { error: null }; } };
        },
      };
    },
  };
}

function loadRoute({ env = ENV, fetch, ctx = OWNER, emp = EMP, src = ROUTE_JS }) {
  const logs = newLogs();
  const t = timers();
  const box = sandbox({ env, fetch, logs, t });
  const email = {};
  vm.runInNewContext(EMAIL_JS, { ...box, exports: email, require: (n) => { throw Error("Unexpected dependency: " + n); } });
  const admin = fakeAdmin(emp);
  const deps = {
    "@/lib/auth": { getAccessContext: async () => ctx },
    "@/lib/permissions": { can: (c, m, a) => c.isOwner || c.perms.has(`${m}:${a}`) },
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/email": email,
  };
  const exports = {};
  vm.runInNewContext(src, { ...box, exports, require: (n) => { if (!(n in deps)) throw Error("Unexpected dependency: " + n); return deps[n]; } });
  const post = (body = { employeeId: EMP.id }) =>
    exports.POST(new Request("http://localhost/api/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  return { post, logs, all: () => Object.values(logs).flat(), admin, t };
}

function fakeFetch(reply) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return reply(calls.length); };
  return { calls, fn };
}
const json = (status, obj) => new Response(JSON.stringify(obj), { status });
function noPrivate(lines) {
  for (const l of lines) for (const s of PRIVATE) assert.ok(!l.includes(s), `log ต้องไม่มี ${s}: ${l}`);
}
function oneWarn(r) {
  const lines = r.all();
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.equal(r.logs.warn.length, 1, "เป็นระดับ warning");
  noPrivate(lines);
  return r.logs.warn[0];
}

const INVITE_TEXT =
  `สวัสดีค่ะ QANick 🎉\n` +
  `คุณได้รับเชิญเข้าใช้งาน YuenDeaw People OS\n\n` +
  `1. เข้า ${SITE}\n` +
  `2. กด "เข้าสู่ระบบด้วย Google"\n` +
  `3. เลือกบัญชี Google ของอีเมล: qa-employee@example.test\n\n` +
  `แล้วเจอกันในระบบนะคะ 💛`;

// ค่าที่ route ตอบกลับ: key ครบ 5 ตัวตามลำดับเดิม ค่าเดิม
async function okBody(res, { emailed, alreadyJoined = false }) {
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ["ok", "emailed", "alreadyJoined", "inviteText", "email"]);
  assert.deepEqual(body, { ok: true, emailed, alreadyJoined, inviteText: INVITE_TEXT, email: EMP.email });
}
// payload ไป Resend เหมือนเดิม: {from,to,subject,html} to เป็น string ไม่มี reply_to ไม่มี kind
function sameInvitePayload(calls) {
  assert.equal(calls.length, 1, "1 ครั้ง ไม่ retry");
  const c = calls[0];
  assert.equal(c.url, "https://api.resend.com/emails");
  assert.equal(c.init.method, "POST");
  assert.deepEqual({ ...c.init.headers }, { Authorization: `Bearer ${FAKE_KEY}`, "Content-Type": "application/json" });
  assert.deepEqual(Object.keys(c.body), ["from", "to", "subject", "html"]);
  assert.equal(c.body.from, FAKE_FROM);
  assert.equal(c.body.to, EMP.email);
  assert.equal(c.body.subject, SUBJECT);
  assert.ok(c.body.html.startsWith('<div style="font-family:sans-serif;line-height:1.7;color:#1a1a1a">\n            <h2>สวัสดี QANick 🎉</h2>'));
  assert.ok(c.body.html.includes(`<li>เข้า <a href="${SITE}">${SITE}</a></li>`));
  assert.ok(c.body.html.includes("<li>เลือกบัญชี Google ของอีเมล <b>qa-employee@example.test</b></li>"));
  assert.ok(c.body.html.endsWith("ทีม People, ยืนเดี่ยว</p>\n          </div>"));
}

test("PPL-111 invite ส่งสำเร็จ → emailed true, Resend 1 ครั้ง payload เดิม, ไม่มี log, บันทึก invited_at", async () => {
  const f = fakeFetch(() => json(200, { id: "qa-msg-id" }));
  const r = loadRoute({ fetch: f.fn });
  await okBody(await r.post(), { emailed: true });
  sameInvitePayload(f.calls);
  assert.deepEqual(r.all(), []);
  assert.deepEqual(r.admin.ops, [
    ["select", "employees", "id, first_name, nickname, email, user_id", "id", EMP.id],
    ["update", "employees", ["invited_at"], "id", EMP.id],
  ]);
  assert.equal(r.t.pending.size, 0);
});

test("PPL-111 invite Resend 403 → emailed false + log 1 บรรทัด kind employee_invite", async () => {
  const f = fakeFetch(() => json(403, { statusCode: 403, name: "validation_error", message: "The yuendeaw.com domain is not verified qa-employee@example.test" }));
  const r = loadRoute({ fetch: f.fn });
  await okBody(await r.post(), { emailed: false });
  sameInvitePayload(f.calls);
  const line = oneWarn(r);
  assert.equal(line, '[email] send failed {"kind":"employee_invite","status":403,"type":"validation_error"}');
  assert.equal(r.t.pending.size, 0, "ล้าง timer แล้ว");
  console.log("example (invite 403):", line);
});

test("PPL-111 invite network error → emailed false ไม่ throw ไม่ retry, status network", async () => {
  const f = fakeFetch(() => { throw new Error("connect ECONNRESET qa-employee@example.test " + FAKE_KEY); });
  const r = loadRoute({ fetch: f.fn });
  await okBody(await r.post(), { emailed: false });
  assert.equal(f.calls.length, 1);
  assert.equal(oneWarn(r), '[email] send failed {"kind":"employee_invite","status":"network","type":"network_error"}');
});

test("PPL-111 invite ไม่มี RESEND_API_KEY หรือ RESEND_FROM → ไม่เรียก Resend, emailed false, missing_config", async () => {
  for (const env of [{ RESEND_FROM: FAKE_FROM, NEXT_PUBLIC_SITE_URL: SITE }, { RESEND_API_KEY: FAKE_KEY, NEXT_PUBLIC_SITE_URL: SITE }, { NEXT_PUBLIC_SITE_URL: SITE }]) {
    const f = fakeFetch(() => { throw Error("must not fetch"); });
    const r = loadRoute({ env, fetch: f.fn });
    await okBody(await r.post(), { emailed: false });
    assert.equal(f.calls.length, 0);
    assert.equal(oneWarn(r), '[email] send failed {"kind":"employee_invite","status":"skipped","type":"missing_config"}');
  }
});

test("PPL-111 invite คนที่เข้าระบบแล้ว (user_id) → ไม่เรียก Resend ไม่ log, alreadyJoined true (มีหรือไม่มีคีย์)", async () => {
  for (const env of [ENV, { NEXT_PUBLIC_SITE_URL: SITE }]) {
    const f = fakeFetch(() => { throw Error("must not fetch"); });
    const r = loadRoute({ env, fetch: f.fn, emp: { ...EMP, user_id: "qa-linked-user" } });
    await okBody(await r.post(), { emailed: false, alreadyJoined: true });
    assert.equal(f.calls.length, 0);
    assert.deepEqual(r.all(), []);
  }
});

test("PPL-111 invite ทางออกก่อนส่ง (401 / 403 / 400 / 404 / no_email) เหมือนเดิม ไม่เรียก Resend ไม่ log", async () => {
  const noFetch = () => fakeFetch(() => { throw Error("must not fetch"); });
  const cases = [
    { opts: { ctx: null }, status: 401, text: "unauthorized" },
    { opts: { ctx: { ...OWNER, isOwner: false, perms: new Set(["people:view"]) } }, status: 403, text: "forbidden" },
    { opts: {}, body: {}, status: 400, text: "employeeId required" },
    { opts: { emp: null }, status: 404, text: "not found" },
    { opts: { emp: { ...EMP, email: null } }, status: 400, json: { ok: false, reason: "no_email" } },
  ];
  for (const c of cases) {
    const f = noFetch();
    const r = loadRoute({ fetch: f.fn, ...c.opts });
    const res = await r.post(c.body);
    assert.equal(res.status, c.status);
    if (c.json) assert.deepEqual(await res.json(), c.json);
    else assert.equal(await res.text(), c.text);
    assert.equal(f.calls.length, 0);
    assert.deepEqual(r.all(), []);
  }
  // สิทธิ์ people:edit (ไม่ใช่ owner) ยังเชิญได้เหมือนเดิม
  const f = fakeFetch(() => json(200, {}));
  const r = loadRoute({ fetch: f.fn, ctx: { ...OWNER, isOwner: false, perms: new Set(["people:edit"]) } });
  await okBody(await r.post(), { emailed: true });
});

test("PPL-111 invite ชื่อ: nickname ก่อน first_name · ไม่มีทั้งคู่ → ค่าว่าง (เหมือนเดิม)", async () => {
  const f = fakeFetch(() => json(200, {}));
  const r = loadRoute({ fetch: f.fn, emp: { ...EMP, nickname: null } });
  const body = await (await r.post()).json();
  assert.ok(body.inviteText.startsWith("สวัสดีค่ะ QAFirst 🎉\n"));
  assert.ok(f.calls[0].body.html.includes("<h2>สวัสดี QAFirst 🎉</h2>"));
  const f2 = fakeFetch(() => json(200, {}));
  const r2 = loadRoute({ fetch: f2.fn, emp: { ...EMP, nickname: "", first_name: null } });
  const body2 = await (await r2.post()).json();
  assert.ok(body2.inviteText.startsWith("สวัสดีค่ะ  🎉\n"));
});

// PPL-113 (ข้อเสนอ SNOW PPL-112 M6): 2xx ต้องคืน true ทันที ไม่แตะ body เลย
// ถ้าวันหน้ามีคนย้ายการอ่าน body ไปก่อนเช็ก res.ok กรณีสำเร็จจะช้า ~2 วินาทีเมื่อ body ค้าง → เทสต์นี้ต้องแดง
test("PPL-113 lib/email: Resend 2xx → true ทันที ไม่เรียก json() ไม่มี log ไม่มี timer ค้าง (body ค้างหรือ throw)", { timeout: 6000 }, async () => {
  const bodies = {
    hang: () => new Promise(() => {}),
    throwSync: () => { throw new Error("must not read body qa-employee@example.test"); },
    reject: () => Promise.reject(new Error("must not read body qa-employee@example.test")),
  };
  for (const [name, json] of Object.entries(bodies)) {
    for (const status of [200, 202]) {
      let jsonCalls = 0;
      const f = fakeFetch(() => ({ ok: true, status, json: () => { jsonCalls++; return json(); } }));
      const r = loadEmail({ fetch: f.fn });
      const t0 = Date.now();
      const ok = await r.sendEmail({ kind: "employee_invite", to: "qa-employee@example.test", subject: "s", html: "h" });
      const ms = Date.now() - t0;
      assert.equal(ok, true, `${name}/${status}`);
      assert.ok(ms < 200, `${name}/${status} ใช้เวลา ${ms}ms`);
      assert.equal(jsonCalls, 0, `${name}/${status} ต้องไม่อ่าน body`);
      assert.equal(f.calls.length, 1);
      assert.deepEqual(r.all(), []);
      assert.equal(r.t.pending.size, 0);
    }
  }
  // ผ่าน invite route: emailed true ทันที ค่าที่ตอบกลับเดิม
  let jsonCalls = 0;
  const f = fakeFetch(() => ({ ok: true, status: 200, json: () => { jsonCalls++; return new Promise(() => {}); } }));
  const r = loadRoute({ fetch: f.fn });
  const t0 = Date.now();
  await okBody(await r.post(), { emailed: true });
  assert.ok(Date.now() - t0 < 200, `invite ใช้เวลา ${Date.now() - t0}ms`);
  assert.equal(jsonCalls, 0);
  sameInvitePayload(f.calls);
  assert.deepEqual(r.all(), []);
  assert.equal(r.t.pending.size, 0);
});

test("PPL-111 lib/email: body ค้าง (json ไม่จบ) → คืน false ภายในเวลาจำกัด, รหัสเดิม type other", { timeout: 6000 }, async () => {
  const f = fakeFetch(() => ({ ok: false, status: 503, json: () => new Promise(() => {}) }));
  const r = loadEmail({ fetch: f.fn });
  const t0 = Date.now();
  const ok = await r.sendEmail({ kind: "employee_invite", to: "qa-employee@example.test", subject: "s", html: "h" });
  const ms = Date.now() - t0;
  assert.equal(ok, false);
  assert.ok(ms >= 1900 && ms < 3000, `ใช้เวลา ${ms}ms`);
  assert.equal(oneWarn(r), '[email] send failed {"kind":"employee_invite","status":503,"type":"other"}');
  assert.equal(r.t.pending.size, 0);
});

test("PPL-111 lib/email: body ช้าแต่ไม่เกินเวลา → ได้ type เดิม และล้าง timer", async () => {
  const f = fakeFetch(() => ({ ok: false, status: 429, json: () => new Promise((res) => setTimeout(() => res({ name: "rate_limit_exceeded" }), 50)) }));
  const r = loadEmail({ fetch: f.fn });
  assert.equal(await r.sendEmail({ kind: "employee_invite", to: "qa-employee@example.test", subject: "s", html: "h" }), false);
  assert.equal(oneWarn(r), '[email] send failed {"kind":"employee_invite","status":429,"type":"rate_limit_exceeded"}');
  assert.equal(r.t.pending.size, 0, "timer ถูกล้าง ไม่ค้าง 2 วินาที");
});

test("PPL-111 lib/email: json throw แบบ sync หรือ body ไม่ใช่ JSON → other ไม่ throw", async () => {
  const replies = [
    () => ({ ok: false, status: 500, json: () => { throw new Error("sync qa-employee@example.test"); } }),
    () => ({ ok: false, status: 500 }),
    () => new Response("<html>qa-employee@example.test</html>", { status: 502 }),
  ];
  for (const reply of replies) {
    const f = fakeFetch(reply);
    const r = loadEmail({ fetch: f.fn });
    assert.equal(await r.sendEmail({ kind: "employee_invite", to: "qa-employee@example.test", subject: "s", html: "h" }), false);
    const obj = JSON.parse(oneWarn(r).slice("[email] send failed ".length));
    assert.equal(obj.type, "other");
    assert.equal(r.t.pending.size, 0);
  }
});

test("PPL-111 static: invite route ไม่เรียก Resend เอง ไม่มี console · sendEmail จุดเดียว kind คงที่ อยู่หลังเงื่อนไข user_id", () => {
  assert.doesNotMatch(ROUTE_SRC, /fetch\(/);
  assert.doesNotMatch(ROUTE_SRC, /console\./);
  assert.doesNotMatch(ROUTE_SRC, /RESEND_|api\.resend\.com/);
  assert.equal(ROUTE_SRC.split("sendEmail(").length - 1, 1);
  assert.match(ROUTE_SRC, /if \(!emp\.user_id\) \{\n\s+emailed = await sendEmail\(\{\n\s+kind: "employee_invite",\n\s+to: emp\.email,\n\s+subject: "คุณได้รับเชิญเข้าใช้งาน YuenDeaw People OS 💛",\n\s+html: `/);
  assert.match(ROUTE_SRC, /return Response\.json\(\{ ok: true, emailed, alreadyJoined: !!emp\.user_id, inviteText, email: emp\.email \}\);/);
  assert.match(EMAIL_SRC, /const BODY_TIMEOUT_MS = 2000;/);
  assert.equal((EMAIL_SRC.match(/console\.\w+\(/g) || []).length, 1);
});
