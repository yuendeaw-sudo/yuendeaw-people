// PPL-94 (SNOW PPL-88 follow-up): /oauth/consent only sends the browser to one of the three office callbacks.
// It checks callbacks.has() on the client's redirect_uri before approving, and again on the final target before redirecting.
// Runs the real app/oauth/consent/route.ts in a vm with stub Supabase, employee check and NextResponse.
// Synthetic ids and hosts only, no network, no database.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const SRC = ts.transpileModule(fs.readFileSync("app/oauth/consent/route.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const CLIENT = "synthetic-www-client";
const GOOD = "https://www.yuendeaw.com/auth/office/callback";
const AUTH_ID = "synthetic_auth_id_0001";
const URL_IN = `https://people.yuendeaw.com/oauth/consent?authorization_id=${AUTH_ID}`;

class Res {
  constructor(status, body, location) { this.status = status; this.body = body; this.location = location; this.headers = new Map(); }
}
const NextResponse = {
  json: (body, init = {}) => new Res(init.status ?? 200, body, null),
  redirect: (u) => new Res(307, null, String(u)),
};

// details: what getAuthorizationDetails returns · approval: what approveAuthorization returns
function consent({ details, approval }) {
  const calls = { approve: 0 };
  const supabase = {
    auth: {
      getUser: async () => ({ data: { user: { id: "synthetic-user" } } }),
      oauth: {
        getAuthorizationDetails: async () => ({ data: details, error: null }),
        approveAuthorization: async () => { calls.approve++; return approval ?? { data: { redirect_url: `${GOOD}?code=synthetic` }, error: null }; },
      },
    },
  };
  const mods = {
    "next/server": { NextResponse },
    "@/lib/supabase/server": { createClient: async () => supabase },
    "@/lib/office-employee": { employeeForUser: async () => ({ id: "synthetic-employee" }) },
  };
  const exports = {};
  vm.runInNewContext(SRC, {
    exports, URL, Set, encodeURIComponent,
    process: { env: { OFFICE_WWW_CLIENT_ID: CLIENT } },
    require: (n) => mods[n] ?? (() => { throw Error("Unexpected dependency: " + n); })(),
  });
  return exports.GET({ url: URL_IN }).then((res) => ({ res, calls }));
}
const pending = (redirect_uri, over = {}) => ({ authorization_id: AUTH_ID, client: { id: CLIENT }, redirect_uri, scope: "email", ...over });
const landsOn = (res) => (res.location ? new URL(res.location).origin + new URL(res.location).pathname : null);

test("allowed client + allowed callback: approves once and redirects to that callback, no-store", async () => {
  const { res, calls } = await consent({ details: pending(GOOD) });
  assert.equal(res.status, 307);
  assert.equal(landsOn(res), GOOD);
  assert.equal(calls.approve, 1);
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
});

test("redirect_uri not in callbacks: 403 before approving · nothing is approved and nothing redirects", async () => {
  for (const uri of ["https://evil.example/auth/office/callback", "https://www.yuendeaw.com/elsewhere", "https://www.yuendeaw.com.evil.example/auth/office/callback", `${GOOD}/`, "http://www.yuendeaw.com/auth/office/callback"]) {
    const { res, calls } = await consent({ details: pending(uri) });
    assert.equal(res.status, 403, uri);
    assert.equal(res.body?.error, "Office client not allowed", uri);
    assert.equal(res.location, null, uri);
    assert.equal(calls.approve, 0, `${uri} must not be approved`);
  }
});

test("approval returns a target outside callbacks: 403 Invalid callback, no redirect", async () => {
  for (const target of ["https://evil.example/auth/office/callback?code=synthetic", "https://www.yuendeaw.com/other?code=synthetic", "https://evil.example/?u=https://www.yuendeaw.com/auth/office/callback"]) {
    const { res, calls } = await consent({ details: pending(GOOD), approval: { data: { redirect_url: target }, error: null } });
    assert.equal(calls.approve, 1);
    assert.equal(res.status, 403, target);
    assert.equal(res.body?.error, "Invalid callback", target);
    assert.equal(res.location, null, target);
  }
});

test("already approved (redirect_url only): callbacks.has is still checked before the redirect", async () => {
  const bad = await consent({ details: { redirect_url: "https://evil.example/auth/office/callback?code=synthetic" } });
  assert.equal(bad.res.status, 403);
  assert.equal(bad.res.body?.error, "Invalid callback");
  assert.equal(bad.res.location, null);
  assert.equal(bad.calls.approve, 0);
  const ok = await consent({ details: { redirect_url: "https://ads.yuendeaw.com/auth/office/callback?code=synthetic" } });
  assert.equal(ok.res.status, 307);
  assert.equal(landsOn(ok.res), "https://ads.yuendeaw.com/auth/office/callback");
});

test("unknown client or wider scope: 403 before approving", async () => {
  for (const over of [{ client: { id: "synthetic-other-client" } }, { scope: "email profile" }]) {
    const { res, calls } = await consent({ details: pending(GOOD, over) });
    assert.equal(res.status, 403);
    assert.equal(calls.approve, 0);
  }
});

test("static: both callbacks.has checks stay in the route, the redirect comes after the final check", () => {
  const s = fs.readFileSync("app/oauth/consent/route.ts", "utf8");
  const pre = s.indexOf("!callbacks.has(data.redirect_uri)"), approve = s.indexOf("approveAuthorization("), post = s.indexOf("!callbacks.has(redirect.origin + redirect.pathname)"), go = s.indexOf("NextResponse.redirect(redirect)");
  assert.ok(pre > 0 && approve > pre, "redirect_uri is checked before approving");
  assert.ok(post > approve && go > post, "the final target is checked before NextResponse.redirect");
});
