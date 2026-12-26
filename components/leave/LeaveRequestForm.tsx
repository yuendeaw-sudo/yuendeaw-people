"use client";


import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/Icon";
import { compressImage } from "@/lib/image";
import { bangkokToday, countLeaveDays, leaveQuotaMessage, singleWeekendDay, type LeaveLimits } from "@/lib/leave";
import { leaveBalanceLine } from "@/lib/leave-hint";
import { Modal, ModalTitle } from "@/components/Modal";
import { friendlyError, responseFailure } from "@/lib/friendly-error";
import { announceSuccess } from "@/components/StatusToast";
import { formatThaiDate } from "@/lib/utils";
import { useOpenFormRequest } from "@/lib/open-form";

type LeaveType = { id: string; name: string; key?: string; requires_evidence?: boolean };

export function LeaveRequestForm({
  leaveTypes,
  employeeId,
  limits,
  hideTriggerOnMobile = false,
  limitsError = false,
}: {
  leaveTypes: LeaveType[];
  employeeId: string;
  limits?: LeaveLimits | null;
  /** C1: หน้า /time-leave มีปุ่มทางลัด "ขอลา" บนมือถือแล้ว จึงซ่อนปุ่มนี้ที่ <640px */
  hideTriggerOnMobile?: boolean;
  /** Quota could not be loaded: the form cannot check remaining days, so it says so. */
  limitsError?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useOpenFormRequest("leave", () => setOpen(true));
  const uid = useId();
  const ids = { type: `${uid}-type`, start: `${uid}-start`, end: `${uid}-end`, reason: `${uid}-reason`, file: `${uid}-file` };
  const [typeId, setTypeId] = useState(leaveTypes[0]?.id ?? "");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // RAINBOW P2 (PPL-64): each blocked submit re-reads the amber sentence to screen readers
  const [nudge, setNudge] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const selected = leaveTypes.find((t) => t.id === typeId);
  const needsEvidence = !!selected?.requires_evidence;
  const selKey = selected?.key;
  const annualBlocked = selKey === "annual" && !!limits?.annual.locked;
  const balanceLine = leaveBalanceLine(selKey, limits);
  const quotaUnknown = limitsError && (selKey === "annual" || selKey === "personal");
  // DATA-18: same count as the database (Mon–Fri, half day 0.5)
  const endDate = halfDay ? start : (end || start);
  const endBeforeStart = !!start && endDate < start;
  const dayCount = start && !endBeforeStart ? countLeaveDays(start, endDate, halfDay) : null;
  // SNOW (low): the balance above is this year's; the database checks the year the leave starts in
  const thisYear = bangkokToday().slice(0, 4);
  const quotaYear = start && start.slice(0, 4) !== thisYear ? Number(start.slice(0, 4)) : null;
  const hasQuota = selKey === "annual" || selKey === "personal";
  // RAINBOW S3: the red box on submit and the amber box say the same sentence
  const NO_WORKING_DAY = "ช่วงที่เลือกไม่มีวันทำการ (เสาร์และอาทิตย์ไม่ต้องยื่นลา)";
  // RAINBOW P1 (PPL-64): one date or a half day is not a "ช่วง" (range)
  const weekendDay = singleWeekendDay(start, endDate, halfDay);
  const noWorkingDay = weekendDay ? `วันที่เลือกเป็น${weekendDay} ไม่ใช่วันทำการ (ไม่ต้องยื่นลา)` : NO_WORKING_DAY;
  // RAINBOW P2 (PPL-64): the submit error is the amber sentence → it shows once (amber), read out from the alert
  const errorInAmber = !!error && error === noWorkingDay && dayCount === 0;
  // RAINBOW S1: an old error must not stay after a field is changed
  function edit<T>(setter: (v: T) => void) {
    return (v: T) => { setError(null); setter(v); };
  }

  function pickFile(f: File | null) {
    setError(null);
    if (!f) return setFile(null);
    if (f.size > 10 * 1024 * 1024) return setError("ไฟล์ใหญ่เกิน 10MB");
    if (!["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(f.type))
      return setError("รองรับเฉพาะรูปภาพ (PNG/JPG) หรือ PDF");
    setFile(f);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    // quota guard (the database checks again and has the final say, 0031)
    if (endBeforeStart) {
      setError("วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา");
      return;
    }
    // PPL-59 (SNOW 710 L2): the 0-day check uses the counted working days (Mon–Fri, half day 0.5), the same
    // number as the count shown above and the total_days sent, never the calendar span of the dates
    const workingDays = countLeaveDays(start, endDate, halfDay);
    if (workingDays === 0) {
      setError(noWorkingDay);
      setNudge((n) => n + 1);
      return;
    }
    // L3: same sentences as the database (0031), so the message does not change with who refused
    if (selKey === "annual" && limits?.annual.locked) {
      setError(`ยังไม่มีสิทธิ์ลาพักร้อน ต้องทำงานครบ 1 ปีก่อน (อีก ${limits.annual.monthsToUnlock} เดือน)`);
      return;
    }
    // the loaded balance is this year's: a request in another year is checked by the database only
    if (limits && !quotaYear && (selKey === "annual" || selKey === "personal")) {
      const left = selKey === "annual" ? limits.annual.left : limits.personal.left;
      if (workingDays > left) {
        setError(leaveQuotaMessage(selKey, left, workingDays));
        return;
      }
    }

    setLoading(true);
    try {
      // upload evidence first (if any)
      let evidencePath: string | null = null;
      if (file) {
        const compressed = await compressImage(file, { maxDim: 2200, quality: 0.82 });
        const fd = new FormData();
        fd.append("file", compressed);
        const res = await fetch("/api/leave/evidence", { method: "POST", body: fd });
        if (!res.ok) {
          const failure = await responseFailure(res);
          console.error("leave evidence upload failed", failure);
          setError(friendlyError(failure, "อัปโหลดไฟล์ไม่สำเร็จ ลองอีกครั้ง"));
          return;
        }
        evidencePath = (await res.json()).path;
      }

      const total = workingDays;
      const { error } = await createClient().from("leave_requests").insert({
        employee_id: employeeId,
        leave_type_id: typeId,
        start_date: start,
        end_date: endDate,
        is_half_day: halfDay,
        total_days: total,
        reason,
        evidence_path: evidencePath,
      });
      if (error) {
        console.error("leave request failed", error);
        setError(friendlyError(error, "ส่งคำขอลาไม่สำเร็จ ลองอีกครั้ง"));
        return;
      }
      const when = endDate !== start ? `${formatThaiDate(start)} – ${formatThaiDate(endDate)}` : formatThaiDate(start);
      announceSuccess(`ส่งคำขอ${selected?.name ?? "ลา"} ${when} แล้ว รอหัวหน้าอนุมัติ`); // B2
      setOpen(false);
      setStart(""); setEnd(""); setReason(""); setFile(null);
      router.refresh();
    } catch (e) {
      console.error("leave request failed", e);
      setError(friendlyError(e, "ส่งคำขอลาไม่สำเร็จ ลองอีกครั้ง"));
    } finally {
      setLoading(false);
    }
  }

  // RAINBOW N1: closing the form clears the red box, so it is not still there when the form opens again
  const close = () => { setOpen(false); setError(null); };

  const trigger = (
    <button onClick={() => setOpen(true)} className={hideTriggerOnMobile ? "btn-brand hidden sm:inline-flex" : "btn-brand"}>
      <Icon name="CalendarPlus" className="size-4" /> ขอลา
    </button>
  );

  return (
    <>
      {trigger}
      {open && (
        <Modal onClose={close}>
          <form onSubmit={submit} className="relative card p-6 w-full max-w-md my-8">
            <div className="flex items-center justify-between mb-5">
              <ModalTitle>ขอลางาน</ModalTitle>
              <button type="button" onClick={close} aria-label="ปิด" className="text-muted hover:text-ink">
                <Icon name="X" className="size-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor={ids.type} className="label">ประเภทการลา</label>
                <select id={ids.type} aria-describedby={balanceLine ? `${uid}-balance` : undefined} className="input" value={typeId} onChange={(e) => edit(setTypeId)(e.target.value)}>
                  {leaveTypes.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
                {/* C4 */}
                {quotaUnknown ? (
                  <div role="alert" data-testid="leave-limits-error" className="mt-1.5 rounded-xl bg-amber-soft text-[#7a5200] text-sm px-3 py-2 flex items-center gap-2">
                    <Icon name="AlertTriangle" className="size-4 shrink-0" />
                    โหลดสิทธิ์วันลาไม่สำเร็จ จึงแสดงวันคงเหลือไม่ได้ ยื่นได้ตามปกติ ระบบจะตรวจวันคงเหลือให้ตอนกดส่ง
                  </div>
                ) : annualBlocked ? (
                  <div id={`${uid}-balance`} data-testid="leave-balance-line" className="mt-1.5 rounded-xl bg-rose-soft text-rose text-sm px-3 py-2 flex items-center gap-2">
                    <Icon name="Lock" className="size-4 shrink-0" />
                    {balanceLine}
                  </div>
                ) : balanceLine ? (
                  <p id={`${uid}-balance`} data-testid="leave-balance-line" className="mt-1.5 text-sm text-ink">{balanceLine}</p>
                ) : null}
                {hasQuota && quotaYear && !quotaUnknown && (
                  <p data-testid="leave-quota-year" className="mt-1 text-xs text-muted">
                    วันคงเหลือด้านบนเป็นของปี {Number(thisYear) + 543} · ใบนี้เริ่มปี {quotaYear + 543} ระบบจะตรวจโควตาปี {quotaYear + 543} ตอนกดส่ง
                  </p>
                )}
              </div>
              {/* PPL-59 #52 L1: the live region stays in the page (no empty:hidden, which is display:none and is not
                  read when its message appears); it sits inside this group so an empty one adds no gap */}
              <div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor={ids.start} className="label">วันที่เริ่ม</label>
                    <input id={ids.start} type="date" className="input" value={start} onChange={(e) => edit(setStart)(e.target.value)} required />
                  </div>
                  <div>
                    <label htmlFor={ids.end} className="label">ถึงวันที่</label>
                    <input id={ids.end} type="date" className={`input${endBeforeStart ? " border-rose ring-1 ring-rose focus:border-rose focus:ring-rose/30" : ""}`} min={start || undefined} value={end} onChange={(e) => edit(setEnd)(e.target.value)} disabled={halfDay} aria-invalid={endBeforeStart ? true : undefined} aria-describedby={endBeforeStart ? `${uid}-range` : undefined} />
                  </div>
                </div>
                {/* L1 / RAINBOW S2: end before start shows right under the date row */}
                <div aria-live="polite" data-testid="leave-live-range">
                  {endBeforeStart && (
                    <p id={`${uid}-range`} data-testid="leave-day-count" data-state="end-before-start" className="mt-2 text-sm text-rose">วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา</p>
                  )}
                </div>
              </div>
              <div>
                {/* C3: พื้นที่แตะทั้งแถว ≥44px */}
                <label className="flex items-center gap-3 text-sm min-h-[44px] py-2 cursor-pointer">
                  <input type="checkbox" className="size-5 shrink-0" checked={halfDay} onChange={(e) => edit(setHalfDay)(e.target.checked)} />
                  ลาครึ่งวัน (นับ 0.5 วัน)
                </label>
                {/* L5 no working day = amber warning · otherwise the plain count */}
                <div aria-live="polite" data-testid="leave-live-count">
                  {endBeforeStart ? null : dayCount === 0 ? (
                    <div data-testid="leave-day-count" data-state="no-working-day" className={`rounded-xl bg-amber-soft text-[#7a5200] text-sm px-3 py-2 flex items-center gap-2${errorInAmber ? " ring-2 ring-[#7a5200]/50" : ""}`}>
                      <Icon name="AlertTriangle" className="size-4 shrink-0" />
                      {noWorkingDay}
                    </div>
                  ) : dayCount !== null ? (
                    <p data-testid="leave-day-count" className="text-sm text-muted">นับ {dayCount} วันทำการ (ไม่นับเสาร์และอาทิตย์)</p>
                  ) : null}
                </div>
              </div>
              <div>
                <label htmlFor={ids.reason} className="label">เหตุผล</label>
                <textarea id={ids.reason} className="input" rows={2} value={reason} onChange={(e) => edit(setReason)(e.target.value)} />
              </div>

              {/* evidence upload — shown for sick / emergency */}
              {needsEvidence && (
                <div>
                  <label htmlFor={ids.file} className="label">แนบใบรับรองแพทย์ / หลักฐาน {selected?.key === "sick" && <span className="text-muted font-normal">(แนะนำเมื่อลา 3 วันขึ้นไป)</span>}</label>
                  {file ? (
                    <div className="flex items-center gap-2 rounded-xl border border-sand bg-sand/40 px-3 py-2.5">
                      <Icon name="FileCheck" className="size-5 text-mint shrink-0" />
                      <span className="text-sm truncate flex-1">{file.name}</span>
                      <button type="button" onClick={() => edit(setFile)(null)} className="text-muted hover:text-rose">
                        <Icon name="X" className="size-4" />
                      </button>
                    </div>
                  ) : (
                    <div
                      onClick={() => fileRef.current?.click()}
                      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={(e) => { e.preventDefault(); setDragOver(false); pickFile(e.dataTransfer.files?.[0] ?? null); }}
                      className={`cursor-pointer rounded-xl2 border-2 border-dashed px-4 py-6 text-center transition ${dragOver ? "border-brand bg-brand-soft" : "border-sand bg-sand/20 hover:bg-sand/40"}`}
                    >
                      <Icon name="UploadCloud" className="size-7 text-muted mx-auto mb-2" />
                      {/* C2: จอสัมผัส/มือถือ ใช้คำว่า "แตะ" (สลับด้วย CSS ใน globals.css: .upload-hint-*) */}
                      <p className="text-sm font-medium">
                        <span className="upload-hint-touch">แตะเพื่อถ่ายรูปหรือเลือกไฟล์</span>
                        <span className="upload-hint-desktop">ลากไฟล์มาวางที่นี่ หรือคลิกเพื่อเลือก</span>
                      </p>
                      <p className="text-xs text-muted mt-0.5">รูปภาพ หรือ PDF (ไม่เกิน 10MB)</p>
                    </div>
                  )}
                  <input
                    ref={fileRef}
                    id={ids.file}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                  />
                </div>
              )}

              {/* RAINBOW P2 (PPL-64): the alert wrapper stays in the page. When the error is the amber sentence above
                  it is not drawn a second time: only screen readers get it here (sr-only), and the amber box is outlined */}
              <div>
                <div role="alert" aria-atomic="true" data-testid="leave-error">
                  {error && (errorInAmber ? (
                    <p key={nudge} data-testid="leave-error-sr" className="sr-only">{error}</p>
                  ) : (
                    <div className="mb-4 text-sm text-rose bg-rose-soft rounded-lg px-3 py-2">
                      <p>{error}</p>
                      {/* L4: a way forward, for the form's check and the database's alike */}
                      {/คงเหลือไม่พอ/.test(error) && <p data-testid="leave-quota-next" className="mt-0.5 text-ink">ลดจำนวนวัน หรือเลือกลาประเภทอื่น</p>}
                    </div>
                  ))}
                </div>
                <button type="submit" disabled={loading || annualBlocked} className="btn-brand w-full">
                  {loading ? "กำลังส่ง…" : annualBlocked ? "ยังลาพักร้อนไม่ได้" : "ส่งคำขอ"}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
