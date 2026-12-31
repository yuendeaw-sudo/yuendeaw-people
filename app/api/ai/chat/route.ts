import { getAccessContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

type ChatMsg = { role: "user" | "assistant"; content: string };
const MAX_MESSAGES = 30;
const MAX_CONTENT = 12000;

export async function POST(req: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return new Response("unauthorized", { status: 401 });

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return new Response("OpenAI is not configured", { status: 503 });

  let body: { agentKey?: string; messages?: ChatMsg[] };
  try {
    body = await req.json();
  } catch {
    return new Response("bad request", { status: 400 });
  }
  if (!Array.isArray(body.messages) || body.messages.length > MAX_MESSAGES ||
      typeof body.agentKey !== "string" || body.agentKey.length > 100 ||
      !body.messages.every(m => m && (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" && m.content.length <= MAX_CONTENT)) {
    return new Response("invalid messages", { status: 400 });
  }
  const messages = body.messages.filter(m => m.content.trim());
  if (!messages.length) return new Response("no messages", { status: 400 });

  const supabase = await createClient();
  const { data: agent, error } = await supabase.from("ai_agents")
    .select("id, name, system_prompt, access")
    .eq("key", body.agentKey).eq("is_active", true).maybeSingle();
  if (error) return new Response("Agent lookup failed", { status: 503 });
  if (!agent) return new Response("ไม่พบ agent", { status: 404 });
  const access = (agent.access as { owner_only?: boolean } | null) ?? {};
  if (access.owner_only && !ctx.isOwner) return new Response("ไม่มีสิทธิ์เข้าถึง agent นี้", { status: 403 });

  const system = (agent.system_prompt as string | null) ||
    `คุณคือ "${agent.name}" ผู้ช่วย AI ของทีม YuenDeaw ตอบเป็นภาษาไทยอย่างกระชับและช่วยให้ทำงานได้จริง`;

  // Keep credentials and model calls exclusively on the server.
  let upstream: Response;
  try {
    upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_CHAT_MODEL || "gpt-4.1-mini",
        messages: [{ role: "system", content: system }, ...messages],
        stream: true,
        stream_options: { include_usage: true },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(55000),
    });
  } catch {
    return new Response("AI service unavailable", { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    return new Response("AI service unavailable", { status: 502 });
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstream.body!.getReader();
      let buffer = "";
      let usage: { prompt_tokens?: number; completion_tokens?: number } | null = null;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          buffer = events.pop() ?? "";
          for (const event of events) {
            for (const line of event.split("\n")) {
              if (!line.startsWith("data: ")) continue;
              const data = line.slice(6).trim();
              if (data === "[DONE]") continue;
              try {
                const chunk = JSON.parse(data);
                if (chunk.usage) usage = chunk.usage;
                const delta = chunk.choices?.[0]?.delta?.content;
                if (typeof delta === "string") controller.enqueue(encoder.encode(delta));
              } catch { /* Ignore non-JSON SSE frames */ }
            }
          }
        }
        if (usage) {
          try {
            await supabase.from("ai_usage_logs").insert({
              employee_id: ctx.employeeId,
              agent_id: agent.id,
              tokens: usage.completion_tokens ?? 0,
              meta: { input_tokens: usage.prompt_tokens ?? 0, provider: "openai" },
            });
          } catch { /* Logging must not block chat */ }
        }
      } catch {
        controller.enqueue(encoder.encode("\n\n[การเชื่อมต่อ AI ขัดข้อง]"));
      } finally {
        reader.releaseLock();
        controller.close();
      }
    },
    cancel() { void upstream.body?.cancel().catch(() => {}); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
