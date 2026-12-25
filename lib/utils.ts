import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// เวลา/วันที่ตามเขตเวลาไทย — server (Vercel) รันเป็น UTC ต้องแปลงก่อนใช้
export function todayBangkok(): string {
  // en-CA → รูปแบบ YYYY-MM-DD
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });
}
export function hourBangkok(): number {
  return Number(
    new Date().toLocaleString("en-US", {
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
  const s = new Date(start);
  if (isNaN(s.getTime())) return null;
  const now = new Date();
  let months = (now.getFullYear() - s.getFullYear()) * 12 + (now.getMonth() - s.getMonth());
  if (now.getDate() < s.getDate()) months -= 1;
  if (months < 0) months = 0;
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
