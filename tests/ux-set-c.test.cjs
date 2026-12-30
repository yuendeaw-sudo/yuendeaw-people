// UX set C (C1–C6): mobile shortcuts, upload hint, half-day tap area, remaining days,
// field labels, Safari focus in pop-ups. Synthetic data only, no network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, extra = {}, mocks = {}) {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const req = (id) => (id in mocks ? mocks[id] : require(id));
  vm.runInNewContext(src, { exports, console, require: req, ...extra });
  return exports;
}
const read = (p) => fs.readFileSync(p, "utf8");
const reactStub = { createContext: () => ({}), useContext() {}, useEffect() {}, useId: () => "x", useRef: (v) => ({ current: v }) };
const jsxStub = { jsx() {}, jsxs() {}, Fragment: "F" };

const hint = load("lib/leave-hint.ts");
const limits = {
  annual: { locked: false, left: 4.5, entitled: 6, monthsToUnlock: 0 },
  personal: { left: 3, entitled: 6 },
};

test("C4: annual and personal show 'เหลือ n วัน จาก สิทธิ์ วัน'", () => {
  assert.equal(hint.leaveBalanceLine("annual", limits), "เหลือ 4.5 วัน จาก 6 วัน");
  assert.equal(hint.leaveBalanceLine("personal", limits), "เหลือ 3 วัน จาก 6 วัน");
});

test("C4: annual not unlocked yet shows the months left", () => {
  const locked = { ...limits, annual: { locked: true, left: 0, entitled: 0, monthsToUnlock: 7 } };
  assert.equal(hint.leaveBalanceLine("annual", locked), "ยังไม่มีสิทธิ์ลาพักร้อน (อีก 7 เดือน)");
});

test("C4: types without a cap (sick, emergency) and missing data show nothing", () => {
  assert.equal(hint.leaveBalanceLine("sick", limits), null);
  assert.equal(hint.leaveBalanceLine("emergency", limits), null);
  assert.equal(hint.leaveBalanceLine(undefined, limits), null);
  assert.equal(hint.leaveBalanceLine("annual", null), null);
});

test("C4: the form uses the shared line, the old wording is gone", () => {
  const src = read("components/leave/LeaveRequestForm.tsx");
  assert.match(src, /leaveBalanceLine\(selKey, limits\)/);
  assert.doesNotMatch(src, /ยื่นคำขอเพิ่มได้/);
});

test("C6: opener is the focused element, else the last pressed button (Safari)", () => {
  const listeners = [];
  const fakeDoc = { addEventListener: (...a) => listeners.push(a) };
  class El {}
  class HEl extends El {}
  const m = load("components/Modal.tsx", { document: fakeDoc, Element: El, HTMLElement: HEl }, { react: reactStub, "react/jsx-runtime": jsxStub });
  const body = new HEl();
  const button = new HEl();
  const pressed = Object.assign(new HEl(), { isConnected: true });
  // just clicked: the pressed button wins, even when an older button still holds focus (Safari keeps it there)
  assert.equal(m.pickOpener(body, body, pressed, 30), pressed, "Safari: body focused, use pressed button");
  assert.equal(m.pickOpener(button, body, pressed, 30), pressed, "Safari: stale focus on another button");
  assert.equal(m.pickOpener(pressed, body, pressed, 30), pressed, "Chrome: click focuses the same button");
  // keyboard open (no recent press): the focused element wins
  assert.equal(m.pickOpener(button, body, pressed, 5000), button);
  assert.equal(m.pickOpener(button, body, null), button);
  // nothing focused, old press: fall back to the pressed button if it is still on the page
  assert.equal(m.pickOpener(body, body, pressed, 5000), pressed);
  assert.equal(m.pickOpener(null, body, pressed), pressed);
  assert.equal(m.pickOpener(body, body, Object.assign(new HEl(), { isConnected: false }), 10), null, "removed button is skipped");
  assert.equal(m.pickOpener(body, body, null), null);
  assert.equal(m.RECENT_POINTER_MS, 1000);
  // one capture pointerdown listener for the whole module
  const pd = listeners.filter(([type]) => type === "pointerdown");
  assert.equal(pd.length, 1);
  assert.equal(pd[0][2], true);
  // any key press afterwards means the next pop-up was opened from the keyboard
  const kd = listeners.filter(([type]) => type === "keydown");
  assert.equal(kd.length, 1);
  assert.equal(kd[0][2], true);
});

test("C6: Modal keeps focus inside with a focusin guard and cleans it up", () => {
  const src = read("components/Modal.tsx");
  assert.match(src, /addEventListener\("focusin", onFocusIn\)/);
  assert.match(src, /removeEventListener\("focusin", onFocusIn\)/);
  assert.match(src, /moveTo\(lastShift \? "last" : "first"\)/);
  assert.match(src, /pickOpener\(document\.activeElement, document\.body, lastPointerTarget, Date\.now\(\) - lastPointerAt\)/);
  // edge guards so Safari's Shift+Tab from the first field cannot leave the page
  assert.match(src, /data-focus-sentinel="start"/);
  assert.match(src, /data-focus-sentinel="end"/);
  assert.match(src, /moveTo\(target\.dataset\.focusSentinel === "start" \? "last" : "first"\)/);
  assert.match(src, /\[tabindex\]:not\(\[tabindex="-1"\]\):not\(\[data-focus-sentinel\]\)/);
});

