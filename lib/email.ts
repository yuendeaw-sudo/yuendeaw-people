// อีเมลกลาง — ห่อ header (โลโก้น้องอ๋อย) + footer + ส่งผ่าน Resend
// PPL-116: บน Vercel Preview ลิงก์ทุกจุดชี้ Preview ของสาขานั้นเอง ไม่ชี้เว็บจริง
// Production / เครื่องตัวเอง = ค่าที่ตั้งไว้ หรือโดเมนจริงเหมือนเดิม
export function siteUrl(configured?: string): string {
  const env = typeof process !== "undefined" ? process.env : undefined;
  if (env?.VERCEL_ENV === "preview") {
    const host = String(env.VERCEL_BRANCH_URL || env.VERCEL_URL || "").trim();
    if (/^[a-z0-9][a-z0-9.-]*$/i.test(host)) return `https://${host}`;
  }
  return configured || "https://people.yuendeaw.com";
}
const SITE = siteUrl(process.env.NEXT_PUBLIC_SITE_URL);
const LOGO = `${SITE}/brand/logo.png`;

export function emailShell(inner: string): string {
  return `<div style="font-family:'Segoe UI',sans-serif;line-height:1.8;color:#1a1a1a;max-width:540px;margin:0 auto;padding:8px">
    <div style="text-align:center;padding:6px 0 18px">
      <img src="${LOGO}" alt="YuenDeaw" width="76" height="76" style="border-radius:18px;display:inline-block"/>
    </div>
    ${inner}
    <hr style="border:none;border-top:1px solid #eee;margin:22px 0 12px"/>
    <p style="font-size:12px;color:#999;text-align:center;margin:0">
      บริษัท ยืนเดี่ยว จำกัด · YuenDeaw People<br/>
      <a href="${SITE}" style="color:#8A6800;text-decoration:none">people.yuendeaw.com</a>
    </p>
  </div>`;
}

// ปุ่มลิงก์ (เหลืองแบรนด์ = primary, เทา = secondary)
export function emailButton(href: string, label: string, primary = false): string {
  const bg = primary ? "#F7BE00" : "#eee";
  const color = primary ? "#1a1a1a" : "#333";
  return `<a href="${href}" style="display:inline-block;background:${bg};color:${color};padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:bold;margin:4px 6px 4px 0">${label}</a>`;
}

// PPL-109: ส่งไม่สำเร็จ → log 1 บรรทัด มีแค่ประเภทอีเมล (ค่าคงที่ในโค้ด) รหัส HTTP และประเภท error ของ Resend
// ไม่ log ผู้รับ หัวเรื่อง เนื้อหา ผู้ส่ง คีย์ หรือข้อความ error · ส่งสำเร็จไม่ log (ไม่มีอะไรต้องตาม และไม่เพิ่ม log ทุกฉบับ)
// กติกากรองเดียวกับ cron (#68): รหัส 100–599 นอกนั้น "other" · ชื่อ ^[a-z_]{1,40}$ นอกนั้น "other" (กันอีเมล/ข้อความยาวหลุด)
// object ใน log มี key ตายตัว 3 ตัว ไม่ใช้ชื่อจาก Resend เป็น key จึงไม่ชน constructor / __proto__
export type EmailKind = "application_received" | "interview_invite" | "interview_notice" | "intern_homework" | "employee_invite";
const safeName = (v: unknown) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : "other");
const httpStatus = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n >= 100 && n <= 599 ? n : "other");
function logSendFailed(kind: unknown, status: number | string, type: unknown) {
  console.warn("[email] send failed", JSON.stringify({ kind: kind === undefined ? "unknown" : safeName(kind), status, type: safeName(type) }));
}

// PPL-111: อ่าน body ตอน Resend ตอบไม่ใช่ 2xx แบบมีเวลาจำกัด · body ค้างเกิน 2 วินาที → ไม่รอต่อ ได้ type "other"
// ล้าง timer ทุกครั้ง (ไม่ค้าง event loop) · อ่านไม่ได้/ไม่ใช่ JSON → undefined → "other"
const BODY_TIMEOUT_MS = 2000;
async function readErrorName(res: Response): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), BODY_TIMEOUT_MS);
    });
    const body = await Promise.race([Promise.resolve().then(() => res.json()).catch(() => undefined), timeout]);
    return (body as { name?: unknown } | null | undefined)?.name;
  } catch {
    return undefined;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function sendEmail(opts: {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string | string[];
  /** PPL-109: ประเภทอีเมลสำหรับ log เท่านั้น ไม่ส่งไป Resend */
  kind?: EmailKind;
}): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from) {
    logSendFailed(opts.kind, "skipped", "missing_config");
    return false;
  }
  const to = Array.isArray(opts.to) ? [...new Set(opts.to.filter(Boolean))] : opts.to;
  if (!to || (Array.isArray(to) && to.length === 0)) {
    logSendFailed(opts.kind, "skipped", "no_recipient");
    return false;
  }
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to,
        subject: opts.subject,
        html: opts.html,
        ...(opts.replyTo ? { reply_to: opts.replyTo } : {}),
      }),
    });
  } catch {
    logSendFailed(opts.kind, "network", "network_error");
    return false;
  }
  if (res.ok) return true;
  logSendFailed(opts.kind, httpStatus(res.status), await readErrorName(res));
  return false;
}

// แถวตารางข้อมูล
export function emailRow(label: string, value: string): string {
  return `<tr><td style="padding:5px 16px 5px 0;color:#888;white-space:nowrap;vertical-align:top">${label}</td><td><b>${value}</b></td></tr>`;
}
