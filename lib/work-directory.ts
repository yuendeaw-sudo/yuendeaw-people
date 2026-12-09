export type WorkProjectChoice={id:string;name:string;mode:"manager"|"employee"};
export type WorkDirectory={state:"unavailable"}|{state:"ready";actorId:string;projects:WorkProjectChoice[]};
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
function record(x:unknown):Record<string,unknown>|null{return x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;}
/** Directory is for navigation only; each workspace/command must authorize again. */
export function decodeWorkDirectory(raw:unknown,actorId:string):WorkDirectory{
 const s=record(raw);
 if(!uuid(actorId)||!s||s.complete!==true||s.actorId!==actorId||!Array.isArray(s.projects)||s.projects.length>2000)return {state:"unavailable"};
 const projects:WorkProjectChoice[]=[],seen=new Set<string>();
 for(const value of s.projects){
  const p=record(value);
  if(!p||!uuid(p.id)||seen.has(p.id)||typeof p.name!=="string"||!p.name.trim()||(p.mode!=="manager"&&p.mode!=="employee"))return {state:"unavailable"};
  seen.add(p.id);projects.push({id:p.id,name:p.name,mode:p.mode});
 }
 return {state:"ready",actorId,projects};
}
/** Explicit invalid/unauthorized selection never silently opens another project. */
export function selectWorkProject(directory:WorkDirectory,requested:unknown):WorkProjectChoice|null{
 if(directory.state!=="ready")return null;
 if(requested===undefined)return directory.projects[0]??null;
 return uuid(requested)?directory.projects.find(p=>p.id===requested)??null:null;
}
