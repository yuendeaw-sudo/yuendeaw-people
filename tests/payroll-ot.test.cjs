// DATA-19: payroll OT must come from approved ot_requests even though the table has
// RLS with no SELECT policy (0015). Only callers that passed the payroll gate read OT
// with the admin client. Synthetic data only, no network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, mocks = {}) {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const req = (id) => {
    if (id in mocks) return mocks[id];
    throw new Error(`unexpected import ${id} in ${path}`);
  };
  vm.runInNewContext(src, { exports, console, require: req, Response, URL, URLSearchParams, RegExp, Promise, Set, Math, Number, String, Date, Object, Array });
  return exports;
}

// Chainable fake Supabase client. `tables` maps table → rows; `blocked` tables return [] (like RLS with no policy).
function fakeClient(name, tables, { blocked = [] } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const q = { client: name, table, filters: [] };
      calls.push(q);
      const b = {
        select: () => b,
        order: () => b,
        in: (c, v) => (q.filters.push(["in", c, v]), b),
        eq: (c, v) => (q.filters.push(["eq", c, v]), b),
        gte: (c, v) => (q.filters.push(["gte", c, v]), b),
        lte: (c, v) => (q.filters.push(["lte", c, v]), b),
        then(resolve, reject) {
          let rows = blocked.includes(table) ? [] : tables[table] ?? [];
          for (const [op, c, v] of q.filters) {
            if (op === "eq") rows = rows.filter((r) => r[c] === v);
            if (op === "in") rows = rows.filter((r) => v.includes(r[c]));
            if (op === "gte") rows = rows.filter((r) => r[c] >= v);
            if (op === "lte") rows = rows.filter((r) => r[c] <= v);
          }
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return b;
    },
  };
}

// lib/utils ตัวจริง (วันที่ตามเวลาไทย · DATA-09) — clsx/tailwind-merge ไม่ได้ใช้ในเทสต์นี้
const utils = load("lib/utils.ts", { clsx: { clsx: () => "" }, "tailwind-merge": { twMerge: (s) => s } });
const intern = { stipendDays: () => 0, stipendAmount: () => 0, DEFAULT_STIPEND: 250 };
const payroll = load("lib/payroll.ts", { "@/lib/intern": intern, "@/lib/utils": utils });

const EMP = (id, extra = {}) => ({ id, employee_code: id.toUpperCase(), first_name: `QA ${id}`, last_name: null, nickname: null, status: "active", start_date: "2026-01-05", social_security: "enrolled", employment_types: { name: "ประจำ", key: "fulltime" }, ...extra });
const DATA = {
  employees: [EMP("a"), EMP("b"), EMP("c")],
  employee_compensation: [{ employee_id: "a", amount: 20000, effective_date: "2026-01-01" }],
  bonus_requests: [],
  welfare_payments: [],
  intern_logs: [],
  ot_requests: [
    { employee_id: "a", amount: 600, work_date: "2026-12-05", status: "approved" },
    { employee_id: "a", amount: 600, work_date: "2026-12-20", status: "approved" },
    { employee_id: "b", amount: 750, work_date: "2026-12-31", status: "approved" },
    { employee_id: "b", amount: 900, work_date: "2026-12-10", status: "pending" },
    { employee_id: "c", amount: 600, work_date: "2026-12-11", status: "rejected" },
    { employee_id: "c", amount: 600, work_date: "2026-11-30", status: "approved" },
    { employee_id: "c", amount: 600, work_date: "2027-01-01", status: "approved" },
  ],
};

test("DATA-19: user client alone (RLS, no policy) gives OT 0 — this is the bug", async () => {
  const user = fakeClient("user", DATA, { blocked: ["ot_requests"] });
  const { rows } = await payroll.computePayroll(user, 2026, 12);
  assert.deepEqual(rows.map((r) => r.ot), [0, 0, 0]);
});

test("DATA-19: OT read through otClient sums only approved OT inside the month, and lands in net", async () => {
  const user = fakeClient("user", DATA, { blocked: ["ot_requests"] });
  const admin = fakeClient("admin", DATA);
  const { rows, total } = await payroll.computePayroll(user, 2026, 12, admin);
  const by = Object.fromEntries(rows.map((r) => [r.employeeId, r]));
  assert.equal(by.a.ot, 1200);
  assert.equal(by.b.ot, 750, "pending OT is not paid");
  assert.equal(by.c.ot, 0, "rejected and other-month OT is not paid");
  assert.equal(by.a.net, 20000 + 1200 - payroll.computeSSO(20000));
  assert.equal(by.b.net, 750);
  assert.equal(total, by.a.net + by.b.net + by.c.net);

  // admin client reads ot_requests only; every other table still goes through the user's RLS
  assert.deepEqual(admin.calls.map((c) => c.table), ["ot_requests"]);
  assert.ok(!user.calls.some((c) => c.table === "ot_requests"));
  assert.deepEqual(user.calls.map((c) => c.table).sort(), ["bonus_requests", "employee_compensation", "employees", "intern_logs", "welfare_payments"]);
  const otq = admin.calls[0];
  assert.deepEqual(otq.filters, [["eq", "status", "approved"], ["gte", "work_date", "2026-12-01"], ["lte", "work_date", "2026-12-31"]]);
});

