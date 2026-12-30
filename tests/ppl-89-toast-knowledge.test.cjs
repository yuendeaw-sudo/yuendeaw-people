// PPL-89 · RAINBOW PPL-77 recheck L3 and L6.
// L3: the success toast pauses while the pointer is over it or focus is inside it, and continues with the time left.
// L6: the knowledge page leaves room (mt-6) under the "ยังไม่มีเอกสาร" box; the categories still show.
// PPL-94: hover pause listens to pointer events and only a mouse pauses; a finger tap does not. Unmount clears the timer.
// Runs StatusToast in a vm with tiny React stubs, a recorded setTimeout and a test clock. Synthetic data only, no network.
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm"), ts = require("typescript");
const read = (p) => fs.readFileSync(p, "utf8");
const tx = (file) => ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;

function toastHost() {
  const states = [], deps = [], cleanups = []; let hook = 0, dirty = false, seen = [], effects = [];
  const timers = [], clock = { now: 1_000_000 };
  const useState = (v) => { const k = hook++; if (!(k in states)) states[k] = v; return [states[k], (nv) => { states[k] = typeof nv === "function" ? nv(states[k]) : nv; dirty = true; }]; };
  const useEffect = (fn, d) => { const k = hook++; const same = d && deps[k] && d.length === deps[k].length && d.every((x, i) => Object.is(x, deps[k][i])); if (!same) { deps[k] = d; effects.push([k, fn]); } };
  const useRef = (v) => { const k = hook++; if (!(k in states)) states[k] = { current: v ?? null }; return states[k]; };
  const rec = (type, p) => { const el = { type: typeof type === "function" ? type.name : type, props: p ?? {} }; seen.push(el); return el; };
  const listeners = {};
  const window = { addEventListener: (n, f) => { listeners[n] = f; }, removeEventListener: (n) => { delete listeners[n]; }, dispatchEvent: (e) => listeners[e.type]?.(e) };
  class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }
  const mods = {
    react: { useState, useEffect, useRef },
    "react/jsx-runtime": { jsx: rec, jsxs: rec, Fragment: "Fragment" },
    "@/components/Icon": { Icon: function Icon() { return null; } },
  };
  const exports = {};
  vm.runInNewContext(tx("components/StatusToast.tsx"), {
    exports, window, CustomEvent, Math, Date: { now: () => clock.now },
    setTimeout: (f, ms) => { timers.push({ f, ms, live: true, at: clock.now }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].live = false; },
    require: (n) => mods[n] ?? (() => { throw Error("Unexpected dependency: " + n); })(),
  });
  const m = {
    exports, timers, clock,
    render() {
      for (let n = 0; ; n++) {
        if (n > 8) throw Error("render loop");
        dirty = false; hook = 0; seen = []; effects = [];
        exports.StatusToastHost({});
        if (dirty) continue;
        const run = effects; effects = [];
        for (const [k, f] of run) { if (cleanups[k]) cleanups[k](); cleanups[k] = f() || null; }
        if (!dirty) return m;
      }
    },
    say(msg, o) { exports.announceSuccess(msg, o); return m.render(); },
    wait(ms) { clock.now += ms; return m; },
    shown: () => seen.find((e) => e.props["data-status-toast"]),
    alive: () => timers.filter((t) => t.live),
    // fire the one live timer (it must be due by now on the test clock)
    expire() {
      const live = m.alive();
      assert.equal(live.length, 1, "one live timer");
      assert.ok(clock.now >= live[0].at + live[0].ms, "the timer is due");
      live[0].live = false; live[0].f(); return m.render();
    },
    on(name, e = {}) { m.shown().props[name]({ currentTarget: { contains: () => false }, relatedTarget: null, ...e }); return m.render(); },
    mouseIn: () => m.on("onPointerEnter", { pointerType: "mouse" }),
    mouseOut: () => m.on("onPointerLeave", { pointerType: "mouse" }),
    // the host leaves the page (AppShell unmounts): run every effect cleanup once
    unmount() { for (const k in cleanups) { if (cleanups[k]) cleanups[k](); cleanups[k] = null; } return m; },
    listening: () => Object.keys(listeners),
  };
  return m.render();
}

