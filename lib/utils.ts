import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// เวลา/วันที่ตามเขตเวลาไทย — server (Vercel) รันเป็น UTC ต้องแปลงก่อนใช้
// ทุกหน้าที่ต้องรู้ "วันนี้ / เดือนนี้ / ปีนี้" ใช้ฟังก์ชันชุดนี้ ห้ามใช้ new Date().toISOString().slice(...) หรือ getFullYear()
// (ช่วง 00:00–07:00 น. เวลาไทย ค่าแบบ UTC ยังเป็นเมื่อวาน) — DATA-09
export function todayBangkok(now: Date = new Date()): string {
  // en-CA → รูปแบบ YYYY-MM-DD
  return now.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
}
/** ปี/เดือน (1–12) ตามเวลาไทย */
export function bangkokYearMonth(now: Date = new Date()): { year: number; month: number } {
  const t = todayBangkok(now);
  return { year: Number(t.slice(0, 4)), month: Number(t.slice(5, 7)) };
}
/** YYYY-MM-DD บวก n วัน (นับตามปฏิทิน ไม่ขึ้นกับเขตเวลาเครื่อง) */
export function addDaysYmd(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** จำนวนเดือนเต็มจากวันเริ่ม (YYYY-MM-DD) ถึง today (YYYY-MM-DD) — ไม่ติดลบ */
export function fullMonthsBetween(start: string, today: string): number {
  const [sy, sm, sd] = start.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  let months = (ty - sy) * 12 + (tm - sm);
  if (td < sd) months -= 1;
  return Math.max(0, months);
}
export function hourBangkok(now: Date = new Date()): number {
  return Number(
    now.toLocaleString("en-US", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      hour12: false,
      hourCycle: "h23",
    })
  );
}

export function formatTHB(n: number | null | undefined) {
  if (n == null) return "—";
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    maximumFractionDigits: 0,
  }).format(n);
}

/**
 * Normalize a date's year to ค.ศ. (Gregorian). If a user typed the year as
 * พ.ศ. (Buddhist, ~543 ahead — e.g. 2569), convert it to ค.ศ. (2026).
 * Leaves real Gregorian years (≤2200) untouched. Input/output: "YYYY-MM-DD".
 */
export function toCE(d: string | null | undefined): string {
  if (!d) return "";
  const m = /^(\d{3,4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return d;
  let year = parseInt(m[1], 10);
  if (year > 2200) year -= 543; // Buddhist era → Gregorian
  return `${String(year).padStart(4, "0")}-${m[2]}-${m[3]}`;
}

/** อายุงานนับจากวันเริ่มงาน → "2 ปี 3 เดือน" (หรือ null ถ้าไม่มีวันเริ่ม). */
export function tenureLabel(start?: string | null): string | null {
  if (!start) return null;
  if (!/^\d{4}-\d{2}-\d{2}/.test(start)) return null;
  const months = fullMonthsBetween(start, todayBangkok());
  const y = Math.floor(months / 12);
  const m = months % 12;
  return `${y > 0 ? `${y} ปี ` : ""}${m} เดือน`.trim();
}

/** Format a reward amount by its unit: บาท / percent / days. */
export function formatReward(amount: number | null | undefined, unit?: string | null) {
  if (amount == null) return "—";
  if (unit === "percent") return `${amount}%`;
  if (unit === "days") return `${amount} วัน`;
  return formatTHB(amount);
}

const TH_MONTHS = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

export function formatThaiDate(d: string | Date | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "—";
  return `${date.getDate()} ${TH_MONTHS[date.getMonth()]} ${date.getFullYear() + 543}`;
}

// PPL-05 D2: ชื่อไทยที่ขึ้นต้นด้วยสระหน้า (เ แ โ ใ ไ) หรือมีวรรณยุกต์ ต้องได้พยัญชนะตัวแรก
// เช่น "เอชอาร์" → "อ" (เดิมได้ "เ") · ภาษาอังกฤษใช้ตัวพิมพ์ใหญ่ของสองคำแรก
export function initials(name?: string | null) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts
    .map((p) => p.match(/[ก-ฮA-Za-z]/)?.[0])
    .filter((c): c is string => Boolean(c))
    .slice(0, 2)
    .map((c) => c.toUpperCase());
  if (letters.length) return letters.join("");
  return parts[0]?.[0] ?? "?";
}
