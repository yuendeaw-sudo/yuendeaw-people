"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { Badge, statusBadge } from "@/components/ui";
import { formatThaiDate, formatTHB } from "@/lib/utils";
import { workModeLabel } from "@/lib/phase2-labels";
import { computeSSO } from "@/lib/payroll";
import { CompAdjustForm } from "@/components/people/CompAdjustForm";
import { OtRateForm } from "@/components/people/OtRateForm";
import { CompDayOffGrant } from "@/components/leave/CompDayOffGrant";
import { otRate, DEFAULT_OT_RATE } from "@/lib/ot";
import { EmployeeDocuments } from "@/components/people/EmployeeDocuments";
import { InternEvaluation } from "@/components/intern/InternEvaluation";
import { LogWarning } from "@/components/intern/LogWarning";
import { FOCUS_EVENT } from "@/components/people/ReminderFocusBanner";
import { FOCUS_TARGET } from "@/lib/reminder-focus";

type Tab = { key: string; label: string; icon: string };

const MASK = "••••••";

function Row({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-0.5 py-2 border-b border-sand/50 last:border-0">
      <span className="text-sm text-muted w-44 shrink-0">{label}</span>
      <span className="text-sm font-medium">{value || <span className="text-muted">—</span>}</span>
    </div>
  );
}

function Block({
  title,
  icon,
  editHref,
  children,
  right,
}: {
  title: string;
  icon: string;
  editHref?: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-6 last:mb-0">
      <div className="flex items-center gap-2 mb-2">
        <Icon name={icon} className="size-4 text-gold" />
        <h3 className="font-semibold">{title}</h3>
        {editHref && (
          <Link href={editHref} className="text-xs font-semibold text-gold hover:underline flex items-center gap-1">
            <Icon name="Pencil" className="size-3" /> แก้ไข
          </Link>
        )}
        {right && <div className="ml-auto">{right}</div>}
      </div>
      <div>{children}</div>
    </div>
  );
}

const AUDIT_LABEL: Record<string, { label: string; icon: string; tone: string }> = {
  self_update_profile: { label: "พนักงานแก้ข้อมูลติดต่อ", icon: "Pencil", tone: "grape" },
  self_update_avatar: { label: "พนักงานเปลี่ยนรูปโปรไฟล์", icon: "Camera", tone: "grape" },
  self_upload_document: { label: "พนักงานอัปโหลดเอกสาร", icon: "FileUp", tone: "grape" },
  self_delete_document: { label: "พนักงานลบเอกสาร", icon: "FileX", tone: "grape" },
  upload_document: { label: "เพิ่มเอกสาร (HR)", icon: "FileUp", tone: "sand" },
  delete_document: { label: "ลบเอกสาร (HR)", icon: "FileX", tone: "sand" },
  view_salary: { label: "เปิดดูค่าตอบแทน", icon: "Eye", tone: "sand" },
  adjust_compensation: { label: "ปรับเงินเดือน", icon: "TrendingUp", tone: "mint" },
  offboard: { label: "บันทึกการออกจากงาน", icon: "LogOut", tone: "rose" },
  convert_employment: { label: "ปรับรูปแบบการจ้าง", icon: "Repeat", tone: "amber" },
  reactivate: { label: "นำกลับเข้าทำงาน", icon: "RotateCcw", tone: "mint" },
};

