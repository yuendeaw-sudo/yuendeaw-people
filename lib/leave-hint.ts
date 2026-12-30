import type { LeaveLimits } from "@/lib/leave";

/** C4: บรรทัดวันคงเหลือใต้ "ประเภทการลา" ตัวเลขเดียวกับการ์ดสรุป (สิทธิ์ − อนุมัติแล้ว − รออนุมัติ)
 * ประเภทที่ไม่มีเพดาน (ลาป่วย ลาฉุกเฉิน) คืน null = ไม่แสดง */
export function leaveBalanceLine(key: string | undefined, limits: LeaveLimits | null | undefined): string | null {
  if (!limits || !key) return null;
  if (key === "annual") {
    if (limits.annual.locked) return `ยังไม่มีสิทธิ์ลาพักร้อน (อีก ${limits.annual.monthsToUnlock} เดือน)`;
    return `เหลือ ${limits.annual.left} วัน จาก ${limits.annual.entitled} วัน`;
  }
  if (key === "personal") return `เหลือ ${limits.personal.left} วัน จาก ${limits.personal.entitled} วัน`;
  return null;
}