test("L3: hover pauses the 6 s countdown · leaving continues with the time left (6000 − 2000 = 4000 ms)", () => {
  const m = toastHost().say("บันทึกแล้ว");
  assert.deepEqual(m.alive().map((t) => t.ms), [6000], "starts with SHOW_MS 6000");
  m.wait(2000).mouseIn();
  assert.equal(m.alive().length, 0, "no countdown while the pointer is over the toast");
  m.wait(30_000).render();
  assert.ok(m.shown(), "still shown after a long hover");
  m.mouseOut();
  assert.deepEqual(m.alive().map((t) => t.ms), [4000], "continues with what was left, not a fresh 6 s");
  m.wait(4000).expire();
  assert.equal(m.shown(), undefined, "gone when the time left runs out");
});

test("L3: focus inside the toast (e.g. the close button) pauses · blur out continues · blur to a child inside does not", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.wait(1500).on("onFocus");
  assert.equal(m.alive().length, 0, "paused while focus is inside");
  m.wait(10_000).on("onBlur", { currentTarget: { contains: () => true }, relatedTarget: {} });
  assert.equal(m.alive().length, 0, "focus moved to something still inside: stays paused");
  m.on("onBlur");
  assert.deepEqual(m.alive().map((t) => t.ms), [4500], "continues with 6000 − 1500 ms");
  m.wait(4500).expire();
  assert.equal(m.shown(), undefined);
});

test("L3: hover and focus together · the countdown continues only after both are gone", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.wait(1000).mouseIn().on("onFocus");
  m.wait(5000).mouseOut();
  assert.equal(m.alive().length, 0, "focus still inside");
  m.on("onBlur");
  assert.equal(m.alive().length, 1);
  assert.equal(m.alive()[0].ms, 5000);
  m.wait(5000).expire();
  assert.equal(m.shown(), undefined);
});

test("L3: the 10 s OT note toast pauses and continues the same way · SHOW_MS_WITH_NOTE stays 10000", () => {
  const m = toastHost().say("อนุมัติแล้ว · มีคำเตือน", { note: true });
  assert.equal(m.exports.SHOW_MS_WITH_NOTE, 10000);
  assert.deepEqual(m.alive().map((t) => t.ms), [10000]);
  m.wait(7000).mouseIn().wait(60_000).mouseOut();
  assert.deepEqual(m.alive().map((t) => t.ms), [3000]);
  m.wait(3000).expire();
  assert.equal(m.shown(), undefined);
});

test("L3: a new message while the pointer is over the toast stays paused · leaving starts its full time", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.wait(2000).mouseIn();
  m.say("บันทึกอีกรายการแล้ว");
  assert.equal(m.alive().length, 0, "no countdown under the pointer");
  m.wait(20_000).mouseOut();
  assert.deepEqual(m.alive().map((t) => t.ms), [6000], "the new message gets its own 6 s");
});

test("L3: closing clears the countdown and the pause · the next toast counts normally", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.mouseIn().on("onFocus");
  const close = (function find(el) { if (!el || typeof el !== "object") return null; if (el.props?.["aria-label"] === "ปิดข้อความ") return el; for (const c of [].concat(el.props?.children ?? [])) { const r = find(c); if (r) return r; } return null; })(m.shown());
  close.props.onClick(); m.render();
  assert.equal(m.shown(), undefined, "closed");
  assert.equal(m.alive().length, 0);
  m.say("บันทึกแล้วอีกครั้ง");
  assert.deepEqual(m.alive().map((t) => t.ms), [6000], "not stuck paused by the old hover/focus");
});

test("L3: without hover or focus the toast still hides after 6 s (unchanged)", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.wait(6000).expire();
  assert.equal(m.shown(), undefined);
});

