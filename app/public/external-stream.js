// Only local, allow-listed providers exposed by the host; documents name IDs,
// never endpoints, commands, code or job IDs.
const headers={'X-MathBoard-Client':'1'}
const active=new Map(),key=(doc,id)=>doc+'/'+id
const jobID=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(x)
const sourceID=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,65}$/.test(x)
const text=(v,n=160)=>typeof v==='string'?v.trim().slice(0,n):''
const step=200
export const maxExternalPoints=4096
const finished=new Set(['completed','cancelled','failed','stopped'])
let providers,promise
const times=new Set(['s','ms','us','µs','μs','Hz'])
function cleanMeta(source){
 if(!source||!sourceID(source.id)||!Array.isArray(source.channels))return null
 const topology=source.topology&&['rc','rlc'].includes(source.topology.kind)?Object.fromEntries(Object.entries(source.topology).filter(([k,v])=>k==='kind'||['resistanceOhms','inductanceHenries','capacitanceFarads','inputVolts'].includes(k)&&Number.isFinite(v)&&v>=0)):null
 const kind=text(source.kind,40),rawOrigin=text(source.origin,180)
 const origin=rawOrigin==='simulation'?'仿真 · 非实测':rawOrigin==='measurement'?'实测':rawOrigin
 const channels=source.channels.filter(c=>c&&sourceID(c.id)&&typeof c.unit==='string').slice(0,16).map(c=>({id:c.id,label:text(c.label,80)||c.id,unit:text(c.unit,16),...(typeof c.spice==='string'?{spice:text(c.spice,64)}:{})}))
 if(!channels.length||new Set(channels.map(c=>c.id)).size!==channels.length)return null
 const timeUnit=times.has(source.timeUnit)?source.timeUnit:'s'
 const axis=source.axis?.kind==='frequency'&&timeUnit==='Hz'?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:timeUnit==='Hz'?'s':timeUnit}
 const defaultProbes=Array.isArray(source.defaultProbes)?source.defaultProbes.filter(p=>channels.some(c=>c.id===p)):channels.map(c=>c.id)
 return {id:source.id,circuitId:text(source.circuitId,64),title:text(source.title,96)||source.id,description:text(source.description,420),origin,engine:text(source.engine,96),kind,topology,updateMode:source.updateMode==='after-complete'?'after-complete':'incremental',note:text(source.note,280),timeUnit:axis.unit,axis,available:source.available!==false,availableReason:text(source.availableReason,150),parameterized:source.parameterized===true,dynamicChannels:source.dynamicChannels===true,defaultProbes,channels}
}
async function call(path,{data,keepalive=false}={}){
 const options={credentials:'same-origin',cache:'no-store',headers,signal:AbortSignal.timeout(8000)}
 if(data!==undefined){options.method='POST';options.body=JSON.stringify(data);options.headers={...headers,'Content-Type':'application/json'};options.keepalive=keepalive}
 const r=await fetch('/api/external/'+path,options)
 const v=await r.json().catch(()=>null)
 if(!r.ok||!v||v.ok===false)throw Error(text(v?.error?.message??v?.error,180)||'本机接口不可用（HTTP '+r.status+'）')
 return v
}
export async function externalSources(fresh=false){
 if(providers&&!fresh)return providers
 if(!promise)promise=call('sources').then(v=>{
  if(!Array.isArray(v.sources))throw Error('本机没有返回来源清单')
  providers=v.sources.slice(0,40).map(cleanMeta).filter(Boolean)
  return providers
 }).finally(()=>promise=null)
 return promise
}
export function knownSource(id){return providers?.find(p=>p.id===id)}
export function readRun(doc,id){return active.get(key(doc,id))}
const stored=x=>active.get(x.key)===x
function still(x){
 if(!stored(x))return false
 if(x.stillCurrent&&!x.stillCurrent()){releaseRun(x.doc,x.id);return false}
 return true
}
function repaint(x){x.stamp++;x.refresh?.()}
function stopJob(jobId,keepalive=false){return call('stop',{data:{jobId},keepalive})}
function errorText(e){return text(e?.message??e,180)||'本机作业请求失败'}
const protocol=()=>Error('本机结果分页不完整、重复或条件不一致；未采用部分结果')
const appBatch=x=>x.meta?.kind==='circuit'&&x.meta.updateMode==='after-complete'
const finite=v=>typeof v==='number'&&Number.isFinite(v)
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
function append(x,j){
 if(j.jobId!==x.jobId||j.sourceId!==x.sourceId||!Array.isArray(j.samples)||j.samples.length>256||
    !Number.isSafeInteger(j.count)||j.count<0||j.count>maxExternalPoints||j.count<x.lastServerCount||
    !Number.isSafeInteger(j.next)||j.next!==x.after+j.samples.length||j.next>j.count||
    j.hasMore!==(j.next<j.count)||j.hasMore&&j.samples.length===0)
  throw protocol()
 let last=x.buffer.at(-1)?.t??-Infinity
 const add=[]
 for(const row of j.samples){
  if(!row||row.i!==x.after+add.length||!finite(row.t)||row.t<0||row.t<=last||!(row.values&&typeof row.values==='object'))throw protocol()
  const values={},complex=x.meta.axis?.kind==='frequency'?{}:null
  for(const ch of x.meta.channels){
   const v=row.values[ch.id]
   if(!finite(v))throw protocol()
   values[ch.id]=v
   if(complex){
    const r=row.complex?.[ch.id]
    if(!Array.isArray(r)||r.length!==2||!r.every(finite)||Math.abs(Math.hypot(...r)-v)>Math.max(1e-12,Math.abs(v)*1e-10))throw protocol()
    complex[ch.id]=r.slice()
   }
  }
  last=row.t;add.push({i:row.i,t:row.t,values,...(complex?{complex}:{})})
 }
 x.after=j.next;x.lastServerCount=j.count
 if(add.length)x.buffer=x.buffer.concat(add)
 x.receivedCount=x.buffer.length
 if(!appBatch(x))x.samples=x.buffer
}
function acceptResult(x,v){
 if(!appBatch(x))return
 const r=v.result
 if(!r?.complete||r.sourceId!==x.sourceId||r.pointCount!==x.buffer.length||r.pointCount!==v.count||
    !Number.isSafeInteger(r.sourceCount)||r.sourceCount<r.pointCount||r.pointCount<2||
    r.start!==x.buffer[0].t||r.end!==x.buffer.at(-1).t||
    r.axis?.kind!==x.meta.axis.kind||r.axis?.unit!==x.meta.axis.unit||
    r.analysis!==(r.axis.kind==='frequency'?'ac':'transient')||!hash(r.rawHash)||!hash(r.netlistHash)||!hash(r.templateHash)||
    !r.extrema||!Array.isArray(r.meas))throw protocol()
 for(const ch of x.meta.channels){
  const e=r.extrema[ch.id]
  if(!e||![e.min,e.max,e.minAt,e.maxAt].every(finite)||e.min>e.max||
     e.minAt<r.start||e.maxAt<r.start||e.minAt>r.end||e.maxAt>r.end)throw protocol()
 }
 if(r.meas.some(m=>!m||!finite(m.value)||typeof m.id!=='string'||typeof m.unit!=='string'||m.source!=='ltspice-log'))throw protocol()
 x.result=r;x.samples=x.buffer
}
function schedule(x){if(still(x)&&['running','receiving'].includes(x.state))x.timer=setTimeout(()=>poll(x),step)}
async function poll(x,final=false){
 if(!still(x)||!x.jobId||!final&&!['running','receiving'].includes(x.state))return
 const command=x.command
 try{
  // One reply per tick so a finished engine with remaining pages is visibly
  // receiving and still cancellable. No chart or frozen result is published yet.
  const v=await call('job?jobId='+encodeURIComponent(x.jobId)+'&after='+x.after)
  if(!still(x)||x.command!==command)return
  x.error=text(v.error?.message??v.error,180)
  if(['cancelled','failed','stopped'].includes(v.status)&&appBatch(x)){
   x.buffer=[];x.samples=[];x.state=v.status; x.receivedCount=0
  }else{
   if(v.status!=='running'&&!finished.has(v.status))throw protocol()
   if(x.meta?.dynamicChannels&&Array.isArray(v.channels)&&v.channels.length&&v.axis){
    const dChs=v.channels.filter(c=>c&&sourceID(c.id)&&typeof c.unit==='string').slice(0,16).map(c=>({id:c.id,label:text(c.label,80)||c.id,unit:text(c.unit,16),...(typeof c.spice==='string'?{spice:text(c.spice,64)}:{})}))
    if(dChs.length){
     const dAxis=v.axis.kind==='frequency'?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:'s'}
     const dDef=Array.isArray(v.defaultProbes)?v.defaultProbes.filter(p=>dChs.some(c=>c.id===p)):dChs.map(c=>c.id)
     x.meta={...x.meta,channels:dChs,axis:dAxis,timeUnit:dAxis.unit,defaultProbes:dDef}
    }
   }
   append(x,v)
   if(v.hasMore)x.state='receiving'
   else if(v.status==='completed'){
    acceptResult(x,v);x.state='completed'
   }else x.state=finished.has(v.status)?v.status:final?'stopping':'running'
  }
  repaint(x)
 }catch(e){
  if(!still(x)||x.command!==command)return
  if(appBatch(x)){x.buffer=[];x.samples=[];x.result=null;x.receivedCount=0}
  x.state='disconnected';x.error=errorText(e);repaint(x)
  stopJob(x.jobId,true).catch(()=>{})
 }
 schedule(x)
}
export async function startRun(doc,id,sourceId,refresh,params,{stillCurrent}={}){
 const idx=key(doc,id),prev=active.get(idx)
 if(prev&&['starting','running','receiving','stopping'].includes(prev.state))return
 const previous=prev?.state==='completed'?{jobId:prev.jobId,sourceId:prev.sourceId,params:prev.params,meta:prev.meta,result:prev.result,samples:prev.samples}:prev?.previous
 const x={key:idx,doc,id,sourceId,params:params&&typeof params==='object'?structuredClone(params):{},meta:knownSource(sourceId),state:'starting',jobId:'',after:0,lastServerCount:0,buffer:[],samples:[],receivedCount:0,result:null,previous,timer:0,error:'',stamp:0,command:0,refresh,stillCurrent}
 active.set(idx,x);repaint(x)
 try{
  x.meta=(await externalSources()).find(p=>p.id===sourceId)
  if(!x.meta?.available)throw Error(x.meta?.availableReason||'该来源未连接或本机依赖不齐')
  if(!still(x)||x.state!=='starting')return
  const payload=Object.keys(x.params).length?{sourceId,params:x.params}:{sourceId}
  const v=await call('start',{data:payload})
  if(!jobID(v.jobId)||v.sourceId!==sourceId)throw Error('本机没有返回匹配的作业编号')
  if(!still(x)||x.state!=='starting'){await stopJob(v.jobId,true).catch(()=>{});return}
  x.jobId=v.jobId
  x.state='running';repaint(x);await poll(x)
 }catch(e){
  if(still(x)&&x.state==='starting'){x.state='failed';x.error=errorText(e);repaint(x)}
 }
}
export async function stopRun(doc,id){
 const x=readRun(doc,id);if(!x||!['starting','running','receiving'].includes(x.state))return
 clearTimeout(x.timer);x.command++
 if(!x.jobId||appBatch(x)){
  x.state='cancelled';x.buffer=[];x.samples=[];x.receivedCount=0;repaint(x)
  if(x.jobId)await stopJob(x.jobId).catch(()=>{})
  return
 }
 x.state='stopping';repaint(x)
 try{await stopJob(x.jobId);await poll(x,true)}
 catch(e){if(still(x)){x.state='disconnected';x.error=errorText(e);repaint(x)}}
}
export function releaseRun(doc,id){
 const x=readRun(doc,id);if(!x)return
 active.delete(x.key);clearTimeout(x.timer)
 if(x.jobId&&!finished.has(x.state))return stopJob(x.jobId,true).catch(()=>{})
}
export function releaseAll(){for(const x of active.values())releaseRun(x.doc,x.id)}

