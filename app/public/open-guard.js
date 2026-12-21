import {validateStoredShape} from './tool-schema.js';
import {assert, validId, stringOK, num, validateGeometry, validateNode, nodeFields, ports, bounds, validate} from './core.js';
import {ensureDocument, toolDescriptor} from './tool-catalog.js';
import {validateInk} from './ink.js';
import {validateStudy} from './study-schema.js';
import {validateOrigin,validateBatches} from './experiment-origin.js';
const plain=o=>!!o&&Object.getPrototypeOf(o)===Object.prototype;
const keys=(o,allowed)=>assert(plain(o)&&Object.keys(o).every(k=>allowed.includes(k)),'发现不受支持的文档字段');
const forbidden=new Set(['__proto__','constructor','prototype','moduleUrl','script','loader','module','command','shell']);
export function preflight(raw){
 keys(raw,['schemaVersion','docId','title','revision','viewport','nodes','edges','selection','ink','study','coRounds']);
 assert([1,2].includes(raw.schemaVersion),'不支持的白板文件版本');
 assert(Array.isArray(raw.nodes)&&raw.nodes.length<=1500&&Array.isArray(raw.edges)&&raw.edges.length<=2500,'对象或连接数量超限');
 assert(Array.isArray(raw.selection)&&raw.selection.length<=1500,'选区过大');
 validId(raw.docId);stringOK(raw.title,100,'文档标题');
 assert(Number.isSafeInteger(raw.revision)&&raw.revision>=0&&raw.revision<1e14,'修订号无效');
 keys(raw.viewport,['x','y','zoom']);num(raw.viewport.x,-1e7,1e7,'视口 X');num(raw.viewport.y,-1e7,1e7,'视口 Y');num(raw.viewport.zoom,.25,4,'缩放');
 const todo=[[raw,0]];let entries=0,chars=0;
 while(todo.length){
  const [o,depth]=todo.pop();
  assert(++entries<=2e6&&depth<=45,'输入层数或资源数量过大');
  if(typeof o==='string'){chars+=o.length;assert(chars<=30_000_000,'白板数据超过 30 MB');continue}
  if(o===null||typeof o==='boolean'||o===undefined)continue
  if(typeof o==='number'){assert(Number.isFinite(o),'不能含非有限值');continue}
  assert(Array.isArray(o)||plain(o),'仅支持 JSON 数据');
  for(const [k,v] of Object.entries(o)){assert(!forbidden.has(k),'不允许执行型或危险字段 '+k);todo.push([v,depth+1])}
 }
 const ids=new Set();
 for(const n of raw.nodes){
  assert(plain(n)&&typeof n.type==='string','对象格式无效');
  validId(n.type,'对象类型');validateGeometry(n);validateOrigin(n,assert,stringOK);
  assert(!ids.has(n.id),'对象 ID 重复');ids.add(n.id);
  const d=toolDescriptor(n.type);
  if(n.toolVersion!==undefined)assert(Number.isSafeInteger(n.toolVersion)&&n.toolVersion>0,'工具版本号格式无效');
  if(d){keys(n,nodeFields(d));if(raw.schemaVersion===2)validateStoredShape(n,d);}
 }
 validateBatches(raw.nodes,assert);
 const objectIds=new Set(ids),inputs=new Set();
 for(const edge of raw.edges){
  keys(edge,['id','label','arrow','from','to','kind']);
  validId(edge.id);stringOK(edge.label,90,'标签');
  assert(!ids.has(edge.id),'连接 ID 重复');ids.add(edge.id);
  assert(typeof edge.arrow==='boolean'&&['data','visual'].includes(edge.kind),'连接方向或类型无效');
  let split=[];
  for(const term of [edge.from,edge.to]){
   assert(typeof term==='string'&&term.split('.').length===2,'连接端点无效');
   const [id,socket]=term.split('.');validId(socket,'端口');assert(objectIds.has(id),'连接对象不存在');split.push([id,socket]);
  }
  if(edge.kind==='visual')assert(split[0][0]!==split[1][0]&&split.every(t=>ports.includes(t[1])),'视觉端口无效');
  else {assert(edge.arrow&&!inputs.has(edge.to),'数据边必须有向且单一来源');inputs.add(edge.to)}
 }
 assert(new Set(raw.selection).size===raw.selection.length&&raw.selection.every(id=>ids.has(id)),'选区无效');
 validateInk(raw);validateStudy(raw);
 return raw;
}
export async function openDocument(raw,{original=null,validateMath=null,upgradeConditions=false}={}){
 preflight(raw);
 const unavailable=await ensureDocument(raw);
 const missingIds=new Set(unavailable.map(x=>x.id));
 for(const n of raw.nodes)if(!missingIds.has(n.id)&&(raw.schemaVersion===2||unavailable.length))validateNode(n,validateMath);
 if(unavailable.length)return {missing:unavailable,scene:raw,original:original??new Blob([JSON.stringify(raw)],{type:'application/json'})};
 // Normal note documents, including reloads, do not pull math migration.
 if(raw.schemaVersion===2&&!(upgradeConditions&&['ATG-B4','ATG-10'].includes(raw.study?.key))){
  const scene=structuredClone(raw);
  validate(scene,validateMath);
  return {scene,summary:['已按受信目录核对格式 2、对象与连线。'],needsReview:[]};
 }
 if(raw.schemaVersion===1&&raw.nodes.some(n=>toolDescriptor(n.type)?.group==='math'))await ensureDocument({nodes:[...raw.nodes,{type:'calculation',id:'migration-calculation'},{type:'vector',id:'migration-vector'}]});
 const {migrateScene}=await import('./migration.js');
 const result=migrateScene(raw,{upgradeConditions});
 validate(result.scene,validateMath);
 return result;
}
export function showMissingTools(result,{retry,download}={}){
 let d=document.getElementById('missingToolDialog');
 if(d?.open)d.close();
 d?.remove();
 d=document.createElement('dialog');d.id='missingToolDialog';d.style.cssText='width:min(760px,90vw);border:1px solid #94a3b8;border-radius:14px;padding:20px;background:#fff;color:#1e293b';
 const h=document.createElement('h2');h.textContent='只读预览：工具缺失或版本过新';
 const p=document.createElement('p');p.textContent='原始文档、对象与连线保留；不保存变更，不计算此预览。请先导出原件，或恢复工具后重开。';
 const list=document.createElement('ul');list.id='missingToolNodes';
 for(const n of result.missing){const li=document.createElement('li');li.textContent=n.id+' · '+n.reason;list.append(li)}
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),box=bounds(result.scene.nodes)??{x:0,y:0,w:1,h:1};
 svg.setAttribute('viewBox',[box.x-20,box.y-20,box.w+40,box.h+40].join(' '));
 svg.setAttribute('aria-label','只读对象和连线');svg.setAttribute('role','img');svg.style.cssText='display:block;width:100%;height:240px;background:#f6f8fc';
 const by=new Map(result.scene.nodes.map(n=>[n.id,n])),miss=new Set(result.missing.map(n=>n.id));
 function make(name,attrs){const e=document.createElementNS(ns,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);svg.append(e);return e}
 for(const e of result.scene.edges){
  const a=by.get(e.from.split('.')[0]),b=by.get(e.to.split('.')[0]);
  make('line',{x1:a.x+a.w/2,y1:a.y+a.h/2,x2:b.x+b.w/2,y2:b.y+b.h/2,stroke:'#64748b','stroke-width':3,'stroke-dasharray':'6 4'});
 }
 for(const n of result.scene.nodes){if(n.hidden)continue;const bad=miss.has(n.id);
  make('rect',{x:n.x,y:n.y,width:n.w,height:n.h,rx:6,fill:bad?'#fff0d6':'#ecf3fb',stroke:bad?'#a95b18':'#758da7','stroke-width':2});
  make('text',{x:n.x+9,y:n.y+18,'font-size':16,fill:'#273444'}).textContent=(bad?'缺少工具 · ':'')+n.name.slice(0,36);
 }
 const controls=document.createElement('p');
 const button=(id,label,fn)=>{const b=document.createElement('button');b.type='button';b.id=id;b.textContent=label;b.onclick=fn;controls.append(b)};
 button('exportMissingOriginal','导出原件',()=>download(result.original,result.scene.title+'-原件.json'));
 button('retryMissingTools','重试打开',()=>{d.close();retry?.()});
 button('closeMissingTools','关闭预览',()=>d.close());
 d.append(h,p,list,svg,controls);document.body.append(d);d.showModal();return d;
}
