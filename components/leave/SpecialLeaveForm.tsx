"use client";


import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/Icon";
import { notifyEmployee } from "@/lib/notify";
import { Modal, ModalTitle } from "@/components/Modal";
import { friendlyError } from "@/lib/friendly-error";
import { announceSuccess } from "@/components/StatusToast";
import { countLeaveDays, singleWeekendDay } from "@/lib/leave";

type Emp = { id: string; name: string };
type LType = { id: string; name: string; key?: string };

export function SpecialLeaveForm({ employees, leaveTypes }: { employees: Emp[]; leaveTypes: LType[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const uid = useId(); // C5: ผูก label กับช่อง
  const [f, setF] = useState({
    employee_id: "",
    leave_type_id: leaveTypes[0]?.id ?? "",
    start: "",
    end: "",
    days: "",
    reason: "",
    note: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nudge, setNudge] = useState(0); // RAINBOW P2 (PPL-64): each blocked submit is read out again

  function set<K extends keyof typeof f>(k: K, v: string) {
    setF((s) => ({ ...s, [k]: v }));
    setError(null); // RAINBOW S1: an old error must not stay after a field is changed
  }

  // DATA-18: working days (Mon–Fri) like the database; HR may still type another number
  const endBeforeStart = !!f.start && !!f.end && f.end < f.start;
  const autoDays = f.start && !endBeforeStart ? countLeaveDays(f.start, f.end || f.start) : 0;
  // SNOW seq 609 / RAINBOW L2: 0 or negative days would not use leave (or would give it back)
  const total = f.days ? Number(f.days) : autoDays;
  // RAINBOW S1: a typed 0 or negative number is always flagged, whatever the dates say
  // RAINBOW P1 (PPL-64): one date is not a "ช่วง" (range)
  const weekendDay = singleWeekendDay(f.start, f.end || f.start);
  const daysProblem = f.days && !(Number(f.days) > 0)
    ? "จำนวนวันต้องมากกว่า 0"
    : !f.days && f.start && !endBeforeStart && autoDays <= 0
      ? weekendDay
        ? `วันที่เลือกเป็น${weekendDay} (0 วันทำการ) ถ้าต้องบันทึกจริงให้กรอกจำนวนวัน`
        : "ช่วงที่เลือกเป็นเสาร์อาทิตย์ทั้งหมด (0 วันทำการ) ถ้าต้องบันทึกจริงให้กรอกจำนวนวัน"
      : null;
  // RAINBOW P2 (PPL-64): the submit error is the amber sentence → drawn once (amber), read out from the alert
  const errorInAmber = !!error && error === daysProblem;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.employee_id || !f.start) {
      setError("เลือกพนักงานและวันที่เริ่ม");
      return;
    }
    if (endBeforeStart) {
      setError("วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา");
      return;
    }
    if (!(total > 0)) {
      setError(daysProblem ?? "จำนวนวันต้องมากกว่า 0"); // RAINBOW S3: same sentence as the amber box
      setNudge((n) => n + 1);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data: au } = await createClient().auth.getUser();
      const { error } = await createClient().from("leave_requests").insert({
        employee_id: f.employee_id,
        leave_type_id: f.leave_type_id,
        start_date: f.start,
        end_date: f.end || f.start,
        total_days: total,
        reason: f.reason || null,
        hr_comment: f.note || null,
        decided_by: au.user?.id ?? null,
        status: "awaiting_confirm",
      });
      if (error) {
        console.error("special leave failed", error);
        setError(friendlyError(error, "บันทึกไม่สำเร็จ ลองอีกครั้ง"));
        return;
      }
      await notifyEmployee(f.employee_id, {
        title: "HR คีย์การลาให้ — รอคุณยืนยัน",
        body: "ตรวจรายละเอียดแล้วกดยืนยันในหน้าเวลา & การลา",
        link: "/time-leave",
        kind: "leave",
      });
      const who = employees.find((e) => e.id === f.employee_id)?.name ?? "พนักงาน";
      announceSuccess(`บันทึกการลาให้ ${who} แล้ว`); // B2
      setOpen(false);
      setF({ employee_id: "", leave_type_id: leaveTypes[0]?.id ?? "", start: "", end: "", days: "", reason: "", note: "" });
      router.refresh();
    } catch (e) {
      console.error("special leave failed", e);
      setError(friendlyError(e, "บันทึกไม่สำเร็จ ลองอีกครั้ง"));
    } finally {
      setBusy(false);
    }
  }

  // RAINBOW N1: closing the form clears the red box, so it is not still there when the form opens again
  const close = () => { setOpen(false); setError(null); };

  const trigger = (
    <button onClick={() => setOpen(true)} className="btn-outline">
      <Icon name="FilePlus2" className="size-4" /> บันทึกลาเคสพิเศษ
    </button>
  );

  return (
    <>
      {trigger}
      {open && (
        <Modal onClose={close}>
          <form onSubmit={submit} className="relative card p-6 w-full max-w-md my-8">
            <div className="flex items-center justify-between mb-2">
              <ModalTitle>บันทึกลาเคสพิเศษ</ModalTitle>
              <button type="button" onClick={close} aria-label="ปิด" className="text-muted hover:text-ink">
                <Icon name="X" className="size-5" />
              </button>
            </div>
            <p className="text-sm text-muted mb-5">คีย์ให้พนักงานหลังตกลงกันแล้ว — ระบบจะส่งให้พนักงานกดยืนยันอีกครั้ง</p>

            <div className="space-y-4">
              <div>
                <label htmlFor={`${uid}-emp`} className="label">พนักงาน</label>
                <select id={`${uid}-emp`} className="input" value={f.employee_id} onChange={(e) => set("employee_id", e.target.value)}>
                  <option value="">— เลือกพนักงาน —</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-type`} className="label">ประเภทการลา</label>
                <select id={`${uid}-type`} className="input" value={f.leave_type_id} onChange={(e) => set("leave_type_id", e.target.value)}>
                  {leaveTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              {/* PPL-59 #52 L1: the live regions stay in the page (no empty:hidden = display:none); this group keeps an
                  empty one from adding a gap */}
              <div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor={`${uid}-start`} className="label">วันที่เริ่ม</label>
                    <input id={`${uid}-start`} type="date" className="input" value={f.start} onChange={(e) => set("start", e.target.value)} required />
                  </div>
                  <div>
                    <label htmlFor={`${uid}-end`} className="label">ถึงวันที่</label>
                    <input id={`${uid}-end`} type="date" className={`input${endBeforeStart ? " border-rose ring-1 ring-rose focus:border-rose focus:ring-rose/30" : ""}`} min={f.start || undefined} value={f.end} onChange={(e) => set("end", e.target.value)} aria-invalid={endBeforeStart ? true : undefined} aria-describedby={endBeforeStart ? `${uid}-range` : undefined} />
                  </div>
                </div>
                {/* RAINBOW N4: the live region is always in the page; only its content appears (same as the staff form) */}
                <div aria-live="polite" data-testid="special-live-range">
                  {endBeforeStart && <p id={`${uid}-range`} data-testid="special-leave-range" className="mt-2 text-sm text-rose">วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา</p>}
                </div>
              </div>
              <div>
                <label htmlFor={`${uid}-days`} className="label">จำนวนวัน {autoDays > 0 && !f.days && <span className="text-muted font-normal">(อัตโนมัติ {autoDays} วันทำการ ไม่นับเสาร์และอาทิตย์ — แก้ได้)</span>}</label>
                <input id={`${uid}-days`} type="number" step="0.5" min="0.5" className="input" placeholder={String(autoDays || "")} value={f.days} onChange={(e) => set("days", e.target.value)} aria-invalid={daysProblem ? true : undefined} />
                <div aria-live="polite" data-testid="special-live-days">
                  {daysProblem && (
                    <div data-testid="special-leave-days" className={`mt-2 rounded-xl bg-amber-soft text-[#7a5200] text-sm px-3 py-2 flex items-center gap-2${errorInAmber ? " ring-2 ring-[#7a5200]/50" : ""}`}>
                      <Icon name="AlertTriangle" className="size-4 shrink-0" />
                      {daysProblem}
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label htmlFor={`${uid}-reason`} className="label">เหตุผล</label>
                <input id={`${uid}-reason`} className="input" placeholder="เช่น พักเพราะ burnout / ไปเรียนต่อ" value={f.reason} onChange={(e) => set("reason", e.target.value)} />
              </div>
              <div>
                <label htmlFor={`${uid}-note`} className="label">บันทึกข้อตกลง (HR)</label>
                <textarea id={`${uid}-note`} className="input" rows={2} placeholder="เช่น ตกลงลาไม่รับเงินเดือน 1 พ.ค.–31 ก.ค. กลับมาทำงานต่อ" value={f.note} onChange={(e) => set("note", e.target.value)} />
              </div>
              {/* RAINBOW P2 (PPL-64): same as the staff form · the amber sentence is not drawn twice */}
              <div>
                <div role="alert" aria-atomic="true" data-testid="special-error">
                  {error && (errorInAmber
                    ? <p key={nudge} data-testid="special-error-sr" className="sr-only">{error}</p>
                    : <p className="mb-4 text-sm text-rose bg-rose-soft rounded-lg px-3 py-2">{error}</p>)}
                </div>
                <button type="submit" disabled={busy} className="btn-brand w-full">
                  {busy ? "กำลังบันทึก…" : "บันทึก & ส่งให้พนักงานยืนยัน"}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
