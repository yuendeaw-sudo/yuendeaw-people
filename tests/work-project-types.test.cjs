// WORK-TYPES-1: project types from the 0036 catalog. The catalog rows are read straight from the
// migration file, so the form preview and the database template can't drift apart. No network.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { createLoader } = require("./work-ui-load.cjs");

const root = path.join(__dirname, "..");
const sql = fs.readFileSync(path.join(root, "supabase/migrations/0036_work_project_types.sql"), "utf8");
// 0037 moves the program form defaults into work_project_templates.settings_defaults.
const fixes = fs.readFileSync(path.join(root, "supabase/migrations/0037_work_project_type_fixes.sql"), "utf8");
const load = createLoader({});
const lib = load("lib/work-project-types.ts");
const plain = v => JSON.parse(JSON.stringify(v));

/** Reads `insert into public.<table>(cols) values (...),(...);` from the migration as row objects. */
function rows(table) {
  const at = sql.indexOf("insert into public." + table + "(");
  assert.ok(at >= 0, table + " insert missing");
  const cols = sql.slice(sql.indexOf("(", at) + 1, sql.indexOf(")", at)).split(",").map(s => s.trim());
  let i = sql.indexOf(" values", at) + 7;
  const out = [];
  for (;;) {
    while (/[\s,]/.test(sql[i])) i++;
    if (sql[i] === ";") break;
    assert.equal(sql[i], "(");
    i++;
    const vals = []; let cur = ""; let quoted = false; let wasQuoted = false;
    for (;; i++) {
      const c = sql[i];
      if (quoted) { if (c === "'" && sql[i + 1] === "'") { cur += "'"; i++; } else if (c === "'") quoted = false; else cur += c; continue; }
      if (c === "'") { quoted = true; wasQuoted = true; continue; }
      if (c === "," || c === ")") {
        const t = cur.trim();
        vals.push(wasQuoted ? cur : t === "null" ? null : t === "true" ? true : t === "false" ? false : Number(t));
        cur = ""; wasQuoted = false;
        if (c === ")") { i++; break; }
        continue;
      }
      if (!wasQuoted) cur += c;
    }
    assert.equal(vals.length, cols.length, table + " row width");
    out.push(Object.fromEntries(cols.map((c, k) => [c, vals[k]])));
  }
  return out;
}
const types = rows("work_project_types"), templates = rows("work_project_templates"),
  steps = rows("work_template_steps"), categories = rows("work_content_categories");
const defaults = {};
for (const m of fixes.matchAll(/set settings_defaults = '([^']+)'\s+where key = '([a-z_]+)'/g)) defaults[m[2]] = JSON.parse(m[1]);
for (const t of templates) { if (!("description" in t)) t.description = ""; t.settings_defaults = defaults[t.key] ?? {}; }
const catalog = lib.decodeProjectTypeCatalog(types, templates, steps, categories);

test("0036 catalog: 4 types, 6 templates, 6 content categories, decoded strictly", () => {
  assert.ok(catalog);
  assert.deepEqual(plain(catalog.types.map(t => t.label)), ["โชว์", "คอนเทนต์", "รายการ", "ลูกค้า"]);
  assert.deepEqual(plain(catalog.templates.map(t => t.key)), ["show", "content_posts", "program", "client_hire", "client_concept", "client_sponsor"]);
  assert.deepEqual(plain(catalog.categories.map(c => c.label)), ["มีม", "Quote", "Shorts", "รายการ", "สแตนด์อัพโชว์", "โปรโมทโชว์"]);
  assert.equal(catalog.categories.find(c => c.key === "program").linkRequired, true);
  // production defaults per V2 §2: show + program on, posts + client off
  assert.deepEqual(plain(Object.fromEntries(catalog.templates.map(t => [t.key, t.hasProductionDefault]))),
    { show: true, content_posts: false, program: true, client_hire: false, client_concept: false, client_sponsor: false });
  // no real names in catalog rows (only roles such as "เจ้าของ")
  assert.doesNotMatch(sql, /พี่แก๊ป|เบิร์ด|คงคิด|อาร์ตี้/);
});

