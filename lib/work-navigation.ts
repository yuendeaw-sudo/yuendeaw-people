import { selectedMonday, shift, weekKey, mondayOf } from "./traffic-week";
import { selectWorkProject, type WorkDirectory, type WorkProjectChoice } from "./work-directory";
import type { WorkWorkspace } from "./work-workspace";
import type { NavItem } from "./permissions";
function bounded(date:Date):string|null{const k=weekKey(date);return k>="1900-01-01"&&k<="9998-12-25"?k:null;}
export type WorkNavigation={state:"unavailable"|"empty"|"invalid"}|{state:"ready";actorId:string;project:WorkProjectChoice;week:string;previous:string|null;next:string|null;today:string|null};
export function resolveWorkNavigation(directory:WorkDirectory,project:unknown,week:unknown,now=new Date()):WorkNavigation{
 if(directory.state!=="ready")return {state:"unavailable"};
 if(!directory.projects.length)return {state:"empty"};
 const selected=selectWorkProject(directory,project);
 if(!selected)return {state:"invalid"};
 const date=selectedMonday(typeof week==="string"?week:undefined,now),key=bounded(date);
 if(!key)return {state:"invalid"};
 return {state:"ready",actorId:directory.actorId,project:selected,week:key,previous:bounded(shift(date,-7)),next:bounded(shift(date,7)),today:bounded(mondayOf(now))};
}
export function workNavigationHref(project:string,week:string,view?:string):string{return "?project="+encodeURIComponent(project)+"&week="+encodeURIComponent(week)+(view?"&view="+encodeURIComponent(view):"");}
export function acceptWorkNavigationWorkspace(nav:WorkNavigation,workspace:WorkWorkspace):WorkWorkspace{
 if(nav.state!=="ready"||workspace.state!=="ready"||workspace.actorId!==nav.actorId||workspace.projectId!==nav.project.id||workspace.weekStart!==nav.week||workspace.model.mode!==nav.project.mode)return {state:"unavailable"};
 return workspace;
}

export type WorkNavigationState={directory:WorkDirectory;navigation:WorkNavigation;initial:WorkWorkspace};

/** A refresh must reauthorize the entire project directory, not only the open workspace. */
export function acceptWorkNavigationRefresh(expected:WorkNavigation,next:WorkNavigationState):WorkNavigationState|null{
  if(expected.state!=="ready"||!next||next.directory.state!=="ready"||next.navigation.state!=="ready")return null;
  const nav=next.navigation,directory=next.directory;
  if(directory.actorId!==expected.actorId||nav.actorId!==expected.actorId||nav.project.id!==expected.project.id||nav.project.mode!==expected.project.mode||nav.week!==expected.week)return null;
  const selected=directory.projects.find(p=>p.id===nav.project.id&&p.mode===nav.project.mode);
  if(!selected||acceptWorkNavigationWorkspace(nav,next.initial).state!=="ready")return null;
  return next;
}

/** Only a freshly resolved directory may determine the requested workspace. */
export async function loadWorkNavigationState(
  loadDirectory:()=>Promise<WorkDirectory>,
  loadWorkspace:(projectId:string,week:string)=>Promise<WorkWorkspace>,
  project:unknown,week:unknown,now=new Date()
):Promise<WorkNavigationState>{
  const unavailable:WorkWorkspace={state:"unavailable"};
  try{
    const directory=await loadDirectory();
    const navigation=resolveWorkNavigation(directory,project,week,now);
    if(navigation.state!=="ready")return {directory,navigation,initial:unavailable};
    const initial=acceptWorkNavigationWorkspace(navigation,await loadWorkspace(navigation.project.id,navigation.week));
    // Never deliver the old directory alongside a denied/mismatched workspace:
    // the identity may have changed between reads.
    if(initial.state!=="ready")return {directory:{state:"unavailable"},navigation:{state:"unavailable"},initial:unavailable};
    return {directory,navigation,initial};
  }catch{return {directory:{state:"unavailable"},navigation:{state:"unavailable"},initial:unavailable};}
}

/** Local-QA-only shell entry. The directory is authoritative, including a
 * valid actor with no projects. Never infer Work access from a legacy HR role.
 * Preserve the existing menu and never query Work when the gate is closed. */
export async function withWorkShellLink(
  groups:{section:string;items:NavItem[]}[],
  enabled:boolean,
  employeeId:string|null,
  loadDirectory:()=>Promise<WorkDirectory>,
  href="/work"
):Promise<{section:string;items:NavItem[]}[]>{
  if(!enabled||!employeeId||groups.some(g=>g.items.some(i=>i.key==="work"||i.href==="/work"||i.href===href)))return groups;
  try{
    const directory=await loadDirectory();
    if(directory.state!=="ready"||directory.actorId!==employeeId)return groups;
    const item:NavItem={key:"work",label:"งาน",href,icon:"ClipboardList"};
    if(!groups.some(g=>g.section==="ของฉัน"))return groups;
    return groups.map(g=>g.section==="ของฉัน"?{...g,items:[...g.items,item]}:g);
  }catch{return groups;}
}
