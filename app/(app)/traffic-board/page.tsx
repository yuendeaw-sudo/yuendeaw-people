import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { WeekNavigator } from "@/components/work/WeekNavigator";
import { WorkloadMatrix } from "@/components/work/WorkloadMatrix";

export default async function TrafficBoardPage() {
  const ctx = await getAccessContext();
  if (!ctx) redirect("/login");
  // Preview is owner-only until scoped PM permissions and RLS are implemented.
  if (!ctx.isOwner) redirect("/dashboard");
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-muted">People / Work</p>
        <h1 className="mt-1 text-2xl font-bold text-ink">Traffic Board</h1>
        <p className="mt-1 text-sm text-muted">ตัวอย่างหน้าจอ — ยังไม่เชื่อมข้อมูลการทำงานจริง</p>
      </div>
      <WeekNavigator />
      <WorkloadMatrix />
    </main>
  );
}
