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