test("decoder rejects drift instead of guessing", () => {
  const bad = [
    [types.map(t => ({ ...t, color: "red" })), templates, steps, categories],
    [[...types, types[0]], templates, steps, categories],
    [types, templates, [...steps, { ...steps[0], template_key: "studio" }], categories],
    [types, templates, [...steps, { ...steps[0], position: 59, is_anchor: true, template_key: "show" }], categories],
    [types, templates.filter(t => t.key !== "show").concat([{ ...templates[0], type_key: "nope" }]), steps, categories],
    [types, templates, steps.filter(s => s.template_key !== "client_hire"), categories],
    [types, templates, steps, [...categories, { ...categories[0], link_type: "client" }]],
    [null, templates, steps, categories],
    // 0037 defaults: a program row without its shoot-plan values, a program-only key on a show, a bad value
    [types, templates.map(t => t.key === "program" ? { ...t, settings_defaults: { episode_minutes: 30 } } : t), steps, categories],
    [types, templates.map(t => t.key === "show" ? { ...t, settings_defaults: { call_time: "10:00" } } : t), steps, categories],
    [types, templates.map(t => t.key === "program" ? { ...t, settings_defaults: { ...t.settings_defaults, call_time: "25:00" } } : t), steps, categories],
    [types, templates.map(t => ({ ...t, settings_defaults: undefined })), steps, categories],
  ];
  for (const args of bad) assert.equal(lib.decodeProjectTypeCatalog(...args), null);
});

test("starter tasks per template match the database loop (same counts as project-types.sql)", () => {
  const tpl = k => catalog.templates.find(t => t.key === k);
  const count = (k, prod, ep = 4) => lib.starterTasks(tpl(k), prod, ep).length;
  assert.equal(count("show", true), 12); assert.equal(count("show", false), 11);
  assert.equal(count("content_posts", false), 7);
  assert.equal(count("program", true), 13); assert.equal(count("program", true, 2), 11);
  assert.equal(count("client_hire", false), 4); assert.equal(count("client_concept", false), 7); assert.equal(count("client_sponsor", true), 8);
  assert.deepEqual(plain(lib.starterTasks(tpl("program"), true, 4).filter(t => t.phase === "หลังถ่าย").map(t => t.title)),
    ["ตัดต่อ EP1", "ตัดต่อ EP2", "ตัดต่อ EP3", "ตัดต่อ EP4", "ตั้งวันออนแอร์"]);
  assert.ok(!lib.starterTasks(tpl("show"), false, 1).some(t => /estimate/.test(t.title)));
});

test("typed create args: each of the 4 types builds, bad input gets a Thai reason", () => {
  const ok = d => { const r = lib.buildTypedProjectArgs(d, catalog); assert.ok(r.ok, JSON.stringify(r)); return plain(r.args); };
  const no = d => { const r = lib.buildTypedProjectArgs(d, catalog); assert.equal(r.ok, false); assert.match(r.message, /[ก-๙]/); };
  const base = { name: " Fixture show ", template: "show", hasProduction: true, anchorDate: "2027-02-14", categories: [], settings: { venue: " Fixture venue ", ticket_target: 120 } };
  assert.deepEqual(ok(base), { p_name: "Fixture show", p_template: "show", p_has_production: true, p_anchor: "2027-02-14", p_categories: null, p_settings: { venue: "Fixture venue", ticket_target: 120 } });
  assert.deepEqual(ok({ ...base, name: "Fixture posts", template: "content_posts", hasProduction: false, anchorDate: "", categories: ["shorts", "meme", "meme"], settings: {} }).p_categories, ["meme", "shorts"]);
  assert.deepEqual(ok({ ...base, template: "program", settings: { ...lib.programDefaults(catalog.templates.find(t => t.key === "program")), host: "Fixture host" } }).p_settings,
    { episode_minutes: 30, episodes_per_shoot: 4, call_time: "10:00", makeup_minutes: 60, secret_characters: true, host: "Fixture host" });
  for (const template of ["client_hire", "client_concept"]) ok({ ...base, template, hasProduction: false, settings: { customer: "Fixture customer" } });
  assert.equal(ok({ ...base, template: "client_sponsor", anchorDate: "", settings: { brand: "Fixture brand", venue: "" } }).p_anchor, null);
  no({ ...base, name: "  " });
  no({ ...base, template: "studio" });
  no({ ...base, template: "content_posts", categories: [] });
  no({ ...base, template: "content_posts", categories: ["nope"] });
  no({ ...base, categories: ["meme"] });
  no({ ...base, anchorDate: "2027-02-30" });
  no({ ...base, template: "client_sponsor", anchorDate: "2027-01-10" });
  no({ ...base, settings: { owner_override: true } });
  no({ ...base, settings: { call_time: "10:00" } }); // program-only key on a show
  no({ ...base, template: "program", settings: { call_time: "25:00" } });
  no({ ...base, template: "program", settings: { episodes_per_shoot: 40 } });
  no({ ...base, settings: { venue: "x".repeat(161) } });
  no({ ...base, hasProduction: "yes" });
  no(null);
});

