// Pure weekly projection. Calendar keys are Bangkok dates, not browser-local timestamps.
// Planned allocation is not time actually worked; no implicit distribution across days.
export type DailyCapacity = { date: string; minutes: number | null };
export type WeeklyPerson = { employeeId: string; capacity: readonly DailyCapacity[] };
export type WorkAssignmentPlan = {
  taskId: string;
  employeeId: string;
  /** null = no hours yet (0039): no planned days allowed, nothing counted as unplanned. */
  allocationMinutes: number | null;
  days: readonly { date: string; minutes: number }[];
};
export type WeeklyWorkloadRow = {
  employeeId: string;
  days: { date: string; availableMinutes: number | null; plannedMinutes: number | null; overloaded: boolean | null }[];
  availableMinutes: number | null;
  plannedMinutes: number | null;
  unplannedMinutes: number | null;
  loadRatio: number | null;
  overloaded: boolean | null;
};
const DAY = 86400000;
function calendarDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Invalid calendar date");
  const time = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== value)
    throw new Error("Invalid calendar date");
  return time;
}
function validMinutes(value: number, allowZero = false) {
  if (!Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) throw new Error("Invalid minutes");
}
function add(a: number, b: number) {
  const sum = a + b;
  validMinutes(sum, true);
  return sum;
}
/**
 * null assignments = unavailable/unverified source (never zero).
 * [] = caller has verified a complete, authorized empty source.
 * Each assignment must include all its explicitly planned dates, not only this week.
 * Unplanned remainder is backlog across the supplied assignments, not a weekly total.
 * Unknown capacity propagates; a known overloaded day still raises a warning.
 */
export function projectWeeklyWorkload(
  weekStart: string,
  people: readonly WeeklyPerson[],
  assignments: readonly WorkAssignmentPlan[] | null,
): WeeklyWorkloadRow[] {
  const start = calendarDate(weekStart);
  if (new Date(start).getUTCDay() !== 1) throw new Error("Week must start on Monday");
  const dates = Array.from({ length: 7 }, (_, i) => new Date(start + i * DAY).toISOString().slice(0,10));
  const dateSet = new Set(dates);
  const rows = new Map<string, { capacity: Map<string, number | null>; planned: Map<string, number>; unplanned: number }>();
  for (const person of people) {
    if (!person.employeeId || rows.has(person.employeeId)) throw new Error("Invalid or duplicate employee");
    const capacity = new Map<string, number | null>();
    for (const day of person.capacity) {
      if (!dateSet.has(day.date) || capacity.has(day.date)) throw new Error("Invalid or duplicate capacity date");
      if (day.minutes !== null) validMinutes(day.minutes, true);
      capacity.set(day.date, day.minutes);
    }
    rows.set(person.employeeId, { capacity, planned: new Map(), unplanned: 0 });
  }
  const seen = new Set<string>();
  for (const assignment of assignments ?? []) {
    const row = rows.get(assignment.employeeId);
    if (!row || !assignment.taskId) throw new Error("Assignment outside supplied employee scope");
    const key = JSON.stringify([assignment.taskId, assignment.employeeId]);
    if (seen.has(key)) throw new Error("Duplicate assignment");
    seen.add(key);
    if (assignment.allocationMinutes !== null) validMinutes(assignment.allocationMinutes);
    else if (assignment.days.length) throw new Error("Plan without assignment allocation");
    let scheduled = 0;
    const plannedDates = new Set<string>();
    for (const day of assignment.days) {
      calendarDate(day.date);
      if (plannedDates.has(day.date)) throw new Error("Duplicate planned date");
      plannedDates.add(day.date);
      validMinutes(day.minutes);
      scheduled = add(scheduled, day.minutes);
      if (dateSet.has(day.date)) row.planned.set(day.date, add(row.planned.get(day.date) ?? 0, day.minutes));
    }
    if (assignment.allocationMinutes === null) continue;
    if (scheduled > assignment.allocationMinutes) throw new Error("Plan exceeds assignment allocation");
    row.unplanned = add(row.unplanned, assignment.allocationMinutes - scheduled);
  }
  return Array.from(rows, ([employeeId, row]) => {
    const days = dates.map(date => {
      const availableMinutes = row.capacity.get(date) ?? null;
      const plannedMinutes = assignments === null ? null : row.planned.get(date) ?? 0;
      return { date, availableMinutes, plannedMinutes,
        overloaded: availableMinutes === null || plannedMinutes === null ? null : plannedMinutes > availableMinutes };
    });
    const availableMinutes = days.some(day => day.availableMinutes === null) ? null :
      days.reduce((sum, day) => add(sum, day.availableMinutes ?? 0), 0);
    const plannedMinutes = assignments === null ? null :
      days.reduce((sum, day) => add(sum, day.plannedMinutes ?? 0), 0);
    const weeklyOverload = availableMinutes === null || plannedMinutes === null ? null : plannedMinutes > availableMinutes;
    const overloaded = weeklyOverload === true || days.some(day => day.overloaded === true) ? true :
      weeklyOverload === null || days.some(day => day.overloaded === null) ? null : false;
    return { employeeId, days, availableMinutes, plannedMinutes,
      unplannedMinutes: assignments === null ? null : row.unplanned,
      loadRatio: availableMinutes !== null && availableMinutes > 0 && plannedMinutes !== null ?
        plannedMinutes / availableMinutes : null,
      overloaded };
  });
}
