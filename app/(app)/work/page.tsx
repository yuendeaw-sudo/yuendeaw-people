// Draft People route: open only on localhost QA or a Preview pointed at people-qa with PEOPLE_WORK_QA=1; production is always notFound().
import { notFound } from "next/navigation";
import { workPreviewEnabled } from "@/lib/work-preview-gate";
import { WorkWorkspaceNavigation } from "@/components/work/WorkWorkspaceNavigation";
import { WorkOwnerRoles, WorkOwnerEnrollment, WorkOwnerProjectCreate, WorkOwnerSchedule } from "@/components/work/WorkOwnerRoles";
import { loadSessionScheduleRoster,loadSessionOwnerSchedule,saveSessionOwnerSchedule,loadSessionWorkOwner, createSessionWorkProject, loadSessionEnrollmentRoster, enrollSessionEmployee, loadSessionOwnerRoster, changeSessionProjectRole, loadSessionWorkNavigation } from "@/lib/work-project-read-server";
import { selectedMonday,weekKey } from "@/lib/traffic-week";
import { runSessionWorkCommand } from "@/lib/work-command-server";
import type { WorkOperation } from "@/lib/work-commands";
export const dynamic = "force-dynamic";
function enabled(){return workPreviewEnabled(process.env);}
export default async function Page({searchParams}:{searchParams:Promise<{project?:string;week?:string}>}){
  if(!enabled())notFound();
  const params=await searchParams;
  const state=await loadSessionWorkNavigation(params.project,params.week);
  const nav=state.navigation;
  // Global enrollment must also work for a verified owner with no projects.
  // Never load owner data for invalid or unavailable navigation.
  const actorId=(nav.state==="ready"||nav.state==="empty")&&state.directory.state==="ready"?state.directory.actorId:null;
  const enrollment=actorId?await loadSessionEnrollmentRoster(actorId):null;
  async function enroll(employeeId:unknown){
    "use server";
    if(!enabled()||!actorId)return {ok:false,message:"QA disabled"};
    return enrollSessionEmployee(actorId,employeeId);
  }
  const enrollmentPanel=enrollment?<WorkOwnerEnrollment initial={enrollment} submit={enroll}/>:null;
  const canCreate=actorId?await loadSessionWorkOwner(actorId):false;
  async function createProject(name:unknown,requestId:unknown){
    "use server";
    if(!enabled()||!actorId)return {ok:false,message:"QA disabled",projectId:null};
    return createSessionWorkProject(actorId,name,requestId);
  }
  const projectPanel=canCreate?<WorkOwnerProjectCreate submit={createProject}/>:null;
  const scheduleRoster=canCreate&&actorId?await loadSessionScheduleRoster(actorId):null;
  async function loadSchedule(employeeId:unknown,week:unknown){
    "use server";
    if(!enabled()||!actorId)return null;
    return loadSessionOwnerSchedule(actorId,employeeId,week);
  }
  async function saveSchedule(employeeId:unknown,week:unknown,previous:unknown,minutes:unknown){
    "use server";
    if(!enabled()||!actorId)return {ok:false,message:"QA disabled",schedule:null};
    return saveSessionOwnerSchedule(actorId,employeeId,week,previous,minutes);
  }
  const schedulePanel=scheduleRoster?<WorkOwnerSchedule initial={scheduleRoster} initialWeek={nav.state==="ready"?nav.week:weekKey(selectedMonday(params.week))} load={loadSchedule} submit={saveSchedule}/>:null;
  if(nav.state==="empty")
    return <section className="space-y-4 p-3 sm:p-6"><h1 className="text-xl font-semibold">งานของฉัน</h1><p role="status">ยังไม่มีโปรเจกต์ในขอบเขตสิทธิ์ของคุณ</p>{projectPanel}{enrollmentPanel}{schedulePanel}</section>;
  if(nav.state==="invalid")
    return <section className="space-y-2 p-3 sm:p-6"><p role="alert">ไม่สามารถยืนยันสิทธิ์ของโปรเจกต์ได้</p><a href="/work" className="underline">กลับไปยังโปรเจกต์ที่มีสิทธิ์</a></section>;
  if(nav.state!=="ready"||state.initial.state!=="ready")
    return <p role="alert">ไม่สามารถยืนยันสิทธิ์ของโปรเจกต์ได้</p>;
  const scope={actorId:nav.actorId,projectId:nav.project.id,mode:nav.project.mode};
  const week=nav.week;
  async function submit(op:WorkOperation,input:Record<string,unknown>){
    "use server";
    if(!enabled())return {ok:false as const,message:"QA disabled"};
    return runSessionWorkCommand(op,input,scope);
  }
  async function reload(){
    "use server";
    if(!enabled())return {directory:{state:"unavailable" as const},navigation:{state:"unavailable" as const},initial:{state:"unavailable" as const}};
    return loadSessionWorkNavigation(scope.projectId,week);
  }
  const roster=nav.project.mode==="manager"?await loadSessionOwnerRoster(scope.projectId,scope.actorId):null;
  async function changeRole(employeeId:unknown,role:unknown,previous:unknown){
    "use server";
    if(!enabled())return {ok:false,message:"QA disabled",roster:null};
    return changeSessionProjectRole(scope.projectId,scope.actorId,employeeId,role,previous);
  }
  return <section className="mx-auto max-w-7xl space-y-4 p-3 sm:p-6"><WorkWorkspaceNavigation {...state} submit={submit} reload={reload}/>{roster&&<WorkOwnerRoles initial={roster} submit={changeRole}/>}{projectPanel}{enrollmentPanel}{schedulePanel}</section>;
}
