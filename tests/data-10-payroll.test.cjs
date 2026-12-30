// DATA-10: payroll knows the compensation type, uses only compensation active in the month,
// has a month picker that matches the CSV export, and WFH counts approved days only.
// Synthetic data only, no network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, mocks = {}, globals = {}) {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const req = (id) => {
    if (id in mocks) return mocks[id];
    throw new Error(`unexpected import ${id} in ${path}`);
  };
  vm.runInNewContext(src, { exports, console, require: req, Response, Request, URL, URLSearchParams, RegExp, Promise, Set, Math, Number, String, Date, Object, Array, JSON, ...globals });
  return exports;
}
const J = (v) => JSON.stringify(v);

function fakeClient(tables) {
  return {
    from(table) {
      const filters = [];
      const b = {
        select: () => b,
        order: () => b,
        in: (c, v) => (filters.push((r) => v.includes(r[c])), b),
        eq: (c, v) => (filters.push((r) => r[c] === v), b),
        gte: (c, v) => (filters.push((r) => r[c] >= v), b),
        lte: (c, v) => (filters.push((r) => r[c] <= v), b),
        then(resolve, reject) {
          let rows = tables[table] ?? [];
          for (const f of filters) rows = rows.filter(f);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return b;
    },
  };
}

const intern = { stipendDays: () => 0, stipendAmount: () => 0, DEFAULT_STIPEND: 200 };
// real Thai-time helpers (DATA-09), with the two styling imports stubbed
const utilsFor = (globals = {}) => load("lib/utils.ts", { clsx: { clsx: () => "" }, "tailwind-merge": { twMerge: () => "" } }, globals);
const BKK = (d = new Date()) => { const t = d.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }); return [Number(t.slice(0, 4)), Number(t.slice(5, 7))]; };
// a Date whose "now" is fixed, for the 00:00–07:00 Thai-time edge
function fixedDate(iso) {
  const T = Date.parse(iso);
  return class extends Date { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } };
}

const payroll = load("lib/payroll.ts", { "@/lib/intern": intern, "@/lib/utils": utilsFor() });

const EMP = (id, extra = {}) => ({ id, employee_code: id.toUpperCase(), first_name: `QA ${id}`, last_name: null, nickname: null, status: "active", start_date: "2025-01-06", social_security: "enrolled", employment_types: { name: "ประจำ", key: "full_time" }, ...extra });
// newest first, like the real query
const COMP = (employee_id, comp_type, amount, effective_date, end_date = null) => ({ employee_id, comp_type, amount, effective_date, end_date });
const byId = (rows) => Object.fromEntries(rows.map((r) => [r.employeeId, r]));

async function run(employees, comp, y = 2026, m = 12) {
  comp = comp.slice().sort((a, b) => (a.effective_date < b.effective_date ? 1 : -1));
  const c = fakeClient({ employees, employee_compensation: comp, bonus_requests: [], welfare_payments: [], intern_logs: [], ot_requests: [] });
  return payroll.computePayroll(c, y, m, c);
}

test("DATA-10: 4 non-monthly types are shown with a label and kept out of pay/net; monthly is paid", async () => {
  const { rows, total } = await run(
    [EMP("m"), EMP("d", { social_security: "none" }), EMP("h", { social_security: "none" }), EMP("s", { status: "freelance", social_security: "none" }), EMP("p", { status: "freelance", social_security: "none" })],
    [COMP("m", "monthly_salary", 20000, "2026-01-01"), COMP("d", "per_day", 800, "2026-01-01"), COMP("h", "hourly", 150, "2026-01-01"), COMP("s", "per_show", 3000, "2026-01-01"), COMP("p", "project", 15000, "2026-01-01")]
  );
  const r = byId(rows);
  assert.equal(r.m.pay, 20000);
  assert.equal(r.m.sso, payroll.computeSSO(20000));
  assert.equal(J(r.m.otherComp), "[]");
  const expect = { d: ["per_day", "รายวัน", "วัน", 800], h: ["hourly", "รายชั่วโมง", "ชั่วโมง", 150], s: ["per_show", "ต่อโชว์", "โชว์", 3000], p: ["project", "ต่อโปรเจกต์", "โปรเจกต์", 15000] };
  for (const [id, [compType, label, unit, rate]] of Object.entries(expect)) {
    assert.equal(r[id].pay, 0, `${id}: not treated as a monthly salary any more`);
    assert.equal(r[id].net, 0, `${id}: not in net`);
    assert.equal(r[id].wht, 0, `${id}: no tax on an amount that is not paid here`);
    assert.equal(J(r[id].otherComp), J([{ compType, label, unit, rate }]), id);
  }
  assert.equal(total, r.m.net, "total = monthly salaries only");
});

