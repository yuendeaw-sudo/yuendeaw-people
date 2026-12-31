// DATA-15: docs/migrations.md is the one place that books migration numbers.
// Every file in supabase/migrations must have its own number and a matching row.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const dir = path.join(root, "supabase/migrations");
const doc = fs.readFileSync(path.join(root, "docs/migrations.md"), "utf8");

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

// rows of the status table: | NNNN | name | prod | qa | note |
const rows = new Map();
for (const line of doc.split("\n")) {
  const m = line.match(/^\|\s*(?:~~)?(\d{4})(?:~~)?\s*\|\s*([^|]+?)\s*\|/);
  if (!m) continue;
  if (!rows.has(m[1])) rows.set(m[1], []);
  rows.get(m[1]).push(m[2].replace(/`/g, ""));
}
const statusRows = new Map([...rows].filter(([, names]) => names.length));

function nextFree() {
  const m = doc.match(/เลขถัดไปที่ว่าง:\s*(\d{4})/g) || [];
  return [...new Set(m.map((s) => s.match(/(\d{4})/)[1]))];
}

test("every migration file name is NNNN_name.sql and no number is used twice", () => {
  const seen = new Map();
  for (const f of files) {
    const m = f.match(/^(\d{4})_([a-z0-9_]+)\.sql$/);
    assert.ok(m, `bad migration file name: ${f}`);
    assert.ok(!seen.has(m[1]), `migration number ${m[1]} used twice: ${seen.get(m[1])} and ${f}`);
    seen.set(m[1], f);
  }
});

test("every migration file has a row with the same number and name in docs/migrations.md", () => {
  for (const f of files) {
    const [, num, name] = f.match(/^(\d{4})_(.+)\.sql$/);
    const names = statusRows.get(num);
    assert.ok(names, `${f}: add a row for ${num} to docs/migrations.md`);
    assert.ok(names.includes(name), `${f}: docs/migrations.md row ${num} says "${names.join(", ")}", expected "${name}"`);
  }
});

test("a file only uses a number booked for it (not a free, reserved or other PR's number)", () => {
  for (const f of files) {
    const [, num] = f.match(/^(\d{4})_/);
    const names = statusRows.get(num) || [];
    assert.ok(!names.some((n) => /^\(ไม่มีไฟล์\)$/.test(n)), `${f}: ${num} is marked as an unused number`);
  }
});

test("the next free number is one value, above every booked number, and has no file", () => {
  const free = nextFree();
  assert.equal(free.length, 1, `"เลขถัดไปที่ว่าง" must say one number, found: ${free.join(", ")}`);
  const top = Math.max(...[...statusRows.keys()].map(Number));
  assert.ok(Number(free[0]) > top, `next free ${free[0]} must be above the highest booked number ${String(top).padStart(4, "0")}`);
  assert.ok(!files.some((f) => f.startsWith(free[0] + "_")), `next free ${free[0]} already has a file`);
});

test("booked numbers for open PRs and plans stay in the register", () => {
  const want = {
    "0028": /^owner_account_guard$/, "0029": /DATA-16/, "0030": /^content_calendar$/, "0031": /^leave_quota_guard$/,
    "0032": /^ai_line_webhook_dedupe$/, "0033": /line_account_links/, "0034": /expense_claims/,
    "0035": /flowaccount_expense_sync/,
  };
  for (const [num, re] of Object.entries(want)) {
    const names = statusRows.get(num) || [];
    assert.ok(names.some((n) => re.test(n)), `docs/migrations.md lost the booking for ${num}`);
  }
  assert.deepEqual(statusRows.get("0022"), ["(ไม่มีไฟล์)"], "0022 must stay unused (PR #3 moved to 0032)");
});

test("the Vercel list names every LINE_AI_* value PR #3 reads, and holds no secret values", () => {
  for (const name of ["LINE_AI_ENABLED", "LINE_AI_GROUP_DISCOVERY_MODE", "LINE_AI_CHANNEL_SECRET",
    "LINE_AI_CHANNEL_ACCESS_TOKEN", "LINE_AI_GROUP_AGENTS_JSON", "LINE_AI_MODEL", "PEOPLE_WORK_LIVE"]) {
    assert.ok(doc.includes("`" + name + "`"), `docs/migrations.md must list ${name}`);
  }
  assert.deepEqual(secretHits(doc), [], "no key or token values in the doc");
});

// Values that look like keys or tokens. Kept as one list so the doc check and the self-check below use the same rules.
const SECRET_PATTERNS = [
  ["OpenAI-style key", /sk-[A-Za-z0-9_-]{16,}/],
  ["JWT", /eyJ[A-Za-z0-9_-]{20,}\./],
  ["Resend key", /\bre_[A-Za-z0-9]{16,}/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{20,}/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{20,}/],
  ["Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{16,}/],
  ["Supabase access token", /\bsbp_[A-Za-z0-9]{20,}/],
  ["NAME=long value", /\b[A-Z][A-Z0-9_]{2,}\s*=\s*["'`]?[A-Za-z0-9_+/.=-]{24,}/],
];
function secretHits(text) {
  return SECRET_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
}

test("the secret check catches fake keys of every kind (and leaves names and short flags alone)", () => {
  // fake values, built at run time so the repo holds no token-shaped string
  const x = (n) => "A1b2C3d4".repeat(Math.ceil(n / 8)).slice(0, n);
  const fakes = {
    "OpenAI-style key": "sk-" + x(32),
    "JWT": "eyJ" + x(30) + "." + x(20),
    "Resend key": "re_" + x(24),
    "GitHub token": "ghp_" + x(36),
    "GitHub fine-grained token": "github_pat_" + x(40),
    "Supabase secret key": "sb_secret_" + x(32),
    "Supabase access token": "sbp_" + x(40),
    "NAME=long value": "CONTENT_AGENT_TOKEN=" + x(32),
  };
  for (const [name, value] of Object.entries(fakes)) {
    assert.ok(secretHits(doc + "\n| `X` | " + value + " |").includes(name), `secret check must catch a fake ${name}`);
  }
  for (const ok of ["`LINE_AI_ENABLED=true`", "PEOPLE_WORK_LIVE=1", "`SUPABASE_SERVICE_ROLE_KEY`", "OPENAI_MODEL=gpt-4.1-mini"]) {
    assert.deepEqual(secretHits(ok), [], `${ok} is a name or short flag, not a secret`);
  }
});
