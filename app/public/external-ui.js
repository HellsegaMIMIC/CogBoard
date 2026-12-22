import {externalSources,knownSource,readRun,startRun,stopRun,releaseRun,releaseAll} from './external-stream.js'
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const statusName={offline:'未启动',starting:'正在连接',running:'运行中',stopping:'正在停止',cancelled:'已停止',stopped:'已停止',completed:'已完成',receiving:'正在接收',snapshot:'基准快照',stale:'上次结果',failed:'运行失败',disconnected:'连接中断',frozen:'已冻结'}
const chip=(st,job,word)=>'<span class="ex-chip" data-external-status data-state="'+esc(st)+'" data-job-id="'+esc(job)+'"><i></i>'+esc(word??statusName[st]??st)+'</span>'
const fmt=(v,p=4)=>Math.abs(v)>1e5||v&&Math.abs(v)<1e-3?Number(v).toExponential(2):String(+Number(v).toPrecision(p))
const labels=r=>esc(r.origin||'本机来源')+' · '+esc(r.engine||'来源未连接')
let sourceRows=null,sourceError=''
const formatR=v=>v>=1e3?fmt(v/1e3)+' kΩ':fmt(v)+' Ω'
function diagram(s,compact=false){
 const t=s?.topology
 if(!t){
  if(s?.kind!=='sensor')return '<svg class="ex-schematic" viewBox="0 0 320 75" aria-label="外部来源连接示意"><rect x="18" y="17" width="85" height="39" rx="5" class="ex-signal"/><path class="ex-signal" d="M103 36H170m-10-6 10 6-10 6M170 18H292V55H170Z"/><text x="34" y="42">本机来源</text><text x="195" y="42">时间采样</text></svg>'
  return '<svg class="ex-schematic" viewBox="0 0 320 75" aria-label="温度数据源示意"><path class="ex-signal" d="M18 56H305M18 19H305" opacity=".22"/><path d="M20 51C65 48 74 39 102 28S168 25 212 30 270 34 305 33" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 22H162V34H305" fill="none" stroke="currentColor" opacity=".57" stroke-dasharray="5 5" stroke-width="2"/></svg>'
 }
 const L=t.kind==='rlc'&&t.inductanceHenries!==undefined
 const A=t.resistanceOhms===undefined?'R':formatR(t.resistanceOhms),C=t.capacitanceFarads===undefined?'C':fmt(t.capacitanceFarads*1e6)+' μF'
 return '<svg class="ex-schematic" viewBox="0 0 320 75" aria-label="'+(L?'串联 RLC 取电容两端电压示意':'RC 低通取电容两端电压示意')+'"><path class="ex-signal" d="M26 48V32H65l6-7 8 14 8-14 8 14 8-14 8 7H'+(L?'136q3-14 11 0 5-14 12 0 5-14 12 0 5-14 12 0H':'')+'243V43m-10 0h20m-20 5h20m-10 0v11m-12 0h24m-19 4h14m-11 4h8M243 32H290"/>'+
 '<circle cx="26" cy="32" r="3"/><circle cx="243" cy="32" r="3"/><circle cx="290" cy="32" r="3"/>'+
 '<text x="12" y="65">输入</text><text x="71" y="17">'+esc(A)+'</text>'+(L?'<text x="139" y="17">'+esc(fmt(t.inductanceHenries*1e3)+' mH')+'</text>':'')+
 '<text x="264" y="50">'+esc(C)+'</text><text x="266" y="20">测点</text></svg>'
}
const isLt=id=>typeof id==='string'&&id.startsWith('ltspice-')
const stateBusy=s=>['starting','running','receiving','stopping'].includes(s)
const resultLabel=r=>r?.result?.rawHash?.slice(0,12)||r?.jobId?.slice(0,10)||''
const condition=r=>r?.conditionsLabel||Object.entries(r?.result?.effectiveParams??{}).map(([k,v])=>k==='flyback'?'续流'+(v?'接入':'断开'):k+'='+v).join(' · ')
const nativeDetail=(r,slotLabel='')=>{
 const a=r?.result;if(!a)return ''
 const meas=Array.isArray(a.meas)?a.meas:a.meas&&typeof a.meas==='object'?Object.entries(a.meas).map(([id,m])=>({id,...m})):[]
 const displayed=r.lines?.map(l=>visualEnvelope(l.points).length).join(' / ')
 return '<details class="ex-provenance"><summary>'+esc(slotLabel?slotLabel+' · 测量与结果来源':'测量与结果来源')+'</summary>'+
  '<dl><div><dt>引擎</dt><dd>'+esc(r.engine??a.engine)+'</dd></div>'+
  '<div><dt>时间</dt><dd>'+esc(a.recordedAt)+'</dd></div>'+
  '<div><dt>来源</dt><dd>'+esc(r.origin||'LTspice 仿真 · 非实测')+'</dd></div>'+
  '<div><dt>版本 / RAW</dt><dd>'+esc((a.templateHash??'')+' / '+(a.rawHash??''))+'</dd></div>'+
  '<div><dt>任务或记录</dt><dd>'+esc(r.jobId||a.rawHash||'未记录')+'</dd></div>'+
  '<div><dt>样点</dt><dd>'+esc(a.sourceCount)+' 原始 · '+esc(a.pointCount)+' 保留'+(displayed?' · 各通道绘图 '+esc(displayed):'')+'</dd></div>'+
  '<div><dt>实际条件</dt><dd>'+esc(condition(r)||'见登记模板')+'</dd></div></dl>'+
  (meas.length?'<ul>'+meas.map(m=>'<li>'+esc(m.label??m.id)+'：'+esc(fmt(m.value,7))+' '+esc(m.unit)+' · LTspice 日志 .meas</li>').join('')+'</ul>':'')+'</details>'
}
const sourceBody=(n,{scene,ic})=>{
 const archive=n.ltArchive,x=archive??readRun(scene.docId,n.id),meta=archive??x?.meta??knownSource(n.sourceId),st=archive?'frozen':x?.state??'offline'
 const lt=isLt(n.sourceId),active=stateBusy(st)
 const data=lt&&!archive&&st!=='completed'?[]:x?.samples??[],last=data.at(-1),axis=meta?.axis?.unit??meta?.timeUnit??'s'
 const obsolete=['rc-live','rlc-live'].includes(n.sourceId)&&!meta&&!!sourceRows;
 const available=!!meta&&meta.available!==false
 return '<section class="ex-source" data-external-engine="'+(lt?'ltspice':'other')+'">'+
  '<div class="ex-toolbar"><div>'+chip(st,x?.jobId,archive?'历史结果 · 不运行':st==='offline'&&!available?'本机未启用':st==='running'&&meta?.updateMode==='after-complete'&&!data.length?'等待求解完成':null)+'</div>'+
  (!archive?'<button data-external-action="start" '+(!n.sourceId||!available||active?'disabled':'')+'>'+ic('Play')+(lt?'用 LTspice 运行':st==='offline'?'启动':'重新运行')+'</button>'+
   '<button data-external-action="stop" '+(!['running','receiving','starting'].includes(st)?'disabled':'')+'>'+ic('Square')+'停止</button>':'')+'</div>'+
  '<div class="ex-origin">'+(meta?labels(meta):obsolete?'历史 RC / RLC 数值源 · 不会以旧求解替代 LTspice':n.sourceId?'本机来源 · 等待核对':'请选择已登记的本机来源')+'</div>'+
  '<div class="ex-scheme">'+(lt?(meta?.circuitId&&meta.circuitId!=='custom'?'<img class="ex-schematic" src="/circuit-results/'+esc(meta.circuitId)+'-schematic.svg" alt="'+esc(meta.title)+' · LTspice .asc 原理图" style="width:100%;max-height:112px;object-fit:contain;border-radius:6px;background:#0d2036">':
   '<div class="ex-native-source" data-external-no-fake-schematic><b>受信 LTspice 来源</b><span>请打开电路卡查看对应 .asc 原理图</span>'+
   (meta?.channels?.length?'<small>测点：'+meta.channels.map(c=>esc(c.label+' / '+c.unit)).join(' · ')+'</small>':'')+'</div>'):
   '<span class="ex-scheme-label">来源示意</span>'+(meta?diagram(meta):'<div class="ex-empty-mini">未获取来源示意</div>'))+'</div>'+
  '<div class="ex-sample"><small data-external-samples data-count="'+data.length+'" data-job-id="'+esc(x?.jobId)+'">'+
   (st==='receiving'?'接收 '+esc(x?.receivedCount??0)+' 点 · 尚未校验':data.length+' 个采样点')+'</small>'+
  (last?'<b>'+esc(fmt(last.t,7))+' '+esc(axis)+'</b>':'')+'</div>'+
  (last&&meta?'<div class="ex-meters">'+meta.channels.map(c=>'<span>'+esc(c.label)+' <b>'+esc(Number.isFinite(last.values[c.id])?fmt(last.values[c.id]):'—')+' '+esc(c.unit)+'</b></span>').join('')+'</div>':'')+
  (x?.error?'<p class="ex-message" role="status">'+esc(x.error)+'</p>':meta?.availableReason||meta?.note?'<p class="ex-message">'+esc(meta.availableReason??meta.note)+'</p>':'')+
  (st==='offline'?'<small class="ex-manual">只在手动启动后运行；关闭或刷新不会续跑。</small>':'')+
  (x?.jobId||x?.result?'<span class="ex-job" data-external-job-id="'+esc(x.jobId)+'" title="'+esc(x.result?.rawHash??x.jobId)+'">记录 '+esc(resultLabel(x))+'</span>':'')+
  (archive?nativeDetail(archive):'<label class="ex-choose">本机来源<select aria-label="更换当前外部来源" data-external-source '+(active?'disabled':'')+'>'+
   (!n.sourceId?'<option value="" selected>选择来源…</option>':'')+
   (n.sourceId&&!sourceRows?.some(m=>m.id===n.sourceId)?'<option value="'+esc(n.sourceId)+'" selected>'+esc(n.name)+'</option>':'')+
   (sourceRows??[]).map(m=>'<option value="'+esc(m.id)+'" '+(n.sourceId===m.id?'selected':'')+' '+(m.available?'':'disabled')+'>'+esc(m.title)+'</option>').join('')+
   '</select></label>')+(sourceError&&!archive?'<small class="ex-message">'+esc(sourceError)+'</small>':'')+'</section>'
}
function ensureMeta(ctx){
 if(sourceRows||sourceError)return
 externalSources().then(rows=>{sourceRows=rows;ctx.refresh()}).catch(e=>{sourceError=e.message;ctx.refresh()})
}
async function sourceMount(host,n,{toolContext:ctx,scene}){
 if(n.ltArchive)return
 ensureMeta(ctx)
 const {docId}=scene
 const start=host.querySelector('[data-external-action=start]')
 if(start)start.onclick=()=>{if(ctx.current())startRun(docId,n.id,n.sourceId,ctx.refresh,n.params)}
 const stop=host.querySelector('[data-external-action=stop]')
 if(stop)stop.onclick=()=>{if(ctx.current())stopRun(docId,n.id)}
 const select=host.querySelector('[data-external-source]')
 if(select)select.onchange=e=>{
  const target=knownSource(e.target.value)
  if(!target?.available||!ctx.current())return
  releaseRun(docId,n.id);ctx.patchObject({name:target.title,sourceId:target.id,params:{}})
 }
}
const colors=[['#245ab1','#4d86c6','#306b9d','#6b4bc7'],['#ac591e','#c37b28','#815416','#97683a']]
const cursorState=new Map()
function sampleAt(pts,t,index=1){
 if(!pts.length||t<pts[0][0]||t>pts.at(-1)[0])return null
 if(t===pts[0][0])return pts[0][index]
 if(t===pts.at(-1)[0])return pts.at(-1)[index]
 let lo=0,hi=pts.length-1
 while(hi-lo>1){const mid=(lo+hi)>>1;if(pts[mid][0]<=t)lo=mid;else hi=mid}
 const p=pts[lo],q=pts[hi]
 return q[0]===p[0]?p[index]:p[index]+(q[index]-p[index])*(t-p[0])/(q[0]-p[0])
}
function phaseAt(points,f){
 const re=sampleAt(points,f,1),im=sampleAt(points,f,2)
 return re===null||im===null||!re&&!im?null:Math.atan2(im,re)*180/Math.PI
}
// Decimation is a display operation. Keep start/end and each bucket's
// extremes so a short spike stays visible. Measurements are supplied upstream.
export function visualEnvelope(points,limit=480){
 if(points.length<=limit)return points
 const lanes=Math.floor((limit-2)/2),result=[points[0]],steps=(points.length-2)/lanes
 for(let b=0;b<lanes;b++){
  const start=1+Math.floor(steps*b),end=b===lanes-1?points.length-1:1+Math.floor(steps*(b+1))
  let lo=start,hi=start
  for(let i=start+1;i<end;i++){if(points[i][1]<points[lo][1])lo=i;if(points[i][1]>points[hi][1])hi=i}
  if(lo>hi)[lo,hi]=[hi,lo]
  result.push(points[lo]);if(hi!==lo)result.push(points[hi])
 }
 result.push(points.at(-1));return result
}
function chart(traces,n,frequency=false,phase=false,indexed=false){
 const lines=traces.flatMap((r,i)=>(r?.lines??[]).map((l,j)=>({...l,
  ...(frequency&&phase?{label:l.label+' 相位',unit:'°',points:(l.complexPoints??[]).map(([f,re,im])=>[f,Math.atan2(im,re)*180/Math.PI])}:{}),
  color:indexed&&j%2?['#7046a5','#bc5a25'][i]:colors[i][j%4],slot:i,trace:r,indexed,validation:indexed&&l.id==='validation-loss'}))).filter(x=>x.points.length)
 if(!lines.length)return '<div class="ex-no-data" data-external-chart data-count="0"><b>暂无完整采样</b><span>运行已登记来源，或连接一份已保存的采样曲线。</span></div>'
 const box=Math.max(...lines.map(l=>l.points.at(-1)[0]))
 const scale=indexed?1:frequency?(box>=1e6?1e-6:box>=1e3?.001:1):box>0&&box<.0002?1e6:box>0&&box<.2?1e3:1
 const u=indexed?'步':frequency?(scale===1e-6?'MHz':scale===.001?'kHz':'Hz'):(scale===1e6?'µs':scale===1e3?'ms':'s')
 const axisName=indexed?'训练步':frequency?'频率':'时间'
 const groups=[...new Set(lines.map(l=>l.unit))]
 const cs=cursorState.get(n.id)
 const w=630,pad=54,right=13,lane=groups.length===1?(cs?.on?142:177):Math.max(80,(cs?.on?155:190)/groups.length),h=30+groups.length*(lane+22)
 const t0=Math.min(...lines.map(l=>l.points[0][0])),t1=Math.max(...lines.map(l=>l.points.at(-1)[0])),span=t1-t0||1
 const x=t=>pad+(t-t0)*(w-pad-right)/span,head=14
 const tick=(x,y,s,style='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+style+'">'+esc(s)+'</text>'
 const playhead=traces.find(r=>typeof r?.cursorTime==='number'&&Number.isFinite(r.cursorTime))?.cursorTime
 const xTicks=indexed?[...new Set([0,.25,.5,.75,1].map(t=>Math.round(t0+(t1-t0)*t)))]:[0,.25,.5,.75,1].map(t=>t0+(t1-t0)*t);
 const tA=cs?.on?(indexed?Math.round(t0+(t1-t0)*cs.a):t0+span*cs.a):null,tB=cs?.on?(indexed?Math.round(t0+(t1-t0)*cs.b):t0+span*cs.b):null
 const axis=groups.map((unit,idx)=>{
  const selected=lines.filter(l=>l.unit===unit),top=head+idx*(lane+22)
  let lo=Infinity,hi=-Infinity
  for(const l of selected)for(const [,v] of l.points){lo=Math.min(lo,v);hi=Math.max(hi,v)}
  const gap=hi-lo,padV=gap?gap*.08:Math.max(.05,Math.abs(hi)*.09)
  lo-=padV;hi+=padV
  const y=v=>top+lane-(v-lo)*lane/(hi-lo),ticks=[0,.25,.5,.75,1]
  const grid='<rect x="'+pad+'" y="'+top+'" width="'+(w-pad-right)+'" height="'+lane+'" rx="4"/>'+
   ticks.map(t=>'<path d="M'+x(t0+span*t)+' '+top+'v'+lane+'"/>').join('')+
   [0,.5,1].map(t=>'<path d="M'+pad+' '+(top+t*lane)+'h'+(w-pad-right)+'"/>'+tick(pad-7,top+t*lane+4,fmt(hi-t*(hi-lo),3),'end')).join('')
  const series=selected.map(l=>{
   const display=visualEnvelope(l.points)
   const segments=[[]]
   for(const [t,v] of display){
    const tail=segments.at(-1),prev=tail.at(-1)
    if(phase&&prev&&Math.abs(prev[1]-v)>180)segments.push([])
    segments.at(-1).push([t,v])
   }
   const strokes=segments.filter(g=>g.length>1).map(g=>'<polyline stroke="'+l.color+'" '+(l.validation?'stroke-dasharray="2 4" ':l.slot===1?'stroke-dasharray="6 3" ':'')+
    'points="'+g.map(([t,v])=>x(t).toFixed(1)+','+y(v).toFixed(1)).join(' ')+'"/>').join('')
   const [t,v]=l.points.at(-1),dot='<circle cx="'+x(t)+'" cy="'+y(v)+'" r="2.5" fill="'+l.color+'"/>'
   return '<g data-external-series="'+(l.slot===0?'a':'b')+'" data-job-id="'+esc(l.trace.jobId)+'" data-count="'+l.points.length+'" data-display-count="'+display.length+'">'+
    strokes+dot+'</g>'
  }).join('')
  let overlays=''
  if(playhead!=null&&playhead>=t0&&playhead<=t1){
   const px=x(playhead).toFixed(1)
   overlays+='<line x1="'+px+'" y1="'+top+'" x2="'+px+'" y2="'+(top+lane)+'" stroke="#0e7a6b" stroke-width="1.5" stroke-dasharray="3 3"/>'
  }
  if(tA!=null&&tB!=null){
   const xa=x(tA).toFixed(1),xb=x(tB).toFixed(1)
   overlays+='<line x1="'+xa+'" y1="'+top+'" x2="'+xa+'" y2="'+(top+lane)+'" stroke="#0e7a6b" stroke-width="1.4"/>'+
    '<line x1="'+xb+'" y1="'+top+'" x2="'+xb+'" y2="'+(top+lane)+'" stroke="#c57415" stroke-width="1.4"/>'
  }
  return '<g class="ex-grid">'+grid+tick(11,top+16,unit,'start')+'</g>'+series+overlays
 }).join('')
 let cursorHtml=''
 if(tA!=null&&tB!=null){
  const dt=tB-tA
  const perSource=[lines.find(l=>l.slot===0),lines.find(l=>l.slot===1)].filter(Boolean)
  const readouts=perSource.map(l=>{
   const pick=t=>indexed?(l.points.find(z=>z[0]===t)?.[1]??null):frequency&&phase?phaseAt(l.complexPoints??[],t):sampleAt(l.points,t)
   const yA=pick(tA),yB=pick(tB)
   return '<span class="ex-channel-read" data-cursor-source="'+(l.slot===0?'a':'b')+'">'+(l.slot===0?'源 A':'源 B')+' · '+esc(l.label)+
    '：yA=<b>'+esc(yA===null?(indexed?'未记录':'超范围'):fmt(yA,5))+'</b> yB=<b>'+esc(yB===null?(indexed?'未记录':'超范围'):fmt(yB,5))+'</b>'+
    (yA!==null&&yB!==null?' Δy=<b>'+esc(fmt(yB-yA,5))+' '+esc(l.unit)+'</b>':'')+'</span>'
  }).join('')
  cursorHtml='<div class="ex-cursor-bar" data-external-cursors>'+
   '<label>A<input type="range" min="0" max="1000" value="'+Math.round(cs.a*1000)+'" data-cursor-slider="a"></label>'+
   '<label>B<input type="range" min="0" max="1000" value="'+Math.round(cs.b*1000)+'" data-cursor-slider="b"></label>'+
   '<div class="ex-cursor-read"><span>'+(indexed?'步 A':frequency?'fA':'tA')+'=<b>'+esc(fmt(tA*scale,frequency?9:5))+' '+u+'</b></span><span>'+(indexed?'步 B':frequency?'fB':'tB')+'=<b>'+esc(fmt(tB*scale,frequency?9:5))+' '+u+'</b></span>'+
   '<span>'+(indexed?'Δ步':frequency?'Δf':'Δt')+'=<b>'+esc(fmt(dt*scale,5))+' '+u+'</b></span>'+readouts+'</div></div>'

 }
 return '<svg class="ex-chart" data-external-chart data-count="'+Math.max(...lines.map(l=>l.points.length))+'" data-axis="'+(indexed?'step':frequency?'frequency':'time')+'" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+axisName+'对照真实采样">'+axis+
  '<g class="ex-axis">'+xTicks.map(t=>tick(x(t),h-19,indexed?t:fmt(t*scale,frequency?6:3))).join('')+tick(w-right,h-4,axisName+' / '+u,'end')+'</g></svg>'+cursorHtml
}
function plotValue(n,{computed}){return computed?.values?.[n.id]??{traces:[],issues:[],frozen:false}}
function plotBody(n,ctx){
 const {traces,issues,frozen}=plotValue(n,ctx),{ic}=ctx
 const current=traces.filter(Boolean).filter(t=>t.lines.some(l=>l.points.length))
 const cs=cursorState.get(n.id)
 const frequency=traces.map(r=>r?.axis?.kind==='frequency'?r:null),
   step=traces.map(r=>r?.axis?.kind==='step'?r:null),
   time=traces.map(r=>!['frequency','step'].includes(r?.axis?.kind)?r:null)
 const hasFrequency=frequency.some(Boolean),hasTime=time.some(Boolean),hasStep=step.some(Boolean)
 const blocked=!current.length||traces.some(t=>isLt(t?.sourceId)&&(!t.result||stateBusy(t.state)))
 const legend=traces.map((r,i)=>r?'<span class="ex-legend-item" data-external-legend="'+(i===0?'a':'b')+'" data-job-id="'+esc(r.jobId)+'" data-result-id="'+esc(resultLabel(r))+'" title="'+esc(r.origin+' · '+r.engine)+'"><i class="'+(i===0?'ex-line-a':'ex-line-b')+'" style="--series-color:'+colors[i][0]+'"></i><b>'+(i===0?'A':'B')+' · '+esc(r.title)+'</b><em>'+esc(r.ltStatus==='stale'?'上次结果':r.result&&r.state==='snapshot'?'基准快照':r.state==='frozen'?'冻结':statusName[r.state]??'未连接')+'</em><small>'+
  (r.result?('LTspice 仿真 · '+esc(condition(r)||resultLabel(r))+' · '):'')+r.lines.map((c,j)=>r.axis?.kind==='step'?'<span style="color:'+(j%2?['#7046a5','#bc5a25'][i]:colors[i][j%4])+'">'+(j%2?'┈ ':'━ ')+esc(c.label)+'</span>':esc(c.label+' / '+c.unit)).join(' · ')+'</small></span>':'').join('')
 const axes=[hasTime||(!hasStep&&!hasFrequency)?chart(time,n):'',hasFrequency?chart(frequency,n,true,cs?.phase):'',hasStep?chart(step,n,false,false,true):''].filter(Boolean)
 if(frequency[0]&&axes.length>1)[axes[0],axes[1]]=[axes[1],axes[0]]
 const graph=(axes.length>1?'<p class="ex-message">'+(hasStep?'训练步、时间和频率分别绘制，不混用单位。':'时间与频率使用不同横轴，不叠加比较。')+'</p>':'')+axes.join('')
 return '<section class="ex-plot"><div class="ex-toolbar"><div><span class="ex-chip" data-external-plot-mode="'+(frozen?'frozen':'live')+'">'+(frozen?'冻结结果 · 独立副本':'跟随输入 · A / B')+'</span></div>'+
  (hasFrequency?'<button data-external-action="phase" aria-label="切换交流幅值和相位" title="切换幅值和相位" aria-pressed="'+!!cs?.phase+'">'+(cs?.phase?'相位 / °':'幅值')+'</button>':'')+
  '<button data-external-action="cursors" '+(current.length?'':'disabled')+'>'+(cs?.on?'隐藏游标':'游标 A/B')+'</button>'+
  (!frozen?'<button data-external-action="freeze" '+(blocked?'disabled':'')+'>'+ic('Camera')+'冻结副本</button>':'')+'</div>'+
  (legend?'<div class="ex-legend">'+legend+'</div>':'')+graph+
  (issues.length?'<p class="ex-message" role="status">'+issues.map(x=>esc(x.message)).join('；')+'</p>':'')+
  (current.some(t=>t.result)?'<div class="ex-plot-footer">读数基于保留样点插值；测量和极值不从绘图点计算。'+(hasFrequency?' 幅值为 |X|，相位为 atan2(虚部, 实部) 的主值；游标先插值复数。冻结结果保留实部、虚部。':'')+'</div>':'')+
  '<div class="ex-plot-footer">'+(frozen?'保留样点、条件与来源，刷新后仍可打开。':current.length>1?'A 实线，B 虚线；不同单位分轴。':hasStep?'训练、验证分别来自实际计算。游标只读已记录的步数。':'可从第二输入端接入另一来源，或接入已有 CSV。')+'</div></section>'
}
function plotMount(host,n,ctx){
 const phase=host.querySelector('[data-external-action=phase]')
 if(phase)phase.onclick=()=>{
  const cur=cursorState.get(n.id)||{on:false,a:.2,b:.65}
  cursorState.set(n.id,{...cur,phase:!cur.phase});ctx.toolContext.refresh()
 }
 const cBtn=host.querySelector('[data-external-action=cursors]')
 if(cBtn)cBtn.onclick=()=>{
  const cur=cursorState.get(n.id)||{on:false,a:.2,b:.65}
  cursorState.set(n.id,{...cur,on:!cur.on})
  ctx.toolContext.refresh()
 }
 for(const sl of host.querySelectorAll('[data-cursor-slider]')){
  sl.oninput=()=>{
   const cur=cursorState.get(n.id)||{on:true,a:.2,b:.65}
   cursorState.set(n.id,{...cur,[sl.dataset.cursorSlider]:Number(sl.value)/1000})
   ctx.toolContext.refresh()
  }
 }
 const button=host.querySelector('[data-external-action=freeze]')
 if(!button)return
 button.onclick=()=>{
  if(!ctx.toolContext.current())return
  const value=plotValue(n,ctx)
  if(value.traces.some(t=>isLt(t?.sourceId)&&(!t.result||stateBusy(t.state))))return
  const copy=structuredClone(value.traces.map(r=>r?.lines.some(l=>l.points.length)?{...r,state:'frozen'}:null))
  ctx.toolContext.copyObject({name:'冻结 · '+n.name.slice(0,85),frozen:copy})
 }
}
function inspect(n,ctx){
 if(n.ltArchive)return ctx.computePanel()+'<small>历史归档来源只读；不会自动连接外部程序。</small>'+nativeDetail(n.ltArchive)
 const traces=n.type==='externalPlot'?plotValue(n,ctx).traces:[]
 const panels=traces.map((t,i)=>t?.result?nativeDetail(t,i===0?'A':'B'):'').join('')
 return ctx.computePanel()+(n.frozen!==undefined?'<small>冻结采样与来源只读；不会自动连接外部程序。</small>':'')+panels
}
export const sourceUI={fullBleed:true,bodyClass:'mb-external-body',badge:()=> '来源',html:sourceBody,mount:sourceMount,
 inspector:inspect,signature:(n,{scene})=>[readRun(scene.docId,n.id)?.stamp,sourceRows?.length??0,sourceError],dispose:releaseAll,release:releaseRun}
export const plotUI={fullBleed:true,bodyClass:'mb-external-body',badge:n=>n.frozen===undefined?'对照':'冻结',html:plotBody,mount:plotMount,inspector:inspect,
 signature:n=>[cursorState.get(n.id)?.on,cursorState.get(n.id)?.a,cursorState.get(n.id)?.b,cursorState.get(n.id)?.phase],release:(_d,id)=>cursorState.delete(id)}