test("DATA-10: only compensation active in the month is used (effective/end dates)", async () => {
  const { rows } = await run(
    [EMP("a"), EMP("b"), EMP("c"), EMP("d"), EMP("e")],
    [
      // a: raise mid-December counts for December (latest effective ≤ month end, same as before)
      COMP("a", "monthly_salary", 20000, "2026-01-01"), COMP("a", "monthly_salary", 22000, "2026-12-15"),
      // b: raise from January is not used in December
      COMP("b", "monthly_salary", 18000, "2026-01-01"), COMP("b", "monthly_salary", 25000, "2027-01-01"),
      // c: salary ended in November → nothing in December (old code still paid it)
      COMP("c", "monthly_salary", 30000, "2026-01-01", "2026-11-30"),
      // d: salary ended mid-December still counts for December; a per_day rate that ended in October is ignored
      COMP("d", "monthly_salary", 15000, "2026-01-01", "2026-12-15"), COMP("d", "per_day", 500, "2026-01-01", "2026-10-31"),
      // e: monthly salary ended, switched to per_day → shows the per_day label, pay 0 (old code paid 900 as a monthly salary)
      COMP("e", "monthly_salary", 16000, "2025-01-01", "2026-06-30"), COMP("e", "per_day", 900, "2026-07-01"),
    ]
  );
  const r = byId(rows);
  assert.equal(r.a.pay, 22000);
  assert.equal(r.b.pay, 18000);
  assert.equal(r.c.pay, 0);
  assert.equal(r.d.pay, 15000);
  assert.equal(J(r.d.otherComp), "[]");
  assert.equal(r.e.pay, 0);
  assert.equal(J(r.e.otherComp.map((o) => [o.compType, o.rate])), J([["per_day", 900]]));
});

test("DATA-10: a past month uses that month's compensation", async () => {
  const comp = [COMP("a", "monthly_salary", 20000, "2026-01-01"), COMP("a", "monthly_salary", 22000, "2026-12-15")];
  assert.equal((await run([EMP("a")], comp, 2026, 11)).rows[0].pay, 20000);
  assert.equal((await run([EMP("a")], comp, 2026, 12)).rows[0].pay, 22000);
});

test("DATA-10: owner-pending settings keep the old behaviour by default and switch in one place", async () => {
  assert.equal(payroll.PAYROLL_SETTINGS.midMonthJoiner, "full_month");
  assert.equal(payroll.PAYROLL_SETTINGS.socialSecurityWhenBlank, "enrolled");
  const emps = [EMP("j", { start_date: "2026-12-16" }), EMP("x", { social_security: null })];
  const comp = [COMP("j", "monthly_salary", 31000, "2026-12-16"), COMP("x", "monthly_salary", 20000, "2026-01-01")];

  let r = byId((await run(emps, comp)).rows);
  assert.equal(r.j.pay, 31000, "joiner on 16 Dec gets the full month (old behaviour)");
  assert.equal(r.x.sso, payroll.computeSSO(20000), "blank social security = enrolled (old behaviour)");
  assert.equal(r.x.wht, 0);

  payroll.PAYROLL_SETTINGS.midMonthJoiner = "prorate";
  payroll.PAYROLL_SETTINGS.socialSecurityWhenBlank = "not_enrolled";
  try {
    r = byId((await run(emps, comp)).rows);
    assert.equal(r.j.pay, 16000, "16–31 Dec = 16/31 of 31,000");
    assert.equal(r.x.sso, 0);
    assert.equal(r.x.wht, Math.round(20000 * payroll.WHT_RATE));
  } finally {
    payroll.PAYROLL_SETTINGS.midMonthJoiner = "full_month";
    payroll.PAYROLL_SETTINGS.socialSecurityWhenBlank = "enrolled";
  }
  assert.equal(payroll.salaryForMonth(31000, "2026-12-01", "2026-12-01", "2026-12-31", "prorate"), 31000, "start on the 1st = full month");
  assert.equal(payroll.salaryForMonth(31000, "2026-11-20", "2026-12-01", "2026-12-31", "prorate"), 31000, "started earlier = full month");
});

