// Only copied into the disposable local Auth QA app, never mounted in People.
import { WorkWorkspaceNavigation } from "@/components/work/WorkWorkspaceNavigation";
import { loadSessionWorkNavigation } from "@/lib/work-project-read-server";
import { runSessionWorkCommand } from "@/lib/work-command-server";
import type { WorkOperation } from "@/lib/work-commands";
export const dynamic = "force-dynamic";
function enabled(){
  return process.env.WORK_COOKIE_QA==="1" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL==="http://127.0.0.1:54321" &&
    !process.env.SUPABASE_SERVICE_ROLE_KEY;
}
export default async function Page({searchParams}:{searchParams:Promise<{project?:string;week?:string}>}){
  if(!enabled())return <p role="alert">QA disabled</p>;
  const params=await searchParams;
  const state=await loadSessionWorkNavigation(params.project,params.week);
  const nav=state.navigation;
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
  return <main className="mx-auto max-w-7xl p-3 sm:p-6"><WorkWorkspaceNavigation {...state} submit={submit} reload={reload}/></main>;
}
