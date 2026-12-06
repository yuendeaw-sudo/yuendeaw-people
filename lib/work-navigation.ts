import { selectedMonday, shift, weekKey, mondayOf } from "./traffic-week";
import { selectWorkProject, type WorkDirectory, type WorkProjectChoice } from "./work-directory";
import type { WorkWorkspace } from "./work-workspace";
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
export function workNavigationHref(project:string,week:string):string{return "?project="+encodeURIComponent(project)+"&week="+encodeURIComponent(week);}
export function acceptWorkNavigationWorkspace(nav:WorkNavigation,workspace:WorkWorkspace):WorkWorkspace{
 if(nav.state!=="ready"||workspace.state!=="ready"||workspace.actorId!==nav.actorId||workspace.projectId!==nav.project.id||workspace.weekStart!==nav.week||workspace.model.mode!==nav.project.mode)return {state:"unavailable"};
 return workspace;
}

/** Only a freshly resolved directory may determine the requested workspace. */
export async function loadWorkNavigationState(
  loadDirectory:()=>Promise<WorkDirectory>,
  loadWorkspace:(projectId:string,week:string)=>Promise<WorkWorkspace>,
  project:unknown,week:unknown,now=new Date()
):Promise<{directory:WorkDirectory;navigation:WorkNavigation;initial:WorkWorkspace}>{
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
