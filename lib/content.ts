/**
 * ปฏิทินคอนเทนต์ — กติกากลาง (pure functions, ไม่แตะฐานข้อมูล)
 * ใช้ร่วมกันทั้งหน้าเว็บ, API และชุดทดสอบ tests/content-calendar.mjs
 */

/** รอบโพสต์ประจำวัน (เวลาไทย) */
export const CONTENT_SLOTS = ["10:00", "13:00", "18:00"] as const;

export const CONTENT_STATUSES = [
  "draft", "in_review", "changes_requested", "approved", "scheduled", "published",
] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const STATUS_META: Record<ContentStatus, { label: string; tone: string; dot: string }> = {
  draft: { label: "ร่าง", tone: "sand", dot: "bg-muted/50" },
  in_review: { label: "รอตรวจ", tone: "amber", dot: "bg-amber" },
  changes_requested: { label: "ขอแก้", tone: "rose", dot: "bg-rose" },
  approved: { label: "อนุมัติแล้ว · รอตั้งเวลา", tone: "mint", dot: "bg-mint" },
  scheduled: { label: "ตั้งเวลาแล้ว", tone: "grape", dot: "bg-grape" },
  published: { label: "โพสต์แล้ว", tone: "brand", dot: "bg-brand" },
};

export const CONTENT_PLATFORMS = [
  { key: "facebook", label: "Facebook" },
  { key: "instagram", label: "Instagram" },
] as const;
const PLATFORM_KEYS: string[] = CONTENT_PLATFORMS.map((p) => p.key);

export const CONTENT_FORMATS = [
  { key: "image", label: "ภาพเดี่ยว" },
  { key: "carousel", label: "อัลบั้ม / Carousel" },
  { key: "video", label: "วิดีโอ / Reel" },
  { key: "story", label: "Story" },
] as const;
const FORMAT_KEYS: string[] = CONTENT_FORMATS.map((f) => f.key);

export const CONTENT_ACTIONS = [
  "submit", "approve", "request_changes", "mark_scheduled", "mark_published",
] as const;
export type ContentAction = (typeof CONTENT_ACTIONS)[number];

/** ลำดับสถานะที่อนุญาต — ที่เดียวที่กำหนดว่าอะไรไปต่อเป็นอะไรได้ */
export const TRANSITIONS: Record<ContentAction, { from: ContentStatus[]; to: ContentStatus }> = {
  submit: { from: ["draft", "changes_requested"], to: "in_review" },
  approve: { from: ["in_review"], to: "approved" },
  // ดึงกลับได้แม้อนุมัติ/ตั้งเวลาไปแล้ว (ผู้โพสต์ต้องถอดคิวใน Metricool เอง) แต่ไม่ใช่หลังโพสต์จริง
  request_changes: { from: ["in_review", "approved", "scheduled"], to: "changes_requested" },
  mark_scheduled: { from: ["approved"], to: "scheduled" },
  mark_published: { from: ["approved", "scheduled"], to: "published" },
};

/** แก้เนื้อหาได้เฉพาะก่อนอนุมัติ — หลังอนุมัติแล้วเนื้อหาถูกล็อก */
export const EDITABLE_STATUSES: ContentStatus[] = ["draft", "in_review", "changes_requested"];

export type ContentActor =
  | { kind: "staff"; userId: string; name: string; canCreate: boolean; canEdit: boolean; canApprove: boolean; canDelete: boolean }
  | { kind: "agent"; name: string };

/** ใครกดอะไรได้ — AI agent อนุมัติหรือขอแก้ไม่ได้เด็ดขาด (ต้องเป็นคนที่ล็อกอินและมีสิทธิ์) */
export function actorMay(actor: ContentActor, action: ContentAction): boolean {
  switch (action) {
    case "approve":
    case "request_changes":
      return actor.kind === "staff" && actor.canApprove;
    case "submit":
      return actor.kind === "agent" || actor.canCreate || actor.canEdit;
    case "mark_scheduled":
    case "mark_published":
      return actor.kind === "agent" || actor.canEdit || actor.canApprove;
  }
}

export type ActionResult =
  | { ok: true; to: ContentStatus }
  | { ok: false; code: 400 | 403 | 409; error: string };

export function resolveAction(status: string, action: string, actor: ContentActor, note?: string | null): ActionResult {
  if (!(CONTENT_ACTIONS as readonly string[]).includes(action)) {
    return { ok: false, code: 400, error: "ไม่รู้จักคำสั่งนี้" };
  }
  const a = action as ContentAction;
  if (!actorMay(actor, a)) return { ok: false, code: 403, error: "ไม่มีสิทธิ์ทำรายการนี้" };
  const rule = TRANSITIONS[a];
  if (!rule.from.includes(status as ContentStatus)) {
    const label = STATUS_META[status as ContentStatus]?.label ?? status;
    return { ok: false, code: 409, error: `ทำรายการนี้ไม่ได้ขณะสถานะ "${label}"` };
  }
  if (a === "request_changes" && !(note ?? "").trim()) {
    return { ok: false, code: 400, error: "บอกสิ่งที่ต้องแก้ก่อนส่งกลับ" };
  }
  return { ok: true, to: rule.to };
}

// --------------------------------------------------------------------------
// ตรวจข้อมูลชิ้นงาน
// --------------------------------------------------------------------------
export type ContentMedia = { url: string; kind: "image" | "video" };
export type ContentInput = {
  title: string; caption: string; platforms: string[]; format: string; pillar: string | null;
  post_date: string; post_time: string; media: ContentMedia[]; notes: string | null;
};

