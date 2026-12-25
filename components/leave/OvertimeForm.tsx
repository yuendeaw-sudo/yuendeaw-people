"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { OT_TYPES, OT_NOT_ELIGIBLE } from "@/lib/ot";
import { Modal, ModalTitle } from "@/components/Modal";
import { friendlyError, responseFailure } from "@/lib/friendly-error";
import { announceSuccess } from "@/components/StatusToast";
import { useOpenFormRequest } from "@/lib/open-form";

export function OvertimeForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useOpenFormRequest("ot", () => setOpen(true)); // C1
  const uid = useId();
  const [otType, setOtType] = useState(OT_TYPES[0].key);
  const [date, setDate] = useState("");
  const [hours, setHours] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!date) return setErr("เลือกวันที่ก่อนนะ");
    if (!hours || Number(hours) <= 0) return setErr("กรอกจำนวนชั่วโมง");
    if (!reason.trim()) return setErr("กรอกรายละเอียดงานก่อนนะ");
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/ot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workDate: date, otType, hours: Number(hours), reason }),
      });
      if (!r.ok) {
        const failure = await responseFailure(r);
        console.error("OT request failed", failure);
        return setErr(friendlyError(failure, "ส่งคำขอ OT ไม่สำเร็จ ลองอีกครั้ง"));
      }
      announceSuccess("ส่งคำขอ OT แล้ว รอหัวหน้าอนุมัติ"); // B2
      setOpen(false);
      setDate("");
      setHours("");
      setReason("");
      router.refresh();
    } catch (e) {
      console.error("OT request failed", e);
      setErr(friendlyError(e, "ส่งคำขอ OT ไม่สำเร็จ ลองอีกครั้ง"));
    } finally {
      setBusy(false);
    }
  }

  const trigger = (
    <button onClick={() => setOpen(true)} className="btn-outline">
      <Icon name="Clock" className="size-4" /> เขียนเบิก OT
    </button>
  );

  return (
    <>
      {trigger}
      {open && (
        <Modal onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="relative card p-6 w-full max-w-md max-h-[90vh] overflow-auto">
            <div className="flex items-center justify-between mb-1">
              <ModalTitle>เขียนเบิก OT</ModalTitle>
              <button type="button" onClick={() => setOpen(false)} aria-label="ปิด" className="text-muted hover:text-ink">
                <Icon name="X" className="size-5" />
              </button>
            </div>
            <p className="text-sm text-muted mb-4">หัวหน้า/ผู้อนุมัติจะตรวจและคิดค่าตอบแทนให้ตามเรตที่บริษัทกำหนด</p>

            <div className="space-y-2 mb-4">
              {OT_TYPES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setOtType(t.key)}
                  className={`w-full text-left rounded-xl border px-3 py-3 transition ${
                    otType === t.key ? "border-brand bg-brand-soft" : "border-sand hover:bg-sand/40"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm">
                    <Icon name={t.icon} className="size-4 text-gold" /> {t.label}
                  </div>
                  <p className="text-xs text-muted mt-1">{t.desc}</p>
                </button>
              ))}
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${uid}-date`} className="label">วันที่ทำงาน</label>
                  <input id={`${uid}-date`} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
                </div>
                <div>
                  <label htmlFor={`${uid}-hours`} className="label">จำนวนชั่วโมง</label>
                  <input id={`${uid}-hours`} type="number" step="0.5" min="0" className="input" placeholder="เช่น 4" value={hours} onChange={(e) => setHours(e.target.value)} required />
                </div>
              </div>
              <div>
                <label htmlFor={`${uid}-reason`} className="label">รายละเอียดงาน <span className="text-rose">*</span></label>
                <textarea id={`${uid}-reason`} className="input min-h-[64px]" placeholder="เป็นงานตัวไหน ทำอะไรบ้าง เช่น มาช่วยถ่ายคอนเทนต์ลง TikTok / ออกกองที่เชียงใหม่" value={reason} onChange={(e) => setReason(e.target.value)} required />
              </div>
              <p className="text-[11px] text-muted bg-sand/50 rounded-lg px-3 py-2 flex gap-1.5">
                <Icon name="Info" className="size-3.5 shrink-0 mt-0.5" /> {OT_NOT_ELIGIBLE}
              </p>
              {err && <p role="alert" className="text-sm text-rose bg-rose-soft rounded-lg px-3 py-2">{err}</p>}
              <button type="submit" disabled={busy} className="btn-brand w-full">
                {busy ? "กำลังส่ง…" : "ส่งคำขอเบิก OT"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
