// DATA-14 — กันรายการยาวถูกตัดเงียบ
// ใช้โค้ดจริงของ lib/long-lists.ts, lib/intern-logs.ts, lib/intern.ts (transpile แล้วรันใน vm)
// และ client จำลองที่ตัดผลลัพธ์ที่ 1,000 แถวต่อคำขอแบบเดียวกับ PostgREST (max-rows)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, deps = {}, globals = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, {
    exports,
    require: (name) => {
      if (name in deps) return deps[name];
      throw Error("Unexpected dependency: " + name);
    },
    Date, Math, Number, Array, Set, Map, Promise, Object, String, JSON,
    ...globals,
  });
  return exports;
}
const intern = load("lib/intern.ts");
const longLists = load("lib/long-lists.ts");
const internLogs = load("lib/intern-logs.ts", { "@/lib/intern": intern, "@/lib/long-lists": longLists });

// ---- client จำลอง: รองรับ select/eq/in/gte/lte/order/range/limit/maybeSingle/count/head และตัดที่ MAX_ROWS ----
const MAX_ROWS = 1000;
function fakeClient(tables, calls = []) {
  return {
    from(table) {
      const st = { table, filters: [], orders: [], from: 0, to: null, limit: null, count: null, head: false, single: false };
      const b = {
        select(_cols, opts = {}) { st.count = opts.count ?? null; st.head = !!opts.head; return b; },
        eq(c, v) { st.filters.push((r) => r[c] === v); return b; },
        in(c, vs) { st.filters.push((r) => vs.includes(r[c])); return b; },
        gte(c, v) { st.filters.push((r) => r[c] >= v); return b; },
        lte(c, v) { st.filters.push((r) => r[c] <= v); return b; },
        order(c, o = {}) { st.orders.push([c, o.ascending !== false]); return b; },
        range(a, z) { st.from = a; st.to = z; return b; },
        limit(n) { st.limit = n; return b; },
        maybeSingle() { st.single = true; return b; },
        then(res, rej) { return Promise.resolve(run()).then(res, rej); },
      };
      function run() {
        calls.push(st);
        let rows = (tables[table] ?? []).filter((r) => st.filters.every((f) => f(r)));
        const count = st.count === "exact" ? rows.length : null;
        if (st.head) return { data: null, count, error: null };
        rows = [...rows].sort((x, y) => {
          for (const [c, asc] of st.orders) {
            if (x[c] < y[c]) return asc ? -1 : 1;
            if (x[c] > y[c]) return asc ? 1 : -1;
          }
          return 0;
        });
        let end = st.to == null ? rows.length : st.to + 1;
        if (st.limit != null) end = Math.min(end, st.from + st.limit);
        end = Math.min(end, st.from + MAX_ROWS); // ← เพดาน 1,000 แถวของ PostgREST
        rows = rows.slice(st.from, end);
        if (st.single) return { data: rows[0] ?? null, count, error: null };
        return { data: rows, count, error: null };
      }
      return b;
    },
  };
}

