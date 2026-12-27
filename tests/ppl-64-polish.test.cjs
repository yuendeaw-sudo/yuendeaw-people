// PPL-64: RAINBOW P1/P2 (leave forms, seq 857), SNOW seq 859 (intern log after a 409), DATA-23 (OT past month warning).
// Components run in a vm with React hooks that keep state between renders. Synthetic data only, no network.
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm"), ts = require("typescript");
const read = (p) => fs.readFileSync(p, "utf8");
const tx = (file) => ts.transpileModule(read(file), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const load = (file) => { const exports = {}; vm.runInNewContext(tx(file), { exports, Intl, Date, Math, Number, Object, String }); return exports; };
const leave = load("lib/leave.ts");
const ot = load("lib/ot.ts");

// a tiny React: hooks keep state between renders, a set-state during render re-renders, jsx calls are recorded.
// useTransition is held open until the test calls finishTransition(), like router.refresh() still loading.
function mount(file, deps, name) {
  const states = []; let hook = 0; let dirty = false; let seen = [];
  const useState = (v) => {
    const k = hook++;
    if (!(k in states)) states[k] = typeof v === "function" ? v() : v;
    return [states[k], (nv) => { states[k] = typeof nv === "function" ? nv(states[k]) : nv; dirty = true; }];
  };
  let pending = false;
  const useTransition = () => [pending, (fn) => { pending = true; dirty = true; fn(); }];
  const rec = (type, p) => { const t = typeof type === "function" ? type.name : type; const el = { type: t, props: p ?? {} }; seen.push(el); return el; };
  const fetches = []; const refreshes = []; const inserts = []; const toasts = [];
  const fetchReply = { current: { ok: true, status: 200, text: async () => "" } };
  const exports = {};
  const fn = (n) => ({ [n]: function () { return null; } })[n];
  const mods = {
    react: { useId: () => "U", useState, useRef: () => ({ current: null }), useTransition, useEffect: () => {} },
    "react/jsx-runtime": { jsx: (t, p, k) => Object.assign(rec(t, p), { key: k }), jsxs: (t, p, k) => Object.assign(rec(t, p), { key: k }), Fragment: "Fragment" },
    "next/navigation": { useRouter: () => ({ refresh: () => refreshes.push(1) }) },
    "@/components/Icon": { Icon: fn("Icon") },
    "@/components/ui": { Avatar: fn("Avatar") },
    "@/components/Modal": { Modal: fn("Modal"), ModalTitle: fn("ModalTitle") },
    "@/components/intern/LogWarning": { LogWarning: fn("LogWarning") },
    "@/components/leave/DecisionButtons": { DecisionButtons: fn("DecisionButtons") },
    "@/components/StatusToast": { announceSuccess: (m) => toasts.push(m) },
    "@/lib/utils": { formatThaiDate: (d) => d, formatTHB: (n) => String(n) },
    "@/lib/leave": leave,
    "@/lib/ot": ot,
    "@/lib/leave-approval": { decisionErrorMessage: () => "บันทึกไม่สำเร็จ" },
    "@/lib/leave-hint": { leaveBalanceLine: () => null },
    "@/lib/image": { compressImage: async (f) => f },
    "@/lib/friendly-error": { friendlyError: (_e, fallback) => fallback, responseFailure: async () => ({}) },
    "@/lib/open-form": { useOpenFormRequest: () => {} },
    "@/lib/notify": { notifyEmployee: async () => {} },
    "@/lib/supabase/client": {
      createClient: () => ({
        auth: { getUser: async () => ({ data: { user: { id: "hr-1" } } }) },
        from: (t) => ({ insert: async (row) => { inserts.push({ t, row }); return { error: null }; } }),
      }),
    },
    ...deps,
  };
  vm.runInNewContext(tx(file), {
    exports, Promise, JSON, String, Number, Error, console,
    fetch: async (...a) => { fetches.push(a); return fetchReply.current; },
    setTimeout: () => 0,
    require: (n) => mods[n] ?? (() => { throw Error("Unexpected dependency: " + n); })(),
  });
  let last = {};
  const api = {
    fetches, refreshes, inserts, fetchReply, toasts,
    render(props = last) {
      last = props;
      for (let n = 0; ; n++) {
        if (n > 5) throw Error("render loop");
        dirty = false; hook = 0; seen = [];
        exports[name](props);
        if (!dirty) return api;
      }
    },
    finishTransition() { pending = false; return api; },
    seen: () => seen,
    find: (pred) => seen.find(pred),
    byId: (id) => seen.find((e) => e.props.id === id),
    byTest: (id) => seen.find((e) => e.props["data-testid"] === id),
  };
  return api;
}
const text = (el) => [el?.props?.children].flat(Infinity).map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : c && typeof c === "object" ? text(c) : "")).join("");
// elements a sighted user sees with this exact sentence (sr-only lines are for screen readers only)
const shownWith = (m, sentence) => m.seen().filter((e) => [e.props.children].flat().includes(sentence) && !/(^|\s)sr-only(\s|$)/.test(String(e.props.className ?? "")));
// the sentence sits inside a role=alert wrapper, so a screen reader announces it on submit
const inAlert = (m, sentence) => m.seen().filter((e) => e.props.role === "alert").some((a) => text(a).includes(sentence));

