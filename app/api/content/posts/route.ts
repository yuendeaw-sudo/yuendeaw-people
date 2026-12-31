import { createAdminClient } from "@/lib/supabase/admin";
import { CONTENT_STATUSES, isValidDate, validateContentInput } from "@/lib/content";
import { POST_COLUMNS, json, logContentEvent, resolveContentActor } from "@/lib/content-server";

export const runtime = "nodejs";

// GET /api/content/posts?from=YYYY-MM-DD&to=YYYY-MM-DD&status=in_review
export async function GET(req: Request) {
  const who = await resolveContentActor(req);
  if ("error" in who) return who.error;
  if (!who.canView) return json({ error: "forbidden" }, 403);

  const q = new URL(req.url).searchParams;
  const from = q.get("from"), to = q.get("to"), status = q.get("status");
  if ((from && !isValidDate(from)) || (to && !isValidDate(to))) return json({ error: "วันที่ไม่ถูกต้อง" }, 400);
  if (status && !(CONTENT_STATUSES as readonly string[]).includes(status)) return json({ error: "สถานะไม่ถูกต้อง" }, 400);

  let query = createAdminClient().from("content_posts").select(POST_COLUMNS)
    .order("post_date").order("post_time").limit(500);
  if (from) query = query.gte("post_date", from);
  if (to) query = query.lte("post_date", to);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) return json({ error: error.message }, 500);
  return json({ posts: data ?? [] });
}

// POST /api/content/posts — สร้างชิ้นงานใหม่ (ร่าง) · ใส่ submit:true เพื่อส่งตรวจทันที
export async function POST(req: Request) {
  const who = await resolveContentActor(req);
  if ("error" in who) return who.error;
  const { actor } = who;
  if (actor.kind === "staff" && !actor.canCreate) return json({ error: "ไม่มีสิทธิ์สร้างชิ้นงาน" }, 403);

  const body = await req.json().catch(() => null);
  const v = validateContentInput(body);
  if (!v.ok) return json({ error: v.error }, 400);
  const submit = body?.submit === true;
  const now = new Date().toISOString();

  const admin = createAdminClient();
  const { data, error } = await admin.from("content_posts").insert({
    ...v.value,
    status: submit ? "in_review" : "draft",
    submitted_at: submit ? now : null,
    created_by: actor.kind === "staff" ? actor.userId : null,
    created_by_name: actor.name,
  }).select(POST_COLUMNS).single();
  if (error || !data) return json({ error: error?.message ?? "บันทึกไม่สำเร็จ" }, 500);

  const id = (data as unknown as { id: string }).id;
  await logContentEvent(admin, actor, { postId: id, action: "create", to: "draft" });
  if (submit) await logContentEvent(admin, actor, { postId: id, action: "submit", from: "draft", to: "in_review" });
  return json({ post: data }, 201);
}