// ---- page month picker: same period parser and same computePayroll call as the CSV export ----
function harness({ rows, total = 0, globals = {} } = {}) {
  const seen = { compute: [], props: [] };
  const utils = utilsFor(globals);
  const perms = load("lib/permissions.ts");
  const rec = (type, props) => (seen.props.push(props ?? {}), null);
  const mocks = {
    "@/lib/auth": { getAccessContext: async () => ({ userId: "u", email: "qa@example.com", isOwner: true, employeeId: "e", perms: new Set() }) },
    "@/lib/permissions": { can: perms.can },
    "@/lib/supabase/server": { createClient: async () => ({ tag: "user" }) },
    "@/lib/supabase/admin": { createAdminClient: () => ({ tag: "admin" }) },
    "@/lib/payroll-period": load("lib/payroll-period.ts", { "@/lib/utils": utils }, globals),
    "@/lib/payroll": {
      computePayroll: async (...args) => {
        seen.compute.push(args.slice(1, 3));
        return { rows: rows ?? [{ employeeId: "a", code: "A", name: "QA a", type: "ฟรีแลนซ์", status: "freelance", pay: 0, otherComp: [{ compType: "per_day", label: "รายวัน", unit: "วัน", rate: 800 }], ot: 0, bonus: 0, welfare: 0, sso: 0, wht: 0, net: 0, bankName: null, bankAccount: null }], total, period: `${String(args[2]).padStart(2, "0")}/${args[1]}` };
      },
    },
    "next/navigation": { redirect: (to) => { throw new Error("REDIRECT " + to); } },
    "react/jsx-runtime": { jsx: rec, jsxs: rec, Fragment: "Fragment" },
    "@/components/ui": new Proxy({}, { get: (_, k) => (k === "statusBadge" ? () => ({ tone: "mint", label: "ทำงาน" }) : () => null) }),
    "@/components/Icon": { Icon: () => null },
    "@/lib/utils": { formatTHB: (n) => String(n), bangkokYearMonth: utils.bangkokYearMonth },
    "next/link": { __esModule: true, default: () => null },
  };
  return { seen, mocks };
}

test("DATA-10: month picker reads ?year=&month=, links the CSV for the same month, and the CSV computes the same period", async () => {
  const h = harness();
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({ year: "2026", month: "3" }) });
  assert.equal(J(h.seen.compute[0]), J([2026, 3]));
  const hrefs = h.seen.props.map((p) => p.href).filter(Boolean);
  assert.ok(hrefs.includes("/api/payroll/export?year=2026&month=3"), "CSV link for the chosen month");
  assert.ok(hrefs.includes("/payroll?year=2026&month=2") && hrefs.includes("/payroll?year=2026&month=4"), "prev/next month links");
  const selects = h.seen.props.filter((p) => p.name === "month" || p.name === "year").map((p) => [p.name, p.defaultValue]);
  assert.equal(J(selects), J([["month", "3"], ["year", "2026"]]));

  const csvRes = await load("app/api/payroll/export/route.ts", h.mocks).GET(new Request("http://localhost/api/payroll/export?year=2026&month=3"));
  assert.equal(csvRes.status, 200);
  assert.equal(J(h.seen.compute[1]), J([2026, 3]), "CSV uses the same year/month");
  const csv = await csvRes.text();
  assert.match(csv.split("\r\n")[0], /ค่าตอบแทนแบบอื่น \(ไม่รวมในยอด\)$/);
  assert.match(csv, /รายวัน 800\/วัน/);
  const cols = csv.split("\r\n").map((l) => l.split(",").length);
  assert.ok(cols.every((n) => n === cols[0]), "every CSV line has the same number of columns");
});