// ---- leave forms ----
const types = [{ id: "t-personal", name: "ลากิจ", key: "personal" }];
const RANGE_STAFF = "ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)";
const RANGE_HR = "ช่วงที่เลือกเป็นเสาร์อาทิตย์ทั้งหมด (0 วันทำการ) ถ้าต้องบันทึกจริงให้กรอกจำนวนวัน";
function staffForm() {
  const m = mount("components/leave/LeaveRequestForm.tsx", {}, "LeaveRequestForm").render({ leaveTypes: types, employeeId: "e-1", limits: null });
  m.find((e) => e.type === "button" && e.props.className === "btn-brand").props.onClick();
  m.render();
  return Object.assign(m, {
    set: (id, v) => { m.byId(id).props.onChange({ target: { value: v } }); m.render(); },
    half: (v) => { m.find((e) => e.type === "input" && e.props.type === "checkbox").props.onChange({ target: { checked: v } }); m.render(); },
    submit: async () => { await m.find((e) => e.type === "form").props.onSubmit({ preventDefault() {} }); m.render(); },
    amber: () => text(m.byTest("leave-live-count")),
  });
}
function hrForm() {
  const m = mount("components/leave/SpecialLeaveForm.tsx", {}, "SpecialLeaveForm").render({ employees: [{ id: "e-1", name: "qa" }], leaveTypes: types });
  m.find((e) => e.type === "button" && e.props.className === "btn-outline").props.onClick();
  m.render();
  m.find((e) => e.type === "select" && e.props.id === "U-emp").props.onChange({ target: { value: "e-1" } });
  m.render();
  return Object.assign(m, {
    set: (id, v) => { m.byId(id).props.onChange({ target: { value: v } }); m.render(); },
    submit: async () => { await m.find((e) => e.type === "form").props.onSubmit({ preventDefault() {} }); m.render(); },
    amber: () => text(m.byTest("special-live-days")),
  });
}

test("singleWeekendDay: วันเดียวหรือครึ่งวันที่เป็นเสาร์/อาทิตย์เท่านั้น · ช่วงหลายวันหรือวันธรรมดาได้ null", () => {
  assert.equal(leave.singleWeekendDay("2027-01-09"), "วันเสาร์");
  assert.equal(leave.singleWeekendDay("2027-01-10", "2027-01-10"), "วันอาทิตย์");
  assert.equal(leave.singleWeekendDay("2027-01-09", "2027-01-10", true), "วันเสาร์", "half day ignores the end date");
  assert.equal(leave.singleWeekendDay("2027-01-09", "2027-01-10"), null, "a range");
  assert.equal(leave.singleWeekendDay("2027-01-11"), null, "Monday");
  assert.equal(leave.singleWeekendDay(""), null);
});

