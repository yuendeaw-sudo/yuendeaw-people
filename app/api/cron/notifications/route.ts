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
// PPL-91: มี ok (รอบนี้จบโดยไม่มี error) และถ้ารอบล้มก่อนได้ผล ตัวเลขที่ไม่รู้เป็น null
type Counts = { created?: unknown; scanned?: unknown; digests?: unknown };
function countSummary(r: Counts | null, ms: number, ok: boolean) {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const count = (v: unknown) => (r ? num(v) : null);
  return { ok, created: count(r?.created), scanned: count(r?.scanned), digests: count(r?.digests), ms: Math.max(0, Math.round(num(ms))) };
}

export async function GET(req: Request) {
  if (!(await authorize(req))) return new Response("forbidden", { status: 403 });

  // DATA-04: ตรรกะทั้งหมดอยู่ใน lib/reminders.ts (กันซ้ำรายรายการ + รอบครบกำหนด, ทดลองงานเลยกำหนดเตือนซ้ำ)
  const startedAt = Date.now();
  let result: Awaited<ReturnType<typeof runDailyReminders>> | null = null;
  try {
    result = await runDailyReminders({ admin: createAdminClient(), today: new Date(), send: sendEmail });
  } finally {
    // PPL-81: log 1 บรรทัดต่อรอบ มีแค่ตัวเลข ไม่มีชื่อ อีเมล id หรือข้อความแจ้งเตือน (error ยัง log ใน lib/reminders.ts เหมือนเดิม)
    // PPL-91: อยู่ใน finally จึงพิมพ์ทุกรอบ แม้รอบนี้ throw · ไม่ catch error จึงหลุดออกไปให้ Vercel บันทึกและตอบ 500 เหมือนเดิม
    const ok = result !== null && !("error" in result && result.error);
    console.info("[reminders] summary", JSON.stringify(countSummary(result, Date.now() - startedAt, ok)));
  }
  if ("error" in result && result.error) return Response.json(result, { status: 500 });
  return Response.json(result);
}