test("DATA-10: January/December wrap and a bad month falls back to this month with a Thai notice", async () => {
  let h = harness();
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({ year: "2026", month: "1" }) });
  assert.ok(h.seen.props.some((p) => p.href === "/payroll?year=2025&month=12"));
  h = harness();
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({ year: "2026", month: "13" }) });
  assert.equal(J(h.seen.compute[0]), J(BKK()), "falls back to this month in Thai time");
  assert.ok(h.seen.props.some((p) => p.role === "alert"), "shows a notice instead of a silent empty month");
});

test("DATA-10: WFH counts approved days only (not rows, not cancelled/rejected)", () => {
  const wa = load("components/leave/WorkArrangement.tsx", {
    "react/jsx-runtime": { jsx: () => null, jsxs: () => null },
    "@/lib/supabase/server": { createClient: async () => null },
    "@/components/ui": { Card: () => null },
    "@/components/Icon": { Icon: () => null },
    "@/components/leave/WorkArrangementForm": { WorkArrangementForm: () => null },
    "@/lib/utils": utilsFor(),
  });
  const W = (status, total_days, key = "wfh") => ({ status, total_days, leave_types: { key } });
  const rows = [W("approved", 1), W("approved", 2), W("cancelled", 1), W("rejected", 1), W("pending", 1), W("approved", 1, "onsite"), W("approved", "0.5")];
  assert.equal(wa.countArrangementDays(rows, "wfh"), 3.5);
  assert.equal(wa.countArrangementDays(rows, "onsite"), 1);
  const src = fs.readFileSync("components/leave/WorkArrangement.tsx", "utf8");
  assert.match(src, /\.eq\("status", "approved"\)/, "query reads approved rows only");
});

// ---- SNOW seq 560: rebase onto main kept #41 (Thai-time month) and #45 (not-set-up notice) ----
test("DATA-10 × #41: default month and fallback follow Thai time, CSV with no query gets the same month", async () => {
  // 30 Nov 18:00 UTC = 1 Dec 01:00 in Bangkok → December, not November
  const globals = { Date: fixedDate("2026-11-30T18:00:00Z") };
  for (const sp of [{}, { year: "2026", month: "13" }]) {
    const h = harness({ globals });
    await load("app/(app)/payroll/page.tsx", h.mocks, globals).default({ searchParams: Promise.resolve(sp) });
    assert.equal(J(h.seen.compute[0]), J([2026, 12]), J(sp));
    assert.ok(h.seen.props.some((p) => p.href === "/api/payroll/export?year=2026&month=12"), "CSV link is the month on screen");
    const yearOpts = h.seen.props.filter((p) => p.value && /^\d{4}$/.test(p.value)).map((p) => Number(p.value));
    assert.equal(Math.max(...yearOpts), 2027, "year list = Thai current year + 1");
  }
  const h = harness({ globals });
  const res = await load("app/api/payroll/export/route.ts", h.mocks, globals).GET(new Request("http://localhost/api/payroll/export"));
  assert.equal(res.status, 200);
  assert.equal(J(h.seen.compute[0]), J([2026, 12]), "CSV with no query = same Thai month as the page");
  const src = fs.readFileSync("app/(app)/payroll/page.tsx", "utf8");
  assert.doesNotMatch(src, /now\.getMonth\(\)|now\.getFullYear\(\)/);
  assert.match(src, /computePayroll\(supabase, year, month, createAdminClient\(\)\)/, "admin OT client stays the 4th argument");
});

