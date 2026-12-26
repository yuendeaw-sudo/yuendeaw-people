// DATA-14 — โหลดบันทึกประจำวันของน้องฝึกแบบไม่ถูกตัดเงียบ
// เดิมแต่ละหน้าดึง intern_logs ทั้งหมดของน้อง (my-interns ดึงของทุกคนรวมกัน) เรียงใหม่→เก่า
// พอเกิน 1,000 แถว Supabase ตัดแถวเก่าทิ้งเงียบ ๆ → จำนวนบันทึกและวันจ่ายเบี้ยฝึกเพี้ยน
//
// stipendDays() ใช้วันที่ของ log เฉพาะช่วง max(stipendStart, LOG_REQUIRED_FROM)..today
// (ก่อน LOG_REQUIRED_FROM นับวันทำงานอัตโนมัติ ไม่ต้องดู log) จึงดึงแค่ช่วงนั้น แบบแบ่งหน้าให้ครบทุกแถว
// ส่วนรายการที่แสดงผลดึงแค่ N รายการล่าสุด และยอดรวมใช้ count แยก

import { LOG_REQUIRED_FROM } from "@/lib/intern";
import { fetchAllRows } from "@/lib/long-lists";

export type InternLog = { log_date: string; content: string };

export type InternLogSummary = {
  /** N บันทึกล่าสุด (ใหม่→เก่า) สำหรับแสดงผล */
  recent: InternLog[];
  /** จำนวนบันทึกทั้งหมดของน้อง (count จากฐาน ไม่ใช่ความยาวของรายการ) */
  total: number;
  /** วันที่ของ log ในช่วงที่ใช้คำนวณเบี้ยฝึก — ส่งเข้า stipendDays() ได้เลย */
  countDates: string[];
  /** บันทึกของวันนี้ (ถ้ามี) */
  todayLog: InternLog | null;
  /** true ถ้าดึงวันที่สำหรับคำนวณไม่ครบ (เกินเพดานหน้า) */
  truncated: boolean;
  /** ข้อความผิดพลาดตอนดึงวันที่สำหรับคำนวณ (null = ดึงได้ครบ) */
  error: string | null;
  /** ข้อความเตือนสำหรับแสดงข้างตัวเลขเบี้ยฝึก เมื่อดึงไม่สำเร็จหรือไม่ครบ (null = ไม่ต้องเตือน) */
  warning: string | null;
  /** ข้อความผิดพลาดตอนดึงรายการล่าสุด / ยอดรวม (null = ดึงได้) · SNOW (ต่ำ) PPL-37 */
  listError: string | null;
  /** ข้อความเตือนสำหรับแสดงเหนือรายการบันทึก (null = ไม่ต้องเตือน) */
  listWarning: string | null;
  /** ข้อความผิดพลาดตอนดึงบันทึกของวันนี้ (null = ดึงได้) · RAINBOW I1 PPL-42 */
  todayError: string | null;
  /** ข้อความเตือนเหนือช่องเขียน: โหลดบันทึกวันนี้ไม่ได้ → อาจบันทึกทับของเดิม (null = ไม่ต้องเตือน) */
  todayWarning: string | null;
};

/** ข้อความเตือนเมื่อวันที่สำหรับคำนวณเบี้ยฝึกโหลดไม่สำเร็จหรือไม่ครบ */
export function logSummaryWarning(s: { error: string | null; truncated: boolean }): string | null {
  if (s.error) return "โหลดบันทึกสำหรับคำนวณเบี้ยฝึกไม่สำเร็จ ตัวเลขวันและเงินด้านบนอาจน้อยกว่าจริง ลองรีเฟรชหน้า";
  if (s.truncated) return "บันทึกสำหรับคำนวณเบี้ยฝึกมีมากเกินกว่าที่โหลดได้ ตัวเลขวันและเงินด้านบนอาจน้อยกว่าจริง แจ้งทีมระบบ";
  return null;
}

/** ข้อความเตือนเมื่อรายการบันทึกล่าสุดหรือยอดรวมโหลดไม่สำเร็จ (RAINBOW I4: ไม่พูดว่า "ด้านล่าง" เพราะรายการอาจไม่มีให้ดูเลย) */
export function logListWarning(listError: string | null): string | null {
  return listError ? "โหลดรายการบันทึกล่าสุดหรือจำนวนทั้งหมดไม่สำเร็จ รายการและตัวเลขอาจไม่ครบ ลองรีเฟรชหน้า" : null;
}

