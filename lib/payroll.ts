// Monthly payroll roll-up: pay (salary + intern stipend) − social security / withholding tax.
// Reads sensitive comp data — callers must already be gated by sensitive_view/finance.

import { stipendDays, stipendAmount, DEFAULT_STIPEND } from "@/lib/intern";
import { todayBangkok } from "@/lib/utils";

// ประกันสังคม ม.33: 5% ของฐานค่าจ้าง ฐานต่ำสุด 1,650 เพดาน 17,500/เดือน
export const SSO_RATE = 0.05;
export const SSO_FLOOR = 1650;
export const SSO_CEIL = 17500;
export const WHT_RATE = 0.03; // หัก ณ ที่จ่าย 3%

export function computeSSO(salary?: number | null): number {
  if (!salary || salary <= 0) return 0;
  return Math.round(Math.min(Math.max(salary, SSO_FLOOR), SSO_CEIL) * SSO_RATE);
}

// บวกเดือน (ใช้หาค่าเริ่มจ่ายเบี้ยเด็กฝึก = วันเริ่มงาน + 1 เดือน เมื่อยังไม่ตั้ง stipend_start)
function addMonths(ymd: string, n: number): string {
  const d = new Date(ymd + "T00:00:00");
  d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}

export type PayrollRow = {
  employeeId: string;
  code: string | null;
  name: string;
  type: string | null;
  status: string;
  pay: number; // เงินเดือน + เบี้ยฝึก (รวมในช่องเดียว)
  ot: number; // OT ที่อนุมัติแล้วในเดือนนั้น
  bonus: number;
  welfare: number;
  sso: number; // หักประกันสังคม
  wht: number; // หัก ณ ที่จ่าย
  net: number; // ยอดสุทธิ (หลังหัก)
  bankName: string | null; // สำหรับโอนเงิน
  bankAccount: string | null;
  startDate: string | null; // ใช้เรียงตามอายุงาน
};

