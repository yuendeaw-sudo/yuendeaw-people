// Work owner sends a show's page content to STANd as a draft Special (lib/stand-show-draft.ts).
// A route handler, not a server action: server actions cap bodies at 1 MB and posters are larger.
import { workEnabled } from "@/lib/work-preview-gate";
import { loadSessionWorkDirectory, loadSessionWorkOwner } from "@/lib/work-project-read-server";
import { parseStandShow, readStandReply, standRequestFields, STAND_POSTER_MAX_BYTES, STAND_SPECIALS_ENDPOINT } from "@/lib/stand-show-draft";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });

function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

export async function POST(req: Request) {
  if (!workEnabled(process.env)) return reply({ ok: false, message: "ระบบงานยังไม่เปิดใช้" }, 404);
  // Same-origin form posts only: the browser always sends Origin on a cross-site POST.
  if (!sameOrigin(req)) return reply({ ok: false, message: "คำขอไม่ถูกต้อง" }, 403);
  const directory = await loadSessionWorkDirectory();
  if (directory.state !== "ready" || !await loadSessionWorkOwner(directory.actorId))
    return reply({ ok: false, message: "เฉพาะเจ้าของระบบงาน" }, 403);

  const key = process.env.YUENDEAW_WORK_SPECIALS_KEY ?? "";
  if (key.length < 32) return reply({ ok: false, message: "ยังไม่ได้ตั้งกุญแจเชื่อม STANd แจ้งทีมเทคนิค" }, 503);
  if (Number(req.headers.get("content-length") ?? 0) > STAND_POSTER_MAX_BYTES + 64 * 1024)
    return reply({ ok: false, message: "โปสเตอร์ต้องไม่เกิน 4 MB" }, 413);

  let form: FormData;
  try { form = await req.formData(); } catch { return reply({ ok: false, message: "ข้อมูลไม่ถูกต้อง" }, 400); }
  const posterRaw = form.get("poster");
  const poster = posterRaw instanceof File && posterRaw.size > 0 ? posterRaw : null;
  const raw: Record<string, unknown> = {};
  for (const name of ["showTitle", "comedianName", "date", "time", "runtimeMinutes", "capacity", "venueLabel", "teaser", "description"]) raw[name] = form.get(name);
  const parsed = parseStandShow(raw, poster);
  if (!parsed.ok) return reply({ ok: false, message: parsed.message }, 400);

  const outgoing = new FormData();
  for (const [name, value] of standRequestFields(parsed)) outgoing.append(name, value);
  if (poster) outgoing.append("poster", poster, poster.name || "poster");
  // Local QA may point at a stand-in server; hosted builds always use STANd production.
  const endpoint = process.env.NODE_ENV === "development" && process.env.STAND_SPECIALS_ENDPOINT_LOCAL
    ? process.env.STAND_SPECIALS_ENDPOINT_LOCAL : STAND_SPECIALS_ENDPOINT;
  try {
    const res = await fetch(endpoint, {
      method: "POST", headers: { authorization: `Bearer ${key}` }, body: outgoing,
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
    });
    const body = await res.json().catch(() => null);
    const result = readStandReply(res.status, body);
    return reply(result, result.ok ? 200 : 502);
  } catch {
    return reply({ ok: false, message: "ติดต่อ STANd ไม่ได้ ลองใหม่อีกครั้ง" }, 502);
  }
}