test("L3 static: pointer and focus handlers on the toast · times, colours and wording unchanged", () => {
  const s = read("components/StatusToast.tsx");
  for (const re of [/onPointerEnter=\{\(e\) => \{\s*if \(e\.pointerType === "mouse"\) pause\("hover"\);/, /onPointerLeave=\{\(e\) => \{\s*if \(e\.pointerType === "mouse"\) resume\("hover"\);/, /onFocus=\{\(\) => pause\("focus"\)\}/, /onBlur=\{\(e\) => \{/]) assert.match(s, re);
  assert.doesNotMatch(s, /onMouseEnter|onMouseLeave/, "no mouse-only hover events (a phone tap fires them too)");
  assert.match(s, /const SHOW_MS = 6000;/);
  assert.match(s, /export const SHOW_MS_WITH_NOTE = 10000;/);
  assert.match(s, /className="pointer-events-auto flex items-start gap-2 rounded-xl border border-mint\/40 bg-mint-soft px-4 py-3 text-sm font-semibold text-\[#0E5C3E\] shadow-pop"/);
  assert.match(s, /aria-label="ปิดข้อความ"/);
  assert.match(s, /<div role="status" aria-live="polite" aria-atomic="true"/);
});

test("PPL-94: a finger tap (pointerType touch) does not pause · the toast still hides after 6 s", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.wait(1000).on("onPointerEnter", { pointerType: "touch" });
  assert.deepEqual(m.alive().map((t) => t.ms), [6000], "the countdown keeps running after a tap");
  m.wait(5000).expire();
  assert.equal(m.shown(), undefined, "gone on time, not stuck until the next tap elsewhere");
});

test("PPL-94: pen and touch leave do not restart or pause the countdown · only a mouse pauses", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.wait(1000).on("onPointerEnter", { pointerType: "pen" });
  assert.equal(m.alive().length, 1, "pen does not pause");
  m.wait(1000).on("onPointerLeave", { pointerType: "touch" });
  assert.deepEqual(m.alive().map((t) => t.ms), [6000], "same timer, not a fresh one");
  m.wait(1000).mouseIn();
  assert.equal(m.alive().length, 0, "a mouse pauses");
  m.on("onPointerLeave", { pointerType: "touch" });
  assert.equal(m.alive().length, 0, "a touch leave does not end a mouse hover");
  m.mouseOut();
  assert.deepEqual(m.alive().map((t) => t.ms), [3000], "mouse leave continues with 6000 − 3000 ms");
});

test("PPL-94: a tap while focus is inside keeps the focus pause · keyboard focus still pauses", () => {
  const m = toastHost().say("อนุมัติแล้ว · มีคำเตือน", { note: true });
  m.wait(4000).on("onFocus");
  m.on("onPointerEnter", { pointerType: "touch" }).on("onPointerLeave", { pointerType: "touch" });
  assert.equal(m.alive().length, 0, "focus pause is not undone by a touch");
  m.wait(30_000).on("onBlur");
  assert.deepEqual(m.alive().map((t) => t.ms), [6000], "10000 − 4000 ms");
});

test("PPL-94: unmounting the host clears the running countdown and stops listening", () => {
  const m = toastHost().say("บันทึกแล้ว");
  assert.equal(m.alive().length, 1);
  assert.deepEqual(m.listening(), ["ydp:status"]);
  m.wait(1000).unmount();
  assert.equal(m.alive().length, 0, "no timer left to call setMessage after unmount");
  assert.deepEqual(m.listening(), [], "event listener removed");
  m.exports.announceSuccess("หลัง unmount");
  assert.equal(m.alive().length, 0, "a late message starts no timer");
});

test("PPL-94: unmounting while paused leaves no timer behind", () => {
  const m = toastHost().say("บันทึกแล้ว");
  m.wait(500).mouseIn().unmount();
  assert.equal(m.alive().length, 0);
  assert.equal(m.timers.length, 1, "pausing did not start a second timer");
});

test("L6: knowledge page · mt-6 under the 'ยังไม่มีเอกสาร' box only when there are no documents · categories are not hidden", () => {
  const s = read("app/(app)/knowledge/page.tsx");
  assert.match(s, /title="ยังไม่มีเอกสาร"/);
  assert.match(s, /<div className=\{documents\.length === 0 \? "mt-6 space-y-6" : "space-y-6"\}>\s*\{categories\.map\(/, "the category list gets mt-6 when empty");
  assert.doesNotMatch(s, /documents\.length === 0 && \(\s*<div className="space-y-6">/, "the categories are not wrapped in the empty check");
});
