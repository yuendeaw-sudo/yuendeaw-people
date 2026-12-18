/** Work route is deliberately local-development only until hosted QA and release approval.
 * Never permit a hosted database or service-role client, even if a flag is set.
 */
export function workPreviewEnabled(env: Readonly<Record<string,string|undefined>>): boolean {
  return env.NODE_ENV === "development" &&
    env.WORK_COOKIE_QA === "1" &&
    env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321" &&
    !env.VERCEL && !env.VERCEL_ENV && !env.NEXT_PUBLIC_VERCEL_ENV &&
    !env.SUPABASE_SERVICE_ROLE_KEY;
}
