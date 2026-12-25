// Copied to app/api/work-qa/route.ts ONLY in a disposable CI Next app.
// No route in the actual People app, no login endpoint, no admin client.
import { NextResponse } from "next/server";
import { loadSessionWorkNavigation } from "@/lib/work-project-read-server";
import { runSessionWorkCommand } from "@/lib/work-command-server";
import type { WorkOperation } from "@/lib/work-commands";
import type { WorkCommandScope } from "@/lib/work-session-command";

export const dynamic = "force-dynamic";
function enabled() {
  return process.env.WORK_COOKIE_QA === "1" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === "http://127.0.0.1:54321" &&
    !process.env.SUPABASE_SERVICE_ROLE_KEY;
}
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, {status, headers: {"Cache-Control": "no-store"}});
export async function GET(request: Request) {
  if (!enabled()) return json({error: "disabled"}, 404);
  const url = new URL(request.url);
  return json(await loadSessionWorkNavigation(url.searchParams.get("project") ?? undefined, url.searchParams.get("week") ?? undefined));
}
export async function POST(request: Request) {
  if (!enabled()) return json({error: "disabled"}, 404);
  try {
    const body = await request.json() as {op: WorkOperation; input: Record<string, unknown>; scope: WorkCommandScope};
    return json(await runSessionWorkCommand(body.op, body.input, body.scope));
  } catch {
    return json({ok: false}, 400);
  }
}
