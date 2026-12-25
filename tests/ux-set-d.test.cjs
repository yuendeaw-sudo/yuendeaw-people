// UX set D (D1–D6): calendar opens on today, Thai initials, payroll "not set up",
// sidebar scroll shade, named bell, named /admin controls. Synthetic data only, no network.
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
  const req = (id) => (id in mocks ? mocks[id] : require(id));
  vm.runInNewContext(src, { exports, console, require: req });
  return exports;
}
const read = (p) => fs.readFileSync(p, "utf8");
const utils = load("lib/utils.ts", { clsx: { clsx: () => "" }, "tailwind-merge": { twMerge: (s) => s } });
const cal = load("lib/company-calendar.ts");

test("D2: initials skip leading vowels and tone marks, English is uppercased", () => {
  const cases = { "เอชอาร์": "อ", "โชคชัย": "ช", "ใบเตย": "บ", "ไอซ์": "อ", "ฟิว": "ฟ", "john doe": "JD", "แก๊ป": "ก", "โ ทดสอบ": "ท" };
  for (const [name, want] of Object.entries(cases)) assert.equal(utils.initials(name), want, name);
  assert.equal(utils.initials("สมชาย ใจดี"), "สจ");
  assert.equal(utils.initials(""), "?");
  assert.equal(utils.initials(null), "?");
  assert.equal(utils.initials("123"), "1");
});

test("D1: month steps cross the year both ways", () => {
  assert.deepEqual({ ...cal.shiftMonth(2026, 11, 1) }, { year: 2027, month: 0 });
  assert.deepEqual({ ...cal.shiftMonth(2027, 0, -1) }, { year: 2026, month: 11 });
  assert.deepEqual({ ...cal.shiftMonth(2026, 5, 0) }, { year: 2026, month: 5 });
  assert.deepEqual({ ...cal.shiftMonth(2026, 11, 13) }, { year: 2028, month: 0 });
});

test("D1: calendar opens on today's year and month, with a next-year link when this year has no holidays", () => {
  const s = read("components/leave/CompanyCalendar.tsx");
  assert.doesNotMatch(s, /Math\.max\(2027/);
  assert.match(s, /useState\(currentYear\)/);
  assert.match(s, /useState\(Number\(today\.slice\(5, 7\)\) - 1\)/);
  assert.match(s, /ยังไม่ประกาศวันหยุดบริษัทปี \{year \+ 543\}/);
  assert.match(s, /ดูปี \{year \+ 1 \+ 543\}/);
  assert.match(s, /aria-label="เดือนก่อนหน้า"/);
  assert.match(s, /aria-label="เดือนถัดไป"/);
  assert.equal(cal.COMPANY_HOLIDAYS[2026], undefined, "QA premise: 2569 has no company holidays yet");
  assert.ok(cal.COMPANY_HOLIDAYS[2027]?.some((h) => h.date.startsWith("2027-01")), "2570 has January holidays");
});

test("D3: payroll shows 'ยังไม่ตั้งค่า' only when nobody has pay, formula untouched", () => {
  const s = read("app/(app)/payroll/page.tsx");
  // DATA-10: people with another compensation type (otherComp) also count as set up
  assert.match(s, /const notSetUp = total === 0 && !rows\.some\(\(r\) => r\.pay( \|\| r\.otherComp\.length)?\);/);
  assert.match(s, /value=\{notSetUp \? "ยังไม่ตั้งค่า" : formatTHB\(total\)\}/);
  assert.match(s, /ยังไม่มีข้อมูลเงินเดือน ตั้งค่าได้ที่หน้าข้อมูลพนักงาน \(บุคลากร → เลือกคน → ค่าตอบแทน\)/);
  assert.match(s, /href="\/people"/);
  // formula untouched; DATA-19 (#46) may add the admin OT client as a 4th argument
  assert.match(s, /computePayroll\(supabase, year, month(, createAdminClient\(\))?\)/);
});

test("D4: sidebar keeps the active item in view and shows a shade while more items are below", () => {
  const s = read("components/AppShell.tsx");
  // review fix: centre the active item and pad the scroll so it never sits under the 40px shade
  assert.match(s, /scrollIntoView\(\{ block: "center" \}\)/);
  assert.match(s, /data-sidebar-nav/);
  assert.match(s, /overflow-y-auto scroll-pb-12/);
  assert.match(s, /bottom-0 h-10/);
  assert.match(s, /aria-current=\{active \? "page" : undefined\}/);
  assert.match(s, /data-nav-more-shade/);
  assert.match(s, /scrollTop \+ el\.clientHeight < el\.scrollHeight - 4/);
  assert.match(s, /onScroll=\{measure\}/);
});

test("D5: bell has a name with the unread count, expanded state and 44px mobile targets", () => {
  const s = read("components/NotificationBell.tsx");
  assert.match(s, /aria-label=\{unread \? `การแจ้งเตือน ยังไม่อ่าน \$\{unread\} รายการ` : "การแจ้งเตือน"\}/);
  assert.match(s, /aria-expanded=\{open\}/);
  assert.match(s, /aria-haspopup="dialog"/);
  assert.match(s, /role="dialog"/);
  assert.match(s, /size-11 lg:size-10/);
  assert.match(s, /min-h-\[44px\] lg:min-h-0/);
  // review fix: Esc closes the panel and returns focus to the bell
  assert.match(s, /e\.key !== "Escape"/);
  assert.match(s, /setOpen\(false\);\s*buttonRef\.current\?\.focus\(\);/);
  assert.match(s, /ref=\{buttonRef\}/);
});

test("D6: every /admin field and icon button has a name and a large enough tap area", () => {
  const s = read("components/admin/OrgManager.tsx");
  for (const label of ['aria-label="ชื่อทีมใหม่"', 'aria-label="ชื่อแผนกใหม่"', 'aria-label="เลือกแผนกของทีมใหม่"', 'aria-label="เพิ่มแผนก"', "aria-label={`ลบทีม ${t.name}`}"]) {
    assert.ok(s.includes(label), label);
  }
  assert.match(s, /size-11 lg:size-8/);
  const inputs = s.match(/<(input|select)\b[^>]*>/gs) || [];
  for (const tag of inputs) assert.match(tag, /aria-label=/, tag.slice(0, 60));
});
