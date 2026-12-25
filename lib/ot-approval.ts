// DATA-17: who may approve or reject an OT request.
// ot_requests has RLS on and no policies, so every write goes through /api/ot/decide.
// This file is the single place that decides "is this the approver's own request?".

/**
 * Board item 17 (owner deciding their own request) is still open.
 * Until the owner decides, the owner keeps today's behaviour.
 * To block the owner too, set this to false: the API, the pending list and the
 * decision box all read it.
 */
export const OWNER_MAY_DECIDE_OWN_OT = true;

export const SELF_OT_MESSAGE =
  "อนุมัติหรือปฏิเสธ OT ของตัวเองไม่ได้ ให้หัวหน้าหรือผู้มีสิทธิ์อนุมัติคนอื่นเป็นผู้ตัดสิน";

export type OTDecider = { isOwner: boolean; employeeId: string | null };
export type OTRowOwner = { employee_id: string | null };

export function isOwnOTRequest(viewer: OTDecider, row: OTRowOwner): boolean {
  return !!viewer.employeeId && row.employee_id === viewer.employeeId;
}

/** May this viewer approve or reject this row? (permission to approve OT is checked separately) */
export function mayDecideOT(viewer: OTDecider, row: OTRowOwner): boolean {
  if (!isOwnOTRequest(viewer, row)) return true;
  return viewer.isOwner && OWNER_MAY_DECIDE_OWN_OT;
}

/** Pending rows this viewer can act on: drops their own requests. */
export function visiblePendingOT<T extends OTRowOwner>(viewer: OTDecider, rows: T[]): T[] {
  return rows.filter((r) => mayDecideOT(viewer, r));
}
