import {randomUUID} from 'node:crypto';
const MAX_ACTIVE=4, MAX_JOBS=28, MAX_SAMPLES=4096, MAX_POLL=256;
const validId=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(v);
const validChannelId=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,47}$/.test(v);
export class ExternalError extends Error{
 constructor(status,code,message){super(message);Object.assign(this,{status,code})}
}
const failure=(status,code,msg)=>new ExternalError(status,code,msg);
const bounded=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n;
function registry(sources){
 const out=new Map();
 for(const provider of Object.values(sources)){
  const m=provider?.meta;
  if(!validId(m?.id)||out.has(m.id)||typeof provider.run!=='function'||!bounded(m.title,100)||!Array.isArray(m.channels)||!m.channels.length||m.channels.length>16||
    m.channels.some(c=>!validChannelId(c?.id)||!bounded(c.label,80)||!bounded(c.unit,15))||
    new Set(m.channels.map(c=>c.id)).size!==m.channels.length)
    throw Error('Invalid external provider descriptor');
  out.set(m.id,{meta:structuredClone(m),run:provider.run,prepare:provider.prepare});
 }
 return out;
}
export function createExternalRuntime(sources,{idleMs=20000,timeoutMs=60000,sweepEvery=1200,retainMs=240000}={}){
 const providers=registry(sources),jobs=new Map();
 const sourcesForClient=()=>Array.from(providers.values(),p=>structuredClone(p.meta));
 const status=job=>({jobId:job.id,sourceId:job.sourceId,status:job.status,error:job.error,errorCode:job.errorCode??null,count:job.samples.length,
  ...(job.dynamicMeta?{channels:job.dynamicMeta.channels,axis:job.dynamicMeta.axis,defaultProbes:job.dynamicMeta.defaultProbes}:{}),
  ...(job.status==='completed'&&job.result?{result:job.result}:{})});
 function terminate(job,state,message){
  if(job.status!=='running')return;
  job.status=state;job.error=message;job.finishedAt=Date.now();clearTimeout(job.timer);
 }
 function abort(job,state,message){
  terminate(job,state,message);job.controller.abort();
 }
 const sweep=setInterval(()=>{
  const now=Date.now();
  for(const [k,j] of jobs){
   if(j.status==='running'&&now-j.lastSeen>idleMs)abort(j,'cancelled','页面已离开，连接停止。');
   if(j.finishedAt&&j.settled&&now-j.finishedAt>retainMs)jobs.delete(k);
  }
 },sweepEvery);
 sweep.unref();
 function cleanParams(raw){
  if(raw===undefined||raw===null)return undefined;
  if(typeof raw!=='object'||Array.isArray(raw)||Object.getPrototypeOf(raw)!==Object.prototype)throw failure(400,'INVALID_PARAMS','仿真参数格式无效。');
  const entries=Object.entries(raw);
  if(entries.length>16)throw failure(400,'INVALID_PARAMS','仿真参数过多。');
  const out=Object.create(null);
  for(const [k,v] of entries){
   if(!/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(k))throw failure(400,'INVALID_PARAMS','仿真参数名无效。');
   if(typeof v==='number'){if(!Number.isFinite(v))throw failure(400,'INVALID_PARAMS','仿真参数非有限数。');out[k]=v;}
   else if(typeof v==='boolean'){out[k]=v;}
   else if(typeof v==='string'){if(v.length>84||!/^[a-zA-Z0-9._-]+$/.test(v))throw failure(400,'INVALID_PARAMS','仿真参数值无效。');out[k]=v;}
   else throw failure(400,'INVALID_PARAMS','仿真参数类型不受支持。');
  }
  return out;
 }
 function start(owner,sourceId,rawParams){
  if(!owner||!validId(sourceId))throw failure(400,'INVALID_SOURCE','请选本机登记的来源。');
  const params=cleanParams(rawParams);
  const provider=providers.get(sourceId);
  if(!provider)throw failure(404,'UNKNOWN_SOURCE','该来源未安装。');
  if(provider.meta.available===false)throw failure(409,'SOURCE_UNAVAILABLE',provider.meta.availableReason??'此来源尚未配置。');
  let prepared;
  try{prepared=provider.prepare?.(params)}catch(e){throw failure(400,'INVALID_PARAMS',e.publicMessage??'仿真参数不在此案例允许的范围内。');}
  const sealed=provider.meta.engine?.includes('LTspice')&&provider.meta.updateMode==='after-complete';
  const running=[...jobs.values()].filter(j=>!j.settled);
  if(running.length>=MAX_ACTIVE||running.filter(j=>j.owner===owner).length>=2)throw failure(429,'BUSY','外部任务已达上限，先停止一个会话。');
  if(jobs.size>=MAX_JOBS){
   const oldest=[...jobs.values()].find(j=>j.status!=='running'&&j.settled);
   if(!oldest)throw failure(429,'BUSY','外部任务已达上限。');
   jobs.delete(oldest.id);
  }
  const ctr=new AbortController(),now=Date.now(),id=randomUUID();
  const job={id,owner,sourceId,status:'running',samples:[],lastSeen:now,startedAt:now,controller:ctr,settled:false,dynamicMeta:null};
  jobs.set(id,job);
  job.timer=setTimeout(()=>abort(job,'failed','外部任务超时。'),timeoutMs);job.timer.unref();
  function setMetadata(meta){
   if(!provider.meta.dynamicChannels||job.samples.length)return;
   if(!meta||!Array.isArray(meta.channels)||!meta.channels.length||meta.channels.length>16||
      meta.channels.some(c=>!validChannelId(c?.id)||!bounded(c.label,80)||!bounded(c.unit,15))||
      new Set(meta.channels.map(c=>c.id)).size!==meta.channels.length||
      !['time','frequency'].includes(meta.axis?.kind)||meta.axis.unit!==(meta.axis.kind==='frequency'?'Hz':'s')){
    abort(job,'failed','来源返回了无效的动态测点声明。');return;
   }
   job.dynamicMeta={channels:structuredClone(meta.channels),axis:{...meta.axis},defaultProbes:Array.isArray(meta.defaultProbes)?meta.defaultProbes.slice(0,16):meta.channels.map(c=>c.id)};
  }
  function emit(data){
   if(job.status!=='running'||ctr.signal.aborted)return;
   const t=data?.t;
   const prior=job.samples.at(-1);
   const values=Object.create(null);
   const activeChannels=job.dynamicMeta?.channels??provider.meta.channels;
   const activeAxis=job.dynamicMeta?.axis??provider.meta.axis;
   if(typeof t!=='number'||!Number.isFinite(t)||t<0||t>1e9||(prior&&t<=prior.t)||!data?.values){
    abort(job,'failed','来源返回了无效或倒序的采样时间。');return;
   }
   if(job.samples.length===MAX_SAMPLES){abort(job,'failed','来源超过单次采样上限。');return;}
   for(const c of activeChannels){
    const v=data.values[c.id];
    if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e15){abort(job,'failed','来源返回了无效或缺失的测点。');return;}
    values[c.id]=v;
   }
   const complex=activeAxis?.kind==='frequency'?Object.create(null):null;
   if(complex)for(const c of activeChannels){
    const p=data.complex?.[c.id];
    if(!Array.isArray(p)||p.length!==2||p.some(x=>typeof x!=='number'||!Number.isFinite(x))||Math.abs(Math.hypot(...p)-values[c.id])>Math.max(1e-12,Math.abs(values[c.id])*1e-10)){
     abort(job,'failed','来源返回了无效的交流实部、虚部或幅值。');return;
    }
    complex[c.id]=p.slice();
   }
   job.samples.push({i:job.samples.length,t,values,...(complex?{complex}:{})});
  }
  void Promise.resolve().then(()=>provider.run({emit,setMetadata,signal:ctr.signal,params,prepared})).then(result=>{
   if(job.status!=='running')return;
   const expectedAxis=job.dynamicMeta?.axis??provider.meta.axis;
   if(!job.samples.length)terminate(job,'failed','外部任务退出，但没有返回采样。');
   else if(sealed&&(!result?.complete||result.pointCount!==job.samples.length||!Number.isSafeInteger(result.sourceCount)||
        result.sourceCount<result.pointCount||result.start!==job.samples[0].t||result.end!==job.samples.at(-1).t||
        result.axis?.kind!==expectedAxis.kind||result.axis?.unit!==expectedAxis.unit||
        result.sourceId!==sourceId||!/^[a-f0-9]{64}$/.test(result.rawHash??''))){
    job.samples.length=0;job.errorCode='LTSPICE_INCOMPLETE';terminate(job,'failed','LTspice 返回结果未通过采样收齐检查。');
   }else{
    if(sealed)job.result=result;
    terminate(job,'completed');
   }
  },err=>{
   // Do not expose local paths/process command lines in the display.
   const report=typeof err?.publicMessage==='string'?err.publicMessage.slice(0,180):null;
   if(job.status==='running'){
    if(sealed)job.samples.length=0;
    job.errorCode=typeof err?.code==='string'&&/^[A-Z][A-Z0-9_]{0,40}$/.test(err.code)?err.code:null;
    terminate(job,'failed',report||'来源未能完成，请检查本机连接器或重新启动。');
   }
  }).finally(()=>{job.settled=true});
  return status(job);
 }
 function get(owner,id){
  if(!owner||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw failure(404,'UNKNOWN_JOB','live 会话不存在。');
  const job=jobs.get(id);
  if(!job||job.owner!==owner)throw failure(404,'UNKNOWN_JOB','live 会话不存在。');
  return job;
 }
 function poll(owner,id,after=0){
  const j=get(owner,id);
  if(!Number.isInteger(after)||after<0||after>j.samples.length)throw failure(400,'INVALID_CURSOR','采样游标无效。');
  j.lastSeen=Date.now();
  const samples=j.samples.slice(after,after+MAX_POLL),next=after+samples.length;
  return {...status(j),samples,next,hasMore:next<j.samples.length};
 }
 function stop(owner,id){const j=get(owner,id);abort(j,'cancelled','已停止；未完成的采样不作为有效仿真结果。');return status(j);}
 function shutdown(){clearInterval(sweep);for(const j of jobs.values())if(j.status==='running')abort(j,'cancelled','本机服务已关闭。');}
 return {sourcesForClient,start,poll,stop,shutdown};
}