test("P1 ฟอร์มขอลา: เลือกวันเดียว/ครึ่งวันที่เป็นเสาร์หรืออาทิตย์ ไม่ขึ้นต้นว่า 'ช่วงที่เลือก' · ช่วงเสาร์–อาทิตย์ยังใช้คำเดิม", async () => {
  let m = staffForm();
  m.set("U-start", "2027-01-09"); // Saturday, no end date
  assert.equal(m.amber(), "วันที่เลือกเป็นวันเสาร์ ไม่ใช่วันทำการ (ไม่ต้องยื่นลา)");
  m.set("U-end", "2027-01-09"); // same day picked as the end
  assert.doesNotMatch(m.amber(), /^ช่วงที่เลือก/);
  m = staffForm();
  m.set("U-start", "2027-01-10"); m.set("U-end", "2027-01-15"); m.half(true); // half day on a Sunday (end is ignored)
  assert.equal(m.amber(), "วันที่เลือกเป็นวันอาทิตย์ ไม่ใช่วันทำการ (ไม่ต้องยื่นลา)");
  await m.submit();
  assert.equal(m.inserts.length, 0, "still not sent");
  m = staffForm();
  m.set("U-start", "2027-01-09"); m.set("U-end", "2027-01-10");
  assert.equal(m.amber(), RANGE_STAFF, "a real range keeps the range sentence");
});

test("P1 ฟอร์ม HR: วันเดียวที่เป็นอาทิตย์ใช้คำสำหรับวันเดียว · ช่วงเสาร์–อาทิตย์ยังใช้คำเดิม", () => {
  let m = hrForm();
  m.set("U-start", "2027-01-10");
  assert.equal(m.amber(), "วันที่เลือกเป็นวันอาทิตย์ (0 วันทำการ) ถ้าต้องบันทึกจริงให้กรอกจำนวนวัน");
  m = hrForm();
  m.set("U-start", "2027-01-09"); m.set("U-end", "2027-01-10");
  assert.equal(m.amber(), RANGE_HR);
});

test("P2 ฟอร์มขอลา: กดส่งช่วงเสาร์–อาทิตย์ ประโยคขึ้นที่เดียว (กล่องเหลือง) · อยู่ใน role=alert ให้โปรแกรมอ่านหน้าจออ่าน · กดซ้ำอ่านซ้ำ", async () => {
  const m = staffForm();
  m.set("U-start", "2027-01-09"); m.set("U-end", "2027-01-10");
  assert.equal(shownWith(m, RANGE_STAFF).length, 1, "amber box before submit");
  await m.submit();
  assert.equal(m.inserts.length, 0);
  assert.equal(shownWith(m, RANGE_STAFF).length, 1, "not repeated in a red box");
  assert.equal(shownWith(m, RANGE_STAFF)[0].props["data-state"], "no-working-day", "the one place is the amber box");
  assert.ok(inAlert(m, RANGE_STAFF), "a screen reader still hears it on submit");
  assert.match(m.byTest("leave-day-count").props.className, /ring-2/, "the amber box is outlined after submit");
  const key1 = m.byTest("leave-error-sr").key;
  await m.submit();
  assert.notEqual(m.byTest("leave-error-sr").key, key1, "a second press puts a new line in the alert, so it is read again");
  // other errors still use the red box
  m.set("U-end", "2027-01-08");
  await m.submit();
  assert.equal(shownWith(m, "วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา").length, 2, "the red line under the dates and the red box (unchanged)");
  assert.equal(m.byTest("leave-error-sr"), undefined);
  // the empty alert wrapper adds no gap: it is in a group with the submit button
  const stack = m.find((e) => e.props.className === "space-y-4");
  assert.ok(![stack.props.children].flat(Infinity).some((c) => c?.props?.role === "alert"));
});