test("program defaults come from the template row, not from code (0037)", () => {
  const program = catalog.templates.find(t => t.key === "program");
  assert.deepEqual(plain(lib.programDefaults(program)), { episode_minutes: 30, episodes_per_shoot: 4, call_time: "10:00", makeup_minutes: 60, secret_characters: true });
  assert.equal(lib.programDefaults(catalog.templates.find(t => t.key === "show")), null);
  const edited = lib.decodeProjectTypeCatalog(types, templates.map(t => t.key === "program" ? { ...t, settings_defaults: { ...t.settings_defaults, makeup_minutes: 90 } } : t), steps, categories);
  assert.equal(lib.programDefaults(edited.templates.find(t => t.key === "program")).makeup_minutes, 90);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "lib/work-project-types.ts"), "utf8"), /makeup_minutes: 60/);
  // 0037 SQL: no default values left in the cleaner, program-only keys refused elsewhere, full retry match
  const clean = fixes.slice(fixes.indexOf("create or replace function public.work_clean_project_settings"), fixes.indexOf("create or replace function public.work_create_typed_project"));
  assert.doesNotMatch(clean, /'makeup_minutes',60/);
  assert.match(clean, /p_template is distinct from 'program'/);
  assert.match(fixes, /f\.has_production = p_has_production and f\.anchor_date is not distinct from p_anchor/);
  assert.match(fixes, /f\.settings = cfg/);
});

test("program shoot plan: one makeup team, next guest prepares while one shoots", () => {
  assert.deepEqual(plain(lib.programShootPlan("10:00", 60, 4, 30)), { start: "10:00", end: "13:00", minutes: 180 });
  assert.deepEqual(plain(lib.programShootPlan("16:00", 45, 2, 30)), { start: "16:00", end: "17:45", minutes: 105 });
  assert.match(lib.programShootPlan("22:00", 120, 6, 60).end, /\+1 วัน/);
  assert.equal(lib.programShootPlan("10:00", 60, 0, 30), null);
});

test("profiles decode only well-formed rows", () => {
  const id = "40000000-0000-0000-0000-000000000001";
  assert.equal(lib.decodeProjectProfiles([{ project_id: id, template_key: "show", has_production: true, anchor_date: "2027-02-14" }]).get(id).templateKey, "show");
  assert.equal(lib.decodeProjectProfiles([{ project_id: "x", template_key: "show", has_production: true, anchor_date: null }]).size, 0);
  assert.equal(lib.decodeProjectProfiles(null).size, 0);
});

