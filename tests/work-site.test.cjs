// work.yuendeaw.com: Work workspace on its own domain (same app and database).
// Runs the real lib/work-site.ts and checks the wiring in middleware, rewrites, layout and sign-in. No network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const read = (f) => fs.readFileSync(f, "utf8");
const load = (file) => {
  const exports_ = {};
  vm.runInNewContext(
    ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: exports_, URL, Set, Object, String }
  );
  return exports_;
};
const site = load("lib/work-site.ts");
const { localReturnPath } = load("lib/office-policy.ts");

test("only the exact Work host counts (port and case ignored)", () => {
  for (const h of ["work.yuendeaw.com", "WORK.yuendeaw.com", "work.yuendeaw.com:443", " work.yuendeaw.com "]) assert.equal(site.isWorkSiteHost(h), true, h);
  for (const h of [null, undefined, "", "people.yuendeaw.com", "yuendeaw.com", "aioffice.yuendeaw.com", "work.yuendeaw.com.evil.example",
    "evilwork.yuendeaw.com", "x.work.yuendeaw.com", "work-yuendeaw.vercel.app", "localhost:3000"]) assert.equal(site.isWorkSiteHost(h), false, String(h));
});

test("Work host renders Work, sign-in and API paths only", () => {
  for (const p of ["/", "/work", "/work/settings", "/work/anything", "/login", "/auth/callback", "/auth/employee-check", "/api/work/x", "/pending", "/robots.txt", "/sitemap.xml"])
    assert.equal(site.workSiteAllows(p), true, p);
  for (const p of ["/dashboard", "/people", "/people/1", "/payroll", "/time-leave", "/owner", "/admin", "/vault", "/office", "/join-crew", "/internship",
    "/apply", "/traffic-board", "/workers", "/work-settings", "/logins", "/authx", "/apix", "/oauth/consent", "/office-ai"])
    assert.equal(site.workSiteAllows(p), false, p);
});

test("HR paths on the Work host go to People OS with the same path and query", () => {
  assert.equal(site.peopleSiteUrl("/people/1", "?tab=leave"), "https://people.yuendeaw.com/people/1?tab=leave");
  assert.equal(site.peopleSiteUrl("/dashboard", ""), "https://people.yuendeaw.com/dashboard");
  assert.equal(new URL(site.peopleSiteUrl("/x", "")).origin, "https://people.yuendeaw.com");
});

test("signed-out visitors of the Work home sign in first", () => {
  for (const p of ["/", "/work", "/work/settings"]) assert.equal(site.workSiteNeedsSession(p), true, p);
  for (const p of ["/login", "/auth/callback", "/api/x", "/pending", "/workers"]) assert.equal(site.workSiteNeedsSession(p), false, p);
});

test("after sign-in: Work home on the Work host, HR dashboard elsewhere, never another origin", () => {
  assert.equal(site.defaultReturnPath("work.yuendeaw.com"), "/");
  assert.equal(site.defaultReturnPath("people.yuendeaw.com"), "/dashboard");
  assert.equal(site.defaultReturnPath(null), "/dashboard");
  assert.equal(localReturnPath(null, site.defaultReturnPath("work.yuendeaw.com")), "/");
  assert.equal(localReturnPath("//evil.example", site.defaultReturnPath("work.yuendeaw.com")), "/");
  assert.equal(localReturnPath("/work/settings", site.defaultReturnPath("work.yuendeaw.com")), "/work/settings");
});

test("Work menu has no HR items; STANd drafts and settings only for the owner", () => {
  const hrefs = (g) => [...g.flatMap(s => s.items.map(i => i.href))];
  assert.deepEqual(hrefs(site.workSiteNav(false)), ["/work", "https://people.yuendeaw.com/dashboard"]);
  assert.deepEqual(hrefs(site.workSiteNav(true)), ["/work", "/work/stand", "/work/settings", "https://people.yuendeaw.com/dashboard"]);
  const perms = read("lib/permissions.ts");
  for (const h of hrefs(site.workSiteNav(true))) if (h.startsWith("/")) assert.ok(site.workSiteAllows(h), h);
  assert.ok(!hrefs(site.workSiteNav(true)).some(h => h.startsWith("/") && perms.includes(`href: "${h}"`)), "no People OS menu item on the Work host");
});