/**
 * RAINBOW I1: ถ้าโหลดบันทึกของวันนี้ไม่ได้ ช่องเขียนจะว่าง และการบันทึก (upsert ที่ app/api/intern/log/route.ts)
 * จะทับของเดิมที่เขียนไว้แล้ว → เตือนเหนือช่องเขียน และหน้าเขียนต้องปิดปุ่มบันทึกจนกว่าจะโหลดได้
 */
// RAINBOW I5 (PPL-50): ปุ่มถูกปิดทุกกรณี จึงไม่พูดว่า "ถ้าวันนี้เขียนไว้แล้ว"
export const TODAY_LOG_WARNING = "โหลดบันทึกของวันนี้ไม่สำเร็จ จึงยังบันทึกไม่ได้ เพื่อไม่ให้ทับของเดิม กดรีเฟรชหน้าแล้วลองใหม่";
/** SNOW PPL-48: ข้อความ 409 เมื่อหน้าเว็บไม่เห็นบันทึกของวันนั้น แต่ในฐานมีแล้ว (อีกแท็บ อีกเครื่อง หรือยิง API ตรง) */
export const TODAY_LOG_EXISTS =
  "วันนี้มีบันทึกอยู่แล้ว (อาจเขียนจากแท็บหรือเครื่องอื่น) ระบบจึงไม่บันทึกทับ คัดลอกข้อความที่พิมพ์ไว้ก่อน แล้วรีเฟรชหน้าเพื่อดูบันทึกล่าสุด";
export function logTodayWarning(todayError: string | null): string | null {
  return todayError ? TODAY_LOG_WARNING : null;
}

/** วันแรกที่ต้องมี log จึงนับเบี้ย = วันที่ช้ากว่าระหว่างวันเริ่มเบี้ยกับ LOG_REQUIRED_FROM; ยังไม่มีเบี้ย → null */
export function stipendLogFrom(stipendStart: string | null | undefined): string | null {
  if (!stipendStart) return null;
  return stipendStart > LOG_REQUIRED_FROM ? stipendStart : LOG_REQUIRED_FROM;
}

/**
 * โหลดสรุปบันทึกของน้องฝึก 1 คน
 * @param client Supabase client (admin หรือ client ของผู้ใช้ก็ได้ — สิทธิ์ตามที่ client นั้นมี ไม่เปลี่ยน)
 */
export async function loadInternLogSummary(
  client: any,
  internId: string,
  opts: { stipendStart: string | null | undefined; today: string; recent: number; pageSize?: number }
): Promise<InternLogSummary> {
  const from = stipendLogFrom(opts.stipendStart);
  const table = () => client.from("intern_logs");

  const [recentRes, countRes, todayRes, dates] = await Promise.all([
    table()
      .select("log_date, content")
      .eq("intern_id", internId)
      .order("log_date", { ascending: false })
      .limit(Math.max(0, opts.recent)),
    table().select("log_date", { count: "exact", head: true }).eq("intern_id", internId),
    table().select("log_date, content").eq("intern_id", internId).eq("log_date", opts.today).maybeSingle(),
    from && from <= opts.today
      ? fetchAllRows<{ log_date: string }>(
          (a, b) =>
            table()
              .select("log_date")
              .eq("intern_id", internId)
              .gte("log_date", from)
              .lte("log_date", opts.today)
              .order("log_date", { ascending: true })
              .range(a, b),
          { pageSize: opts.pageSize }
        )
      : Promise.resolve({ rows: [] as { log_date: string }[], truncated: false, error: null }),
  ]);

  const recent: InternLog[] = (recentRes?.data ?? []) as InternLog[];
  // เดิมเงียบ: ดึงรายการ/ยอดรวมไม่สำเร็จ → รายการว่างและยอด 0 เหมือน "ยังไม่มีบันทึก"
  const listError: string | null =
    recentRes?.error?.message ?? countRes?.error?.message ?? (recentRes?.error || countRes?.error ? "error" : null);
  // แยกจาก listError (RAINBOW I1): บันทึกวันนี้หายแปลว่าเสี่ยงบันทึกทับ ไม่ใช่แค่รายการไม่ครบ
  const todayError: string | null = todayRes?.error ? todayRes.error.message || "error" : null;
  return {
    recent,
    total: typeof countRes?.count === "number" ? countRes.count : recent.length,
    countDates: dates.rows.map((r) => r.log_date),
    todayLog: (todayRes?.data as InternLog | null) ?? null,
    truncated: dates.truncated,
    error: dates.error,
    warning: logSummaryWarning(dates),
    listError,
    listWarning: logListWarning(listError),
    todayError,
    todayWarning: logTodayWarning(todayError),
  };
}
