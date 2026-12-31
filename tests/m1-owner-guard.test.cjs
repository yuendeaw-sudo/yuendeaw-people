// M1 (0028): people:edit alone must not change is_active on an owner account.
// Static checks only; the live behaviour runs in tests/people-work/full-hr-compat.cjs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const m28 = read("supabase/migrations/0028_owner_account_guard.sql");
const m24 = read("supabase/migrations/0024_security_owner_flag_leave_guard.sql");
const code = m28.replace(/--.*$/gm, "");

test("0028 runs in one transaction and reloads the API schema", () => {
  assert.match(code, /^\s*begin;/m);
  assert.match(code, /notify pgrst, 'reload schema';\s*commit;\s*$/);
});

test("0028 stops if the 0024 guard trigger is missing", () => {
  assert.match(code, /trg_guard_app_users_update/);
  assert.match(code, /raise exception/);
});

test("0028 keeps every check from 0024", () => {
  for (const re of [/new\.id is distinct from old\.id/, /new\.is_owner is distinct from old\.is_owner/,
    /new\.email is distinct from old\.email/, /old\.id = auth\.uid\(\)/,
    /current_user in \('postgres', 'service_role', 'supabase_admin'\)/]) {
    assert.match(m24, re, `0024 no longer has ${re}`);
    assert.match(code, re, `0028 dropped a 0024 check: ${re}`);
  }
});

test("0028 blocks non-owners from changing is_active on an owner account", () => {
  assert.match(code, /new\.is_active is distinct from old\.is_active\s+and old\.is_owner is true\s+and not public\.auth_is_owner\(\)/);
  assert.match(code, /errcode = '42501'/);
});

test("0028 adds no grant, policy or data change", () => {
  assert.doesNotMatch(code, /\bgrant\b|\brevoke\b|\bcreate policy\b|\bdrop policy\b|\binsert into\b|\bupdate public\.|\bdelete from\b/i);
});

// Runbook (SNOW 1855): permanent 0028 link + rollback text that matches 0024.
const runbook = read("docs/people-work-production-runbook.md");
const fnBody = (src) => {
  const m = src.match(/create or replace function public\.guard_app_users_update\(\)[\s\S]*?end; \$\$;/);
  assert.ok(m, "guard_app_users_update not found");
  return m[0];
};

test("runbook links 0028 to a commit, not main", () => {
  assert.doesNotMatch(runbook, /blob\/main\/supabase\/migrations\/0028_/);
  assert.match(runbook, /blob\/[0-9a-f]{40}\/supabase\/migrations\/0028_owner_account_guard\.sql/);
});

test("runbook saves the old guard before 0028 and rolls back to the 0024 body", () => {
  assert.match(runbook, /'current_employee_id','guard_app_users_update'\)/);
  const sec = runbook.slice(runbook.indexOf("### 5.4 ถอน 0028"));
  assert.ok(sec.length > 100, "section 5.4 missing");
  assert.equal(fnBody(sec), fnBody(m24));
  assert.match(sec, /delete from supabase_migrations\.schema_migrations where version = '0028';/);
  assert.match(sec, /'owner_rule_gone'/);
});
