// Trusted local-service boundary. Import/use explicitly in a local process.
// The application has no route, automatic registration or LTspice runner.
// Only trusted application code may register an implementation. Neither
// documents nor MCP clients can choose commands, programs, files or URLs.
import { createHash, randomUUID } from 'node:crypto';

const LIMITS = Object.freeze({inputBytes:16*1024,resultBytes:256*1024,
 depth:16, inputValues:4096,resultValues:16384, timeoutMs:60000,cachedTargets:64,maxRunning:8});
export const externalServiceLimits=LIMITS;
const PROTOCOL=1;
export const externalProtocolVersion=PROTOCOL;
const kinds = new Set(['idle','pending','succeeded','failed','cancelled','superseded','stale','timeout']);
const code = (c,m)=>Object.assign(new Error(m),{code:c});
const ident = /^[a-zA-Z0-9_-]{1,70}$/;
const dangerousKeys = new Set(['__proto__','constructor','prototype']);
const safeKey = k=>typeof k==='string'&&/^[A-Za-z_][A-Za-z_0-9-]{0,63}$/.test(k)&&!dangerousKeys.has(k);
const validId=v=>typeof v==='string'&&ident.test(v)&&!dangerousKeys.has(v);
const rev=v=>Number.isSafeInteger(v)&&v>=0&&v<1e14;
const structured=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const own=(v,k)=>Object.hasOwn(v,k);
function exactKeys(v,fields,where) {
 if(!structured(v)||Reflect.ownKeys(v).length!==fields.length||!fields.every(k=>Object.getOwnPropertyDescriptor(v,k) && own(Object.getOwnPropertyDescriptor(v,k),'value')))
   throw code('BAD_ENVELOPE',where+' 字段不符合本地适配器协议');
}
function canonical(value,maxBytes,maxValues){
 let count=0,chars=0;
 function visit(v,d){
  if(d>LIMITS.depth||++count>maxValues)throw code('VALUE_LIMIT','数据层级、长度或元素数量超出限制');
  if(v===null||typeof v==='boolean')return v;
  if(typeof v==='number'&&Number.isFinite(v))return Object.is(v,-0)?0:v;
  if(typeof v==='string'){
   chars+=v.length;
   if(chars>maxBytes)throw code('VALUE_LIMIT','文本字段超出资源限制');
   return v;
  }
  if(Array.isArray(v)){
   if(v.length>maxValues||Reflect.ownKeys(v).length!==v.length+1)throw code('BAD_VALUE','数组数据稀疏或含额外字段');
   const a=[];for(let i=0;i<v.length;i++){
    const field=Object.getOwnPropertyDescriptor(v,String(i));
    if(!field||!own(field,'value'))throw code('BAD_VALUE','数组字段不是普通值');
    a.push(visit(field.value,d+1));
   }
   return a;
  }
  if(!structured(v))throw code('BAD_VALUE','仅允许有限数值和 JSON 数据');
  const keys=Reflect.ownKeys(v);
  if(keys.length>maxValues||!keys.every(safeKey))throw code('BAD_VALUE','数据使用不安全或超长字段名');
  const dto={};
  for(const k of keys.sort()){
   const field=Object.getOwnPropertyDescriptor(v,k);
   if(!field.enumerable||!own(field,'value'))throw code('BAD_VALUE','对象字段不是普通值');
   dto[k]=visit(field.value,d+1);
  }
  return dto;
 }
 const dto=visit(value,0),json=JSON.stringify(dto);
 if(Buffer.byteLength(json,'utf8')>maxBytes)throw code('VALUE_LIMIT','数据字节数超出限制');
 return {dto,json};
}
const freeze=v=>{
 if(v!==null&&typeof v==='object'&&!Object.isFrozen(v)){
  Object.freeze(v);for(const k of Object.keys(v))freeze(v[k]);
 }
 return v;
};
const fail=(header,status,errorCode)=>({ok:false,status,...header,error:{code:errorCode}});
const envelopeKeys=['protocolVersion','adapterId','requestId','docId','revision','targetId','inputDigest','ok'];
const reqKeys=['adapterId','docId','revision','targetId','input'];
const scopeKeys=['docId','revision'];
const stampKeys=envelopeKeys.slice(0,-1);
const stamp=request=>Object.fromEntries(stampKeys.map(k=>[k,request[k]]));
export function makeAdapterReply(request,result){
 // Helper for trusted adapters. Both success and failure must echo all
 // identifiers; the service still independently checks them at consumption.
 return {...stamp(request),ok:true,result};
}
export function makeAdapterFailure(request,c){
 if(typeof c!=='string'||!/^[A-Z][A-Z_0-9]{0,39}$/.test(c))throw code('BAD_REPLY','适配器错误代码无效');
 return {...stamp(request),ok:false,error:{code:c}};
}
export function createExternalService({adapters=[],timeoutMs=12000,maxRunning=2}={}){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>LIMITS.timeoutMs||
  !Number.isSafeInteger(maxRunning)||maxRunning<1||maxRunning>LIMITS.maxRunning)
  throw code('BAD_SETUP','服务的超时/并发配置无效');
 const catalog=new Map();
 for(const a of adapters){
  if(!a||!validId(a.id)||catalog.has(a.id)||a.protocolVersion!==PROTOCOL||
    typeof a.validateInput!=='function'||typeof a.validateResult!=='function'||typeof a.run!=='function')
   throw code('BAD_SETUP','适配器应为受信实现，协议版本为 1，ID 唯一');
  catalog.set(a.id,Object.freeze({id:a.id,validateInput:a.validateInput,validateResult:a.validateResult,run:a.run}));
 }
 let scope=null,generation=0,closed=false;
 const slots=new Map(),running=new Set();
 const key=(d,t)=>d+'\0'+t;
 const validScope=s=>!!scope&&s.docId===scope.docId&&s.revision===scope.revision;
 function entry(docId,targetId){
  const k=key(docId,targetId);
  if(!slots.has(k)){
   if(slots.size>=LIMITS.cachedTargets){
    const evict=[...slots].find(([,s])=>!s.pending)?.[0];
    if(evict===undefined)throw code('BUSY','本地服务可保留的目标数达到上限');
    slots.delete(evict);
   }
   slots.set(k,{status:'idle',pending:null,last:null,error:null});
  }else{
   const current=slots.get(k);slots.delete(k);slots.set(k,current);
  }
  return slots.get(k);
 }
 function finish(ticket,status,errorCode,result){
  const {slot,header,controller}=ticket;
  if(!kinds.has(status)||ticket.finished)return;
  ticket.finished=true;clearTimeout(ticket.timer);
  const isCurrent=slot.pending===ticket;
  if(isCurrent){
   slot.pending=null;slot.status=status;slot.error=errorCode??null;
   if(status==='succeeded')slot.last=freeze({...header,kind:'frozen',recordedAt:new Date().toISOString(),result});
  }
  const value=status==='succeeded'?{ok:true,status,...header,snapshot:structuredClone(slot.last)}:fail(header,status,errorCode);
  if(status!=='succeeded'&&!controller.signal.aborted)controller.abort(errorCode);
  ticket.resolve(value);
 }
 function activateDocument(s){
  if(closed)throw code('DISPOSED','服务已关闭');
  exactKeys(s,scopeKeys,'文档范围');
  if(!validId(s.docId)||!rev(s.revision))throw code('BAD_SCOPE','文档 ID 或版本无效');
  if(validScope(s))return;
  scope={docId:s.docId,revision:s.revision};generation++;
  for(const slot of slots.values())if(slot.pending)finish(slot.pending,'stale','SCOPE_CHANGED');
 }
 function submit(submission){
  if(closed)throw code('DISPOSED','服务已关闭');
  exactKeys(submission,reqKeys,'提交');
  const {adapterId,docId,revision,targetId,input}=submission;
  if(!validId(adapterId)||!catalog.has(adapterId))throw code('ADAPTER_NOT_AVAILABLE','适配器不在本地受信清单');
  if(!validId(docId)||!validId(targetId)||!rev(revision)||!validScope(submission))
   throw code('SCOPE_CHANGED','提交与当前文档 ID 或版本不匹配');
  const adapter=catalog.get(adapterId);
  const {dto,json}=canonical(input,LIMITS.inputBytes,LIMITS.inputValues);
  freeze(dto);
  if(adapter.validateInput(dto)===false)throw code('BAD_INPUT','本地适配器拒绝源数据');
  if(running.size>=maxRunning)throw code('BUSY','本地服务并发已满；请等待已有任务退出');
  const slot=entry(docId,targetId);
  if(slot.pending)finish(slot.pending,'superseded','SUPERSEDED');
  const header=freeze({protocolVersion:PROTOCOL,adapterId,docId,revision,targetId,
    requestId:'job-'+randomUUID(),inputDigest:createHash('sha256').update(json).digest('hex')});
  const controller=new AbortController(),epoch=generation;
  const request=freeze({...header,input:dto});
  let ticket;
  const result=new Promise(resolve=>{
   ticket={slot,header,controller,resolve,finished:false,timer:null};
   slot.pending=ticket;slot.status='pending';slot.error=null;
   ticket.timer=setTimeout(()=>finish(ticket,'timeout','TIMEOUT'),timeoutMs);
   running.add(ticket);
  });
  // A noncooperative adapter cannot free its capacity until its promise
  // settles. This prevents a repeated cancel from spawning unbounded jobs.
  Promise.resolve().then(()=>{
   if(ticket.finished)return null;
   return adapter.run(request,{signal:controller.signal,timeoutMs});
  }).then(reply=>{
   running.delete(ticket);
   if(ticket.finished)return;
   if(slot.pending!==ticket||epoch!==generation||!validScope(header)){
    finish(ticket,'stale','SCOPE_CHANGED');return;
   }
   try{
    const ok=Object.getOwnPropertyDescriptor(reply??{},'ok')?.value;
    if(typeof ok!=='boolean')throw code('BAD_REPLY','适配器未返回状态');
    exactKeys(reply,[...envelopeKeys,ok?'result':'error'],'响应');
    if(stampKeys.some(k=>header[k]!==reply[k]))throw code('BAD_REPLY','适配器响应标识与当前请求不匹配');
    if(!ok){
     exactKeys(reply.error,['code'],'响应错误');
     if(typeof reply.error.code!=='string'||!/^[A-Z][A-Z_0-9]{0,39}$/.test(reply.error.code))throw code('BAD_REPLY','适配器未返回有效错误');
     finish(ticket,'failed',reply.error.code);return;
    }
    const {dto:output}=canonical(reply.result,LIMITS.resultBytes,LIMITS.resultValues);
    if(adapter.validateResult(freeze(output),request)===false)throw code('BAD_REPLY','适配器结果类型无效');
    finish(ticket,'succeeded',null,output);
   }catch{finish(ticket,'failed','BAD_REPLY')}
  },()=>{running.delete(ticket);finish(ticket,'failed','ADAPTER_FAILURE')});
  return {request:header,result};
 }
 function cancel(requestId){
  if(!validId(requestId))return false;
  const t=[...running].find(x=>x.header.requestId===requestId);
  if(!t||t.finished)return false;
  finish(t,'cancelled','CANCELLED');return true;
 }
 function state({docId,targetId}={}){
  if(!validId(docId)||!validId(targetId))throw code('BAD_SCOPE','请指定文档和目标');
  const s=slots.get(key(docId,targetId));
  return {status:s?.status??'idle',pending:s?.pending?structuredClone(s.pending.header):null,
    error:s?.error??null,matchesCurrentRevision:s?.last?validScope(s.last):false,
    lastSnapshot:s?.last?structuredClone(s.last):null};
 }
 function dispose(){
  if(closed)return;closed=true;generation++;scope=null;
  for(const s of slots.values())if(s.pending)finish(s.pending,'cancelled','DISPOSED');
 }
 return Object.freeze({activateDocument,submit,cancel,state,dispose});
}
