import { notFound, redirect } from "next/navigation";
import { workPreviewEnabled } from "@/lib/work-preview-gate";
import { getAccessContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { selectedMonday, shift, weekKey } from "@/lib/traffic-week";
import { COMPANY_HOLIDAYS } from "@/lib/company-calendar";
import { TrafficBoardView } from "@/components/work/TrafficBoardView";

export const dynamic = "force-dynamic";

export default async function TrafficBoardPage({searchParams}:{searchParams:Promise<{week?:string|string[]}>}) {
  // This legacy owner-only estimate is also a Work prototype. Do not expose
  // employee/leave reads in hosted previews before isolated role QA and release.
  if (!workPreviewEnabled(process.env)) notFound();
  const ctx = await getAccessContext();
  if (!ctx) redirect("/login");
  // Staff leave data must never be sent to non-owner clients until scoped PM RLS exists.
  if (!ctx.isOwner) redirect("/dashboard");
  const supabase = await createClient();
  const week = selectedMonday((await searchParams).week);
  const weekStart = weekKey(week);
  const weekEnd = weekKey(shift(week,6));
  // Fetch only overlapping approved leave; never send unrelated history to the client.
  const loadApprovedLeaves = async () => {
    const records: Array<{employee_id:string;start_date:string;end_date:string;total_days:number|string;leave_types:unknown}> = [];
    for (let offset = 0; ; offset += 500) {
      const page = await supabase.from("leave_requests")
        .select("employee_id, start_date, end_date, total_days, leave_types(key)")
        .eq("status", "approved").lte("start_date", weekEnd).gte("end_date", weekStart)
        .order("start_date", { ascending: false }).order("id")
        .range(offset, offset + 499);
      if (page.error) return { data: null, error: page.error };
      records.push(...((page.data ?? []) as typeof records));
      if ((page.data?.length ?? 0) < 500) break;
    }
    return { data: records, error: null };
  };
  const loadEmployees = async () => {
    const records: Array<{id:string;first_name:string;nickname:string|null}> = [];
    for (let offset = 0; ; offset += 500) {
      const page = await supabase.from("employees").select("id, first_name, nickname")
        .eq("status", "active").order("first_name").order("id").range(offset, offset+499);
      if (page.error) return {data:null,error:page.error};
      records.push(...(page.data ?? []));
      if ((page.data?.length ?? 0) < 500) break;
    }
    return {data:records,error:null};
  };
  const [employeesResult, leavesResult] = await Promise.all([
    loadEmployees(),
    loadApprovedLeaves(),
  ]);
  const loadError = !!employeesResult.error || !!leavesResult.error || (leavesResult.data ?? []).some(r => !(r.leave_types as {key?:string}|null)?.key);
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
      <TrafficBoardView weekStart={weekStart} employees={loadError?[]:employees} leaves={loadError?[]:leaves} holidays={COMPANY_HOLIDAYS} loadError={loadError} />
    </main>
  );
}
