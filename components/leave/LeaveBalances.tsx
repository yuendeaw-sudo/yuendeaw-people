import { createClient } from "@/lib/supabase/server";
import { Card, Badge } from "@/components/ui";
import { loadLeaveSummary } from "@/lib/leave";

export async function LeaveBalances({
  employeeId,
  startDate,
  employmentTypeKey = "full_time",
}: {
  employeeId: string;
  startDate?: string | null;
  employmentTypeKey?: string;
}) {
  const supabase = await createClient();
  // Same calculation as the dashboard card and the request guard (lib/leave.ts).
  const { summary, error } = await loadLeaveSummary(supabase, employeeId, startDate, employmentTypeKey);

  if (error) {
    return <Card><p role="alert" className="text-sm text-rose">ไม่สามารถโหลดสรุปวันลาได้ กรุณาลองใหม่อีกครั้ง</p></Card>;
  }

  const { year, months, years, annual, personal, sick } = summary;
  const annualLocked = annual.locked;
  const annualEntitled = annual.entitled;
  const personalEntitled = personal.entitled;
  const sickCap = sick.cap;
  const totalsOf = { sick, personal, annual } as const;

  return (
    <section aria-label={`บันทึกการลา ปี ${year + 543}`} className="space-y-3">
      <div className="grid sm:grid-cols-3 gap-3">
        {[
          { key: "sick", name: "ลาป่วย", days: sick.used },
          { key: "personal", name: "ลากิจ", days: personal.used },
          { key: "annual", name: "พักร้อน", days: annual.used },
        ].map(item => { const t = totalsOf[item.key as keyof typeof totalsOf]; return <Card key={item.key} className="!p-4">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{item.name}</h3><Badge tone="sand">ปี {year + 543}</Badge></div>
          <p className="mt-2 text-2xl font-bold">{item.days} <span className="text-sm font-normal text-muted">วัน · ลาที่เริ่มแล้ว</span></p>
          {t.planned > 0 && <p className="text-xs text-muted mt-2">อนุมัติล่วงหน้า {t.planned} วัน แสดงแยกจากประวัติ</p>}
          {t.pending > 0 && <p className="text-xs text-muted mt-1">รออนุมัติ {t.pending} วัน</p>}
          {t.awaitingConfirm > 0 && <p className="text-xs text-muted mt-1">HR บันทึกให้ รอคุณยืนยัน {t.awaitingConfirm} วัน</p>}
        </Card>; })}
      </div>
      <p className="text-xs text-muted">นับเฉพาะลาที่อนุมัติและเริ่มลาแล้ว รวมรายการที่กำลังลา ตามจำนวนวันที่บันทึกไว้และปีที่เริ่มลา</p>
      <Card className="!p-4">
        <details>
          <summary className="cursor-pointer font-medium text-sm">สิทธิและข้อมูลสำหรับวางแผนการลา</summary>
          <div className="mt-3 space-y-3 text-sm text-muted">
            <p>วันหยุดบริษัทแยกจากสิทธิพักร้อน เลือกวางแผนตามความจำเป็นและประสานการส่งต่องานกับหัวหน้า</p>
            {annualLocked ? <p>สิทธิพักร้อนปัจจุบันเริ่มเมื่อทำงานครบ 1 ปี · อายุงาน {months} เดือน หากต้องการหยุดก่อนครบปี ให้ปรึกษา HR</p> : <p>พักร้อนตามอายุงาน {years} ปี: {annualEntitled} วัน/ปี · อนุมัติแล้ว {annual.booked} วัน · วางแผนเพิ่มได้ {annual.available} วัน หลังกันรายการรออนุมัติและรอยืนยัน</p>}
            <p>ลากิจธุระจำเป็น: {personalEntitled} วัน/ปี · อนุมัติแล้ว {personal.booked} วัน · วางแผนเพิ่มได้ {personal.available} วัน หลังกันรายการรออนุมัติและรอยืนยัน</p>
            <p>ลาป่วยได้เท่าที่ป่วยจริง · รับค่าจ้างไม่เกิน {sickCap} วันทำงาน/ปี ตัวเลขนี้เป็นกรอบการจ่ายค่าจ้าง ไม่ใช่จำนวนวันที่ต้องใช้</p>
          </div>
        </details>
      </Card>
    </section>
  );
}