test("P2 ฟอร์มขอลา: ครึ่งวันวันเสาร์ กดส่งแล้วคำสำหรับวันเดียวขึ้นที่เดียวเช่นกัน", async () => {
  const m = staffForm();
  m.set("U-start", "2027-01-09"); m.half(true);
  await m.submit();
  const one = "วันที่เลือกเป็นวันเสาร์ ไม่ใช่วันทำการ (ไม่ต้องยื่นลา)";
  assert.equal(shownWith(m, one).length, 1);
  assert.ok(inAlert(m, one));
});

test("P2 ฟอร์ม HR: กดบันทึกช่วงเสาร์–อาทิตย์ ประโยคขึ้นที่เดียว · ยังอยู่ใน role=alert · จำนวนวัน 0 ที่พิมพ์เองก็เหมือนกัน", async () => {
  let m = hrForm();
  m.set("U-start", "2027-01-09"); m.set("U-end", "2027-01-10");
  await m.submit();
  assert.equal(m.inserts.length, 0);
  assert.equal(shownWith(m, RANGE_HR).length, 1);
  assert.ok(inAlert(m, RANGE_HR));
  m = hrForm();
  m.set("U-start", "2027-01-11"); m.set("U-days", "0");
  await m.submit();
  assert.equal(shownWith(m, "จำนวนวันต้องมากกว่า 0").length, 1);
  assert.ok(inAlert(m, "จำนวนวันต้องมากกว่า 0"));
  // an error that is not in the amber box still shows in red
  m = mount("components/leave/SpecialLeaveForm.tsx", {}, "SpecialLeaveForm").render({ employees: [], leaveTypes: types });
  m.find((e) => e.type === "button" && e.props.className === "btn-outline").props.onClick(); m.render();
  await m.find((e) => e.type === "form").props.onSubmit({ preventDefault() {} }); m.render();
  assert.equal(shownWith(m, "เลือกพนักงานและวันที่เริ่ม").length, 1);
  assert.match(shownWith(m, "เลือกพนักงานและวันที่เริ่ม")[0].props.className, /bg-rose-soft/);
});

// ---- SNOW seq 859: intern log after a 409 ----
const TODAY = "2026-12-25";
const EXISTS = "วันนี้มีบันทึกจากที่อื่นแล้ว";
const stipend = { evalStatus: null, stipendStart: null, rate: 200, monthDays: 0, monthEarned: 0, totalDays: 0, totalEarned: 0 };
function log() {
  const m = mount("components/intern/InternDailyLog.tsx", {}, "InternDailyLog");
  m.fetchReply.current = { ok: false, status: 409, text: async () => EXISTS };
  const show = (p) => m.render({ todayDate: TODAY, todayLog: "", recentLogs: [], stipend, todayWarning: null, ...p });
  return Object.assign(m, {
    show,
    area: () => m.find((e) => e.type === "textarea").props,
    save: () => m.find((e) => e.type === "button" && e.props.className?.includes("btn-brand")).props,
    refresh: () => m.find((e) => e.type === "button" && /text-rose underline/.test(e.props.className ?? "")),
    type: (v) => { m.find((e) => e.type === "textarea").props.onChange({ target: { value: v } }); m.render(); },
    body: (i) => JSON.parse(m.fetches[i][1].body),
  });
}

test("SNOW 859: หลัง 409 กด 'รีเฟรชหน้า' แล้วรีเฟรชเสร็จแต่ข้อมูลเหมือนเดิม → ปุ่มบันทึกกลับมากดได้ · ระหว่างรีเฟรชยังปิด", async () => {
  const m = log().show();
  m.type("ที่พิมพ์ไว้");
  await m.save().onClick();
  m.render();
  assert.equal(m.save().disabled, true);
  assert.equal(m.save().children.at(-1), "รีเฟรชก่อนบันทึก");
  m.refresh().props.onClick();
  m.render();
  assert.equal(m.refreshes.length, 1);
  assert.equal(m.save().disabled, true, "still off while the refresh is loading");
  assert.equal(m.refresh().props.children, "กำลังรีเฟรช…");
  assert.equal(m.refresh().props.disabled, true);
  // the refresh finishes and the server sends the same props (no change in todayLog / todayWarning)
  m.finishTransition();
  m.show();
  assert.equal(m.save().disabled, false, "usable again after a successful refresh, data unchanged");
  assert.equal(m.save().children.at(-1), "บันทึกเข้างานวันนี้");
  assert.equal(m.find((e) => e.props["data-testid"] === "intern-log-error").props.children, null, "old 409 text is gone");
  assert.equal(m.area().value, "ที่พิมพ์ไว้", "typed text stays");
});

