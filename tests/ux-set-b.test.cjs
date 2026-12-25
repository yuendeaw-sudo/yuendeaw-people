// UX set B (B1–B5): Thai errors, success message, decision box, overdue badge, compact cards.
// Synthetic data only, no network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, extra = {}) {
  const exports = {};
  const src = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(src, { exports, console, require, ...extra });
  return exports;
}
const read = (p) => fs.readFileSync(p, "utf8");

const fe = load("lib/friendly-error.ts");
const la = load("lib/leave-approval.ts");

test("B1: offline / fetch failures become the Thai network message (Chrome, Firefox, Safari)", () => {
  for (const e of [
    new TypeError("Failed to fetch"),
    { message: "TypeError: Failed to fetch", details: "", hint: "", code: "" },
    new TypeError("NetworkError when attempting to fetch resource."),
    new TypeError("Load failed"),
    "fetch failed",
  ]) {
    assert.equal(fe.friendlyError(e, "fallback"), fe.NETWORK_MESSAGE);
  }
  assert.equal(fe.NETWORK_MESSAGE, "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง ข้อมูลที่กรอกยังอยู่");
});

test("B1: navigator.onLine === false counts as offline", () => {
  const offline = load("lib/friendly-error.ts", { navigator: { onLine: false } });
  assert.equal(offline.friendlyError({ message: "anything" }, "fallback"), offline.NETWORK_MESSAGE);
});

test("B1: permission failures (RLS, 42501, 401/403) become the Thai permission message", () => {
  for (const e of [
    { message: 'new row violates row-level security policy for table "leave_requests"', code: "42501" },
    { message: "permission denied for table ot_requests" },
    { code: "42501", message: "" },
    { status: 401, message: "unauthorized" },
    { status: 403, message: "เฉพาะเจ้าของเท่านั้น" },
  ]) {
    assert.equal(fe.friendlyError(e, "fallback"), fe.PERMISSION_MESSAGE);
  }
});

test("B1: Thai messages from a trigger or our API are shown as is", () => {
  assert.equal(fe.friendlyError({ message: "วันลาพักร้อนคงเหลือไม่พอ" }, "fb"), "วันลาพักร้อนคงเหลือไม่พอ");
  assert.equal(fe.friendlyError({ status: 400, message: "กรอกจำนวนชั่วโมง" }, "fb"), "กรอกจำนวนชั่วโมง");
  assert.equal(fe.friendlyError({ status: 413, message: "ไฟล์ใหญ่เกิน 10MB" }, "fb"), "ไฟล์ใหญ่เกิน 10MB");
  assert.equal(fe.friendlyError({ status: 400, message: "WFH ปีนี้ครบ 20 ครั้งแล้ว" }, "fb"), "WFH ปีนี้ครบ 20 ครั้งแล้ว");
});

test("B1: English system text never reaches the user; the form fallback is used", () => {
  const fb = "ส่งคำขอลาไม่สำเร็จ ลองอีกครั้ง";
  for (const e of [
    { message: 'duplicate key value violates unique constraint "x"', code: "23505" },
    { status: 500, message: "invalid input syntax for type date" },
    { status: 400, message: "no file" },
    { status: 500, message: "" },
    { message: "ข้อผิดพลาด: column foo does not exist" },
    null,
    undefined,
    new Error("boom"),
  ]) {
    const out = fe.friendlyError(e, fb);
    assert.equal(out, fb);
    assert.doesNotMatch(out, /[A-Za-z]/);
  }
});

test("B1: responseFailure keeps the HTTP status and body text", async () => {
  const r = await fe.responseFailure({ status: 403, text: async () => "forbidden" });
  assert.deepEqual({ ...r }, { status: 403, message: "forbidden" });
  const broken = await fe.responseFailure({ status: 500, text: async () => { throw new Error("x"); } });
  assert.equal(broken.message, "");
});

