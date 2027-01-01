// WORK-TYPES-1: project types (โชว์ · คอนเทนต์ · รายการ · ลูกค้า) read from the 0036 catalog.
// Pure: no server imports. Types, templates, steps and categories come from the database, so
// a new step or category is a data change. The database re-checks everything the form sends.
import { normalizeWorkProjectName, validWorkId } from "./work-owner-roles";

export type ProjectType = { key: string; label: string; color: string; sort: number };
export type TemplateStep = { position: number; phase: string; title: string; minutes: number; productionOnly: boolean; isAnchor: boolean; perEpisode: boolean };
export type SettingValue = string | number | boolean;
export type ProjectTemplate = { key: string; typeKey: string; label: string; description: string; hasProductionDefault: boolean; anchorLabel: string | null; sort: number; settingsDefaults: Record<string, SettingValue>; steps: TemplateStep[] };
export type ContentCategory = { key: string; label: string; description: string; linkType: "program" | "show" | null; linkRequired: boolean; sort: number };
export type ProjectTypeCatalog = { types: ProjectType[]; templates: ProjectTemplate[]; categories: ContentCategory[] };
export type ProjectProfile = { projectId: string; templateKey: string; hasProduction: boolean; anchorDate: string | null };

const KEY = /^[a-z_]{2,32}$/;
const COLOR = /^#[0-9A-Fa-f]{6}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length >= 1 && v.length <= max;
const int = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const bySort = <T extends { sort: number }>(a: T, b: T) => a.sort - b.sort;

/** Strict decode of the 4 catalog selects. Anything unexpected → null (the page falls back to name-only create). */
export function decodeProjectTypeCatalog(types: unknown, templates: unknown, steps: unknown, categories: unknown): ProjectTypeCatalog | null {
  if (![types, templates, steps, categories].every(Array.isArray)) return null;
  const t = types as unknown[], p = templates as unknown[], s = steps as unknown[], c = categories as unknown[];
  if (t.length < 1 || t.length > 20 || p.length < 1 || p.length > 60 || s.length > 2000 || c.length > 60) return null;
  const outTypes: ProjectType[] = [];
  for (const r of t) {
    if (!obj(r) || typeof r.key !== "string" || !KEY.test(r.key) || !text(r.label, 60) || typeof r.color !== "string" || !COLOR.test(r.color) || !int(r.sort, -32768, 32767)) return null;
    outTypes.push({ key: r.key, label: r.label, color: r.color, sort: r.sort });
  }
  const typeKeys = new Set(outTypes.map(x => x.key));
  if (typeKeys.size !== outTypes.length) return null;
  const outTemplates: ProjectTemplate[] = [];
  for (const r of p) {
    if (!obj(r) || typeof r.key !== "string" || !KEY.test(r.key) || typeof r.type_key !== "string" || !typeKeys.has(r.type_key) || !text(r.label, 60)
      || typeof r.description !== "string" || r.description.length > 200 || typeof r.has_production_default !== "boolean"
      || !(r.anchor_label === null || text(r.anchor_label, 40)) || !int(r.sort, -32768, 32767)) return null;
    const settingsDefaults = decodeSettingsDefaults(r.key, r.settings_defaults);
    if (!settingsDefaults) return null;
    outTemplates.push({ key: r.key, typeKey: r.type_key, label: r.label, description: r.description, hasProductionDefault: r.has_production_default, anchorLabel: r.anchor_label as string | null, sort: r.sort, settingsDefaults, steps: [] });
  }
  const byKey = new Map(outTemplates.map(x => [x.key, x]));
  if (byKey.size !== outTemplates.length) return null;
  for (const r of s) {
    if (!obj(r) || typeof r.template_key !== "string" || !byKey.has(r.template_key) || !int(r.position, 1, 60) || !text(r.phase, 40) || !text(r.title, 180)
      || !int(r.estimate_minutes, 1, 100800) || typeof r.production_only !== "boolean" || typeof r.is_anchor !== "boolean" || typeof r.per_episode !== "boolean") return null;
    const tpl = byKey.get(r.template_key)!;
    if (tpl.steps.some(x => x.position === r.position) || (r.is_anchor && tpl.steps.some(x => x.isAnchor))) return null;
    tpl.steps.push({ position: r.position, phase: r.phase, title: r.title, minutes: r.estimate_minutes, productionOnly: r.production_only, isAnchor: r.is_anchor, perEpisode: r.per_episode });
  }
  for (const tpl of outTemplates) { if (!tpl.steps.length) return null; tpl.steps.sort((a, b) => a.position - b.position); }
  const outCategories: ContentCategory[] = [];
  for (const r of c) {
    if (!obj(r) || typeof r.key !== "string" || !KEY.test(r.key) || !text(r.label, 60) || typeof r.description !== "string" || r.description.length > 120
      || !(r.link_type === null || r.link_type === "program" || r.link_type === "show") || typeof r.link_required !== "boolean" || !int(r.sort, -32768, 32767)) return null;
    outCategories.push({ key: r.key, label: r.label, description: r.description, linkType: r.link_type as ContentCategory["linkType"], linkRequired: r.link_required, sort: r.sort });
  }
  if (new Set(outCategories.map(x => x.key)).size !== outCategories.length) return null;
  return { types: outTypes.sort(bySort), templates: outTemplates.sort(bySort), categories: outCategories.sort(bySort) };
}

