import {knownSource,readRun,maxExternalPoints} from './external-stream.js'
const allowedUnits=/^[A-Za-zµμΩ°/%·0-9^.-]{1,16}$/u
const bounded=(s,max)=>typeof s==='string'&&s.length<=max
const sid=/^[A-Za-z][A-Za-z0-9_-]{1,65}$/
const chId=/^[A-Za-z][A-Za-z0-9_-]{0,65}$/
const seconds={s:1,ms:.001,us:1e-6,'µs':1e-6,'μs':1e-6}
const sec=(unit)=>Object.hasOwn(seconds,unit)?seconds[unit]:undefined
const ui=name=>import('./external-ui.js').then(m=>m[name])
const isLt=id=>typeof id==='string'&&id.startsWith('ltspice-')
const plain=x=>x&&Object.getPrototypeOf(x)===Object.prototype
function fail(message){throw Error(message)}
function metadata(r,points){
 if(!plain(r)||typeof r.templateHash!=='string'||!/^[a-f0-9]{64}$/i.test(r.templateHash)||
    !Number.isSafeInteger(r.pointCount)||r.pointCount!==points||!Number.isSafeInteger(r.sourceCount)||r.sourceCount<points||
    !Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start>=r.end||!plain(r.effectiveParams)||
    typeof r.recordedAt!=='string'||!Number.isFinite(Date.parse(r.recordedAt))||
    JSON.stringify(r).length>16000)fail('LTspice 结果缺少完整性记录或出处')
 return r
}
// Keep external tools usable without loading the specialist circuit catalog.
// The archive is the same bounded source envelope created following completed jobs.
export function validateArchive(b,sourceId){
 if(!plain(b)||b.format!=='external-v1'||!isLt(b.sourceId)||b.sourceId!==sourceId||
    !['snapshot','completed','frozen'].includes(b.state)||!['Hz','s'].includes(b.timeUnit)||
    b.axis?.unit!==b.timeUnit||b.axis?.kind!==(b.timeUnit==='Hz'?'frequency':'time')||
    !bounded(b.title,100)||!bounded(b.origin,180)||!bounded(b.jobId,150)||!bounded(b.engine,96)||
    !Array.isArray(b.channels)||!b.channels.length||b.channels.length>16||
    !b.channels.every(c=>plain(c)&&chId.test(c.id)&&bounded(c.label,80)&&allowedUnits.test(c.unit))||
    new Set(b.channels.map(c=>c.id)).size!==b.channels.length||
    !Array.isArray(b.samples)||b.samples.length<2||b.samples.length>maxExternalPoints)fail('LTspice 历史结果格式无效')
 const r=metadata(b.result,b.samples.length)
 let x=-1
 b.samples.forEach((s,i)=>{
  if(!plain(s)||s.i!==i+1||!Number.isFinite(s.t)||s.t<=x||s.t<0||!plain(s.values)||
     !b.channels.every(c=>Number.isFinite(s.values[c.id])))fail('LTspice 样点失序或通道不完整')
  if(b.timeUnit==='Hz'&&(!plain(s.complex)||!b.channels.every(c=>Array.isArray(s.complex[c.id])&&
     s.complex[c.id].length===2&&s.complex[c.id].every(Number.isFinite))))fail('交流样点缺少复数')
  x=s.t
 })
 if(r.start!==b.samples[0].t||r.end!==x||JSON.stringify(b).length>1800000)fail('LTspice 历史结果边界或容量无效')
}
function source(n){
 if(!bounded(n.sourceId,66)||n.sourceId&&!sid.test(n.sourceId))fail('无效的本机外部来源编号')
 if(n.params!==undefined&&(!plain(n.params)||Object.keys(n.params).length>16))fail('无效的外部来源参数')
 if(n.ltArchive!==undefined)validateArchive(n.ltArchive,n.sourceId)
}
function finitePoints(pts,dims){
 if(!Array.isArray(pts)||pts.length>maxExternalPoints)return false
 let t=-1;return pts.every(p=>{
  if(!Array.isArray(p)||p.length!==dims||!p.every(Number.isFinite)||p[0]<0||p[0]<=t)return false
  t=p[0];return true
 })
}
function cleanTrace(x){
 if(!x||!bounded(x.sourceId,66)||!bounded(x.title,100)||!bounded(x.origin,180)||!bounded(x.engine,96)||!bounded(x.jobId,150)||!bounded(x.state,40)||
    !Array.isArray(x.lines)||x.lines.length>16||!x.lines.every(l=>l&&bounded(l.id,66)&&bounded(l.label,80)&&typeof l.unit==='string'&&allowedUnits.test(l.unit)&&
    Array.isArray(l.points)&&l.points.length<=maxExternalPoints&&l.points.every(p=>Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&p[0]>=0&&Number.isFinite(p[1]))))fail('无效的曲线快照或数据量超出限制')
 // Historical releases had no explicit axis/provenance fields. Keep their
 // original time series readable. For new frequency data require its raw pairs.
 if(x.axis!==undefined&&(!plain(x.axis)||!['time','frequency','step'].includes(x.axis.kind)||x.axis.unit!==({frequency:'Hz',time:'s',step:'step'}[x.axis.kind])))fail('冻结曲线横轴格式无效')
 if(x.axis?.kind==='step'&&(!x.lines.length||x.lines.some(l=>!l.points.length||!finitePoints(l.points,2)||l.points.some(([x])=>!Number.isSafeInteger(x)))))fail('训练步曲线样点格式无效');
 if(x.result!==undefined){
  const r=metadata(x.result,x.lines[0]?.points?.length)
  if(!x.lines.length||x.lines.some(l=>!finitePoints(l.points,2)||l.points.length!==r.pointCount||l.points[0][0]!==r.start||l.points.at(-1)[0]!==r.end))fail('冻结曲线的样点数或起止点不符')
 }
 if(x.axis?.kind==='frequency'&&(!x.result||!x.lines.length||x.lines.some(l=>!finitePoints(l.complexPoints,3)||
    l.complexPoints.length!==l.points.length||l.complexPoints.some((p,i)=>p[0]!==l.points[i][0]))))fail('交流冻结快照缺少匹配的复数')
}
function plot(n){
 if(n.frozen!==undefined){
  if(!Array.isArray(n.frozen)||n.frozen.length>2)fail('最多冻结两个来源')
  for(const x of n.frozen)if(x!==null)cleanTrace(x)
 }
}
function sourcePorts(){return {inputs:[],outputs:[{id:'series',label:'外部采样序列',type:'series',readOnly:true}]}}
function plotPorts(n){return {inputs:n.frozen===undefined?[
 {id:'seriesA',label:'数据源 A',accepts:['series']},{id:'seriesB',label:'对照源 B',accepts:['series']}]:[],outputs:[]}}
