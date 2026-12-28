// PPL-109 — lib/email.ts บันทึกผลเมื่อ Resend ปฏิเสธ เป็นตัวเลข/รหัสเท่านั้น
// รัน lib/email.ts จริง (transpile) · fetch เป็นตัวจำลองทั้งหมด ไม่ใช้เครือข่ายจริง
// คีย์ ผู้ส่ง ผู้รับ หัวเรื่อง เนื้อหา เป็นค่าปลอม · ไม่ส่งอีเมล
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const SRC = fs.readFileSync("lib/email.ts", "utf8");
const JS = ts.transpileModule(SRC, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

const FAKE_KEY = "re_ppl109_fake_key_0000";
const FAKE_FROM = "QA Sender <qa-sender@example.test>";
const ENV = { RESEND_API_KEY: FAKE_KEY, RESEND_FROM: FAKE_FROM };
const MAIL = {
  kind: "interview_invite",
  to: "qa-candidate@example.test",
  replyTo: ["qa-owner@example.test"],
  subject: "PPL109 หัวเรื่อง QA-Nung",
  html: "<p>เนื้อหา QA-Nung /internship/homework/qa-token</p>",
};
// ห้ามโผล่ใน log ทุกบรรทัด
const PRIVATE = [FAKE_KEY, "re_", "qa-sender", "qa-candidate", "qa-owner", "@", "PPL109", "QA-Nung", "qa-token", "หัวเรื่อง", "เนื้อหา", "domain is not verified", "ECONNRESET", "Bearer", "QA Sender"];

function load({ env = ENV, fetch }) {
  const logs = { info: [], log: [], warn: [], error: [], debug: [] };
  const exports = {};
  const push = (k) => (...a) => logs[k].push(a.join(" "));
  vm.runInNewContext(JS, {
    exports,
    require: (n) => { throw Error("Unexpected dependency: " + n); },
    Set, Array, Object, String, Number, JSON, Error, Promise, setTimeout, clearTimeout,
    fetch, process: { env },
    console: { info: push("info"), log: push("log"), warn: push("warn"), error: push("error"), debug: push("debug") },
  });
  const all = () => Object.values(logs).flat();
  return { sendEmail: exports.sendEmail, logs, all };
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
// เรียก Resend 1 ครั้ง ผู้รับ/ผู้ส่ง/หัวเรื่อง/เนื้อหา/reply_to เดิม · kind ไม่ถูกส่งไป Resend
function sameSend(calls, mail = MAIL) {
  assert.equal(calls.length, 1, "1 ครั้ง ไม่ retry");
  const c = calls[0];
  assert.equal(c.url, "https://api.resend.com/emails");
  assert.equal(c.init.method, "POST");
  assert.equal(c.init.headers.Authorization, `Bearer ${FAKE_KEY}`);
  const expected = { from: FAKE_FROM, to: mail.to, subject: mail.subject, html: mail.html };
  if (mail.replyTo) expected.reply_to = mail.replyTo;
  assert.deepEqual(c.body, expected);
  assert.ok(!("kind" in c.body), "kind ใช้ใน log เท่านั้น");
}
function oneWarn(r) {
  const lines = r.all();
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.equal(r.logs.warn.length, 1, "เป็นระดับ warning");
  noPrivate(lines);
  return r.logs.warn[0];
}

test("PPL-109 ส่งสำเร็จ → true, เรียก Resend 1 ครั้ง ข้อมูลเดิม, ไม่มี log", async () => {
  const f = fakeFetch(() => json(200, { id: "qa-msg-id" }));
  const r = load({ fetch: f.fn });
  assert.equal(await r.sendEmail({ ...MAIL }), true);
  sameSend(f.calls);
  assert.deepEqual(r.all(), []);
});

test("PPL-109 Resend 403 validation_error → false + log 1 บรรทัด มีแค่ kind/status/type", async () => {
  const f = fakeFetch(() => json(403, { statusCode: 403, name: "validation_error", message: "The yuendeaw.com domain is not verified qa-candidate@example.test" }));
  const r = load({ fetch: f.fn });
  assert.equal(await r.sendEmail({ ...MAIL }), false);
  sameSend(f.calls);
  const line = oneWarn(r);
  assert.equal(line, '[email] send failed {"kind":"interview_invite","status":403,"type":"validation_error"}');
  console.log("example (403):", line);
});

test("PPL-109 Resend 429 rate_limit_exceeded → false + status 429", async () => {
  const f = fakeFetch(() => json(429, { name: "rate_limit_exceeded", message: "Too many requests qa-owner@example.test" }));
  const r = load({ fetch: f.fn });
  assert.equal(await r.sendEmail({ ...MAIL, kind: "application_received" }), false);
  sameSend(f.calls);
  assert.equal(oneWarn(r), '[email] send failed {"kind":"application_received","status":429,"type":"rate_limit_exceeded"}');
});

test("PPL-109 network error (fetch throw) → false ไม่ throw, status network, ไม่ retry", async () => {
  const f = fakeFetch(() => { throw new Error("connect ECONNRESET qa-candidate@example.test " + FAKE_KEY); });
  const r = load({ fetch: f.fn });
  assert.equal(await r.sendEmail({ ...MAIL, kind: "intern_homework" }), false);
  assert.equal(f.calls.length, 1);
  const line = oneWarn(r);
  assert.equal(line, '[email] send failed {"kind":"intern_homework","status":"network","type":"network_error"}');
  console.log("example (network):", line);
});

test("PPL-109 ไม่มี RESEND_API_KEY หรือ RESEND_FROM → false ไม่เรียก fetch, type missing_config", async () => {
  for (const env of [{ RESEND_FROM: FAKE_FROM }, { RESEND_API_KEY: FAKE_KEY }, {}]) {
    const f = fakeFetch(() => { throw Error("must not fetch"); });
    const r = load({ env, fetch: f.fn });
    assert.equal(await r.sendEmail({ ...MAIL, kind: "interview_notice" }), false);
    assert.equal(f.calls.length, 0);
    const line = oneWarn(r);
    assert.equal(line, '[email] send failed {"kind":"interview_notice","status":"skipped","type":"missing_config"}');
    if (!env.RESEND_API_KEY && env.RESEND_FROM) console.log("example (no key):", line);
  }
});

test("PPL-109 ไม่มีผู้รับ (array ว่าง/ค่าว่าง) → false ไม่เรียก fetch, type no_recipient", async () => {
  for (const to of [[], ["", ""], ""]) {
    const f = fakeFetch(() => { throw Error("must not fetch"); });
    const r = load({ fetch: f.fn });
    assert.equal(await r.sendEmail({ ...MAIL, to }), false);
    assert.equal(f.calls.length, 0);
    assert.equal(oneWarn(r), '[email] send failed {"kind":"interview_invite","status":"skipped","type":"no_recipient"}');
  }
});

test("PPL-109 ชื่อ error แปลก/มีอีเมลฝัง/ยาว/ไม่ใช่ข้อความ หรือ body อ่านไม่ได้ → type other ไม่หลุดลง log", async () => {
  const cases = [
    () => json(422, { name: "qa-candidate@example.test" }),
    () => json(422, { name: "Validation Error" }),
    () => json(422, { name: "x".repeat(41) }),
    () => json(422, { name: "qa_" + "a".repeat(10000) + "@example.test" }),
    () => json(422, { name: 403 }),
    () => json(422, { name: ["validation_error"] }),
    () => json(422, null),
    () => new Response("<html>qa-candidate@example.test</html>", { status: 500 }),
    () => ({ ok: false, status: 502, json: async () => { throw new Error("bad json qa-owner@example.test"); } }),
  ];
  for (const reply of cases) {
    const f = fakeFetch(reply);
    const r = load({ fetch: f.fn });
    assert.equal(await r.sendEmail({ ...MAIL }), false);
    sameSend(f.calls);
    const obj = JSON.parse(oneWarn(r).slice("[email] send failed ".length));
    assert.equal(obj.type, "other");
    assert.deepEqual(Object.keys(obj), ["kind", "status", "type"]);
  }
});

test("PPL-109 status นอกช่วง 100–599 → other", async () => {
  for (const status of [999, 0, 42.5, NaN, "403"]) {
    const f = fakeFetch(() => ({ ok: false, status, json: async () => ({ name: "application_error" }) }));
    const r = load({ fetch: f.fn });
    assert.equal(await r.sendEmail({ ...MAIL }), false);
    assert.equal(oneWarn(r), '[email] send failed {"kind":"interview_invite","status":"other","type":"application_error"}');
  }
});

test("PPL-109 ชื่อ error constructor / __proto__ → เป็นข้อความธรรมดา JSON ปกติ ไม่ใช่ข้อความโค้ด", async () => {
  for (const name of ["constructor", "__proto__"]) {
    const f = fakeFetch(() => json(400, { name }));
    const r = load({ fetch: f.fn });
    assert.equal(await r.sendEmail({ ...MAIL }), false);
    const line = oneWarn(r);
    assert.equal(line, `[email] send failed {"kind":"interview_invite","status":400,"type":"${name}"}`);
    assert.ok(!line.includes("native code") && !line.includes("function"));
    const obj = JSON.parse(line.slice("[email] send failed ".length));
    assert.equal(obj.type, name);
    assert.deepEqual(Object.keys(obj), ["kind", "status", "type"]);
  }
});

test("PPL-109 kind: ไม่ส่งมา → unknown · ค่าแปลก → other (กันข้อมูลหลุดทาง kind)", async () => {
  const f1 = fakeFetch(() => json(403, { name: "validation_error" }));
  const r1 = load({ fetch: f1.fn });
  const { kind: _omit, ...noKind } = MAIL;
  assert.equal(await r1.sendEmail(noKind), false);
  sameSend(f1.calls, noKind);
  assert.equal(oneWarn(r1), '[email] send failed {"kind":"unknown","status":403,"type":"validation_error"}');
  const f2 = fakeFetch(() => json(403, { name: "validation_error" }));
  const r2 = load({ fetch: f2.fn });
  assert.equal(await r2.sendEmail({ ...MAIL, kind: "qa-candidate@example.test" }), false);
  assert.equal(oneWarn(r2), '[email] send failed {"kind":"other","status":403,"type":"validation_error"}');
});

test("PPL-109 ผู้รับ array: กรองค่าว่าง/ซ้ำเหมือนเดิม ไม่มี reply_to ถ้าไม่ส่งมา", async () => {
  const f = fakeFetch(() => json(200, {}));
  const r = load({ fetch: f.fn });
  const mail = { kind: "interview_notice", to: ["qa-a@example.test", "", "qa-a@example.test", "qa-b@example.test"], subject: MAIL.subject, html: MAIL.html };
  assert.equal(await r.sendEmail(mail), true);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0].body, { from: FAKE_FROM, to: ["qa-a@example.test", "qa-b@example.test"], subject: MAIL.subject, html: MAIL.html });
  assert.deepEqual(r.all(), []);
});

