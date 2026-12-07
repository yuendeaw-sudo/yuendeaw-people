// Draft People route: enabled only in isolated local development until release gates pass.
import { notFound } from "next/navigation";
import { workPreviewEnabled } from "@/lib/work-preview-gate";
import { WorkWorkspaceNavigation } from "@/components/work/WorkWorkspaceNavigation";
import { WorkOwnerRoles } from "@/components/work/WorkOwnerRoles";
import { loadSessionOwnerRoster, changeSessionProjectRole, loadSessionWorkNavigation } from "@/lib/work-project-read-server";
import { runSessionWorkCommand } from "@/lib/work-command-server";
import type { WorkOperation } from "@/lib/work-commands";
export const dynamic = "force-dynamic";
function enabled(){return workPreviewEnabled(process.env);}
export default async function Page({searchParams}:{searchParams:Promise<{project?:string;week?:string}>}){
  if(!enabled())notFound();
  const params=await searchParams;
  const state=await loadSessionWorkNavigation(params.project,params.week);
  const nav=state.navigation;
  // A valid actor with no projects is not an authentication failure. Do not
  // serialize any directory or bind write actions until the workspace is ready.
  if(nav.state==="empty")
    return <section className="space-y-2 p-3 sm:p-6"><h1 className="text-xl font-semibold">งานของฉัน</h1><p role="status">ยังไม่มีโปรเจกต์ในขอบเขตสิทธิ์ของคุณ</p></section>;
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
  return <section className="mx-auto max-w-7xl space-y-4 p-3 sm:p-6"><WorkWorkspaceNavigation {...state} submit={submit} reload={reload}/>{roster&&<WorkOwnerRoles initial={roster} submit={changeRole}/>}</section>;
}
