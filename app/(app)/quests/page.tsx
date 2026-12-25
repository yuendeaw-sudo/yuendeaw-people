import Link from "next/link";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, StatCard, EmptyState } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { QuestForm } from "@/components/quests/QuestForm";
import { QuestCard } from "@/components/quests/QuestCard";
import { ListPager, PageOutOfRange } from "@/components/ListPager";
import { parsePage, pageRange, LIST_PAGE_SIZE } from "@/lib/long-lists";

export default async function QuestsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const ctx = (await getAccessContext())!;
  const supabase = await createClient();
  const canApprove = ctx.isOwner || can(ctx, "growth", "approve") || can(ctx, "growth", "view");

  if (!ctx.employeeId) {
    return (
      <div>
        <PageHeader title="Growth Quest" icon="Target" subtitle="ภารกิจเติบโต" />
        <EmptyState icon="UserPlus" title="ยังไม่มีข้อมูลพนักงาน" subtitle="ผูกบัญชีกับข้อมูลพนักงานก่อนเริ่มตั้งภารกิจ" />
      </div>
    );
  }

  // DATA-14: แบ่งหน้าละ 50 ภารกิจ + ตัวเลข "กำลังทำ/สำเร็จแล้ว" นับจากฐาน (ไม่ขึ้นกับหน้าที่แสดง)
  const page = parsePage((await searchParams).page);
  const { from, to } = pageRange(page);
  const countStatus = (status: string) =>
    supabase.from("quests").select("id", { count: "exact", head: true }).eq("employee_id", ctx.employeeId).eq("status", status);
  const [{ data: quests, count: totalCount }, { data: myBadges }, { count: inProgressCount }, { count: completedCount }] = await Promise.all([
    supabase
      .from("quests")
      .select("*", { count: "exact" })
      .eq("employee_id", ctx.employeeId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
    supabase.from("employee_badges").select("points").eq("employee_id", ctx.employeeId),
    countStatus("in_progress"),
    countStatus("completed"),
  ]);

  const list = quests ?? [];
  let total = totalCount ?? list.length;
  // DATA-14 N3: เปิดหน้าเกินแถวสุดท้าย ฐานตอบช่วงว่าง (ไม่มี count) → นับแยกด้วยเงื่อนไขเดียวกัน ให้ยอดรวม/จำนวนหน้าไม่เป็น 0
  if (!list.length && page > 1) {
    const { count: all } = await supabase.from("quests").select("id", { count: "exact", head: true }).eq("employee_id", ctx.employeeId);
    total = all ?? 0;
  }
  const inProgress = inProgressCount ?? list.filter((q) => q.status === "in_progress").length;
  const completed = completedCount ?? list.filter((q) => q.status === "completed").length;
  const points = (myBadges ?? []).reduce((s, b) => s + Number(b.points || 0), 0);
  const badgeCount = (myBadges ?? []).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Growth Quest · ภารกิจเติบโต"
        icon="Target"
        subtitle="ตั้งภารกิจของตัวเอง รับ Badge รางวัล และคะแนน Performance"
        action={
          <div className="flex gap-2">
            {canApprove && (
              <Link href="/quests/approvals" className="btn-ghost"><Icon name="ClipboardCheck" className="size-4" /> อนุมัติภารกิจ</Link>
            )}
            <QuestForm employeeId={ctx.employeeId} />
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Badge ที่มี" value={badgeCount} icon="Award" tone="amber" />
        <StatCard label="กำลังทำ" value={inProgress} icon="Loader" tone="brand" />
        <StatCard label="สำเร็จแล้ว" value={completed} icon="CircleCheck" tone="mint" />
        <StatCard label="Performance Points" value={points} icon="Sparkles" tone="grape" />
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-muted">My Growth Quests</h2>
        <Link href="/quests/badges" className="text-xs font-semibold text-gold hover:underline">คลัง Badge →</Link>
      </div>

      {list.length ? (
        <div className="grid md:grid-cols-2 gap-4">
          {list.map((q) => (
            <QuestCard key={q.id} q={q} />
          ))}
        </div>
      ) : page > 1 ? (
        <PageOutOfRange basePath="/quests" page={page} total={total} pageSize={LIST_PAGE_SIZE} />
      ) : (
        <EmptyState
          icon="Target"
          title="ยังไม่มีภารกิจ"
          subtitle="ตั้งภารกิจแรกของคุณ แล้วเริ่มสะสม Badge กับคะแนน Performance 🚀"
        />
      )}
      <ListPager basePath="/quests" page={page} total={total} pageSize={LIST_PAGE_SIZE} unit="ภารกิจ" />
    </div>
  );
}