export function isValidDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function isValidTime(s: unknown): s is string {
  return typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i;
const VIDEO_EXT = /\.(mp4|mov|webm|m4v)(\?|#|$)/i;
export function guessMediaKind(url: string): "image" | "video" {
  return VIDEO_EXT.test(url) ? "video" : "image";
}
/** ลิงก์ที่เปิดดูตรงในหน้าได้ (ไฟล์ภาพ/วิดีโอโดยตรง) — ลิงก์โฟลเดอร์ Drive จะแสดงเป็นปุ่มเปิดแทน */
export function isDirectMedia(m: ContentMedia): boolean {
  return m.kind === "video" ? VIDEO_EXT.test(m.url) : IMAGE_EXT.test(m.url);
}

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > max ? null : t;
}

export function validateContentInput(body: any): { ok: true; value: ContentInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "ข้อมูลไม่ถูกต้อง" };
  const title = cleanText(body.title, 200);
  if (!title) return { ok: false, error: "ใส่ชื่อชิ้นงาน (ไม่เกิน 200 ตัวอักษร)" };
  const caption = cleanText(body.caption ?? "", 5000);
  if (caption === null) return { ok: false, error: "แคปชันยาวเกิน 5,000 ตัวอักษร" };
  const platforms: string[] = Array.isArray(body.platforms)
    ? [...new Set<string>(body.platforms.filter((p: unknown): p is string => typeof p === "string"))]
    : [];
  if (!platforms.length || platforms.some((p) => !PLATFORM_KEYS.includes(p))) {
    return { ok: false, error: "เลือกช่องทางอย่างน้อย 1 ช่อง (Facebook / Instagram)" };
  }
  const format = typeof body.format === "string" ? body.format : "image";
  if (!FORMAT_KEYS.includes(format)) return { ok: false, error: "รูปแบบโพสต์ไม่ถูกต้อง" };
  if (!isValidDate(body.post_date)) return { ok: false, error: "วันที่โพสต์ไม่ถูกต้อง (YYYY-MM-DD)" };
  if (!isValidTime(body.post_time)) return { ok: false, error: "เวลาโพสต์ไม่ถูกต้อง (HH:MM)" };
  const rawMedia = Array.isArray(body.media) ? body.media : [];
  if (rawMedia.length > 10) return { ok: false, error: "แนบไฟล์ได้ไม่เกิน 10 ลิงก์" };
  const media: ContentMedia[] = [];
  for (const m of rawMedia) {
    const url = typeof m === "string" ? m.trim() : typeof m?.url === "string" ? m.url.trim() : "";
    if (!/^https:\/\/[^\s]+$/i.test(url) || url.length > 2000) {
      return { ok: false, error: "ลิงก์ไฟล์ต้องขึ้นต้นด้วย https://" };
    }
    const kind = m?.kind === "video" || m?.kind === "image" ? m.kind : guessMediaKind(url);
    media.push({ url, kind });
  }
  const pillar = body.pillar == null || body.pillar === "" ? null : cleanText(body.pillar, 80);
  if (body.pillar && pillar === null) return { ok: false, error: "ชื่อเสาเนื้อหายาวเกินไป" };
  const notes = body.notes == null || body.notes === "" ? null : cleanText(body.notes, 4000);
  if (body.notes && notes === null) return { ok: false, error: "โน้ตยาวเกิน 4,000 ตัวอักษร" };
  return { ok: true, value: { title, caption, platforms, format, pillar: pillar || null, post_date: body.post_date, post_time: body.post_time, media, notes: notes || null } };
}

// --------------------------------------------------------------------------
// วันที่ / ปฏิทิน (เวลาไทยทั้งหมด)
// --------------------------------------------------------------------------
/** เวลาเผยแพร่แบบ ISO พร้อมโซนเวลาไทย — ใช้ส่งให้ระบบตั้งเวลาโพสต์ */
export function publishAtIso(postDate: string, postTime: string): string {
  return `${postDate}T${postTime}:00+07:00`;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "2026-12" → ช่วงวันของเดือน + ช่องว่างก่อนวันที่ 1 (สัปดาห์เริ่มวันจันทร์) */
export function monthInfo(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const pad = (n: number) => String(n).padStart(2, "0");
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
  const next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  return { year: y, month: m, days, lead, first: `${ym}-01`, last: `${ym}-${pad(days)}`, prev, next };
}
export function isValidMonth(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

type SlotPost = { post_date: string; post_time: string; status: string };

/** รอบประจำวันที่ยังไม่มีชิ้นงานเลย (ไม่นับสถานะ — มีร่างแล้วก็ถือว่ามีคนจองรอบ) */
export function emptySlots(posts: SlotPost[], date: string): string[] {
  const taken = new Set(posts.filter((p) => p.post_date === date).map((p) => p.post_time));
  return CONTENT_SLOTS.filter((s) => !taken.has(s));
}

/** รอบที่ "ยังไม่พร้อมขึ้นโพสต์" ในช่วง n วันข้างหน้า = ไม่มีงาน หรือมีแต่ยังไม่ผ่านอนุมัติ */
export function unreadySlots(posts: SlotPost[], from: string, days: number): { date: string; time: string }[] {
  const ready = new Set(
    posts.filter((p) => ["approved", "scheduled", "published"].includes(p.status)).map((p) => `${p.post_date} ${p.post_time}`)
  );
  const out: { date: string; time: string }[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    for (const time of CONTENT_SLOTS) if (!ready.has(`${date} ${time}`)) out.push({ date, time });
  }
  return out;
}