test("B1: the five forms use friendlyError, mark errors role=alert, never show raw error text", () => {
  const forms = [
    "components/leave/LeaveRequestForm.tsx",
    "components/leave/WorkArrangementForm.tsx",
    "components/leave/SpecialLeaveForm.tsx",
    "components/leave/OvertimeForm.tsx",
    "components/leave/CompDayOffGrant.tsx",
  ];
  for (const f of forms) {
    const s = read(f);
    assert.match(s, /friendlyError\(/, f);
    assert.doesNotMatch(s, /set(?:Error|Err)\(\s*error\.message/, f);
    assert.doesNotMatch(s, /set(?:Error|Err)\(\s*\(?await (?:r|res)\.text\(\)/, f);
    assert.match(s, /role="alert"/, f);
    assert.match(s, /announceSuccess\(/, `${f} shows a success message (B2)`);
    assert.match(s, /catch \(e\)/, `${f} catches a thrown fetch`);
  }
});

test("B2: success messages follow the spec wording", () => {
  assert.match(read("components/leave/LeaveRequestForm.tsx"), /ส่งคำขอ\$\{selected\?\.name \?\? "ลา"\} \$\{when\} แล้ว รอหัวหน้าอนุมัติ/);
  assert.match(read("components/leave/WorkArrangementForm.tsx"), /บันทึกทำงานนอกออฟฟิศ \$\{formatThaiDate\(date\)\} แล้ว/);
  assert.match(read("components/leave/OvertimeForm.tsx"), /"ส่งคำขอ OT แล้ว รอหัวหน้าอนุมัติ"/);
  assert.match(read("components/leave/SpecialLeaveForm.tsx"), /บันทึกการลาให้ \$\{who\} แล้ว/);
  for (const f of ["components/leave/ApprovalRow.tsx", "components/leave/OTApprovalRow.tsx"]) {
    const s = read(f);
    assert.match(s, /อนุมัติคำขอของ \$\{who\} แล้ว/, f);
    assert.match(s, /ไม่อนุมัติคำขอของ \$\{who\} แล้ว/, f);
  }
  const toast = read("components/StatusToast.tsx");
  assert.match(toast, /role="status"/);
  assert.match(toast, /SHOW_MS = 6000/);
  assert.match(toast, /aria-label="ปิดข้อความ"/);
  assert.match(read("components/AppShell.tsx"), /<StatusToastHost \/>/);
});

test("B4: bangkokYmd uses Thai time, not UTC", () => {
  assert.equal(la.bangkokYmd(new Date("2026-11-30T23:30:00Z")), "2026-12-01");
  assert.equal(la.bangkokYmd(new Date("2026-12-01T16:59:00Z")), "2026-12-01");
  assert.equal(la.bangkokYmd(new Date("2026-12-01T17:00:00Z")), "2026-12-02");
});

test("B4: overdue means the leave started before today and is still pending", () => {
  assert.equal(la.isOverdueLeave({ start_date: "2026-12-15" }, "2026-12-25"), true);
  assert.equal(la.isOverdueLeave({ start_date: "2026-12-25" }, "2026-12-25"), false);
  assert.equal(la.isOverdueLeave({ start_date: null }, "2026-12-25"), false);
});

test("B4: overdue first, then the nearest leave date; ties keep the original order", () => {
  const rows = [
    { id: "jan", start_date: "2027-01-05" },
    { id: "late-b", start_date: "2026-12-20" },
    { id: "today", start_date: "2026-12-25" },
    { id: "late-a", start_date: "2026-12-15" },
    { id: "tomorrow-1", start_date: "2026-12-26" },
    { id: "tomorrow-2", start_date: "2026-12-26" },
  ];
  assert.deepEqual(
    la.sortPendingLeave(rows, "2026-12-25").map((r) => r.id),
    ["late-a", "late-b", "today", "tomorrow-1", "tomorrow-2", "jan"],
  );
  assert.deepEqual(rows[0].id, "jan", "input is not mutated");
});

test("B3: /dashboard and /time-leave count from one loader and show the box", () => {
  const tl = read("app/(app)/time-leave/page.tsx");
  const db = read("app/(app)/dashboard/page.tsx");
  for (const s of [tl, db]) {
    assert.match(s, /loadPendingLeave\(supabase, ctx\)/);
    assert.match(s, /<DecisionInbox items=\{decisionItems\} \/>/);
  }
  assert.doesNotMatch(db, /\.eq\("status", "pending"\)/, "dashboard no longer counts pending leave on its own");
  assert.match(tl, /id="approvals"/);
  assert.match(tl, /id="ot-approvals"/);
  const loader = read("lib/pending-decisions.ts");
  assert.match(loader, /if \(!pending\.canApprove\) return \[\];/, "staff never get the box");
  assert.match(loader, /count: pending\.rows\.length/, "leave count = rows in the list");
  assert.match(loader, /filter\(\(item\) => item\.count > 0\)/, "no empty rows");
  assert.match(loader, /can\(ctx, "applications", "view"\)/, "applications only for those who see the menu");
});

test("B5: owner summary cards stay in one row on mobile", () => {
  const tl = read("app/(app)/time-leave/page.tsx");
  assert.match(tl, /className="grid grid-cols-3 gap-2 sm:gap-4" data-summary-cards/);
  assert.equal((tl.match(/<Card className="!p-3 sm:!p-4">/g) || []).length, 3);
  assert.equal((tl.match(/text-2xl sm:text-3xl font-extrabold/g) || []).length, 3);
});

// Review follow-ups (SNOW seq 448, RAINBOW seq 444)
test("B3: OT count leaves out the viewer's own request (same rule as DATA-17)", () => {
  const ot = load("lib/ot-approval.ts");
  const pd = load("lib/pending-decisions.ts", {
    require: (m) =>
      m === "@/lib/ot-approval" ? ot : m === "@/lib/leave-approval" ? la : m === "@/lib/permissions" ? { can: () => false } : {},
  });
  const rows = [
    { employee_id: "lead-1", employees: { id: "lead-1" } },
    { employee_id: "e-2", employees: { id: "e-2" } },
    { employee_id: "e-3", employees: null }, // no employee row: not in the list either
  ];
  assert.equal(pd.countDecidableOT(rows, { isOwner: false, employeeId: "lead-1" }), 1, "lead: own OT not counted");
  assert.equal(pd.countDecidableOT(rows, { isOwner: false, employeeId: "hr-9" }), 2, "HR without own OT: all");
  // owner keeps today's behaviour until board item 17 is decided
  assert.equal(pd.countDecidableOT(rows, { isOwner: true, employeeId: "lead-1" }), ot.OWNER_MAY_DECIDE_OWN_OT ? 2 : 1);
  assert.match(read("lib/pending-decisions.ts"), /countPendingOT\(ctx\)/);
});

test("B3: dashboard pending-leave card only for those who can decide", () => {
  const db = read("app/(app)/dashboard/page.tsx");
  assert.match(db, /canApproveLeave: pending\.canApprove/);
  assert.match(db, /\{canApproveLeave && \(\s*<Link href="\/time-leave" data-pending-leave-card>/);
});

test("B3: inbox links read as one phrase for screen readers", () => {
  assert.match(read("components/leave/DecisionInbox.tsx"), /aria-label=\{`\$\{item\.label\} \$\{item\.count\} รายการ`\}/);
});

test("B2: buttons stay off after a saved decision (no double click)", () => {
  for (const f of ["components/leave/ApprovalRow.tsx", "components/leave/OTApprovalRow.tsx"]) {
    const s = read(f);
    assert.match(s, /setBusy\("done"\);\s*router\.refresh\(\);/, f);
    assert.doesNotMatch(s, /finally \{\s*setBusy\(null\);/, f);
    // only failures give the buttons back
    const resets = (s.match(/setBusy\(null\)/g) || []).length;
    assert.ok(resets >= 1, f);
  }
});
