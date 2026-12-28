// PPL-106 — cron แจ้งเตือนบันทึกผลส่งอีเมลจริงเป็นตัวเลข
// รัน app/api/cron/notifications/route.ts จริง (transpile) · runDailyReminders จำลองที่เรียก send() ตามจำนวนฉบับ
// fetch เป็นตัวจำลองทั้งหมด ไม่ใช้เครือข่ายจริง · คีย์ ผู้ส่ง ผู้รับ เป็นค่าปลอม · ไม่ส่งอีเมล
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const SRC = fs.readFileSync("app/api/cron/notifications/route.ts", "utf8");
const JS = ts.transpileModule(SRC, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

const SECRET = "ppl106-fake-secret";
const FAKE_KEY = "re_ppl106_fake_key_0000";
const FAKE_FROM = "QA Sender <qa-sender@example.test>";
const RESEND_ENV = { CRON_SECRET: SECRET, RESEND_API_KEY: FAKE_KEY, RESEND_FROM: FAKE_FROM };
// ฉบับปลอม: ผู้รับ หัวเรื่อง เนื้อหา ที่ต้องไม่หลุดลง log
const DIGESTS = [
  { to: "qa-owner-a@example.test", subject: "PPL106 หัวเรื่อง QA-Nung", html: "<p>เนื้อหา QA-Nung /people/qa1</p>" },
  { to: "qa-owner-b@example.test", subject: "PPL106 หัวเรื่อง QA-Plai", html: "<p>เนื้อหา QA-Plai /people/qa2</p>" },
];
const RESULT = { created: 3, scanned: 5, digests: DIGESTS.length };
const PRIVATE = [FAKE_KEY, "re_", "qa-sender", "qa-owner", "@", "PPL106", "QA-Nung", "QA-Plai", "/people/", "หัวเรื่อง", "เนื้อหา", "yuendeaw.com domain", "Bearer"];

function loadRoute({ env = RESEND_ENV, fetch, runDailyReminders }) {
  const info = [], warn = [], error = [];
  const exports = {};
  const reminders = {
    runDailyReminders: runDailyReminders ?? (async ({ send }) => {
      for (const d of DIGESTS) await send(d.to, d.subject, d.html);
      return { ...RESULT };
    }),
  };
  vm.runInNewContext(JS, {
    exports,
    require: (n) => ({
      "@/lib/auth": { getAccessContext: async () => null },
      "@/lib/supabase/admin": { createAdminClient: () => ({}) },
      "@/lib/reminders": reminders,
    })[n] ?? (() => { throw Error("Unexpected dependency: " + n); })(),
    Date, Math, Number, Array, Set, Map, Promise, Object, String, JSON, Error, URL, Response,
    fetch, process: { env },
    console: { info: (...a) => info.push(a.join(" ")), log: (...a) => info.push(a.join(" ")), warn: (...a) => warn.push(a.join(" ")), error: (...a) => error.push(a.join(" ")) },
  });
  return { GET: exports.GET, info, warn, error };
}
const req = (secret = SECRET) => new Request("https://example.test/api/cron/notifications", { headers: secret ? { authorization: `Bearer ${secret}` } : {} });
function fakeFetch(reply) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return reply(calls.length); };
  return { calls, fn };
}
function summary(info) {
  const lines = info.filter((l) => l.startsWith("[reminders] summary "));
  assert.equal(lines.length, 1, JSON.stringify(info));
  return { line: lines[0], obj: JSON.parse(lines[0].slice("[reminders] summary ".length)) };
}
function noPrivate(lines) {
  for (const l of lines) for (const s of PRIVATE) assert.ok(!l.includes(s), `log ต้องไม่มี ${s}: ${l}`);
}
async function run(opts) {
  const r = loadRoute(opts);
  const res = await r.GET(req());
  return { ...r, res, body: await res.json() };
}
// route ต้องตอบเหมือนเดิมทุกกรณี: 200 + body เดิม (ไม่มีช่องใหม่)
function sameResponse({ res, body }) {
  assert.equal(res.status, 200);
  assert.deepEqual(body, RESULT, "body เดิม ไม่มีตัวเลขการส่งเพิ่ม");
}
// ส่งครั้งเดียวต่อฉบับ ผู้รับ/หัวเรื่อง/เนื้อหา/ผู้ส่งเดิม ไม่ retry
function sameSends(calls) {
  assert.equal(calls.length, DIGESTS.length, "1 ครั้งต่อฉบับ ไม่ retry");
  calls.forEach((c, i) => {
    assert.equal(c.url, "https://api.resend.com/emails");
    assert.equal(c.init.method, "POST");
    assert.equal(c.init.headers.Authorization, `Bearer ${FAKE_KEY}`);
    assert.deepEqual(c.body, { from: FAKE_FROM, to: DIGESTS[i].to, subject: DIGESTS[i].subject, html: DIGESTS[i].html });
  });
}

