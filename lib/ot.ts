// OT (ทำงานล่วงเวลา) — เรตต่อครั้ง "owner กำหนดรายคน" จากหน้าโปรไฟล์พนักงาน (employees.ot_rate)
// ถ้า owner ยังไม่ตั้งเรตให้คนนั้น ใช้ค่าเริ่มต้นนี้ (ไม่โชว์ label นี้ให้พนักงาน)
export const DEFAULT_OT_RATE = 600;

// เรตจริงของพนักงาน = ot_rate ที่ owner ตั้ง, ถ้าไม่มีใช้ค่าเริ่มต้น
export function otRate(empOtRate?: number | null): number {
  const n = Number(empOtRate);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_OT_RATE;
}

export type OtType = {
  key: string;
  label: string; // ชื่อสั้นบนการ์ด/รายการ
  desc: string; // อธิบายเงื่อนไขที่ตกลงกัน
  icon: string;
};

export const OT_TYPES: OtType[] = [
  {
    key: "scope_studio",
    label: "เข้าออฟฟิศทำงานข้าม scope",
    desc: "มาทำงานที่ออฟฟิศในขอบเขตที่ตกลงเพิ่ม เช่น สาย Production มาช่วยเป็น Studio Specialist",
    icon: "Building2",
  },
  {
    key: "weekend_shoot",
    label: "ออกกองเสาร์–อาทิตย์ (PM)",
    desc: "ฝั่ง PM ออกกองในวันเสาร์–อาทิตย์",
    icon: "Clapperboard",
  },
];

export const OT_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  OT_TYPES.map((t) => [t.key, t.label])
);

// ข้อยกเว้น — ไม่นับเป็น OT (โชว์ให้พนักงานเข้าใจตรงกัน)
export const OT_NOT_ELIGIBLE = "เปิด-ปิดสตูดิโอวันเสาร์–อาทิตย์ เป็นเวรผลัดเปลี่ยนกัน ไม่นับเป็น OT";

// DATA-23 (PPL-64): payroll counts approved OT by work_date's month (lib/payroll.ts). OT from a month that has
// already passed may belong to a pay run that is already closed, so the approver gets a warning only.
// Nothing is moved to another month here (the carry-forward rule waits for the owner).
export const OT_PAST_MONTH_WARNING = "OT นี้อยู่ในเดือนที่ผ่านไปแล้ว ตรวจว่าจ่ายในงวดไหน";

/** True when work_date (YYYY-MM-DD) is in a month before today's month (both Bangkok dates). */
export function isPastPayMonth(workDate: string | null | undefined, today: string): boolean {
  const m = /^(\d{4}-\d{2})-\d{2}/.exec(workDate ?? "");
  return !!m && m[1] < today.slice(0, 7);
}
