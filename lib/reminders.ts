// DATA-04 — เตือนประจำวันไม่ตกหล่น (ใช้โดย app/api/cron/notifications)
//
// ตัวกันซ้ำเดิมดู "ผู้รับ + ลิงก์ + ชนิด" ย้อนหลัง 30 วัน แต่ค่าบริการทุกรายการใช้ลิงก์ /subscriptions เหมือนกัน
// จึงเตือนแค่รายการแรกของเดือน และทดลองงานที่เลยกำหนดไม่เตือนอีกเลย
//
// ตอนนี้: ตัวกันซ้ำดูรายรายการ = ผู้รับ + ชนิด + ลิงก์ที่ฝัง "รายการ + รอบครบกำหนด" ไว้ในตัว
//   ค่าบริการ   /subscriptions?item=<id>&due=<วันต่ออายุ>
//   ทดลองงาน   /people/<id>?probation=<วันครบ>            (ใกล้ครบ)
//              /people/<id>?probation=<วันครบ>&round=<n>  (เลยกำหนด เตือนซ้ำทุก OVERDUE_REPEAT_DAYS วัน)
//   ประเมินน้องฝึก /people/<id>?eval=<วันกำหนด>[&round=<n>]
// ไม่ต้องเพิ่มช่องในตาราง notifications (ไม่มี migration) · ใกล้ครบ: ทุกคนที่ไม่ใช่ศิษย์เก่า (isAlumni) · เลยกำหนด: isOnProbation จาก lib/people-groups.ts

import { isAlumni, isOnProbation } from "@/lib/people-groups";
import { evalDueFromStart } from "@/lib/intern";
import { formatThaiDate } from "@/lib/utils";

export const DAYS_AHEAD = 7;
/** เลยกำหนดแล้วเตือนซ้ำทุกกี่วัน */
export const OVERDUE_REPEAT_DAYS = 7;

export type Reminder = { user_id: string; title: string; body: string; link: string; kind: string };
export type Owner = { id: string; email?: string | null };
export type ReminderInput = {
  todayYmd: string;
  owners: Owner[];
  probation: any[];
  subs: any[];
  interns: any[];
};

export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function addDaysYmd(day: string, n: number): string {
  return ymd(new Date(Date.parse(day + "T00:00:00Z") + n * 86400000));
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);
}
/** รอบเตือนซ้ำของรายการที่เลยกำหนด: 0 = สัปดาห์แรกที่เลย, 1 = สัปดาห์ถัดไป ... */
export function overdueRound(due: string, todayYmd: string): number {
  return Math.floor(daysBetween(due, todayYmd) / OVERDUE_REPEAT_DAYS);
}
export function reminderKey(r: Pick<Reminder, "user_id" | "kind" | "link">): string {
  return `${r.user_id}|${r.kind}|${r.link}`;
}

const nameOf = (e: any) => e?.nickname || e?.first_name || "";

