import "server-only";
// WORK-TYPES-1 server boundary. Reads go through RLS (select only); the typed create goes
// through the owner-only RPC work_create_typed_project. Before 0036 runs on a database every
// loader returns null / empty, and the pages keep the old name-only create form. The catalog
// also needs 0037 (settings_defaults): without it the form falls back to name-only as well.
import { createClient } from "@/lib/supabase/server";
import { workEnabled } from "./work-preview-gate";
import { validWorkId, type CreateProjectResult } from "./work-owner-roles";
import { buildTypedProjectArgs, decodeProjectProfiles, decodeProjectTypeCatalog, type ProjectProfile, type ProjectTypeCatalog } from "./work-project-types";

async function createWorkClient() {
  if (!workEnabled(process.env)) throw new Error("Work preview disabled");
  return createClient();
}
type Client = Awaited<ReturnType<typeof createWorkClient>>;
async function verifiedActor(supabase: Client, expectedActor: string): Promise<boolean> {
  const auth = await supabase.auth.getUser();
  if (auth.error || !auth.data.user) return false;
  const actor = await supabase.rpc("work_actor");
  return !actor.error && actor.data === expectedActor;
}
async function readCatalog(supabase: Client): Promise<ProjectTypeCatalog | null> {
  const [types, templates, steps, categories] = await Promise.all([
    supabase.from("work_project_types").select("key,label,color,sort"),
    supabase.from("work_project_templates").select("key,type_key,label,description,has_production_default,anchor_label,sort,settings_defaults"),
    supabase.from("work_template_steps").select("template_key,position,phase,title,estimate_minutes,production_only,is_anchor,per_episode"),
    supabase.from("work_content_categories").select("key,label,description,link_type,link_required,sort"),
  ]);
  if (types.error || templates.error || steps.error || categories.error) return null;
  return decodeProjectTypeCatalog(types.data, templates.data, steps.data, categories.data);
}

export async function loadSessionProjectTypeCatalog(expectedActor: string): Promise<ProjectTypeCatalog | null> {
  try {
    if (!validWorkId(expectedActor)) return null;
    const supabase = await createWorkClient();
    if (!await verifiedActor(supabase, expectedActor)) return null;
    return await readCatalog(supabase);
  } catch { return null; }
}

/** Profiles of the projects this session can read (RLS scopes the rows). Missing table → empty. */
export async function loadSessionProjectProfiles(expectedActor: string): Promise<{ profiles: Map<string, ProjectProfile>; catalog: ProjectTypeCatalog | null }> {
  const none = { profiles: new Map<string, ProjectProfile>(), catalog: null };
  try {
    if (!validWorkId(expectedActor)) return none;
    const supabase = await createWorkClient();
    if (!await verifiedActor(supabase, expectedActor)) return none;
    const rows = await supabase.from("work_project_profiles").select("project_id,template_key,has_production,anchor_date").limit(2000);
    if (rows.error) return none;
    const profiles = decodeProjectProfiles(rows.data);
    return { profiles, catalog: profiles.size ? await readCatalog(supabase) : null };
  } catch { return none; }
}

export async function createSessionTypedProject(expectedActor: string, raw: unknown, requestId: unknown): Promise<CreateProjectResult> {
  const denied = { ok: false, message: "ไม่สามารถยืนยันการสร้างโปรเจกต์ได้ กรุณาลองอีกครั้ง", projectId: null };
  try {
    if (!validWorkId(requestId) || !validWorkId(expectedActor)) return denied;
    const supabase = await createWorkClient();
    if (!await verifiedActor(supabase, expectedActor)) return denied;
    const owner = await supabase.rpc("work_can_manage", { p_project: null });
    if (owner.error || owner.data !== true) return denied;
    const catalog = await readCatalog(supabase);
    if (!catalog) return denied;
    const built = buildTypedProjectArgs(raw, catalog);
    if (!built.ok) return { ok: false, message: built.message, projectId: null };
    const result = await supabase.rpc("work_create_typed_project", { p_request: requestId, ...built.args });
    if (result.error || result.data !== requestId) return denied;
    const profile = await supabase.from("work_project_profiles").select("project_id,template_key").eq("project_id", requestId).maybeSingle();
    if (profile.error || profile.data?.project_id !== requestId || profile.data?.template_key !== built.args.p_template) return denied;
    return { ok: true, message: "สร้างโปรเจกต์และงานตั้งต้นสำเร็จ", projectId: requestId };
  } catch { return denied; }
}
