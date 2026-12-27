import { getAccessContext } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { runDailyReminders } from "@/lib/reminders";

export const runtime = "nodejs";

async function authorize(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const url = new URL(req.url);
    const bearer = req.headers.get("authorization")?.replace("Bearer ", "");
    return url.searchParams.get("secret") === secret || bearer === secret;
  }
  // no secret configured → allow an authenticated owner to trigger manually
  const ctx = await getAccessContext();
  return !!ctx?.isOwner;
}

// optional email digest via Resend (no-op unless configured)
async function sendEmail(to: string, subject: string, html: string) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html }),
    });
  } catch {
    /* best-effort */
  }
}

// PPL-81: เลือกเฉพาะ key ตัวเลขที่กำหนด ค่าที่ไม่ใช่ตัวเลขกลายเป็น 0 กัน field อื่นหลุดลง log
function countSummary(r: { created?: unknown; scanned?: unknown; digests?: unknown }, ms: number) {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return { created: num(r.created), scanned: num(r.scanned), digests: num(r.digests), ms: Math.max(0, Math.round(num(ms))) };
}

export async function GET(req: Request) {
  if (!(await authorize(req))) return new Response("forbidden", { status: 403 });

  // DATA-04: ตรรกะทั้งหมดอยู่ใน lib/reminders.ts (กันซ้ำรายรายการ + รอบครบกำหนด, ทดลองงานเลยกำหนดเตือนซ้ำ)
  const startedAt = Date.now();
  const result = await runDailyReminders({ admin: createAdminClient(), today: new Date(), send: sendEmail });
  // PPL-81: log 1 บรรทัดต่อรอบ มีแค่ตัวเลข ไม่มีชื่อ อีเมล id หรือข้อความแจ้งเตือน (error ยัง log ใน lib/reminders.ts เหมือนเดิม)
  console.info("[reminders] summary", JSON.stringify(countSummary(result, Date.now() - startedAt)));
  if ("error" in result && result.error) return Response.json(result, { status: 500 });
  return Response.json(result);
}
