// DATA-29 — ฟอร์มแก้ไขพนักงานเปลี่ยนสถานะเป็น "ออกจากงาน" (alumni / inactive) ไม่ได้
// การออกจากงานต้องผ่านปุ่ม "จัดการสถานะ → บันทึกการออกจากงาน" เท่านั้น เพราะปุ่มนั้นระงับบัญชีด้วย (DATA-27)
// คนที่ออกไปแล้วยังเปิดฟอร์มแก้ข้อมูลอื่นได้ตามเดิม โดยฟอร์มไม่ส่ง status กลับไปเลย

export const DEPARTED_STATUSES = new Set(["alumni", "inactive"]);

// ตัวเลือกที่ฟอร์มตั้งได้
export const FORM_STATUSES: { v: string; label: string }[] = [
  { v: "active", label: "ทำงานอยู่" },
  { v: "probation", label: "ทดลองงาน" },
];

// สถานะอื่นที่มีอยู่แล้วในฐาน (ตั้งจากปุ่มแปลงสถานะ) → แสดงให้คงค่าเดิมได้
const OTHER_LABEL: Record<string, string> = {
  intern: "ฝึกงาน",
  freelance: "ฟรีแลนซ์",
  candidate: "ผู้สมัคร",
};

// ชื่อปุ่มตามหน้าจอจริง (EmployeeStatusActions): ปุ่ม “จัดการสถานะ” → หัวข้อ “บันทึกการออกจากงาน” / ปุ่ม “นำกลับเข้าทำงาน”
// ปุ่ม “จัดการสถานะ” เห็นเฉพาะเจ้าของระบบ (people/[id]/page.tsx) → คนที่ไม่ใช่เจ้าของต้องไม่ถูกชี้ไปปุ่มที่ไม่มี
export const OFFBOARD_HINT = "ออกจากงาน: ใช้ปุ่ม “จัดการสถานะ → บันทึกการออกจากงาน” ในหน้าพนักงาน ระบบจะระงับการเข้าระบบให้ด้วย";
export const DEPARTED_HINT = "คนนี้ออกจากงานแล้ว · นำกลับได้ที่ปุ่ม “จัดการสถานะ → นำกลับเข้าทำงาน” ในหน้าพนักงาน";
export const DEPARTED_BLOCKED = "เปลี่ยนเป็นออกจากงานในฟอร์มนี้ไม่ได้ ใช้ปุ่ม “จัดการสถานะ → บันทึกการออกจากงาน” ในหน้าพนักงาน";
export const OFFBOARD_OWNER_ONLY = "การบันทึกออกจากงานทำได้เฉพาะเจ้าของระบบ เพราะต้องระงับการเข้าระบบด้วย";
export const DEPARTED_HINT_NON_OWNER = "คนนี้ออกจากงานแล้ว · การนำกลับเข้าทำงานทำได้เฉพาะเจ้าของระบบ เพราะต้องเปิดการเข้าระบบคืนด้วย";
export const DEPARTED_BLOCKED_NON_OWNER = "เปลี่ยนเป็นออกจากงานในฟอร์มนี้ไม่ได้ · " + OFFBOARD_OWNER_ONLY;

// ข้อความใต้ช่องสถานะ + ข้อความปฏิเสธ ตามสิทธิ์ของคนที่เปิดฟอร์ม · ไม่ระบุ = ถือว่าไม่ใช่เจ้าของ (ไม่ชี้ไปปุ่มที่อาจไม่เห็น)
export function statusHints(canManageStatus = false): { offboard: string; departed: string; blocked: string } {
  return canManageStatus
    ? { offboard: OFFBOARD_HINT, departed: DEPARTED_HINT, blocked: DEPARTED_BLOCKED }
    : { offboard: OFFBOARD_OWNER_ONLY, departed: DEPARTED_HINT_NON_OWNER, blocked: DEPARTED_BLOCKED_NON_OWNER };
}
export const STATUS_NOT_ALLOWED = "สถานะนี้บันทึกจากฟอร์มไม่ได้ กรุณาเลือกจากรายการสถานะ";

// DATA-29 รอบแก้: เทียบแบบตัดช่องว่างและไม่สนตัวพิมพ์ ("Alumni", " inactive" = ออกจากงาน)
export function isDeparted(status: string | null | undefined): boolean {
  return DEPARTED_STATUSES.has(String(status ?? "").trim().toLowerCase());
}

// ป้ายสถานะแบบอ่านอย่างเดียวของคนที่ออกแล้ว · inactive ไม่ได้แปลว่าศิษย์เก่าเสมอ
export function departedLabel(status: string | null | undefined): string {
  return String(status ?? "").trim().toLowerCase() === "alumni" ? "ออกจากงานแล้ว (ศิษย์เก่า)" : "ออกจากงานแล้ว";
}

export function formStatusOptions(current: string | null | undefined): { v: string; label: string }[] {
  const cur = current ?? "";
  if (!cur || isDeparted(cur) || FORM_STATUSES.some((s) => s.v === cur)) return FORM_STATUSES;
  return [...FORM_STATUSES, { v: cur, label: OTHER_LABEL[cur] ?? cur }];
}

// คืนค่า status ที่จะใส่ใน payload · undefined = ไม่ส่ง status (คงค่าเดิมในฐาน)
export function formStatusPayload(
  original: string | null | undefined,
  chosen: string,
  canManageStatus = false,
): { ok: true; status?: string } | { ok: false; message: string } {
  if (isDeparted(original)) return { ok: true };
  if (isDeparted(chosen)) return { ok: false, message: statusHints(canManageStatus).blocked };
  const status = chosen || "active";
  // รับเฉพาะค่าที่อยู่ในรายการของฟอร์มจริง (ตรงตัว) ค่าอื่นทั้งหมดปฏิเสธ ไม่ส่งไปบันทึก
  if (!formStatusOptions(original).some((o) => o.v === status)) return { ok: false, message: STATUS_NOT_ALLOWED };
  return { ok: true, status };
}
