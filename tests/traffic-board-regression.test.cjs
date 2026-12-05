const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

// Compile the actual TSX implementation, rather than duplicating its algorithm.
const source = fs.readFileSync("components/work/WorkloadMatrix.tsx", "utf8");
const js = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
}}).outputText;
const moduleExports = {};
vm.runInNewContext(js, { exports: moduleExports, require: (name) => {
  if (name === "react") return { useMemo: () => {}, useState: () => {} };
  if (name === "react/jsx-runtime") return { jsx: () => {}, jsxs: () => {} };
  throw Error("Unexpected dependency: " + name);
}, Date, Set, Map, Math, Number, Array });
const capacity = (dates, leaves, holidays = []) =>
  moduleExports.availability({ id: "employee-1", name: "Test", capacity: 40 }, dates,
    leaves.map(l => ({ employeeId: "employee-1", ...l })), holidays);
const week = ["2027-04-12","2027-04-13","2027-04-14","2027-04-15","2027-04-16","2027-04-17","2027-04-18"];
const holidays = ["2027-04-13","2027-04-14","2027-04-15"].map(date => ({ date, name: "Songkran" }));

test("half-day leave deducts four hours and is marked as half day", () => {
  const result = capacity(week, [{ start:"2027-04-12", end:"2027-04-12", days:0.5 }]);
  assert.equal(result.leaveByDate.get("2027-04-12"), 0.5);
  assert.equal(result.hours, 36);
});
test("holiday overlapping approved leave is never deducted twice", () => {
  const result = capacity(week, [{ start:"2027-04-13", end:"2027-04-13", days:1 }], holidays);
  assert.equal(result.hours, 16);
  assert.equal(result.leaveDays, 0);
  assert.equal(result.leaveByDate.has("2027-04-13"), false);
});
test("full-day leave crossing weeks is allocated to the displayed week", () => {
  const first = ["2027-03-29","2027-03-30","2027-03-31","2027-04-01","2027-04-02","2027-04-03","2027-04-04"];
  const second = ["2027-04-05","2027-04-06","2027-04-07","2027-04-08","2027-04-09","2027-04-10","2027-04-11"];
  const leave = [{start:"2027-04-02",end:"2027-04-06",days:3}];
  assert.equal(capacity(first, leave).hours, 32);
  assert.equal(capacity(second, leave).hours, 24);
});
test("fractional multi-day leave across weeks is withheld instead of falsely allocated", () => {
  const result = capacity(week, [{start:"2027-04-12",end:"2027-04-16",days:2.5}]);
  assert.equal(result.uncertain, true);
  assert.equal(result.hours, null);
});
test("owner-only guard runs before any Supabase data query", () => {
  const page = fs.readFileSync("app/(app)/traffic-board/page.tsx", "utf8");
  assert.ok(page.indexOf("if (!ctx.isOwner) redirect") > -1);
  assert.ok(page.indexOf("if (!ctx.isOwner) redirect") < page.indexOf("const supabase = await createClient()"));
  assert.ok(!page.includes("leave_reason") && !page.includes("evidence_url"));
});