test("SNOW 859 / MF1: ปุ่มกลับมาแล้วก็ยังไม่ทับของเดิม · ส่ง seen_existing=false เหมือนเดิม server ตอบ 409 อีกครั้งก็ล็อกอีก", async () => {
  const m = log().show();
  m.type("x");
  await m.save().onClick();
  m.render();
  m.refresh().props.onClick(); m.render();
  m.finishTransition(); m.show();
  await m.save().onClick();
  m.render();
  assert.equal(m.fetches.length, 2);
  assert.equal(m.body(1).seen_existing, false, "the page has still not seen today's log: the server will not overwrite");
  assert.equal(m.save().disabled, true, "a second 409 locks again");
});

test("SNOW 859 / MF1: รีเฟรชเสร็จแต่บันทึกวันนี้ยังโหลดไม่ได้ → ยังล็อก (ไม่รู้ว่าวันนี้มีบันทึกหรือไม่)", async () => {
  const m = log().show();
  m.type("x");
  await m.save().onClick();
  m.render();
  m.refresh().props.onClick(); m.render();
  m.finishTransition(); m.show({ todayWarning: "โหลดบันทึกวันนี้ไม่ได้" });
  assert.equal(m.save().disabled, true);
  assert.equal(m.area().readOnly, true);
  assert.equal(m.area().value, "", "MF1: the box is reset, not left with unsaved text");
});

test("SNOW 859: รีเฟรชได้บันทึกจากอีกแท็บ → ช่องเท่ากับฐาน ปุ่มเป็น 'อัปเดตบันทึก' (เหมือนเดิม)", async () => {
  const m = log().show();
  m.type("x");
  await m.save().onClick();
  m.render();
  m.refresh().props.onClick(); m.render();
  m.finishTransition(); m.show({ todayLog: "จากอีกแท็บ" });
  assert.equal(m.area().value, "จากอีกแท็บ");
  assert.equal(m.save().disabled, false);
  assert.equal(m.save().children.at(-1), "อัปเดตบันทึก");
});

// ---- DATA-23: OT from a past month ----
const WARN = "OT นี้อยู่ในเดือนที่ผ่านไปแล้ว ตรวจว่าจ่ายในงวดไหน";
function otRow(work_date, today) {
  const m = mount("components/leave/OTApprovalRow.tsx", {}, "OTApprovalRow");
  m.render({ today, req: { id: "ot-1", work_date, ot_type: "scope_studio", amount: 600, hours: 2, employees: { first_name: "qa", nickname: "คิว" } } });
  return Object.assign(m, { approve: () => m.find((e) => e.type === "DecisionButtons").props.onApprove() });
}

test("DATA-23: isPastPayMonth เทียบเดือนของ work_date กับเดือนนี้ (ข้ามปีด้วย)", () => {
  assert.equal(ot.OT_PAST_MONTH_WARNING, WARN);
  assert.equal(ot.isPastPayMonth("2026-11-30", "2026-12-01"), true);
  assert.equal(ot.isPastPayMonth("2026-12-01", "2026-12-31"), false, "this month");
  assert.equal(ot.isPastPayMonth("2026-12-31", "2027-01-01"), true, "across the new year");
  assert.equal(ot.isPastPayMonth("2027-01-05", "2026-12-26"), false, "a future date is not past");
  assert.equal(ot.isPastPayMonth(null, "2026-12-26"), false);
});

