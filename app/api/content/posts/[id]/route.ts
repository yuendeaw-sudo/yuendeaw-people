import { createAdminClient } from "@/lib/supabase/admin";
import { EDITABLE_STATUSES, STATUS_META, validateContentInput, type ContentStatus } from "@/lib/content";
import { POST_COLUMNS, isUuid, json, logContentEvent, resolveContentActor } from "@/lib/content-server";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

// GET — ชิ้นงาน + ประวัติ
export async function GET(req: Request, { params }: Ctx) {
  const who = await resolveContentActor(req);
  if ("error" in who) return who.error;
  if (!who.canView) return json({ error: "forbidden" }, 403);
  const { id } = await params;
  if (!isUuid(id)) return json({ error: "ไม่พบชิ้นงาน" }, 404);

  const admin = createAdminClient();
  const [{ data: post }, { data: events }] = await Promise.all([
    admin.from("content_posts").select(POST_COLUMNS).eq("id", id).maybeSingle(),
    admin.from("content_post_events")
      .select("id, action, from_status, to_status, actor_kind, actor_name, note, created_at")
      .eq("post_id", id).order("created_at", { ascending: false }).limit(100),
  ]);
  if (!post) return json({ error: "ไม่พบชิ้นงาน" }, 404);
  return json({ post, events: events ?? [] });
}

// PATCH — แก้เนื้อหา (ได้เฉพาะก่อนอนุมัติ)
export async function PATCH(req: Request, { params }: Ctx) {
  const who = await resolveContentActor(req);
  if ("error" in who) return who.error;
  const { actor } = who;
  if (actor.kind === "staff" && !actor.canEdit) return json({ error: "ไม่มีสิทธิ์แก้ไข" }, 403);
  const { id } = await params;
  if (!isUuid(id)) return json({ error: "ไม่พบชิ้นงาน" }, 404);

  const v = validateContentInput(await req.json().catch(() => null));
  if (!v.ok) return json({ error: v.error }, 400);

  const admin = createAdminClient();
  const { data: cur } = await admin.from("content_posts").select("status").eq("id", id).maybeSingle();
  if (!cur) return json({ error: "ไม่พบชิ้นงาน" }, 404);
  if (!EDITABLE_STATUSES.includes(cur.status as ContentStatus)) {
    return json({ error: `ชิ้นงานถูกล็อกแล้ว (${STATUS_META[cur.status as ContentStatus]?.label ?? cur.status}) — ให้ผู้ตรวจกด "ขอแก้" ก่อน` }, 409);
  }
  // เงื่อนไข status กันกรณีมีคนอนุมัติระหว่างที่กำลังแก้
  const { data, error } = await admin.from("content_posts")
    .update({ ...v.value, updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", cur.status).select(POST_COLUMNS).maybeSingle();
  if (error) return json({ error: error.message }, 500);
  if (!data) return json({ error: "สถานะเพิ่งเปลี่ยน กรุณาโหลดใหม่" }, 409);
  await logContentEvent(admin, actor, { postId: id, action: "edit", from: cur.status, to: cur.status });
  return json({ post: data });
}

// DELETE — ลบได้เฉพาะงานที่ยังไม่อนุมัติ และต้องเป็นพนักงานที่มีสิทธิ์ลบ
export async function DELETE(req: Request, { params }: Ctx) {
  const who = await resolveContentActor(req);
  if ("error" in who) return who.error;
  const { actor } = who;
  if (actor.kind !== "staff" || !actor.canDelete) return json({ error: "ไม่มีสิทธิ์ลบ" }, 403);
  const { id } = await params;
  if (!isUuid(id)) return json({ error: "ไม่พบชิ้นงาน" }, 404);

  const { data, error } = await createAdminClient().from("content_posts")
    .delete().eq("id", id).in("status", EDITABLE_STATUSES).select("id").maybeSingle();
  if (error) return json({ error: error.message }, 500);
  if (!data) return json({ error: "ลบไม่ได้: ไม่พบ หรือชิ้นงานอนุมัติไปแล้ว" }, 409);
  return json({ ok: true });
}
