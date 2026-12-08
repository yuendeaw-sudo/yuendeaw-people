import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, EmptyState } from "@/components/ui";
import { ApplicationsBrowser } from "@/components/applications/ApplicationsBrowser";
import { PublicApplicationLinks } from "@/components/applications/PublicApplicationLinks";

export default async function ApplicationsPage() {
  const ctx = (await getAccessContext())!;
  if (!can(ctx, "applications", "view")) redirect("/dashboard");
  const supabase = await createClient();

  const { data: apps } = await supabase
    .from("applications")
    .select(
      "id, full_name, nickname, applicant_type, kind, age, location, email, stage, interested_roles, tags, hr_recommendation, score, intro_video_url, portfolio_url, portfolio_links, available_date, expected_salary, photo_url, created_at"
    )
    .order("created_at", { ascending: false });

  const list = apps ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="ใบสมัคร · Talent Pool"
        icon="FileUser"
        subtitle="คลังคนเก่งที่อยากร่วมงานกับยืนเดี่ยว"
        action={<PublicApplicationLinks />}
      />

      {list.length ? (
        <ApplicationsBrowser apps={list} />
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
