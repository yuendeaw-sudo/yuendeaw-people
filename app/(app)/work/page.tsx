// People Work route: localhost QA, a Preview on people-qa with PEOPLE_WORK_QA=1, or production with PEOPLE_WORK_LIVE=1 (see lib/work-preview-gate.ts). Otherwise notFound().
import { notFound } from "next/navigation";
import { workEnabled } from "@/lib/work-preview-gate";
import { WorkWorkspaceNavigation } from "@/components/work/WorkWorkspaceNavigation";
import { loadSessionWorkOwner, loadSessionWorkNavigation } from "@/lib/work-project-read-server";
import { runSessionWorkCommand } from "@/lib/work-command-server";
import { resolveView } from "@/lib/work-board";
import { WORK_TEXT } from "@/lib/work-labels";
import type { WorkOperation } from "@/lib/work-commands";
import { loadSessionProjectProfiles } from "@/lib/work-project-types-server";
import { WorkProjectTypeBadge } from "@/components/work/WorkProjectTypeBadge";
import { TYPE_ICON } from "@/lib/work-project-types";
export const dynamic = "force-dynamic";
function enabled(){return workEnabled(process.env);}
const settingsLink=<a href="/work/settings" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 text-sm font-semibold">⚙︎ ตั้งค่างาน</a>;
export default async function Page({searchParams}:{searchParams:Promise<{project?:string;week?:string;view?:string}>}){
  if(!enabled())notFound();
  const params=await searchParams;
  const state=await loadSessionWorkNavigation(params.project,params.week);
  const nav=state.navigation;
  // Owner settings live on /work/settings; here we only need to know whether to show its link.
  // Never ask for owner data on invalid or unavailable navigation.
  const actorId=(nav.state==="ready"||nav.state==="empty")&&state.directory.state==="ready"?state.directory.actorId:null;
  const isOwner=actorId?await loadSessionWorkOwner(actorId):false;
  if(nav.state==="empty")
    return <section className="space-y-4"><h1 className="text-xl font-bold">งาน</h1><p role="status">{WORK_TEXT.noProject}</p>{isOwner&&settingsLink}</section>;
  if(nav.state==="invalid")
    return <section className="space-y-2"><p role="alert">{WORK_TEXT.invalidProject}</p><a href="/work" className="inline-flex min-h-11 items-center underline">{WORK_TEXT.backToWork}</a></section>;
  if(nav.state!=="ready"||state.initial.state!=="ready")
    return <section className="space-y-2"><p role="alert">{nav.state==="ready"?WORK_TEXT.invalidProject:WORK_TEXT.directoryFailed}</p><a href="/work" className="inline-flex min-h-11 items-center rounded-full border border-sand px-4 font-semibold">{nav.state==="ready"?WORK_TEXT.backToWork:WORK_TEXT.retry}</a></section>;
  const scope={actorId:nav.actorId,projectId:nav.project.id,mode:nav.project.mode};
  const week=nav.week;
  // Employees always get "งานฉัน", whatever ?view= says (spec B1).
  const view=resolveView(nav.project.mode,params.view);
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
  // WORK-TYPES-1: type chip for typed projects (empty before 0036 or for name-only projects).
  const typed=await loadSessionProjectProfiles(nav.actorId);
  const profile=typed.profiles.get(nav.project.id);
  const tpl=profile&&typed.catalog?.templates.find(t=>t.key===profile.templateKey);
  const kind=tpl&&typed.catalog?.types.find(t=>t.key===tpl.typeKey);
  const badge=tpl&&kind?<div className="mb-3 flex flex-wrap items-center gap-2"><WorkProjectTypeBadge color={kind.color} icon={TYPE_ICON[kind.key]??"📁"} label={kind.label}
    detail={[tpl.label!==kind.label?tpl.label:null,profile.anchorDate&&tpl.anchorLabel?tpl.anchorLabel+" "+new Date(profile.anchorDate+"T00:00:00+07:00").toLocaleDateString("th-TH",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Bangkok"}):null].filter(Boolean).join(" · ")||null}/>
    {profile.hasProduction&&<span className="text-xs text-muted">🎬 มีคิวถ่าย · มีงาน estimate</span>}</div>:null;
  return <section className="mx-auto max-w-7xl">{badge}<WorkWorkspaceNavigation {...state} view={view} isOwner={isOwner} submit={submit} reload={reload}/></section>;
}
