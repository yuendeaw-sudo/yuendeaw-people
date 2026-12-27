import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Avatar, Badge, statusBadge, EmptyState, PageHeader } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { EmployeeTabs } from "@/components/people/EmployeeTabs";
import { QuestEvidence } from "@/components/quests/QuestEvidence";
import { InviteButton } from "@/components/people/InviteButton";
import { EmployeeStatusActions } from "@/components/people/EmployeeStatusActions";
import { JobDescriptionCard } from "@/components/people/JobDescriptionCard";
import { stipendDays, stipendAmount, evalDueFromStart, internEvalState, DEFAULT_STIPEND } from "@/lib/intern";
import { loadInternLogSummary } from "@/lib/intern-logs";
import { platformOf } from "@/lib/social";
import { EmployeeLeaveSummary } from "@/components/leave/EmployeeLeaveSummary";
import { tenureLabel, todayBangkok } from "@/lib/utils";
import { parseReminderFocus, reminderFocusBanner, reminderFocusTab, FOCUS_TARGET } from "@/lib/reminder-focus";
import { ReminderFocusBanner } from "@/components/people/ReminderFocusBanner";

const tenure = tenureLabel; // อายุงานตามวันที่ไทย (DATA-09)

export default async function EmployeeDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  // PPL-84: เปิดจากอีเมลสรุปเช้า / กระดิ่ง (?eval= / ?probation= [&from=email])
  const focus = parseReminderFocus(await searchParams);
  const ctx = (await getAccessContext())!;
  if (!can(ctx, "people", "view")) redirect("/dashboard");
  const supabase = await createClient();
  const canSensitive = can(ctx, "people", "sensitive_view");

  const { data: emp } = await supabase
    .from("employees")
    .select(
      "*, employment_types(name, key), departments(name), teams(name), manager:manager_id(first_name, nickname)"
    )
    .eq("id", id)
    .maybeSingle();

  if (!emp) {
    return (
      <div>
        <PageHeader title="ไม่พบข้อมูล" icon="UserX" />
        <EmptyState icon="UserX" title="ไม่พบบุคคลากรนี้" />
      </div>
    );
  }

  let comp: any[] | null = null;
  if (canSensitive) {
    const { data } = await supabase
      .from("employee_compensation")
      .select("comp_type, amount, currency, effective_date")
      .eq("employee_id", id)
      .order("effective_date", { ascending: false });
    comp = data ?? [];
  }

  const { data: docs } = await supabase
    .from("documents")
    .select("id, title, doc_type, storage_path, external_url, created_at")
    .eq("employee_id", id)
    .order("created_at", { ascending: false });

  // audit trail for this employee — who changed what (HR/owner only)
  let auditLogs: any[] = [];
  if (canSensitive) {
    const admin = createAdminClient();
    const { data } = await admin
      .from("audit_logs")
      .select("id, action, actor_email, meta, created_at")
      .eq("entity_id", id)
      .neq("action", "view_salary") // ไม่แสดง log การเปิดดูค่าตอบแทน (รก ไม่จำเป็น)
      .order("created_at", { ascending: false })
      .limit(30);
    auditLogs = data ?? [];
  }

  // วันหยุดสะสม (change day off) — owner ดู/ให้รายคน
  let compDays: any[] = [];
  let socialAccess: any[] = [];
  if (ctx.isOwner) {
    const admin = createAdminClient();
    const [{ data: cd }, { data: social }] = await Promise.all([
      admin
        .from("comp_day_off")
        .select("id, days, hours, work_date, note, created_at")
        .eq("employee_id", id)
        .order("created_at", { ascending: false }),
      admin.from("social_accounts").select("id, platform, name, owner_id, admin_ids"),
    ]);
    compDays = cd ?? [];
    // บัญชีโซเชียลที่คนนี้เป็นผู้ดูแล หรือมีสิทธิ์ admin (ใช้ตอน offboarding)
    socialAccess = (social ?? []).filter(
      (s: any) => s.owner_id === id || (Array.isArray(s.admin_ids) && s.admin_ids.includes(id))
    );
  }

  const sb = statusBadge(emp.status);
  const et = (emp as any).employment_types;
  const editHref = can(ctx, "people", "edit") ? `/people/${id}/edit` : null;

  // ฝึกงาน: logs + ประเมิน + เบี้ยฝึก (เฉพาะน้องฝึก)
  let intern: any = null;
  if (et?.key === "intern") {
    const admin = createAdminClient();
    const today = todayBangkok();
    const stipendStart = (emp as any).stipend_start_date ?? null;
    // DATA-14: 30 รายการล่าสุด + ยอดรวมจาก count + วันที่ในช่วงคำนวณเบี้ยแบบแบ่งหน้า (ไม่ถูกตัดที่ 1,000 แถว)
    const [logSum, { data: evals }] = await Promise.all([
      loadInternLogSummary(admin, id, { stipendStart, today, recent: 30 }),
      admin.from("intern_evaluations").select("evaluator_id, status, score, comment, evaluated_at").eq("intern_id", id).order("created_at", { ascending: false }),
    ]);
    const logDates = logSum.countDates;
    const rate = Number((emp as any).stipend_daily_rate) || DEFAULT_STIPEND;
    const monthStart = today.slice(0, 7) + "-01";
    const totalDays = stipendDays(logDates, stipendStart, today);
    const monthDays = stipendDays(logDates, stipendStart, today, monthStart);
    const evState = internEvalState({
      stipendStart,
      managerId: (emp as any).manager_id ?? null,
      evals: (evals ?? []).map((e: any) => ({ evaluator_id: e.evaluator_id, status: e.status })),
      isOwner: ctx.isOwner,
      isPeopleEdit: can(ctx, "people", "edit"),
      myEmployeeId: ctx.employeeId,
    });
    intern = {
      employeeId: id,
      logs: logSum.recent,
      logTotal: logSum.total,
      logsWarning: logSum.listWarning,
      evals: evals ?? [],
      stage: evState.stage,
      dueDate: evalDueFromStart((emp as any).start_date),
      mentorName: (emp as any).manager?.nickname || (emp as any).manager?.first_name || null,
      canEvaluate: evState.canEvaluate,
      evalLabel: evState.evalLabel,
      mentorPassed: evState.mentorPassed,
      stipend: {
        stipendStart,
        rate,
        monthDays,
        monthEarned: stipendAmount(monthDays, rate),
        totalDays,
        totalEarned: stipendAmount(totalDays, rate),
        warning: logSum.warning,
      },
    };
  }

  // PPL-84: แถบแจ้งด้านบน + แท็บที่เปิดให้เอง + จุดที่ใส่กรอบเหลือง
  const canManageStatus = !!editHref && ctx.isOwner;
  const banner = reminderFocusBanner(focus, { todayYmd: todayBangkok(), employee: emp, intern, canManageStatus });
  const initialTab = banner ? banner.tab : reminderFocusTab(focus, !!intern);
  const highlight =
    banner?.tone === "todo" && banner.targetId === FOCUS_TARGET.eval ? "eval" : banner?.tone === "todo" && banner.targetId === FOCUS_TARGET.employment ? "employment" : null;
  const highlightStatus = banner?.tone === "todo" && banner.targetId === FOCUS_TARGET.probation;

  // Job Description: owner / people:edit / หัวหน้างานของคนนี้ แก้ได้ · owner ส่งต่อได้
  const canEditJD = ctx.isOwner || can(ctx, "people", "edit") || (emp as any).manager_id === ctx.employeeId;
  let jdTargets: { id: string; name: string }[] = [];
  if (ctx.isOwner) {
    const { data: list } = await supabase
      .from("employees")
      .select("id, first_name, nickname")
      .neq("id", id)
      .order("first_name");
    jdTargets = (list ?? []).map((e: any) => ({ id: e.id, name: e.nickname || e.first_name }));
  }

  return (
    <div>
      <Link href="/people" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink mb-4">
        <Icon name="ChevronLeft" className="size-4" /> ย้อนกลับ: รายชื่อพนักงาน
      </Link>

      {/* header card */}
      <div className="card p-5 mb-5">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={emp.nickname || emp.first_name} src={emp.avatar_url} size={76} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold">
                {emp.first_name} {emp.last_name}
                {emp.nickname && <span className="text-muted font-medium"> ({emp.nickname})</span>}
              </h1>
              <Badge tone={sb.tone}>{sb.label}</Badge>
            </div>
            <div className="text-sm text-muted mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
              {emp.employee_code && <span>{emp.employee_code}</span>}
              {(emp as any).departments?.name && <span>แผนก {(emp as any).departments.name}</span>}
              {emp.position_title && <span>{emp.position_title}</span>}
              {et && <span>{et.name}</span>}
              {tenure(emp.start_date) && <span>· อยู่กับเรา {tenure(emp.start_date)}</span>}
            </div>
          </div>
          {editHref && (
            <div className="flex flex-col items-end gap-2">
              <Link href={editHref} className="btn-outline">
                <Icon name="Pencil" className="size-4" /> แก้ไข
              </Link>
              <InviteButton
                employeeId={emp.id}
                email={emp.email ?? null}
                hasAccount={!!emp.user_id}
                invitedAt={emp.invited_at ?? null}
              />
              {ctx.isOwner && (
                <div id={FOCUS_TARGET.probation} className={highlightStatus ? "reminder-target reminder-glow" : undefined}>
                  <EmployeeStatusActions
                    employeeId={emp.id}
                    isIntern={et?.key === "intern"}
                    status={emp.status}
                    name={emp.nickname || emp.first_name}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {banner && <ReminderFocusBanner banner={banner} />}

      <EmployeeLeaveSummary employeeId={id} startDate={emp.start_date} employmentTypeKey={et?.key} />

      <div className="mb-5">
        <JobDescriptionCard
          employeeId={id}
          initialContent={(emp as any).job_description ?? null}
          canEdit={canEditJD}
          canTransfer={ctx.isOwner}
          transferTargets={jdTargets}
        />
      </div>

      <QuestEvidence employeeId={id} />

      {ctx.isOwner && socialAccess.length > 0 && (
        <div className="card p-5 mb-5 border-amber-soft">
          <h2 className="font-semibold text-base mb-1 flex items-center gap-2">
            <Icon name="ShieldAlert" className="size-4 text-amber-ink" /> สิทธิ์บัญชีโซเชียลที่ถืออยู่
          </h2>
          <p className="text-sm text-muted mb-3">เช็กตอนพนักงานออก — ต้องถอนสิทธิ์/เปลี่ยนรหัสบัญชีเหล่านี้</p>
          <div className="flex flex-wrap gap-2">
            {socialAccess.map((s: any) => {
              const role = s.owner_id === id ? "ผู้ดูแล" : "admin";
              return (
                <span key={s.id} className="chip bg-sand text-ink">
                  {platformOf(s.platform).emoji} {s.name}
                  <span className="text-muted"> · {role}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      <EmployeeTabs e={emp} comp={comp} documents={docs ?? []} canSensitive={canSensitive} editHref={editHref} auditLogs={auditLogs} intern={intern} isOwner={ctx.isOwner} compDays={compDays} initialTab={initialTab} highlight={highlight} />
    </div>
  );
}
// PPL-96 temporary line: proves the workflow path filter matches app/(app)/people/[id]/ (removed in the next commit)
