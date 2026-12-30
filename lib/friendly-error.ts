// B1: one place that turns any failure into a Thai sentence for the user.
// No imports on purpose: tests load this file directly.
// The real error still goes to console.error so the team can debug it.

export const NETWORK_MESSAGE = "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง ข้อมูลที่กรอกยังอยู่";
export const PERMISSION_MESSAGE = "คุณไม่มีสิทธิ์ทำรายการนี้ ถ้าคิดว่าผิดพลาด ติดต่อ HR";

/** Something that failed: an Error, a Supabase error, a string, or `{ status, message }` from a fetch Response. */
type Failure = unknown;

function textOf(value: Failure): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    return [v.name, v.message, v.details, v.hint].filter((x) => typeof x === "string").join(" ");
  }
  return String(value);
}

function statusOf(value: Failure): number | null {
  if (value && typeof value === "object") {
    const s = (value as Record<string, unknown>).status;
    if (typeof s === "number") return s;
  }
  return null;
}

function codeOf(value: Failure): string {
  if (value && typeof value === "object") {
    const c = (value as Record<string, unknown>).code;
    if (typeof c === "string") return c;
  }
  return "";
}

const THAI = /[\u0E01-\u0E5B]/;
const ENGLISH_WORD = /[A-Za-z]{3,}/;

export function isOffline(value: Failure): boolean {
  if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return true;
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(textOf(value));
}

export function isPermissionError(value: Failure): boolean {
  const status = statusOf(value);
  if (status === 401 || status === 403) return true;
  if (codeOf(value) === "42501") return true;
  return /row-level security|permission denied|unauthori[sz]ed|forbidden/i.test(textOf(value));
}

/**
 * Thai message for the user.
 * - offline / fetch failed → NETWORK_MESSAGE
 * - permission (RLS, 42501, HTTP 401/403) → PERMISSION_MESSAGE
 * - a message that is already Thai (trigger or our API) → shown as is
 * - anything else → the form's own fallback
 */
export function friendlyError(value: Failure, fallback: string): string {
  if (isOffline(value)) return NETWORK_MESSAGE;
  if (isPermissionError(value)) return PERMISSION_MESSAGE;
  const text = textOf(value).trim();
  // Thai text from a trigger or our API. Skip it if it also carries an English system message.
  const message =
    value && typeof value === "object" && typeof (value as Record<string, unknown>).message === "string"
      ? String((value as Record<string, unknown>).message).trim()
      : text;
  // DATA-18: the leave quota guard (0031) sends "leave_quota: <Thai sentence>"
  const quota = /^leave_quota:\s*([\s\S]+)$/.exec(message);
  if (quota) return quota[1].trim();
  if (message && THAI.test(message) && !ENGLISH_WORD.test(message.replace(/\b(?:OT|WFH|HR|PDF|PNG|JPG|MB)\b/g, ""))) {
    return message;
  }
  return fallback;
}

/** Read a failed fetch Response into something friendlyError understands. */
export async function responseFailure(res: { status: number; text: () => Promise<string> }): Promise<{ status: number; message: string }> {
  const message = await res.text().catch(() => "");
  return { status: res.status, message };
}