test("PPL-109 static: fetch จุดเดียว · console มีจุดเดียวและไม่ log ข้อมูลส่วนตัว · ทุกจุดที่เรียกส่ง kind คงที่", () => {
  assert.equal((SRC.match(/fetch\(/g) || []).length, 1);
  const consoles = SRC.match(/console\.\w+\([^\n]*/g) || [];
  assert.equal(consoles.length, 1, consoles.join("\n"));
  assert.match(consoles[0], /^console\.warn\("\[email\] send failed", JSON\.stringify\(\{ kind: kind === undefined \? "unknown" : safeName\(kind\), status, type: safeName\(type\) \}\)\);$/);
  assert.doesNotMatch(SRC, /console\.\w+\([^)]*\b(to|subject|html|key|from|message|replyTo|opts)\b/);
  const kinds = [...SRC.match(/export type EmailKind = ([^;]+);/)[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  const callers = {
    "app/api/applications/submit/route.ts": ["application_received"],
    "app/api/applications/[id]/route.ts": ["interview_invite", "interview_notice"],
    "app/api/applications/[id]/homework/route.ts": ["intern_homework"],
    "app/api/invite/route.ts": ["employee_invite"],
  };
  const seen = [];
  for (const [file, expected] of Object.entries(callers)) {
    const code = fs.readFileSync(file, "utf8");
    const calls = code.split("sendEmail(").slice(1);
    assert.equal(calls.length, expected.length, file);
    calls.forEach((c, i) => {
      const m = c.match(/^\{\s*kind:\s*"([a-z_]+)"/);
      assert.ok(m, `${file} sendEmail #${i + 1} ต้องส่ง kind เป็นตัวแรก`);
      assert.equal(m[1], expected[i]);
      seen.push(m[1]);
    });
  }
  assert.deepEqual(seen.sort(), [...kinds].sort(), "ทุก kind ถูกใช้ครั้งเดียว");
});