test("DATA-19: otClient defaults to the passed client (old callers keep working)", async () => {
  const one = fakeClient("one", DATA);
  const { rows } = await payroll.computePayroll(one, 2026, 12);
  assert.equal(rows.find((r) => r.employeeId === "a").ot, 1200);
});

// ---- route + page: admin client only after the existing payroll gate ----
function harness(ctx) {
  const seen = { adminCreated: 0, computeArgs: null, redirected: null };
  const ADMIN = { tag: "admin" };
  const USER = { tag: "user" };
  const perms = load("lib/permissions.ts");
  const mocks = {
    "@/lib/auth": { getAccessContext: async () => ctx },
    "@/lib/permissions": { can: perms.can },
    "@/lib/supabase/server": { createClient: async () => USER },
    "@/lib/supabase/admin": { createAdminClient: () => (seen.adminCreated++, ADMIN) },
    "@/lib/payroll-period": load("lib/payroll-period.ts", { "@/lib/utils": utils }),
    "@/lib/payroll": {
      computePayroll: async (...args) => {
        seen.computeArgs = args;
        return { rows: [{ employeeId: "a", code: "A", name: "QA a", type: "ประจำ", status: "active", pay: 0, otherComp: [], ot: 1200, bonus: 0, welfare: 0, sso: 0, wht: 0, net: 1200, bankName: null, bankAccount: null }], total: 1200, period: "12/2026" };
      },
    },
    "next/navigation": { redirect: (to) => { seen.redirected = to; throw new Error("REDIRECT " + to); } },
    "next/link": { __esModule: true, default: () => null },
    "react/jsx-runtime": { jsx: () => null, jsxs: () => null, Fragment: "Fragment" },
    "@/components/ui": new Proxy({}, { get: (_, k) => (k === "statusBadge" ? () => ({ tone: "mint", label: "ทำงาน" }) : () => null) }),
    "@/components/Icon": { Icon: () => null },
    "@/lib/utils": { ...utils, formatTHB: (n) => String(n) },
  };
  return { seen, ADMIN, USER, mocks };
}
const CTX = (o) => ({ userId: "u", email: "qa@example.com", fullName: null, isOwner: false, employeeId: "e", perms: new Set(), ...o });
const ROLES = {
  owner: CTX({ isOwner: true }),
  hr: CTX({ perms: new Set(["people:sensitive_view"]) }),
  finance: CTX({ perms: new Set(["finance:view"]) }),
  staff: CTX({ perms: new Set(["people:view", "leave:view"]) }),
};

test("DATA-19: export gives 401/403 without touching the admin client, and passes it to computePayroll after the gate", async () => {
  const req = () => new Request("http://localhost/api/payroll/export?year=2026&month=12");
  {
    const h = harness(null);
    const res = await load("app/api/payroll/export/route.ts", h.mocks).GET(req());
    assert.equal(res.status, 401);
    assert.equal(h.seen.adminCreated, 0);
    assert.equal(h.seen.computeArgs, null);
  }
  {
    const h = harness(ROLES.staff);
    const res = await load("app/api/payroll/export/route.ts", h.mocks).GET(req());
    assert.equal(res.status, 403);
    assert.equal(h.seen.adminCreated, 0);
    assert.equal(h.seen.computeArgs, null);
  }
  for (const role of ["owner", "hr", "finance"]) {
    const h = harness(ROLES[role]);
    const res = await load("app/api/payroll/export/route.ts", h.mocks).GET(req());
    assert.equal(res.status, 200, role);
    assert.equal(h.seen.adminCreated, 1, role);
    const [client, y, m, ot] = h.seen.computeArgs;
    assert.equal(client, h.USER, `${role}: other tables via user client`);
    assert.equal(ot, h.ADMIN, `${role}: OT via admin client`);
    assert.deepEqual([y, m], [2026, 12]);
    const csv = await res.text();
    assert.match(csv, /QA a,ประจำ,active,0,1200,/, `${role}: OT column in CSV`);
  }
});

test("DATA-19: payroll page redirects without the admin client, and reads OT with it after the gate", async () => {
  {
    const h = harness(ROLES.staff);
    await assert.rejects(load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({}) }), /REDIRECT \/dashboard/);
    assert.equal(h.seen.redirected, "/dashboard");
    assert.equal(h.seen.adminCreated, 0);
    assert.equal(h.seen.computeArgs, null);
  }
  for (const role of ["owner", "hr", "finance"]) {
    const h = harness(ROLES[role]);
    await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({}) });
    assert.equal(h.seen.redirected, null, role);
    assert.equal(h.seen.adminCreated, 1, role);
    assert.equal(h.seen.computeArgs[0], h.USER);
    assert.equal(h.seen.computeArgs[3], h.ADMIN);
  }
});