test("DATA-23: แถวอนุมัติ OT เดือนก่อนมีคำเตือน · เดือนนี้ไม่มี · กดอนุมัติแล้วข้อความยืนยันมีคำเตือนด้วย · ส่งแค่ id/status", async () => {
  let m = otRow("2026-11-28", "2026-12-26");
  const note = m.byTest("ot-past-month");
  assert.ok(note, "warning shown before deciding");
  assert.equal(note.props.role, "note");
  assert.match(text(note), new RegExp(WARN));
  await m.approve();
  assert.equal(m.toasts[0], `อนุมัติคำขอของ คิว แล้ว · ${WARN}`);
  assert.deepEqual(JSON.parse(m.fetches[0][1].body), { id: "ot-1", status: "approved" }, "no payroll or date change is sent");
  m = otRow("2026-12-02", "2026-12-26");
  assert.equal(m.byTest("ot-past-month"), undefined);
  await m.approve();
  assert.equal(m.toasts[0], "อนุมัติคำขอของ คิว แล้ว");
});

test("DATA-23: เตือนอย่างเดียว · การคิดเงินเดือนยังนับ OT ตาม work_date เดิม · หน้า OT ทีมส่งวันนี้ (เวลาไทย) ให้แถว", () => {
  assert.match(read("lib/payroll.ts"), /\.eq\("status", "approved"\)\.gte\("work_date", start\)\.lte\("work_date", end\)/);
  assert.doesNotMatch(read("app/api/ot/decide/route.ts"), /isPastPayMonth|carry/);
  const team = read("components/leave/TeamOTOverview.tsx");
  assert.match(team, /const today = bangkokToday\(\);\s+const range = monthRange\(today\);/);
  assert.match(team, /<OTApprovalRow key=\{r\.id\} req=\{r\} today=\{today\} \/>/);
});

// ---- RAINBOW seq 902 S1: the amber box outline after submit must be a full-strength line (≥3:1), not /50 ----
test("S1 (RAINBOW 902): ขอบกล่องเหลืองหลังกดส่งเป็น ring-amber-ink (#7A5200) เต็ม ≥3:1 บนพื้นขาวและพื้นกล่อง · ทั้งฟอร์มพนักงานและ HR · ก่อนกดส่งไม่มีขอบ", async () => {
  const theme = read("tailwind.config.ts");
  const hex = (k) => theme.match(new RegExp(`"?${k}"?:\\s*"(#[0-9A-Fa-f]{6})"`))[1];
  const lumi = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const x = lumi(a), y = lumi(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  assert.ok(ratio(hex("amber-ink"), hex("surface")) >= 3, "outline vs the white form");
  assert.ok(ratio(hex("amber-ink"), hex("amber-soft")) >= 3, "outline vs the amber box itself");
  assert.equal(hex("amber-ink").toUpperCase(), "#7A5200", "same colour as before, now a token");
  const RING = /(^|\s)ring-2 ring-amber-ink(\s|$)/;
  const s = staffForm();
  s.set("U-start", "2027-01-09"); s.set("U-end", "2027-01-10");
  assert.doesNotMatch(s.byTest("leave-day-count").props.className, /ring-/, "no outline before submit");
  await s.submit();
  assert.match(s.byTest("leave-day-count").props.className, RING, "staff form: full-strength outline");
  const h = hrForm();
  h.set("U-start", "2027-01-09"); h.set("U-end", "2027-01-10");
  assert.doesNotMatch(h.byTest("special-leave-days").props.className, /ring-/, "no outline before save");
  await h.submit();
  assert.match(h.byTest("special-leave-days").props.className, RING, "HR form: full-strength outline");
  for (const f of ["components/leave/LeaveRequestForm.tsx", "components/leave/SpecialLeaveForm.tsx"]) assert.doesNotMatch(read(f), /ring-amber-ink\/\d|ring-\[#7a5200\]/i, f + ": no faded or hard-coded outline left");
});
