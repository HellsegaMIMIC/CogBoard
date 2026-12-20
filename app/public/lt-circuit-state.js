// Data adapter only: no circuit equations or generated samples.
import {CATALOG,ALL_BENCH_CIRCUITS} from './circuit-catalog-data.js';
import {normalizeLtspiceParams} from './circuit-parameters.js';
import {readRun} from './external-stream.js';
const by=id=>ALL_BENCH_CIRCUITS.find(c=>c.id===id);
const native=id=>{const ns=CATALOG.nativeSources;return Array.isArray(ns)?ns.find(c=>c.id===id):ns?.[id];};
export const specFor=id=>by(id)?.ltspiceSpec??native(id)?.ltspiceSpec??native(id);
export const SAFE_ASC_FILE=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}\.asc$/;
export function ltParams(id,input={}){
 if(id==='custom'){
  const file=typeof input?.file==='string'?input.file:'';
  return file&&SAFE_ASC_FILE.test(file)?{file}:{};
 }
 const spec=specFor(id);if(!spec)throw Error('未登记 LTspice 案例');
 return normalizeLtspiceParams(spec,input);
}
export const equalParams=(a,b)=>a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]);
const blank=v=>v&&Object.getPrototypeOf(v)===Object.prototype;
const unit=/^[A-Za-zµμΩ°/%·0-9^.-]{1,16}$/u;
const idPattern=/^[A-Za-z][A-Za-z0-9_-]{0,65}$/;
const scalar=x=>typeof x==='string'||typeof x==='boolean'||Number.isFinite(x);
const eqAxis=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(5e-13,Math.abs(b)*1e-10);
const validated=new WeakSet();

// Live workspace file hash cache (updated when SSE notifies Ctrl+S in LTspice; never runs simulation)
const liveFileHashes=new Map();
export function setWorkspaceFileHash(file,hash){if(file&&hash)liveFileHashes.set(file,hash);}
export function getWorkspaceFileHash(file){return liveFileHashes.get(file)??null;}