test("PPL-106 ส่งสำเร็จ → digests_sent = 2, failed 0, ไม่มีบรรทัด warning · route ตอบเหมือนเดิม", async () => {
  const f = fakeFetch(() => new Response(JSON.stringify({ id: "qa-msg-id" }), { status: 200 }));
  const r = await run({ fetch: f.fn });
  sameResponse(r);
  sameSends(f.calls);
  const { line, obj } = summary(r.info);
  assert.equal(obj.ok, true);
  assert.equal(obj.digests, 2);
  assert.equal(obj.digests_sent, 2);
  assert.equal(obj.digests_failed, 0);
  assert.equal(obj.digests_skipped, 0);
  assert.deepEqual(obj.fail_status, {});
  assert.deepEqual(obj.fail_types, {});
  assert.equal(r.warn.length, 0);
  assert.ok(!line.includes("qa-msg-id"), "ไม่ log message id");
  noPrivate([...r.info, ...r.warn, ...r.error]);
  console.log("example (sent):", line.replace(/"ms":\d+/, '"ms":0'));
});

test("PPL-106 Resend 403 validation_error → digests_failed = 2, fail_status {403:2}, fail_types {validation_error:2} + warning · ยัง 200 body เดิม", async () => {
  const f = fakeFetch(() => new Response(JSON.stringify({ name: "validation_error", message: "The yuendeaw.com domain is not verified qa-owner-a@example.test", statusCode: 403 }), { status: 403 }));
  const r = await run({ fetch: f.fn });
  sameResponse(r);
  sameSends(f.calls);
  const { line, obj } = summary(r.info);
  assert.equal(obj.ok, true, "ok ยังหมายถึงรอบนี้ไม่มี error อ่าน/เขียนฐาน (ความหมายเดิม)");
  assert.equal(obj.digests_sent, 0);
  assert.equal(obj.digests_failed, 2);
  assert.deepEqual(obj.fail_status, { 403: 2 });
  assert.deepEqual(obj.fail_types, { validation_error: 2 });
  assert.equal(r.warn.length, 1, "1 บรรทัด warning ต่อรอบ");
  assert.equal(r.warn[0], '[reminders-email] send failed {"failed":2,"fail_status":{"403":2},"fail_types":{"validation_error":2}}');
  assert.equal(r.error.length, 0);
  noPrivate([...r.info, ...r.warn, ...r.error]);
  console.log("example (403):", line.replace(/"ms":\d+/, '"ms":0'));
  console.log("example (warn):", r.warn[0]);
});

test("PPL-106 ปนกัน: ฉบับแรก 200 ฉบับสอง 429 rate_limit_exceeded → sent 1 failed 1", async () => {
  const f = fakeFetch((n) => (n === 1 ? new Response("{}", { status: 200 }) : new Response(JSON.stringify({ name: "rate_limit_exceeded", message: "too many" }), { status: 429 })));
  const r = await run({ fetch: f.fn });
  sameResponse(r);
  sameSends(f.calls);
  const { obj } = summary(r.info);
  assert.deepEqual([obj.digests_sent, obj.digests_failed, obj.digests_skipped], [1, 1, 0]);
  assert.deepEqual(obj.fail_status, { 429: 1 });
  assert.deepEqual(obj.fail_types, { rate_limit_exceeded: 1 });
});

