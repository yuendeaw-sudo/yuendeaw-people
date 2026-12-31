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

// SNOW 1921: guard the 5.4 rollback text and the 3.1 check against edits that weaken them.
const sqlBlocks = (txt) => [...txt.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1].trim());
const noStrings = (sql) => sql.replace(/'[^']*'/g, "''").replace(/--.*$/gm, "");
const WRITE = /\b(insert|update|delete|alter|drop|grant|revoke|create|truncate|merge|call|do)\b/i;
const sec54 = (() => {
  const start = runbook.indexOf("### 5.4 ถอน 0028");
  const end = runbook.indexOf("หลังย้อนกลับ ให้รันคำสั่งข้อ 1.2", start);
  assert.ok(start > 0 && end > start, "section 5.4 bounds");
  return runbook.slice(start, end);
})();

test("5.4 adds no grant, revoke or policy change", () => {
  for (const sql of sqlBlocks(sec54)) {
    const code = noStrings(sql);
    assert.doesNotMatch(code, /\b(grant|revoke)\b/i);
    assert.doesNotMatch(code, /\b(create|alter|drop)\s+policy\b/i);
  }
});

test("every 5.4 block that writes runs in one transaction", () => {
  const writes = sqlBlocks(sec54).filter((sql) => /schema_migrations where version = '0028'/.test(sql));
  assert.equal(writes.length, 2, "expected the CSV block and the 0024 fallback block");
  for (const sql of writes) {
    assert.match(sql, /^begin;/, "block must start with begin;");
    assert.match(sql, /commit;$/, "block must end with commit;");
  }
});

test("5.4 warns that M1 reopens and needs the owner, and that the CSV must predate 0028", () => {
  assert.match(sec54, /\*\*ถอนแล้วช่อง M1 กลับมาเปิด\*\*/);
  assert.match(sec54, /ต้องได้เจ้าของอนุมัติก่อน/);
  assert.match(sec54, /ใช้ได้เฉพาะ CSV ที่เก็บก่อนรัน 0028/);
});

test("post-rollback and 3.1 checks are read-only and cover the 0028 owner rule", () => {
  const after = sqlBlocks(sec54).filter((sql) => /'owner_rule_gone'/.test(sql));
  const sec31 = runbook.slice(runbook.indexOf("### 3.1"), runbook.indexOf("### 3.2"));
  const guard = sqlBlocks(sec31).filter((sql) => /'guard_owner_rule'/.test(sql));
  assert.equal(after.length, 1, "post-rollback check missing");
  assert.equal(guard.length, 1, "3.1 owner-rule check missing");
  for (const sql of [...after, ...guard]) {
    assert.match(sql, /^select /);
    assert.doesNotMatch(noStrings(sql), WRITE);
  }
  assert.match(guard[0], /like '%only an owner can change is_active on an owner account%'/);
  assert.ok(m28.includes("only an owner can change is_active on an owner account"), "3.1 text must match 0028");
  assert.match(sec31, /\| `guard_owner_rule` \| `true`/);
});
