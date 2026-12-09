import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { getAccessContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function AIWorkplacePage() {
  const ctx = await getAccessContext();
  const supabase = await createClient();
  const { data: agents, error } = await supabase
    .from("ai_agents")
    .select("key, name, description, access")
    .eq("is_active", true)
    .order("name");

  const available = (agents ?? []).filter(agent => {
    const access = agent.access as { owner_only?: boolean } | null;
    return !access?.owner_only || ctx?.isOwner;
  });

  return (
    <div className="space-y-5">
      <PageHeader title="AI Workplace" icon="Sparkles"
        subtitle="ผู้ช่วย AI ของทีม YuenDeaw — ทดสอบผ่าน OpenAI ในระบบ People" />
      {error ? (
        <div className="card p-5 text-sm text-muted">ไม่สามารถโหลดรายชื่อผู้ช่วย AI ได้ กรุณาลองอีกครั้ง</div>
      ) : available.length === 0 ? (
        <div className="card p-5 text-sm text-muted">ยังไม่มีผู้ช่วย AI ที่เปิดใช้งานสำหรับบัญชีนี้</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {available.map(agent => (
            <Link key={agent.key} href={`/ai-workplace/${encodeURIComponent(agent.key)}`}
              className="card p-5 hover:border-brand transition-colors">
              <div className="flex items-center gap-2 font-semibold">
                <Icon name="Bot" className="size-5" />
                {agent.name}
              </div>
              <p className="text-sm text-muted mt-2">{agent.description || "เริ่มสนทนากับผู้ช่วย AI"}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