export function validateLtBundle(b){
 if(b&&validated.has(b))return b;
 if(!blank(b)||b.format!=='external-v1'||!/^ltspice-[a-z0-9-]{1,57}$/.test(b.sourceId)||
  !['snapshot','completed','frozen'].includes(b.state)||!Array.isArray(b.channels)||b.channels.length<1||b.channels.length>16||
  !b.channels.every(c=>blank(c)&&idPattern.test(c.id)&&unit.test(c.unit)&&typeof c.label==='string'&&c.label.length<=80)||
  new Set(b.channels.map(c=>c.id)).size!==b.channels.length||
  !Array.isArray(b.samples)||b.samples.length<2||b.samples.length>4096||!blank(b.result))throw Error('LTspice 快照不完整或超限');
 if(!['s','Hz'].includes(b.timeUnit)||b.timeUnit==='Hz'&&b.axis?.unit!=='Hz')throw Error('LTspice 快照横轴不匹配');
 let t=-1;
 b.samples.forEach((row,i)=>{
  if(!blank(row)||row.i!==i+1||!Number.isFinite(row.t)||row.t<0||row.t<=t||!blank(row.values)||
   !b.channels.every(c=>Number.isFinite(row.values[c.id])))throw Error('LTspice 数据失序或通道不完整');
  if(b.timeUnit==='Hz'&&(!blank(row.complex)||!b.channels.every(c=>Array.isArray(row.complex[c.id])&&row.complex[c.id].length===2&&row.complex[c.id].every(Number.isFinite))))throw Error('交流结果缺少复数样本');
  t=row.t;
 });
 const r=b.result;
 if(r.complete!==true||r.sourceId!==b.sourceId||r.analysis!==(b.timeUnit==='Hz'?'ac':'transient')||r.pointCount!==b.samples.length||!Number.isSafeInteger(r.sourceCount)||r.sourceCount<r.pointCount||
  !eqAxis(r.start,b.samples[0].t)||!eqAxis(r.end,t)||!blank(r.effectiveParams)||
  !Object.values(r.effectiveParams).every(scalar)||typeof r.templateHash!=='string'||!/^[a-f0-9]{64}$/i.test(r.templateHash)||
  typeof r.recordedAt!=='string'||!Number.isFinite(Date.parse(r.recordedAt))||
  typeof b.title!=='string'||b.title.length>100||typeof b.engine!=='string'||b.engine.length>96||
  typeof b.origin!=='string'||b.origin.length>180||typeof b.jobId!=='string'||b.jobId.length>150)throw Error('LTspice 快照的点数、条件或出处不完整');
 if(!['rawHash','netlistHash'].every(k=>typeof r[k]==='string'&&/^[a-f0-9]{64}$/i.test(r[k]))||
  !blank(r.extrema)||!b.channels.every(c=>{const q=r.extrema[c.id];return q&&[q.min,q.max,q.minAt,q.maxAt].every(Number.isFinite)&&q.min<=q.max&&q.minAt>=r.start&&q.minAt<=r.end&&q.maxAt>=r.start&&q.maxAt<=r.end})||
  !Array.isArray(r.meas)||r.meas.length>32||!r.meas.every(m=>m&&m.source==='ltspice-log'&&typeof m.id==='string'&&unit.test(m.unit)&&Number.isFinite(m.value)))throw Error('LTspice 来源、完整测量或极值信息无效');
 if(JSON.stringify(b).length>1800000)throw Error('LTspice 快照超过保存预算');
 validated.add(b);return b;
}
export function matchSnapshot(id,params){
 if(id==='custom')return null;
 return specFor(id)?.snapshots?.find(s=>equalParams(s.params,params))??null;
}
export async function loadLtSnapshot(id,ref){
 if(!ref||!specFor(id)?.snapshots?.includes(ref))throw Error('无匹配 LTspice 快照');
 const url=ref.url;
 if(typeof url!=='string'||!/^\/circuit-results\/[a-z0-9-]+\.json$/i.test(url))throw Error('快照登记地址无效');
 const r=await fetch(url,{cache:'no-store'});
 if(!r.ok)throw Error('LTspice 快照文件不可读');
 const x=await r.json();
 if(x.sourceId!==specFor(id).id||!equalParams(ref.params,x.params))throw Error('存档快照案例或条件不匹配');
 const prov=x.provenance??{}, timeUnit=x.timeUnit;
 return validateLtBundle({...x,state:'snapshot',axis:{kind:timeUnit==='Hz'?'frequency':'time',unit:timeUnit},
  samples:x.samples.map((row,i)=>({...row,i:i+1})),
  result:{complete:true,sourceId:x.sourceId,analysis:x.analysis.kind,axis:{kind:timeUnit==='Hz'?'frequency':'time',unit:timeUnit},sourceCount:x.sourcePoints,pointCount:x.transmittedPoints,start:x.samples[0]?.t,end:x.samples.at(-1)?.t,
   effectiveParams:x.effectiveParams??x.params,derivedParams:x.derivedParams??{},templateHash:prov.sourceHash,
   netlistHash:prov.netlistHash,rawHash:prov.rawHash,templateVersion:prov.templateVersion,
   recordedAt:prov.recordedAt,engine:x.engine,logHash:prov.logHash,
   defaultProbes:x.defaultProbes??specFor(id)?.defaultProbes,
   meas:Object.entries(x.measurements??{}).map(([id,m])=>({...m,id,source:'ltspice-log'})),
   extrema:Object.fromEntries(Object.entries(x.statistics??{}).map(([k,v])=>[k,{min:v.min.value,minAt:v.min.t,max:v.max.value,maxAt:v.max.t}])),kind:prov.kind}});
}
export function resultBundle(x,sourceId,title){
 if(!x?.result||x.state!=='completed')return null;
 const axis=x.result.axis??x.meta?.axis??{kind:x.meta?.timeUnit==='Hz'?'frequency':'time',unit:x.meta?.timeUnit??'s'};
 const channels=x.result.channels??x.meta?.channels??[];
 return validateLtBundle({format:'external-v1',sourceId,title:String(title??x.meta?.title??sourceId).slice(0,100),origin:'LTspice 仿真 · 非实测',
  engine:String(x.result.engine??x.meta?.engine??'LTspice').slice(0,96),jobId:x.jobId,state:'completed',samples:x.samples.map((row,i)=>({...row,i:i+1})),channels,
  timeUnit:axis.unit,axis,result:x.result});
}
export function validateLtRecord(entry,circuitId){
 if(!blank(entry))throw Error('LTspice 结果记录无效');
 if(circuitId==='custom'){
  if(!blank(entry.params)||typeof entry.params.file!=='string'||!SAFE_ASC_FILE.test(entry.params.file))
   throw Error('自定义 .asc 结果记录缺少有效文件名');
  const b=validateLtBundle(entry.series);
  if(b.sourceId!=='ltspice-workspace'||b.result.effectiveParams.file!==entry.params.file)
   throw Error('自定义 .asc 结果与当前工程文件不匹配');
  return;
 }
 const p=ltParams(circuitId,entry.params);
 if(!equalParams(p,entry.params))throw Error('LTspice 记录参数不完整');
 const b=validateLtBundle(entry.series);
 const spec=specFor(circuitId);
 if(b.sourceId!==spec.id||b.channels.length!==spec.channels.length||
    b.channels.some((c,i)=>c.id!==spec.channels[i].id||c.unit!==spec.channels[i].unit)||
    Object.entries(p).some(([k,v])=>b.result.effectiveParams[k]!==v)||
    (b.timeUnit==='Hz')!==(spec.analysis.kind==='ac')||
    b.result.meas.some(q=>!Object.hasOwn(spec.measurements??{},q.id)))
  throw Error('LTspice 结果与当前案例、单位、条件或测量名不匹配');
}
export function sampleAt(samples,t){
 if(!samples?.length||!Number.isFinite(t)||t<samples[0].t||t>samples.at(-1).t)return null;
 let a=0,b=samples.length-1;
 while(a<b){const m=(a+b)>>1;if(samples[m].t<t)a=m+1;else b=m;}
 if(a===0||samples[a].t===t)return samples[a];
 const L=samples[a-1],R=samples[a],w=(t-L.t)/(R.t-L.t);
 return {t,values:Object.fromEntries(Object.keys(R.values).map(k=>[k,L.values[k]+w*(R.values[k]-L.values[k])]))};
}
export function resolveActiveProbes(n,allChannels,spec){
 const validIds=new Set(allChannels.map(c=>c.id));
 if(Array.isArray(n.probes)&&n.probes.length){
  const filtered=n.probes.filter(id=>validIds.has(id));
  if(filtered.length)return filtered;
 }
 const defs=n.ltResults?.[0]?.series?.result?.defaultProbes??spec?.defaultProbes;
 if(Array.isArray(defs)&&defs.length){
  const filtered=defs.filter(id=>validIds.has(id));
  if(filtered.length)return filtered;
 }
 return allChannels.slice(0,Math.min(4,allChannels.length)).map(c=>c.id);
}
export function ltState(n,{scene}={}){
 const id=n.circuitId,isCustom=id==='custom',spec=isCustom?null:specFor(id),meta=isCustom?null:by(id);
 const p=isCustom?(n.ascFile?{file:n.ascFile}:{}):ltParams(id,n.params);
 const entry=n.ltResults?.[0],series=entry?.series;
 const allChannels=series?.channels??spec?.channels??[];
 const activeProbes=resolveActiveProbes(n,allChannels,spec);
 const shownChannels=allChannels.filter(c=>activeProbes.includes(c.id));
 const timeUnit=series?.timeUnit??(spec?.analysis.kind==='ac'?'Hz':'s');
 const edge=series?.samples.at(-1)?.t??spec?.analysis.end??0,first=series?.samples[0]?.t??spec?.analysis.start??0;
 const t=timeUnit==='Hz'?first+Math.min(1,Math.max(0,n.time))*(edge-first):Math.min(edge,Math.max(first,n.time));
 const row=sampleAt(series?.samples,t);
 const diskHash=isCustom&&n.ascFile?getWorkspaceFileHash(n.ascFile):null;
 const fileChanged=Boolean(isCustom&&diskHash&&series?.result?.templateHash&&diskHash!==series.result.templateHash);
 const matches=Boolean(entry&&equalParams(p,entry.params)&&!fileChanged);
 const rowSignals=row?.values??Object.create(null);
 const firstChan=shownChannels[0]??allChannels[0],v=firstChan&&Number.isFinite(rowSignals[firstChan.id])?rowSignals[firstChan.id]:null;
 const status=series?(matches?(series.state==='snapshot'?'snapshot':'current'):'stale'):'missing';
 const rawRun=scene&&readRun(scene.docId,n.id);
 const run=rawRun&&{state:rawRun.state,error:rawRun.error??'',stamp:rawRun.stamp,receivedCount:rawRun.receivedCount??0};
 const pending=run&&['starting','running','receiving','stopping'].includes(run.state);
 const sourceId=isCustom?'ltspice-workspace':spec.id;
 const output=series?{...series,channels:shownChannels.length?shownChannels:allChannels,state:pending?run.state:matches?series.state:'stale',ltStatus:status,cursorTime:t}:
   pending?{format:'external-v1',sourceId,title:isCustom?(n.ascFile||'本机 .asc 工程'):spec.title,origin:'LTspice 仿真 · 非实测',engine:'LTspice',jobId:'',state:run.state,samples:[],channels:shownChannels,timeUnit}:null;
 const values=(shownChannels.length?shownChannels:allChannels).map(c=>[c.label,Number.isFinite(rowSignals[c.id])?Number(rowSignals[c.id].toPrecision(6))+' '+c.unit:'未知']);
 return {format:'circuit-state-v1',circuitId:id,ascFile:n.ascFile||'',title:isCustom?(n.ascFile||'本机 .asc 工程'):(meta?.title??spec.title),ltspiceMode:true,
   params:p,resultParams:entry?.params??null,status,fileChanged,run,mode:'LTspice 仿真 · 非实测',ltspice:sourceId,
   result:series?.result??null,series:output,previous:n.ltResults?.[1]?.series??null,
   sample:row?{t,v,values:rowSignals}:null,voltage:v,time:t,duration:edge,start:first,timeUnit,
   matchingSnapshot:matchSnapshot(id,p),channels:shownChannels,allChannels,activeProbes,values,selectedPart:n.selectedPart||''};
}
