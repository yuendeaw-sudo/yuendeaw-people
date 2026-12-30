// PPL-75 · RAINBOW PPL-74 status colour spec: mint, amber-ink, muted, brand → gold, and PPL-67 L1/L3.
// Reads the real theme (tailwind.config.ts) and the real class names, checks WCAG 2 contrast (text ≥ 4.5:1),
// and runs InternDailyLog / StatusToast / OTApprovalRow in a vm with tiny React stubs. Synthetic data only, no network.
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), ts = require("typescript");
const read = (p) => fs.readFileSync(p, "utf8");

const theme = Object.fromEntries([...read("tailwind.config.ts").matchAll(/^\s+"?([a-z-]+)"?: "(#[0-9A-Fa-f]{6})"/gm)].map((m) => [m[1], m[2].toUpperCase()]));
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const l = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
const ratio = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const WHITE = "#FFFFFF";
const AA = (fg, bg, what) => assert.ok(ratio(fg, bg) >= 4.5, `${what}: ${ratio(fg, bg).toFixed(2)}:1`);

// every .tsx/.ts file in app/ and components/
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? files(p) : /\.tsx?$/.test(d.name) ? [p] : [];
  });
}
const SRC = [...files("app"), ...files("components")].map((f) => ({ f, s: read(f) }));
const hits = (re) => SRC.flatMap(({ f, s }) => s.split("\n").flatMap((line, i) => (re.test(line) ? [`${f}:${i + 1}`] : [])));

// ---- tokens ----
test("PPL-74 tokens: mint #117650 · amber-ink #7A5200 · muted #6C655C · amber stays #E8A317 for fills", () => {
  assert.equal(theme.mint, "#117650");
  assert.equal(theme["amber-ink"], "#7A5200");
  assert.equal(theme.muted, "#6C655C");
  assert.equal(theme.amber, "#E8A317", "amber stays for fills and bars");
  assert.equal(theme["amber-soft"], "#FBF0D6");
  assert.equal(theme["mint-soft"], "#DDF3EA");
});

test("mint text ≥4.5:1 on white and mint-soft · white on the approve button (bg-mint) ≥4.5:1", () => {
  for (const bg of [WHITE, theme["mint-soft"]]) AA(theme.mint, bg, `mint on ${bg}`);
  AA(WHITE, theme.mint, "white on bg-mint");
  assert.ok(ratio(WHITE, "#1FA672") < 4.5, "the check catches the old mint (3.11:1)");
});

test("amber-ink ≥4.5:1 on white, amber-soft and sand · amber is not text-safe", () => {
  for (const bg of [WHITE, theme["amber-soft"], theme.sand]) AA(theme["amber-ink"], bg, `amber-ink on ${bg}`);
  assert.ok(ratio(theme.amber, WHITE) < 3, "amber itself fails as text (2.17:1), so text uses amber-ink");
  assert.ok(ratio("#9A6B06", theme["amber-soft"]) < 4.5, "the check catches the old Badge amber (4.14:1)");
});

test("muted ≥4.5:1 on white, paper, sand, rose-soft, grape-soft, mint-soft and amber-soft", () => {
  for (const k of ["surface", "paper", "sand", "rose-soft", "grape-soft", "mint-soft", "amber-soft"]) AA(theme.muted, theme[k], `muted on ${k}`);
  assert.ok(ratio("#7A736A", theme.sand) < 4.5, "the check catches the old muted on sand (3.97:1)");
});