test("PPL-106 ประเภท error แปลก (มีอีเมล/ตัวใหญ่/ยาว) หรือ body ไม่ใช่ JSON → นับเป็น other ไม่หลุดลง log", async () => {
  const names = ["qa-owner-a@example.test", "Validation Error", "x".repeat(41)];
  let i = 0;
  const f = fakeFetch(() => {
    const n = names[i++ % names.length];
    return new Response(JSON.stringify({ name: n }), { status: 422 });
  });
  const r1 = await run({ fetch: f.fn });
  assert.deepEqual(summary(r1.info).obj.fail_types, { other: 2 });
  const g = fakeFetch(() => new Response("<html>qa-owner-a@example.test</html>", { status: 500 }));
  const r2 = await run({ fetch: g.fn });
  sameResponse(r2);
  assert.deepEqual(summary(r2.info).obj.fail_status, { 500: 2 });
  assert.deepEqual(summary(r2.info).obj.fail_types, { other: 2 });
  noPrivate([...r1.info, ...r1.warn, ...r2.info, ...r2.warn]);
});

test("PPL-106 network error (fetch throw) → failed 2, fail_status {network:2}, fail_types {network_error:2} · ไม่ throw ออกจาก route", async () => {
  const f = fakeFetch(() => { throw new Error("connect ECONNRESET qa-owner-a@example.test " + FAKE_KEY); });
  const r = await run({ fetch: f.fn });
  sameResponse(r);
  assert.equal(f.calls.length, 2, "ไม่ retry");
  const { line, obj } = summary(r.info);
  assert.deepEqual([obj.digests_sent, obj.digests_failed, obj.digests_skipped], [0, 2, 0]);
  assert.deepEqual(obj.fail_status, { network: 2 });
  assert.deepEqual(obj.fail_types, { network_error: 2 });
  assert.equal(r.warn.length, 1);
  assert.ok(!line.includes("ECONNRESET"));
  noPrivate([...r.info, ...r.warn, ...r.error]);
});

test("PPL-106 ไม่มี RESEND_API_KEY (หรือ RESEND_FROM) → ไม่เรียก fetch, digests_skipped = 2, ไม่มี warning", async () => {
  for (const env of [{ CRON_SECRET: SECRET, RESEND_FROM: FAKE_FROM }, { CRON_SECRET: SECRET, RESEND_API_KEY: FAKE_KEY }]) {
    const f = fakeFetch(() => { throw Error("must not fetch"); });
    const r = await run({ env, fetch: f.fn });
    sameResponse(r);
    assert.equal(f.calls.length, 0);
    const { line, obj } = summary(r.info);
    assert.deepEqual([obj.digests, obj.digests_sent, obj.digests_failed, obj.digests_skipped], [2, 0, 0, 2]);
    assert.deepEqual(obj.fail_status, {});
    assert.equal(r.warn.length, 0);
    noPrivate([line]);
    if (!env.RESEND_API_KEY) console.log("example (no key):", line.replace(/"ms":\d+/, '"ms":0'));
  }
});

test("PPL-106 ไม่มีสิทธิ์ → 403 เหมือนเดิม ไม่ส่ง ไม่มี log", async () => {
  const f = fakeFetch(() => new Response("{}", { status: 200 }));
  const r = loadRoute({ fetch: f.fn });
  const res = await r.GET(req("wrong"));
  assert.equal(res.status, 403);
  assert.equal(await res.text(), "forbidden");
  assert.equal(f.calls.length, 0);
  assert.equal(r.info.length + r.warn.length + r.error.length, 0);
});