test("DATA-10 × #45: someone with only another compensation type is not 'ยังไม่มีข้อมูลเงินเดือน'", async () => {
  const notSet = (h) => h.seen.props.some((p) => p["data-payroll-not-set"] !== undefined);
  const other = { employeeId: "a", code: "A", name: "QA a", type: "ฟรีแลนซ์", status: "freelance", pay: 0, otherComp: [{ compType: "per_show", label: "ต่อโชว์", unit: "โชว์", rate: 3000 }], ot: 0, bonus: 0, welfare: 0, sso: 0, wht: 0, net: 0, bankName: null, bankAccount: null };
  const empty = { ...other, otherComp: [] };
  let h = harness({ rows: [other], total: 0 });
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({}) });
  assert.equal(notSet(h), false, "other compensation counts as set up");
  assert.ok(h.seen.props.some((p) => p.value === 0), "total card shows the number, not 'ยังไม่ตั้งค่า'");
  h = harness({ rows: [empty], total: 0 });
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({}) });
  assert.equal(notSet(h), true, "nobody has any compensation → notice still shows");
  assert.ok(h.seen.props.some((p) => p.value === "ยังไม่ตั้งค่า"));
});

// ---- PPL-37: RAINBOW P1–P4 ----
test("DATA-10 P1–P4: badge on one line, ฿0 other-comp reads แยกคิด, honest count card, phone month row", async () => {
  const other = { employeeId: "a", code: "A", name: "QA a", type: "ฟรีแลนซ์", status: "freelance", pay: 0, otherComp: [{ compType: "per_show", label: "ต่อโชว์", unit: "โชว์", rate: 3000 }], ot: 0, bonus: 0, welfare: 0, sso: 0, wht: 0, net: 0, bankName: null, bankAccount: null };
  const paid = { ...other, employeeId: "b", code: "B", name: "QA b", otherComp: [], pay: 20000, net: 19000 };
  const h = harness({ rows: [other, paid], total: 19000 });
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({ year: "2026", month: "3" }) });
  const card = h.seen.props.find((p) => p.label === "คนที่มียอดในตาราง");
  assert.ok(card, "P3 card relabelled");
  assert.equal(card.value, 1, "only the person with an amount");
  assert.equal(card.hint, "ค่าตอบแทนแบบอื่น 1 คน คิดแยก");
  assert.equal(h.seen.props.filter((p) => p["data-payroll-separate"] !== undefined).length, 1, "P2 one แยกคิด cell");
  const src = fs.readFileSync("app/(app)/payroll/page.tsx", "utf8");
  assert.doesNotMatch(src, /· ไม่รวมในยอด<\/Badge>/, "P1 note moved out of the badge");
  assert.match(src, /<span className="whitespace-nowrap">\{o\.label\}/);
  assert.match(src, /text-xs text-muted mt-0\.5 whitespace-nowrap">ไม่รวมในยอด/);
  assert.match(src, /data-payroll-current className="font-semibold text-center sm:hidden">\{TH_MONTHS\[month - 1\]\} \{year \+ 543\}/, "P4 month name between prev/next on phones");
  assert.match(src, />ดู<\/button>/);
  assert.doesNotMatch(src, /ดูเดือนนี้/);
});

