// Work → STANd draft show: runs the real lib/stand-show-draft.ts and checks the route and page gates. No network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const read = (f) => fs.readFileSync(f, "utf8");
const exports_ = {};
vm.runInNewContext(
  ts.transpileModule(read("lib/stand-show-draft.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: exports_, Date, Number, String, Object }
);
const lib = exports_;
const NOW = Date.parse("2027-01-01T00:00:00Z");
const base = { showTitle: " เดี่ยวคืนวันศุกร์ ", comedianName: "ศิลปินทดสอบ", date: "2027-02-05", time: "20:00", runtimeMinutes: "", capacity: "", venueLabel: "", teaser: "", description: "" };

test("Bangkok wall time keeps an explicit +07:00 offset and rejects rolled-over dates", () => {
  assert.equal(lib.bangkokStartsAt("2027-02-05", "20:00"), "2027-02-05T20:00:00+07:00");
  assert.equal(Date.parse(lib.bangkokStartsAt("2027-02-05", "20:00")), Date.parse("2027-02-05T13:00:00Z"));
  for (const [d, t] of [["2027-02-30", "20:00"], ["2027-13-01", "20:00"], ["2027-02-05", "24:00"], ["2027-02-05", "20:60"], ["", ""], ["05/02/2027", "20:00"], ["2027-02-05", "8pm"]])
    assert.equal(lib.bangkokStartsAt(d, t), null, `${d} ${t}`);
});

test("parse trims, applies defaults and the STANd limits", () => {
  const p = lib.parseStandShow(base, null, NOW);
  assert.equal(p.ok, true);
  assert.equal(p.fields.showTitle, "เดี่ยวคืนวันศุกร์");
  assert.equal(p.fields.runtimeMinutes, 60);
  assert.equal(p.fields.capacity, 30);
  assert.equal(p.startsAt, "2027-02-05T20:00:00+07:00");
  assert.equal(lib.parseStandShow({ ...base, showTitle: "x".repeat(500) }, null, NOW).fields.showTitle.length, 180);
  assert.equal(lib.parseStandShow({ ...base, description: "x".repeat(5000) }, null, NOW).fields.description.length, 4000);
  const bad = (over, poster = null) => lib.parseStandShow({ ...base, ...over }, poster, NOW);
  for (const over of [{ showTitle: "" }, { showTitle: "https://evil.example" }, { comedianName: "  " }, { date: "" }, { date: "2026-12-31" },
    { date: "2029-02-05" }, { runtimeMinutes: "5" }, { runtimeMinutes: "241" }, { runtimeMinutes: "1.5" }, { capacity: "0" }, { capacity: "5001" }, { capacity: "abc" }])
    assert.equal(bad(over).ok, false, JSON.stringify(over));
  assert.equal(bad({}, { type: "image/gif", size: 10 }).ok, false);
  assert.equal(bad({}, { type: "image/svg+xml", size: 10 }).ok, false);
  assert.equal(bad({}, { type: "image/png", size: 4 * 1024 * 1024 + 1 }).ok, false);
  assert.equal(bad({}, { type: "image/webp", size: 4 * 1024 * 1024 }).ok, true);
  for (const r of [bad({ showTitle: "" }), bad({ capacity: "0" })]) assert.match(r.message, /[\u0E00-\u0E7F]/, "Thai message");
});

test("outgoing fields are exactly what the STANd endpoint accepts", () => {
  const fields = lib.standRequestFields(lib.parseStandShow({ ...base, venueLabel: "ห้องเล็ก" }, null, NOW));
  // STANd lib/integrations/yuendeaw-work-specials.ts allows these plus "poster", and rejects any other field.
  assert.deepEqual([...fields.map(([k]) => k)], ["showTitle", "comedianName", "startsAt", "runtimeMinutes", "capacity", "venueLabel", "teaser", "description"]);
  assert.deepEqual(Object.fromEntries(fields).startsAt, "2027-02-05T20:00:00+07:00");
  assert.equal(Object.fromEntries(fields).capacity, "30");
});

test("STANd replies map to a Thai result; only the fixed admin link is shown", () => {
  const ok = lib.readStandReply(201, { ok: true, show: { id: "x", slug: "special-03" }, adminUrl: "https://evil.example" });
  assert.deepEqual({ ...ok }, { ok: true, duplicate: false, adminUrl: "https://www.standnextstage.com/admin/specials" });
  assert.equal(lib.readStandReply(200, { ok: true, show: { duplicate: true } }).duplicate, true);
  for (const [s, b] of [[401, { error: "UNAUTHORIZED" }], [503, { error: "INTEGRATION_UNAVAILABLE" }], [400, { error: "BAD" }], [413, {}], [500, null], [503, { error: "DRAFT_UNAVAILABLE" }], [201, { ok: false }], [302, "x"]]) {
    const r = lib.readStandReply(s, b);
    assert.equal(r.ok, false, String(s));
    assert.match(r.message, /[\u0E00-\u0E7F]/);
  }
  assert.match(lib.readStandReply(401, {}).message, /กุญแจ/);
  assert.match(lib.readStandReply(503, { error: "DRAFT_UNAVAILABLE" }).message, /ลองใหม่/);
  assert.equal(lib.STAND_SPECIALS_ENDPOINT, "https://www.standnextstage.com/api/integrations/yuendeaw-work/specials");
});

test("route: Work gate, same origin, owner, key, size cap; key only in the Bearer header; no redirects", () => {
  const src = read("app/api/work/stand-show/route.ts");
  const order = ["workEnabled(process.env)", "sameOrigin(req)", "loadSessionWorkOwner(directory.actorId)", "key.length < 32", "STAND_POSTER_MAX_BYTES + 64 * 1024", "req.formData()", "parseStandShow(", "fetch(endpoint"];
  let at = -1;
  for (const s of order) { const i = src.indexOf(s); assert.ok(i > at, `${s} in order`); at = i; }
  assert.match(src, /process\.env\.YUENDEAW_WORK_SPECIALS_KEY/);
  assert.match(src, /authorization: `Bearer \$\{key\}`/);
  assert.equal((src.match(/\$\{key\}/g) || []).length, 1, "key used once, only in the header");
  assert.match(src, /redirect: "error"/);
  assert.match(src, /AbortSignal\.timeout\(/);
  assert.match(src, /process\.env\.NODE_ENV === "development" && process\.env\.STAND_SPECIALS_ENDPOINT_LOCAL/);
  assert.match(src, /new URL\(origin\)\.host === host/);
  assert.doesNotMatch(src, /console\./, "nothing logged");
});

test("page and menu: owner only, behind the Work gate", () => {
  const page = read("app/(app)/work/stand/page.tsx");
  assert.match(page, /if\(!workEnabled\(process\.env\)\)notFound\(\)/);
  assert.match(page, /if\(!await loadSessionWorkOwner\(directory\.actorId\)\)notFound\(\)/);
  const form = read("components/work/StandShowDraftForm.tsx");
  assert.match(form, /fetch\("\/api\/work\/stand-show"/);
  assert.match(form, /busy\.current/);
  assert.doesNotMatch(form, /YUENDEAW_WORK_SPECIALS_KEY|standnextstage\.com\/api/, "the browser never sees the key or calls STANd directly");
});
