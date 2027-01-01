/**
 * work.yuendeaw.com: the Work workspace on its own domain, served by this same
 * app and database. People OS (HR) pages never render on the Work host; they are
 * sent to people.yuendeaw.com. Sessions stay host-only: a person signs in on each
 * domain separately, so no HR session cookie is shared with another subdomain.
 * Pure functions only (no imports), so middleware, layout and tests share them.
 */
export const WORK_SITE_HOST = "work.yuendeaw.com";
export const PEOPLE_SITE_ORIGIN = "https://people.yuendeaw.com";
export const WORK_SITE_ORIGIN = "https://" + WORK_SITE_HOST;

/** People "งาน" menu target (WORK-TYPES-1): the Work domain on production; same-app /work on
 * Preview and local, which have no Work host of their own. */
export function workShellHref(env: Readonly<Record<string, string | undefined>>): string {
  return env.VERCEL_ENV === "production" ? WORK_SITE_ORIGIN + "/work" : "/work";
}

/** Exact host match only (port and case ignored); never a suffix or prefix match. */
export function isWorkSiteHost(host: string | null | undefined): boolean {
  if (!host) return false;
  return host.trim().toLowerCase().replace(/:\d+$/, "") === WORK_SITE_HOST;
}

/** Paths that may render on the Work host. Everything else belongs to People OS. */
export function workSiteAllows(pathname: string): boolean {
  if (pathname === "/" || pathname === "/pending" || pathname === "/robots.txt" || pathname === "/sitemap.xml") return true;
  return ["/work", "/login", "/auth", "/api"].some(p => pathname === p || pathname.startsWith(p + "/"));
}

/** Where a People OS path asked on the Work host goes instead (same path and query). */
export function peopleSiteUrl(pathname: string, search: string): string {
  return PEOPLE_SITE_ORIGIN + pathname + search;
}

/** Signed-out visitors of these Work host paths are sent to sign in, then back. */
export function workSiteNeedsSession(pathname: string): boolean {
  return pathname === "/" || pathname === "/work" || pathname.startsWith("/work/");
}

/** Default page after sign-in: the Work home on the Work host, the HR dashboard elsewhere. */
export function defaultReturnPath(host: string | null | undefined): string {
  return isWorkSiteHost(host) ? "/" : "/dashboard";
}

type Item = { key: string; label: string; href: string; icon: string };

/** Work host menu: no HR items. STANd drafts and settings only for the People owner (each page rechecks Work rights). */
export function workSiteNav(isOwner: boolean): { section: string; items: Item[] }[] {
  const work: Item[] = [{ key: "work", label: "โปรเจกต์", href: "/work", icon: "ClipboardList" }];
  if (isOwner) work.push(
    { key: "work-stand", label: "ลงโชว์ STANd", href: "/work/stand", icon: "Ticket" },
    { key: "work-settings", label: "ตั้งค่างาน", href: "/work/settings", icon: "Settings" },
  );
  return [
    { section: "งาน", items: work },
    { section: "ระบบอื่น", items: [{ key: "people-site", label: "People OS (บุคคล)", href: PEOPLE_SITE_ORIGIN + "/dashboard", icon: "Users" }] },
  ];
}
