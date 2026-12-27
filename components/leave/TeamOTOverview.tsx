import { createAdminClient } from "@/lib/supabase/admin";
import { Card, Badge, statusBadge } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { formatThaiDate, formatTHB } from "@/lib/utils";
import { OT_TYPE_LABEL } from "@/lib/ot";
import { OTApprovalRow } from "@/components/leave/OTApprovalRow";
import { bangkokToday, monthRange, otMonthTotals } from "@/lib/team-overview";
import { visiblePendingOT, type OTDecider } from "@/lib/ot-approval";

// ภาพรวม OT ของทีม — รออนุมัติ (กดอนุมัติได้) + ยอดเดือนนี้ + ประวัติล่าสุด
// DATA-07: ไม่ดึง "60 ใบล่าสุด" แล้วคำนวณจากชุดนั้นอีกต่อไป
//  - รออนุมัติ: ดึงครบทุกใบ (เก่าสุดก่อน)
//  - เดือนนี้: ดึงเฉพาะใบอนุมัติที่ work_date อยู่ในเดือนตามเวลาไทย
//  - ล่าสุด: 10 ใบที่ตัดสินแล้ว (แสดงอย่างเดียว ไม่ใช้คำนวณ)
export async function TeamOTOverview({ viewer }: { viewer: OTDecider }) {
  const admin = createAdminClient();
  const today = bangkokToday();
  const range = monthRange(today);
  const cols =
    "id, employee_id, work_date, ot_type, amount, hours, reason, status, created_at, employees!ot_requests_employee_id_fkey(first_name, nickname)";
  const [pendingRes, monthRes, historyRes] = await Promise.all([
    admin.from("ot_requests").select(cols).eq("status", "pending").order("created_at", { ascending: true }),
    admin
      .from("ot_requests")
      .select("id, status, work_date, amount, employees!ot_requests_employee_id_fkey(first_name)")
      .eq("status", "approved")
      .gte("work_date", range.start)
      .lte("work_date", range.end),
    admin.from("ot_requests").select(cols).neq("status", "pending").order("created_at", { ascending: false }).limit(10),
  ]);
  const loadError = !!(pendingRes.error || monthRes.error || historyRes.error);

  // DATA-17: ไม่แสดงคำขอของตัวเองในรายการรออนุมัติ (ยอดเดือนนี้และประวัติยังนับทุกคน)
  const pending = visiblePendingOT(viewer, (pendingRes.data ?? []).filter((r: any) => r.employees));
  const month = otMonthTotals((monthRes.data ?? []).filter((r: any) => r.employees) as any[], range);
  const history = (historyRes.data ?? []).filter((r: any) => r.employees);
  const isEmpty = pending.length + history.length + month.count === 0;

  return (
    <Card>
      <h2 className="font-semibold text-base mb-4 flex items-center gap-2">
        <Icon name="Clock" className="size-4 text-gold" /> ทำงานล่วงเวลา (OT) ของทีม
      </h2>

      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="rounded-xl bg-sand/40 p-3">
          <div className="text-xs text-muted">รออนุมัติ</div>
          <div className="text-2xl font-extrabold">{pending.length}</div>
        </div>
        <div className="rounded-xl bg-sand/40 p-3">
          <div className="text-xs text-muted">อนุมัติเดือนนี้</div>
          <div className="text-2xl font-extrabold">{month.count}</div>
        </div>
        <div className="rounded-xl bg-sand/40 p-3">
          <div className="text-xs text-muted">ยอดเดือนนี้</div>
          <div className="text-2xl font-extrabold">{formatTHB(month.total)}</div>
        </div>
      </div>

      {pending.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold text-amber-ink mb-2 flex items-center gap-1.5">
            <Icon name="Inbox" className="size-3.5" /> รออนุมัติ ({pending.length})
          </p>
          <div className="space-y-2">
            {pending.map((r: any) => <OTApprovalRow key={r.id} req={r} today={today} />)}
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-muted mb-2">ล่าสุด</p>
          <div className="space-y-1.5">
            {history.map((r: any) => {
              const sb = statusBadge(r.status);
              const emp = r.employees;
              return (
                <div key={r.id} className="flex items-center gap-3 text-sm border-t border-sand/70 pt-2">
                  <div className="min-w-0 flex-1">
                    <div>
                      <span className="font-medium">{emp?.nickname || emp?.first_name}</span>
                      <span className="text-muted"> · {OT_TYPE_LABEL[r.ot_type] ?? "OT"}{r.hours ? ` · ${Number(r.hours)} ชม.` : ""}</span>
                    </div>
                    <div className="text-xs text-muted">
                      {formatThaiDate(r.work_date)}{r.reason ? ` · ${r.reason}` : ""}
                    </div>
                  </div>
                  <span className="text-sm font-semibold">{Number(r.amount).toLocaleString()}฿</span>
                  <Badge tone={sb.tone}>{sb.label}</Badge>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {loadError && <p role="alert" className="text-sm text-rose">โหลดข้อมูล OT ไม่ครบ กรุณารีเฟรชหน้า</p>}
      {!loadError && isEmpty && <p className="text-sm text-muted">ยังไม่มีการเบิก OT</p>}
    </Card>
  );
}
