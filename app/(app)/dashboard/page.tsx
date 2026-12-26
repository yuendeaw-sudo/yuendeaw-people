import Link from "next/link";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { Card, StatCard, Badge, EmptyState, statusBadge } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { formatThaiDate, hourBangkok, todayBangkok } from "@/lib/utils";
import { LeaveBalances } from "@/components/leave/LeaveBalances";
import { LeavePolicyGuide } from "@/components/leave/LeavePolicyGuide";
import { InternDailyLog } from "@/components/intern/InternDailyLog";
import { TeamTodayStatus } from "@/components/leave/TeamTodayStatus";
import { PeopleTotalNote } from "@/components/PeopleTotalNote";
import { countPeopleGroups, type PeopleGroupInput } from "@/lib/people-groups";
import { stipendDays, stipendAmount, evalDueFromStart, DEFAULT_STIPEND } from "@/lib/intern";
import { loadDecisionItems, loadPendingLeave } from "@/lib/pending-decisions";
import { DecisionInbox } from "@/components/leave/DecisionInbox";
import { loadLeaveSummary, type LeaveSummary } from "@/lib/leave";
import { loadInternLogSummary } from "@/lib/intern-logs";

export default async function DashboardPage() {
  const ctx = (await getAccessContext())!;
  const supabase = await createClient();
  const isHR = can(ctx, "people", "view");

  const hour = hourBangkok();
  const greet = hour < 12 ? "สวัสดีตอนเช้า" : hour < 17 ? "สวัสดีตอนบ่าย" : hour < 20 ? "สวัสดีตอนเย็น" : "สวัสดีตอนค่ำ";

  // The personal / HR / leave blocks are independent → run them concurrently.

  async function loadPersonal() {
    if (!ctx.employeeId)
      return { mySummary: null as LeaveSummary | null, leaveError: false, myRequests: [] as any[], empTypeKey: "full_time", empStart: null as string | null };
    const { data: emp } = await supabase
      .from("employees")
      .select("start_date, employment_types(key)")
      .eq("id", ctx.employeeId)
      .maybeSingle();
    const empTypeKey = (emp as any)?.employment_types?.key ?? "full_time";
    const empStart = (emp as any)?.start_date ?? null;
    // วันลาคงเหลือ: คำนวณจากนโยบาย + คำขอลา (ตัวเดียวกับหน้าลาและตัวกันลาเกิน) ไม่อ่าน leave_balances
    const [leave, { data: req }] = await Promise.all([
      loadLeaveSummary(supabase, ctx.employeeId, empStart, empTypeKey),
      supabase
        .from("leave_requests")
        .select("id, start_date, end_date, status, leave_types(name)")
        .eq("employee_id", ctx.employeeId)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    return {
      mySummary: leave.error ? null : leave.summary,
      leaveError: leave.error,
      myRequests: req ?? [],
      empTypeKey,
      empStart,
    };
  }

  async function loadHR() {
    const counts = countPeopleGroups([]);
    if (!isHR) return { counts, newApps: 0 };
    // ใช้นิยามกลุ่มเดียวกับ /people (lib/people-groups) ผลรวมการ์ดจึงเท่ากับจำนวนคนทำงานอยู่
    const [{ data: people }, na] = await Promise.all([
      supabase.from("employees").select("status, employment_types(key)"),
      supabase.from("applications").select("*", { count: "exact", head: true }).eq("stage", "new"),
    ]);
    return { counts: countPeopleGroups((people ?? []) as PeopleGroupInput[]), newApps: na.count ?? 0 };
  }

  // B3: same pending list as /time-leave (A1 filter: never your own, managers only their reports)
  async function loadDecisions() {
    const pending = await loadPendingLeave(supabase, ctx);
    return {
      pendingLeave: pending.rows.length,
      canApproveLeave: pending.canApprove,
      decisionItems: await loadDecisionItems(supabase, ctx, pending),
    };
  }

  const [personal, hr, decisions] = await Promise.all([loadPersonal(), loadHR(), loadDecisions()]);
  const { pendingLeave, canApproveLeave, decisionItems } = decisions;
  const { mySummary, leaveError, myRequests, empTypeKey, empStart } = personal;
  const { counts, newApps } = hr;

  // เด็กฝึกงาน: หน้าหลัก = บันทึกเข้างาน + ความคืบหน้า (แทนการ์ดวันลา)
  const isIntern = empTypeKey === "intern" && !!ctx.employeeId;
  let internHome: any = null;
  if (isIntern) {
    const today = todayBangkok();
    const monthStart = today.slice(0, 7) + "-01";
    const [{ data: ev }, { data: emp }] = await Promise.all([
      supabase.from("intern_evaluations").select("status").eq("intern_id", ctx.employeeId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("employees").select("start_date, stipend_start_date, stipend_daily_rate").eq("id", ctx.employeeId).maybeSingle(),
    ]);
    const stipendStart = (emp as any)?.stipend_start_date ?? null;
    // DATA-14: ใช้ client ของผู้ใช้เหมือนเดิม (สิทธิ์ไม่เปลี่ยน) แต่ดึงเฉพาะช่วงคำนวณเบี้ยแบบแบ่งหน้า + 10 รายการล่าสุด
    const logSum = await loadInternLogSummary(supabase, ctx.employeeId!, { stipendStart, today, recent: 10 });
    const logDates = logSum.countDates;
    const rate = Number((emp as any)?.stipend_daily_rate) || DEFAULT_STIPEND;
    const start = (emp as any)?.start_date ?? empStart;
    const totalDays = stipendDays(logDates, stipendStart, today);
    const monthDays = stipendDays(logDates, stipendStart, today, monthStart);
    const daysSinceStart = start ? Math.max(0, Math.floor((Date.parse(today) - Date.parse(start)) / 86400000)) : 0;
    internHome = {
      todayDate: today,
      todayLog: logSum.todayLog?.content ?? "",
      recentLogs: logSum.recent,
      logsWarning: logSum.listWarning,
      todayWarning: logSum.todayWarning,
      stipend: {
        evalStatus: (ev as any)?.status ?? null,
        stipendStart,
        rate,
        monthDays,
        monthEarned: stipendAmount(monthDays, rate),
        totalDays,
        totalEarned: stipendAmount(totalDays, rate),
        warning: logSum.warning,
        daysSinceStart,
        evalDue: evalDueFromStart(start),
      },
    };
  }

  return (
    <div className="space-y-7">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {greet} 👋
        </h1>
        <p className="text-muted text-sm mt-1">ภาพรวมของวันนี้</p>
      </div>

      {/* B3: รอคุณตัดสินใจ — บนสุดใต้คำทักทาย (owner / HR / หัวหน้า) */}
      <DecisionInbox items={decisionItems} />

      <Link href="/calendar" className="card flex items-center justify-between gap-3 p-4 hover:bg-brand-soft/30 transition">
        <span className="flex items-center gap-3"><Icon name="CalendarDays" className="size-5 text-gold" /><span><span className="block font-semibold">ปฏิทิน &amp; วันหยุด</span><span className="block text-xs text-muted mt-1">วันหยุดบริษัท ประวัติการลา และข้อมูลสำหรับวางแผนชีวิต</span></span></span>
        <Icon name="ChevronRight" className="size-4 shrink-0" />
      </Link>

      {/* ทีมวันนี้ — ทุกคนเห็น (ใคร WFH / ออกกอง / ลา) */}
      <TeamTodayStatus />

      {/* HR / Owner overview */}
      {isHR && (
        <section>
          <h2 className="text-sm font-semibold text-muted mb-3">ภาพรวมทีม</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="พนักงานประจำ" value={counts.full_time} icon="Users" tone="brand" />
            <StatCard label="เด็กฝึกงาน" value={counts.intern} icon="GraduationCap" tone="grape" />
            <StatCard label="ทดลองงาน" value={counts.probation} icon="Clock" tone="amber" />
            <StatCard label="ฟรีแลนซ์" value={counts.freelance} icon="Briefcase" tone="sand" />
          </div>
          <PeopleTotalNote counts={counts} />
          <div className="grid sm:grid-cols-2 gap-3 mt-3">
            {/* only for those who can decide: people:view alone (e.g. finance) would always read 0 */}
            {canApproveLeave && (
              <Link href="/time-leave" data-pending-leave-card>
                <div className="card p-4 hover:shadow-pop transition flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="grid place-items-center size-10 rounded-xl bg-amber-soft text-[#9a6b06]">
                      <Icon name="CalendarClock" className="size-5" />
                    </div>
                    <div>
                      <div className="font-semibold">{pendingLeave} คำขอลา</div>
                      <div className="text-xs text-muted">รออนุมัติ</div>
                    </div>
                  </div>
                  <Icon name="ChevronRight" className="size-5 text-muted" />
                </div>
              </Link>
            )}
            {can(ctx, "applications", "view") && (
              <Link href="/applications">
                <div className="card p-4 hover:shadow-pop transition flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="grid place-items-center size-10 rounded-xl bg-grape-soft text-grape">
                      <Icon name="FileUser" className="size-5" />
                    </div>
                    <div>
                      <div className="font-semibold">{newApps} ใบสมัครใหม่</div>
                      <div className="text-xs text-muted">รอคัดกรอง</div>
                    </div>
                  </div>
                  <Icon name="ChevronRight" className="size-5 text-muted" />
                </div>
              </Link>
            )}
          </div>
        </section>
      )}

      {isIntern && internHome ? (
        <section>
          <Card>
            <h2 className="font-semibold mb-4 flex items-center gap-2">
              <Icon name="GraduationCap" className="size-5 text-grape" /> ฝึกงาน — บันทึกเข้างานประจำวัน
            </h2>
            <InternDailyLog {...internHome} />
          </Card>
        </section>
      ) : (
        <>
      {/* Personal */}
      <section className="grid lg:grid-cols-2 gap-5">
        <Card>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">วันลาคงเหลือ</h2>
            <Link href="/time-leave" className="text-xs font-semibold text-gold hover:underline">
              จัดการ →
            </Link>
          </div>
          {mySummary ? (
            <div className="space-y-3">
              {[
                { key: "annual", name: "พักร้อน", q: mySummary.annual, locked: mySummary.annual.locked },
                { key: "personal", name: "ลากิจ", q: mySummary.personal, locked: false },
              ].map(({ key, name, q, locked }) => {
                const pct = q.entitled ? ((q.entitled - q.available) / q.entitled) * 100 : 0;
                return (
                  <div key={key}>
                    <div className="flex justify-between text-sm mb-1">
                      <span>{name}</span>
                      {locked ? (
                        <span className="text-muted">ยังไม่มีสิทธิ์ · อีก {mySummary.annual.monthsToUnlock} เดือน</span>
                      ) : (
                        <span className="text-muted">
                          เหลือ <b className="text-ink">{q.available}</b> / {q.entitled} วัน
                        </span>
                      )}
                    </div>
                    {!locked && (
                      <div className="h-2 rounded-full bg-sand overflow-hidden">
                        <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(pct, 100)}%` }} />
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="flex justify-between text-sm">
                <span>ลาป่วย</span>
                <span className="text-muted">ใช้ไป <b className="text-ink">{mySummary.sick.used}</b> วัน · ได้ค่าจ้างไม่เกิน {mySummary.sick.cap} วัน</span>
              </div>
              <p className="text-xs text-muted">คงเหลือหักรายการรออนุมัติและรอยืนยันแล้ว ตัวเลขเดียวกับหน้าการลา</p>
            </div>
          ) : leaveError ? (
            <p role="alert" className="text-sm text-rose">ไม่สามารถโหลดวันลาคงเหลือได้ กรุณาลองใหม่อีกครั้ง</p>
          ) : (
            <p className="text-sm text-muted">ยังไม่มีข้อมูลวันลาในปีนี้</p>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">คำขอล่าสุดของฉัน</h2>
            <Link href="/time-leave" className="text-xs font-semibold text-gold hover:underline">
              ขอลา →
            </Link>
          </div>
          {myRequests.length ? (
            <div className="space-y-2">
              {myRequests.map((r) => {
                const sb = statusBadge(r.status);
                return (
                  <div key={r.id} className="flex items-center justify-between rounded-xl bg-sand/40 px-3 py-2.5">
                    <div className="text-sm">
                      <div className="font-medium">{r.leave_types?.name}</div>
                      <div className="text-xs text-muted">
                        {formatThaiDate(r.start_date)} – {formatThaiDate(r.end_date)}
                      </div>
                    </div>
                    <Badge tone={sb.tone}>{sb.label}</Badge>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState icon="CalendarPlus" title="ยังไม่มีคำขอ" subtitle="กดปุ่ม 'ขอลา' เพื่อเริ่มต้น" />
          )}
        </Card>
      </section>

      {/* Leave balances + rules */}
      {ctx.employeeId && (
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-muted">วันลาคงเหลือของฉัน</h2>
          <LeaveBalances employeeId={ctx.employeeId} startDate={empStart} employmentTypeKey={empTypeKey} />
          <LeavePolicyGuide />
        </section>
      )}
        </>
      )}

      {ctx.isOwner && (
        <Link href="/owner">
          <div className="card p-5 bg-ink text-paper hover:shadow-pop transition flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Icon name="Crown" className="size-6 text-brand" />
              <div>
                <div className="font-bold">Owner Room</div>
                <div className="text-sm text-paper/60">ภาพรวมบริษัทแบบเรียลไทม์สำหรับเจ้าของ</div>
              </div>
            </div>
            <Icon name="ArrowRight" className="size-5" />
          </div>
        </Link>
      )}
    </div>
  );
}
