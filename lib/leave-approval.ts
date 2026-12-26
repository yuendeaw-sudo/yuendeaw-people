// Pure helpers for the leave / OT / reward approval screens (set A + DATA-11).
// No imports on purpose: tests load this file directly. Screen-only; RLS and triggers stay the source of truth.

export const DECISION_ERROR = "บันทึกไม่สำเร็จ คุณอาจไม่มีสิทธิ์ตัดสินคำขอนี้ หรือคำขอถูกเปลี่ยนไปแล้ว ลองรีเฟรชหน้า";
export const NETWORK_ERROR = "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง";

export type PendingLeaveRow = {
  employee_id?: string | null;
  employees?: { manager_id?: string | null } | null;
};

export type ApprovalViewer = {
  employeeId: string | null;
  /** owner, time_leave:approve or time_leave:edit */
  decideAll: boolean;
};

/** Who sees the "waiting for approval" box: deciders for everyone, or a manager with at least one direct report. */
export function showsApprovalBox(viewer: ApprovalViewer, hasDirectReports: boolean): boolean {
  return viewer.decideAll || (!!viewer.employeeId && hasDirectReports);
}

/**
 * Rows this viewer may decide: never their own request; without approve/edit only their direct reports.
 * This only hides rows the database would refuse anyway (0024 guard), it grants nothing.
 */
export function visiblePendingLeave<T extends PendingLeaveRow>(rows: readonly T[], viewer: ApprovalViewer): T[] {
  return rows.filter((row) => {
    if (!row.employees) return false;
    if (viewer.employeeId && row.employee_id === viewer.employeeId) return false;
    if (viewer.decideAll) return true;
    return !!viewer.employeeId && row.employees.manager_id === viewer.employeeId;
  });
}

/** Today in Thailand as YYYY-MM-DD (Vercel runs in UTC, so new Date().toISOString() is wrong before 07:00). */
export function bangkokYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** B4: still pending although the leave already started. */
export function isOverdueLeave(row: { start_date?: string | null }, today: string): boolean {
  return !!row.start_date && row.start_date < today;
}

/** B4: overdue first, then the nearest leave date first. Stable for equal dates. */
export function sortPendingLeave<T extends { start_date?: string | null }>(rows: readonly T[], today: string): T[] {
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const ao = isOverdueLeave(a.row, today) ? 0 : 1;
      const bo = isOverdueLeave(b.row, today) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      const ad = a.row.start_date ?? "9999-12-31";
      const bd = b.row.start_date ?? "9999-12-31";
      if (ad !== bd) return ad < bd ? -1 : 1;
      return a.i - b.i;
    })
    .map((x) => x.row);
}

function messageOf(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const v = value as { message?: unknown; details?: unknown; name?: unknown };
    return [v.name, v.message, v.details].filter((x) => typeof x === "string").join(" ");
  }
  return String(value);
}

export function isNetworkFailure(value: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return true;
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(messageOf(value));
}

/** Thai message for a failed decision. Never shows raw English from the server. */
export function decisionErrorMessage(value: unknown): string {
  return isNetworkFailure(value) ? NETWORK_ERROR : DECISION_ERROR;
}

/**
 * A client-side update counts as saved only when it returned no error AND the row came back with the new status.
 * RLS can silently match 0 rows; the 0024 guard raises; both must not look like success.
 */
export function decisionSaved(
  result: { data?: readonly { status?: string | null }[] | null; error?: unknown },
  expectedStatus: string,
): boolean {
  if (result.error) return false;
  const rows = result.data ?? [];
  return rows.length > 0 && rows.every((row) => row.status === expectedStatus);
}

type DecisionClient = {
  auth: { getUser: () => PromiseLike<{ data: { user: { id: string } | null } }> };
  from: (table: string) => any;
};

/**
 * Approve or reject a leave request from the browser (A2 / DATA-11).
 * Returns null on success, or a Thai message. `notify` runs ONLY after the database saved the new status.
 */
export async function decideLeaveRequest(
  client: DecisionClient,
  req: { id: string; employee_id?: string | null; leave_types?: { name?: string | null } | null; start_date?: string },
  status: "approved" | "rejected",
  notify: (employeeId: string, payload: { title: string; body: string; link: string; kind: string }) => Promise<void>,
  formatDate: (value: string) => string = (value) => value,
): Promise<string | null> {
  try {
    const { data: au } = await client.auth.getUser();
    const result = await client
      .from("leave_requests")
      .update({ status, decided_by: au.user?.id ?? null, decided_at: new Date().toISOString() })
      .eq("id", req.id)
      .select("id, status");
    if (!decisionSaved(result, status)) {
      if (result?.error) console.error("leave decision failed", result.error);
      return decisionErrorMessage(result?.error);
    }
  } catch (e) {
    console.error("leave decision failed", e);
    return decisionErrorMessage(e);
  }
  if (req.employee_id) {
    await notify(req.employee_id, {
      title: status === "approved" ? "อนุมัติการลาแล้ว ✅" : "คำขอลาไม่ได้รับอนุมัติ",
      body: `${req.leave_types?.name ?? ""} · ${req.start_date ? formatDate(req.start_date) : ""}`,
      link: "/time-leave",
      kind: "leave",
    });
  }
  return null;
}