export function decodeProjectProfiles(rows: unknown): Map<string, ProjectProfile> {
  const out = new Map<string, ProjectProfile>();
  if (!Array.isArray(rows) || rows.length > 2000) return out;
  for (const r of rows) {
    if (!obj(r) || !validWorkId(r.project_id) || typeof r.template_key !== "string" || !KEY.test(r.template_key) || typeof r.has_production !== "boolean"
      || !(r.anchor_date === null || (typeof r.anchor_date === "string" && DATE.test(r.anchor_date)))) return new Map();
    out.set(r.project_id, { projectId: r.project_id, templateKey: r.template_key, hasProduction: r.has_production, anchorDate: r.anchor_date as string | null });
  }
  return out;
}

export const TYPE_ICON: Record<string, string> = { show: "🎤", content: "🎬", program: "📺", client: "🤝" };

/** Form defaults for a program (รายการ) come from the template row (0037 settings_defaults). */
export type ProgramDefaults = { episode_minutes: number; episodes_per_shoot: number; call_time: string; makeup_minutes: number; secret_characters: boolean };
export function programDefaults(tpl: ProjectTemplate | null | undefined): ProgramDefaults | null {
  const d = tpl?.key === "program" ? tpl.settingsDefaults : null;
  if (!d || typeof d.episode_minutes !== "number" || typeof d.episodes_per_shoot !== "number" || typeof d.call_time !== "string" || typeof d.makeup_minutes !== "number") return null;
  return { episode_minutes: d.episode_minutes, episodes_per_shoot: d.episodes_per_shoot, call_time: d.call_time, makeup_minutes: d.makeup_minutes, secret_characters: d.secret_characters === true };
}

/** Which free-text / number fields each template asks for (all optional). */
export const TEMPLATE_FIELDS: Record<string, { key: string; label: string; kind: "text" | "number" }[]> = {
  show: [{ key: "venue", label: "สถานที่", kind: "text" }, { key: "artist", label: "ศิลปิน", kind: "text" }, { key: "ticket_target", label: "เป้าขายบัตร (ใบ)", kind: "number" }],
  content_posts: [],
  program: [{ key: "host", label: "พิธีกร", kind: "text" }],
  client_hire: [{ key: "customer", label: "ลูกค้า", kind: "text" }, { key: "venue", label: "สถานที่", kind: "text" }, { key: "artist", label: "ศิลปิน", kind: "text" }],
  client_concept: [{ key: "customer", label: "ลูกค้า", kind: "text" }, { key: "venue", label: "สถานที่", kind: "text" }, { key: "brief", label: "บรีฟจากลูกค้า", kind: "text" }],
  client_sponsor: [{ key: "brand", label: "แบรนด์", kind: "text" }, { key: "deliverables", label: "สิ่งที่ต้องส่งมอบ", kind: "text" }],
};

export type TypedProjectDraft = {
  name: string; template: string; hasProduction: boolean; anchorDate: string;
  categories: string[]; settings: Record<string, string | number | boolean>;
};
export type TypedProjectArgs = {
  p_name: string; p_template: string; p_has_production: boolean; p_anchor: string | null;
  p_categories: string[] | null; p_settings: Record<string, string | number | boolean>;
};

const SETTING_RULES: Record<string, (v: unknown) => boolean> = {
  venue: v => typeof v === "string" && v.length <= 160, artist: v => typeof v === "string" && v.length <= 160,
  customer: v => typeof v === "string" && v.length <= 160, brand: v => typeof v === "string" && v.length <= 160,
  brief: v => typeof v === "string" && v.length <= 160, host: v => typeof v === "string" && v.length <= 160,
  deliverables: v => typeof v === "string" && v.length <= 160,
  ticket_target: v => int(v, 0, 100000), episode_minutes: v => int(v, 5, 240), episodes_per_shoot: v => int(v, 1, 12),
  makeup_minutes: v => int(v, 0, 480), call_time: v => typeof v === "string" && TIME.test(v), secret_characters: v => typeof v === "boolean",
};
const PROGRAM_ONLY = new Set(["episode_minutes", "episodes_per_shoot", "makeup_minutes", "call_time", "secret_characters"]);
const PROGRAM_REQUIRED = ["episode_minutes", "episodes_per_shoot", "call_time", "makeup_minutes"];
const hasControl = (s: string) => Array.from(s).some(c => { const n = c.charCodeAt(0); return n <= 31 || (n >= 127 && n <= 159); });