test("PPL-106 แยกผลต่อรอบ: 2 รอบพร้อมกันในเครื่องเดียว ตัวเลขไม่ปนกัน", async () => {
  const f = fakeFetch(() => new Response("{}", { status: 200 }));
  const r = loadRoute({ fetch: f.fn });
  await Promise.all([r.GET(req()), r.GET(req())]);
  const lines = r.info.filter((l) => l.startsWith("[reminders] summary "));
  assert.equal(lines.length, 2);
  for (const l of lines) assert.equal(JSON.parse(l.slice("[reminders] summary ".length)).digests_sent, 2);
});

test("PPL-108 ประเภท error ชื่อ constructor / __proto__ → นับเป็นตัวเลขถูกต้อง JSON ปกติ ไม่หาย", async () => {
  const names = ["constructor", "__proto__"];
  let i = 0;
  const f = fakeFetch(() => new Response(JSON.stringify({ name: names[i++] }), { status: 422 }));
  const r = await run({ fetch: f.fn });
  sameResponse(r);
  sameSends(f.calls);
  const { line, obj } = summary(r.info);
  assert.ok(line.includes('"digests_failed":2,"digests_skipped":0,"fail_status":{"422":2},"fail_types":{"constructor":1,"__proto__":1},'), line);
  assert.equal(r.warn.length, 1);
  assert.equal(r.warn[0], '[reminders-email] send failed {"failed":2,"fail_status":{"422":2},"fail_types":{"constructor":1,"__proto__":1}}');
  // JSON.parse สร้าง own property ทั้งสองชื่อ ค่าต้องเป็นตัวเลข
  assert.deepEqual(Object.keys(obj.fail_types), ["constructor", "__proto__"]);
  for (const k of names) {
    assert.ok(Object.prototype.hasOwnProperty.call(obj.fail_types, k), k);
    assert.equal(typeof obj.fail_types[k], "number", k);
    assert.equal(obj.fail_types[k], 1, k);
  }
  assert.ok(!line.includes("native code") && !line.includes("function"), "ไม่มีข้อความโค้ดใน log");
  noPrivate([...r.info, ...r.warn, ...r.error]);
});

test("PPL-108 ส่งไปแล้ว 1 ฉบับได้ 403 แล้วรอบ throw → summary ok:false, digests_failed 1 + บรรทัด warning · error เดิมหลุดออกไป", async () => {
  const f = fakeFetch(() => new Response(JSON.stringify({ name: "validation_error", message: "qa-owner-a@example.test" }), { status: 403 }));
  const boom = new Error("ppl108 fake db failure");
  const r = loadRoute({
    fetch: f.fn,
    runDailyReminders: async ({ send }) => {
      await send(DIGESTS[0].to, DIGESTS[0].subject, DIGESTS[0].html);
      throw boom;
    },
  });
  await assert.rejects(r.GET(req()), (e) => e === boom);
  assert.equal(f.calls.length, 1, "1 ครั้งต่อฉบับ ไม่ retry");
  const { obj } = summary(r.info);
  assert.equal(obj.ok, false);
  assert.equal(obj.created, null);
  assert.equal(obj.digests, null);
  assert.deepEqual([obj.digests_sent, obj.digests_failed, obj.digests_skipped], [0, 1, 0]);
  assert.deepEqual(obj.fail_status, { 403: 1 });
  assert.deepEqual(obj.fail_types, { validation_error: 1 });
  assert.equal(r.warn.length, 1);
  assert.equal(r.warn[0], '[reminders-email] send failed {"failed":1,"fail_status":{"403":1},"fail_types":{"validation_error":1}}');
  noPrivate([...r.info, ...r.warn, ...r.error]);
});

test("PPL-106 static: fetch จุดเดียว ไม่ log ข้อความ ผู้รับ หัวเรื่อง เนื้อหา หรือคีย์", () => {
  assert.equal((SRC.match(/fetch\(/g) || []).length, 1);
  assert.doesNotMatch(SRC, /console\.\w+\([^)]*\b(to|subject|html|key|from|message)\b/);
  assert.match(SRC, /console\.warn\("\[reminders-email\] send failed", JSON\.stringify\(\{ failed: mail\.failed, fail_status: mail\.status, fail_types: mail\.types \}\)\)/);
});
