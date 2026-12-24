// Test-only loader: transpiles app TS/TSX and resolves "@/..." and relative imports.
// `mocks` replaces modules by their import id (as written in the source).
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm"),ts=require("typescript");
const root=path.resolve(__dirname,"..");
function resolveFile(base){for(const ext of ["",".ts",".tsx","/index.ts","/index.tsx"]){const f=base+ext;if(fs.existsSync(f)&&fs.statSync(f).isFile())return f;}return null;}
function createLoader(mocks={},env={}){
 const cache=new Map();
 function load(file){
  const abs=path.resolve(root,file);
  if(cache.has(abs))return cache.get(abs).exports;
  const module={exports:{}};cache.set(abs,module);
  const output=ts.transpileModule(fs.readFileSync(abs,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  const req=id=>{
   if(Object.hasOwn(mocks,id))return mocks[id];
   const local=id.startsWith("@/")?path.join(root,id.slice(2)):id.startsWith(".")?path.resolve(path.dirname(abs),id):null;
   if(local){const f=resolveFile(local);if(f&&/\.(ts|tsx)$/.test(f))return load(f);if(id.endsWith(".css"))return {};}
   return require(id);
  };
  vm.runInNewContext(output,{module,exports:module.exports,require:req,process:{env},console,setTimeout,clearTimeout,URL,Intl});
  return module.exports;
 }
 return load;
}
module.exports={createLoader};