test("DATA-19: no RLS/policy change and the admin client stays server-side", () => {
  const files = fs.readdirSync("supabase/migrations");
  for (const f of files) {
    const s = fs.readFileSync(`supabase/migrations/${f}`, "utf8");
    assert.doesNotMatch(s, /create policy[^;]*on (public\.)?ot_requests/i, `${f} must not add an ot_requests policy`);
  }
  for (const p of ["app/(app)/payroll/page.tsx", "app/api/payroll/export/route.ts", "lib/payroll.ts"]) {
    assert.doesNotMatch(fs.readFileSync(p, "utf8"), /^["']use client["']/m, `${p} must stay server-only`);
  }
});

// ---- SNOW low finding: export must reject a bad year/month with 400 (Thai text) ----
const period = load("lib/payroll-period.ts", { "@/lib/utils": utils });
const NOW = new Date(2026, 11, 26);
const P = (q) => period.parsePayrollPeriod(new URLSearchParams(q), NOW);

test("payroll period: missing values keep the old default (this month), valid values pass", () => {
  assert.equal(JSON.stringify(P("")), JSON.stringify({ ok: true, year: 2026, month: 12 }));
  assert.equal(JSON.stringify(P("year=2026&month=1")), JSON.stringify({ ok: true, year: 2026, month: 1 }));
  assert.equal(JSON.stringify(P("year=2025&month=07")), JSON.stringify({ ok: true, year: 2025, month: 7 }));
  assert.equal(JSON.stringify(P("month=3")), JSON.stringify({ ok: true, year: 2026, month: 3 }));
  assert.equal(JSON.stringify(P("year=2027&month=12")), JSON.stringify({ ok: true, year: 2027, month: 12 }), "next year is allowed");
});

test("payroll period: month outside 1–12 or not a number is rejected", () => {
  for (const m of ["0", "13", "-1", "1.5", "abc", "1e1", "123"]) {
    const r = P(`year=2026&month=${m}`);
    assert.equal(r.ok, false, m);
    assert.match(r.error, /เดือนไม่ถูกต้อง/, m);
  }
});

test("payroll period: unreasonable years are rejected, Buddhist-era years get a hint", () => {
  for (const y of ["1999", "2028", "99", "20266", "abcd", "-2026"]) {
    const r = P(`year=${y}&month=1`);
    assert.equal(r.ok, false, y);
    assert.match(r.error, /ปีไม่ถูกต้อง/, y);
  }
  const be = P("year=2569&month=12");
  assert.equal(be.ok, false);
  assert.match(be.error, /พ\.ศ\..*2026/);
});

test("payroll export: bad year/month answers 400 in Thai before any data is read", async () => {
  for (const q of ["year=2026&month=13", "year=2026&month=0", "year=1900&month=5", "year=2569&month=1", "year=x&month=1"]) {
    const h = harness(ROLES.owner);
    const res = await load("app/api/payroll/export/route.ts", h.mocks).GET(new Request(`http://localhost/api/payroll/export?${q}`));
    assert.equal(res.status, 400, q);
    assert.match(res.headers.get("content-type"), /text\/plain; charset=utf-8/);
    assert.match(await res.text(), /ไม่ถูกต้อง/, q);
    assert.equal(h.seen.adminCreated, 0, `${q}: admin client not created`);
    assert.equal(h.seen.computeArgs, null, `${q}: no payroll read`);
  }
  // permission gate still comes first: staff with a bad month still gets 403
  const h = harness(ROLES.staff);
  const res = await load("app/api/payroll/export/route.ts", h.mocks).GET(new Request("http://localhost/api/payroll/export?month=13"));
  assert.equal(res.status, 403);
  // no query at all still exports the current month
  const h2 = harness(ROLES.owner);
  const ok = await load("app/api/payroll/export/route.ts", h2.mocks).GET(new Request("http://localhost/api/payroll/export"));
  assert.equal(ok.status, 200);
  const t = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
  assert.deepEqual(h2.seen.computeArgs.slice(1, 3), [Number(t.slice(0, 4)), Number(t.slice(5, 7))], "current month in Thai time");
});

test("payroll period: default month follows Thai time, same as the /payroll page (DATA-09)", () => {
  // 30 พ.ย. 18:00 UTC = 1 ธ.ค. 01:00 น. เวลาไทย → ต้องเป็นเดือน 12 ไม่ใช่ 11
  const early = period.parsePayrollPeriod(new URLSearchParams(""), new Date(Date.UTC(2026, 10, 30, 18, 0)));
  assert.equal(JSON.stringify(early), JSON.stringify({ ok: true, year: 2026, month: 12 }));
  // 31 ธ.ค. 20:00 UTC = 1 ม.ค. ปีถัดไป เวลาไทย
  const ny = period.parsePayrollPeriod(new URLSearchParams(""), new Date(Date.UTC(2026, 11, 31, 20, 0)));
  assert.equal(JSON.stringify(ny), JSON.stringify({ ok: true, year: 2027, month: 1 }));
});
