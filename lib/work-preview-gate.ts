/** Work route is off everywhere except two QA-only cases. It never opens on the
 * production database, even if every flag is set.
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
