// Shared leave-entitlement math. One source for the dashboard card, the
// /time-leave balance panel and the request guard (DATA-05). It never reads
// leave_balances (that table has no writer and is empty on production).

/** Today as YYYY-MM-DD in Thai time (the server runs in UTC). */
export function bangkokToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

/** Whole months from start to today (YYYY-MM-DD strings, no time zone shift). */
export function tenureMonths(start?: string | null, today: string = bangkokToday()) {
  if (!start) return 0;
  const s = /^(\d{4})-(\d{2})-(\d{2})/.exec(start);
  const t = /^(\d{4})-(\d{2})-(\d{2})/.exec(today);
  if (!s || !t) return 0;
  let m = (Number(t[1]) - Number(s[1])) * 12 + (Number(t[2]) - Number(s[2]));
  if (Number(t[3]) < Number(s[3])) m -= 1;
  return Math.max(0, m);
}

/**
 * Leave days the way the database counts them (0031 leave_working_days, DATA-18):
 * Monday–Friday only, both ends included, half day = 0.5. Saturday and Sunday are
 * not counted (Fri → Mon = 2). Company holidays are not subtracted (owner decision).
 * Returns 0 for a weekend-only range or a bad range.
 */
export function countLeaveDays(start: string, end?: string | null, halfDay = false): number {
  const parse = (v?: string | null) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? "");
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  };
  const a = parse(start);
  const b = halfDay ? a : parse(end || start);
  if (isNaN(a) || isNaN(b) || b < a) return 0;
  let days = 0;
  for (let t = a; t <= b; t += 86400000) {
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6) days += 1;
  }
  return halfDay ? (days ? 0.5 : 0) : days;
}

/**
 * RAINBOW P1 (PPL-64): a single day (one date, or a half day) that is a Saturday or Sunday gets its own
 * wording instead of "ช่วงที่เลือก…" (a range). Returns "วันเสาร์" / "วันอาทิตย์", or null for a range or a weekday.
 */
export function singleWeekendDay(start: string, end?: string | null, halfDay = false): "วันเสาร์" | "วันอาทิตย์" | null {
  const last = halfDay ? start : (end || start);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start ?? "");
  if (!m || last !== start) return null;
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return dow === 6 ? "วันเสาร์" : dow === 0 ? "วันอาทิตย์" : null;
}

/** The database's sentence for "not enough days" (0031), used by the form's own check too (RAINBOW L3). */
export function leaveQuotaMessage(key: "annual" | "personal", left: number, asked: number): string {
  const name = key === "annual" ? "ลาพักร้อน" : "ลากิจ";
  return `วัน${name}คงเหลือไม่พอ เหลือ ${Math.max(0, left)} วัน (ขอ ${asked} วัน)`;
}

export function annualEntitlement(tiers: { years: number; days: number }[], years: number) {
  let days = 0;
  for (const t of (tiers ?? []).slice().sort((a, b) => a.years - b.years)) {
    if (years >= t.years) days = t.days;
  }
  return days;
}

export type LeavePolicyRow = {
  annual_quota_days: number | string | null;
  rules?: any;
  leave_types?: { key?: string | null } | null;
  employment_types?: { key?: string | null } | null;
};
export type LeaveRequestRow = {
  total_days: number | string | null;
  status: string;
  start_date: string;
  leave_types?: { key?: string | null } | null;
};

/**
 * Statuses that hold quota. "awaiting_confirm" is special leave keyed by HR that
 * waits for the employee to confirm; it holds quota like "pending" so the guard
 * and the balance agree. (Owner decision pending: count from awaiting_confirm or
 * only after confirm. Flip this list if the owner chooses "after confirm".)
 */
export const LEAVE_HOLDING_STATUSES = ["approved", "pending", "awaiting_confirm"] as const;

/** One rule for every screen: type + employment type, then all types (NULL), then full_time. */
export function pickLeavePolicy(policies: LeavePolicyRow[] | null | undefined, key: string, employmentTypeKey = "full_time") {
  const list = policies ?? [];
  return list.find(p => p.leave_types?.key === key && p.employment_types?.key === employmentTypeKey) ??
    list.find(p => p.leave_types?.key === key && !p.employment_types?.key) ??
    list.find(p => p.leave_types?.key === key && p.employment_types?.key === "full_time") ??
    null;
}

export type LeaveTypeTotals = {
  /** Approved and already started (today counts as started). */
  used: number;
  /** Approved, starts after today. */
  planned: number;
  /** Waiting for a manager. */
  pending: number;
  /** HR-keyed special leave waiting for the employee. */
  awaitingConfirm: number;
};
export type QuotaBalance = LeaveTypeTotals & {
  entitled: number;
  /** used + planned */
  booked: number;
  /** What a new request may still take: entitled − booked − pending − awaitingConfirm. */
  available: number;
};
export type LeaveSummary = {
  year: number;
  today: string;
  months: number;
  years: number;
  annual: QuotaBalance & { locked: boolean; monthsToUnlock: number };
  personal: QuotaBalance;
  sick: LeaveTypeTotals & { cap: number };
};

