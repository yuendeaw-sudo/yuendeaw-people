import { createAdminClient } from "@/lib/supabase/admin";
import { publishAtIso } from "@/lib/content";
import { json, resolveContentActor } from "@/lib/content-server";

export const runtime = "nodejs";

// คิวส่งต่อขึ้นโพสต์ — เฉพาะชิ้นงานที่ "อนุมัติแล้วและยังไม่ได้ตั้งเวลา"
//   GET /api/content/queue
//   Authorization: Bearer <CONTENT_AGENT_TOKEN>   X-Agent-Name: THUNDER
// ผู้โพสต์นำแต่ละรายการไปตั้งเวลาใน Metricool แล้วเรียก
//   POST /api/content/posts/:id/action { action: "mark_scheduled", metricool_ref }
export async function GET(req: Request) {
  const who = await resolveContentActor(req);
  if ("error" in who) return who.error;
  if (!who.canView) return json({ error: "forbidden" }, 403);

  const { data, error } = await createAdminClient().from("content_posts")
    .select("id, brand, title, caption, platforms, format, post_date, post_time, media, approved_by_name, approved_at")
    .eq("status", "approved").order("post_date").order("post_time").limit(200);
  if (error) return json({ error: error.message }, 500);

  return json({
    timezone: "Asia/Bangkok",
    count: data?.length ?? 0,
    posts: (data ?? []).map((p) => ({ ...p, publish_at: publishAtIso(p.post_date, p.post_time) })),
  });
}
