import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader, Card } from "@/components/ui";
import { ContentCalendar, type CalendarPost } from "@/components/content/ContentCalendar";
import { bangkokDate } from "@/lib/company-calendar";
import { addDays, isValidMonth, monthInfo } from "@/lib/content";

const COLUMNS =
  "id, title, caption, platforms, format, pillar, post_date, post_time, media, notes, status, created_by_name, review_note, approved_by_name, approved_at, scheduled_by, scheduled_at, metricool_ref, published_at, post_urls";

export default async function ContentPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const ctx = (await getAccessContext())!;
  if (!can(ctx, "content", "view")) redirect("/dashboard");

  const today = bangkokDate();
  const { m } = await searchParams;
  const ym = isValidMonth(m) ? m : today.slice(0, 7);
  const info = monthInfo(ym);
  // โหลดทั้งเดือนที่ดู + 7 วันข้างหน้า (ไว้นับรอบที่ยังไม่พร้อม) ในคำสั่งเดียว
  const from = info.first < today ? info.first : today;
  const weekEnd = addDays(today, 6);
  const to = info.last > weekEnd ? info.last : weekEnd;

  const supabase = await createClient();
  const [{ data: rows, error }, { data: reviewRows }] = await Promise.all([
    supabase.from("content_posts").select(COLUMNS).gte("post_date", from).lte("post_date", to)
      .order("post_date").order("post_time").limit(1000),
    supabase.from("content_posts").select(COLUMNS).eq("status", "in_review")
      .order("post_date").order("post_time").limit(100),
  ]);

  const header = (
    <PageHeader
      title="ปฏิทินคอนเทนต์"
      icon="CalendarCheck"
      subtitle="ตรวจงาน อนุมัติ และส่งต่อคิวขึ้นโพสต์ Facebook / Instagram · รอบประจำวัน 10:00 / 13:00 / 18:00 น."
    />
  );

  if (error) {
    // ตารางยังไม่ถูกสร้าง (ยังไม่ได้รัน migration 0030) หรือโหลดไม่สำเร็จ — บอกตรง ๆ ไม่แสดงปฏิทินเปล่า
    const missing = error.code === "42P01" || error.code === "PGRST205";
    return (
      <div className="space-y-6">
        {header}
        <Card>
          <p role="alert" className="text-sm text-rose font-semibold">
            {missing ? "ยังไม่ได้ติดตั้งฐานข้อมูลของปฏิทินคอนเทนต์" : "โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่"}
          </p>
          {missing && (
            <p className="text-sm text-muted mt-1">
              ผู้ดูแลระบบต้องรัน <code>supabase/migrations/0030_content_calendar.sql</code> ก่อนเริ่มใช้งาน
            </p>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      <ContentCalendar
        posts={(rows ?? []) as unknown as CalendarPost[]}
        reviewQueue={(reviewRows ?? []) as unknown as CalendarPost[]}
        ym={ym}
        today={today}
        perms={{
          create: can(ctx, "content", "create"),
          edit: can(ctx, "content", "edit"),
          approve: can(ctx, "content", "approve"),
          remove: can(ctx, "content", "delete"),
        }}
      />
    </div>
  );
}