test("create form renders the 4 type cards, the starter-task preview and the 3D submit", () => {
  const ui = createLoader({})("components/work/WorkTypedProjectCreate.tsx");
  const html = renderToStaticMarkup(React.createElement(ui.WorkTypedProjectCreate, { catalog, submit: async () => null }));
  for (const label of ["โชว์", "คอนเทนต์", "รายการ", "ลูกค้า"]) assert.match(html, new RegExp(">" + label + "<"));
  assert.match(html, /งานตั้งต้นที่จะสร้าง 12 งาน/);
  assert.match(html, /งานนี้มีคิวถ่าย หรือต้องนัดนักแสดง\/แขก/);
  assert.match(html, /\+ สร้างโปรเจกต์/);
  assert.match(html, /ใส่ชื่อโปรเจกต์ก่อน/); // disabled with a reason until a name is typed
});

test("program form starts from the template row's defaults (0037), not from code", () => {
  const ui = createLoader({})("components/work/WorkTypedProjectCreate.tsx");
  const programFirst = lib.decodeProjectTypeCatalog(types.map(t => ({ ...t, sort: t.key === "program" ? 0 : t.sort })),
    templates.map(t => t.key === "program" ? { ...t, settings_defaults: { ...t.settings_defaults, makeup_minutes: 90, call_time: "09:30" } } : t), steps, categories);
  const html = renderToStaticMarkup(React.createElement(ui.WorkTypedProjectCreate, { catalog: programFirst, submit: async () => null }));
  assert.match(html, /value="90"/);
  assert.match(html, /value="09:30"/);
  assert.match(html, /value="4"/);
});

test("routes: settings uses the typed form when the catalog loads; /work shows the type chip", async () => {
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const proj = { id: id(1), name: "Fixture show", mode: "manager" };
  const state = { directory: { state: "ready", actorId: id(8), projects: [proj] }, navigation: { state: "ready", actorId: id(8), project: proj, week: "2027-02-01" }, initial: { state: "ready" } };
  const profile = { projectId: id(1), templateKey: "show", hasProduction: true, anchorDate: "2027-02-14" };
  let created = null;
  const mocks = {
    "next/navigation": { notFound: () => { throw Error("not found"); } },
    "@/lib/work-preview-gate": { workEnabled: () => true },
    "@/components/work/WorkWorkspaceNavigation": { WorkWorkspaceNavigation: () => React.createElement("div", null, "Workspace") },
    "@/components/work/WorkOwnerRoles": { WorkOwnerRoles: () => null, WorkOwnerEnrollment: () => null, WorkOwnerProjectCreate: () => React.createElement("div", null, "Name-only panel"), WorkOwnerSchedule: () => null },
    "@/components/work/WorkTypedProjectCreate": { WorkTypedProjectCreate: ({ submit }) => { created = submit; return React.createElement("div", null, "Typed panel"); } },
    "@/lib/work-project-read-server": { loadSessionWorkNavigation: async () => state, loadSessionWorkDirectory: async () => state.directory, loadSessionWorkOwner: async () => true,
      loadSessionEnrollmentRoster: async () => null, loadSessionScheduleRoster: async () => null, loadSessionOwnerRoster: async () => null },
    "@/lib/work-command-server": {},
    "@/lib/work-project-types-server": { loadSessionProjectTypeCatalog: async () => catalog, loadSessionProjectProfiles: async () => ({ profiles: new Map([[id(1), profile]]), catalog }),
      createSessionTypedProject: async (actor, draft, request) => ({ ok: true, message: "ok", projectId: request, actor }) },
  };
  const routes = createLoader(mocks);
  const props = { searchParams: Promise.resolve({}) };
  const settings = renderToStaticMarkup(await routes("app/(app)/work/settings/page.tsx").default(props));
  assert.match(settings, /Typed panel/); assert.doesNotMatch(settings, /Name-only panel/);
  assert.equal((await created({}, id(5))).actor, id(8), "server action binds the verified actor");
  const work = renderToStaticMarkup(await routes("app/(app)/work/page.tsx").default(props));
  assert.match(work, /data-work-type-badge/); assert.match(work, /โชว์/); assert.match(work, /วันโชว์ 14 ก\.พ\. 2570/); assert.match(work, /มีงาน estimate/);
});
