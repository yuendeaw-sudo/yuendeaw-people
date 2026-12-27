// PPL-84: หน้าโปรไฟล์ที่เปิดจากอีเมลสรุปเช้า / กระดิ่ง (?eval=… / ?probation=… [&from=email])
// อ่าน query → เปิดแท็บที่ถูก + แถบแจ้งด้านบน ว่าเรื่องนี้ต้องทำอะไร หรือบันทึกแล้ว · ฟังก์ชันล้วน ไม่แตะฐาน
import { isOnProbation } from "@/lib/people-groups";
import { formatThaiDate } from "@/lib/utils";

export type ReminderFocus = { type: "eval" | "probation"; due: string; fromEmail: boolean };
export type FocusTab = "intern" | "employment" | "personal";
export type FocusBanner = {
  tone: "todo" | "done";
  kicker: string;
  title: string;
  detail: string;
  action: string | null;
  targetId: string | null;
  tab: FocusTab;
};

export const FOCUS_TARGET = { eval: "reminder-target-eval", probation: "reminder-target-probation", employment: "reminder-target-employment" } as const;

type Query = Record<string, string | string[] | undefined> | null | undefined;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const validYmd = (v: string | undefined) => !!v && YMD.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z"));
const daysFrom = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);

export function parseReminderFocus(sp: Query): ReminderFocus | null {
  if (!sp) return null;
  const fromEmail = one(sp.from) === "email";
  const ev = one(sp.eval);
  if (validYmd(ev)) return { type: "eval", due: ev!, fromEmail };
  const pr = one(sp.probation);
  if (validYmd(pr)) return { type: "probation", due: pr!, fromEmail };
  return null;
}

/** แท็บที่ต้องเปิดให้เอง: ประเมินน้องฝึก → ฝึกงาน (ถ้ามีแท็บนี้) · ทดลองงาน → การจ้างงาน */
export function reminderFocusTab(focus: ReminderFocus | null, hasIntern: boolean): FocusTab {
  if (focus?.type === "eval" && hasIntern) return "intern";
  if (focus?.type === "probation") return "employment";
  return "personal";
}

function dueStatus(todayYmd: string, due: string): string {
  const d = daysFrom(todayYmd, due);
  return d < 0 ? `เลยกำหนด ${-d} วัน` : d === 0 ? "ครบกำหนดวันนี้" : `อีก ${d} วัน`;
}

export function reminderFocusBanner(
  focus: ReminderFocus | null,
  ctx: {
    todayYmd: string;
    employee: any;
    intern: { stage?: string; dueDate?: string | null; canEvaluate?: boolean; stipend?: { stipendStart?: string | null } } | null;
    canManageStatus: boolean;
  }
): FocusBanner | null {
  if (!focus) return null;
  const kicker = focus.fromEmail ? "🔔 จากอีเมลสรุปเช้า" : "🔔 จากการแจ้งเตือน";

  if (focus.type === "eval") {
    const it = ctx.intern;
    if (!it) {
      return { tone: "done", kicker, title: "ประเมินน้องฝึก · ไม่ต้องทำแล้ว", detail: "คนนี้ไม่อยู่ในสถานะน้องฝึกแล้ว", action: null, targetId: null, tab: "personal" };
    }
    const done = it.stage === "passed" || it.stage === "failed" || !!it.stipend?.stipendStart;
    if (done) {
      return { tone: "done", kicker, title: "ประเมินน้องฝึก · บันทึกแล้ว ✓", detail: "เรื่องนี้บันทึกผลแล้ว ไม่ต้องทำซ้ำ", action: "ดูผลประเมิน ↓", targetId: FOCUS_TARGET.eval, tab: "intern" };
    }
    const due = it.dueDate && validYmd(it.dueDate) ? it.dueDate : focus.due;
    const next = it.canEvaluate ? "ฟอร์มประเมินอยู่ด้านล่าง" : it.stage === "mentor_passed" ? "พี่เลี้ยงผ่านแล้ว รอเจ้าของอนุมัติ" : "รอพี่เลี้ยงประเมินก่อน";
    return {
      tone: "todo",
      kicker,
      title: `ประเมินน้องฝึก · ${dueStatus(ctx.todayYmd, due)}`,
      detail: `กำหนดประเมิน ${formatThaiDate(due)} · ${next}`,
      action: it.canEvaluate ? "ไปที่ฟอร์มประเมิน ↓" : "ดูสถานะการประเมิน ↓",
      targetId: FOCUS_TARGET.eval,
      tab: "intern",
    };
  }

  const e = ctx.employee ?? {};
  if (!isOnProbation(e)) {
    return { tone: "done", kicker, title: "ทดลองงาน · บันทึกแล้ว ✓", detail: "สถานะตอนนี้ไม่ใช่ทดลองงานแล้ว ไม่ต้องทำซ้ำ", action: "ดูข้อมูลการจ้างงาน ↓", targetId: FOCUS_TARGET.employment, tab: "employment" };
  }
  const due = e.probation_end_date && validYmd(e.probation_end_date) ? e.probation_end_date : focus.due;
  return {
    tone: "todo",
    kicker,
    title: `ทดลองงาน · ${dueStatus(ctx.todayYmd, due)}`,
    detail: `ครบกำหนด ${formatThaiDate(due)} · ${ctx.canManageStatus ? "สรุปผลได้ที่ปุ่ม “จัดการสถานะ” ด้านบน" : "ให้เจ้าของสรุปผลทดลองงานในหน้านี้"}`,
    action: ctx.canManageStatus ? "ไปที่ปุ่มจัดการสถานะ ↑" : "ดูข้อมูลการจ้างงาน ↓",
    targetId: ctx.canManageStatus ? FOCUS_TARGET.probation : FOCUS_TARGET.employment,
    tab: "employment",
  };
}
