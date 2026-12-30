// Date windows for the owner's team overview on /time-leave (DATA-07).
// Queries are bounded by dates in Thai time, never by a row count, so old
// pending OT and long upcoming-leave lists are not cut off. No imports so tests
// can load it directly.

export function bangkokToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

/** First and last day (YYYY-MM-DD) of the Thai calendar month that contains `today`. */
export function monthRange(today: string): { start: string; end: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** YYYY-MM-DD plus n days (calendar arithmetic, no time zone shift). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Upcoming approved leave shown to the owner: everything that has not ended and starts within this many days. */
export const UPCOMING_LEAVE_WINDOW_DAYS = 365;

/** Leave types that are work arrangements, not absence. */
export const NON_ABSENCE_LEAVE_KEYS = ["wfh", "onsite", "event"];

export type OTRow = { status: string; work_date: string | null; amount: number | string | null };

/** Month totals from rows already limited to approved OT in the month. */
export function otMonthTotals(rows: OTRow[], range: { start: string; end: string }) {
  const inMonth = rows.filter(r => r.status === "approved" && !!r.work_date && r.work_date >= range.start && r.work_date <= range.end);
  return { count: inMonth.length, total: inMonth.reduce((s, r) => s + Number(r.amount || 0), 0) };
}
