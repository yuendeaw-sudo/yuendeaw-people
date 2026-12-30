"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/Icon";
import { decisionErrorMessage, decisionSaved } from "@/lib/leave-approval";

export function BonusActions({ id, status, canApprove }: { id: string; status: string; canApprove: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function set(next: string, paymentStatus?: string) {
    setBusy(true);
    setErr(null);
    try {
      const supabase = createClient();
      const patch: any = { status: next };
      if (paymentStatus) patch.payment_status = paymentStatus;
      const result = await supabase.from("bonus_requests").update(patch).eq("id", id).select("id, status");
      // DATA-11: a refused or 0-row update must not look like success.
      if (!decisionSaved(result, next)) {
        if (result.error) console.error("reward decision failed", result.error);
        setErr(decisionErrorMessage(result.error));
        return;
      }
      router.refresh();
    } catch (e) {
      console.error("reward decision failed", e);
      setErr(decisionErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!canApprove) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {(status === "proposed" || status === "hr_review") && (
        <>
          <button onClick={() => set("approved")} disabled={busy} className="btn bg-mint text-white text-xs px-2.5 py-1.5">
            <Icon name="Check" className="size-3.5" /> อนุมัติ
          </button>
          <button onClick={() => set("rejected")} disabled={busy} aria-label="ไม่อนุมัติ" className="btn bg-rose-soft text-rose text-xs px-2.5 py-1.5">
            <Icon name="X" className="size-3.5" />
          </button>
        </>
      )}
      {status === "approved" && (
        <button onClick={() => set("paid", "paid")} disabled={busy} className="btn bg-brand text-ink text-xs px-2.5 py-1.5">
          <Icon name="BadgeCheck" className="size-3.5" /> ทำเครื่องหมายว่าจ่ายแล้ว
        </button>
      )}
      {err && (
        <p role="alert" className="w-full text-xs text-rose">
          {err}
        </p>
      )}
    </div>
  );
}
