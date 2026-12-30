import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, EmptyState } from "@/components/ui";
import { ApplicationsBrowser } from "@/components/applications/ApplicationsBrowser";
import { PublicApplicationLinks } from "@/components/applications/PublicApplicationLinks";
import { ListPager, PageOutOfRange } from "@/components/ListPager";
import { parsePage, pageRange, pageCount } from "@/lib/long-lists";

// DATA-14: แบ่งหน้าละ 200 ใบ (เดิมดึงทั้งตาราง เกิน 1,000 ใบจะถูกตัดเงียบ) — แก้เฉพาะการแบ่งหน้า ไม่แตะสิทธิ์/ตัวกรอง
const APPS_PAGE_SIZE = 200;

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const ctx = (await getAccessContext())!;
  if (!can(ctx, "applications", "view")) redirect("/dashboard");
  const supabase = await createClient();
  const page = parsePage((await searchParams).page);
  const { from, to } = pageRange(page, APPS_PAGE_SIZE);

  const { data: apps, count } = await supabase
    .from("applications")
    .select(
      "id, full_name, nickname, applicant_type, kind, age, location, email, stage, interested_roles, tags, hr_recommendation, score, intro_video_url, portfolio_url, portfolio_links, available_date, expected_salary, photo_url, created_at",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to);

  const list = apps ?? [];
  let total = count ?? list.length;
  // DATA-14 N3: เปิดหน้าเกินแถวสุดท้าย ฐานตอบช่วงว่าง (ไม่มี count) → นับแยกด้วยเงื่อนไขเดียวกัน ให้ยอดรวม/จำนวนหน้าไม่เป็น 0
  if (!list.length && page > 1) {
    const { count: all } = await supabase.from("applications").select("id", { count: "exact", head: true });
    total = all ?? 0;
  }
  const paged = total > APPS_PAGE_SIZE;
  const th = (v: number) => v.toLocaleString("th-TH");

  return (
    <div className="space-y-6">
      <PageHeader
        title="ใบสมัคร · Talent Pool"
        icon="FileUser"
        subtitle="คลังคนเก่งที่อยากร่วมงานกับยืนเดี่ยว"
        action={<PublicApplicationLinks />}
      />

      {list.length ? (
        <>
          {paged && (
            <>
              {/* DATA-14 N2: กล่องแจ้งให้เห็นชัด + ตัวเปลี่ยนหน้าด้านบนอีกชุด (ไม่ต้องเลื่อนผ่าน 200 ใบ) */}
              <div role="note" className="rounded-xl border border-amber-soft bg-amber-soft/70 px-4 py-3 text-sm text-ink/90">
                <b>มีใบสมัคร {th(total)} ใบ</b> แสดงทีละ {th(APPS_PAGE_SIZE)} ใบ (หน้า {th(page)} จาก{" "}
                {th(pageCount(total, APPS_PAGE_SIZE))}) · ช่องค้นหา ตัวกรอง และตัวเลขสรุปด้านล่างใช้กับ {th(list.length)}{" "}
                ใบในหน้านี้เท่านั้น
              </div>
              <ListPager basePath="/applications" page={page} total={total} pageSize={APPS_PAGE_SIZE} unit="ใบ" position="top" />
            </>
          )}
          <ApplicationsBrowser apps={list} paged={paged} />
          <ListPager basePath="/applications" page={page} total={total} pageSize={APPS_PAGE_SIZE} unit="ใบ" />
        </>
      ) : page > 1 ? (
        <PageOutOfRange basePath="/applications" page={page} total={total} pageSize={APPS_PAGE_SIZE} />
      ) : (
        <EmptyState
          icon="FileUser"
          title="ยังไม่มีใบสมัคร"
          subtitle="เลือกหน้าสมัครฝึกงานหรือสมัครพนักงานจากเมนูด้านบน แล้วแชร์ลิงก์เพื่อเริ่มเก็บ Talent Pool"
        />
      )}
    </div>
  );
}