/** สร้างรายการเตือนของวันนี้ (ยังไม่กันซ้ำกับที่เคยส่ง) — ฟังก์ชันล้วน ไม่แตะฐานข้อมูล */
export function buildReminders(input: ReminderInput): Reminder[] {
  const today = input.todayYmd;
  const until = addDaysYmd(today, DAYS_AHEAD);
  const out: Reminder[] = [];
  const toOwners = (n: Omit<Reminder, "user_id">) => {
    for (const o of input.owners) out.push({ user_id: o.id, ...n });
  };

  // ทดลองงาน: ใกล้ครบใน 7 วัน → เตือนทุกคนที่ยังไม่ใช่ศิษย์เก่า 1 ครั้งต่อรอบ
  //   (รวม full_time+active ที่ HR ตั้งประเภทไว้ก่อนแต่วันครบยังมาไม่ถึง)
  // เลยกำหนดแล้ว → เตือนซ้ำทุก 7 วัน เฉพาะคนที่ยังอยู่ระหว่างทดลองงาน (isOnProbation) จนกว่าจะเปลี่ยนสถานะ
  for (const e of input.probation) {
    const end = e?.probation_end_date;
    if (!end || end > until || isAlumni(e)) continue;
    const upcoming = end >= today;
    if (!upcoming && !isOnProbation(e)) continue;
    const name = nameOf(e);
    if (upcoming) {
      toOwners({
        title: `ทดลองงานใกล้ครบ: ${name}`,
        body: `ครบกำหนด ${formatThaiDate(end)}`,
        link: `/people/${e.id}?probation=${end}`,
        kind: "probation",
      });
    } else {
      const late = daysBetween(end, today);
      toOwners({
        title: `ทดลองงานเลยกำหนด: ${name}`,
        body: `ครบกำหนด ${formatThaiDate(end)} (เลยมา ${late} วัน) — กรุณาสรุปผลทดลองงานในระบบ`,
        link: `/people/${e.id}?probation=${end}&round=${overdueRound(end, today)}`,
        kind: "probation",
      });
    }
  }

  // ค่าบริการ: ทุกรายการที่ต่ออายุใน 7 วัน เตือนแยกกันรายการละครั้งต่อรอบต่ออายุ
  for (const s of input.subs) {
    const due = s?.renewal_date;
    if (!due || due < today || due > until) continue;
    toOwners({
      title: `Subscription ใกล้ต่ออายุ: ${s.service_name}`,
      body: `ต่ออายุ ${formatThaiDate(due)}`,
      link: `/subscriptions?item=${s.id}&due=${due}`,
      kind: "subscription",
    });
  }

  // น้องฝึกที่ยังไม่ผ่านประเมิน: เตือนพี่เลี้ยง + เจ้าของ เมื่อถึง/ใกล้กำหนด · เลยกำหนดเตือนซ้ำทุก 7 วัน
  for (const e of input.interns) {
    const due = evalDueFromStart(e?.start_date);
    if (!due || due > until) continue;
    const overdue = due < today;
    const note: Omit<Reminder, "user_id"> = {
      title: `${overdue ? "เลยกำหนด" : "ใกล้กำหนด"}ประเมินน้องฝึก: ${nameOf(e)}`,
      body: `กำหนดประเมิน ${formatThaiDate(due)} — กรุณาประเมินในระบบ`,
      link: `/people/${e.id}?eval=${due}${overdue ? `&round=${overdueRound(due, today)}` : ""}`,
      kind: "intern_eval",
    };
    const mentorUid = e?.manager?.user_id;
    if (mentorUid) out.push({ user_id: mentorUid, ...note });
    toOwners(note);
  }

  // ผู้รับคนเดียวกันได้รายการเดียวกันครั้งเดียว (เช่น เจ้าของที่เป็นพี่เลี้ยงด้วย)
  const seen = new Set<string>();
  return out.filter((r) => (seen.has(reminderKey(r)) ? false : (seen.add(reminderKey(r)), true)));
}

/** ตัดรายการที่เคยแจ้งแล้ว (ผู้รับ + ชนิด + ลิงก์ที่มีรายการ+รอบ) */
export function filterFresh(candidates: Reminder[], existing: Pick<Reminder, "user_id" | "kind" | "link">[]): Reminder[] {
  const seen = new Set(existing.map(reminderKey));
  return candidates.filter((c) => !seen.has(reminderKey(c)));
}

/** กันชื่อเล่น/ชื่อบริการที่มี < > & " ' ไม่ให้กลายเป็น HTML ในอีเมล */
export function escapeHtml(s: string): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** สรุปอีเมลรายเจ้าของ (ส่งเฉพาะเจ้าของที่มีอีเมลและมีเรื่องใหม่) */
export function ownerDigests(owners: Owner[], fresh: Reminder[]): { to: string; subject: string; html: string }[] {
  const out: { to: string; subject: string; html: string }[] = [];
  for (const o of owners) {
    if (!o.email) continue;
    const mine = fresh.filter((f) => f.user_id === o.id);
    if (!mine.length) continue;
    const html = `<h3>YuenDeaw People OS — แจ้งเตือน</h3><ul>${mine
      .map((m) => `<li><b>${escapeHtml(m.title)}</b><br/>${escapeHtml(m.body)}</li>`)
      .join("")}</ul>`;
    out.push({ to: o.email, subject: `มี ${mine.length} เรื่องต้องดู — YuenDeaw People OS`, html });
  }
  return out;
}

