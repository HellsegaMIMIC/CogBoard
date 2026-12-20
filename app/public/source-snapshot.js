import {assert,node,edge,makeRoom,byId,heal} from './core.js';
import {evaluateScene} from './compute.js';
import {toolFor} from './tool-catalog.js';
const types=['scalar','vector','matrix'];
function valueFor(s,e,computed=evaluateScene(s)){
 if(e?.kind!=='data')return;
 const [id,port]=e.from.split('.'),n=byId(s,id),r=computed.results[id];
 if(!n||!r?.ok)return;
 const t=toolFor(n.type);
 try{
  if(t?.readOutput)return {...r,...t.readOutput(n,computed.states[id],port,r)};
  if(port==='value')return r;
 }catch{}
}
export function freezeSupported(s,e,computed){
 const r=valueFor(s,e,computed);
 return !!r&&types.includes(r.type)&&r.shape?.every(x=>x>0&&x<=20)&&r.diagnostics?.reusable!==false;
}
export function freezeSource(s,old){
 const e=s.edges.find(e=>e.id===old.id),r=valueFor(s,e);
 assert(freezeSupported(s,e),'该端口暂无可冻结的有限值');
 const source=byId(s,e.from.split('.')[0]),target=byId(s,e.to.split('.')[0]);
 assert(source&&!source.locked&&target&&!target.locked,'连接对象已锁定');
 const metadata={type:r.type,value:structuredClone(r.value),shape:r.shape,source:e.from,revision:s.revision,...(r.unit?{unit:r.unit}:{}),...(r.orientation?{orientation:r.orientation}:{})};
 const frozen=makeRoom(s,node('snapshot',source.x+source.w+60,source.y+40,{sample:metadata}));
 s.nodes.push(frozen);
 s.edges=s.edges.map(l=>l.id===e.id?edge(frozen.id+'.value',e.to,'data',{id:e.id,label:e.label}):l);
 heal(target,e.to.split('.')[1]);s.selection=[frozen.id];
 return frozen;
}