// ot_requests เปิด RLS โดยไม่มี policy (0015: เข้าถึงผ่าน service role เท่านั้น) client ของผู้ใช้จึงอ่าน OT ได้ 0 แถวเสมอ
// ผู้เรียกต้องผ่านด่านสิทธิ์ payroll ก่อน แล้วส่ง admin client มาเป็น otClient เพื่ออ่านเฉพาะ OT ที่อนุมัติแล้ว (DATA-19)
// ตารางอื่นยังอ่านด้วย client ของผู้ใช้ตามเดิม (RLS ของแต่ละตารางยังคุมอยู่)
export async function computePayroll(supabase: any, year: number, month: number, otClient: any = supabase) {
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(year, month, 0).getDate();
  const start = `${year}-${mm}-01`;
  const end = `${year}-${mm}-${String(lastDay).padStart(2, "0")}`;
  const todayYmd = todayBangkok();

  const [{ data: emps }, { data: comp }, { data: bonus }, { data: welfare }, { data: internLogs }, { data: ot }] = await Promise.all([
    supabase
      .from("employees")
      .select(
        "id, employee_code, first_name, last_name, nickname, status, start_date, social_security, bank_name, bank_account, stipend_start_date, stipend_daily_rate, employment_types(name, key)"
      )
      .in("status", ["active", "probation", "intern", "freelance"])
      .order("employee_code"),
    supabase.from("employee_compensation").select("employee_id, amount, effective_date").order("effective_date", { ascending: false }),
    supabase.from("bonus_requests").select("employee_id, amount, unit, status, created_at").in("status", ["approved", "paid"]),
    supabase.from("welfare_payments").select("employee_id, amount, paid_on"),
    supabase.from("intern_logs").select("intern_id, log_date").gte("log_date", start).lte("log_date", end),
    // OT ที่อนุมัติแล้ว วันที่ทำงานอยู่ในเดือนนี้
    otClient.from("ot_requests").select("employee_id, amount, work_date, status").eq("status", "approved").gte("work_date", start).lte("work_date", end),
  ]);

  const latestComp: Record<string, number> = {};
  for (const c of comp ?? []) {
    // ข้ามการปรับเงินเดือนที่ยังไม่มีผลในเดือนนี้ (effective_date อยู่ในอนาคต)
    if (c.effective_date && c.effective_date > end) continue;
    if (!(c.employee_id in latestComp)) latestComp[c.employee_id] = Number(c.amount || 0);
  }
  const logsByIntern: Record<string, string[]> = {};
  for (const l of internLogs ?? []) (logsByIntern[l.intern_id] ??= []).push(l.log_date);

  const sumBy = (rows: any[], pred: (r: any) => boolean) => {
    const m: Record<string, number> = {};
    for (const r of rows ?? []) if (pred(r)) m[r.employee_id] = (m[r.employee_id] ?? 0) + Number(r.amount || 0);
    return m;
  };
  const bonusM = sumBy(bonus ?? [], (b) => (b.unit ?? "baht") === "baht" && b.created_at >= start && b.created_at <= `${end}T23:59:59`);
  const welfareM = sumBy(welfare ?? [], (w) => w.paid_on && w.paid_on >= start && w.paid_on <= end);
  const otM = sumBy(ot ?? [], () => true); // filter ทำใน query แล้ว

  // ตัดคนที่ยังไม่เริ่มงานในเดือนนี้ (วันเริ่มงานอยู่หลังสิ้นเดือน) ออกจาก payroll
  const started = (emps ?? []).filter((e: any) => !e.start_date || e.start_date <= end);

  const rows: PayrollRow[] = started.map((e: any) => {
    const isIntern = e.employment_types?.key === "intern";
    const salary = isIntern ? 0 : latestComp[e.id] ?? 0; // เด็กฝึกไม่มีเงินเดือน มีแค่เบี้ย
    // เบี้ยฝึก: เริ่มจ่ายจาก stipend_start ถ้ามี ไม่งั้นใช้ วันเริ่มงาน + 1 เดือน (เดือนแรกไม่จ่าย)
    let stipend = 0;
    if (isIntern) {
      const iStart = e.stipend_start_date ?? (e.start_date ? addMonths(e.start_date, 1) : null);
      const days = stipendDays(logsByIntern[e.id] ?? [], iStart, todayYmd, start, end);
      stipend = stipendAmount(days, Number(e.stipend_daily_rate) || DEFAULT_STIPEND);
    }
    const pay = salary + stipend;

    // ประกันสังคมเฉพาะพนักงานที่ขึ้นสิทธิ์ (เด็กฝึกไม่มี) → หัก 5%
    const hasSSO = !isIntern && (e.social_security ?? "enrolled") === "enrolled";
    const sso = hasSSO ? computeSSO(salary) : 0;
    // ไม่มีประกันสังคม + เด็กฝึกงาน → หัก ณ ที่จ่าย 3% ของรายได้
    const wht = hasSSO ? 0 : Math.round(pay * WHT_RATE);

    const bonusV = bonusM[e.id] ?? 0;
    const welfareV = welfareM[e.id] ?? 0;
    const otV = otM[e.id] ?? 0;
    return {
      employeeId: e.id,
      code: e.employee_code,
      name: `${e.first_name}${e.last_name ? " " + e.last_name : ""}${e.nickname ? ` (${e.nickname})` : ""}`,
      type: e.employment_types?.name ?? null,
      status: e.status,
      pay,
      ot: otV,
      bonus: bonusV,
      welfare: welfareV,
      sso,
      wht,
      net: pay + otV + bonusV + welfareV - sso - wht,
      bankName: e.bank_name ?? null,
      bankAccount: e.bank_account ?? null,
      startDate: e.start_date ?? null,
    };
  });

  // เรียงตามอายุงาน: อยู่นานสุด (วันเริ่มงานเก่าสุด) อยู่บนสุด, คนไม่มีวันเริ่มไว้ท้าย
  rows.sort((a, b) => {
    if (!a.startDate && !b.startDate) return 0;
    if (!a.startDate) return 1;
    if (!b.startDate) return -1;
    return a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0;
  });

  const total = rows.reduce((s, r) => s + r.net, 0);
  return { rows, total, period: `${mm}/${year}` };
}