type Res<T> = { data: T[] | null; error: { message: string } | null };
async function pageAll<T>(page: (from: number, to: number) => PromiseLike<Res<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (let p = 0; p < 50; p++) {
    const { data, error } = await page(p * 1000, p * 1000 + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return rows;
}

export type SendEmail = (to: string, subject: string, html: string) => Promise<void>;

/**
 * รันตัวเตือนประจำวัน 1 รอบ: อ่านข้อมูล → สร้างรายการ → กันซ้ำ → บันทึก notifications → ส่งสรุปอีเมล
 * `send` ถูกส่งเข้ามา (route ใช้ Resend; เทสต์ใช้ตัวจำลอง) จึงทดสอบได้โดยไม่ส่งอีเมลจริง
 */
export async function runDailyReminders(deps: { admin: any; today: Date; send: SendEmail }) {
  const { admin, send } = deps;
  const todayYmd = ymd(deps.today);
  const until = addDaysYmd(todayYmd, DAYS_AHEAD);

  const [ownersRes, probation, subsRes, internsRes] = await Promise.all([
    admin.from("app_users").select("id, email").eq("is_owner", true),
    // ทุกคนที่วันครบทดลองงาน ≤ 7 วันข้างหน้า แล้วกรองใน buildReminders (ใกล้ครบ: ไม่ใช่ศิษย์เก่า · เลยกำหนด: isOnProbation) — แบ่งหน้ากันตัดที่ 1,000
    pageAll<any>((a, b) =>
      admin
        .from("employees")
        .select("id, first_name, nickname, status, probation_end_date, employment_types(key)")
        .not("probation_end_date", "is", null)
        .lte("probation_end_date", until)
        .order("probation_end_date", { ascending: true })
        .order("id", { ascending: true })
        .range(a, b)
    ),
    admin
      .from("subscriptions")
      .select("id, service_name, renewal_date, status")
      .gte("renewal_date", todayYmd)
      .lte("renewal_date", until)
      .or("status.is.null,status.neq.cancelled"),
    // น้องฝึกที่ยังไม่ผ่านประเมิน (stipend ยังไม่เริ่ม) — เตือนพี่เลี้ยง
    admin
      .from("employees")
      .select("id, first_name, nickname, start_date, manager:manager_id(user_id), employment_types!inner(key)")
      .eq("employment_types.key", "intern")
      .is("stipend_start_date", null)
      .in("status", ["active", "probation", "intern"]),
  ]);

  // อ่านไม่สำเร็จต้องไม่เงียบ: เจ้าของอ่านไม่ได้ = ไม่มีผู้รับ หยุดทั้งรอบ · ค่าบริการ/น้องฝึกอ่านไม่ได้ = เตือนส่วนอื่นต่อ แล้วคืน error
  const readErrors: string[] = [];
  if (ownersRes?.error) {
    const msg = `owners: ${ownersRes.error.message}`;
    console.error("[reminders] read failed", msg);
    return { created: 0, scanned: 0, digests: 0, error: msg };
  }
  if (subsRes?.error) readErrors.push(`subscriptions: ${subsRes.error.message}`);
  if (internsRes?.error) readErrors.push(`interns: ${internsRes.error.message}`);
  if (readErrors.length) console.error("[reminders] read failed", readErrors.join("; "));
  const withErr = <T extends object>(r: T) => (readErrors.length ? { ...r, error: readErrors.join("; ") } : r);

  const ownerList: Owner[] = ownersRes?.data ?? [];
  const candidates = buildReminders({
    todayYmd,
    owners: ownerList,
    probation,
    subs: subsRes?.error ? [] : subsRes?.data ?? [],
    interns: internsRes?.error ? [] : internsRes?.data ?? [],
  });
  if (!candidates.length) return withErr({ created: 0, scanned: 0, digests: 0 });

  // ของที่เคยแจ้งแล้ว: ลิงก์เดียวกัน (รายการ+รอบ) — แบ่งชุดละ 100 ลิงก์
  const links = Array.from(new Set(candidates.map((c) => c.link)));
  const existing: Pick<Reminder, "user_id" | "kind" | "link">[] = [];
  for (let i = 0; i < links.length; i += 100) {
    const chunk = links.slice(i, i + 100);
    existing.push(
      ...(await pageAll<any>((a, b) =>
        admin.from("notifications").select("user_id, link, kind").in("link", chunk).order("created_at").range(a, b)
      ))
    );
  }
  const fresh = filterFresh(candidates, existing);
  if (!fresh.length) return withErr({ created: 0, scanned: candidates.length, digests: 0 });

  const { error } = await admin.from("notifications").insert(fresh);
  if (error) return { created: 0, scanned: candidates.length, digests: 0, error: [error.message, ...readErrors].join("; ") };

  let digests = 0;
  for (const d of ownerDigests(ownerList, fresh)) {
    await send(d.to, d.subject, d.html);
    digests++;
  }
  return withErr({ created: fresh.length, scanned: candidates.length, digests });
}