/** Template defaults get the same checks as the form; a program needs the 4 shoot-plan values. */
function decodeSettingsDefaults(template: string, raw: unknown): Record<string, SettingValue> | null {
  if (!obj(raw)) return null;
  const out: Record<string, SettingValue> = {};
  for (const [k, v] of Object.entries(raw)) {
    const rule = SETTING_RULES[k];
    if (!rule || (PROGRAM_ONLY.has(k) && template !== "program") || !rule(v) || (typeof v === "string" && (!v.trim() || hasControl(v)))) return null;
    out[k] = v as SettingValue;
  }
  if (template === "program" && PROGRAM_REQUIRED.some(k => !(k in out))) return null;
  return out;
}

function validDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= "2020-01-01" && s <= "2100-12-31";
}

/** Same checks as work_create_typed_project, so the owner sees the reason before sending. */
export function buildTypedProjectArgs(raw: unknown, catalog: ProjectTypeCatalog): { ok: true; args: TypedProjectArgs } | { ok: false; message: string } {
  if (!obj(raw)) return { ok: false, message: "ข้อมูลโปรเจกต์ไม่ถูกต้อง" };
  const name = normalizeWorkProjectName(raw.name);
  if (!name) return { ok: false, message: "ใส่ชื่อโปรเจกต์ก่อน" };
  const tpl = catalog.templates.find(t => t.key === raw.template);
  if (!tpl) return { ok: false, message: "เลือกประเภทโปรเจกต์ก่อน" };
  if (typeof raw.hasProduction !== "boolean") return { ok: false, message: "ข้อมูลโปรเจกต์ไม่ถูกต้อง" };
  const anchorRaw = typeof raw.anchorDate === "string" ? raw.anchorDate.trim() : "";
  if (anchorRaw && (!tpl.anchorLabel || !validDate(anchorRaw))) return { ok: false, message: "วันที่ไม่ถูกต้อง" };
  const categories = Array.isArray(raw.categories) ? [...new Set(raw.categories)] : [];
  if (categories.some(c => typeof c !== "string")) return { ok: false, message: "หมวดคอนเทนต์ไม่ถูกต้อง" };
  const content = tpl.typeKey === "content";
  if (content && (!categories.length || categories.some(c => !catalog.categories.some(k => k.key === c)))) return { ok: false, message: "เลือกหมวดคอนเทนต์อย่างน้อย 1 หมวด" };
  if (!content && categories.length) return { ok: false, message: "หมวดคอนเทนต์ใช้กับโปรเจกต์คอนเทนต์เท่านั้น" };
  const settings: Record<string, string | number | boolean> = {};
  const source = obj(raw.settings) ? raw.settings : {};
  for (const [k, v] of Object.entries(source)) {
    const rule = SETTING_RULES[k];
    if (!rule || (PROGRAM_ONLY.has(k) && tpl.key !== "program")) return { ok: false, message: "ข้อมูลโปรเจกต์ไม่ถูกต้อง" };
    const value = typeof v === "string" ? v.trim() : v;
    if (!rule(value) || (typeof value === "string" && hasControl(value))) return { ok: false, message: "ค่าที่กรอกไม่อยู่ในช่วงที่รับได้" };
    if (value !== "") settings[k] = value as string | number | boolean;
  }
  return { ok: true, args: { p_name: name, p_template: tpl.key, p_has_production: raw.hasProduction, p_anchor: anchorRaw || null,
    p_categories: content ? (categories as string[]).sort() : null, p_settings: settings } };
}

/** The starter tasks the database will create, for the preview list (mirrors the RPC loop). */
export function starterTasks(tpl: ProjectTemplate, hasProduction: boolean, episodes: number): { phase: string; title: string }[] {
  const n = Number.isInteger(episodes) && episodes >= 1 && episodes <= 12 ? episodes : 1;
  const out: { phase: string; title: string }[] = [];
  for (const s of tpl.steps) {
    if (s.productionOnly && !hasProduction) continue;
    if (s.perEpisode && tpl.key === "program") for (let i = 1; i <= n; i++) out.push({ phase: s.phase, title: s.title + " EP" + i });
    else out.push({ phase: s.phase, title: s.title });
  }
  return out;
}

/** Shoot-day plan shown under the program fields: one makeup team, next guest prepares while one shoots. */
export function programShootPlan(callTime: string, makeupMinutes: number, episodes: number, episodeMinutes: number): { start: string; end: string; minutes: number } | null {
  if (!TIME.test(callTime) || !int(makeupMinutes, 0, 480) || !int(episodes, 1, 12) || !int(episodeMinutes, 5, 240)) return null;
  const minutes = Math.max(1, makeupMinutes + episodes * episodeMinutes);
  const [h, m] = callTime.split(":").map(Number);
  const endTotal = h * 60 + m + minutes;
  const end = String(Math.floor(endTotal / 60) % 24).padStart(2, "0") + ":" + String(endTotal % 60).padStart(2, "0");
  return { start: callTime, end: endTotal >= 24 * 60 ? end + " (+1 วัน)" : end, minutes };
}
