// อ่านปี/เดือนของรอบเงินเดือนจาก query string (?year=&month=)
// ไม่ส่งมา = ใช้เดือนปัจจุบันตามเดิม · ส่งมาแต่ผิดรูปหรือนอกช่วง = ผิดพลาด (route ตอบ 400)
export const PAYROLL_MIN_YEAR = 2000;

export type PayrollPeriod = { ok: true; year: number; month: number } | { ok: false; error: string };

export function parsePayrollPeriod(params: URLSearchParams, now: Date = new Date()): PayrollPeriod {
  const rawYear = (params.get("year") ?? "").trim();
  const rawMonth = (params.get("month") ?? "").trim();
  const maxYear = now.getFullYear() + 1;

  let year = now.getFullYear();
  if (rawYear !== "") {
    if (!/^\d{4}$/.test(rawYear)) return { ok: false, error: "ปีไม่ถูกต้อง: ใช้ปี ค.ศ. 4 หลัก เช่น 2026" };
    year = Number(rawYear);
    if (year >= PAYROLL_MIN_YEAR + 543 && year <= maxYear + 543) {
      return { ok: false, error: `ปีไม่ถูกต้อง: ${year} น่าจะเป็นปี พ.ศ. กรุณาใช้ปี ค.ศ. (${year - 543})` };
    }
    if (year < PAYROLL_MIN_YEAR || year > maxYear) {
      return { ok: false, error: `ปีไม่ถูกต้อง: ต้องอยู่ระหว่าง ${PAYROLL_MIN_YEAR}–${maxYear}` };
    }
  }

  let month = now.getMonth() + 1;
  if (rawMonth !== "") {
    if (!/^\d{1,2}$/.test(rawMonth)) return { ok: false, error: "เดือนไม่ถูกต้อง: ต้องเป็นตัวเลข 1–12" };
    month = Number(rawMonth);
    if (month < 1 || month > 12) return { ok: false, error: "เดือนไม่ถูกต้อง: ต้องเป็นตัวเลข 1–12" };
  }

  return { ok: true, year, month };
}
