/** QA preview gate for /work. On its own it never opens on the production
 * database, even if every QA flag is set; production uses workLiveEnabled below.
 * It opens only in two QA cases:
 *  1) Local development against a local Supabase (127.0.0.1:54321).
 *  2) Hosted QA: the people-qa project (ref below) + PEOPLE_WORK_QA=1, outside
 *     Vercel production. Work code uses only the signed-in session client.
 */
export const PEOPLE_QA_SUPABASE_URL = "https://tijwqmrcbudokiyixlzz.supabase.co";
const PRODUCTION_PROJECT_REF = "bhvbkqcporxbfobehvns";

export function workPreviewEnabled(env: Readonly<Record<string,string|undefined>>): boolean {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (url.includes(PRODUCTION_PROJECT_REF)) return false;
  const local = env.NODE_ENV === "development" &&
    env.WORK_COOKIE_QA === "1" &&
    url === "http://127.0.0.1:54321" &&
    !env.VERCEL && !env.VERCEL_ENV && !env.NEXT_PUBLIC_VERCEL_ENV &&
    !env.SUPABASE_SERVICE_ROLE_KEY;
  const hostedQa = env.PEOPLE_WORK_QA === "1" &&
    url === PEOPLE_QA_SUPABASE_URL &&
    env.VERCEL_ENV !== "production" && env.NEXT_PUBLIC_VERCEL_ENV !== "production";
  return local || hostedQa;
}

/** Production release of /work (not /traffic-board). Off unless all are true:
 *  PEOPLE_WORK_LIVE=1, the production Supabase project, and Vercel production.
 *  Set the flag only after migrations 0026 + 0027 ran on production and passed
 *  the post-run checks in docs/people-work-production-runbook.md.
 *  Removing the flag (and redeploying) turns /work back into a 404.
 */
export const PRODUCTION_SUPABASE_URL = "https://" + PRODUCTION_PROJECT_REF + ".supabase.co";

export function workLiveEnabled(env: Readonly<Record<string,string|undefined>>): boolean {
  return env.PEOPLE_WORK_LIVE === "1" &&
    env.NEXT_PUBLIC_SUPABASE_URL === PRODUCTION_SUPABASE_URL &&
    env.VERCEL_ENV === "production";
}

/** Gate for /work, /work/settings, the Work menu and Work session adapters. */
export function workEnabled(env: Readonly<Record<string,string|undefined>>): boolean {
  return workPreviewEnabled(env) || workLiveEnabled(env);
}
