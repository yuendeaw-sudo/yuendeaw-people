import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { COMPANY_HOLIDAYS } from "@/lib/company-calendar";
import { TrafficBoardView } from "@/components/work/TrafficBoardView";

export default async function TrafficBoardPage() {
  const ctx = await getAccessContext();
  if (!ctx) redirect("/login");
  // Staff leave data must never be sent to non-owner clients until scoped PM RLS exists.
  if (!ctx.isOwner) redirect("/dashboard");
  const supabase = await createClient();
  const [employeesResult, leavesResult] = await Promise.all([
    supabase.from("employees").select("id, first_name, nickname").eq("status", "active").order("first_name"),
    supabase.from("leave_requests")
      .select("employee_id, start_date, end_date, total_days, leave_types(key)")
      .eq("status", "approved")
      .order("start_date", { ascending: false })
      .limit(1000),
  ]);
  const loadError = !!employeesResult.error || !!leavesResult.error;
  const employees = (employeesResult.data ?? []).map(e => ({
    id: e.id, name: e.nickname || e.first_name || "พนักงาน", capacity: 40,
  }));
  const leaves = (leavesResult.data ?? []).filter(r => {
    const type = r.leave_types as unknown as { key: string } | null;
    return type && !["wfh", "onsite", "event"].includes(type.key);
  }).map(r => ({
    employeeId: r.employee_id, start: r.start_date, end: r.end_date, days: Number(r.total_days),
  }));
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-muted">People / Work</p>
        <h1 className="mt-1 text-2xl font-bold text-ink">Traffic Board</h1>
        <p className="mt-1 text-sm text-muted">ข้อมูลพนักงานและวันลาที่อนุมัติจาก People · วันหยุดตามประกาศบริษัท · ชั่วโมงงานยังไม่เชื่อม</p>
      </div>
      <TrafficBoardView employees={employees} leaves={leaves} holidays={COMPANY_HOLIDAYS} loadError={loadError} />
    </main>
  );
}
