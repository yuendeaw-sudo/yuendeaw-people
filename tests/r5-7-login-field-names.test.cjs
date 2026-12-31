// R5-7-LOGIN — ช่องอีเมลและรหัสผ่านในหน้า /login ต้องมีชื่อที่โปรแกรมอ่านหน้าจออ่านได้
// ตรวจจากซอร์ส app/login/page.tsx · ไม่มี network และไม่แตะตรรกะเข้าระบบ
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const src = fs.readFileSync("app/login/page.tsx", "utf8");
const form = src.slice(src.indexOf("<form"), src.indexOf("</form>"));
const tags = (name) => [...form.matchAll(new RegExp(`<${name}\\b[^>]*?>`, "g"))].map((m) => m[0]);
const attr = (tag, a) => (tag.match(new RegExp(`\\b${a}="([^"]+)"`)) || [])[1];

test("every login field has a label tied to it by id", () => {
  const inputs = tags("input");
  assert.equal(inputs.length, 2, "expected the email and password fields");
  const ids = inputs.map((t) => attr(t, "id"));
  ids.forEach((id) => assert.ok(id, "an input has no id"));
  assert.equal(new Set(ids).size, ids.length, "input ids must be unique");
  const fors = tags("label").map((t) => attr(t, "htmlFor"));
  assert.deepEqual([...fors].sort(), [...ids].sort());
});

test("labels name the right fields", () => {
  const pair = (type) => {
    const input = tags("input").find((t) => attr(t, "type") === type);
    const id = attr(input, "id");
    const label = form.match(new RegExp(`<label[^>]*htmlFor="${id}"[^>]*>([^<]+)</label>`));
    return label && label[1].trim();
  };
  assert.equal(pair("email"), "อีเมล");
  assert.equal(pair("password"), "รหัสผ่าน");
});

test("sign-in logic is unchanged", () => {
  assert.match(src, /signInWithPassword\(\{ email, password \}\)/);
  assert.match(src, /router\.push\(`\/auth\/employee-check\?next=\$\{encodeURIComponent\(next\)\}`\)/);
  assert.match(src, /signInWithOAuth\(\{/);
});

test("fields tell browsers and password managers what to fill", () => {
  const byType = (type) => tags("input").find((t) => attr(t, "type") === type);
  assert.equal(attr(byType("email"), "autoComplete"), "email");
  assert.equal(attr(byType("password"), "autoComplete"), "current-password");
});