test("middleware sends HR paths away before any session work and guards the Work home", () => {
  const mw = read("middleware.ts");
  const redirectAt = mw.indexOf("!workSiteAllows(request.nextUrl.pathname)");
  assert.ok(redirectAt > 0, "Work host redirect present");
  assert.ok(redirectAt < mw.indexOf("publicInternshipPath ==="), "redirect runs before the public internship pass-through");
  assert.ok(redirectAt < mw.indexOf("createServerClient("), "redirect runs before the session is read");
  assert.ok(mw.includes(`const workHost = isWorkSiteHost(request.headers.get("host") ?? request.nextUrl.hostname);`), "same Host header as the layout");
  assert.match(mw, /const isPublic = !\(workHost && workSiteNeedsSession\(path\)\) && \(/);
  assert.match(mw, /if \(request\.nextUrl\.hostname === "aioffice\.yuendeaw\.com"\) return NextResponse\.next\(\);/, "AI office host unchanged");
});

test("Work host home rewrites to /work; other host rules unchanged", () => {
  const cfg = read("next.config.ts");
  assert.ok(cfg.includes(`{ source: "/", has: [{ type: "host", value: "work\\\\.yuendeaw\\\\.com" }], destination: "/work" }`));
  assert.ok(cfg.includes(`{ source: "/", has: [{ type: "host", value: "(?:www\\\\.)?yuendeaw\\\\.com" }], destination: "/office" }`));
});

test("layout shows the Work shell on the Work host only, behind the same Work gate", () => {
  const layout = read("app/(app)/layout.tsx");
  const at = layout.indexOf('if (isWorkSiteHost((await headers()).get("host")))');
  assert.ok(at > 0);
  assert.ok(at > layout.indexOf('if (!ctx.isOwner && !ctx.employeeId) redirect("/pending");'), "account checks still run first");
  const block = layout.slice(at, layout.indexOf("const nav = await withWorkShellLink("));
  assert.match(block, /if \(!workEnabled\(process\.env\)\) notFound\(\);/);
  assert.match(block, /nav=\{workSiteNav\(ctx\.isOwner\)\}/);
  assert.match(block, /rootPath: "\/work"/);
});

test("sign-in reads the host only in handlers and the callback uses the request host", () => {
  const login = read("app/login/page.tsx");
  assert.match(login, /const returnPath = \(\) => localReturnPath\(params\.get\("next"\), defaultReturnPath\(window\.location\.host\)\);/);
  assert.equal((login.match(/const next = returnPath\(\);/g) || []).length, 2);
  assert.ok(!/^\s*const next = localReturnPath/m.test(login), "no render-time return path");
  const cb = read("app/auth/callback/route.ts");
  assert.match(cb, /localReturnPath\(searchParams\.get\("next"\), defaultReturnPath\(request\.headers\.get\("host"\)\)\)/);
});

test("app shell: People OS look by default, one active menu item", () => {
  const shell = read("components/AppShell.tsx");
  assert.match(shell, /const PEOPLE_BRAND: ShellBrand = \{ title: "People OS", subtitle: "ยืนเดี่ยว · YuenDeaw", homeHref: "\/dashboard" \};/);
  assert.match(shell, /brand = PEOPLE_BRAND,/);
  assert.match(shell, /const active = item\.href === activeHref;/);
});

test("WORK-TYPES-1: People menu goes to work.yuendeaw.com only on production; Preview and local stay on /work", () => {
  assert.equal(site.workShellHref({ VERCEL_ENV: "production" }), "https://work.yuendeaw.com/work");
  for (const env of [{}, { VERCEL_ENV: "preview" }, { VERCEL_ENV: "development" }]) assert.equal(site.workShellHref(env), "/work");
  const layout = read("app/(app)/layout.tsx");
  assert.ok(layout.includes("workShellHref(process.env),"), "layout passes the menu target to withWorkShellLink");
});
