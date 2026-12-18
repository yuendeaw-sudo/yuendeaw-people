import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAction, type ContentAction } from "@/lib/content";
import { POST_COLUMNS, isUuid, json, logContentEvent, resolveContentActor } from "@/lib/content-server";

export const runtime = "nodejs";

// POST /api/content/posts/:id/action
//   { action: submit | approve | request_changes | mark_scheduled | mark_published,
//     note?, metricool_ref?, post_urls?: string[] }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const who = await resolveContentActor(req);
  if ("error" in who) return who.error;
  const { actor } = who;
  const { id } = await params;
  if (!isUuid(id)) return json({ error: "ไม่พบชิ้นงาน" }, 404);

  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : "";

  const admin = createAdminClient();
  const { data: cur } = await admin.from("content_posts").select("status").eq("id", id).maybeSingle();
  if (!cur) return json({ error: "ไม่พบชิ้นงาน" }, 404);

  const r = resolveAction(cur.status, action, actor, note);
  if (!r.ok) return json({ error: r.error }, r.code);

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: r.to, updated_at: now };
  switch (action as ContentAction) {
    case "submit":
      patch.submitted_at = now;
      break;
    case "approve":
      // resolveAction รับรองแล้วว่าเป็นพนักงานที่มีสิทธิ์อนุมัติ
      patch.approved_by = actor.kind === "staff" ? actor.userId : null;
      patch.approved_by_name = actor.name;
      patch.approved_at = now;
      patch.review_note = note || null;
      break;
    case "request_changes":
      patch.review_note = note;
      patch.approved_by = null;
      patch.approved_by_name = null;
      patch.approved_at = null;
      patch.scheduled_at = null;
      patch.scheduled_by = null;
      patch.metricool_ref = null;
      break;
    case "mark_scheduled":
      patch.scheduled_at = now;
      patch.scheduled_by = actor.name;
      patch.metricool_ref = typeof body?.metricool_ref === "string" ? body.metricool_ref.trim().slice(0, 500) || null : null;
      break;
    case "mark_published": {
      patch.published_at = now;
      const urls = Array.isArray(body?.post_urls) ? body.post_urls : [];
      const clean = urls.filter((u: unknown): u is string => typeof u === "string" && /^https:\/\/\S+$/.test(u) && u.length <= 2000).slice(0, 10);
      if (clean.length) patch.post_urls = clean;
      break;
    }
  }

  // เงื่อนไข status เดิม = กันกดซ้อน/กดพร้อมกัน (เหลือผู้ชนะคนเดียว)
  const { data, error } = await admin.from("content_posts").update(patch)
    .eq("id", id).eq("status", cur.status).select(POST_COLUMNS).maybeSingle();
  if (error) return json({ error: error.message }, 500);
  if (!data) return json({ error: "สถานะเพิ่งเปลี่ยน กรุณาโหลดใหม่" }, 409);

  await logContentEvent(admin, actor, { postId: id, action, from: cur.status, to: r.to, note: note || null });
  return json({ post: data });
}