export function EmployeeTabs({
  e,
  comp,
  documents,
  canSensitive,
  editHref,
  auditLogs = [],
  intern = null,
  isOwner = false,
  compDays = [],
  initialTab = "personal",
  highlight = null,
}: {
  e: any;
  comp: any[] | null;
  documents: any[];
  canSensitive: boolean;
  editHref: string | null;
  auditLogs?: any[];
  intern?: any;
  isOwner?: boolean;
  compDays?: any[];
  /** PPL-84: เปิดจากอีเมล/กระดิ่ง → เปิดแท็บที่ต้องทำให้เอง (?eval= → ฝึกงาน · ?probation= → การจ้างงาน) */
  initialTab?: string;
  /** PPL-84: จุดที่ใส่กรอบเหลืองกะพริบ (เฉพาะเรื่องที่ยังต้องทำ) */
  highlight?: "eval" | "employment" | null;
}) {
  const [tab, setTab] = useState(initialTab);
  const barRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  // มือถือ: เลื่อนแถบแท็บให้แท็บที่เปิดให้เองอยู่ในจอ (เลื่อนแนวนอนอย่างเดียว ไม่ดึงหน้าลง)
  useEffect(() => {
    const bar = barRef.current;
    const btn = activeRef.current;
    if (!bar || !btn || initialTab === "personal") return;
    bar.scrollLeft = Math.max(0, btn.offsetLeft - (bar.clientWidth - btn.clientWidth) / 2);
  }, [initialTab]);

  // ปุ่มในแถบแจ้งด้านบนสั่งเปิดแท็บกลับมา ถ้าผู้ใช้สลับแท็บไปแล้ว
  useEffect(() => {
    const onFocus = (ev: Event) => {
      const t = (ev as CustomEvent<string>).detail;
      if (typeof t === "string") setTab(t);
    };
    window.addEventListener(FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(FOCUS_EVENT, onFocus);
  }, []);
  const mark = (key: "eval" | "employment") => (highlight === key ? "reminder-target reminder-glow" : undefined);
  const [reveal, setReveal] = useState(false);

  const ec = e.emergency_contact ?? {};
  const latestComp = comp?.[0];
  const salaryNum = latestComp ? Number(latestComp.amount) : null;
  const ssoEnrolled = (e.social_security ?? "enrolled") !== "not_enrolled";

  const TABS: Tab[] = [
    { key: "personal", label: "ข้อมูลพนักงาน", icon: "IdCard" },
    { key: "employment", label: "การจ้างงาน", icon: "BriefcaseBusiness" },
    { key: "comp", label: "เงินเดือน/ค่าจ้าง", icon: "Wallet" },
    { key: "documents", label: "เอกสารสำคัญ", icon: "FileText" },
    ...(intern ? [{ key: "intern", label: "ฝึกงาน", icon: "GraduationCap" }] : []),
    { key: "history", label: "ประวัติ", icon: "History" },
  ];

  const onTabKey = (ev: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.key === tab);
    const next =
      ev.key === "ArrowRight" ? (i + 1) % TABS.length
      : ev.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
      : ev.key === "Home" ? 0
      : ev.key === "End" ? TABS.length - 1
      : -1;
    if (next < 0) return;
    ev.preventDefault();
    setTab(TABS[next].key);
    document.getElementById(`employee-tab-${TABS[next].key}`)?.focus();
  };

  const sens = (v: any) => (canSensitive ? v : <span className="text-muted italic text-xs">เฉพาะผู้มีสิทธิ์</span>);

  return (
    <div className="card overflow-hidden">
      {/* tab bar */}
      {/* PPL-97: แท็บแบบ ARIA ครบ (tablist/tab/tabpanel + aria-selected) · ลูกศรซ้าย/ขวา Home End สลับแท็บ */}
      <div ref={barRef} role="tablist" aria-label="ข้อมูลพนักงาน" onKeyDown={onTabKey} className="flex gap-1 overflow-x-auto border-b border-sand/70 px-2 pt-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            ref={tab === t.key ? activeRef : undefined}
            id={`employee-tab-${t.key}`}
            role="tab"
            aria-selected={tab === t.key}
            aria-controls="employee-tabpanel"
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium rounded-t-xl whitespace-nowrap transition ${
              tab === t.key ? "bg-brand-soft text-gold" : "text-muted hover:text-ink hover:bg-sand/40"
            }`}
          >
            <Icon name={t.icon} className="size-4" /> {t.label}
          </button>
        ))}
      </div>

      <div className="p-5" id="employee-tabpanel" role="tabpanel" aria-labelledby={`employee-tab-${tab}`}>
        {/* PERSONAL */}
        {tab === "personal" && (
          <>
            <Block title="ข้อมูลพื้นฐาน" icon="IdCard" editHref={editHref ?? undefined}>
              <Row label="รหัสพนักงาน" value={e.employee_code} />
              <Row label="ชื่อ-นามสกุล" value={`${e.first_name} ${e.last_name ?? ""}`} />
              <Row label="ชื่อเล่น" value={e.nickname} />
              <Row label="ชื่อ-นามสกุล (EN)" value={[e.first_name_en, e.last_name_en].filter(Boolean).join(" ") || null} />
              <Row label="ชื่อเล่น (EN)" value={e.nickname_en} />
              <Row label="เลขบัตรประชาชน" value={sens(e.national_id)} />
              <Row label="เลขหนังสือเดินทาง" value={sens(e.passport_no)} />
              <Row label="วันเกิด" value={canSensitive ? (e.birth_date ? formatThaiDate(e.birth_date) : null) : sens(null)} />
            </Block>
            <Block title="ข้อมูลการติดต่อ" icon="Phone" editHref={editHref ?? undefined}>
              <Row label="เบอร์มือถือ" value={e.phone} />
              <Row label="อีเมล" value={e.email} />
              <Row label="Line ID" value={e.line_id} />
              <Row label="ที่อยู่" value={e.address} />
              <Row label="ผู้ติดต่อฉุกเฉิน" value={ec.name} />
              <Row label="เบอร์ติดต่อฉุกเฉิน" value={ec.phone} />
              <Row label="ความสัมพันธ์" value={ec.relation} />
            </Block>
          </>
        )}

        {/* EMPLOYMENT */}
        {tab === "employment" && (
          <div id={FOCUS_TARGET.employment} className={mark("employment")}>
          <Block title="ข้อมูลการจ้างงาน" icon="BriefcaseBusiness" editHref={editHref ?? undefined}>
            <Row label="วันที่เริ่มงาน" value={formatThaiDate(e.start_date)} />
            <Row label="รูปแบบการจ้างงาน" value={e.employment_types?.name} />
            <Row
              label="สถานะ"
              value={(() => {
                const sb = statusBadge(e.status);
                return <Badge tone={sb.tone}>{sb.label}</Badge>;
              })()}
            />
            <Row label="แผนก" value={e.departments?.name} />
            <Row label="ทีม" value={e.teams?.name} />
            <Row label="ตำแหน่ง" value={e.position_title} />
            <Row label="หัวหน้างาน" value={e.manager?.nickname || e.manager?.first_name} />
            <Row label="รูปแบบการทำงาน" value={workModeLabel(e.work_mode)} />
            <Row label="สิ้นสุดทดลองงาน" value={e.probation_end_date ? formatThaiDate(e.probation_end_date) : null} />
          </Block>
          </div>
        )}

        {/* COMP */}
        {tab === "comp" &&
          (canSensitive ? (
            <>
              <Block
                title="เงินเดือน / ค่าตอบแทน"
                icon="Wallet"
                editHref={editHref ?? undefined}
                right={
                  <button onClick={() => setReveal((r) => !r)} className="text-muted hover:text-ink" title={reveal ? "ซ่อน" : "เปิดดู"}>
                    <Icon name={reveal ? "EyeOff" : "Eye"} className="size-4" />
                  </button>
                }
              >
                <Row label="ประเภทพนักงาน" value={(e as any).employment_types?.name} />
                <Row
                  label="สิทธิ์ประกันสังคม"
                  value={
                    ssoEnrolled ? (
                      <span className="text-mint">ขึ้นสิทธิ์ประกันสังคม</span>
                    ) : (
                      <span className="text-muted">ไม่ขึ้นประกันสังคม</span>
                    )
                  }
                />
                <div className="rounded-xl2 bg-sand/40 p-4 my-3">
                  <div className="text-xs text-muted">เงินเดือน / ค่าตอบแทนปัจจุบัน</div>
                  <div className="text-3xl font-extrabold mt-1">
                    {reveal ? formatTHB(salaryNum) : MASK}
                    {latestComp && <span className="text-sm font-normal text-muted"> / {latestComp.comp_type}</span>}
                  </div>
                </div>
                <Row
                  label="ประกันสังคม (ต่อเดือน)"
                  value={ssoEnrolled ? (reveal ? formatTHB(computeSSO(salaryNum)) : MASK) : "—"}
                />
                <Row
                  label="หัก ณ ที่จ่าย"
                  value={
                    Number(e.withholding_tax) > 0 ? (
                      <span className="text-gold">หัก ณ ที่จ่าย (3%)</span>
                    ) : (
                      <span className="text-muted">ไม่หัก</span>
                    )
                  }
                />
                <Row
                  label="เรตค่า OT (ต่อครั้ง)"
                  value={
                    <div className="flex items-center gap-2">
                      <span>
                        {e.ot_rate != null ? (
                          formatTHB(otRate(e.ot_rate))
                        ) : (
                          <span className="text-muted">{formatTHB(DEFAULT_OT_RATE)} (ค่าเริ่มต้น)</span>
                        )}
                      </span>
                      {isOwner && <OtRateForm employeeId={e.id} current={e.ot_rate} />}
                    </div>
                  }
                />
                <div className="h-px bg-sand/60 my-3" />
                <Row label="ธนาคาร" value={e.bank_name} />
                <Row label="เลขที่บัญชี" value={e.bank_account ? (reveal ? e.bank_account : MASK) : null} />
                <Row label="ประเภทบัญชี" value={e.bank_account_type} />
                <Row label="สาขา" value={e.bank_branch} />
              </Block>
              <Block
                title="ประวัติการปรับเพิ่ม / ลดเงินเดือน"
                icon="History"
                right={editHref ? <CompAdjustForm employeeId={e.id} /> : undefined}
              >
                {comp && comp.length > 0 ? (
                  <div className="space-y-2">
                    {comp.map((c, i) => {
                      const older = comp[i + 1]; // list is newest-first
                      const delta = older ? Number(c.amount) - Number(older.amount) : 0;
                      return (
                        <div key={i} className="flex items-center justify-between rounded-xl bg-sand/40 px-3 py-2 text-sm">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold">{reveal ? formatTHB(Number(c.amount)) : MASK}</span>
                            {reveal && delta !== 0 && (
                              <span
                                className={`chip text-[11px] ${
                                  delta > 0 ? "bg-mint-soft text-mint" : "bg-rose-soft text-rose"
                                }`}
                              >
                                {delta > 0 ? "▲ ปรับเพิ่ม" : "▼ ปรับลด"} {formatTHB(Math.abs(delta))}
                              </span>
                            )}
                            {!older && <span className="chip text-[11px] bg-sand text-muted">เริ่มต้น</span>}
                          </div>
                          <span className="text-xs text-muted">
                            {c.comp_type} · ตั้งแต่ {formatThaiDate(c.effective_date)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-muted">ยังไม่มีประวัติการปรับเงินเดือน — กด “ปรับเงินเดือน” เพื่อเพิ่ม</p>
                )}
              </Block>

              {isOwner && (
                <Block
                  title="วันหยุดสะสมจากการทุ่มเท"
                  icon="Palmtree"
                  right={
                    <CompDayOffGrant
                      fixedEmployee={{ id: e.id, name: e.nickname || e.first_name }}
                    />
                  }
                >
                  <div className="rounded-xl2 bg-mint-soft/40 p-4 mb-3">
                    <div className="text-xs text-muted">รวมวันหยุดสะสมที่ให้ไปแล้ว</div>
                    <div className="text-3xl font-extrabold text-mint mt-1">
                      {(() => {
                        const t = (compDays ?? []).reduce((s: number, g: any) => s + Number(g.days || 0), 0);
                        return t % 1 === 0 ? t : t.toFixed(1);
                      })()}
                      <span className="text-base font-normal text-muted"> วัน</span>
                    </div>
                  </div>
                  {compDays && compDays.length > 0 ? (
                    <div className="space-y-2">
                      {compDays.map((g: any) => (
                        <div key={g.id} className="flex items-center gap-3 rounded-xl bg-sand/40 px-3 py-2 text-sm">
                          <Icon name="Gift" className="size-4 text-mint shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium">
                              +{g.days % 1 === 0 ? g.days : Number(g.days).toFixed(1)} วัน
                              {g.work_date ? (
                                <span className="text-muted font-normal"> · จากงานวันที่ {formatThaiDate(g.work_date)}</span>
                              ) : null}
                            </div>
                            {g.note && <div className="text-xs text-muted italic">“{g.note}”</div>}
                          </div>
                          {g.hours ? <span className="text-[11px] text-muted">{Number(g.hours)} ชม.</span> : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted">ยังไม่เคยให้วันหยุดสะสม — กด “ให้วันหยุดสะสม” เพื่อให้น้องคนนี้</p>
                  )}
                </Block>
              )}
            </>
          ) : (
            <div className="text-center py-12">
              <div className="mx-auto grid place-items-center size-14 rounded-2xl bg-sand text-muted mb-3">
                <Icon name="Lock" className="size-6" />
              </div>
              <p className="font-semibold">ข้อมูลค่าตอบแทนถูกจำกัดสิทธิ์</p>
              <p className="text-sm text-muted mt-1">เห็นได้เฉพาะ Owner / HR / Finance</p>
            </div>
          ))}

        {/* DOCUMENTS */}
        {tab === "documents" && (
          <Block title="เอกสารสำคัญพนักงาน" icon="FileText">
            <EmployeeDocuments
              employeeId={e.id}
              initialDocs={documents}
              canEdit={!!editHref}
              canView={canSensitive}
            />
          </Block>
        )}

        {/* INTERN */}
        {tab === "intern" && intern && (
          <Block title="ฝึกงาน — ความคืบหน้า & เบี้ยฝึก" icon="GraduationCap">
            <div
              id={intern.canEvaluate ? undefined : FOCUS_TARGET.eval}
              className={`rounded-xl2 bg-sand/40 p-4 mb-4 grid sm:grid-cols-2 gap-3 text-sm ${intern.canEvaluate ? "" : mark("eval") ?? ""}`}
            >
              <div>
                <div className="text-xs text-muted">สถานะประเมิน</div>
                <div className="font-semibold">
                  {intern.stage === "passed" ? (
                    <span className="text-mint">ผ่านสมบูรณ์</span>
                  ) : intern.stage === "mentor_passed" ? (
                    <span className="text-amber-ink">พี่เลี้ยงผ่านแล้ว · รอเจ้าของอนุมัติ</span>
                  ) : intern.stage === "failed" ? (
                    <span className="text-rose">ไม่ผ่าน</span>
                  ) : (
                    <span className="text-gold">รอพี่เลี้ยงประเมิน</span>
                  )}
                </div>
                {intern.dueDate && !intern.stipend.stipendStart && (
                  <div className="text-xs text-muted">กำหนดประเมิน {formatThaiDate(intern.dueDate)}</div>
                )}
                {intern.mentorName && <div className="text-xs text-muted">พี่เลี้ยง: {intern.mentorName}</div>}
              </div>
              <div>
                <div className="text-xs text-muted">เบี้ยฝึก ({formatTHB(intern.stipend.rate)}/วัน)</div>
                <div className="font-semibold">
                  เดือนนี้ {intern.stipend.monthDays} วัน · {formatTHB(intern.stipend.monthEarned)}
                </div>
                <div className="text-xs text-muted">
                  รวม {intern.stipend.totalDays} วัน · {formatTHB(intern.stipend.totalEarned)}
                </div>
                {intern.stipend.warning && (
                  <LogWarning className="mt-1">{intern.stipend.warning}</LogWarning>
                )}
              </div>
            </div>

            {intern.canEvaluate ? (
              <div id={FOCUS_TARGET.eval} className={`mb-5 ${mark("eval") ?? ""}`}>
                <InternEvaluation employeeId={intern.employeeId} defaultStipendStart={intern.dueDate} label={intern.evalLabel} />
              </div>
            ) : intern.stage !== "passed" && !intern.mentorPassed ? (
              <p className="text-xs text-muted rounded-xl bg-sand/40 px-3 py-2 mb-5">
                ⏳ รอพี่เลี้ยง (หัวหน้างาน) ประเมินก่อน จึงจะอนุมัติได้
              </p>
            ) : null}

            <h4 className="text-sm font-semibold text-muted mb-2">บันทึกประจำวัน ({(intern.logTotal ?? intern.logs.length).toLocaleString("th-TH")})</h4>
            {intern.logsWarning && (
              <LogWarning testId="intern-logs-warning" className="mb-2">{intern.logsWarning}</LogWarning>
            )}
            {intern.logs.length ? (
              <div className="space-y-2">
                {intern.logs.map((l: any) => (
                  <div key={l.log_date} className="rounded-xl bg-sand/40 px-3 py-2">
                    <div className="text-xs font-medium text-gold">{formatThaiDate(l.log_date)}</div>
                    <div className="text-sm whitespace-pre-wrap">{l.content}</div>
                  </div>
                ))}
                {(intern.logTotal ?? 0) > intern.logs.length && (
                  <p className="text-xs text-muted px-1">แสดง {intern.logs.length.toLocaleString("th-TH")} รายการล่าสุด จากทั้งหมด {intern.logTotal.toLocaleString("th-TH")} รายการ</p>
                )}
              </div>
            ) : intern.logsWarning ? null /* RAINBOW I6: โหลดไม่สำเร็จ ≠ ยังไม่มีบันทึก (กล่องเตือนบอกแล้ว) */ : (
              <p className="text-sm text-muted">ยังไม่มีบันทึกประจำวัน</p>
            )}
          </Block>
        )}

        {/* HISTORY */}
        {tab === "history" && (
          <Block title="ประวัติการเปลี่ยนแปลง" icon="History">
            <div className="space-y-3">
              <div className="flex gap-3">
                <div className="grid place-items-center size-7 rounded-full bg-mint-soft text-mint shrink-0">
                  <Icon name="UserPlus" className="size-3.5" />
                </div>
                <div className="text-sm">
                  <div className="font-medium">เพิ่มเข้าระบบ</div>
                  <div className="text-xs text-muted">{formatThaiDate(e.created_at)}</div>
                </div>
              </div>
              {canSensitive &&
                comp?.map((c, i) => (
                  <div key={i} className="flex gap-3">
                    <div className="grid place-items-center size-7 rounded-full bg-brand-soft text-gold shrink-0">
                      <Icon name="Wallet" className="size-3.5" />
                    </div>
                    <div className="text-sm">
                      <div className="font-medium">ปรับค่าตอบแทน → {reveal ? formatTHB(Number(c.amount)) : MASK}</div>
                      <div className="text-xs text-muted">มีผล {formatThaiDate(c.effective_date)}</div>
                    </div>
                  </div>
                ))}
              {/* Real audit trail — who changed what (HR/owner only) */}
              {auditLogs.map((a) => {
                const m = AUDIT_LABEL[a.action] ?? { label: a.action, icon: "Activity", tone: "sand" };
                const changed = a.meta?.changed as string[] | undefined;
                const detail = a.meta?.title || changed?.join(", ") || "";
                return (
                  <div key={a.id} className="flex gap-3">
                    <div className="grid place-items-center size-7 rounded-full bg-grape-soft text-grape shrink-0">
                      <Icon name={m.icon} className="size-3.5" />
                    </div>
                    <div className="text-sm">
                      <div className="font-medium">{m.label}</div>
                      <div className="text-xs text-muted">
                        {a.actor_email || "ระบบ"} · {formatThaiDate(a.created_at)}
                        {detail ? ` · ${detail}` : ""}
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="flex gap-3">
                <div className="grid place-items-center size-7 rounded-full bg-sand text-muted shrink-0">
                  <Icon name="RefreshCw" className="size-3.5" />
                </div>
                <div className="text-sm">
                  <div className="font-medium">อัปเดตล่าสุด</div>
                  <div className="text-xs text-muted">{formatThaiDate(e.updated_at)}</div>
                </div>
              </div>
            </div>
            {!auditLogs.length && (
              <p className="text-[11px] text-muted mt-4">ยังไม่มีบันทึกการแก้ไขจากระบบ</p>
            )}
          </Block>
        )}
      </div>
    </div>
  );
}
