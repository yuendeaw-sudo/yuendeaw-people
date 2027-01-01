import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getAccessResult } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { visibleNav } from "@/lib/permissions";
import { AppShell } from "@/components/AppShell";
import { workEnabled } from "@/lib/work-preview-gate";
import { withWorkShellLink } from "@/lib/work-navigation";
import { loadSessionWorkDirectory } from "@/lib/work-project-read-server";
import { isWorkSiteHost, workShellHref, workSiteNav } from "@/lib/work-site";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { ctx, unavailable } = await getAccessResult();
  // ไม่มีสิทธิ์ (เช่นบัญชีถูกปิด) → บอกเหตุแบบกลาง ๆ บนหน้าเข้าสู่ระบบ เงื่อนไขการกันเหมือนเดิม
  // อ่านข้อมูลบัญชีไม่สำเร็จชั่วคราว → ยังกันไว้ แต่บอกว่าระบบขัดข้อง ให้ลองใหม่
  if (!ctx) redirect(unavailable ? "/login?error=unavailable" : "/login?error=access");
  // Allowlist: only the owner or someone linked to an employee record gets in.
  // Anyone else (e.g. a Google login that isn't on the team) waits for an invite.
  if (!ctx.isOwner && !ctx.employeeId) redirect("/pending");

  // ctx already carries full_name (from getAccessContext) — no duplicate app_users query
  let roleLabel = ctx.isOwner ? "เจ้าของ / Founder" : "พนักงาน";
  let name = ctx.fullName || ctx.email;
  let isMentor = false;
  let isIntern = false;

  if (ctx.employeeId) {
    const supabase = await createClient();
    // employee display + "do I mentor any interns?" run together (one round-trip)
    const [{ data: emp }, { data: myInterns }] = await Promise.all([
      supabase
        .from("employees")
        .select("first_name, nickname, position_title, employment_types(name, key)")
        .eq("id", ctx.employeeId)
        .maybeSingle(),
      supabase
        .from("employees")
        .select("id, employment_types!inner(key)")
        .eq("manager_id", ctx.employeeId)
        .eq("employment_types.key", "intern")
        .limit(1),
    ]);
    if (emp) {
      name = emp.nickname || emp.first_name || name;
      const et = (emp as any).employment_types?.name;
      roleLabel = emp.position_title || et || roleLabel;
      isIntern = (emp as any).employment_types?.key === "intern";
    }
    isMentor = (myInterns?.length ?? 0) > 0;
  }

  // work.yuendeaw.com: Work menu only, no HR items (middleware already sends HR paths to People OS).
  if (isWorkSiteHost((await headers()).get("host"))) {
    if (!workEnabled(process.env)) notFound();
    return (
      <AppShell nav={workSiteNav(ctx.isOwner)} user={{ name, email: ctx.email, roleLabel }}
        brand={{ title: "งานยืนเดี่ยว", subtitle: "Work · YuenDeaw", homeHref: "/", rootPath: "/work" }}>
        {children}
      </AppShell>
    );
  }

  const nav = await withWorkShellLink(
    visibleNav(ctx, { isMentor, isIntern }),
    workEnabled(process.env),
    ctx.employeeId,
    loadSessionWorkDirectory,
    workShellHref(process.env),
  );

  return (
    <AppShell nav={nav} user={{ name, email: ctx.email, roleLabel }}>
      {children}
    </AppShell>
  );
}