test("C1: shortcut row on mobile only, 3 buttons ≥44px opening the existing forms", () => {
  const qa = read("components/leave/MobileQuickActions.tsx");
  assert.match(qa, /sm:hidden grid grid-cols-3/);
  assert.match(qa, /min-h-\[44px\]/);
  // RAINBOW PPL-19: break only after "/", never inside "นอกออฟฟิศ"
  assert.match(qa, /split\(\/\(\?<=\\\/\) \/\)/);
  assert.match(qa, /className="whitespace-nowrap"/);
  assert.deepEqual("WFH / นอกออฟฟิศ".split(/(?<=\/) /), ["WFH /", "นอกออฟฟิศ"]);
  for (const [form, label] of [["leave", "ขอลา"], ["wfh", "WFH / นอกออฟฟิศ"], ["ot", "เบิก OT"]]) {
    assert.ok(qa.includes(`form: "${form}", label: "${label}"`), label);
  }
  assert.match(read("components/leave/LeaveRequestForm.tsx"), /useOpenFormRequest\("leave"/);
  assert.match(read("components/leave/WorkArrangementForm.tsx"), /useOpenFormRequest\("wfh"/);
  assert.match(read("components/leave/OvertimeForm.tsx"), /useOpenFormRequest\("ot"/);
  const page = read("app/(app)/time-leave/page.tsx");
  assert.match(page, /<MobileQuickActions \/>/);
  assert.match(page, /limits=\{limits\} hideTriggerOnMobile/);
  assert.match(read("components/leave/LeaveRequestForm.tsx"), /"btn-brand hidden sm:inline-flex"/);
});

test("C1: the open-form event reaches only the matching form", () => {
  const target = new EventTarget();
  const effects = [];
  const react = { useEffect: (fn) => effects.push(fn), useRef: (v) => ({ current: v }) };
  class CE extends Event {
    constructor(type, init) {
      super(type);
      this.detail = init?.detail;
    }
  }
  const m = load("lib/open-form.ts", { window: target, CustomEvent: CE }, { react });
  const opened = [];
  m.useOpenFormRequest("wfh", () => opened.push("wfh"));
  m.useOpenFormRequest("ot", () => opened.push("ot"));
  effects.forEach((fn) => fn());
  m.requestOpenForm("ot");
  m.requestOpenForm("leave");
  assert.deepEqual(opened, ["ot"]);
});

test("C2: touch / small screens get the tap text, desktop keeps drag-and-drop", () => {
  const src = read("components/leave/LeaveRequestForm.tsx");
  assert.match(src, /upload-hint-touch">แตะเพื่อถ่ายรูปหรือเลือกไฟล์</);
  assert.match(src, /upload-hint-desktop">ลากไฟล์มาวางที่นี่ หรือคลิกเพื่อเลือก</);
  assert.match(src, /accept="image\/png,image\/jpeg,image\/webp,application\/pdf"/);
  const css = read("app/globals.css");
  assert.match(css, /\.upload-hint-touch \{ display: none; \}/);
  assert.match(css, /@media \(max-width: 639\.98px\), \(pointer: coarse\)/);
});

test("C3: half-day row is a ≥44px tap area with a 20px checkbox", () => {
  const src = read("components/leave/LeaveRequestForm.tsx");
  assert.match(src, /min-h-\[44px\] py-2 cursor-pointer">\s*<input type="checkbox" className="size-5/);
});

test("C5: every label in the leave forms points at its field", () => {
  for (const f of [
    "components/leave/LeaveRequestForm.tsx",
    "components/leave/WorkArrangementForm.tsx",
    "components/leave/OvertimeForm.tsx",
    "components/leave/SpecialLeaveForm.tsx",
    "components/leave/CompDayOffGrant.tsx",
  ]) {
    const src = read(f);
    const bare = src.match(/<label className="label"/g) ?? [];
    assert.equal(bare.length, 0, `${f}: label without htmlFor`);
    const fors = [...src.matchAll(/htmlFor=\{([^}]+)\}/g)].map((m) => m[1]);
    for (const ref of fors) assert.ok(src.includes(`id={${ref}}`), `${f}: no field with id ${ref}`);
    assert.match(src, /useId\(\)/);
  }
});

test("C5: intern log textarea has a label and the save button is ≥44px", () => {
  const src = read("components/intern/InternDailyLog.tsx");
  assert.match(src, /<label htmlFor=\{logId\}/);
  assert.match(src, /<textarea\s+id=\{logId\}/);
  assert.match(src, /className="btn-brand mt-2 min-h-\[44px\]( [^"]*)?"/); // PPL-42 adds disabled: styles
});
