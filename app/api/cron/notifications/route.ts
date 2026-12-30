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

// PPL-106: ผลการส่งอีเมลของรอบนี้ เก็บแยกต่อรอบ (Fluid compute อาจรันหลายรอบพร้อมกันในเครื่องเดียว)
// เก็บแค่ตัวเลข รหัสสถานะ HTTP และประเภท error ของ Resend ไม่เก็บผู้รับ หัวเรื่อง เนื้อหา ข้อความ error หรือคีย์
type MailStats = { sent: number; failed: number; skipped: number; status: Record<string, number>; types: Record<string, number> };
// PPL-108: ตัวนับไม่มี prototype → ชื่ออย่าง constructor / __proto__ นับเป็นตัวเลขปกติ ไม่ชนคุณสมบัติในตัวของ object
const counter = () => Object.create(null) as Record<string, number>;
const newMailStats = (): MailStats => ({ sent: 0, failed: 0, skipped: 0, status: counter(), types: counter() });
const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
const httpCode = (n: number) => (Number.isInteger(n) && n >= 100 && n <= 599 ? String(n) : "other");
// ประเภท error ของ Resend เช่น validation_error · อะไรที่ไม่ใช่ a-z/_ (อาจมีอีเมลหรือข้อความ) กลายเป็น "other"
const errorType = (v: unknown) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : "other");

// optional email digest via Resend (no-op unless configured) · ส่งครั้งเดียวต่อฉบับเหมือนเดิม ไม่ retry
async function sendEmail(to: string, subject: string, html: string, stats: MailStats) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from) {
    stats.skipped++;
    return;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html }),
    });
    if (res.ok) {
      stats.sent++;
      return;
    }
    stats.failed++;
    bump(stats.status, httpCode(res.status));
    let name: unknown;
    try {
      name = ((await res.json()) as { name?: unknown } | null)?.name;
    } catch {
      /* body อ่านไม่ได้ → other */
    }
    bump(stats.types, errorType(name));
  } catch {
    /* best-effort: เครือข่ายล้ม ไม่ throw ออกไปเหมือนเดิม */
    stats.failed++;
    bump(stats.status, "network");
    bump(stats.types, "network_error");
  }
}

// PPL-81: เลือกเฉพาะ key ตัวเลขที่กำหนด ค่าที่ไม่ใช่ตัวเลขกลายเป็น 0 กัน field อื่นหลุดลง log
// PPL-91: มี ok (รอบนี้จบโดยไม่มี error) และถ้ารอบล้มก่อนได้ผล ตัวเลขที่ไม่รู้เป็น null
type Counts = { created?: unknown; scanned?: unknown; digests?: unknown };
function countSummary(r: Counts | null, ms: number, ok: boolean, mail: MailStats) {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const count = (v: unknown) => (r ? num(v) : null);
  return {
    ok,
    created: count(r?.created),
    scanned: count(r?.scanned),
    digests: count(r?.digests),
    // PPL-106: digests = ครั้งที่พยายามส่ง · sent = Resend ตอบ 2xx · failed = Resend ปฏิเสธหรือเครือข่ายล้ม · skipped = ไม่ได้ตั้ง RESEND_*
    digests_sent: mail.sent,
    digests_failed: mail.failed,
    digests_skipped: mail.skipped,
    fail_status: mail.status,
    fail_types: mail.types,
    ms: Math.max(0, Math.round(num(ms))),
  };
}

export async function GET(req: Request) {
  if (!(await authorize(req))) return new Response("forbidden", { status: 403 });

  // DATA-04: ตรรกะทั้งหมดอยู่ใน lib/reminders.ts (กันซ้ำรายรายการ + รอบครบกำหนด, ทดลองงานเลยกำหนดเตือนซ้ำ)
  const startedAt = Date.now();
  let result: Awaited<ReturnType<typeof runDailyReminders>> | null = null;
  const mail = newMailStats();
  try {
    result = await runDailyReminders({
      admin: createAdminClient(),
      today: new Date(),
      send: (to, subject, html) => sendEmail(to, subject, html, mail),
    });
  } finally {
    // PPL-81: log 1 บรรทัดต่อรอบ มีแค่ตัวเลข ไม่มีชื่อ อีเมล id หรือข้อความแจ้งเตือน (error ยัง log ใน lib/reminders.ts เหมือนเดิม)
    // PPL-91: อยู่ใน finally จึงพิมพ์ทุกรอบ แม้รอบนี้ throw · ไม่ catch error จึงหลุดออกไปให้ Vercel บันทึกและตอบ 500 เหมือนเดิม
    const ok = result !== null && !("error" in result && result.error);
    console.info("[reminders] summary", JSON.stringify(countSummary(result, Date.now() - startedAt, ok, mail)));
    // PPL-106: มีฉบับที่ส่งไม่ออก → เพิ่มบรรทัดระดับ warning ให้กรองใน Vercel ได้ · มีแค่จำนวน รหัส HTTP และประเภท error
    if (mail.failed > 0) {
      console.warn("[reminders-email] send failed", JSON.stringify({ failed: mail.failed, fail_status: mail.status, fail_types: mail.types }));
    }
  }
  if ("error" in result && result.error) return Response.json(result, { status: 500 });
  return Response.json(result);
}
