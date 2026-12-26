import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader, Card, StatCard, Badge, EmptyState, statusBadge } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { formatTHB, bangkokYearMonth } from "@/lib/utils";
import { computePayroll } from "@/lib/payroll";
import { parsePayrollPeriod, PAYROLL_MIN_YEAR } from "@/lib/payroll-period";

const TH_MONTHS = ["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];

type SP = { year?: string | string[]; month?: string | string[] };
// RAINBOW T1: the name column is pinned left at narrow widths, on white like the card,
// capped at ~9rem below lg (names truncate, full name in the tooltip) so 1440 stays as it was,
// with a thin right edge (a shadow, because collapsed table borders do not move with sticky cells)
const STICKY_BASE = "sticky left-0 z-10 bg-white px-2 max-w-[9rem] lg:max-w-none shadow-[1px_0_0_#F1ECE2]";
const STICKY = `${STICKY_BASE} py-2 font-medium whitespace-nowrap`;
const STICKY_TD = STICKY_BASE;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PayrollPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = (await getAccessContext())!;
  if (!can(ctx, "people", "sensitive_view") && !can(ctx, "finance", "view")) redirect("/dashboard");
  const supabase = await createClient();

  // เลือกเดือนได้ (?year=&month=) ใช้ตัวตรวจเดียวกับ CSV export ยอดบนหน้าจึงตรงกับไฟล์ที่ดาวน์โหลด
  // ค่าเริ่มต้นและช่วงปีใช้เดือนตามเวลาไทย (DATA-09) ไม่ใช่เวลาเครื่อง
  const sp: SP = (await searchParams) ?? {};
  const now = new Date();
  const current = bangkokYearMonth(now);
  const parsed = parsePayrollPeriod(new URLSearchParams({ year: one(sp.year), month: one(sp.month) }), now);
  const year = parsed.ok ? parsed.year : current.year;
  const month = parsed.ok ? parsed.month : current.month;
  const prev = month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 };
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  const maxYear = current.year + 1;
  const years: number[] = [];
  for (let y = maxYear; y >= Math.max(PAYROLL_MIN_YEAR, current.year - 5); y--) years.push(y);
  if (!years.includes(year)) years.push(year);
  // ผ่านด่านสิทธิ์ payroll ด้านบนแล้วเท่านั้น จึงอ่าน OT ด้วย admin client (ot_requests ไม่มี SELECT policy · DATA-19)
  const { rows, total } = await computePayroll(supabase, year, month, createAdminClient());

  const paying = rows.filter((r) => r.net > 0).length;
  const otherCount = rows.filter((r) => r.otherComp.length).length;
  // PPL-05 D3: ยอด 0 เพราะยังไม่มีใครตั้งค่าตอบแทน ไม่ใช่ "จ่าย 0 บาท" (ไม่เปลี่ยนสูตร)
  // คนที่มีค่าตอบแทนแบบอื่น (รายวัน/ต่อโชว์ ฯลฯ) ถือว่าตั้งค่าแล้ว ต้องไม่ขึ้น "ยังไม่มีข้อมูลเงินเดือน" (DATA-10)
  const notSetUp = total === 0 && !rows.some((r) => r.pay || r.otherComp.length);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payroll"
        icon="Wallet"
        subtitle={`สรุปค่าตอบแทนเดือน ${TH_MONTHS[month - 1]} ${year + 543}`}
        action={
          <a href={`/api/payroll/export?year=${year}&month=${month}`} className="btn-brand">
            <Icon name="Download" className="size-4" /> ดาวน์โหลด CSV
          </a>
        }
      />

      <Card>
        {/* RAINBOW P4: phone = ก่อนหน้า · month · ถัดไป on top, pickers + button below; sm+ = one row */}
        <form method="get" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end" aria-label="เลือกเดือนเงินเดือน">
          <div className="flex items-center justify-between gap-2 sm:contents">
            <a href={`/payroll?year=${prev.y}&month=${prev.m}`} className="btn-ghost min-h-[44px] inline-flex items-center gap-1 sm:order-1" aria-label="เดือนก่อนหน้า">
              <Icon name="ChevronLeft" className="size-4" /> ก่อนหน้า
            </a>
            <span data-payroll-current className="font-semibold text-center sm:hidden">{TH_MONTHS[month - 1]} {year + 543}</span>
            {next.y <= maxYear ? (
              <a href={`/payroll?year=${next.y}&month=${next.m}`} className="btn-ghost min-h-[44px] inline-flex items-center gap-1 sm:order-5" aria-label="เดือนถัดไป">
                ถัดไป <Icon name="ChevronRight" className="size-4" />
              </a>
            ) : (
              <span className="min-w-[5.5rem] sm:hidden" aria-hidden="true" />
            )}
          </div>
          <div className="flex items-end gap-3 sm:contents">
          <div className="flex-1 sm:flex-none sm:order-2">
            <label className="label" htmlFor="payroll-month">เดือน</label>
            <select id="payroll-month" name="month" defaultValue={String(month)} className="input min-h-[44px]">
              {TH_MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
            </select>
          </div>
          <div className="flex-1 sm:flex-none sm:order-3">
            <label className="label" htmlFor="payroll-year">ปี (พ.ศ.)</label>
            <select id="payroll-year" name="year" defaultValue={String(year)} className="input min-h-[44px]">
              {years.map((y) => <option key={y} value={String(y)}>{y + 543}</option>)}
            </select>
          </div>
          <button type="submit" className="btn-brand min-h-[44px] sm:order-4">ดู</button>
          </div>
        </form>
        {!parsed.ok && <p role="alert" className="text-sm text-rose mt-3">{parsed.error} · แสดงเดือนปัจจุบันแทน</p>}
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <StatCard label="ค่าจ้างรวมประมาณ" value={notSetUp ? "ยังไม่ตั้งค่า" : formatTHB(total)} icon="Wallet" tone="brand" />
        {/* RAINBOW P3: the count is people with an amount in the table; other types are counted apart */}
        <StatCard label="คนที่มียอดในตาราง" value={paying} hint={otherCount ? `ค่าตอบแทนแบบอื่น ${otherCount} คน คิดแยก` : undefined} icon="Users" tone="mint" />
        <StatCard label="พนักงานทั้งหมด" value={rows.length} icon="IdCard" tone="sand" />
      </div>

      {notSetUp && (
        <div role="status" data-payroll-not-set className="rounded-xl bg-amber-soft text-[#7a5200] text-sm px-4 py-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Icon name="Info" className="size-4 shrink-0" aria-hidden="true" />
          <span>ยังไม่มีข้อมูลเงินเดือน ตั้งค่าได้ที่หน้าข้อมูลพนักงาน (บุคลากร → เลือกคน → ค่าตอบแทน)</span>
          <Link href="/people" className="inline-flex items-center min-h-[44px] lg:min-h-0 font-semibold underline underline-offset-2">ไปหน้าบุคลากร</Link>
        </div>
      )}

      {otherCount > 0 && (
        <p className="text-sm text-muted">
          <Icon name="Info" className="size-3.5 inline" /> มี {otherCount} คนที่มีค่าตอบแทนแบบรายวัน/รายชั่วโมง/ต่อโชว์/ต่อโปรเจกต์ในเดือนนี้ ยอดส่วนนั้นยังไม่รวมในตาราง ให้คิดตามจำนวนจริงแยกต่างหาก
        </p>
      )}

      {rows.length ? (
        <Card>
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm">
              <thead>
                {/* RAINBOW T1: headers stay on one line (full words, no WHT); the name column stays in view when scrolled */}
                <tr className="text-left text-muted whitespace-nowrap">
                  <th data-payroll-sticky className={STICKY}>พนักงาน</th>
                  <th className="px-2 py-2 font-medium whitespace-nowrap">ประเภท</th>
                  <th className="px-2 py-2 font-medium text-right whitespace-nowrap">เงินเดือน/เบี้ย</th>
                  <th className="px-2 py-2 font-medium text-right whitespace-nowrap">OT</th>
                  <th className="px-2 py-2 font-medium text-right whitespace-nowrap">โบนัส</th>
                  <th className="px-2 py-2 font-medium text-right whitespace-nowrap">สวัสดิการ</th>
                  <th className="px-2 py-2 font-medium text-right whitespace-nowrap">ประกันสังคม</th>
                  <th className="px-2 py-2 font-medium text-right whitespace-nowrap">หัก ณ ที่จ่าย</th>
                  <th className="px-2 py-2 font-medium text-right whitespace-nowrap">สุทธิ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const sb = statusBadge(r.status);
                  return (
                    <tr key={r.employeeId} className="border-t border-sand/70">
                      <td data-payroll-sticky className={`${STICKY_TD} py-3`}>
                        {/* RAINBOW T5: บนมือถือชื่อยาวขึ้นได้ 2 บรรทัดแทน … (จอสัมผัสเปิด title ไม่ได้) · จอใหญ่บรรทัดเดียวเต็มเหมือนเดิม */}
                        <div className="font-medium line-clamp-2 break-words max-w-[8rem] lg:max-w-none lg:whitespace-nowrap" title={r.name}>{r.name}</div>
                        <div className="flex items-center gap-1.5 mt-0.5 whitespace-nowrap max-w-[8rem] lg:max-w-none">
                          {r.code && <span className="text-xs text-muted truncate">{r.code}</span>}
                          <Badge tone={sb.tone} className="whitespace-nowrap shrink-0">{sb.label}</Badge>
                        </div>
                      </td>
                      <td className="px-2 py-3 text-muted whitespace-nowrap">{r.type ?? "—"}</td>
                      <td className="px-2 py-3 text-right whitespace-nowrap">
                        {/* RAINBOW T2: no "—" above the other-compensation badges */}
                        {r.pay ? formatTHB(r.pay) : r.otherComp.length ? null : "—"}
                        {r.otherComp.map((o) => (
                          <div key={o.compType} className="mt-1">
                            {/* RAINBOW P1: one line at 390px, the note on its own small line */}
                            <Badge tone="sand"><span className="whitespace-nowrap">{o.label} {formatTHB(o.rate)}/{o.unit}</span></Badge>
                            <div className="text-xs text-muted mt-0.5 whitespace-nowrap">ไม่รวมในยอด</div>
                          </div>
                        ))}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap">{r.ot ? <span className="text-mint">+{formatTHB(r.ot)}</span> : "—"}</td>
                      <td className="px-2 py-3 text-right whitespace-nowrap">{r.bonus ? formatTHB(r.bonus) : "—"}</td>
                      <td className="px-2 py-3 text-right whitespace-nowrap">{r.welfare ? formatTHB(r.welfare) : "—"}</td>
                      <td className="px-2 py-3 text-right whitespace-nowrap">
                        {r.sso ? <span className="text-rose">−{formatTHB(r.sso)}</span> : "—"}
                      </td>
                      <td className="px-2 py-3 text-right whitespace-nowrap">
                        {r.wht ? <span className="text-rose">−{formatTHB(r.wht)}</span> : "—"}
                      </td>
                      <td className="px-2 py-3 text-right font-semibold whitespace-nowrap">
                        {/* RAINBOW P2: ฿0 for someone paid another way reads as "pay nothing" · T3: same for someone with no compensation at all (CSV keeps 0) */}
                        {r.net === 0 && r.otherComp.length ? <span data-payroll-separate className="font-normal text-muted">แยกคิด</span>
                          : r.net === 0 && r.noComp ? <span data-payroll-unset className="font-normal text-muted">ยังไม่ตั้งค่า</span>
                          : formatTHB(r.net)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-sand">
                  <td colSpan={8} className="px-2 py-3 font-semibold text-right whitespace-nowrap">รวมจ่ายสุทธิ</td>
                  <td className="px-2 py-3 text-right font-extrabold text-base whitespace-nowrap">{formatTHB(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-xs text-muted mt-3">
            <Icon name="Info" className="size-3.5 inline" /> เงินเดือน/เบี้ย = เงินเดือนรายเดือนที่มีผลในเดือนนี้ + เบี้ยฝึก (เด็กฝึกมีแค่เบี้ย) · ค่าตอบแทนรายวัน/รายชั่วโมง/ต่อโชว์/ต่อโปรเจกต์ แสดงเป็นป้าย ไม่รวมในยอด เพราะระบบยังไม่มีจำนวนวันหรืองานจริง · OT = เบิกที่อนุมัติแล้วในเดือนนั้น · หักประกันสังคม 5% (ฐาน 1,650–17,500) สำหรับผู้มีสิทธิ์ · หัก ณ ที่จ่าย 3% สำหรับคนไม่มีประกันสังคมและเด็กฝึก — เป็นยอดประมาณการ ตรวจกับฝ่ายการเงินก่อนจ่ายจริง
          </p>
        </Card>
      ) : (
        <EmptyState icon="Wallet" title="ยังไม่มีข้อมูลค่าตอบแทน" subtitle="เพิ่มเงินเดือนในแฟ้มพนักงานก่อน" />
      )}
    </div>
  );
}
