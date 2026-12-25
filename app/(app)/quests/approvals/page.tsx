import Link from "next/link";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, Card, Badge } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { QuestApproval } from "@/components/quests/QuestApproval";
import { fetchAllRows } from "@/lib/long-lists";

// closed = กลุ่มที่จบแล้ว แสดงแค่ล่าสุด CLOSED_LIMIT รายการ (DATA-14); กลุ่มที่ยังต้องทำงานดึงครบทุกแถว
const GROUPS: { keys: string[]; title: string; tone: string; closed?: boolean }[] = [
  { keys: ["submitted"], title: "รอตรวจ", tone: "grape" },
  { keys: ["submitted_for_review"], title: "รอตรวจผลงาน", tone: "grape" },
  { keys: ["awaiting_employee"], title: "รอพนักงานยืนยัน", tone: "amber" },
  { keys: ["needs_revision"], title: "ขอแก้ไข (อยู่ที่พนักงาน)", tone: "amber" },
  { keys: ["in_progress"], title: "กำลังทำ", tone: "brand" },
  { keys: ["completed"], title: "สำเร็จแล้ว", tone: "mint", closed: true },
  { keys: ["failed", "cancelled"], title: "ไม่สำเร็จ / ยกเลิก", tone: "sand", closed: true },
];
const CLOSED_LIMIT = 30;
const QUEST_SELECT = "*, employees!quests_employee_id_fkey(first_name, nickname)";

export default async function QuestApprovalsPage() {
  const ctx = (await getAccessContext())!;
  const canApprove = ctx.isOwner || can(ctx, "growth", "approve") || can(ctx, "growth", "view");
  if (!canApprove) redirect("/quests");
  const supabase = await createClient();

  // DATA-14: เดิมดึงภารกิจทั้งระบบในคำขอเดียว เกิน 1,000 แถวแล้ว "รอตรวจ" อาจหายเงียบ
  // ตอนนี้: กลุ่มที่ยังต้องทำงานดึงครบแบบแบ่งหน้า · กลุ่มที่จบแล้วดึงล่าสุด 30 รายการ + ยอดรวมจาก count
  const openKeys = GROUPS.filter((g) => !g.closed).flatMap((g) => g.keys);
  const closedGroups = GROUPS.filter((g) => g.closed);
  const [openRes, closedRes, { data: badges }] = await Promise.all([
    fetchAllRows<any>((a, b) =>
      supabase
        .from("quests")
        .select(QUEST_SELECT)
        .in("status", openKeys)
        .order("updated_at", { ascending: false })
        .order("id", { ascending: false })
        .range(a, b)
    ),
    Promise.all(
      closedGroups.map((g) =>
        supabase
          .from("quests")
          .select(QUEST_SELECT, { count: "exact" })
          .in("status", g.keys)
          .order("updated_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(CLOSED_LIMIT)
      )
    ),
    supabase.from("badges").select("name, tier").eq("is_active", true).order("sort_order"),
  ]);

  const closedTotals: Record<string, number> = {};
  const list: any[] = [...openRes.rows];
  closedGroups.forEach((g, i) => {
    const rows = closedRes[i]?.data ?? [];
    list.push(...rows);
    closedTotals[g.title] = closedRes[i]?.count ?? rows.length;
  });
  const pending = list.filter((q) => ["submitted", "submitted_for_review"].includes(q.status)).length;

  return (
    <div className="space-y-6">
      <Link href="/quests" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <Icon name="ChevronLeft" className="size-4" /> Growth Quest
      </Link>
      <PageHeader
        title="อนุมัติภารกิจ"
        icon="ClipboardCheck"
        subtitle={`${pending} ภารกิจรอคุณตรวจ`}
      />

      {list.length === 0 && (
        <Card><p className="text-sm text-muted">ยังไม่มีภารกิจในระบบ</p></Card>
      )}

      {GROUPS.map((g) => {
        const items = list.filter((q) => g.keys.includes(q.status));
        if (!items.length) return null;
        const groupTotal = g.closed ? closedTotals[g.title] ?? items.length : items.length;
        return (
          <section key={g.title}>
            <h2 className="text-sm font-semibold text-muted mb-3 flex items-center gap-2">
              {g.title} <Badge tone={g.tone}>{groupTotal.toLocaleString("th-TH")}</Badge>
              {groupTotal > items.length && (
                <span className="text-xs font-normal">แสดง {items.length.toLocaleString("th-TH")} รายการล่าสุด</span>
              )}
            </h2>
            <div className="grid md:grid-cols-2 gap-4">
              {items.map((q) => (
                <QuestApproval key={q.id} q={q} badges={badges ?? []} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
