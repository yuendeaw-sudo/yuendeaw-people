"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Avatar, Badge } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { formatThaiDate } from "@/lib/utils";
import { notifyEmployee } from "@/lib/notify";
import { decideLeaveRequest } from "@/lib/leave-approval";
import { DecisionButtons } from "@/components/leave/DecisionButtons";
import { announceSuccess } from "@/components/StatusToast";

export function ApprovalRow({ req, overdue = false }: { req: any; overdue?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function decide(status: "approved" | "rejected") {
    setBusy(status);
    setErr(null);
    // A2 / DATA-11: the notification is sent only after the database saved the decision.
    const failure = await decideLeaveRequest(createClient(), req, status, notifyEmployee, formatThaiDate);
    if (failure) {
      setErr(failure);
      setBusy(null);
      return;
    }
    const who = req.employees?.nickname || req.employees?.first_name || "พนักงาน";
    announceSuccess(status === "approved" ? `อนุมัติคำขอของ ${who} แล้ว` : `ไม่อนุมัติคำขอของ ${who} แล้ว`); // B2
    // Saved: keep the buttons off until the refreshed list drops this row (no double decision).
    setBusy("done");
    router.refresh();
  }

  const emp = req.employees;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sand/40 px-3 py-3">
      <Avatar name={emp?.nickname || emp?.first_name} size={38} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <span>
            {emp?.first_name} {emp?.nickname && `(${emp.nickname})`}
          </span>
          {overdue && <Badge tone="rose">เลยวันลาแล้ว</Badge>}
        </div>
        <div className="text-xs text-muted">
          {req.leave_types?.name} · {formatThaiDate(req.start_date)} – {formatThaiDate(req.end_date)} ·{" "}
          {req.total_days} วัน
        </div>
        {req.reason && <div className="text-xs text-muted mt-0.5 italic">“{req.reason}”</div>}
        {req.evidence_path && (
          <a
            href={`/api/leave/evidence/view?path=${encodeURIComponent(req.evidence_path)}`}
            target="_blank"
            className="inline-flex items-center gap-1 text-xs text-gold hover:underline mt-1"
          >
            <Icon name="Paperclip" className="size-3" /> ดูใบรับรองแพทย์
          </a>
        )}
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
