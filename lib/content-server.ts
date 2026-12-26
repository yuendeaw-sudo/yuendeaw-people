import { timingSafeEqual } from "node:crypto";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ContentActor } from "@/lib/content";

/** คอลัมน์ที่ส่งออกจาก API (ไม่ส่ง uuid ของผู้ใช้ออกไป) */
export const POST_COLUMNS =
  "id, brand, title, caption, platforms, format, pillar, post_date, post_time, media, notes, status, created_by_name, submitted_at, review_note, approved_by_name, approved_at, scheduled_at, scheduled_by, metricool_ref, published_at, post_urls, created_at, updated_at";

function sameToken(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * ระบุผู้เรียก API:
 *  - AI agent (WINDY / BROOK / THUNDER ...) → Authorization: Bearer <CONTENT_AGENT_TOKEN> + X-Agent-Name
 *  - พนักงาน → เซสชันล็อกอินปกติ + สิทธิ์โมดูล content
 * agent ไม่มีสิทธิ์อนุมัติ (ดู actorMay ใน lib/content.ts)
 */
export async function resolveContentActor(
  req: Request
): Promise<{ actor: ContentActor; canView: boolean } | { error: Response }> {
  const auth = req.headers.get("authorization");
  if (auth) {
    const expected = process.env.CONTENT_AGENT_TOKEN;
    if (!expected || expected.length < 24) {
      return { error: Response.json({ error: "agent access not configured" }, { status: 503 }) };
    }
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!bearer || !sameToken(bearer, expected)) {
      return { error: Response.json({ error: "unauthorized" }, { status: 401 }) };
    }
    const raw = (req.headers.get("x-agent-name") ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 40);
    return { actor: { kind: "agent", name: raw || "AI agent" }, canView: true };
  }
  const ctx = await getAccessContext();
  if (!ctx) return { error: Response.json({ error: "unauthorized" }, { status: 401 }) };
  if (!ctx.isOwner && !ctx.employeeId) return { error: Response.json({ error: "forbidden" }, { status: 403 }) };
  return {
    actor: {
      kind: "staff",
      userId: ctx.userId,
      name: ctx.fullName || ctx.email,
      canCreate: can(ctx, "content", "create"),
      canEdit: can(ctx, "content", "edit"),
      canApprove: can(ctx, "content", "approve"),
      canDelete: can(ctx, "content", "delete"),
    },
    canView: can(ctx, "content", "view"),
  };
}

export async function logContentEvent(
  admin: ReturnType<typeof createAdminClient>,
  actor: ContentActor,
  e: { postId: string; action: string; from?: string | null; to?: string | null; note?: string | null }
) {
  await admin.from("content_post_events").insert({
    post_id: e.postId,
    action: e.action,
    from_status: e.from ?? null,
    to_status: e.to ?? null,
    actor_kind: actor.kind,
    actor_user_id: actor.kind === "staff" ? actor.userId : null,
    actor_name: actor.name,
    note: e.note ?? null,
  });
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
