// Source graph (static relative ES modules vs literal dynamic imports).
// This is a source audit only. Browser network requests must separately agree.
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {resolve,relative,dirname} from 'node:path';
const legacyApp=['MathBoard-1.2.1-Source-and-Evidence','MathBoard-1.2.1','app','public'];
const roots=process.argv.slice(2);
if(!roots.length)throw Error('Usage: node tests/dependencies.mjs <root> [another root]');
const rel=(root,p)=>relative(root,p).split('\\').join('/');
async function graph(installDir){
 const flat=resolve(installDir,'app','public');
 const root=existsSync(flat)?flat:resolve(installDir,...legacyApp),out=new Map(),dynamicSites=[];
 const stack=['main.js'];
 while(stack.length){
  const path=stack.pop();
  if(out.has(path))continue;
  const code=await readFile(resolve(root,path),'utf-8');
  // Declarations in the source convention are at line start; comments do
  // not match. Literal dynamic paths are only listed, not followed.
  const staticImports=[...code.matchAll(/^\s*(?:(?:import|export)\s+[^"';\n]*?\s+from\s*|import\s*)['"](\.\/[^'"\n]+\.(?:js|mjs))['"]/gm)].map(x=>rel(root,resolve(root,dirname(path),x[1])));
  const dyn=[...code.matchAll(/\bimport\(\s*['"](\.\/[^'"\n]+\.(?:js|mjs))['"]/g)].map(x=>rel(root,resolve(root,dirname(path),x[1])));
  out.set(path,[...new Set(staticImports)].sort());
  if(dyn.length)dynamicSites.push({module:path,targets:[...new Set(dyn)].sort()});
  for(const p of staticImports)stack.push(p);
 }
 return {nodes:out.size,staticDependencies:Object.fromEntries([...out].sort(([a],[b])=>a.localeCompare(b))),dynamicImports:dynamicSites.sort((a,b)=>a.module.localeCompare(b.module))};
}
const snapshots=[];
for(let i=0;i<roots.length;i++){
 snapshots.push({label:roots.length===1?'tested release':(i===0?'baseline':'candidate '+i),...(await graph(roots[i]))});
}
console.log(JSON.stringify({method:'Relative static ES-module import walk starting at public/main.js. Counts include entry. Browser requests verified separately; literal dynamic imports recorded but not treated as static dependencies.',snapshots},null,2));

