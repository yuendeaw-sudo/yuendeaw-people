import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, EmptyState } from "@/components/ui";
import { ApplicationsBrowser } from "@/components/applications/ApplicationsBrowser";
import { PublicApplicationLinks } from "@/components/applications/PublicApplicationLinks";
import { ListPager } from "@/components/ListPager";
import { parsePage, pageRange } from "@/lib/long-lists";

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
  const total = count ?? list.length;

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
          {total > APPS_PAGE_SIZE && (
            <p className="text-xs text-muted">
              ใบสมัครทั้งหมด {total} ใบ แบ่งหน้าละ {APPS_PAGE_SIZE} ใบ · ตัวกรองและตัวเลขด้านล่างนับเฉพาะหน้านี้
            </p>
          )}
          <ApplicationsBrowser apps={list} />
          <ListPager basePath="/applications" page={page} total={total} pageSize={APPS_PAGE_SIZE} unit="ใบ" />
        </>
      ) : page > 1 && total > 0 ? (
        <ListPager basePath="/applications" page={page} total={total} pageSize={APPS_PAGE_SIZE} unit="ใบ" />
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
