// Only current staff records may enter the office; Google email/domain alone is insufficient.
export const STAFF_TYPES = new Set(["full_time", "probation", "part_time", "hybrid", "intern"]);
export const STAFF_STATUSES = new Set(["active", "probation", "intern"]);

export function isCurrentStaff(employee: { user_id?: string | null; status?: string; employment_types?: { key?: string } | null } | null, userId: string): boolean {
  return !!employee && employee.user_id === userId && STAFF_STATUSES.has(employee.status ?? "") && STAFF_TYPES.has(employee.employment_types?.key ?? "");
}

// Office entry also requires an active People OS account (app_users.is_active === true),
// so a departed or suspended person cannot enter even if their employee row still looks current.
export function isOfficeEligible(employee: Parameters<typeof isCurrentStaff>[0], profile: { is_active?: boolean | null } | null, userId: string): boolean {
  return profile?.is_active === true && isCurrentStaff(employee, userId);
}

export function localReturnPath(value: string | null, fallback = "/office"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x20]/.test(value)) return fallback;
  const url = new URL(value, "https://people.yuendeaw.com");
  if (url.origin !== "https://people.yuendeaw.com") return fallback;
  // PPL-87: check the normalised result too — dot segments can collapse into a leading "//",
  // which a browser treats as another host when used as a Location header.
  const path = url.pathname + url.search + url.hash;
  return /^\/[/\\]/.test(path) || /[\\\x00-\x20]/.test(url.pathname) ? fallback : path;
}
