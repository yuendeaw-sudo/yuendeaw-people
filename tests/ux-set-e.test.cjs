// UX set E (E1–E5): admin e-mail toggle, apply form back button + h1, 44px tap targets on
// public pages, Owner Room roadmap card, media strip label. Static checks, no network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = (p) => fs.readFileSync(p, "utf8");

test("E1: admin e-mail login toggle is 44px tall and exposes its state", () => {
  const s = read("app/login/page.tsx");
  const btn = s.slice(s.indexOf("onClick={() => setShowEmail"), s.indexOf("เข้าสู่ระบบด้วยอีเมล (สำหรับแอดมิน)"));
  assert.match(btn, /aria-expanded=\{showEmail\}/);
  assert.match(btn, /aria-controls="admin-email-login"/);
  assert.match(btn, /min-h-\[44px\] px-4 text-sm text-muted hover:text-ink/);
  assert.match(s, /<form id="admin-email-login" onSubmit=\{submitEmail\}/);
});

test("E2: apply form step has one h1 and a 44px back button; only button and heading changed", () => {
  const s = read("components/TalentApplyPage.tsx");
  const form = s.slice(s.indexOf("function ApplyForm"));
  // N1: the visible heading is the page's only h1 (no hidden duplicate), same look as before
  assert.match(form, /<h1 className="text-2xl font-bold mt-2">กรอกใบสมัคร<\/h1>/);
  assert.equal((form.match(/<h1\b/g) || []).length, 1);
  assert.doesNotMatch(form, /sr-only">กรอกข้อมูลสมัครงาน/, "hidden h1 removed");
  assert.doesNotMatch(form, /<h2 className="text-2xl font-bold mt-2">กรอกใบสมัคร/, "no h2 copy left");
  assert.match(form, /onClick=\{onBack\} className="min-h-\[44px\] px-3 -ml-3 text-sm/);
  // submit path untouched (item 19 is out of scope)
  assert.match(s, /fetch\("\/api\/applications/);
});

test("E3: public pages get 44px tap targets on phones only, dialog openers are labelled", () => {
  const css = read("public/join-crew/style.css");
  const block = css.slice(css.lastIndexOf("/* PPL-05 E3"));
  assert.match(block, /@media\(max-width:800px\)\{/);
  for (const sel of [".hotspot,.hotspot.open{min-height:44px", ".screen-links a{display:inline-flex;align-items:center;min-height:44px}", ".nav-apply{display:inline-flex;align-items:center;min-height:44px}"]) assert.ok(block.includes(sel), sel);
  assert.doesNotMatch(block, /font-size/, "padding/height only, same font size");

  const html = read("public/join-crew/index.html");
  assert.equal((html.match(/<button class="hotspot [^"]*" data-person="\d" aria-haspopup="dialog">/g) || []).length, 6);
  assert.match(html, /style\.css\?v=crew-polish-8/, "cache-busted so phones load the new CSS");

  const ihtml = read("public/internship/index.html");
  assert.ok(ihtml.indexOf('href="tap-targets.css"') > ihtml.indexOf('href="season-camera.css"'), "loaded last");
  const tcss = read("public/internship/tap-targets.css");
  assert.match(tcss, /@media\(max-width:800px\)\{/);
  assert.match(tcss, /\.role-copy \.textlink\{display:inline-flex;align-items:flex-end;min-height:44px\}/);
  assert.match(tcss, /footer a\{display:inline-flex;align-items:center;min-height:44px\}/);
  assert.doesNotMatch(tcss, /font-size/);
  assert.match(read("public/internship/app.js"), /<button class="textlink" id="test-preview" aria-haspopup="dialog">/);
});

test("E4: Owner Room has no English 'coming next phase' card", () => {
  const s = read("app/(app)/owner/page.tsx");
  for (const t of ["กำลังจะมาในเฟสถัดไป", "Performance overview", "Top performers", "Risk signals", "Promotion candidates", "Payroll estimate", "Welfare cost", "AI workplace usage", "Company knowledge updates"]) assert.ok(!s.includes(t), t);
  assert.doesNotMatch(s, /import \{[^}]*\bCard\b[^}]*\} from "@\/components\/ui"/, "no unused Card import");
});

test("E5: media strip label uses the Thai year and keeps follower numbers", () => {
  const html = read("public/join-crew/index.html");
  assert.match(html, /<small>ข้อมูล ณ ปี 2567<\/small>/);
  assert.ok(!html.includes("ข้อมูลจากเด็ค"));
  for (const n of ["<b>761K</b> Facebook", "<b>445K</b> YouTube", "<b>1.6M</b> TikTok", "<b>120K</b> Instagram"]) assert.ok(html.includes(n), n);
});

test("set E: no migration, permission or API change", () => {
  // guard by content: the files this set touches are UI only
  for (const p of ["app/login/page.tsx", "components/TalentApplyPage.tsx", "app/(app)/owner/page.tsx"]) {
    assert.doesNotMatch(read(p), /createAdminClient|auth_has_perm/, p);
  }
});