function bundle(n,scene){
 if(n.ltArchive)return {...n.ltArchive,state:'frozen'}
 const x=readRun(scene.docId,n.id),meta=x?.meta??knownSource(n.sourceId),tu=meta?.timeUnit??'s'
 const state=x?.state??'offline',lt=isLt(n.sourceId),verified=state==='completed'&&x?.result
 const allChannels=meta?.channels??[]
 const defSet=Array.isArray(meta?.defaultProbes)&&meta.defaultProbes.length?new Set(meta.defaultProbes):null
 const channels=defSet?allChannels.filter(c=>defSet.has(c.id)):allChannels
 return {format:'external-v1',sourceId:n.sourceId,title:meta?.title??n.name,origin:meta?.origin??'',engine:x?.result?.engine??meta?.engine??'',
  jobId:x?.jobId??'',state,samples:!lt||verified?x?.samples??[]:[],channels:channels.length?channels:allChannels,timeUnit:tu,
  ...(lt?{axis:meta?.axis??{kind:tu==='Hz'?'frequency':'time',unit:tu==='Hz'?'Hz':'s'}}:{}),
  ...(verified?{result:x.result}:{}),...(x?.receivedCount?{receivedCount:x.receivedCount}:{})}
}
export function aggregate(value){
 if(value?.format==='indexed-v1'&&value.axis?.kind==='step'&&value.axis.unit==='step'){
  const t={sourceId:'training-step',title:String(value.title??'训练').slice(0,100),
   origin:'已保存的本机训练记录',engine:String(value.engine??'').slice(0,96),jobId:'',state:'completed',
   axis:{kind:'step',unit:'step'},lines:value.lines};
  cleanTrace(t);return t;
 }
 if(value?.format==='external-v1'){
  const {sourceId,title,origin,engine,jobId,state,samples,channels,timeUnit,cursorTime,result,ltStatus,conditionsLabel}=value
  const axis=timeUnit==='Hz'?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:'s'},coef=axis.kind==='frequency'?1:sec(timeUnit)
  const out={sourceId,title,origin,engine,jobId,state,axis,...(result!==undefined?{result}:{}),...(ltStatus?{ltStatus}:{}),...(conditionsLabel?{conditionsLabel}:{}),
    lines:channels.filter(c=>allowedUnits.test(c.unit)).map(c=>({id:c.id,label:c.label,unit:c.unit,
       points:typeof coef==='number'?samples.flatMap(row=>Number.isFinite(row.values[c.id])?[[row.t*coef,row.values[c.id]]]:[]):[],
       ...(axis.kind==='frequency'?{complexPoints:samples.flatMap(row=>{
        const p=row.complex?.[c.id];return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)?[[row.t,p[0],p[1]]]:[]
       })}:{})
  }))}
  if(typeof cursorTime==='number'&&Number.isFinite(cursorTime)&&typeof coef==='number')out.cursorTime=cursorTime*coef
  return out
 }
 // Same typed port as the existing frozen CSV waveform. Respect its units and provenance.
 if(Array.isArray(value?.samples)&&sec(value.timeUnit)&&allowedUnits.test(value.valueUnit??'')){
  return {sourceId:'csv',title:String(value.source?.name??'本机 CSV').slice(0,100),origin:value.source?.kind==='synthetic'?'合成样例 · 非实测':'本机导入的 CSV',
   engine:'CSV 快照',jobId:String(value.source?.runId??'').slice(0,150),state:'frozen',axis:{kind:'time',unit:'s'},
   lines:[{id:'csv',label:String(value.channel??'采样').slice(0,80),unit:value.valueUnit,points:value.samples.map(([t,v])=>[t*sec(value.timeUnit),v])}]}
 }
 fail('当前来源没有可供绘制的采样序列')
}
function readPlot(n,ctx){
 if(n.frozen!==undefined)return {traces:n.frozen,issues:[],frozen:true}
 const issues=[],traces=['seriesA','seriesB'].map(port=>{
  try{const data=ctx.input(port,false);return data?aggregate(data.value):null}
  catch(e){issues.push({port,message:e.message.slice(0,180)});return null}
 })
 return {traces,issues,frozen:false}
}
export const tools={
 externalSource:{validate:source,ports:sourcePorts,
  compute(n,{scene}){const value=bundle(n,scene);return {engine:value.engine||'外部来源',type:'series',readOnly:true,value}},
  loadUI:()=>ui('sourceUI'),
  instructions:'仅显式运行受信本机来源；LTspice 接收完整后提供只读 samples。档案来源不启动，刷新、切板不会自动启动。'},
 externalPlot:{validate:plot,ports:plotPorts,
  compute(n,ctx){return {type:'external-plot',readOnly:true,value:readPlot(n,ctx)}},
  loadUI:()=>ui('plotUI'),
  instructions:'呈现输入 A、B 的时间、频率或训练步采样；冻结后保留原始条件、出处和可读数数据，不再读取上游。'}
}
