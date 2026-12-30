// DATA-27 — ปิด/เปิดการเข้าระบบของพนักงานพร้อมสถานะ "ออกจากงาน" / "นำกลับเข้าทำงาน"
//
// ปิด  = app_users.is_active=false + ระงับผู้ใช้ใน Supabase Auth (ban_duration ยาว)
// เปิด = ยกเลิกการระงับ (ban_duration "none") + app_users.is_active=true
//
// - ทำซ้ำได้ (idempotent): ตั้งค่าเดิมซ้ำไม่พัง
// - ไม่ลบข้อมูลใด ๆ (ไม่ลบผู้ใช้ Auth ไม่ลบแถวในฐาน)
// - ไม่แตะบัญชีเจ้าของระบบ และไม่ปิดบัญชีตัวเอง
// - พนักงานที่ยังไม่เคยเข้าระบบ (ไม่มี user_id) → ไม่มีบัญชีให้ปิด ถือว่าสำเร็จ
// - ล้มเหลว → คืนข้อความภาษาไทยให้ HR เห็น ไม่เงียบ (ไม่ใส่ชื่อ/อีเมลในข้อความ)

// ~100 ปี: Supabase ไม่มีค่า "ถาวร" ใช้ระยะยาวแทน · เปิดคืนด้วย "none"
export const BAN_FOREVER = "876000h";
export const BAN_NONE = "none";

export type AccessResult =
  | { ok: true; account: "locked" | "unlocked" | "no_account" }
  | { ok: false; status: number; message: string; step: string };

type AdminLike = {
  from: (table: string) => any;
  auth: { admin: { updateUserById: (id: string, attrs: { ban_duration: string }) => Promise<{ error: any }> } };
};

function isUserNotFound(error: any): boolean {
  return error?.status === 404 || error?.code === "user_not_found";
}

export async function setAccountAccess(
  admin: AdminLike,
  employeeId: string,
  enable: boolean,
  actorUserId: string,
): Promise<AccessResult> {
  const { data: emp, error: empErr } = await admin.from("employees").select("user_id").eq("id", employeeId).maybeSingle();
  if (empErr) return { ok: false, status: 500, step: "employee", message: "อ่านข้อมูลพนักงานไม่สำเร็จ ลองใหม่อีกครั้ง" };
  if (!emp) return { ok: false, status: 404, step: "employee", message: "ไม่พบพนักงานคนนี้" };

  const userId: string | null = emp.user_id ?? null;
  if (!userId) return { ok: true, account: "no_account" };

  if (!enable) {
    if (userId === actorUserId) return { ok: false, status: 400, step: "self", message: "ปิดการเข้าระบบของบัญชีตัวเองไม่ได้" };
    const { data: au, error: auErr } = await admin.from("app_users").select("is_owner").eq("id", userId).maybeSingle();
    if (auErr) return { ok: false, status: 500, step: "account", message: "อ่านข้อมูลบัญชีไม่สำเร็จ ลองใหม่อีกครั้ง" };
    if (au?.is_owner === true) return { ok: false, status: 400, step: "owner", message: "บัญชีเจ้าของระบบ ปิดด้วยปุ่มนี้ไม่ได้" };
  }

  // ปิด: ระงับ Auth ก่อน แล้วค่อยปิด is_active · เปิด: ยกเลิกระงับก่อน แล้วค่อยเปิด is_active
  // ถ้าระงับ/ยกเลิกไม่สำเร็จ จะหยุดตรงนี้ ยังไม่เปลี่ยนสถานะพนักงาน → HR กดซ้ำได้
  const { error: banErr } = await admin.auth.admin.updateUserById(userId, { ban_duration: enable ? BAN_NONE : BAN_FOREVER });
  if (banErr && !isUserNotFound(banErr)) {
    return {
      ok: false,
      status: 502,
      step: "auth",
      message: enable
        ? "ยกเลิกการระงับการเข้าระบบไม่สำเร็จ ยังไม่ได้เปลี่ยนสถานะ ลองกดใหม่อีกครั้ง"
        : "ระงับการเข้าระบบไม่สำเร็จ ยังไม่ได้บันทึกการออก ลองกดใหม่อีกครั้ง",
    };
  }

  const { error: flagErr } = await admin.from("app_users").update({ is_active: enable }).eq("id", userId);
  if (flagErr) {
    return {
      ok: false,
      status: 500,
      step: "flag",
      message: enable
        ? "เปิดบัญชีในระบบไม่สำเร็จ ยังไม่ได้เปลี่ยนสถานะ ลองกดใหม่อีกครั้ง"
        : "ระงับการเข้าระบบแล้ว แต่ปิดบัญชีในระบบไม่สำเร็จ ยังไม่ได้บันทึกการออก ลองกดใหม่อีกครั้ง",
    };
  }

  if (banErr) return { ok: true, account: "no_account" };
  return { ok: true, account: enable ? "unlocked" : "locked" };
}