// ---- class names in app/ and components/ ----
test("no text-amber (bare) left as text colour; the 10 PPL-74 spots and Badge amber use text-amber-ink", () => {
  assert.deepEqual(hits(/(^|[\s"'`{])text-amber(?![-\w/])/), [], "text-amber (#E8A317, 2.17:1) as text");
  const spots = {
    "app/(app)/people/[id]/page.tsx": 1, "app/(app)/time-leave/page.tsx": 2, "app/(app)/vault/page.tsx": 1,
    "components/applications/ApplicationActions.tsx": 1, "components/leave/DecisionInbox.tsx": 1, "components/leave/TeamOTOverview.tsx": 1,
    "components/social/SocialAccountForm.tsx": 1, "components/subscriptions/SubscriptionForm.tsx": 2,
  };
  for (const [f, n] of Object.entries(spots)) assert.ok((read(f).match(/\btext-amber-ink\b/g) ?? []).length >= n, `${f}: ${n}× text-amber-ink`);
  assert.match(read("components/ui.tsx"), /amber: "bg-amber-soft text-amber-ink",/, "Badge amber");
});

test("PPL-67 L4: no hard-coded #7a5200 in the leave, OT, payroll and intern files · text and ring use the amber-ink token", () => {
  const six = ["app/(app)/payroll/page.tsx", "components/intern/LogWarning.tsx", "components/leave/OTApprovalRow.tsx", "components/leave/SpecialLeaveForm.tsx", "components/leave/LeaveRequestForm.tsx"];
  for (const f of six) {
    assert.doesNotMatch(read(f), /#7a5200/i, f);
    assert.match(read(f), /\btext-amber-ink\b/, f);
  }
  for (const f of ["components/leave/SpecialLeaveForm.tsx", "components/leave/LeaveRequestForm.tsx"]) assert.match(read(f), /" ring-2 ring-amber-ink"/, f + ": full-strength outline");
  // components/work is held for the /work round (PPL-72); everything else must use the token
  assert.deepEqual(hits(/#7a5200/i).filter((h) => !h.startsWith("components/work/")), []);
});

// PPL-78: one dark amber everywhere outside /work — the old Badge amber #9a6b06 and Tailwind amber-700 become amber-ink
const mix = (fg, a, bg) => "#" + rgb(fg).map((v, i) => Math.round(v * a + rgb(bg)[i] * (1 - a)).toString(16).padStart(2, "0")).join("");
test("PPL-78: no #9a6b06 or amber-700 in app/ and components/ (components/work held for PPL-72) · the 7 spots use text-amber-ink", () => {
  const outsideWork = (h) => !h.startsWith("components/work/");
  assert.deepEqual(hits(/#9a6b06/i).filter(outsideWork), [], "#9a6b06 (4.14:1 on amber-soft)");
  assert.deepEqual(hits(/\bamber-700\b/).filter(outsideWork), [], "Tailwind amber-700");
  const spots = [
    ["components/subscriptions/RenewControls.tsx", /"bg-amber-soft text-amber-ink"/],
    ["components/quests/QuestCard.tsx", /<div className="font-semibold text-amber-ink mb-0\.5">ข้อความจาก Owner<\/div>/],
    ["app/(app)/dashboard/page.tsx", /bg-amber-soft text-amber-ink">/],
    ["components/leave/ConfirmLeaveRow.tsx", /bg-amber-soft text-amber-ink shrink-0/],
    ["components/leave/LeavePolicyGuide.tsx", /<Icon name="Hand" className="size-4 text-amber-ink" \/> การแจ้งเหตุและบันทึกการลา/],
    ["app/(app)/my-interns/page.tsx", /<span className="text-amber-ink">พี่เลี้ยงประเมินผ่านแล้ว/],
    ["components/people/EmployeeTabs.tsx", /<span className="text-amber-ink">พี่เลี้ยงผ่านแล้ว/],
  ];
  for (const [f, re] of spots) assert.match(read(f), re, f);
});

test("PPL-78: the 2 text spots pass AA — RenewControls chip on amber-soft · QuestCard heading on amber-soft/50 over the white card", () => {
  const questBg = mix(theme["amber-soft"], 0.5, WHITE);
  AA(theme["amber-ink"], theme["amber-soft"], "RenewControls chip");
  AA(theme["amber-ink"], questBg, "QuestCard heading");
  assert.ok(ratio("#9A6B06", theme["amber-soft"]) < 4.5, "the check catches the old RenewControls colour (4.14:1)");
  assert.ok(ratio("#9A6B06", questBg) < 4.5, "the check catches the old QuestCard colour (4.42:1)");
});

test("text-brand (1.70:1 on white) only on ink backgrounds: the 5 known spots · the 3 on white are text-gold", () => {
  const ONINK = ["app/(app)/dashboard/page.tsx", "app/(app)/owner/page.tsx", "app/apply/[slug]/page.tsx", "app/login/page.tsx", "components/people/ReminderFocusBanner.tsx"]; // PPL-84: kicker บนแถบ bg-ink
  const found = hits(/(^|[\s"'`{])text-brand(?![-\w])/).map((h) => h.replace(/:\d+$/, ""));
  assert.deepEqual(found.sort(), [...ONINK].sort(), "text-brand outside the ink spots");
  assert.match(read("app/(app)/admin/page.tsx"), /<Icon name="Users" className="size-4 text-gold" \/> ทีม/);
  assert.match(read("app/(app)/knowledge/page.tsx"), /<Icon name="Folder" className="size-4 text-gold" \/> \{c\.name\}/);
  assert.match(read("components/apply/ApplyForm.tsx"), /\{required && <span className="text-gold">\*<\/span>\}/);
  AA(theme.gold, WHITE, "gold on white");
});

test("no faded muted text (text-muted/70 = 3.05:1, /60 = 2.51:1) left in app/ and components/", () => {
  assert.deepEqual(hits(/text-muted\/\d/), []);
  assert.match(read("app/(app)/people/page.tsx"), /<span className="text-muted font-normal">\(\{sec\.people\.length\}\)<\/span>/);
  assert.match(read("components/AppShell.tsx"), /uppercase tracking-wider text-muted">/);
  assert.match(read("components/NotificationBell.tsx"), /text-\[11px\] text-muted mt-1">\{formatThaiDate\(n\.created_at\)\}/);
  const tabs = read("components/people/EmployeeTabs.tsx");
  assert.match(tabs, /<span className="text-muted">—<\/span>/);
  assert.match(tabs, /<span className="text-muted italic text-xs">เฉพาะผู้มีสิทธิ์<\/span>/);
});

// ---- tiny React: hooks keep state, effects run after render, timers are recorded and fired by the test ----
const tx = (file) => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const lib = (file) => { const exports = {}; vm.runInNewContext(tx(file), { exports, Intl, Date, Math, Number, Object, String }); return exports; };
function mount(file, name, extra = {}) {
  const states = [], deps = [], cleanups = []; let hook = 0, dirty = false, seen = [], effects = [], pending = false;
  const timers = [];
  const useState = (v) => { const k = hook++; if (!(k in states)) states[k] = typeof v === "function" ? v() : v; return [states[k], (nv) => { states[k] = typeof nv === "function" ? nv(states[k]) : nv; dirty = true; }]; };
  const useEffect = (fn, d) => { const k = hook++; const same = d && deps[k] && d.length === deps[k].length && d.every((x, i) => Object.is(x, deps[k][i])); if (!same) { deps[k] = d; effects.push([k, fn]); } };
  const useRef = (v) => { const k = hook++; if (!(k in states)) states[k] = { current: v ?? null }; return states[k]; };
  const useTransition = () => { hook++; return [pending, (fn) => { pending = true; dirty = true; fn(); }]; };
  const rec = (type, p) => { const t = typeof type === "function" ? type.name : type; const el = { type: t, props: p ?? {} }; seen.push(el); return el; };
  const fn = (n) => ({ [n]: function () { return null; } })[n];
  const refreshes = [], toasts = [], fetches = [];
  const fetchReply = { current: { ok: true, status: 200, text: async () => "" } };
  const mods = {
    react: { useId: () => { hook++; return "U"; }, useState, useEffect, useRef, useTransition },
    "react/jsx-runtime": { jsx: rec, jsxs: rec, Fragment: "Fragment" },
    "next/navigation": { useRouter: () => ({ refresh: () => refreshes.push(1) }) },
    "@/components/Icon": { Icon: fn("Icon") },
    "@/components/ui": { Avatar: fn("Avatar") },
    "@/components/intern/LogWarning": { LogWarning: fn("LogWarning") },
    "@/components/leave/DecisionButtons": { DecisionButtons: fn("DecisionButtons") },
    "@/components/StatusToast": { announceSuccess: (m, o) => toasts.push([m, o]) },
    "@/lib/utils": { formatThaiDate: (d) => d, formatTHB: (n) => String(n) },
    "@/lib/ot": lib("lib/ot.ts"),
    "@/lib/leave": lib("lib/leave.ts"),
    "@/lib/leave-approval": { decisionErrorMessage: () => "บันทึกไม่สำเร็จ" },
  };
  const exports = {};
  vm.runInNewContext(tx(file), {
    exports, Promise, JSON, String, Number, Error, console, CustomEvent: extra.CustomEvent, window: extra.window,
    fetch: async (...a) => { fetches.push(a); return fetchReply.current; },
    setTimeout: (f, ms) => { timers.push({ f, ms, live: true }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].live = false; },
    require: (n) => mods[n] ?? (() => { throw Error("Unexpected dependency: " + n); })(),
  });
  let last = {};
  const api = {
    exports, refreshes, toasts, fetches, fetchReply, timers,
    render(props = last) {
      last = props;
      for (let n = 0; ; n++) {
        if (n > 8) throw Error("render loop");
        dirty = false; hook = 0; seen = []; effects = [];
        exports[name](props);
        if (dirty) continue;
        const run = effects; effects = [];
        for (const [k, f] of run) { if (cleanups[k]) cleanups[k](); cleanups[k] = f() || null; }
        if (!dirty) return api;
      }
    },
    finishTransition() { pending = false; return api; },
    fire(ms) { const t = timers.find((x) => x.live && x.ms === ms); assert.ok(t, `a live ${ms} ms timer`); t.live = false; t.f(); return api.render(); },
    live: (ms) => timers.filter((x) => x.live && x.ms === ms).length,
    find: (pred) => seen.find(pred),
    byTest: (id) => seen.find((e) => e.props["data-testid"] === id),
  };
  return api;
}
const kids = (el) => (el ? [].concat(el.props.children ?? []).filter((c) => c !== false && c != null) : []);
const textOf = (el) => kids(el).map((c) => (typeof c === "string" ? c : textOf(c))).join("");

// ---- PPL-67 L1: refresh says when it is done ----
const TODAY = "2026-12-27";
const stipend = { evalStatus: null, stipendStart: null, rate: 200, monthDays: 0, monthEarned: 0, totalDays: 0, totalEarned: 0 };
const DONE = "รีเฟรชแล้ว ข้อมูลเป็นล่าสุด";
function dailyLog(p = {}) {
  const m = mount("components/intern/InternDailyLog.tsx", "InternDailyLog");
  const show = (q = {}) => m.render({ todayDate: TODAY, todayLog: "", recentLogs: [], stipend, todayWarning: null, ...p, ...q });
  const status = () => m.byTest("intern-refresh-done");
  return Object.assign(m, { show, status, done: () => textOf(status()) });
}

test("L1: หลัง 409 กด 'รีเฟรชหน้า' · ระหว่างรีเฟรชไม่บอกว่าเสร็จ · เสร็จแล้วขึ้น 'รีเฟรชแล้ว ข้อมูลเป็นล่าสุด' ใน role=status ประมาณ 4 วินาทีแล้วหาย", async () => {
  const m = dailyLog().show();
  assert.equal(m.status().props.role, "status", "the status wrapper is always in the page");
  assert.equal(m.done(), "");
  m.fetchReply.current = { ok: false, status: 409, text: async () => "วันนี้มีบันทึกจากที่อื่นแล้ว" };
  m.find((e) => e.type === "textarea").props.onChange({ target: { value: "ที่พิมพ์ไว้" } }); m.show();
  await m.find((e) => e.type === "button" && e.props.className?.includes("btn-brand")).props.onClick(); m.show();
  const btn = () => m.find((e) => e.type === "button" && /text-rose underline/.test(e.props.className ?? ""));
  btn().props.onClick(); m.show();
  assert.equal(m.refreshes.length, 1);
  assert.equal(m.done(), "", "not done while the refresh is still loading");
  m.finishTransition(); m.show();
  assert.equal(m.done(), DONE);
  const line = kids(m.status())[0];
  assert.equal(line.props.className, "text-xs text-muted mt-1");
  assert.equal(m.live(4000), 1, "hide timer of about 4 s");
  m.fire(4000);
  assert.equal(m.done(), "", "gone after the timer");
});

test("L1: ปุ่ม 'รีเฟรชหน้า' ในกล่องเตือนบันทึกวันนี้ก็บอกว่าเสร็จ · ระหว่างรีเฟรชเขียน 'กำลังรีเฟรช…' และกดซ้ำไม่ได้", () => {
  const m = dailyLog({ todayWarning: "โหลดบันทึกของวันนี้ไม่สำเร็จ" }).show();
  const btn = () => m.find((e) => e.type === "button" && e.props.type === "button" && /underline/.test(e.props.className ?? "") && !/text-rose/.test(e.props.className));
  assert.equal(btn().props.children, "รีเฟรชหน้า");
  btn().props.onClick(); m.show();
  assert.equal(m.refreshes.length, 1, "router.refresh, no full reload");
  assert.equal(btn().props.children, "กำลังรีเฟรช…");
  assert.equal(btn().props.disabled, true);
  m.finishTransition(); m.show({ todayWarning: null, todayLog: "บันทึกเดิม" });
  assert.equal(m.done(), DONE);
  assert.equal(m.find((e) => e.type === "textarea").props.value, "บันทึกเดิม", "MF1 still sets the field from the database");
  m.fire(4000);
  assert.equal(m.done(), "");
});

test("L1: กดรีเฟรชซ้ำก่อนข้อความหาย → ข้อความเก่าหายระหว่างรีเฟรช แล้วขึ้นใหม่พร้อมตัวจับเวลาใหม่ตัวเดียว", () => {
  const m = dailyLog({ todayWarning: "โหลดบันทึกของวันนี้ไม่สำเร็จ" }).show();
  const btn = () => m.find((e) => e.type === "button" && e.props.type === "button" && /underline/.test(e.props.className ?? ""));
  btn().props.onClick(); m.show(); m.finishTransition(); m.show();
  assert.equal(m.done(), DONE);
  btn().props.onClick(); m.show();
  assert.equal(m.done(), "", "no stale 'done' while refreshing again");
  assert.equal(m.live(4000), 0, "the old timer is cleared");
  m.finishTransition(); m.show();
  assert.equal(m.done(), DONE);
  assert.equal(m.live(4000), 1);
});

// ---- PPL-67 L3: a toast with a warning stays about 10 seconds ----
function toastHost() {
  const listeners = {};
  const window = { addEventListener: (n, f) => { listeners[n] = f; }, removeEventListener: (n) => { delete listeners[n]; }, dispatchEvent: (e) => listeners[e.type]?.(e) };
  class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }
  const m = mount("components/StatusToast.tsx", "StatusToastHost", { window, CustomEvent });
  m.render({});
  return Object.assign(m, { say: (...a) => { m.exports.announceSuccess(...a); return m.render(); }, shown: () => m.find((e) => e.props["data-status-toast"]) });
}

test("L3: toast ปกติค้าง 6 วินาที · มีคำเตือนค้าง 10 วินาที · ข้อความใหม่เริ่มนับใหม่", () => {
  const m = toastHost();
  m.say("บันทึกแล้ว");
  assert.match(textOf(m.shown()), /บันทึกแล้ว/);
  assert.equal(m.live(6000), 1); assert.equal(m.live(10000), 0);
  m.fire(6000);
  assert.equal(m.shown(), undefined, "gone after 6 s");
  m.say("อนุมัติคำขอของ คิว แล้ว · มีคำเตือน", { note: true });
  assert.equal(m.exports.SHOW_MS_WITH_NOTE, 10000);
  assert.equal(m.live(10000), 1, "a message with a warning stays 10 s");
  m.say("ข้อความใหม่");
  assert.equal(m.live(10000), 0, "the old timer is cleared");
  assert.equal(m.live(6000), 1);
  assert.match(textOf(m.shown()), /ข้อความใหม่/);
});

test("L3: อนุมัติ OT เดือนก่อน → toast มีคำเตือนและค้าง 10 วินาที · OT เดือนนี้และการไม่อนุมัติค้างตามปกติ", async () => {
  const row = (work_date) => {
    const m = mount("components/leave/OTApprovalRow.tsx", "OTApprovalRow");
    m.render({ today: "2026-12-26", req: { id: "ot-1", work_date, ot_type: "scope_studio", amount: 600, hours: 2, employees: { first_name: "qa", nickname: "คิว" } } });
    return Object.assign(m, { btns: () => m.find((e) => e.type === "DecisionButtons").props });
  };
  let m = row("2026-11-28");
  await m.btns().onApprove();
  assert.match(m.toasts[0][0], /^อนุมัติคำขอของ คิว แล้ว · OT นี้อยู่ในเดือนที่ผ่านไปแล้ว/);
  assert.equal(JSON.stringify(m.toasts[0][1]), '{"note":true}', "stays 10 s");
  m = row("2026-11-28");
  await m.btns().onReject();
  assert.equal(JSON.stringify(m.toasts[0]), '["ไม่อนุมัติคำขอของ คิว แล้ว",{"note":false}]');
  m = row("2026-12-02");
  await m.btns().onApprove();
  assert.equal(JSON.stringify(m.toasts[0]), '["อนุมัติคำขอของ คิว แล้ว",{"note":false}]');
});
