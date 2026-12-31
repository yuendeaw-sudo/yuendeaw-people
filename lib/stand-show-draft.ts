/**
 * Work → STANd (standnextstage.com): send a show's page content as a draft Special.
 * Work prepares title, performer, round, venue, poster and caption only. Ticket
 * prices, sales windows and publishing stay in STANd /admin/specials (real money).
 * Pure functions only (no imports), so the route, the form and tests share them.
 */
export const STAND_SPECIALS_ENDPOINT = "https://www.standnextstage.com/api/integrations/yuendeaw-work/specials";
export const STAND_ADMIN_SPECIALS_URL = "https://www.standnextstage.com/admin/specials";
// STANd and Vercel both cap the request body; 4 MB leaves room for the text fields.
export const STAND_POSTER_MAX_BYTES = 4 * 1024 * 1024;
export const STAND_POSTER_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type StandShowFields = {
  showTitle: string; comedianName: string; date: string; time: string;
  runtimeMinutes: number; capacity: number; venueLabel: string; teaser: string; description: string;
};
type PosterLike = { type: string; size: number };
export type StandShowParse = { ok: true; fields: StandShowFields; startsAt: string } | { ok: false; message: string };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim() : "").slice(0, max);
function whole(v: unknown, fallback: number, min: number, max: number) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return fallback;
  const n = Number(s);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
}

/** Bangkok wall time with an explicit offset, so STANd stores the exact instant. */
export function bangkokStartsAt(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const iso = `${date}T${time}:00+07:00`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // Reject rolled-over dates such as 2027-02-30.
  const back = new Date(d.getTime() + 7 * 3_600_000).toISOString();
  return back.slice(0, 10) === date && back.slice(11, 16) === time ? iso : null;
}

/** Same limits as the STANd endpoint, checked first so people get a Thai message. */
export function parseStandShow(raw: Record<string, unknown>, poster: PosterLike | null, now = Date.now()): StandShowParse {
  const fields: StandShowFields = {
    showTitle: text(raw.showTitle, 180), comedianName: text(raw.comedianName, 120),
    date: text(raw.date, 10), time: text(raw.time, 5),
    runtimeMinutes: whole(raw.runtimeMinutes, 60, 10, 240), capacity: whole(raw.capacity, 30, 1, 5000),
    venueLabel: text(raw.venueLabel, 180), teaser: text(raw.teaser, 360), description: text(raw.description, 4000),
  };
  if (!fields.showTitle) return { ok: false, message: "ใส่ชื่อโชว์ก่อน" };
  if (/^https?:\/\//i.test(fields.showTitle)) return { ok: false, message: "ชื่อโชว์ต้องเป็นชื่อ ไม่ใช่ลิงก์" };
  if (!fields.comedianName) return { ok: false, message: "ใส่ชื่อศิลปินที่แสดงก่อน" };
  const startsAt = bangkokStartsAt(fields.date, fields.time);
  if (!startsAt) return { ok: false, message: "ใส่วันที่และเวลาเริ่มโชว์ให้ครบ" };
  const t = new Date(startsAt).getTime();
  if (t < now) return { ok: false, message: "วันเวลาโชว์ต้องอยู่ในอนาคต" };
  if (t > now + 730 * 86_400_000) return { ok: false, message: "วันโชว์ต้องไม่เกิน 2 ปีจากวันนี้" };
  if (Number.isNaN(fields.runtimeMinutes)) return { ok: false, message: "ความยาวโชว์ต้องเป็นจำนวนนาที 10–240" };
  if (Number.isNaN(fields.capacity)) return { ok: false, message: "จำนวนที่นั่งต้องเป็นตัวเลข 1–5000" };
  if (poster) {
    if (!STAND_POSTER_TYPES.includes(poster.type)) return { ok: false, message: "โปสเตอร์ต้องเป็น JPG, PNG หรือ WebP" };
    if (poster.size > STAND_POSTER_MAX_BYTES) return { ok: false, message: "โปสเตอร์ต้องไม่เกิน 4 MB" };
  }
  return { ok: true, fields, startsAt };
}

/** Exactly the field names the STANd endpoint accepts (it rejects unknown fields). */
export function standRequestFields(p: Extract<StandShowParse, { ok: true }>): [string, string][] {
  const f = p.fields;
  return [
    ["showTitle", f.showTitle], ["comedianName", f.comedianName], ["startsAt", p.startsAt],
    ["runtimeMinutes", String(f.runtimeMinutes)], ["capacity", String(f.capacity)],
    ["venueLabel", f.venueLabel], ["teaser", f.teaser], ["description", f.description],
  ];
}

export type StandSendResult = { ok: true; duplicate: boolean; adminUrl: string } | { ok: false; message: string };

/** Turns the STANd reply into what the form shows. Only the admin link is trusted from the reply. */
export function readStandReply(status: number, body: unknown): StandSendResult {
  const b = (body && typeof body === "object" ? body : {}) as { ok?: unknown; show?: { duplicate?: unknown }; error?: unknown };
  if ((status === 201 || status === 200) && b.ok === true)
    return { ok: true, duplicate: b.show?.duplicate === true, adminUrl: STAND_ADMIN_SPECIALS_URL };
  if (status === 401 || (status === 503 && b.error === "INTEGRATION_UNAVAILABLE"))
    return { ok: false, message: "STANd ยังไม่เปิดรับร่างจากระบบงาน (ตั้งค่ากุญแจยังไม่ครบ) แจ้งทีมเทคนิค" };
  if (status === 400 || status === 413) return { ok: false, message: "STANd ไม่รับข้อมูลนี้ ตรวจช่องที่กรอกและขนาดโปสเตอร์อีกครั้ง" };
  return { ok: false, message: "ส่งไป STANd ไม่สำเร็จ ลองใหม่อีกครั้ง ถ้ายังไม่ได้ แจ้งทีมเทคนิค" };
}
