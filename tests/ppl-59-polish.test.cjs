// PPL-59: after-release polish from RAINBOW/SNOW on #48 (intern daily log) and #52 (leave forms).
// Components run in a vm with React hooks that keep state between renders. Synthetic data only, no network.
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm"), ts = require("typescript");
const read = (p) => fs.readFileSync(p, "utf8");
const tx = (file) => ts.transpileModule(read(file), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const leave = (() => { const exports = {}; vm.runInNewContext(tx("lib/leave.ts"), { exports, Intl, Date, Math, Number }); return exports; })();

// a tiny React: hooks keep state between renders, a set-state during render re-renders, jsx calls are recorded
function mount(file, deps, name) {
  const states = []; let hook = 0; let dirty = false; let seen = [];
  const useState = (v) => {
    const k = hook++;
    if (!(k in states)) states[k] = typeof v === "function" ? v() : v;
    return [states[k], (nv) => { states[k] = typeof nv === "function" ? nv(states[k]) : nv; dirty = true; }];
  };
  const rec = (type, p) => { const t = typeof type === "function" ? type.name : type; const el = { type: t, props: p ?? {} }; seen.push(el); return el; };
  const fetches = []; const refreshes = []; const inserts = [];
  const fetchReply = { current: { ok: true, status: 200, text: async () => "" } };
  const exports = {};
  const fn = (n) => ({ [n]: function () { return null; } })[n];
  const mods = {
    react: { useId: () => "U", useState, useRef: () => ({ current: null }), useTransition: () => [false, (f) => f()], useEffect: () => {} },
    "react/jsx-runtime": { jsx: rec, jsxs: rec, Fragment: "Fragment" },
    "next/navigation": { useRouter: () => ({ refresh: () => refreshes.push(1) }) },
    "@/components/Icon": { Icon: fn("Icon") },
    "@/components/Modal": { Modal: fn("Modal"), ModalTitle: fn("ModalTitle") },
    "@/components/intern/LogWarning": { LogWarning: fn("LogWarning") },
    "@/components/StatusToast": { announceSuccess: () => {} },
    "@/lib/utils": { formatThaiDate: (d) => d, formatTHB: (n) => String(n) },
    "@/lib/leave": leave,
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
    fetches, refreshes, inserts, fetchReply,
    render(props = last) {
      last = props;
      for (let n = 0; ; n++) {
        if (n > 5) throw Error("render loop");
        dirty = false; hook = 0; seen = [];
        exports[name](props);
        if (!dirty) return api;
      }
    },
    seen: () => seen,
    find: (pred) => seen.find(pred),
    byId: (id) => seen.find((e) => e.props.id === id),
    byTest: (id) => seen.find((e) => e.props["data-testid"] === id),
  };
  return api;
}

// ---- intern daily log ----
const TODAY = "2026-12-25";
const WARN = "โหลดบันทึกวันนี้ไม่ได้";
const EXISTS = "วันนี้มีบันทึกจากที่อื่นแล้ว";
const stipend = { evalStatus: null, stipendStart: null, rate: 200, monthDays: 0, monthEarned: 0, totalDays: 0, totalEarned: 0 };
function log(reply) {
  const m = mount("components/intern/InternDailyLog.tsx", {}, "InternDailyLog");
  if (reply) m.fetchReply.current = reply;
  const show = (p) => m.render({ todayDate: TODAY, todayLog: "", recentLogs: [], stipend, ...p });
  return Object.assign(m, {
    show,
    area: () => m.find((e) => e.type === "textarea").props,
    save: () => m.find((e) => e.type === "button" && e.props.className?.includes("btn-brand")).props,
    type: (v) => { m.find((e) => e.type === "textarea").props.onChange({ target: { value: v } }); m.render(); },
    body: (i) => JSON.parse(m.fetches[i][1].body),
  });
}

// WCAG 2 contrast from the theme colours, so a class change is checked against real numbers
const theme = Object.fromEntries([...read("tailwind.config.ts").matchAll(/^\s+"?([a-z-]+)"?: "(#[0-9A-Fa-f]{6})"/gm)].map((m) => [m[1], m[2]]));
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const over = (fg, bg, a) => fg.map((v, i) => v * a + bg[i] * (1 - a));
const lum = (c) => { const l = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const INPUT = read("app/globals.css").match(/\.input \{\s*@apply ([^;]+);/)[1].split(/\s+/);
// the colour a class sets; component classes beat .input (utilities layer is after components)
function pick(classes, prefix) {
  const re = new RegExp(`^${prefix.replace(/[:]/g, "\\:")}-([a-z-]+?)(?:/(\\d+))?$`);
  const hit = (list) => list.map((c) => c.match(re)).filter((m) => m && theme[m[1]]).at(-1);
  const m = hit(classes) ?? hit(INPUT);
  return { name: m[1], alpha: m[2] ? Number(m[2]) / 100 : 1 };
}
function colours(className, under) {
  const cls = className.split(/\s+/);
  const bgC = pick(cls, "bg"); const bg = over(rgb(theme[bgC.name]), under, bgC.alpha);
  const ph = pick(cls, "placeholder:text"); const bd = pick(cls, "border");
  return { bg, placeholder: over(rgb(theme[ph.name]), bg, ph.alpha), border: over(rgb(theme[bd.name]), under, bd.alpha), cls };
}

test("L1: ช่องที่ล็อก · คำในช่องว่างและตัวอักษร ≥4.5:1 · ขอบต่างจากพื้นหน้าและพื้นการ์ด ≥3:1 และเป็นเส้นประ", () => {
  const m = log().show({ todayWarning: WARN });
  assert.equal(m.area().readOnly, true);
  assert.equal(m.area().placeholder, "รอโหลดบันทึกของวันนี้…");
  for (const page of ["paper", "surface"]) { // the box sits on the page (paper) or on a card (white)
    const c = colours(m.area().className, rgb(theme[page]));
    assert.ok(ratio(c.placeholder, c.bg) >= 4.5, `placeholder ${ratio(c.placeholder, c.bg).toFixed(2)}:1 on ${page}`);
    assert.ok(ratio(rgb(theme.ink), c.bg) >= 4.5, "typed text");
    assert.ok(ratio(c.border, rgb(theme[page])) >= 3, `border vs ${page} ${ratio(c.border, rgb(theme[page])).toFixed(2)}:1`);
    assert.ok(ratio(c.border, c.bg) >= 3, "border vs the box fill");
  }
  assert.ok(m.area().className.split(" ").includes("border-dashed"), "a dashed edge, not only a colour change");
});

test("L1: ช่องปกติ · คำในช่องว่าง ≥4.5:1 บนพื้นขาว (ค่าเดิม muted/60 ได้ 2.28:1)", () => {
  const m = log().show({ todayWarning: null });
  assert.match(m.area().placeholder, /วันนี้ทำอะไรบ้าง/);
  const c = colours(m.area().className, rgb(theme.surface));
  assert.ok(ratio(c.placeholder, c.bg) >= 4.5, `placeholder ${ratio(c.placeholder, c.bg).toFixed(2)}:1`);
  assert.ok(!c.cls.includes("border-dashed"), "the open box keeps its normal edge");
  // the check itself catches the old class (written out: PPL-68 moved .input itself to placeholder:text-muted)
  const old = colours("input min-h-28 placeholder:text-muted/60", rgb(theme.surface));
  assert.ok(ratio(old.placeholder, old.bg) < 4.5);
});

test("L2: หลัง 409 ปุ่มบันทึกปิดและเขียน 'รีเฟรชก่อนบันทึก' · กดแล้วไม่ส่ง · รีเฟรชได้บันทึกล่าสุดแล้วกลับมาเป็น 'อัปเดตบันทึก'", async () => {
  const m = log({ ok: false, status: 409, text: async () => EXISTS }).show({ todayWarning: null });
  m.type("ที่พิมพ์ไว้");
  assert.equal(m.save().disabled, false);
  await m.save().onClick();
  m.render();
  assert.equal(m.fetches.length, 1);
  assert.equal(m.save().disabled, true, "save is off while the page is behind the database");
  assert.equal(m.save().children.at(-1), "รีเฟรชก่อนบันทึก");
  assert.equal(m.area().value, "ที่พิมพ์ไว้", "typed text stays to copy");
  assert.equal(m.byTest("intern-log-error").props.children.props.children, EXISTS);
  m.find((e) => e.type === "button" && e.props.children === "รีเฟรชหน้า").props.onClick();
  assert.equal(m.refreshes.length, 1);
  m.show({ todayWarning: null, todayLog: "บันทึกจากอีกแท็บ" });
  assert.equal(m.save().disabled, false);
  assert.equal(m.save().children.at(-1), "อัปเดตบันทึก");
  assert.equal(m.area().value, "บันทึกจากอีกแท็บ");
});

test("L2: ข้อผิดพลาดอื่น (500) ปุ่มยังกดซ้ำได้ ไม่บอกให้รีเฟรช", async () => {
  const m = log({ ok: false, status: 500, text: async () => "boom" }).show({ todayWarning: null });
  m.type("x");
  await m.save().onClick();
  m.render();
  assert.equal(m.save().disabled, false);
  assert.equal(m.save().children.at(-1), "บันทึกเข้างานวันนี้");
});

test("บันทึกถี่ ๆ: บันทึก B แล้วรีบบันทึก C · รีเฟรชของ B มาถึงทีหลัง ช่องไม่ย้อนเป็น B และคำที่พิมพ์ต่อไม่หาย", async () => {
  const m = log().show({ todayWarning: null, todayLog: "" });
  m.type("B");
  await m.save().onClick();
  m.render();
  m.type("B แล้ว C");
  await m.save().onClick();
  assert.equal(m.body(1).content, "B แล้ว C");
  assert.equal(m.body(1).seen_existing, true, "second save edits our own log");
  m.render();
  m.type("B แล้ว C แล้วพิมพ์ต่อ");
  // B's refresh lands first
  m.show({ todayWarning: null, todayLog: "B" });
  assert.equal(m.area().value, "B แล้ว C แล้วพิมพ์ต่อ", "not reset to B");
  // then C's
  m.show({ todayWarning: null, todayLog: "B แล้ว C" });
  assert.equal(m.area().value, "B แล้ว C แล้วพิมพ์ต่อ", "not reset to C either");
  assert.equal(m.save().disabled, false);
  // MF1 still holds afterwards: something we did not save → the box follows the database
  m.show({ todayWarning: null, todayLog: "บันทึกจากอีกแท็บ" });
  assert.equal(m.area().value, "บันทึกจากอีกแท็บ");
});

test("บันทึกถี่ ๆ: รีเฟรชมาแค่ของ C (ของ B ถูกข้าม) ก็ไม่ตั้งใหม่ · แล้วค่าเก่า B ที่กลับมาทีหลังถือว่าไม่ใช่ของเรา (ตามฐาน)", async () => {
  const m = log().show({ todayWarning: null, todayLog: "" });
  m.type("B");
  await m.save().onClick();
  m.render();
  m.type("C");
  await m.save().onClick();
  m.render();
  m.type("C+");
  m.show({ todayWarning: null, todayLog: "C" });
  assert.equal(m.area().value, "C+");
  m.show({ todayWarning: null, todayLog: "B" });
  assert.equal(m.area().value, "B", "B was already passed in the queue: the database really says B now");
});

test("บันทึกถี่ ๆ: ระหว่างรอรีเฟรช โหลดไม่ได้ → ยังตั้งช่องว่างและล็อก (MF1) และล้างคิว", async () => {
  const m = log().show({ todayWarning: null, todayLog: "" });
  m.type("B");
  await m.save().onClick();
  m.render();
  m.type("C");
  await m.save().onClick();
  m.show({ todayWarning: WARN, todayLog: "" });
  assert.equal(m.area().value, "");
  assert.equal(m.area().readOnly, true);
  m.show({ todayWarning: null, todayLog: "C" });
  assert.equal(m.area().value, "C", "after the lock the box is set from the database again");
});

// ---- #52 leave forms ----
const types = [{ id: "t-personal", name: "ลากิจ", key: "personal" }, { id: "t-sick", name: "ลาป่วย", key: "sick" }];
function staffForm() {
  const m = mount("components/leave/LeaveRequestForm.tsx", {}, "LeaveRequestForm").render({ leaveTypes: types, employeeId: "e-1", limits: null });
  m.find((e) => e.type === "button" && e.props.className === "btn-brand").props.onClick();
  m.render();
  return Object.assign(m, {
    set: (id, v) => { const p = m.byId(id).props; p.onChange({ target: p.type === "checkbox" ? { checked: v } : { value: v } }); m.render(); },
    half: (v) => { m.find((e) => e.type === "input" && e.props.type === "checkbox").props.onChange({ target: { checked: v } }); m.render(); },
    submit: async () => { await m.find((e) => e.type === "form").props.onSubmit({ preventDefault() {} }); m.render(); },
    // PPL-64: the alert wrapper is always there; its child is the red box, or an sr-only line for the amber sentence
    error: () => { const c = [m.byTest("leave-error").props.children].flat()[0]; return c ? (c.type === "p" ? c.props.children : [c.props.children].flat()[0]?.props.children) : undefined; },
  });
}
function specialForm() {
  const m = mount("components/leave/SpecialLeaveForm.tsx", {}, "SpecialLeaveForm").render({ employees: [{ id: "e-1", name: "qa" }], leaveTypes: types });
  m.find((e) => e.type === "button" && e.props.className === "btn-outline").props.onClick();
  m.render();
  return Object.assign(m, {
    set: (id, v) => { m.byId(id).props.onChange({ target: { value: v } }); m.render(); },
    submit: async () => { await m.find((e) => e.type === "form").props.onSubmit({ preventDefault() {} }); m.render(); },
    error: () => { const c = m.byTest("special-error").props.children; return c ? c.props.children : undefined; },
  });
}
// a live region must be in the accessibility tree before its message: no display:none, no hidden, no aria-hidden
function assertReadable(el, label) {
  assert.ok(el, `${label}: wrapper is rendered while empty`);
  assert.equal(el.props["aria-live"], "polite", label);
  const cls = String(el.props.className ?? "");
  assert.doesNotMatch(cls, /(^|\s|:)(hidden|sr-only|invisible|contents)(\s|$)/, `${label}: ${cls}`);
  assert.equal(el.props.hidden, undefined, label);
  assert.equal(el.props["aria-hidden"], undefined, label);
}
const directChildren = (el) => [el.props.children].flat(Infinity).filter((c) => c && typeof c === "object");

test("#52 L1: ฟอร์มขอลา · ตัวห่อ aria-live สองตัวอยู่ในหน้าตลอด (ไม่มี empty:hidden) และไม่เพิ่มช่องว่างตอนว่าง", () => {
  const m = staffForm();
  for (const id of ["leave-live-range", "leave-live-count"]) {
    const el = m.byTest(id);
    assertReadable(el, id);
    assert.ok(!el.props.children, `${id} starts empty`);
  }
  // not a direct child of the space-y-4 stack, so an empty wrapper adds no 16px gap
  const stack = m.find((e) => e.props.className === "space-y-4");
  assert.ok(!directChildren(stack).some((c) => c.props?.["aria-live"]), "live wrappers sit inside a group");
  // the messages appear inside the same wrappers
  m.set("U-start", "2027-01-09"); // Saturday
  m.set("U-end", "2027-01-10"); // Sunday
  assert.equal(m.byTest("leave-live-count").props.children.props["data-state"], "no-working-day");
  m.set("U-end", "2027-01-08");
  assert.equal(m.byTest("leave-live-range").props.children.props["data-state"], "end-before-start");
  assertReadable(m.byTest("leave-live-range"), "range with message");
});

test("#52 L1: ฟอร์มลาเคสพิเศษ (HR) · ตัวห่อ aria-live สองตัวอยู่ในหน้าตลอด", () => {
  const m = specialForm();
  for (const id of ["special-live-range", "special-live-days"]) {
    assertReadable(m.byTest(id), id);
    assert.ok(!m.byTest(id).props.children, `${id} starts empty`);
  }
  const stack = m.find((e) => e.props.className === "space-y-4");
  assert.ok(!directChildren(stack).some((c) => c.props?.["aria-live"]));
  m.set("U-start", "2027-01-09");
  m.set("U-end", "2027-01-10");
  assert.equal(m.byTest("special-live-days").props.children.props["data-testid"], "special-leave-days");
  m.set("U-end", "2027-01-08");
  assert.equal(m.byTest("special-live-range").props.children.props["data-testid"], "special-leave-range");
});

test("#52 L2: ฟอร์มขอลาตรวจ 0 วันจากวันทำการที่นับแล้ว · เสาร์–อาทิตย์ = ไม่ส่ง · ศุกร์–จันทร์ = 2 · ครึ่งวันวันเสาร์ = ไม่ส่ง", async () => {
  const NO = "ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)";
  let m = staffForm();
  m.set("U-start", "2027-01-09"); m.set("U-end", "2027-01-10"); // Sat–Sun: 2 calendar days, 0 working days
  await m.submit();
  assert.equal(m.error(), NO);
  assert.equal(m.inserts.length, 0, "nothing sent for a weekend");
  m = staffForm();
  m.set("U-start", "2027-01-09"); m.half(true); // half day on a Saturday
  await m.submit();
  assert.equal(m.error(), "วันที่เลือกเป็นวันเสาร์ ไม่ใช่วันทำการ (ไม่ต้องยื่นลา)", "PPL-64 P1: one day, not a range");
  assert.equal(m.inserts.length, 0);
  m = staffForm();
  m.set("U-start", "2027-01-08"); m.set("U-end", "2027-01-11"); // Fri–Mon: 4 calendar days, 2 working days
  assert.match(m.byTest("leave-live-count").props.children.props.children.join(""), /นับ 2 วันทำการ/);
  await m.submit();
  assert.equal(m.inserts.length, 1);
  assert.equal(m.inserts[0].row.total_days, 2, "the same number as shown");
  m = staffForm();
  m.set("U-start", "2027-01-11"); m.half(true); // half day on a Monday
  await m.submit();
  assert.equal(m.inserts[0].row.total_days, 0.5);
});

test("#52 L2: ฟอร์ม HR · เสาร์–อาทิตย์ไม่กรอกจำนวนวัน = ไม่ส่ง · ศุกร์–จันทร์ = 2 · HR กรอกเองได้ (ตามที่ตั้งใจ)", async () => {
  let m = specialForm();
  m.find((e) => e.type === "select" && e.props.id !== "U-type").props.onChange({ target: { value: "e-1" } }); m.render();
  m.set("U-start", "2027-01-09"); m.set("U-end", "2027-01-10");
  await m.submit();
  assert.match(String(m.error()), /0 วันทำการ/);
  assert.equal(m.inserts.length, 0);
  m = specialForm();
  m.find((e) => e.type === "select" && e.props.id !== "U-type").props.onChange({ target: { value: "e-1" } }); m.render();
  m.set("U-start", "2027-01-08"); m.set("U-end", "2027-01-11");
  await m.submit();
  assert.equal(m.inserts.filter((i) => i.t === "leave_requests")[0].row.total_days, 2);
  m = specialForm();
  m.find((e) => e.type === "select" && e.props.id !== "U-type").props.onChange({ target: { value: "e-1" } }); m.render();
  m.set("U-start", "2027-01-09"); m.set("U-end", "2027-01-10"); m.set("U-days", "1");
  await m.submit();
  assert.equal(m.inserts[0].row.total_days, 1, "HR's own number is kept");
});
