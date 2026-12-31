// Owner-only: send a show's page content to STANd as a draft Special. Same gate as /work/settings; the API route rechecks it.
import { notFound } from "next/navigation";
import { workEnabled } from "@/lib/work-preview-gate";
import { loadSessionWorkDirectory, loadSessionWorkOwner } from "@/lib/work-project-read-server";
import { StandShowDraftForm } from "@/components/work/StandShowDraftForm";
export const dynamic = "force-dynamic";
export default async function Page(){
  if(!workEnabled(process.env))notFound();
  const directory=await loadSessionWorkDirectory();
  if(directory.state!=="ready")
    return <section className="space-y-2"><p role="alert">โหลดข้อมูลไม่สำเร็จ</p><a href="/work/stand" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 font-semibold">ลองใหม่</a></section>;
  if(!await loadSessionWorkOwner(directory.actorId))notFound();
  return <section className="mx-auto max-w-2xl space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-bold">ลงโชว์ STANd</h1><a href="/work" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 text-sm font-semibold">‹ กลับไปหน้างาน</a></header>
    <p className="text-sm text-muted">เฉพาะเจ้าของระบบ · ส่งชื่อโชว์ ศิลปิน รอบ สถานที่ โปสเตอร์ และแคปชัน ไปเป็นร่างโชว์ใน standnextstage.com</p>
    <StandShowDraftForm/>
  </section>;
}