export function summarizeLeave(input: {
  policies: LeavePolicyRow[] | null | undefined;
  requests: LeaveRequestRow[] | null | undefined;
  startDate?: string | null;
  employmentTypeKey?: string;
  today?: string;
}): LeaveSummary {
  const today = input.today ?? bangkokToday();
  const year = Number(today.slice(0, 4));
  const et = input.employmentTypeKey ?? "full_time";
  const inYear = (input.requests ?? []).filter(r =>
    (LEAVE_HOLDING_STATUSES as readonly string[]).includes(r.status) &&
    r.start_date >= `${year}-01-01` && r.start_date <= `${year}-12-31`);

  const totals = (key: string): LeaveTypeTotals => {
    const t = { used: 0, planned: 0, pending: 0, awaitingConfirm: 0 };
    for (const r of inYear) {
      if (r.leave_types?.key !== key) continue;
      const d = Number(r.total_days || 0);
      if (r.status === "approved") { if (r.start_date > today) t.planned += d; else t.used += d; }
      else if (r.status === "pending") t.pending += d;
      else if (r.status === "awaiting_confirm") t.awaitingConfirm += d;
    }
    return t;
  };
  const quota = (key: string, entitled: number): QuotaBalance => {
    const t = totals(key);
    const booked = t.used + t.planned;
    return { ...t, entitled, booked, available: Math.max(0, entitled - booked - t.pending - t.awaitingConfirm) };
  };

  const months = tenureMonths(input.startDate, today);
  const years = Math.floor(months / 12);

  const annualPolicy = pickLeavePolicy(input.policies, "annual", et);
  const tiers = annualPolicy?.rules?.tiers ?? [{ years: 1, days: Number(annualPolicy?.annual_quota_days ?? 6) }];
  const annual = quota("annual", annualEntitlement(tiers, years));

  const personalPolicy = pickLeavePolicy(input.policies, "personal", et);
  const personal = quota("personal", Number(personalPolicy?.annual_quota_days ?? 3));

  const sickPolicy = pickLeavePolicy(input.policies, "sick", et);

  return {
    year,
    today,
    months,
    years,
    annual: { ...annual, locked: years < 1, monthsToUnlock: Math.max(0, 12 - months) },
    personal,
    sick: { ...totals("sick"), cap: Number(sickPolicy?.annual_quota_days ?? 30) },
  };
}

/** Load policies + this year's quota-holding requests and summarise them. */
export async function loadLeaveSummary(
  supabase: any,
  employeeId: string,
  startDate?: string | null,
  employmentTypeKey = "full_time",
  today: string = bangkokToday()
): Promise<{ summary: LeaveSummary; error: boolean }> {
  const year = Number(today.slice(0, 4));
  const [{ data: policies, error: policyError }, { data: requests, error: requestError }] = await Promise.all([
    supabase
      .from("leave_policies")
      .select("annual_quota_days, rules, leave_types(key), employment_types(key)")
      .order("created_at"),
    supabase
      .from("leave_requests")
      .select("total_days, status, start_date, leave_types(key)")
      .eq("employee_id", employeeId)
      .in("status", [...LEAVE_HOLDING_STATUSES])
      .gte("start_date", `${year}-01-01`)
      .lte("start_date", `${year}-12-31`),
  ]);
  return {
    summary: summarizeLeave({ policies, requests, startDate, employmentTypeKey, today }),
    error: !!(policyError || requestError),
  };
}

export type LeaveLimits = {
  annual: { locked: boolean; left: number; entitled: number; monthsToUnlock: number };
  personal: { left: number; entitled: number };
};

/** Request-guard view of the same summary: left = available. */
export function limitsFromSummary(s: LeaveSummary): LeaveLimits {
  return {
    annual: { locked: s.annual.locked, entitled: s.annual.entitled, left: s.annual.available, monthsToUnlock: s.annual.monthsToUnlock },
    personal: { entitled: s.personal.entitled, left: s.personal.available },
  };
}

/**
 * Remaining quota for the request guard (same numbers the balance panel shows).
 * Returns null when policies or requests could not be loaded: an empty load would
 * otherwise look like "nothing used yet" and grant the full quota (SNOW, seq 448).
 */
export async function computeLeaveLimits(
  supabase: any,
  employeeId: string,
  startDate?: string | null,
  employmentTypeKey = "full_time"
): Promise<LeaveLimits | null> {
  const { summary, error } = await loadLeaveSummary(supabase, employeeId, startDate, employmentTypeKey);
  if (error) return null;
  return limitsFromSummary(summary);
}
