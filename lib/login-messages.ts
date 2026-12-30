// ข้อความบนหน้าเข้าสู่ระบบ · ใช้ข้อความเดียวกันสำหรับรหัสผิดกับบัญชีที่ถูกปิด
// เพื่อไม่บอกว่าอีเมลไหนมีบัญชีอยู่ในระบบ (ไม่เปลี่ยนเงื่อนไขการกัน แค่บอกเหตุ)
export const SIGN_IN_FAILED = "อีเมลหรือรหัสผ่านไม่ถูกต้อง หรือบัญชีนี้อาจถูกปิดการเข้าระบบแล้ว ถ้าแน่ใจว่ากรอกถูก ติดต่อ HR";
export const ACCESS_CLOSED = "เข้าระบบไม่ได้ บัญชีนี้อาจถูกปิดการเข้าระบบแล้ว หรือไม่ใช่พนักงานปัจจุบัน ติดต่อ HR";
// อ่านข้อมูลบัญชีไม่สำเร็จชั่วคราว (ยังกันไว้เหมือนเดิม) · ขึ้นเฉพาะคนที่เข้าสู่ระบบแล้ว ไม่เกี่ยวกับว่าอีเมลไหนมีบัญชี
export const ACCESS_UNAVAILABLE = "ระบบขัดข้อง ตรวจสิทธิ์เข้าระบบไม่สำเร็จชั่วคราว ลองใหม่อีกครั้ง ถ้ายังไม่ได้ แจ้งแอดมินหรือ HR";

const PAGE_ERRORS: Record<string, string> = {
  employee: "บัญชีนี้ไม่มีสิทธิ์เข้าออฟฟิศ ต้องเป็นบัญชีพนักงานปัจจุบันที่ HR เพิ่มไว้เท่านั้น",
  directory: "ยังตรวจทะเบียนพนักงานไม่ได้ กรุณาลองใหม่อีกครั้ง",
  oauth: "เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองอีกครั้ง ถ้ายังไม่ได้ บัญชีนี้อาจถูกปิดการเข้าระบบแล้ว ติดต่อ HR",
  access: ACCESS_CLOSED,
  unavailable: ACCESS_UNAVAILABLE,
};

export function loginPageError(code: string | null): string | null {
  return code && Object.prototype.hasOwnProperty.call(PAGE_ERRORS, code) ? PAGE_ERRORS[code] : null;
}

export function translateAuthError(msg: string): string {
  if (/invalid login credentials/i.test(msg) || /user is banned/i.test(msg)) return SIGN_IN_FAILED;
  if (/email not confirmed/i.test(msg)) return "กรุณายืนยันอีเมลก่อนเข้าใช้งาน";
  return msg;
}
