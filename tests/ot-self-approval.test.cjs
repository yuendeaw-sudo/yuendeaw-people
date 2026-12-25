// DATA-17: an approver cannot decide their own OT request. Synthetic data only, no network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function transpile(path) {
  return ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
function load(path, mocks = {}) {
  const exports = {};
  const req = (name) => (name in mocks ? mocks[name] : require(name));
  vm.runInNewContext(transpile(path), { exports, require: req, Response, URL, console });
  return exports;
}

const policy = load("lib/ot-approval.ts");
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const STAFF = id(1), LEAD = id(2), HR = id(3), OWNER = id(4);
const VIEWERS = {
  lead: { userId: "u-lead", isOwner: false, employeeId: LEAD, perms: new Set(["time_leave:approve"]) },
  hr: { userId: "u-hr", isOwner: false, employeeId: HR, perms: new Set(["time_leave:approve"]) },
  owner: { userId: "u-owner", isOwner: true, employeeId: OWNER, perms: new Set() },
  staff: { userId: "u-staff", isOwner: false, employeeId: STAFF, perms: new Set(["time_leave:view"]) },
};

// ---------- policy ----------
test("own request: lead and HR may not decide it; others' requests are fine", () => {
  for (const who of ["lead", "hr"]) {
    const v = VIEWERS[who];
    assert.equal(policy.isOwnOTRequest(v, { employee_id: v.employeeId }), true);
    assert.equal(policy.mayDecideOT(v, { employee_id: v.employeeId }), false, who + " own");
    assert.equal(policy.mayDecideOT(v, { employee_id: STAFF }), true, who + " other");
  }
});
test("owner keeps today's behaviour, controlled by one constant", () => {
  assert.equal(policy.OWNER_MAY_DECIDE_OWN_OT, true);
  assert.equal(policy.mayDecideOT(VIEWERS.owner, { employee_id: OWNER }), true);
  const src = fs.readFileSync("lib/ot-approval.ts", "utf8").replace(
    "export const OWNER_MAY_DECIDE_OWN_OT = true;",
    "export const OWNER_MAY_DECIDE_OWN_OT = false;"
  );
  const exports = {};
  vm.runInNewContext(ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
  assert.equal(exports.mayDecideOT(VIEWERS.owner, { employee_id: OWNER }), false, "flipping the constant blocks the owner");
});
test("viewer without an employee record is never treated as the requester", () => {
  assert.equal(policy.isOwnOTRequest({ isOwner: false, employeeId: null }, { employee_id: null }), false);
});
test("pending list drops the viewer's own rows and keeps order", () => {
  const rows = [{ id: "a", employee_id: STAFF }, { id: "b", employee_id: LEAD }, { id: "c", employee_id: HR }, { id: "d", employee_id: OWNER }];
  const ids = (v) => policy.visiblePendingOT(v, rows).map((r) => r.id);
  assert.deepEqual(ids(VIEWERS.lead), ["a", "c", "d"]);
  assert.deepEqual(ids(VIEWERS.hr), ["a", "b", "d"]);
  assert.deepEqual(ids(VIEWERS.owner), ["a", "b", "c", "d"]);
});
test("SELF_OT_MESSAGE is plain Thai", () => {
  assert.match(policy.SELF_OT_MESSAGE, /OT ของตัวเองไม่ได้/);
  assert.doesNotMatch(policy.SELF_OT_MESSAGE.replace(/\bOT\b/g, ""), /[A-Za-z]/);
});

// ---------- API route with a fake database ----------
function fakeDb(rows) {
  const log = [];
  function builder(table) {
    const q = { table, filters: [], op: "select", patch: null };
    const match = (r) => q.filters.every(([k, op, v]) => (op === "eq" ? r[k] === v : r[k] !== v));
    const api = {
      select() { return api; },
      update(p) { q.op = "update"; q.patch = p; return api; },
      insert(p) { log.push({ table, op: "insert", p }); return Promise.resolve({ error: null }); },
      eq(k, v) { q.filters.push([k, "eq", v]); return api; },
      neq(k, v) { q.filters.push([k, "neq", v]); return api; },
      maybeSingle() { return Promise.resolve(run(true)); },
      then(res, rej) { return Promise.resolve(run(false)).then(res, rej); },
    };
    function run(single) {
      const list = (rows[table] || []).filter(match);
      if (q.op === "update") { for (const r of list) Object.assign(r, q.patch); log.push({ table, op: "update", filters: q.filters, patch: q.patch, n: list.length }); }
      return { data: single ? list[0] ?? null : list, error: null };
    }
    return api;
  }
  return { client: { from: builder }, log };
}
function routeFor(ctx, db) {
  return load("app/api/ot/decide/route.ts", {
    "@/lib/auth": { getAccessContext: async () => ctx },
    "@/lib/permissions": load("lib/permissions.ts", { "@/lib/office-policy": {} }),
    "@/lib/supabase/admin": { createAdminClient: () => db.client },
    "@/lib/ot": { OT_TYPE_LABEL: {}, otRate: () => 500 },
    "@/lib/utils": { formatThaiDate: (d) => d },
    "@/lib/ot-approval": policy,
  });
}
function seed() {
  return {
    ot_requests: [
      { id: "ot-lead", employee_id: LEAD, status: "pending", amount: 0, ot_type: "x", work_date: "2026-12-20" },
      { id: "ot-hr", employee_id: HR, status: "pending", amount: 0, ot_type: "x", work_date: "2026-12-20" },
      { id: "ot-owner", employee_id: OWNER, status: "pending", amount: 0, ot_type: "x", work_date: "2026-12-20" },
      { id: "ot-staff", employee_id: STAFF, status: "pending", amount: 0, ot_type: "x", work_date: "2026-12-20" },
    ],
    employees: [STAFF, LEAD, HR, OWNER].map((e) => ({ id: e, user_id: "u-" + e, ot_rate: 500 })),
  };
}
const call = (route, body) => route.POST(new Request("http://x/api/ot/decide", { method: "POST", body: JSON.stringify(body) }));

for (const who of ["lead", "hr"]) {
  for (const status of ["approved", "rejected"]) {
    test(`API: ${who} cannot ${status === "approved" ? "approve" : "reject"} own OT (403, Thai, nothing written)`, async () => {
      const rows = seed();
      const db = fakeDb(rows);
      const res = await call(routeFor(VIEWERS[who], db), { id: "ot-" + who, status });
      assert.equal(res.status, 403);
      assert.equal(await res.text(), policy.SELF_OT_MESSAGE);
      assert.equal(rows.ot_requests.find((r) => r.id === "ot-" + who).status, "pending");
      assert.equal(rows.ot_requests.find((r) => r.id === "ot-" + who).amount, 0, "no money computed");
      assert.deepEqual(db.log, [], "no update, no notification");
    });
  }
  test(`API: ${who} can still approve a staff member's OT, and the write excludes own rows`, async () => {
    const rows = seed();
    const db = fakeDb(rows);
    const res = await call(routeFor(VIEWERS[who], db), { id: "ot-staff", status: "approved" });
    assert.equal(res.status, 200);
    const r = rows.ot_requests.find((x) => x.id === "ot-staff");
    assert.equal(r.status, "approved");
    assert.equal(r.amount, 500);
    const first = db.log.find((l) => l.op === "update");
    assert.ok(first.filters.some(([k, op, v]) => k === "employee_id" && op === "neq" && v === VIEWERS[who].employeeId));
  });
}
test("API: owner keeps today's behaviour on own OT (board item 17 open)", async () => {
  const rows = seed();
  const db = fakeDb(rows);
  const res = await call(routeFor(VIEWERS.owner, db), { id: "ot-owner", status: "approved" });
  assert.equal(res.status, 200);
  assert.equal(rows.ot_requests.find((r) => r.id === "ot-owner").status, "approved");
});
test("API: staff without approve permission is still refused before any read", async () => {
  const db = fakeDb(seed());
  const res = await call(routeFor(VIEWERS.staff, db), { id: "ot-staff", status: "approved" });
  assert.equal(res.status, 403);
  assert.deepEqual(db.log, []);
});
test("API: unknown or already decided request → 404", async () => {
  const rows = seed();
  rows.ot_requests.find((r) => r.id === "ot-staff").status = "approved";
  const route = routeFor(VIEWERS.lead, fakeDb(rows));
  assert.equal((await call(route, { id: "nope", status: "approved" })).status, 404);
  assert.equal((await call(route, { id: "ot-staff", status: "approved" })).status, 404);
});

// ---------- screens use the same rule ----------
test("pending OT lists filter with visiblePendingOT and receive the viewer", () => {
  const src = fs.readFileSync("components/leave/TeamOTOverview.tsx", "utf8");
  assert.match(src, /visiblePendingOT\(viewer,/);
  // OTApprovals.tsx was an unused second approval list (no page imported it); removed so no list can skip the rule
  assert.equal(fs.existsSync("components/leave/OTApprovals.tsx"), false);
  const page = fs.readFileSync("app/(app)/time-leave/page.tsx", "utf8");
  assert.equal((page.match(/<TeamOTOverview viewer=\{\{ isOwner: ctx\.isOwner, employeeId: ctx\.employeeId \}\} \/>/g) || []).length, 2);
});
