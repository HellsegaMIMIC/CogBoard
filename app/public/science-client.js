// The document model stores descriptors, never native Python/SymPy objects.
// A response is used only for the currently requested doc ID + revision + exact input.
import {evaluateScene,setScienceResolver} from './compute.js';
const cache=new Map(), pending=new Map(), work=[];
const cap=128, parallel=2;
let active=0, desired=new Set(), current=null, refresh=()=>{}, frame=0;
const reduced=d=>({operation:d.operation,precision:d.precision,inputs:d.inputs});
// Ink-only transactions advance the shared revision fence but do not
// create a new science input epoch. This alias is local to the exact scene
// instance and invalidated by any other revision (incl playback).
const epochs=new WeakMap()
function epoch(s){
 const v=epochs.get(s)
 return v?.revision===s.revision?v.math:s.revision
}
export function carryScience(before,after){
 epochs.set(after,{revision:after.revision,math:epoch(before)})
 if(current===before)current=after
}
const key=(s,d)=>JSON.stringify([s.docId,epoch(s),d.id,reduced(d)]);
const fail=(req,code,message)=>({ok:false,requestId:req.requestId,revision:req.revision,operation:req.operation,precision:req.precision,error:{code,message}});
setScienceResolver((scene,d)=>{
 // The original response is only reusable across explicit ink-only
 // revisions, and only for the exact document and calculation descriptor.
 // Keep its request ID and original calculation revision for auditing.
 const item=cache.get(key(scene,d))
 if(!item||item.revision!==epoch(scene))return null
 if(item.revision===scene.revision)return item
 return {...item,calculatedAtRevision:item.revision,revision:scene.revision}
});
async function request(scene,descriptor,signal){
 const req={requestId:'sci-'+crypto.randomUUID(),revision:scene.revision,...reduced(descriptor)};
 const timeout=AbortSignal.timeout(descriptor.operation==='gradient'?100000:18000), combined=signal?AbortSignal.any([signal,timeout]):timeout;
 try{
   const r=await fetch('/science/compute',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',
       headers:{'Content-Type':'application/json','X-MathBoard-Client':'1'},body:JSON.stringify(req),signal:combined});
   const reply=await r.json();
   if(reply.requestId!==req.requestId||reply.revision!==req.revision||reply.operation!==req.operation)
     return fail(req,'BAD_REPLY','没有收到匹配当前计算的结果。请重试。');
   return reply;
 }catch(e){
   return fail(req,timeout.aborted?'TIMEOUT':'NOT_AVAILABLE',timeout.aborted?'本地计算超时。可重试，或缩小输入。':'本地科学后端不可用。请检查服务后重试。');
 }
}
function pulse(){
  if(frame)return;
  frame=requestAnimationFrame(()=>{frame=0;refresh();});
}
function pump(){
 while(active<parallel&&work.length){
  const job=work.shift();
  if(!desired.has(job.key)||job.controller.signal.aborted){if(pending.get(job.key)===job)pending.delete(job.key);continue;}
  active++;
  request(job.scene,job.d,job.controller.signal).then(response=>{
   if(job.controller.signal.aborted||!desired.has(job.key)||job.scene.docId!==current?.docId||job.math!==epoch(current))return;
   while(cache.size>=cap)cache.delete(cache.keys().next().value);
   cache.set(job.key,response);pulse();
  }).finally(()=>{active--;if(pending.get(job.key)===job)pending.delete(job.key);pump();});
 }
}
export function syncScience(scene, onResult){
 current=scene;refresh=onResult;
 // Keep completed responses which are still in the current graph. The graph
 // only emits descriptors without a response, so use current revision and key
 // to permit the recorded resolution without rescheduling it.
 const descriptors=evaluateScene(scene).pending??[];
 desired=new Set(descriptors.map(d=>key(scene,d)));
 for(const [k,v] of pending)
  if(!desired.has(k)){v.controller.abort();pending.delete(k);}
 for(let i=work.length-1;i>=0;i--)if(!desired.has(work[i].key))work.splice(i,1);
 for(const d of descriptors){
   const k=key(scene,d);
   if(cache.has(k)||pending.has(k))continue;
   const math=epoch(scene);
   const job={key:k,math,scene:{docId:scene.docId,revision:math},d,controller:new AbortController()};
   pending.set(k,job);work.push(job);
 }
 pump();
}
export function retryScience(scene,onResult){
 const lead=JSON.stringify([scene.docId,epoch(scene)]).slice(0,-1)+',';
 for(const k of cache.keys())if(k.startsWith(lead))cache.delete(k);
 syncScience(scene,onResult);
}
export async function previewScience(draft,scene,signal){
 const result=evaluateScene(scene),d=(result.pending??[]).find(p=>p.id===draft.id);
 if(result.results?.[draft.id])return result.results[draft.id];
 if(!d)return null;
 return request(scene,d,signal);
}
export function cancelScience(){
 desired.clear();current=null;work.length=0;
 for(const v of pending.values())v.controller.abort();
 pending.clear();
 if(frame)cancelAnimationFrame(frame);
 frame=0;
}
