"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui";
import { formatThaiDate } from "@/lib/utils";
import { OT_TYPE_LABEL } from "@/lib/ot";
import { decisionErrorMessage } from "@/lib/leave-approval";
import { DecisionButtons } from "@/components/leave/DecisionButtons";
import { announceSuccess } from "@/components/StatusToast";

export function OTApprovalRow({ req }: { req: any }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const [err, setErr] = useState<string | null>(null);

  async function decide(status: "approved" | "rejected") {
    setBusy(status);
    setErr(null);
    try {
      const r = await fetch("/api/ot/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: req.id, status }),
      });
      if (r.ok) {
        const who = req.employees?.nickname || req.employees?.first_name || "พนักงาน";
        announceSuccess(status === "approved" ? `อนุมัติคำขอของ ${who} แล้ว` : `ไม่อนุมัติคำขอของ ${who} แล้ว`); // B2
        // Saved: keep the buttons off until the refreshed list drops this row (no double decision).
        setBusy("done");
        router.refresh();
      } else {
        console.error("OT decision failed", r.status);
        setErr(decisionErrorMessage(null)); // never show the raw server text (A3)
        setBusy(null);
      }
    } catch (e) {
      console.error("OT decision failed", e);
      setErr(decisionErrorMessage(e));
      setBusy(null);
    }
  }

  const emp = req.employees;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sand/40 px-3 py-3">
      <Avatar name={emp?.nickname || emp?.first_name} size={38} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">
          {emp?.first_name} {emp?.nickname && `(${emp.nickname})`}
        </div>
        <div className="text-xs text-muted">
          {OT_TYPE_LABEL[req.ot_type] ?? "OT"} · {formatThaiDate(req.work_date)}
          {req.hours ? ` · ${Number(req.hours)} ชม.` : ""} · {Number(req.amount).toLocaleString()} บาท
        </div>
        {req.reason && <div className="text-xs text-ink mt-0.5 italic">“{req.reason}”</div>}
      </div>
      <DecisionButtons
        name={emp?.nickname || emp?.first_name || "พนักงาน"}
        busy={busy}
        onApprove={() => decide("approved")}
        onReject={() => decide("rejected")}
      />
      {err && (
        <p role="alert" className="w-full text-sm text-rose">
          {err}
        </p>
      )}
    </div>
  );
}