// Browser bridge may use these only after its own authorization/scope fence.
export async function externalTool(tool,args,before){
 const n=before?.nodes?.find(node=>node.id===args?.objectId&&node.type==='externalSource'&&!node.hidden)
 if(!n)throw Error('当前白板未找到可用的外部来源对象')
 const notify=()=>window.dispatchEvent(new Event('mathboard:external-updated'))
 if(tool==='external_start'||tool==='external_stop'){
  if(n.locked)throw Error('外部来源已锁定')
  if(n.ltArchive)throw Error('此档案仅供复查，不启动仿真')
  if(!n.sourceId)throw Error('请先在白板中选择来源')
  if(tool==='external_start')await startRun(before.docId,n.id,n.sourceId,notify,n.params)
  else await stopRun(before.docId,n.id)
 }else if(tool!=='external_status')throw Error('未知外部工具操作')
 const x=readRun(before.docId,n.id)
 return {ok:true,objectId:n.id,sourceId:n.sourceId,status:x?.state??'offline',jobId:x?.jobId||null,
   sampleCount:x?.samples.length??0,latest:x?.samples.at(-1)??null,result:x?.result??null,error:x?.error||null}
}

// Controlled local LTspice .asc workspace helpers (same-origin authenticated).
async function callCircuit(path,{data}={}){
 const options={credentials:'same-origin',cache:'no-store',headers,signal:AbortSignal.timeout(12000)}
 if(data!==undefined){options.method='POST';options.body=JSON.stringify(data);options.headers={...headers,'Content-Type':'application/json'}}
 const r=await fetch('/api/circuits/'+path,options)
 const v=await r.json().catch(()=>null)
 if(!r.ok||!v||v.ok===false)throw Error(text(v?.error?.message??v?.error,180)||'电路工程接口不可用（HTTP '+r.status+'）')
 return v
}
export function listWorkspaceCircuits(){return callCircuit('files')}
export function fetchCircuitSchematic({caseId,params,file}){
 const q=new URLSearchParams()
 if(file)q.set('file',file)
 else{q.set('caseId',caseId);if(params&&Object.keys(params).length)q.set('params',JSON.stringify(params))}
 return callCircuit('schematic?'+q.toString())
}
export function createWorkspaceCircuit(name,template='rc'){return callCircuit('create',{data:{name,template}})}
export function openCircuitInLtspice(payload){return callCircuit('open-in-ltspice',{data:payload})}
export function watchWorkspaceCircuit(file,onChanged){
 if(typeof EventSource!=='function'||!file)return ()=>{}
 const es=new EventSource('/api/circuits/events?file='+encodeURIComponent(file))
 es.addEventListener('changed',ev=>{try{onChanged(JSON.parse(ev.data))}catch{}})
 return ()=>{try{es.close()}catch{}}
}
