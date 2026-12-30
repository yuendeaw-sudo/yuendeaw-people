import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { computePayroll } from "@/lib/payroll";
import { parsePayrollPeriod } from "@/lib/payroll-period";

export const runtime = "nodejs";

function csvCell(v: string | number | null) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return new Response("unauthorized", { status: 401 });
  if (!can(ctx, "people", "sensitive_view") && !can(ctx, "finance", "view")) {
    return new Response("forbidden", { status: 403 });
  }

  const url = new URL(req.url);
  // ตรวจปี/เดือนก่อนอ่านข้อมูล: month=13 หรือปีแปลก ๆ เคยได้ช่วงวันที่ผิดรูปและยอดเป็น 0 เงียบ ๆ
  const period = parsePayrollPeriod(url.searchParams);
  if (!period.ok) {
    return new Response(period.error, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const { year, month } = period;

  const supabase = await createClient();
  // ผ่านด่าน 401/403 ด้านบนแล้วเท่านั้น จึงอ่าน OT ด้วย admin client (ot_requests ไม่มี SELECT policy · DATA-19)
  const { rows, total, period: label } = await computePayroll(supabase, year, month, createAdminClient());

  const header = [
    "รหัส", "ชื่อ-นามสกุล", "ประเภท", "สถานะ", "เงินเดือน/เบี้ย", "OT", "โบนัส", "สวัสดิการ",
    "ประกันสังคม", "หัก ณ ที่จ่าย", "สุทธิ", "ธนาคาร", "เลขบัญชี", "ค่าตอบแทนแบบอื่น (ไม่รวมในยอด)",
  ];
  const lines = [
    header.map(csvCell).join(","),
    ...rows.map((r) =>
      [r.code, r.name, r.type, r.status, r.pay, r.ot, r.bonus, r.welfare, r.sso, r.wht, r.net, r.bankName ?? "", r.bankAccount ?? "",
        (r.otherComp ?? []).map((o) => `${o.label} ${o.rate}/${o.unit}`).join("; ")]
        .map(csvCell)
        .join(",")
    ),
    ["", "", "", "", "", "", "", "", "", "รวมจ่ายสุทธิ", total, "", "", ""].map(csvCell).join(","),
  ];
  // BOM so Excel reads UTF-8 Thai correctly
  const csv = "﻿" + lines.join("\r\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payroll-${label.replace("/", "-")}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
