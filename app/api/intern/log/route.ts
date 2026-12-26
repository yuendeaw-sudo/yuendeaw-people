import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayBangkok } from "@/lib/utils";
import { TODAY_LOG_EXISTS } from "@/lib/intern-logs";

export const runtime = "nodejs";

// น้องฝึกเขียนบันทึกประจำวัน (1 วัน/1 บันทึก) — เขียน/แก้ของตัวเองได้
export async function POST(req: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return new Response("unauthorized", { status: 401 });

  const body = await req.json().catch(() => ({}));
  const content = String(body.content || "").trim();
  if (!content) return new Response("กรุณาเขียนบันทึก", { status: 400 });

  const canManageOthers = ctx.isOwner || can(ctx, "people", "edit");
  const internId = canManageOthers && body.intern_id ? String(body.intern_id) : ctx.employeeId;
  if (!internId) return new Response("no employee", { status: 400 });

  const logDate = String(body.log_date || todayBangkok());

  // SNOW PPL-48: หน้าเว็บบอกว่าเห็นบันทึกของวันนั้นหรือไม่ (seen_existing)
  // - เห็นแล้ว → แก้ของเดิม (upsert เหมือนเดิม)
  // - ไม่เห็น/ไม่ส่งมา → เพิ่มใหม่เท่านั้น ถ้าในฐานมีแล้ว unique (intern_id, log_date) ปฏิเสธ → 409 ไม่ทับ
  //   (เช็กกับเขียนเป็นคำสั่งเดียว จึงไม่มีช่องว่างระหว่างสองแท็บ) · ไม่เปลี่ยนสิทธิ์/RLS ไม่มี migration
  const seenExisting = body.seen_existing === true;
  const row = { intern_id: internId, log_date: logDate, content };
  const admin = createAdminClient();
  const table = admin.from("intern_logs");
  const { data, error } = await (seenExisting ? table.upsert(row, { onConflict: "intern_id,log_date" }) : table.insert(row))
    .select("id, log_date, content, created_at")
    .single();
  if (error?.code === "23505") return new Response(TODAY_LOG_EXISTS, { status: 409 });
  if (error) return new Response(error.message, { status: 500 });

  return Response.json({ ok: true, log: data });
}
