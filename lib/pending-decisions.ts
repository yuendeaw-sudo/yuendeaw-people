import { can, type AccessContext } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  bangkokYmd,
  showsApprovalBox,
  sortPendingLeave,
  visiblePendingLeave,
  type ApprovalViewer,
} from "@/lib/leave-approval";
import { mayDecideOT, type OTDecider } from "@/lib/ot-approval";

// One loader for "what is waiting for me" so /dashboard and /time-leave never count differently (B3).
// Screen-only: it reads what the viewer can already read; RLS and triggers stay the source of truth.

type Supa = { from: (table: string) => any };

export type PendingLeave = {
  viewer: ApprovalViewer;
  /** passes A1: owner, approve/edit, or a manager with direct reports */
  canApprove: boolean;
  /** sorted: overdue first, then nearest leave date (B4) */
  rows: any[];
  today: string;
};

export function approvalViewer(ctx: AccessContext): ApprovalViewer {
  return {
    employeeId: ctx.employeeId,
    decideAll: ctx.isOwner || can(ctx, "time_leave", "approve") || can(ctx, "time_leave", "edit"),
  };
}

/** Who sees the team OT queue (TeamOTOverview). Keep in step with time-leave/page.tsx. */
export function seesTeamOT(ctx: AccessContext): boolean {
  return ctx.isOwner || can(ctx, "time_leave", "approve");
}

export async function loadPendingLeave(supabase: Supa, ctx: AccessContext): Promise<PendingLeave> {
  const viewer = approvalViewer(ctx);
  const today = bangkokYmd();
  let hasDirectReports = false;
  // A manager without approve/edit still decides for direct reports (is_manager_of in RLS).
  if (!viewer.decideAll && ctx.employeeId) {
    const { data } = await supabase.from("employees").select("id").eq("manager_id", ctx.employeeId).limit(1);
    hasDirectReports = (data ?? []).length > 0;
  }
  const canApprove = showsApprovalBox(viewer, hasDirectReports);
  if (!canApprove) return { viewer, canApprove, rows: [], today };
  const { data } = await supabase
    .from("leave_requests")
    .select(
      "id, employee_id, start_date, end_date, total_days, reason, evidence_path, leave_types(name), employees!leave_requests_employee_id_fkey(first_name, nickname, manager_id)"
    )
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  // never your own request; without approve/edit only your direct reports
  const rows = sortPendingLeave(visiblePendingLeave((data ?? []) as any[], viewer), today);
  return { viewer, canApprove, rows, today };
}

/**
 * Same rows as the "รออนุมัติ" list in TeamOTOverview: pending, with an employee, and
 * not the viewer's own request (DATA-17, lib/ot-approval.ts; the owner rule follows
 * OWNER_MAY_DECIDE_OWN_OT there, board item 17).
 */
export function countDecidableOT(rows: { employee_id: string | null; employees?: unknown }[], viewer: OTDecider): number {
  return rows.filter((r) => r.employees && mayDecideOT(viewer, r)).length;
}

async function countPendingOT(ctx: AccessContext): Promise<number> {
  const { data } = await createAdminClient()
    .from("ot_requests")
    .select("id, employee_id, employees!ot_requests_employee_id_fkey(id)")
    .eq("status", "pending");
  return countDecidableOT((data ?? []) as any[], { isOwner: ctx.isOwner, employeeId: ctx.employeeId });
}

async function countNewApplications(supabase: Supa): Promise<number> {
  const { count } = await supabase.from("applications").select("*", { count: "exact", head: true }).eq("stage", "new");
  return count ?? 0;
}

export type DecisionItem = { key: "leave" | "ot" | "applications"; label: string; count: number; href: string };

/**
 * Rows for the "รอคุณตัดสินใจ" box. Empty when the viewer does not pass A1 or nothing waits.
 * `leaveCount` must be the length of the pending list the same page shows.
 */
export async function loadDecisionItems(supabase: Supa, ctx: AccessContext, pending: PendingLeave): Promise<DecisionItem[]> {
  if (!pending.canApprove) return [];
  const [ot, apps] = await Promise.all([
    seesTeamOT(ctx) ? countPendingOT(ctx) : Promise.resolve(0),
    can(ctx, "applications", "view") ? countNewApplications(supabase) : Promise.resolve(0),
  ]);
  const items: DecisionItem[] = [
    { key: "leave", label: "การลา", count: pending.rows.length, href: "/time-leave#approvals" },
    { key: "ot", label: "OT", count: ot, href: "/time-leave#ot-approvals" },
    { key: "applications", label: "ใบสมัครใหม่", count: apps, href: "/applications" },
  ];
  return items.filter((item) => item.count > 0);
}
