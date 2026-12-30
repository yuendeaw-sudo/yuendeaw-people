"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";

// Shared approve / reject buttons for leave and OT rows (set A: A4 + A5).
// Reject asks for confirmation in the same row; focus goes to "ยกเลิก" so a stray Enter cannot reject. Esc cancels.
export const DECISION_BTN = "btn min-h-[44px] flex-1 px-4 text-sm sm:flex-none sm:min-h-[36px] sm:px-3 sm:text-xs";
export const APPROVE_CLASS = `${DECISION_BTN} bg-mint text-white`;
export const REJECT_CLASS = `${DECISION_BTN} bg-rose-soft text-rose`;

export function DecisionButtons({
  name,
  busy,
  onApprove,
  onReject,
}: {
  name: string;
  busy: string | null;
  onApprove: () => void;
  onReject: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const rejectRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
    else if (wasConfirming.current) rejectRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  if (confirming) {
    return (
      <div
        className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
        role="group"
        aria-label={`ยืนยันไม่อนุมัติคำขอของ ${name}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setConfirming(false);
          }
        }}
      >
        <span className="w-full text-sm font-semibold text-rose sm:w-auto">ไม่อนุมัติคำขอของ {name}?</span>
        <div className="flex w-full gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              onReject();
            }}
            disabled={!!busy}
            className={`${DECISION_BTN} bg-rose text-white`}
          >
            <Icon name="X" className="size-3.5" /> ยืนยันไม่อนุมัติ
          </button>
          <button
            type="button"
            ref={cancelRef}
            onClick={() => setConfirming(false)}
            disabled={!!busy}
            className={`${DECISION_BTN} bg-sand text-ink`}
          >
            ยกเลิก
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full gap-2 sm:w-auto">
      <button type="button" onClick={onApprove} disabled={!!busy} className={APPROVE_CLASS}>
        <Icon name="Check" className="size-3.5" /> {busy === "approved" ? "กำลังบันทึก…" : "อนุมัติ"}
      </button>
      <button type="button" ref={rejectRef} onClick={() => setConfirming(true)} disabled={!!busy} className={REJECT_CLASS}>
        <Icon name="X" className="size-3.5" /> {busy === "rejected" ? "กำลังบันทึก…" : "ปฏิเสธ"}
      </button>
    </div>
  );
}
