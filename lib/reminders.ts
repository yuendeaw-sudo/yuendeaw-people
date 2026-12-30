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
/** PPL-84: ข้อมูลสำหรับวาดการ์ดในอีเมล อยู่ในหน่วยความจำเท่านั้น ไม่ถูกบันทึกลงตาราง notifications
 *  days = วันกำหนด − วันนี้ (ติดลบ = เลยกำหนดมาแล้วกี่วัน) */
export type ReminderType = "intern_eval" | "probation" | "subscription";
export type ReminderMeta = { type: ReminderType; name: string; due: string; days: number };
export type ReminderEntry = { reminder: Reminder; meta: ReminderMeta };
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
  return buildReminderEntries(input).map((e) => e.reminder);
}

/** เหมือน buildReminders แต่แนบ meta (ชนิด ชื่อ วันกำหนด จำนวนวัน) ไว้ใช้วาดอีเมล — meta ไม่ลงฐาน */
export function buildReminderEntries(input: ReminderInput): ReminderEntry[] {
  const today = input.todayYmd;
  const until = addDaysYmd(today, DAYS_AHEAD);
  const out: ReminderEntry[] = [];
  let meta: ReminderMeta;
  const toOwners = (n: Omit<Reminder, "user_id">) => {
    for (const o of input.owners) out.push({ reminder: { user_id: o.id, ...n }, meta });
  };
  const metaOf = (type: ReminderType, name: string, due: string): ReminderMeta => ({ type, name, due, days: daysBetween(today, due) });

  // ทดลองงาน: ใกล้ครบใน 7 วัน → เตือนทุกคนที่ยังไม่ใช่ศิษย์เก่า 1 ครั้งต่อรอบ
  //   (รวม full_time+active ที่ HR ตั้งประเภทไว้ก่อนแต่วันครบยังมาไม่ถึง)
  // เลยกำหนดแล้ว → เตือนซ้ำทุก 7 วัน เฉพาะคนที่ยังอยู่ระหว่างทดลองงาน (isOnProbation) จนกว่าจะเปลี่ยนสถานะ
  for (const e of input.probation) {
    const end = e?.probation_end_date;
    if (!end || end > until || isAlumni(e)) continue;
    const upcoming = end >= today;
    if (!upcoming && !isOnProbation(e)) continue;
    const name = nameOf(e);
    meta = metaOf("probation", name, end);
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
    meta = metaOf("subscription", String(s.service_name ?? ""), due);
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
    meta = metaOf("intern_eval", nameOf(e), due);
    const note: Omit<Reminder, "user_id"> = {
      title: `${overdue ? "เลยกำหนด" : "ใกล้กำหนด"}ประเมินน้องฝึก: ${nameOf(e)}`,
      // PPL-84: เลยกำหนดแล้วบอกจำนวนวันเหมือนทดลองงาน
      body: `กำหนดประเมิน ${formatThaiDate(due)}${overdue ? ` (เลยมา ${daysBetween(due, today)} วัน)` : ""} — กรุณาประเมินในระบบ`,
      link: `/people/${e.id}?eval=${due}${overdue ? `&round=${overdueRound(due, today)}` : ""}`,
      kind: "intern_eval",
    };
    const mentorUid = e?.manager?.user_id;
    if (mentorUid) out.push({ reminder: { user_id: mentorUid, ...note }, meta });
    toOwners(note);
  }

  // ผู้รับคนเดียวกันได้รายการเดียวกันครั้งเดียว (เช่น เจ้าของที่เป็นพี่เลี้ยงด้วย)
  const seen = new Set<string>();
  return out.filter(({ reminder: r }) => (seen.has(reminderKey(r)) ? false : (seen.add(reminderKey(r)), true)));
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

// ---- PPL-84: อีเมลสรุปเช้า "ภารกิจเช้านี้" (สเปก RAINBOW SPEC-notif-email-redesign) ----
// table + inline style ล้วน ไม่มี JS · ทุกข้อความจากฐานผ่าน escapeHtml · ทุกการ์ดเป็นลิงก์เต็มไปยังจุดที่ต้องทำ

const DEFAULT_SITE = "https://people.yuendeaw.com";
/** โดเมนของลิงก์ในอีเมล — ใช้ NEXT_PUBLIC_SITE_URL แบบเดียวกับ lib/email.ts ถ้าไม่ใช่ http(s) ใช้โดเมนจริง
 *  PPL-97: เก็บแค่ origin (โปรโตคอล + โดเมน + พอร์ต) ตัด path/query/ตัวอักษรแปลกออก แล้ว HTML ยัง escape อีกชั้น */
export function digestSite(): string {
  const env = typeof process !== "undefined" ? process.env : undefined;
  // PPL-116: บน Vercel Preview ลิงก์ชี้ Preview ของสาขานั้น (แบบเดียวกับ siteUrl ใน lib/email.ts)
  const preview = env?.VERCEL_ENV === "preview" ? String(env.VERCEL_BRANCH_URL || env.VERCEL_URL || "").trim() : "";
  const raw = preview ? `https://${preview}` : env?.NEXT_PUBLIC_SITE_URL;
  const s = String(raw ?? "").trim();
  if (!/^https?:\/\/[^\s/]+/i.test(s)) return DEFAULT_SITE;
  try {
    const origin = new URL(s).origin;
    return /^https?:\/\/[a-z0-9.\-]+(:\d+)?$/.test(origin) ? origin : DEFAULT_SITE;
  } catch {
    return DEFAULT_SITE;
  }
}
/** ลิงก์ในแจ้งเตือน (/people/x?eval=...) → ลิงก์เต็ม + from=email ให้หน้าปลายทางรู้ว่ามาจากอีเมล */
export function emailLink(link: string, site = digestSite()): string {
  const path = link.startsWith("/") && !link.startsWith("//") ? link : "/dashboard";
  return `${site}${path}${path.includes("?") ? "&" : "?"}from=email`;
}

/** การ์ดในอีเมลมากสุดกี่ใบ (กัน Gmail ตัดอีเมลยาวเกิน ~100KB) ที่เหลือบอกจำนวนให้เปิดดูในระบบ */
export const DIGEST_MAX_CARDS = 30;

const C = { ink: "#1C1A17", muted: "#6C655C", paper: "#FAF7F2", line: "#F1ECE2", brand: "#F7BE00", brandSoft: "#FFF1C2", gold: "#8A6800", rose: "#B92B30", roseSoft: "#FBE3E4", amberInk: "#7A5200", amberSoft: "#FBF0D6", rest: "#BDB6AC" };
const FONT = "'Noto Sans Thai','Segoe UI',sans-serif";
const TYPE_STYLE: Record<ReminderType, { icon: string; label: string; fg: string; bg: string; dateLabel: string; action: string }> = {
  intern_eval: { icon: "🎓", label: "ประเมินน้องฝึก", fg: "#117650", bg: "#DDF3EA", dateLabel: "กำหนดประเมิน", action: "ประเมินน้องฝึก" },
  probation: { icon: "📝", label: "ทดลองงาน", fg: "#5443C9", bg: "#ECEAFE", dateLabel: "ครบกำหนด", action: "สรุปผลทดลองงาน" },
  subscription: { icon: "💳", label: "ค่าบริการ", fg: C.amberInk, bg: C.amberSoft, dateLabel: "ต่ออายุ", action: "ดูรายการต่ออายุ" },
};
const FALLBACK_STYLE = { icon: "🔔", label: "แจ้งเตือน", fg: C.gold, bg: C.brandSoft, dateLabel: "", action: "เปิดดู" };

type DigestItem = { reminder: Reminder; meta: ReminderMeta | null };
const isOverdue = (i: DigestItem) => !!i.meta && i.meta.days < 0;
/** เลยกำหนดก่อน (เลยนานสุดบนสุด) แล้วใกล้ถึง (ใกล้สุดก่อน) · ไม่มี meta ไว้ท้าย */
function byUrgency(a: DigestItem, b: DigestItem): number {
  const da = a.meta ? a.meta.days : Number.POSITIVE_INFINITY;
  const db = b.meta ? b.meta.days : Number.POSITIVE_INFINITY;
  if (da !== db) return da < db ? -1 : 1;
  return (a.meta?.name ?? a.reminder.title).localeCompare(b.meta?.name ?? b.reminder.title, "th");
}
function dueBadge(meta: ReminderMeta | null): string {
  if (!meta) return "";
  const [bg, fg, text] =
    meta.days < 0 ? [C.roseSoft, C.rose, `เลย ${-meta.days} วัน`] : [C.amberSoft, C.amberInk, meta.days === 0 ? "วันนี้" : `อีก ${meta.days} วัน`];
  return `<span style="display:inline-block;background:${bg};color:${fg};font-weight:700;font-size:13px;line-height:1;padding:7px 10px;border-radius:999px;white-space:nowrap">${text}</span>`;
}
function card(i: DigestItem, site: string): string {
  const st = i.meta ? TYPE_STYLE[i.meta.type] : FALLBACK_STYLE;
  const name = escapeHtml(i.meta ? i.meta.name || "—" : i.reminder.title);
  const sub = i.meta ? `${st.dateLabel} ${escapeHtml(formatThaiDate(i.meta.due))}` : escapeHtml(i.reminder.body);
  const edge = isOverdue(i) ? C.rose : C.brand;
  const href = escapeHtml(emailLink(i.reminder.link, site));
  // PPL-97: การ์ดเป็นลิงก์ 2 ช่วงไปที่เดียวกัน (ส่วนบน + แถบปุ่ม) แทนการห่อทั้งตาราง
  // Gmail/Apple Mail ยังแตะได้ทั้งการ์ด ส่วน Outlook บน Windows ที่ไม่รับลิงก์ห่อบล็อก ยังกดแถบปุ่มได้ · ไม่ซ้อน <a> ใน <a>
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFFFFF;border:1px solid ${C.line};border-left:5px solid ${edge};border-radius:16px;border-collapse:separate;margin:0 0 10px">
<tr><td style="padding:0"><a href="${href}" style="display:block;text-decoration:none;color:${C.ink}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="52" valign="top" style="padding:14px 0 14px 14px"><div style="width:44px;height:44px;line-height:44px;border-radius:14px;background:${st.bg};text-align:center;font-size:22px">${st.icon}</div></td>
<td valign="top" style="padding:12px 10px 12px 12px"><div style="font-size:12px;font-weight:700;color:${st.fg};letter-spacing:.2px">${st.label}</div>
<div style="font-size:18px;font-weight:800;color:${C.ink};line-height:1.35">${name}</div>
<div style="font-size:13px;color:${C.muted};line-height:1.5">${sub}</div></td>
<td valign="top" align="right" style="padding:14px 14px 0 0">${dueBadge(i.meta)}</td></tr></table></a></td></tr>
<tr><td style="padding:0 14px 14px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="${C.brandSoft}" style="background:${C.brandSoft};border-radius:12px;mso-padding-alt:11px 14px"><a href="${href}" style="display:block;padding:11px 14px;font-size:14px;font-weight:700;color:${C.ink};text-decoration:none">${st.action} <span style="color:${C.gold}">→</span></a></td></tr></table></td></tr>
</table>`;
}
function section(title: string, hint: string, items: DigestItem[], site: string): string {
  if (!items.length) return "";
  return `<tr><td style="padding:22px 4px 10px"><div style="font-size:17px;font-weight:800;color:${C.ink}">${title}</div><div style="font-size:13px;color:${C.muted}">${hint}</div></td></tr>
<tr><td>${items.map((i) => card(i, site)).join("\n")}</td></tr>`;
}
/** แถบช่องละเรื่อง (แดง = เลย, เทา = ใกล้ถึง) · เกิน 20 เรื่องแสดงเป็นสัดส่วนแทน */
function loadBar(overdue: number, total: number): string {
  const cell = (color: string, w = "") => `<td${w} style="background:${color};height:8px;line-height:8px;font-size:0;border-radius:4px">&nbsp;</td>`;
  if (total <= 20) {
    const cells = Array.from({ length: total }, (_, k) => cell(k < overdue ? C.rose : C.rest)).join('<td width="3" style="font-size:0">&nbsp;</td>');
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>`;
  }
  const pct = Math.round((overdue / total) * 100);
  const parts = [pct > 0 ? cell(C.rose, ` width="${pct}%"`) : "", pct < 100 ? cell(C.rest, ` width="${100 - pct}%"`) : ""].filter(Boolean);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${parts.join('<td width="3" style="font-size:0">&nbsp;</td>')}</tr></table>`;
}

/** ประกอบอีเมลสรุปของผู้รับ 1 คน: หัวเรื่อง + HTML (ฟังก์ชันล้วน) */
export function renderDigest(mine: Reminder[], metaByKey: Map<string, ReminderMeta> = new Map(), site = digestSite()): { subject: string; html: string } {
  const items: DigestItem[] = mine.map((r) => ({ reminder: r, meta: metaByKey.get(reminderKey(r)) ?? null })).sort(byUrgency);
  const total = items.length;
  const shown = items.slice(0, DIGEST_MAX_CARDS);
  const late = items.filter(isOverdue);
  const soon = items.filter((i) => !isOverdue(i));
  const lateShown = shown.filter(isOverdue);
  const soonShown = shown.filter((i) => !isOverdue(i));
  const hidden = total - shown.length;

  const subject = late.length
    ? `🔥 เช้านี้มี ${total} เรื่องรอพี่ · เลยกำหนด ${late.length} — YuenDeaw People`
    : `⏰ เช้านี้มี ${total} เรื่องใกล้ถึง — YuenDeaw People`;
  const first = items[0];
  const firstText = first.meta
    ? `${first.meta.name} ${TYPE_STYLE[first.meta.type].label} ${first.meta.days < 0 ? `เลยมา ${-first.meta.days} วัน` : first.meta.days === 0 ? "ถึงกำหนดวันนี้" : `อีก ${first.meta.days} วัน`}`
    : first.reminder.title;
  const preheader = `${late.length ? `🔥 เลยกำหนด ${late.length} เรื่อง` : `⏰ ใกล้ถึง ${soon.length} เรื่อง`} · เรื่องแรก: ${firstText}`;

  const chips = [
    late.length ? `<td style="background:${C.rose};color:#FFFFFF;font-size:13px;font-weight:700;padding:7px 12px;border-radius:999px;white-space:nowrap">🔥 เลยกำหนด ${late.length}</td>` : "",
    soon.length ? `<td style="background:transparent;border:1px solid ${C.brand};color:${C.brand};font-size:13px;font-weight:700;padding:7px 12px;border-radius:999px;white-space:nowrap">⏰ ใกล้ถึง ${soon.length}</td>` : "",
  ].filter(Boolean).join('<td width="8"></td>');

  const more = hidden > 0
    ? `<tr><td align="center" style="padding:4px 4px 0;font-size:14px;color:${C.ink}">และอีก <b>${hidden}</b> เรื่อง ดูทั้งหมดได้ในระบบ</td></tr>`
    : "";

  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.paper};font-family:${FONT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}${"&nbsp;&zwnj;".repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper}"><tr><td align="center" style="padding:16px 12px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:${FONT}">
<tr><td style="padding:4px 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="${escapeHtml(site)}/brand/logo.png" width="36" height="36" alt="YuenDeaw" style="border-radius:10px;display:block"></td>
<td style="padding-left:10px;font-size:13px;font-weight:700;color:${C.gold}">YuenDeaw People · สรุปเช้า 08:00</td></tr></table></td></tr>
<tr><td bgcolor="${C.ink}" style="background:${C.ink};border-radius:22px;padding:22px 20px 18px">
<div style="font-size:15px;font-weight:700;color:${C.brand}">อรุณสวัสดิ์ครับพี่ ☀️</div>
<div style="font-size:28px;font-weight:800;color:#FFFFFF;line-height:1.3;margin:2px 0 12px">เช้านี้มี ${total} เรื่องรอพี่อยู่</div>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px"><tr>${chips}</tr></table>
${loadBar(late.length, total)}
<div style="font-size:13px;color:${C.line};margin-top:10px">แตะการ์ดไหนก็ได้ ระบบจะพาไปหน้าที่ต้องทำทันที</div>
</td></tr>
${section(`🔥 เลยกำหนดแล้ว · ${late.length} เรื่อง`, "เรียงจากเลยนานสุด เคลียร์อันบนก่อนนะ", lateShown, site)}
${section(`⏰ ใกล้ถึงใน ${DAYS_AHEAD} วัน · ${soon.length} เรื่อง`, "ยังทัน ทำล่วงหน้าได้เลย", soonShown, site)}
${more}
<tr><td align="center" style="padding:18px 0 6px"><a href="${escapeHtml(emailLink("/dashboard", site))}" style="display:inline-block;background:${C.ink};color:#FFFFFF;font-size:15px;font-weight:700;padding:13px 22px;border-radius:14px;text-decoration:none">เปิด People OS ดูทั้งหมด</a></td></tr>
<tr><td align="center" style="padding:14px 10px 0;font-size:12px;color:${C.muted};line-height:1.7">ส่งอัตโนมัติทุกเช้า 08:00 น. เฉพาะเรื่องใหม่ ส่วนเรื่องที่เลยกำหนดจะเตือนซ้ำทุก ${OVERDUE_REPEAT_DAYS} วันจนกว่าจะบันทึกผล<br>บริษัท ยืนเดี่ยว จำกัด · <a href="${escapeHtml(site)}" style="color:${C.gold};text-decoration:none">${escapeHtml(site.replace(/^https?:\/\//, ""))}</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** สรุปอีเมลรายเจ้าของ (ส่งเฉพาะเจ้าของที่มีอีเมลและมีเรื่องใหม่) */
export function ownerDigests(
  owners: Owner[],
  fresh: Reminder[],
  metaByKey: Map<string, ReminderMeta> = new Map()
): { to: string; subject: string; html: string }[] {
  const out: { to: string; subject: string; html: string }[] = [];
  const site = digestSite();
  for (const o of owners) {
    if (!o.email) continue;
    const mine = fresh.filter((f) => f.user_id === o.id);
    if (!mine.length) continue;
    out.push({ to: o.email, ...renderDigest(mine, metaByKey, site) });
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
  const entries = buildReminderEntries({
    todayYmd,
    owners: ownerList,
    probation,
    subs: subsRes?.error ? [] : subsRes?.data ?? [],
    interns: internsRes?.error ? [] : internsRes?.data ?? [],
  });
  const candidates = entries.map((e) => e.reminder);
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
  // meta ใช้วาดอีเมลเท่านั้น — fresh ที่ insert ด้านบนมีแค่ 5 ช่องเดิม
  const metaByKey = new Map(entries.map((e) => [reminderKey(e.reminder), e.meta] as const));
  for (const d of ownerDigests(ownerList, fresh, metaByKey)) {
    await send(d.to, d.subject, d.html);
    digests++;
  }
  return withErr({ created: fresh.length, scanned: candidates.length, digests });
}
