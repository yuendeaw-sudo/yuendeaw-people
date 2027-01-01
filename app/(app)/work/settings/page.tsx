// Owner-only Work settings (spec B1). Same gate as /work (workEnabled): QA preview, or production only when workLiveEnabled (PEOPLE_WORK_LIVE=1 + production DB + Vercel production); otherwise notFound().
import { notFound } from "next/navigation";
import { workEnabled } from "@/lib/work-preview-gate";
import { WorkOwnerRoles, WorkOwnerEnrollment, WorkOwnerProjectCreate, WorkOwnerSchedule } from "@/components/work/WorkOwnerRoles";
import { loadSessionWorkDirectory, loadSessionScheduleRoster, loadSessionOwnerSchedule, saveSessionOwnerSchedule, loadSessionWorkOwner, createSessionWorkProject, loadSessionEnrollmentRoster, enrollSessionEmployee, loadSessionOwnerRoster, changeSessionProjectRole } from "@/lib/work-project-read-server";
import { selectedMonday, weekKey } from "@/lib/traffic-week";
import { WorkTypedProjectCreate } from "@/components/work/WorkTypedProjectCreate";
import { loadSessionProjectTypeCatalog, createSessionTypedProject } from "@/lib/work-project-types-server";
export const dynamic = "force-dynamic";
function enabled(){return workEnabled(process.env);}
export default async function Page({searchParams}:{searchParams:Promise<{project?:string;week?:string}>}){
  if(!enabled())notFound();
  const params=await searchParams;
  const directory=await loadSessionWorkDirectory();
  if(directory.state!=="ready")
    return <section className="space-y-2"><p role="alert">โหลดรายการโปรเจกต์ไม่สำเร็จ</p><a href="/work/settings" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 font-semibold">ลองใหม่</a></section>;
  const actorId=directory.actorId;
  // Every panel below is checked again by its own owner-only RPC.
  if(!await loadSessionWorkOwner(actorId))notFound();
  const managed=directory.projects.filter(p=>p.mode==="manager");
  const project=managed.find(p=>p.id===params.project)??managed[0]??null;
  const roster=project?await loadSessionOwnerRoster(project.id,actorId):null;
  async function changeRole(employeeId:unknown,role:unknown,previous:unknown){
    "use server";
    if(!enabled()||!project)return {ok:false,message:"ระบบงานยังไม่เปิดใช้",roster:null};
    return changeSessionProjectRole(project.id,actorId,employeeId,role,previous);
  }
  const enrollment=await loadSessionEnrollmentRoster(actorId);
  async function enroll(employeeId:unknown){
    "use server";
    if(!enabled())return {ok:false,message:"ระบบงานยังไม่เปิดใช้"};
    return enrollSessionEmployee(actorId,employeeId);
  }
  async function createProject(name:unknown,requestId:unknown){
    "use server";
    if(!enabled())return {ok:false,message:"ระบบงานยังไม่เปิดใช้",projectId:null};
    return createSessionWorkProject(actorId,name,requestId);
  }
  // WORK-TYPES-1: typed create once 0036 exists on this database; otherwise the name-only form.
  const catalog=await loadSessionProjectTypeCatalog(actorId);
  async function createTypedProject(draft:unknown,requestId:unknown){
    "use server";
    if(!enabled())return {ok:false,message:"ระบบงานยังไม่เปิดใช้",projectId:null};
    return createSessionTypedProject(actorId,draft,requestId);
  }
  const scheduleRoster=await loadSessionScheduleRoster(actorId);
  async function loadSchedule(employeeId:unknown,week:unknown){
    "use server";
    if(!enabled())return null;
    return loadSessionOwnerSchedule(actorId,employeeId,week);
  }
  async function saveSchedule(employeeId:unknown,week:unknown,previous:unknown,minutes:unknown){
    "use server";
    if(!enabled())return {ok:false,message:"ระบบงานยังไม่เปิดใช้",schedule:null};
    return saveSessionOwnerSchedule(actorId,employeeId,week,previous,minutes);
  }
  return <section className="mx-auto max-w-4xl space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-bold">ตั้งค่างาน</h1><a href="/work" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 text-sm font-semibold">‹ กลับไปหน้างาน</a></header>
    <p className="text-sm text-muted">เฉพาะเจ้าของระบบ · ทุกการบันทึกตรวจสิทธิ์ซ้ำที่ฐานข้อมูล</p>
    {managed.length>0&&<form method="get" className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 space-y-1 text-sm"><span>โปรเจกต์ที่จะจัดบทบาท</span><select name="project" defaultValue={project?.id} className="block min-h-11 w-full rounded-lg border border-sand bg-white px-3">{managed.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <button type="submit" className="min-h-11 rounded-full border border-sand px-4 text-sm font-semibold">เปิด</button>
    </form>}
    {roster&&<WorkOwnerRoles key={project?.id} initial={roster} submit={changeRole}/>}
    {catalog?<WorkTypedProjectCreate catalog={catalog} submit={createTypedProject}/>:<WorkOwnerProjectCreate submit={createProject}/>}
    {enrollment&&<WorkOwnerEnrollment initial={enrollment} submit={enroll}/>}
    {scheduleRoster&&<WorkOwnerSchedule initial={scheduleRoster} initialWeek={weekKey(selectedMonday(params.week))} load={loadSchedule} submit={saveSchedule}/>}
  </section>;
}
