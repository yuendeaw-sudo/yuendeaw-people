"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/Icon";
import { formatThaiDate } from "@/lib/utils";
import { decisionErrorMessage, decisionSaved } from "@/lib/leave-approval";
import { APPROVE_CLASS, REJECT_CLASS } from "@/components/leave/DecisionButtons";

export function ConfirmLeaveRow({ req }: { req: any }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function decide(status: "approved" | "cancelled") {
    setBusy(true);
    setErr(null);
    try {
      const result = await createClient().from("leave_requests").update({ status }).eq("id", req.id).select("id, status");
      if (!decisionSaved(result, status)) {
        if (result.error) console.error("leave confirm failed", result.error);
        setErr(decisionErrorMessage(result.error)); // DATA-11
        return;
      }
      router.refresh();
    } catch (e) {
      console.error("leave confirm failed", e);
      setErr(decisionErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-soft/40 px-3 py-3">
      <div className="grid place-items-center size-9 rounded-full bg-amber-soft text-[#9a6b06] shrink-0">
        <Icon name="FileText" className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">
          {req.leave_types?.name} · {req.total_days} วัน
        </div>
        <div className="text-xs text-muted">
          {formatThaiDate(req.start_date)} – {formatThaiDate(req.end_date)}
          {req.reason && ` · ${req.reason}`}
        </div>
        {req.hr_comment && <div className="text-xs text-muted mt-0.5 italic">บันทึก HR: “{req.hr_comment}”</div>}
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <button type="button" onClick={() => decide("approved")} disabled={busy} className={APPROVE_CLASS}>
          <Icon name="Check" className="size-3.5" /> ยืนยัน
        </button>
        <button type="button" onClick={() => decide("cancelled")} disabled={busy} className={REJECT_CLASS}>
          ไม่ใช่
        </button>
      </div>
      {err && (
        <p role="alert" className="w-full text-sm text-rose">
          {err}
        </p>
      )}
    </div>
  );
}
