import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, Card, EmptyState } from "@/components/ui";
import { IncidentForm } from "@/components/incidents/IncidentForm";
import { IncidentRow } from "@/components/incidents/IncidentRow";
import { ListPager, PageOutOfRange } from "@/components/ListPager";
import { parsePage, pageRange, LIST_PAGE_SIZE } from "@/lib/long-lists";

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const ctx = (await getAccessContext())!;
  if (!can(ctx, "incidents", "view") && !can(ctx, "incidents", "create")) redirect("/dashboard");
  const supabase = await createClient();
  const canCreate = can(ctx, "incidents", "create");
  const canEdit = can(ctx, "incidents", "edit");

  // DATA-14: แบ่งหน้าละ 50 เคส + ยอดรวม/เคสเปิดนับจากฐาน (เดิมนับจากรายการที่ถูกตัดที่ 1,000 แถว)
  const page = parsePage((await searchParams).page);
  const { from, to } = pageRange(page);
  const [{ data: incidents, count: totalCount }, { count: openCount }] = await Promise.all([
    supabase
      .from("incidents")
      .select(
        "id, title, description, category, level, status, decision, created_at, employees!incidents_employee_id_fkey(first_name, nickname), corrective_actions(id, action_type, details)",
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
    supabase.from("incidents").select("id", { count: "exact", head: true }).or("status.is.null,status.neq.closed"),
  ]);

  const { data: emps } = await supabase
    .from("employees")
    .select("id, first_name, nickname")
    .order("first_name");
  const employees = (emps ?? []).map((e) => ({ id: e.id, name: e.nickname || e.first_name }));

  const list = incidents ?? [];
  let total = totalCount ?? list.length;
  // DATA-14 N3: เปิดหน้าเกินแถวสุดท้าย ฐานตอบช่วงว่าง (ไม่มี count) → นับแยกด้วยเงื่อนไขเดียวกัน ให้ยอดรวม/จำนวนหน้าไม่เป็น 0
  if (!list.length && page > 1) {
    const { count: all } = await supabase.from("incidents").select("id", { count: "exact", head: true });
    total = all ?? 0;
  }
  const open = openCount ?? list.filter((i) => i.status !== "closed").length;

  return (
    <div>
      <PageHeader
        title="วินัย & เหตุการณ์"
        icon="ShieldAlert"
        subtitle={`${total.toLocaleString("th-TH")} เคส · ${open.toLocaleString("th-TH")} เปิดอยู่`}
        action={canCreate ? <IncidentForm employees={employees} reporterId={ctx.employeeId} /> : undefined}
      />

      <Card className="mb-5 bg-rose-soft/50 border-rose-soft">
        <p className="text-sm text-ink/80">
          ข้อมูลในหน้านี้เป็นความลับสูง — เห็นได้เฉพาะผู้มีสิทธิ์ และทุกการกระทำถูกบันทึก กระบวนการเป็นธรรม:
          เปิดเคส → HR พิจารณา → ขอคำชี้แจง → ตัดสิน → ปิดเคส
        </p>
      </Card>

      {list.length ? (
        <div className="space-y-2.5">
          {list.map((inc) => (
            <IncidentRow key={inc.id} inc={inc} canEdit={canEdit} />
          ))}
          <ListPager basePath="/incidents" page={page} total={total} pageSize={LIST_PAGE_SIZE} unit="เคส" />
        </div>
      ) : page > 1 ? (
        <PageOutOfRange basePath="/incidents" page={page} total={total} pageSize={LIST_PAGE_SIZE} />
      ) : (
        <EmptyState icon="ShieldCheck" title="ยังไม่มีเคส" subtitle="ดีมาก! ยังไม่มีเหตุการณ์ที่ต้องบันทึก" />
      )}
    </div>
  );
}