const addDays = (ymd, n) => new Date(Date.parse(ymd + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const daysBack = (end, n) => Array.from({ length: n }, (_, i) => addDays(end, -i)); // end, end-1, ...

// คำนวณแบบเดิม: ดึงทั้งตารางเรียงใหม่→เก่า (ถูกตัดที่ 1,000) แล้วส่งเข้า stipendDays
async function legacyDates(client, ids) {
  const { data } = await client.from("intern_logs").select("intern_id, log_date, content").in("intern_id", ids).order("log_date", { ascending: false });
  return data;
}

test("fetchAllRows ดึงครบทุกหน้า แม้ฐานตัดที่ 1,000 แถวต่อคำขอ", async () => {
  const rows = Array.from({ length: 2345 }, (_, i) => ({ id: i }));
  const c = fakeClient({ t: rows });
  const r = await longLists.fetchAllRows((a, b) => c.from("t").select("id").order("id").range(a, b));
  assert.equal(r.rows.length, 2345);
  assert.equal(r.truncated, false);
  assert.equal(JSON.stringify(r.rows.map((x) => x.id)), JSON.stringify(rows.map((x) => x.id)));
});

test("fetchAllRows แจ้ง truncated เมื่อเกินเพดานหน้า และคืน error ไม่กลืนเงียบ", async () => {
  const c = fakeClient({ t: Array.from({ length: 50 }, (_, i) => ({ id: i })) });
  const capped = await longLists.fetchAllRows((a, b) => c.from("t").select("id").order("id").range(a, b), { pageSize: 10, maxPages: 3 });
  assert.equal(capped.rows.length, 30);
  assert.equal(capped.truncated, true);
  const failed = await longLists.fetchAllRows(async () => ({ data: null, error: { message: "boom" } }));
  assert.equal(failed.error, "boom");
});

test("parsePage / pageRange / pageCount", () => {
  assert.equal(longLists.parsePage(undefined), 1);
  assert.equal(longLists.parsePage("abc"), 1);
  assert.equal(longLists.parsePage("-3"), 1);
  assert.equal(longLists.parsePage(["4", "9"]), 4);
  assert.equal(longLists.parsePage("2.7"), 2);
  assert.deepEqual({ ...longLists.pageRange(1) }, { from: 0, to: 49 });
  assert.deepEqual({ ...longLists.pageRange(3, 200) }, { from: 400, to: 599 });
  assert.equal(longLists.pageCount(0), 1);
  assert.equal(longLists.pageCount(1200, 50), 24);
  assert.equal(longLists.pageCount(1201, 50), 25);
});

test("stipendLogFrom = วันที่ช้ากว่าระหว่างวันเริ่มเบี้ยกับ LOG_REQUIRED_FROM", () => {
  assert.equal(internLogs.stipendLogFrom(null), null);
  assert.equal(internLogs.stipendLogFrom("2026-01-05"), intern.LOG_REQUIRED_FROM);
  assert.equal(internLogs.stipendLogFrom("2026-08-03"), "2026-08-03");
});

const TODAY = "2026-12-25";

test("น้อง 1 คน 1,200 บันทึก: ยอดรวม 1,200 ไม่ใช่ 1,000 และวันจ่ายเบี้ยเท่ากับคำนวณจากข้อมูลครบ", async () => {
  const dates = daysBack(TODAY, 1200); // 2023-09-13..2026-12-25
  const logs = dates.map((d) => ({ intern_id: "i1", log_date: d, content: "log " + d }));
  const c = fakeClient({ intern_logs: logs });
  const stipendStart = "2026-01-05";
  const s = await internLogs.loadInternLogSummary(c, "i1", { stipendStart, today: TODAY, recent: 10 });
  assert.equal(s.total, 1200);
  assert.equal(s.recent.length, 10);
  assert.equal(s.recent[0].log_date, TODAY);
  assert.equal(s.todayLog.log_date, TODAY);
  assert.equal(s.truncated, false);
  assert.ok(s.countDates.every((d) => d >= intern.LOG_REQUIRED_FROM && d <= TODAY));
  const expectTotal = intern.stipendDays(dates, stipendStart, TODAY);
  const expectMonth = intern.stipendDays(dates, stipendStart, TODAY, "2026-12-01");
  assert.equal(intern.stipendDays(s.countDates, stipendStart, TODAY), expectTotal);
  assert.equal(intern.stipendDays(s.countDates, stipendStart, TODAY, "2026-12-01"), expectMonth);
  // แบบเดิม: รายการถูกตัดเหลือ 1,000 → ตัวเลข "บันทึกประจำวัน (N)" ผิด
  assert.equal((await legacyDates(c, ["i1"])).length, 1000);
});

test("หน้า my-interns: น้องหลายคนรวมเกิน 1,000 แถว แบบเดิมนับวันเบี้ยขาด แบบใหม่ถูก", async () => {
  // น้อง 7 คน คนละ 180 วันย้อนหลัง = 1,260 แถว (ทุกวันอยู่ในช่วงคำนวณเบี้ย)
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  const logs = [];
  for (const id of ids) for (const d of daysBack(TODAY, 180)) logs.push({ intern_id: id, log_date: d, content: "x" });
  const c = fakeClient({ intern_logs: logs });
  const stipendStart = "2026-06-29";
  const full = daysBack(TODAY, 180);
  const expected = intern.stipendDays(full, stipendStart, TODAY);
  assert.ok(expected > 100);

  const legacy = await legacyDates(c, ids);
  assert.equal(legacy.length, 1000);
  const legacyTotals = ids.map((id) => intern.stipendDays(legacy.filter((l) => l.intern_id === id).map((l) => l.log_date), stipendStart, TODAY));
  assert.ok(legacyTotals.some((t) => t < expected), "แบบเดิมต้องมีน้องที่วันเบี้ยถูกนับขาด (บั๊กที่แก้)");

  for (const id of ids) {
    const s = await internLogs.loadInternLogSummary(c, id, { stipendStart, today: TODAY, recent: 20 });
    assert.equal(s.total, 180);
    assert.equal(intern.stipendDays(s.countDates, stipendStart, TODAY), expected);
  }
});

test("บันทึกล่วงหน้า (วันที่อนาคต) ไม่ดันบันทึกในช่วงคำนวณหลุด", async () => {
  const past = daysBack(TODAY, 150);
  const future = Array.from({ length: 1100 }, (_, i) => addDays(TODAY, i + 1));
  const logs = [...past, ...future].map((d) => ({ intern_id: "i1", log_date: d, content: "x" }));
  const c = fakeClient({ intern_logs: logs });
  const s = await internLogs.loadInternLogSummary(c, "i1", { stipendStart: "2026-06-29", today: TODAY, recent: 5 });
  assert.equal(s.total, 1250);
  assert.equal(intern.stipendDays(s.countDates, "2026-06-29", TODAY), intern.stipendDays(past, "2026-06-29", TODAY));
  const legacy = await legacyDates(c, ["i1"]);
  assert.equal(intern.stipendDays(legacy.map((l) => l.log_date), "2026-06-29", TODAY), 0, "แบบเดิมหลุดหมด");
});

test("ช่วงคำนวณ 1,500 แถว (ข้ามหลายหน้า) ยังได้ครบ", async () => {
  const dates = daysBack(TODAY, 1500);
  const c = fakeClient({ intern_logs: dates.map((d) => ({ intern_id: "i1", log_date: d, content: "x" })) });
  const s = await internLogs.loadInternLogSummary(c, "i1", { stipendStart: "2026-07-01", today: TODAY, recent: 10, pageSize: 50 });
  assert.equal(s.countDates.length, dates.filter((d) => d >= "2026-07-01").length);
});

test("ยังไม่มีวันเริ่มเบี้ย: ไม่ดึงช่วงคำนวณ แต่ยังได้ยอดรวมและรายการล่าสุด", async () => {
  const calls = [];
  const c = fakeClient({ intern_logs: daysBack(TODAY, 30).map((d) => ({ intern_id: "i1", log_date: d, content: "x" })) }, calls);
  const s = await internLogs.loadInternLogSummary(c, "i1", { stipendStart: null, today: TODAY, recent: 10 });
  assert.equal(s.total, 30);
  assert.equal(s.countDates.length, 0);
  assert.equal(calls.length, 3);
});

// ---- ตรวจโค้ดหน้า ----
const read = (p) => fs.readFileSync(p, "utf8");
const pages = {
  myInterns: read("app/(app)/my-interns/page.tsx"),
  person: read("app/(app)/people/[id]/page.tsx"),
  profile: read("app/(app)/profile/page.tsx"),
  dashboard: read("app/(app)/dashboard/page.tsx"),
  applications: read("app/(app)/applications/page.tsx"),
  incidents: read("app/(app)/incidents/page.tsx"),
  quests: read("app/(app)/quests/page.tsx"),
  approvals: read("app/(app)/quests/approvals/page.tsx"),
};

test("ไม่มีหน้าไหนดึง intern_logs ทั้งตารางเองอีก (ใช้ loadInternLogSummary)", () => {
  for (const k of ["myInterns", "person", "profile", "dashboard"]) {
    assert.doesNotMatch(pages[k], /from\("intern_logs"\)/, k);
    assert.match(pages[k], /loadInternLogSummary\(/, k);
  }
  assert.match(pages.dashboard, /loadInternLogSummary\(supabase,/, "dashboard ใช้ client ของผู้ใช้เหมือนเดิม");
});

test("applications: แก้เฉพาะแบ่งหน้า — สิทธิ์ คอลัมน์ client และตัวกรองเดิมไม่เปลี่ยน (ข้อ 19)", () => {
  const s = pages.applications;
  assert.match(s, /if \(!can\(ctx, "applications", "view"\)\) redirect\("\/dashboard"\);/);
  assert.match(s, /const supabase = await createClient\(\);/);
  assert.doesNotMatch(s, /createAdminClient/);
  assert.match(s, /"id, full_name, nickname, applicant_type, kind, age, location, email, stage, interested_roles, tags, hr_recommendation, score, intro_video_url, portfolio_url, portfolio_links, available_date, expected_salary, photo_url, created_at"/);
  assert.match(s, /\.range\(from, to\)/);
  assert.doesNotMatch(s, /\.(eq|neq|in|or|filter|match)\(/, "ไม่มีตัวกรองใหม่");
});

test("incidents / quests แบ่งหน้า และตัวเลขสรุปนับจากฐาน", () => {
  assert.match(pages.incidents, /\.range\(from, to\)/);
  assert.match(pages.incidents, /count: "exact", head: true/);
  assert.match(pages.quests, /\.range\(from, to\)/);
  assert.match(pages.quests, /countStatus\("in_progress"\)/);
  assert.match(pages.quests, /countStatus\("completed"\)/);
  assert.match(pages.approvals, /fetchAllRows/);
  assert.match(pages.approvals, /\.limit\(CLOSED_LIMIT\)/);
  for (const k of ["incidents", "quests", "applications"]) {
    assert.match(pages[k], /<ListPager /, k);
    assert.doesNotMatch(pages[k], /createAdminClient/, k + " ไม่เปลี่ยนเป็น admin client");
  }
});

// ---- รอบแก้ตามรีวิว RAINBOW / SNOW (B1, N1–N3, N6, intern-logs error) ----
test("intern-logs: ดึงช่วงคำนวณไม่สำเร็จ → error + ข้อความเตือน ไม่เงียบ", async () => {
  const base = fakeClient({ intern_logs: daysBack(TODAY, 40).map((d) => ({ intern_id: "i1", log_date: d, content: "x" })) });
  const failing = {
    from(t) {
      const b = base.from(t);
      const orig = b.range;
      b.range = (a, z) => { orig(a, z); b.then = (res, rej) => Promise.resolve({ data: null, error: { message: "boom" } }).then(res, rej); return b; };
      return b;
    },
  };
  const s = await internLogs.loadInternLogSummary(failing, "i1", { stipendStart: "2026-07-01", today: TODAY, recent: 10 });
  assert.equal(s.error, "boom");
  assert.match(s.warning, /ไม่สำเร็จ/);
  assert.equal(s.total, 40, "ยอดรวมยังมาจาก count");
  const ok = await internLogs.loadInternLogSummary(base, "i1", { stipendStart: "2026-07-01", today: TODAY, recent: 10 });
  assert.equal(ok.error, null);
  assert.equal(ok.warning, null);
  assert.match(internLogs.logSummaryWarning({ error: null, truncated: true }), /มากเกิน/);
});

test("ข้อความเตือนเบี้ยฝึกแสดงทุกหน้าที่มีตัวเลขเบี้ย", () => {
  for (const k of ["person", "profile", "dashboard"]) assert.match(pages[k], /warning: logSum\.warning/, k);
  assert.match(pages.myInterns, /logWarning: sum\?\.warning/);
  assert.match(read("components/intern/InternDailyLog.tsx"), /stipend\.warning &&/);
  assert.match(read("components/people/EmployeeTabs.tsx"), /intern\.stipend\.warning &&/);
});

test("B1: ปุ่มเปลี่ยนหน้า ≥44px บนจอ <640px · N6 ตัวเลขมีจุลภาค", () => {
  const s = read("components/ListPager.tsx");
  assert.match(s, /PAGER_BTN = "btn-ghost min-h-\[44px\] sm:min-h-0"/);
  assert.equal((s.match(/className=\{PAGER_BTN\}/g) ?? []).length, 2);
  assert.match(s, /toLocaleString\("th-TH"\)/);
  assert.match(s, /แสดง \{n\(first\)\}–\{n\(last\)\} จาก \{n\(total\)\}/);
  assert.match(s, /className="btn-brand min-h-\[44px\] sm:min-h-0"[\s\S]*กลับหน้าแรก/); // R2 PPL-37
  assert.match(pages.myInterns, /logTotal\.toLocaleString\("th-TH"\)/);
});

test("N3: เปิดหน้าเกิน → 'ไม่มีรายการในหน้านี้' + กลับหน้าแรก ทั้ง 3 หน้า", () => {
  assert.match(read("components/ListPager.tsx"), /ไม่มีรายการในหน้านี้/);
  assert.match(read("components/ListPager.tsx"), /if \(pages <= 1 \|\| page > pages\) return null/);
  for (const k of ["applications", "incidents", "quests"]) {
    assert.match(pages[k], /\) : page > 1 \? \(\s*<PageOutOfRange basePath="\/[a-z]+" page=\{page\}/, k);
    assert.match(pages[k], /if \(!list\.length && page > 1\) \{\s*const \{ count: all \} = await supabase\.from\("[a-z]+"\)\.select\("id", \{ count: "exact", head: true \}\)/, k + " นับยอดจริงเมื่อเปิดหน้าเกิน");
  }
  assert.match(pages.quests, /head: true \}\)\.eq\("employee_id", ctx\.employeeId\);\s*total = all/, "quests นับเฉพาะของตัวเองเหมือนเดิม");
});

test("N1/N2 applications: ป้าย 'ในหน้านี้' เมื่อหลายหน้า, กล่องแจ้งเด่น, ตัวเปลี่ยนหน้าบน+ล่าง · ตัวกรองไม่เปลี่ยน", () => {
  const b = read("components/applications/ApplicationsBrowser.tsx");
  assert.match(b, /label: paged \? "ในหน้านี้" : "ทั้งหมด"/);
  assert.match(b, /ไม่พบใบสมัครตามเงื่อนไข\{paged \? "ในหน้านี้ ลองดูหน้าอื่น" : ""\}/);
  assert.match(pages.applications, /<ApplicationsBrowser apps=\{list\} paged=\{paged\} \/>/);
  assert.match(pages.applications, /role="note" className="[^"]*text-sm/);
  assert.match(pages.applications, /position="top"/);
  assert.equal((pages.applications.match(/<ListPager /g) ?? []).length, 2);
  // ตัวกรองฝั่งหน้าจอ (ข้อ 19) เหมือนเดิมทุกบรรทัด
  for (const line of [
    "if (type && a.applicant_type !== type) return false;",
    "if (role && !(a.interested_roles ?? []).includes(role)) return false;",
    "if (status && a.stage !== status) return false;",
    "if (rec && a.hr_recommendation !== rec) return false;",
    "if (tag && !(a.tags ?? []).includes(tag)) return false;",
    "if (minScore && Number(a.score || 0) < minScore) return false;",
  ]) assert.ok(b.includes(line), line);
});

// ---- PPL-37: R1 จุลภาคที่เหลือ · R2 ปุ่มหน้าว่าง · SNOW (ต่ำ) รายการ/ยอดรวมโหลดไม่สำเร็จต้องเตือน ----
test("R1: incidents subtitle และ approvals badge ใช้จุลภาค", () => {
  assert.match(pages.incidents, /\$\{total\.toLocaleString\("th-TH"\)\} เคส · \$\{open\.toLocaleString\("th-TH"\)\} เปิดอยู่/);
  assert.match(pages.approvals, /<Badge tone=\{g\.tone\}>\{groupTotal\.toLocaleString\("th-TH"\)\}<\/Badge>/);
  assert.match(pages.approvals, /แสดง \{items\.length\.toLocaleString\("th-TH"\)\} รายการล่าสุด/);
  assert.match(read("components/ListPager.tsx"), /className="btn-ghost min-h-\[44px\] sm:min-h-0">\s*ไปหน้าสุดท้าย/);
});

test("intern-logs: รายการล่าสุด / ยอดรวม / บันทึกวันนี้ โหลดไม่สำเร็จ → listWarning ไม่เงียบ", async () => {
  const logs = daysBack(TODAY, 40).map((d) => ({ intern_id: "i1", log_date: d, content: "x" }));
  const base = fakeClient({ intern_logs: logs });
  // fail only the query that matches `which` (recent = .limit, count = head:true, today = .maybeSingle)
  const failOn = (which) => ({
    from(t) {
      const b = base.from(t);
      const fail = () => { b.then = (res, rej) => Promise.resolve({ data: null, count: null, error: { message: "boom-" + which } }).then(res, rej); return b; };
      if (which === "recent") { const o = b.limit; b.limit = (...a) => { o(...a); return fail(); }; }
      if (which === "count") { const o = b.select; b.select = (c, opt) => { o(c, opt); return opt?.head ? fail() : b; }; }
      if (which === "today") { b.maybeSingle = () => fail(); }
      return b;
    },
  });
  for (const which of ["recent", "count"]) {
    const s = await internLogs.loadInternLogSummary(failOn(which), "i1", { stipendStart: "2026-07-01", today: TODAY, recent: 10 });
    assert.equal(s.listError, "boom-" + which, which);
    assert.match(s.listWarning, /โหลดรายการบันทึกล่าสุดหรือจำนวนทั้งหมดไม่สำเร็จ/, which);
    assert.doesNotMatch(s.listWarning, /ด้านล่าง/, which + ": I4 no 'ด้านล่าง'");
    assert.equal(s.todayError, null, which + ": บันทึกวันนี้ยังโหลดได้ ไม่ปิดปุ่มบันทึก");
    assert.equal(s.todayWarning, null, which);
    assert.equal(s.error, null, which + ": ช่วงคำนวณเบี้ยยังโหลดได้ ไม่เตือนเรื่องเบี้ย");
  }
  // RAINBOW I1: บันทึกวันนี้โหลดไม่ได้ → todayError แยกจาก listError
  const t = await internLogs.loadInternLogSummary(failOn("today"), "i1", { stipendStart: "2026-07-01", today: TODAY, recent: 10 });
  assert.equal(t.todayError, "boom-today");
  assert.equal(t.todayWarning, "โหลดบันทึกของวันนี้ไม่สำเร็จ จึงยังบันทึกไม่ได้ เพื่อไม่ให้ทับของเดิม กดรีเฟรชหน้าแล้วลองใหม่");
  assert.equal(t.todayLog, null, "ไม่มีบันทึกวันนี้ให้ใส่ช่องเขียน (เหตุที่ต้องกันบันทึกทับ)");
  assert.equal(t.listError, null, "รายการล่าสุดและยอดรวมยังโหลดได้");
  assert.equal(t.listWarning, null);
  assert.equal(t.recent.length, 10);
  const ok = await internLogs.loadInternLogSummary(base, "i1", { stipendStart: "2026-07-01", today: TODAY, recent: 10 });
  assert.equal(ok.listError, null);
  assert.equal(ok.listWarning, null);
  assert.equal(ok.todayError, null);
  assert.equal(ok.todayWarning, null);
  assert.equal(ok.todayLog?.log_date, TODAY, "ปกติโหลดบันทึกวันนี้ได้");
});

// ---- RAINBOW I1: render InternDailyLog with React stubbed, check the warning order and the save button ----
function renderDailyLog(props) {
  const js = ts.transpileModule(fs.readFileSync("components/intern/InternDailyLog.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const seen = []; const fetches = []; const refreshes = [];
  // components arrive as functions (jsx does not call them): record them by name
  const rec = (type, p) => { const t = typeof type === "function" ? type.name : type; seen.push({ type: t, props: p ?? {} }); return { type: t, props: p ?? {} }; };
  const LogWarning = function LogWarning() { return null; };
  const exports = {};
  vm.runInNewContext(js, {
    exports, Promise, JSON, String,
    fetch: async (...a) => { fetches.push(a); return { ok: true, text: async () => "" }; },
    setTimeout: () => 0,
    require: (name) => ({
      react: { useId: () => "L", useState: (v) => [v, () => {}], useTransition: () => [false, (f) => f()], useEffect: () => {} },
      "react/jsx-runtime": { jsx: rec, jsxs: rec, Fragment: "Fragment" },
      "next/navigation": { useRouter: () => ({ refresh: () => refreshes.push(1) }) },
      "@/components/Icon": { Icon: () => null },
      "@/components/intern/LogWarning": { LogWarning },
      "@/lib/utils": { formatThaiDate: (d) => d, formatTHB: (n) => String(n) },
    })[name] ?? (() => { throw Error("Unexpected dependency: " + name); })(),
  });
  const stipend = { evalStatus: null, stipendStart: null, rate: 200, monthDays: 0, monthEarned: 0, totalDays: 0, totalEarned: 0 };
  exports.InternDailyLog({ todayDate: TODAY, todayLog: "", recentLogs: [], stipend, ...props });
  const idx = (pred) => seen.findIndex(pred);
  return { seen, fetches, refreshes, idx };
}

test("I1: บันทึกวันนี้โหลดไม่ได้ → กล่องเหลืองเหนือช่องเขียน ปุ่มบันทึกถูกปิด กดแล้วไม่ส่งอะไร", async () => {
  const W = internLogs.TODAY_LOG_WARNING;
  const r = renderDailyLog({ todayWarning: W, todayLog: "" });
  const warn = r.idx((e) => e.type === "LogWarning" && e.props.testId === "intern-today-warning");
  const area = r.idx((e) => e.type === "textarea");
  const btn = r.seen.find((e) => e.type === "button" && e.props.onClick && e.props.className?.includes("btn-brand"));
  assert.ok(warn >= 0, "warning shown");
  assert.ok(warn < area, "warning sits above the textarea");
  assert.equal(r.seen[warn].props.children[0], W, "exact Thai sentence");
  assert.equal(r.seen[warn].props.id, "L-today");
  assert.equal(r.seen[area].props["aria-describedby"], "L-today");
  assert.equal(btn.props.disabled, true, "save is disabled until today's log loads");
  assert.equal(btn.props["aria-describedby"], "L-today");
  await btn.props.onClick();
  assert.equal(r.fetches.length, 0, "nothing is posted even if the click gets through");
  const refresh = r.seen.find((e) => e.type === "button" && e.props.type === "button" && e.props.children === "รีเฟรชหน้า");
  assert.ok(refresh, "a refresh button inside the warning");
  refresh.props.onClick();
  assert.equal(r.refreshes.length, 1);
});

test("I1: โหลดปกติ → ไม่มีกล่องเหลือง ปุ่มบันทึกใช้ได้ และส่งบันทึกได้ตามเดิม", async () => {
  const r = renderDailyLog({ todayWarning: null, todayLog: "เขียนแล้ว" });
  assert.equal(r.idx((e) => e.props.testId === "intern-today-warning"), -1);
  const btn = r.seen.find((e) => e.type === "button" && e.props.onClick && e.props.className?.includes("btn-brand"));
  assert.equal(btn.props.disabled, false);
  assert.equal(r.seen.find((e) => e.type === "textarea").props["aria-describedby"], undefined);
  await btn.props.onClick();
  assert.equal(r.fetches.length, 1);
  assert.equal(JSON.parse(r.fetches[0][1].body).content, "เขียนแล้ว");
});

test("I1: หน้าที่มีช่องเขียน (dashboard, profile) ส่ง todayWarning ต่อให้ InternDailyLog", () => {
  for (const k of ["profile", "dashboard"]) assert.match(pages[k], /todayWarning: logSum\.todayWarning/, k);
});

// ---- MF1 (PPL-50): mount InternDailyLog with hooks that keep state between renders, like React does ----
function mountDailyLog(fetchReply = { ok: true, status: 200, text: async () => "" }) {
  const js = ts.transpileModule(fs.readFileSync("components/intern/InternDailyLog.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const states = []; let hook = 0; let dirty = false; let seen = [];
  const fetches = []; const refreshes = [];
  const useState = (v) => {
    const k = hook++;
    if (!(k in states)) states[k] = v;
    return [states[k], (nv) => { states[k] = typeof nv === "function" ? nv(states[k]) : nv; dirty = true; }];
  };
  const rec = (type, p) => { const t = typeof type === "function" ? type.name : type; seen.push({ type: t, props: p ?? {} }); return { type: t, props: p ?? {} }; };
  const exports = {};
  vm.runInNewContext(js, {
    exports, Promise, JSON, String, Error,
    fetch: async (...a) => { fetches.push(a); return fetchReply; },
    setTimeout: () => 0,
    require: (name) => ({
      react: { useId: () => "L", useState, useTransition: () => [false, (f) => f()], useEffect: () => {} },
      "react/jsx-runtime": { jsx: rec, jsxs: rec, Fragment: "Fragment" },
      "next/navigation": { useRouter: () => ({ refresh: () => refreshes.push(1) }) },
      "@/components/Icon": { Icon: () => null },
      "@/components/intern/LogWarning": { LogWarning: function LogWarning() { return null; } },
      "@/lib/utils": { formatThaiDate: (d) => d, formatTHB: (n) => String(n) },
    })[name] ?? (() => { throw Error("Unexpected dependency: " + name); })(),
  });
  const stipend = { evalStatus: null, stipendStart: null, rate: 200, monthDays: 0, monthEarned: 0, totalDays: 0, totalEarned: 0 };
  const api = {
    fetches, refreshes,
    render(props) {
      // a set-state during render re-renders straight away, the way React handles it
      for (let n = 0; ; n++) {
        if (n > 5) throw Error("render loop");
        dirty = false; hook = 0; seen = [];
        exports.InternDailyLog({ todayDate: TODAY, todayLog: "", recentLogs: [], stipend, ...props });
        if (!dirty) return api;
      }
    },
    area: () => seen.find((e) => e.type === "textarea").props,
    save: () => seen.find((e) => e.type === "button" && e.props.className?.includes("btn-brand")).props,
    refreshButton: () => seen.find((e) => e.type === "button" && e.props.children === "รีเฟรชหน้า"),
    body: (i) => JSON.parse(fetches[i][1].body),
    seen: () => seen,
  };
  return api;
}

test("MF1: กด 'รีเฟรชหน้า' (router.refresh ไม่โหลดทั้งหน้า) แล้วโหลดได้ → ช่องเขียนเท่ากับบันทึกเดิม ไม่ใช่ข้อความค้าง", async () => {
  const W = internLogs.TODAY_LOG_WARNING;
  const m = mountDailyLog().render({ todayWarning: W, todayLog: "" });
  assert.equal(m.area().readOnly, true, "textarea is locked while today's log is unknown");
  assert.equal(m.save().disabled, true);
  // text left in the box (typed before the lock, or by a script): must not survive the refresh
  m.area().onChange({ target: { value: "ข้อความค้าง" } });
  m.render({ todayWarning: W, todayLog: "" });
  assert.equal(m.area().value, "ข้อความค้าง");
  m.refreshButton().props.onClick();
  assert.equal(m.refreshes.length, 1, "router.refresh, no full reload");
  // the refreshed server props arrive in the same mounted component
  m.render({ todayWarning: null, todayLog: "บันทึกเดิมเมื่อเช้า" });
  assert.equal(m.area().value, "บันทึกเดิมเมื่อเช้า", "textarea now shows the saved log");
  assert.equal(m.area().readOnly, false);
  assert.equal(m.save().disabled, false);
  assert.match(String(m.save().children.at(-1)), /อัปเดตบันทึก/);
  await m.save().onClick();
  assert.equal(m.fetches.length, 1);
  assert.equal(m.body(0).content, "บันทึกเดิมเมื่อเช้า", "saving right away keeps the old log, it does not wipe it");
  assert.equal(m.body(0).seen_existing, true);
});

test("MF1: ระหว่างพิมพ์ (ข้อมูลจากฐานไม่เปลี่ยน) ช่องเขียนไม่ถูกตั้งใหม่ · บันทึกครั้งแรกส่ง seen_existing=false ครั้งต่อไป true", async () => {
  const m = mountDailyLog().render({ todayWarning: null, todayLog: "" });
  assert.equal(m.area().readOnly, false);
  m.area().onChange({ target: { value: "วันนี้เรียน SQL" } });
  m.render({ todayWarning: null, todayLog: "" });
  assert.equal(m.area().value, "วันนี้เรียน SQL", "typing is kept on a re-render with the same data");
  await m.save().onClick();
  assert.equal(m.body(0).seen_existing, false, "the page saw no log for today");
  // a second save before router.refresh has brought the new todayLog is an edit of our own log
  m.render({ todayWarning: null, todayLog: "" });
  await m.save().onClick();
  assert.equal(m.body(1).seen_existing, true);
  m.render({ todayWarning: null, todayLog: "วันนี้เรียน SQL" });
  assert.equal(m.area().value, "วันนี้เรียน SQL");
});

test("MF1/409: server ตอบ 409 → ข้อความไทยของ server ขึ้นใต้ช่องเขียน และข้อความที่พิมพ์ยังอยู่", async () => {
  const m = mountDailyLog({ ok: false, status: 409, text: async () => internLogs.TODAY_LOG_EXISTS }).render({ todayLog: "" });
  m.area().onChange({ target: { value: "ข้อความที่พิมพ์" } });
  m.render({ todayLog: "" });
  await m.save().onClick();
  m.render({ todayLog: "" });
  assert.equal(m.area().value, "ข้อความที่พิมพ์");
  assert.equal(m.refreshes.length, 0);
});

// ---- RAINBOW U1-U4 (PPL-55) ----
test("U1: บันทึกแล้วพิมพ์ต่อระหว่าง router.refresh → คำที่เพิ่มยังอยู่ · แต่ถ้าฐานต่างจากที่บันทึก หรือโหลดไม่ได้ ยังตั้งช่องใหม่ (MF1)", async () => {
  const m = mountDailyLog().render({ todayWarning: null, todayLog: "" });
  m.area().onChange({ target: { value: "  เช้าเรียน SQL  " } });
  m.render({ todayLog: "" });
  await m.save().onClick();
  assert.equal(m.body(0).content, "  เช้าเรียน SQL  ");
  assert.equal(m.refreshes.length, 1, "router.refresh after the save");
  // keeps typing while the refresh is still on its way
  m.render({ todayLog: "" });
  m.area().onChange({ target: { value: "  เช้าเรียน SQL  บ่ายเขียนเทสต์" } });
  m.render({ todayLog: "" });
  // the refresh brings back what was saved (the server trims it)
  m.render({ todayWarning: null, todayLog: "เช้าเรียน SQL" });
  assert.equal(m.area().value, "  เช้าเรียน SQL  บ่ายเขียนเทสต์", "words typed during the refresh are kept");
  assert.equal(m.area().readOnly, false);
  assert.equal(m.save().disabled, false);
  // MF1 still holds: the database now says something else (another tab) → the box follows the database
  m.render({ todayWarning: null, todayLog: "บันทึกจากอีกแท็บ" });
  assert.equal(m.area().value, "บันทึกจากอีกแท็บ");
  // and when today's log cannot be loaded, the box is emptied and locked
  m.render({ todayWarning: internLogs.TODAY_LOG_WARNING, todayLog: "" });
  assert.equal(m.area().value, "");
  assert.equal(m.area().readOnly, true);
});

test("U1: บันทึกแล้วรีเฟรชกลับมาไม่ได้ (โหลดไม่ได้) → ช่องว่างและล็อก ไม่ค้างข้อความที่ไม่รู้ว่าตรงฐานไหม", async () => {
  const m = mountDailyLog().render({ todayLog: "" });
  m.area().onChange({ target: { value: "ข้อความ" } });
  m.render({ todayLog: "" });
  await m.save().onClick();
  m.render({ todayWarning: internLogs.TODAY_LOG_WARNING, todayLog: "" });
  assert.equal(m.area().value, "");
  assert.equal(m.area().readOnly, true);
  assert.equal(m.save().disabled, true);
});

test("U2/U3: ช่องที่ล็อกพื้นสีทราย + 'รอโหลดบันทึกของวันนี้…' · ปุ่มที่ปิดเขียน 'ยังบันทึกไม่ได้' · ช่องปกติไม่เปลี่ยน", () => {
  const locked = mountDailyLog().render({ todayWarning: internLogs.TODAY_LOG_WARNING, todayLog: "" });
  assert.match(locked.area().className, /(^| )bg-sand( |$)/); // PPL-59 L1: full sand, see tests/ppl-59-polish.test.cjs
  assert.match(locked.area().className, /cursor-not-allowed/);
  assert.equal(locked.area().placeholder, "รอโหลดบันทึกของวันนี้…");
  assert.equal(locked.save().children.at(-1), "ยังบันทึกไม่ได้");
  assert.doesNotMatch(String(locked.save().children.at(-1)), /บันทึกเข้างาน/);
  const open = mountDailyLog().render({ todayWarning: null, todayLog: "" });
  assert.equal(open.area().className, "input min-h-28 placeholder:text-muted");
  assert.match(open.area().placeholder, /วันนี้ทำอะไรบ้าง/);
  assert.equal(open.save().children.at(-1), "บันทึกเข้างานวันนี้");
});

test("U4: ตัวห่อข้อความผิดพลาด role=alert อยู่ในหน้าตลอด · 409 มีปุ่ม 'รีเฟรชหน้า' · กดแล้วได้บันทึกล่าสุด กล่องหาย", async () => {
  const m = mountDailyLog({ ok: false, status: 409, text: async () => internLogs.TODAY_LOG_EXISTS }).render({ todayLog: "" });
  const live = () => m.seen().find((e) => e.props["data-testid"] === "intern-log-error");
  assert.equal(live().type, "div");
  assert.equal(live().props.role, "alert", "the wrapper is there before any error");
  assert.ok(!live().props.children, "and empty");
  assert.equal(m.seen().filter((e) => e.props.children === "รีเฟรชหน้า").length, 0, "no refresh button before a 409");
  m.area().onChange({ target: { value: "ที่พิมพ์ไว้" } });
  m.render({ todayLog: "" });
  await m.save().onClick();
  m.render({ todayLog: "" });
  assert.equal(live().props.children.props.children, internLogs.TODAY_LOG_EXISTS, "409 text is inside the live wrapper");
  assert.equal(m.seen().filter((e) => e.props.role === "alert" || e.props["aria-live"]).length, 1, "one live region, not nested");
  const btn = m.refreshButton();
  assert.ok(btn, "refresh button under the 409 message");
  assert.match(btn.props.className, /min-h-\[44px\] sm:min-h-0/);
  assert.equal(m.area().value, "ที่พิมพ์ไว้", "typed text still there to copy");
  btn.props.onClick();
  assert.equal(m.refreshes.length, 1, "router.refresh");
  m.render({ todayLog: "บันทึกจากอีกแท็บ" });
  assert.equal(m.area().value, "บันทึกจากอีกแท็บ");
  assert.ok(!live().props.children, "message cleared");
  assert.equal(m.refreshButton(), undefined, "button gone");
});

test("U4: ข้อผิดพลาดอื่น (500) ขึ้นในตัวห่อเดียวกัน แต่ไม่มีปุ่มรีเฟรช", async () => {
  const m = mountDailyLog({ ok: false, status: 500, text: async () => "boom" }).render({ todayLog: "" });
  m.area().onChange({ target: { value: "x" } });
  m.render({ todayLog: "" });
  await m.save().onClick();
  m.render({ todayLog: "" });
  assert.equal(m.seen().find((e) => e.props["data-testid"] === "intern-log-error").props.children.props.children, "boom");
  assert.equal(m.refreshButton(), undefined);
});

// ---- SNOW PPL-48 (PPL-50): app/api/intern/log does not overwrite a log the page did not see ----
function loadLogRoute(existing) {
  const rows = new Map(existing.map((r) => [r.intern_id + "|" + r.log_date, { ...r }]));
  const ops = [];
  const admin = {
    from(table) {
      assert.equal(table, "intern_logs");
      const run = (op, row, opts) => ({
        select: () => ({
          single: async () => {
            ops.push({ op, opts });
            const k = row.intern_id + "|" + row.log_date;
            if (op === "insert" && rows.has(k)) return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
            rows.set(k, { ...row });
            return { data: { id: "x", ...row }, error: null };
          },
        }),
      });
      return { upsert: (row, opts) => run("upsert", row, opts), insert: (row) => run("insert", row) };
    },
  };
  const route = load("app/api/intern/log/route.ts", {
    "@/lib/auth": { getAccessContext: async () => ({ isOwner: false, employeeId: "i1" }) },
    "@/lib/permissions": { can: () => false },
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/utils": { todayBangkok: () => TODAY },
    "@/lib/intern-logs": { TODAY_LOG_EXISTS: internLogs.TODAY_LOG_EXISTS },
  }, { Response });
  const post = async (body) => {
    const res = await route.POST(new Request("http://x/api/intern/log", { method: "POST", body: JSON.stringify(body) }));
    return { status: res.status, text: await res.text() };
  };
  return { post, rows, ops, row: () => rows.get("i1|" + TODAY) };
}

test("409: หน้าเว็บไม่เห็นบันทึก (seen_existing=false หรือไม่ส่งมา) แต่ฐานมีแล้ว → 409 ข้อความไทย บันทึกเดิมไม่เปลี่ยน", async () => {
  for (const body of [{ content: "ทับ", log_date: TODAY, seen_existing: false }, { content: "ทับ", log_date: TODAY }, { content: "ทับ", log_date: TODAY, seen_existing: "true" }]) {
    const r = loadLogRoute([{ intern_id: "i1", log_date: TODAY, content: "ของเดิม" }]);
    const res = await r.post(body);
    assert.equal(res.status, 409, JSON.stringify(body));
    assert.equal(res.text, internLogs.TODAY_LOG_EXISTS);
    assert.equal(r.row().content, "ของเดิม", "the saved log is untouched");
    assert.deepEqual(r.ops.map((o) => o.op), ["insert"], "only an insert was tried, never an upsert");
  }
});

test("409: กรณีปกติยังใช้ได้ · ยังไม่มีบันทึก → เพิ่มใหม่ 200 · เห็นบันทึกแล้ว (seen_existing=true) → แก้ของเดิม 200", async () => {
  const a = loadLogRoute([]);
  const r1 = await a.post({ content: "ใหม่", log_date: TODAY, seen_existing: false });
  assert.equal(r1.status, 200);
  assert.equal(a.row().content, "ใหม่");
  const b = loadLogRoute([{ intern_id: "i1", log_date: TODAY, content: "ของเดิม" }]);
  const r2 = await b.post({ content: "แก้แล้ว", log_date: TODAY, seen_existing: true });
  assert.equal(r2.status, 200);
  assert.equal(b.row().content, "แก้แล้ว");
  assert.equal(JSON.stringify(b.ops), JSON.stringify([{ op: "upsert", opts: { onConflict: "intern_id,log_date" } }]));
  assert.match(internLogs.TODAY_LOG_EXISTS, /ไม่บันทึกทับ/);
});

test("I6: รายการโหลดไม่สำเร็จ → ไม่ขึ้น 'ยังไม่มีบันทึกประจำวัน' ใต้กล่องเตือน (หน้าคน และ my-interns)", () => {
  assert.match(read("components/people/EmployeeTabs.tsx"), /\) : intern\.logsWarning \? null \/\*[^*]*\*\/ : \(\s*<p className="text-sm text-muted">ยังไม่มีบันทึกประจำวัน<\/p>/);
  assert.match(pages.myInterns, /\) : logsWarning \? null \/\*[^*]*\*\/ : \(\s*<p className="text-sm text-muted">ยังไม่มีบันทึกประจำวัน<\/p>/);
  // and the heading does not say "แสดง 0 รายการล่าสุด" when the list did not load
  assert.match(pages.myInterns, /\{logTotal > logs\.length && !logsWarning && \(\s*<span className="font-normal"> · แสดง/);
});

test("I7: ปุ่ม 'รีเฟรชหน้า' ขึ้นบรรทัดของตัวเอง (ไม่อยู่กลางข้อความ) และยังสูง 44px บนมือถือ", () => {
  const m = mountDailyLog().render({ todayWarning: internLogs.TODAY_LOG_WARNING });
  const cls = m.refreshButton().props.className;
  assert.match(cls, /(^| )flex( |$)/);
  assert.match(cls, /(^| )mt-1( |$)/);
  assert.match(cls, /min-h-\[44px\] sm:min-h-0/);
  assert.doesNotMatch(cls, /(^| )ml-2( |$)/);
});

test("I2/I3: กล่องเตือนบันทึกน้องฝึกเป็นแบบเดียวกันทุกจุด (AlertTriangle, role=status, ไม่มีอีโมจิ)", () => {
  const w = read("components/intern/LogWarning.tsx");
  assert.match(w, /role="status"/);
  assert.match(w, /<Icon name="AlertTriangle" className="size-4 shrink-0" aria-hidden="true" \/>/);
  assert.match(w, /bg-amber-soft px-3 py-2 text-xs text-amber-ink"/);
  const files = { daily: read("components/intern/InternDailyLog.tsx"), tabs: read("components/people/EmployeeTabs.tsx"), my: pages.myInterns };
  for (const [k, s] of Object.entries(files)) {
    assert.doesNotMatch(s, /role="alert"[^>]*>⚠️/, k + ": no emoji alert boxes left");
    assert.match(s, /<LogWarning testId="intern-logs-warning"/, k + ": list warning uses LogWarning");
  }
  assert.match(files.daily, /<LogWarning className="mt-2">\{stipend\.warning\}<\/LogWarning>/);
  assert.match(files.tabs, /<LogWarning className="mt-1">\{intern\.stipend\.warning\}<\/LogWarning>/);
  assert.match(files.my, /<LogWarning className="mt-1">\{logWarning\}<\/LogWarning>/);
});

test("intern-logs: ข้อความเตือนรายการแสดงทุกหน้าที่มีรายการบันทึก", () => {
  for (const k of ["profile", "dashboard"]) assert.match(pages[k], /logsWarning: logSum\.listWarning/, k);
  assert.match(pages.person, /logsWarning: logSum\.listWarning/);
  assert.match(pages.myInterns, /logsWarning: sum\?\.listWarning \?\? null/);
  assert.match(pages.myInterns, /\{logsWarning && \(/);
  assert.match(read("components/intern/InternDailyLog.tsx"), /\{logsWarning && \(/);
  assert.match(read("components/people/EmployeeTabs.tsx"), /\{intern\.logsWarning && \(/);
});