// ---- PPL-42: RAINBOW T1 (one-line headers + pinned name column) and T2 (no "—" above badges) ----
test("DATA-10 T1: every header and short cell stays on one line, full Thai words, name column pinned left", async () => {
  const src = fs.readFileSync("app/(app)/payroll/page.tsx", "utf8");
  const ths = [...src.matchAll(/<th\b[^>]*>([^<]*)<\/th>/g)];
  assert.equal(ths.length, 9, "9 header cells");
  for (const [tag, label] of ths) {
    assert.ok(/whitespace-nowrap/.test(tag) || /className=\{STICKY\}/.test(tag), `header "${label}" is nowrap`);
  }
  assert.deepEqual(ths.map((m) => m[1]), ["พนักงาน", "ประเภท", "เงินเดือน/เบี้ย", "OT", "โบนัส", "สวัสดิการ", "ประกันสังคม", "หัก ณ ที่จ่าย", "สุทธิ"], "full words kept");
  assert.doesNotMatch(src, />[^<{]*(WHT|ภาษีหัก)[^<]*</, "no abbreviated header text");
  const sticky = src.match(/const STICKY_BASE = "([^"]+)"/)[1];
  for (const c of ["sticky", "left-0", "z-10", "bg-white", "max-w-[9rem]", "lg:max-w-none"]) assert.ok(sticky.split(" ").includes(c), `name column has ${c}`);
  assert.match(src, /const STICKY = `\$\{STICKY_BASE\} py-2 font-medium whitespace-nowrap`/);
  assert.match(src, /<th data-payroll-sticky className=\{STICKY\}>พนักงาน<\/th>/);
  assert.match(src, /<td data-payroll-sticky className=\{`\$\{STICKY_TD\} py-3`\}>/);
  assert.match(src, /font-medium line-clamp-2 break-words max-w-\[8rem\] lg:max-w-none lg:whitespace-nowrap" title=\{r\.name\}/, "T5: long names wrap to 2 lines on phones, one full line on lg, full name in title");
  assert.match(src, /<Badge tone=\{sb\.tone\} className="whitespace-nowrap shrink-0">/, "status badge does not split");
  assert.match(src, /<td className="px-2 py-3 text-muted whitespace-nowrap">\{r\.type \?\? "—"\}<\/td>/, "type cell (ฟรีแลนซ์) does not split");
  const tds = [...src.matchAll(/<td className="px-2 py-3 text-right[^"]*"/g)].map((m) => m[0]);
  assert.equal(tds.length, 8, "8 number cells");
  for (const t of tds) assert.match(t, /whitespace-nowrap/, t);
});

test("DATA-10 T5: the name cell is not cut to one line with … on phones (line-clamp-2, no truncate)", () => {
  const src = fs.readFileSync("app/(app)/payroll/page.tsx", "utf8");
  const name = src.match(/<div className="([^"]*)" title=\{r\.name\}>\{r\.name\}<\/div>/);
  assert.ok(name, "name cell found");
  const cls = name[1].split(" ");
  assert.ok(cls.includes("line-clamp-2"), "2 lines on phones");
  assert.ok(!cls.includes("truncate"), "no one-line … on the name");
  assert.ok(cls.includes("lg:whitespace-nowrap") && cls.includes("lg:max-w-none"), "desktop keeps one full line");
});

test("DATA-10 T2: no '—' above the other-compensation badge; '—' stays for nobody-paid, amount for paid", async () => {
  const other = { employeeId: "a", code: "A", name: "QA a", type: "ฟรีแลนซ์", status: "freelance", pay: 0, otherComp: [{ compType: "per_show", label: "ต่อโชว์", unit: "โชว์", rate: 3000 }], ot: 0, bonus: 0, welfare: 0, sso: 0, wht: 0, net: 0, bankName: null, bankAccount: null };
  const empty = { ...other, employeeId: "c", otherComp: [] };
  const paid = { ...other, employeeId: "b", otherComp: [], pay: 20000, net: 19000 };
  const h = harness({ rows: [other, empty, paid], total: 19000 });
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({ year: "2026", month: "3" }) });
  // the pay cell is the one whose children are [amount-or-dash, otherComp.map(...)]
  const payCells = h.seen.props.filter((p) => Array.isArray(p.children) && Array.isArray(p.children[1]) && /text-right/.test(p.className ?? ""));
  assert.equal(payCells.length, 3);
  assert.deepEqual(payCells.map((p) => p.children[0]), [null, "—", "20000"]);
});

