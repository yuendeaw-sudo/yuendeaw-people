"use client";
import { WorkProjectWorkspace } from "./WorkProjectWorkspace";
import { acceptWorkNavigationWorkspace, workNavigationHref, type WorkNavigation } from "@/lib/work-navigation";
import type { WorkDirectory } from "@/lib/work-directory";
import type { WorkWorkspace } from "@/lib/work-workspace";
import type { WorkOperation, WorkCommandResult } from "@/lib/work-commands";
type Props={directory:WorkDirectory;navigation:WorkNavigation;initial:WorkWorkspace;submit:(op:WorkOperation,input:Record<string,unknown>)=>Promise<WorkCommandResult>;reload:()=>Promise<WorkWorkspace>};
/** Unmounted shell; callbacks must independently reauthorize. Native GET navigation clears prior workspace. */
export function WorkWorkspaceNavigation({directory,navigation:nav,initial,submit,reload}:Props){
 if(directory.state!=="ready"||nav.state==="unavailable")return <p role="status">ไม่สามารถยืนยันรายการโปรเจกต์ได้</p>;
 if(nav.state==="empty")return <p role="status">ยังไม่มีโปรเจกต์ในขอบเขตสิทธิ์ของคุณ</p>;
 if(nav.state!=="ready")return <section><p role="alert">ไม่สามารถเปิดโปรเจกต์หรือสัปดาห์ที่เลือกได้</p><a href="?" className="underline">กลับไปเลือกรายการที่มีสิทธิ์</a></section>;
 const selected=directory.projects.find(p=>p.id===nav.project.id&&p.mode===nav.project.mode);
 if(!selected||directory.actorId!==nav.actorId)return <p role="alert">ไม่สามารถยืนยันสิทธิ์ของโปรเจกต์ได้</p>;
 const link=(week:string|null,label:string)=>week?<a className="rounded-lg border border-sand px-3 py-2 text-sm" href={workNavigationHref(selected.id,week)}>{label}</a>:<span aria-disabled="true" className="px-3 py-2 text-sm opacity-50">{label}</span>;
 return <section className="space-y-4">
  <nav aria-label="เลือกโปรเจกต์และสัปดาห์" className="space-y-3 rounded-xl border border-sand p-4">
   <form method="get" className="flex flex-wrap items-end gap-2">
    <label className="min-w-0 flex-1 space-y-1 text-sm"><span>โปรเจกต์</span><select name="project" defaultValue={selected.id} className="block w-full rounded-lg border border-sand p-2">{directory.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <input type="hidden" name="week" value={nav.week}/><button type="submit" className="rounded-lg border border-sand px-4 py-2 text-sm">เปิดโปรเจกต์</button>
   </form>
   <div className="flex flex-wrap items-center gap-2">{link(nav.previous,"สัปดาห์ก่อนหน้า")}{link(nav.today,"สัปดาห์นี้")}{link(nav.next,"สัปดาห์ถัดไป")}<span className="text-sm text-muted">เริ่ม {nav.week} · เวลาไทย</span></div>
  </nav>
  <WorkProjectWorkspace key={nav.actorId+":"+selected.id+":"+nav.week+":"+selected.mode} initial={acceptWorkNavigationWorkspace(nav,initial)} submit={submit} reload={async()=>acceptWorkNavigationWorkspace(nav,await reload())}/>
 </section>;
}
