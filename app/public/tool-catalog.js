import {manifest,directory,discoverTools} from './tool-manifest.js'
export class MissingTool extends Error{
 constructor(type,reason){super('工具 '+type+' 不可用：'+reason);this.name='MissingTool';this.type=type;}
}
// Only this trusted composition module may introduce a loader. The document API
// consumes IDs, never module functions or URLs.
const builtIn=Object.freeze({
 formula:()=>import('./formula-adapter.js').then(m=>m.tools),
 math:()=>import('./math-compute.js').then(m=>m.mathComputations),
 atg:()=>import('./atg-compute.js').then(m=>({atg:m.atgComputation})),
 rc:()=>import('./rc-tool.js').then(m=>m.tools),
 nn:()=>import('./nn-tools.js').then(m=>m.tools),
 snapshot:()=>import('./snapshot-tool.js').then(m=>m.tools),
 wave:()=>import('./waveform-tool.js').then(m=>m.tools),
 external:()=>import('./external-tools.js').then(m=>m.tools),
 circuitLab:()=>import('./circuit-bench-tool.js').then(m=>m.tools),
 circuit3d:()=>import('./circuit-3d-tool.js').then(m=>m.tools),
 'test-double':()=>import('./double-tool.js').then(m=>m.tools),
});
export function createCatalog(descriptions,loaders){
 const byType=new Map(),byGroup=new Map(),loaded=new Map(),loading=new Map(),attempts=new Map();
 for(const d of descriptions){
  if(!d||!/^[A-Za-z][A-Za-z0-9-]{0,69}$/.test(d.type)||d.id!==d.type||byType.has(d.type)||d.version!==1||
    typeof d.group!=='string'||'url' in d||'module' in d||'script' in d)throw Error('无效、重复或不受支持的工具目录项');
  if(d.group!=='basic'&&(!Object.hasOwn(loaders,d.group)||typeof loaders[d.group]!=='function'))throw Error('未知受信加载组 '+d.group);
  byType.set(d.type,d);
  if(!byGroup.has(d.group))byGroup.set(d.group,[]);
  byGroup.get(d.group).push(d);
 }
 const done=new Set();
 function verify(type,path=[]){
  if(path.includes(type))throw Error('工具依赖循环：'+[...path,type].join(' → '));
  if(done.has(type))return;
  const d=byType.get(type);if(!d)throw Error('未知依赖 '+type);
  for(const dep of d.depends??[])verify(dep,[...path,type]);
  done.add(type);
 }
 for(const d of descriptions)verify(d.type);
 const groupsDone=new Set();
 function verifyGroup(group,path=[]){
  if(path.includes(group))throw Error('工具加载组依赖循环：'+[...path,group].join(' → '));
  if(groupsDone.has(group))return;
  for(const d of byGroup.get(group))for(const dep of d.depends??[]){
   const next=byType.get(dep).group;if(next!==group)verifyGroup(next,[...path,group]);
  }
  groupsDone.add(group);
 }
 for(const group of byGroup.keys())verifyGroup(group);
 const load=async type=>{
  const d=byType.get(type);
  if(!d)throw new MissingTool(type,'未安装或未注册');
  if(d.group==='basic'||loaded.has(type))return loaded.get(type);
  for(const groupType of byGroup.get(d.group))for(const dep of groupType.depends??[])
   if(byType.get(dep).group!==d.group)await load(dep);
  if(!loading.has(d.group)){
   attempts.set(d.group,1+(attempts.get(d.group)??0));
   const request=Promise.resolve().then(()=>loaders[d.group]()).then(implementations=>{
    for(const member of byGroup.get(d.group)){
     if(!implementations||!Object.hasOwn(implementations,member.type)||typeof implementations[member.type]!=='object')throw Error('实现缺少 '+member.type);
    }
    for(const member of byGroup.get(d.group))loaded.set(member.type,implementations[member.type]);
   }).catch(error=>{loading.delete(d.group);throw new MissingTool(type,error.message)});
   loading.set(d.group,request);
  }
  await loading.get(d.group);
  return loaded.get(type);
 };
 return Object.freeze({describe:type=>byType.get(type),implementation:type=>loaded.get(type),load,active:()=>[...loaded.keys()],counts:()=>Object.fromEntries(attempts)});
}
const local=createCatalog(manifest,builtIn);
export const toolDescriptor=local.describe;
export const toolFor=local.implementation;
export const toolDescriptors=()=>directory;
export const loadedTools=local.active;
export const loadCounts=local.counts;
export const kinds=Object.freeze(Object.fromEntries(manifest.map(d=>[d.type,d.kind])));
export const ensureTools=types=>Promise.all([...new Set(types)].map(local.load));
export async function ensureDocument(scene){
 const unavailable=[];
 for(const n of scene.nodes){
  const d=toolDescriptor(n.type),k=d?.formatVersionKey;
  if(d&&((k&&n[k]!==d.version)||(n.toolVersion!==undefined&&n.toolVersion!==d.version)))unavailable.push({id:n.id,type:n.type,reason:'对象版本不支持：'+String(n.toolVersion??n[k])});
 }
 const failed=new Map();
 await Promise.all([...new Set(scene.nodes.map(n=>n.type))].map(async type=>{
  try{await local.load(type)}catch(e){if(!(e instanceof MissingTool))throw e;failed.set(type,e.message)}
 }));
 for(const n of scene.nodes)if(failed.has(n.type))unavailable.push({id:n.id,type:n.type,reason:failed.get(n.type)});
 return unavailable;
}
export function capabilitiesFor(scene,visible=[],authorized=false){
 return discoverTools({visible,required:[...new Set(scene.nodes.map(n=>n[toolDescriptor(n.type)?.variantField]??n.type))],loaded:loadedTools(),authorized});
}