// ---- PPL-58: RAINBOW T3 (owner chose "ยังไม่ตั้งค่า"): net of someone with no compensation at all is not ฿0 on the page; CSV keeps 0 ----
test("DATA-10 T3: noComp is true only for a non-intern with no compensation row at all", async () => {
  const { rows } = await run(
    [EMP("none"), EMP("paid"), EMP("other", { social_security: "none" }), EMP("ended"), EMP("future"), EMP("zero"), EMP("i", { employment_types: { name: "ฝึกงาน", key: "intern" } })],
    [COMP("paid", "monthly_salary", 20000, "2026-01-01"), COMP("other", "per_show", 3000, "2026-01-01"), COMP("ended", "monthly_salary", 18000, "2025-01-01", "2026-06-30"), COMP("future", "monthly_salary", 18000, "2027-01-01"), COMP("zero", "monthly_salary", 0, "2026-01-01")]
  );
  const r = byId(rows);
  assert.equal(r.none.noComp, true, "nothing in the file → not set up");
  assert.equal(r.none.net, 0, "the number itself is unchanged (formula untouched)");
  for (const id of ["paid", "other", "ended", "future", "zero", "i"]) assert.equal(r[id].noComp, false, `${id}: has a row (or is an intern on stipend) → set up`);
  assert.equal(r.ended.net, 0, "comp that ended earlier still reads ฿0, not ยังไม่ตั้งค่า");
});

test("DATA-10 T3: page shows a muted ยังไม่ตั้งค่า instead of ฿0; แยกคิด, real ฿0 and amounts stay; CSV keeps 0", async () => {
  const base = { code: "A", name: "QA a", type: "ประจำ", status: "active", pay: 0, otherComp: [], ot: 0, bonus: 0, welfare: 0, sso: 0, wht: 0, net: 0, bankName: null, bankAccount: null };
  const unset = { ...base, employeeId: "u", noComp: true };
  const zero = { ...base, employeeId: "z", noComp: false };
  const other = { ...base, employeeId: "o", noComp: false, otherComp: [{ compType: "per_show", label: "ต่อโชว์", unit: "โชว์", rate: 3000 }] };
  const bonusOnly = { ...base, employeeId: "b", noComp: true, bonus: 500, net: 500 };
  const paid = { ...base, employeeId: "p", noComp: false, pay: 20000, sso: 875, net: 19125 };
  const h = harness({ rows: [unset, zero, other, bonusOnly, paid], total: 19625 });
  await load("app/(app)/payroll/page.tsx", h.mocks).default({ searchParams: Promise.resolve({ year: "2026", month: "12" }) });
  const unsetCells = h.seen.props.filter((p) => p["data-payroll-unset"] !== undefined);
  assert.equal(unsetCells.length, 1, "only the person with no compensation at all");
  assert.equal(unsetCells[0].children, "ยังไม่ตั้งค่า");
  assert.equal(unsetCells[0].className, "font-normal text-muted", "muted, not bold like an amount");
  assert.equal(h.seen.props.filter((p) => p["data-payroll-separate"] !== undefined).length, 1, "แยกคิด still for other-comp");
  const netCells = h.seen.props.filter((p) => /font-semibold whitespace-nowrap/.test(p.className ?? "") && /text-right/.test(p.className ?? ""));
  assert.equal(netCells.length, 5, "5 net cells");
  assert.deepEqual(netCells.map((p) => (typeof p.children === "string" ? p.children : "span")), ["span", "0", "span", "500", "19125"], "real ฿0 (comp set) and amounts unchanged; noComp with a bonus shows the number");
  assert.ok(h.seen.props.some((p) => p.children === "19625"), "footer total unchanged");

  const csv = await (await load("app/api/payroll/export/route.ts", h.mocks).GET(new Request("http://localhost/api/payroll/export?year=2026&month=12"))).text();
  const lines = csv.split("\r\n");
  assert.equal(lines.length, 7, "header + 5 rows + total");
  const netCol = lines[0].replace(/^\uFEFF/, "").split(",").indexOf("สุทธิ");
  assert.equal(netCol, 10);
  assert.deepEqual(lines.slice(1, 6).map((l) => l.split(",")[netCol]), ["0", "0", "0", "500", "19125"], "CSV keeps the number 0 (finance file format unchanged)");
  assert.doesNotMatch(csv, /ยังไม่ตั้งค่า/, "the word is page-only");
});
