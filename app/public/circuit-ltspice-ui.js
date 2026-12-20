import {CIRCUIT_LIST,FOUNDATION_CIRCUITS,circuitMeta} from './circuit-catalog-data.js';
import {externalSources,knownSource,readRun,listWorkspaceCircuits,fetchCircuitSchematic,watchWorkspaceCircuit} from './external-stream.js';
import {renderLtSchematic} from './circuit-schematic.js';
import {ltParams,setWorkspaceFileHash} from './lt-circuit-state.js';

export const ltEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const ltNumber=(v)=>!Number.isFinite(v)?'—':v!==0&&Math.abs(v)<1e-3||Math.abs(v)>=1e8?v.toExponential(4):String(Number(v.toPrecision(7)));
const displayQuantity=(n,unit)=>{
 if(!Number.isFinite(n))return '—';
 const abs=Math.abs(n),scales=unit==='Hz'?[[1e6,'MHz'],[1e3,'kHz']]:
  unit==='s'?[[1e-6,'µs'],[1e-3,'ms']]:unit==='A'?[[1e-6,'µA'],[1e-3,'mA']]:[];
 if(unit==='Hz'){const match=scales.find(([k])=>abs>=k);if(match)return ltNumber(n/match[0])+' '+match[1]}
 else if(abs>0){const match=scales.find(([k])=>abs<k*1000);if(match)return ltNumber(n/match[0])+' '+match[1]}
 return ltNumber(n)+(unit?' '+unit:'');
}
const words={snapshot:'已保存快照',current:'本次结果',completed:'已完成',stale:'上次结果 · 参数/电路已变',
 missing:'当前条件无结果',starting:'连接本机',running:'LTspice 求解中',receiving:'正在接收完整结果',
 stopping:'正在停止',cancelled:'已停止',failed:'运行失败',disconnected:'连接中断',offline:'本机未启用'};
const active=new Set(['starting','running','receiving','stopping']);
export const ltWord=s=>words[s]??s??'未知';
const rowsFor=(v)=>Array.isArray(v)?v.map(q=>typeof q==='object'?q:{key:q}):
  v&&typeof v==='object'?Object.entries(v).map(([key,s])=>({key,...s})):[];
function optionRows(values){
 if(!Array.isArray(values))return [];
 return values.map(e=>Array.isArray(e)?[e[0],e[1]]:e&&typeof e==='object'?[e.value,e.label??e.value]:[e,e])
}
function settingsFor(meta){return rowsFor(meta?.ltspiceSpec?.params).map(s=>({...s,key:s.key??s.id})).filter(s=>s.key)}
export function ltCondition(params,spec){
 if(params?.file)return String(params.file);
 const settings=rowsFor(spec?.params);
 return Object.entries(params??{}).map(([k,v])=>{
  const d=settings.find(x=>(x.key??x.id)===k);
  const label=optionRows(d?.choices??d?.values??d?.enum).find(([a])=>String(a)===String(v))?.[1];
  if(label!==undefined)return String(label).replace(/[(（][^)）]*[)）]$/, '').trim();
  return (d?.title??d?.label??k)+' '+displayQuantity(typeof v==='number'?v:NaN,d?.unit)+(typeof v==='number'?'':' '+String(v));
 }).join(' · ').replaceAll('— ', '');
}
const resultId=r=>r?.resultId??r?.rawHash??r?.jobId??'';
const measurementRows=r=>Array.isArray(r?.meas)?r.meas:r?.meas&&typeof r.meas==='object'?Object.entries(r.meas).map(([id,m])=>({id,...m})):[];
const analysisKind=r=>typeof r?.analysis==='object'?r.analysis.kind:r?.analysis;
const peak=(r,id)=>typeof r?.extrema?.[id]?.max==='object'?r.extrema[id].max.value:r.extrema?.[id]?.max;
const peakAt=(r,id)=>r?.extrema?.[id]?.maxAt??r?.extrema?.[id]?.max?.t;

// Live SVG cache (keyed by case+params or workspace file) and SSE file watchers
const svgCache=new Map();
const pendingSvg=new Map();
const watchers=new Map();
let workspaceListCache=null,workspaceListPromise=null;
let svgRevision=0;

function schematicKey(n,st){
 if(n.circuitId==='custom')return 'file:'+(n.ascFile||'');
 return 'case:'+n.circuitId+':'+JSON.stringify(st.params??n.params??{});
}
export function setCachedWorkspaceSchematic(file,data){
 if(!file||!data?.svg)return;
 svgCache.set('file:'+file,{svg:data.svg,sha256:data.sha256,nets:data.nets??[],parts:data.parts??[],directives:data.directives??[],defaultProbes:data.defaultProbes??[],stamp:++svgRevision});
 if(data.sha256)setWorkspaceFileHash(file,data.sha256);
}
export function clearWorkspaceListCache(){workspaceListCache=null;}

function ensureWorkspaceFiles(refresh){
 if(workspaceListCache||workspaceListPromise)return;
 workspaceListPromise=listWorkspaceCircuits().then(res=>{
  workspaceListCache=res;
  refresh?.();
 }).catch(()=>{}).finally(()=>{workspaceListPromise=null;});
}

function ensureSchematic(n,st,refresh){
 const k=schematicKey(n,st);
 if(svgCache.has(k)||pendingSvg.has(k))return;
 if(n.circuitId==='custom'&&!n.ascFile)return;
 const req=n.circuitId==='custom'?fetchCircuitSchematic({file:n.ascFile}):fetchCircuitSchematic({caseId:n.circuitId,params:st.params??n.params??{}});
 pendingSvg.set(k,req);
 req.then(res=>{
  if(res?.svg){
   svgCache.set(k,{svg:res.svg,sha256:res.sha256,nets:res.nets??[],parts:res.parts??[],directives:res.directives??[],defaultProbes:res.defaultProbes??[],stamp:++svgRevision});
   if(n.circuitId==='custom'&&n.ascFile&&res.sha256)setWorkspaceFileHash(n.ascFile,res.sha256);
   refresh?.();
  }
 }).catch(()=>{
  // Offline fallback: fetch static shipped SVG for built-in cases
  if(n.circuitId!=='custom'){
   const url=circuitMeta(n.circuitId)?.ltspiceSpec?.schematic?.url;
   if(url)fetch(url,{cache:'no-store'}).then(r=>r.ok?r.text():'').then(svg=>{
    if(svg&&svg.trim().startsWith('<svg')){
     svgCache.set(k,{svg,sha256:circuitMeta(n.circuitId)?.ltspiceSpec?.schematic?.sourceHash??'',nets:[],parts:[],directives:[],defaultProbes:[],stamp:++svgRevision});
     refresh?.();
    }
   }).catch(()=>{});
  }
 }).finally(()=>{pendingSvg.delete(k);});
}

function syncWatcher(doc,nodeId,file,refresh){
 const wk=doc+'/'+nodeId;
 const prev=watchers.get(wk);
 if(!file){
  if(prev){prev.stop();watchers.delete(wk);}
  return;
 }
 if(prev?.file===file)return;
 if(prev)prev.stop();
 const stop=watchWorkspaceCircuit(file,updated=>{
  setCachedWorkspaceSchematic(file,updated);
  refresh?.();
 });
 watchers.set(wk,{file,stop});
}

function stopWatcher(doc,nodeId){
 if(doc===undefined){for(const w of watchers.values())w.stop();watchers.clear();return;}
 const wk=doc+'/'+nodeId,w=watchers.get(wk);
 if(w){w.stop();watchers.delete(wk);}
}

function currentState(n,computed){
 return computed?.states?.[n.id]?.state??(computed?.values?.[n.id]?.ltspiceMode?computed.values[n.id]:null)??{};
}
function runtime(n,{scene,computed}){
 const isCustom=n.circuitId==='custom';
 const st=currentState(n,computed);
 const meta=isCustom?{id:'custom',title:n.ascFile||'本机 .asc 工程',ltspiceSpec:{id:'ltspice-workspace',channels:st.allChannels??[],params:{}}}:circuitMeta(n.circuitId);
 const sourceId=isCustom?'ltspice-workspace':(meta.ltspiceSpec?.id??meta.ltspice);
 const x=scene?readRun(scene.docId,n.id):null;
 const src=sourceId?knownSource(sourceId):null;
 const run=st.run??x??null;
 const status=active.has(run?.state)?run.state:run?.state==='failed'||run?.state==='disconnected'||run?.state==='cancelled'?run.state:st.status??'missing';
 const available=st.available??src?.available;
 return {st,meta,isCustom,sourceId,run,status,available,availableReason:st.availableReason??src?.availableReason??src?.note};
}
const timers=new Map();
function key(doc,node){return doc+'/'+node}
export function stopLtPlayback(doc,id){
 if(doc===undefined){for(const a of timers.values())clearInterval(a);timers.clear();stopWatcher();return;}
 const idx=key(doc,id),timer=timers.get(idx);if(timer){clearInterval(timer);timers.delete(idx)}
 stopWatcher(doc,id);
}
function controls(meta,p){
 return settingsFor(meta).filter(def=>Object.entries(def.visibleIf??{}).every(([k,v])=>p[k]===v)).map(def=>{
  const v=p?.[def.key]??def.default??def.init,options=optionRows(def.choices??def.values??def.enum);
  const label=ltEsc(def.title??def.label??def.key);
  if(options.length===2&&(def.switch||options.every(([v])=>v===0||v===1))){
   const i=String(v)===String(options[1][0])?1:0;
   return '<button class="cb-toggle'+(i?' on':'')+'" data-cb-toggle="'+ltEsc(def.key)+'" data-next="'+ltEsc(options[1-i][0])+'" type="button" aria-pressed="'+!!i+'"><span>'+label+'</span><b>'+ltEsc(String(options[i][1]).replace(/[(（][^)）]*[)）]$/, ''))+'</b></button>';
  }
  const attr=' aria-label="'+label+'" data-cb-param="'+ltEsc(def.key)+'"';
  if(def.type==='enum'&&options.length)return '<label class="cb-param"><span>'+label+'</span><select'+attr+'>'+options.map(([x,t])=>'<option value="'+ltEsc(x)+'"'+(String(x)===String(v)?' selected':'')+'>'+ltEsc(t)+'</option>').join('')+'</select></label>';
  if(typeof v==='number'){
   return '<label class="cb-param"><span>'+label+'</span><input type="number"'+attr+
    (Number.isFinite(def.min)?' min="'+def.min+'"':'')+(Number.isFinite(def.max)?' max="'+def.max+'"':'')+
    ' step="'+ltEsc(def.step??'any')+'" value="'+ltEsc(v)+'"><small>'+ltEsc(def.unit??'')+'</small></label>';
  }
  return '';
 }).join('');
}
function metricRows(st,meta){
 const result=st.result;
 if(!result)return [];
 const measures=measurementRows(result);
 if(measures.length)return measures.filter(m=>Number.isFinite(m?.value)).map(m=>[m.label??m.id,displayQuantity(m.value,m.unit),'LTspice 日志 .meas']);
 const chs=st.channels?.length?st.channels:(st.allChannels??meta.ltspiceSpec?.channels??[]);
 const pref=meta.ltspiceSpec?.focusChannel;
 const ordered=Array.isArray(chs)?[...chs].sort((a,b)=>Number(b.id===pref)-Number(a.id===pref)):[];
 return ordered.filter(c=>Number.isFinite(peak(result,c.id))).map(c=>[
  (c.label||c.id)+(analysisKind(result)==='ac'?' 幅值峰值':' 峰值'),
  displayQuantity(peak(result,c.id),c.unit),
  '完整 RAW 样本统计'+(analysisKind(result)==='ac'&&Number.isFinite(peakAt(result,c.id))?' · '+displayQuantity(peakAt(result,c.id),'Hz'):'')
 ]);
}
export function ltDetails(result){
 if(!result)return '';
 const entries=[['结果标识',resultId(result)],['引擎',result.engine],['分析',analysisKind(result)==='ac'?'交流扫频 · 复数':result.analysis?'瞬态':''],
  ['模型版本',result.templateVersion??result.templateHash],['网表 SHA-256',result.netlistHash],
  ['RAW SHA-256',result.rawHash],['时间',result.recordedAt],['完整样点',result.sourceCount],['保留样点',result.pointCount],
  ['测量依据',measurementRows(result).length?'LTspice 日志 .meas':result.extrema?'完整 RAW 样本统计':''],
  ['实际条件',Object.entries(result.effectiveParams??{}).map(([k,v])=>k+'='+v).join('，')],
  ['派生参数',Object.entries(result.derivedParams??{}).map(([k,v])=>k+'='+v).join('，')]];
 return '<dl class="lt-details-values">'+entries.filter(([,x])=>x!==undefined&&x!==null&&x!=='').map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+ltEsc(v)+'</dd></div>').join('')+'</dl>';
}
function axisInfo(st){
 const series=st.series,first=series?.samples?.[0]?.t??st.result?.start??0,last=series?.samples?.at(-1)?.t??st.result?.end??st.duration;
 const freq=series?.axis?.kind==='frequency'||series?.timeUnit==='Hz'||analysisKind(st.result)==='ac';
 return {first,last,freq,time:Number.isFinite(st.time)?Math.min(last,Math.max(first,st.time)):first,unit:freq?'Hz':'s',canPlayback:Number.isFinite(first)&&Number.isFinite(last)&&last>first};
}
function probeChipsHtml(st){
 const all=st.allChannels??[];
 if(!all.length)return '';
 const on=new Set(st.activeProbes??[]);
 return '<div class="lt-probes-bar" data-cb-probes aria-label="仿真探针选择"><span class="lt-probes-label">探针</span>'+
  all.map(c=>{
   const activeOn=on.has(c.id);
   const shortLabel=c.spice||c.label||c.id;
   return '<button type="button" class="lt-probe-chip'+(activeOn?' on':'')+'" data-cb-probe="'+ltEsc(c.id)+'" data-probe-expr="'+ltEsc(c.spice||'')+'" aria-pressed="'+activeOn+'" title="'+ltEsc((c.label||c.id)+' ('+c.unit+') · 点击切换示波器显示')+'">'+
    ltEsc(shortLabel)+'<small>'+ltEsc(c.unit)+'</small></button>';
  }).join('')+'</div>';
}
function workspaceControlsHtml(n,ic){
 const files=workspaceListCache?.files??[];
 const cur=n.ascFile||'';
 const hasCur=cur&&files.some(f=>f.file===cur);
 return '<div class="cb-controls lt-ws-controls" aria-label="受控目录 .asc 文件">'+
  '<label class="cb-param lt-ws-picker"><span>.asc 文件</span><select data-cb-asc-file aria-label="选择本机 .asc 工程">'+
  (!cur?'<option value="" selected>选择 .asc 文件…</option>':'')+
  (cur&&!hasCur?'<option value="'+ltEsc(cur)+'" selected>'+ltEsc(cur)+'</option>':'')+
  files.map(f=>'<option value="'+ltEsc(f.file)+'"'+(f.file===cur?' selected':'')+'>'+ltEsc(f.file)+'</option>').join('')+
  '</select></label>'+
  '<button class="cb-btn" type="button" data-cb-refresh-files title="刷新受控目录内的 .asc 文件清单">'+ic('RotateCcw')+'刷新</button>'+
  '<button class="cb-btn" type="button" data-cb-new-asc title="在受控工程目录中新建空白或 RC 模板 .asc">'+ic('Plus')+'新建 .asc</button>'+
  '</div>';
}
export function nativeBenchBody(n,ctx){
 const {ic,scene}=ctx,{st,meta,isCustom,sourceId,status,run,available,availableReason}=runtime(n,ctx),spec=meta.ltspiceSpec??{};
 const p=st.params??n.params??{},metrics=metricRows(st,meta),hasResult=!!st.result,hasMismatch=st.status==='stale';
 const sameCase=!st.series?.sourceId||st.series.sourceId===sourceId;
 const isPlaying=timers.has(key(scene?.docId,n.id));
 const axis=axisInfo(st),busy=active.has(status);
 const savedParams=st.resultParams??st.result?.effectiveParams;
 const savedText=ltCondition(savedParams,sameCase?spec:undefined);
 const showCurrentSnapshot=!isCustom&&st.status!=='snapshot'&&!!(st.matchingSnapshot??st.canUseSnapshot);
 const sampleText=st.result?.sourceCount?ltEsc(st.result.sourceCount)+' 原始点'+(st.result?.pointCount&&st.result.pointCount!==st.result.sourceCount?' / '+ltEsc(st.result.pointCount)+' 保留':''):'';
 const availableText=available===false?'本机 LTspice 未启用或不可用，仅可查看快照。':!sourceId?'没有受信的 LTspice 运行来源。':'';
 const canRun=Boolean(sourceId&&available===true&&!busy&&(!isCustom||n.ascFile));
 const cachedSvg=svgCache.get(schematicKey(n,st));
 const schHtml=cachedSvg?.svg
  ?'<div class="lt-asc-host lt-diagram" data-asc-hash="'+ltEsc(cachedSvg.sha256)+'">'+cachedSvg.svg+'</div>'
  :(isCustom?'<div class="lt-no-schematic"><b>'+(n.ascFile?'正在读取原理图 '+ltEsc(n.ascFile)+'…':'请选择或新建受控目录内的 .asc 文件')+'</b><span>在 LTspice 中编辑保存后将自动刷新矢量拓扑图。</span></div>':renderLtSchematic(meta,st));
 return '<section class="cb-bench cb-lt-bench" data-circuit-bench="'+ltEsc(n.circuitId)+'" data-cb-engine="ltspice">'+
  '<div class="cb-top"><select class="cb-select" data-cb-circuit aria-label="选择 LTspice 案例">'+
   '<optgroup label="经典电路与 PLC">'+CIRCUIT_LIST.filter(c=>c.ltspiceSpec||c.ltspice).map(c=>'<option value="'+ltEsc(c.id)+'"'+(c.id===n.circuitId?' selected':'')+'>'+ltEsc(c.title)+'</option>').join('')+'</optgroup>'+
   (FOUNDATION_CIRCUITS.length?'<optgroup label="第零章 · 电路基础 F01–F08">'+FOUNDATION_CIRCUITS.map(c=>'<option value="'+ltEsc(c.id)+'"'+(c.id===n.circuitId?' selected':'')+'>'+ltEsc(c.title)+'</option>').join('')+'</optgroup>':'')+
   '<option value="custom"'+(isCustom?' selected':'')+'>本机 .asc 工程（自定义 / AI）</option>'+
  '</select><button class="cb-btn cb-lt" type="button" data-cb-ltspice="'+ltEsc(sourceId)+'" '+(!canRun?'disabled ':'')+'title="'+ltEsc(availableReason??'用当前参数运行 LTspice 原理图仿真')+'">'+ic('Play')+'用 LTspice 运行</button>'+
  '<button class="cb-btn" type="button" data-cb-open-lt '+(available!==true||(isCustom&&!n.ascFile)?'disabled ':'')+'title="'+(isCustom?'在本机 LTspice 中打开当前 .asc，Ctrl+S 后自动刷新拓扑图':'复制当前条件到受控目录并用本机 LTspice 打开编辑')+'">'+ic('ExternalLink')+'在 LTspice 打开</button>'+
  (busy?'<button class="cb-btn" data-cb-stop '+(status==='stopping'?'disabled':'')+' type="button">'+ic('Square')+'停止</button>':'')+'</div>'+
  (isCustom?workspaceControlsHtml(n,ic):'<div class="cb-controls" aria-label="本次输入参数">'+controls(meta,p)+'</div>')+
  '<div class="lt-status-row"><b class="lt-state-chip" data-cb-result-status="'+ltEsc(status)+'" role="status">'+ltEsc(st.fileChanged?'电路已保存 · 请重新仿真':ltWord(status))+(status==='receiving'&&run?.receivedCount?' · '+ltEsc(run.receivedCount)+' 点':'')+'</b>'+
    (hasResult?'<span class="lt-result-condition" data-cb-result-condition>'+(hasMismatch?'上次结果 · ':'')+ltEsc(savedText||'已记录条件')+'</span>':'')+
    (showCurrentSnapshot?'<button class="cb-btn" type="button" data-cb-use-snapshot>查看匹配快照</button>':'')+
    '<button class="cb-btn" type="button" data-cb-compare '+(!hasResult||!st.previous||busy?'disabled':'')+' title="保存两组不同结果后，可把上次同屏对比">与上次比较</button></div>'+
  (st.fileChanged?'<p class="lt-note lt-dirty-banner" role="status">检测到 LTspice 原理图已保存并刷新拓扑图；当前示波器仍显示旧波形，请点「用 LTspice 运行」更新。</p>':'')+
  (run?.error||st.error||ctx.computed?.errors?.[n.id]?'<p class="lt-note lt-error" role="status">'+ltEsc(run?.error||st.error||ctx.computed?.errors?.[n.id])+'</p>':availableText?'<p class="lt-note">'+ltEsc(availableText)+'</p>':'')+
  (n.circuitId==='05'&&p.pull===0?'<p class="lt-note" data-cb-floating>'+ltEsc(p.mode==='manual'&&p.a===0&&p.b===0?'两路均释放且无上拉：逻辑高电平未定义。':'未装上拉：两路均释放的阶段不定义高电平。')+' 样点只代表该模型与条件。</p>':'')+
  '<div class="cb-sch-wrap lt-schematic-wrap" data-cb-schematic>'+schHtml+'</div>'+
  probeChipsHtml(st)+
  (metrics.length?'<div class="lt-metrics" aria-label="结果测量">'+metrics.slice(0,3).map(([label,value,basis])=>'<div data-cb-measure title="'+ltEsc(basis)+'"><span>'+ltEsc(label)+'</span><b>'+ltEsc(value)+'</b><small>'+ltEsc(basis)+'</small></div>').join('')+'</div>':'')+
  (axis.canPlayback?'<div class="cb-time-bar"><button data-cb-play class="cb-btn" aria-label="'+(isPlaying?'暂停游标':'播放采样游标')+'" title="只移动已有结果游标，不重新求解">'+ic(isPlaying?'Pause':'Play')+'</button>'+
    '<input type="range" min="0" max="1000" step="1" value="'+Math.round((axis.time-axis.first)/(axis.last-axis.first)*1000)+'" data-cb-time aria-label="'+(axis.freq?'频率游标':'时间游标')+'">'+
    '<span class="cb-clock">'+ltEsc(displayQuantity(axis.time,axis.unit))+' / '+ltEsc(displayQuantity(axis.last,axis.unit))+'</span></div>':'')+
  '<div class="cb-foot"><span>LTspice · .asc 源件仿真 · 点击节点/元件切探针</span><span>'+sampleText+'</span></div></section>';
}

function applySvgHighlights(host,n,st){
 const svg=host.querySelector('.lt-asc-svg');
 if(!svg)return;
 const all=st.allChannels??[];
 const onIds=new Set(st.activeProbes??[]);
 const activeExprs=new Set(all.filter(c=>onIds.has(c.id)&&c.spice).map(c=>c.spice.toLowerCase()));
 for(const el of svg.querySelectorAll('[data-probe]')){
  el.classList.toggle('probe-on',activeExprs.has(String(el.dataset.probe||'').toLowerCase()));
 }
 for(const el of svg.querySelectorAll('[data-part]')){
  const part=el.dataset.part||'';
  const expr=String(el.dataset.probeCurrent||'').toLowerCase();
  el.classList.toggle('active',Boolean(n.selectedPart&&n.selectedPart===part));
  el.classList.toggle('probe-on',activeExprs.has(expr));
 }
}

export function nativeBenchMount(host,n,ctx){
 const t=ctx.toolContext,doc=ctx.scene.docId,idx=key(doc,n.id),{st,meta,isCustom}=runtime(n,ctx),p=st.params??n.params??{},axis=axisInfo(st);
 const emit=(name,more={})=>{if(t.current())window.dispatchEvent(new CustomEvent('mathboard:circuit-'+name,{detail:{nodeId:n.id,...more}}))};
 ensureSchematic(n,st,t.refresh);
 if(isCustom){
  ensureWorkspaceFiles(t.refresh);
  syncWatcher(doc,n.id,n.ascFile,t.refresh);
 }else{
  syncWatcher(doc,n.id,'',t.refresh);
 }
 applySvgHighlights(host,n,st);

 const nextProbesAfterToggle=chId=>{
  const all=st.allChannels??[];
  if(!all.some(c=>c.id===chId))return null;
  const cur=new Set(st.activeProbes??[]);
  if(cur.has(chId)){
   if(cur.size<=1){t.toast?.('至少保留 1 条显示探针');return null;}
   cur.delete(chId);
  }else{
   cur.add(chId);
  }
  return all.map(c=>c.id).filter(id=>cur.has(id));
 };
 const toggleProbeById=chId=>{
  if(!t.current())return;
  const ordered=nextProbesAfterToggle(chId);
  if(ordered)t.patchObject({probes:ordered});
 };

 const findProbeByExpr=expr=>{
  const low=String(expr||'').toLowerCase();
  return (st.allChannels??[]).find(c=>String(c.spice||'').toLowerCase()===low)||null;
 };
 const toggleProbeByExpr=expr=>{
  const ch=findProbeByExpr(expr);
  if(ch){toggleProbeById(ch.id);return true;}
  return false;
 };

 const sel=host.querySelector('[data-cb-circuit]');if(sel)sel.onchange=()=>{
  if(!t.current())return;stopLtPlayback(doc,n.id);emit('select',{circuitId:sel.value});
 };
 const ascSel=host.querySelector('[data-cb-asc-file]');if(ascSel)ascSel.onchange=()=>{
  if(!t.current())return;stopLtPlayback(doc,n.id);emit('select-file',{file:ascSel.value});
 };
 const refBtn=host.querySelector('[data-cb-refresh-files]');if(refBtn)refBtn.onclick=()=>{
  clearWorkspaceListCache();ensureWorkspaceFiles(t.refresh);
 };
 const newBtn=host.querySelector('[data-cb-new-asc]');if(newBtn)newBtn.onclick=()=>{
  if(!t.current())return;
  const raw=window.prompt('在受控 circuits/ 目录中新建 .asc 原理图名称（英文、数字、-、_）：','my-rc');
  if(!raw||!raw.trim())return;
  emit('create-asc',{name:raw.trim(),template:'rc'});
 };

 for(const el of host.querySelectorAll('[data-cb-param],[data-cb-toggle]')){
  const set=()=>{
   if(!t.current())return; const k=el.dataset.cbParam??el.dataset.cbToggle;
   const d=settingsFor(meta).find(x=>x.key===k);if(!d)return;
   const val=el.dataset.next??el.value,opts=optionRows(d.choices??d.values??d.enum);
   const match=opts.find(([v])=>String(v)===val);
   const value=match?match[0]:el.type==='number'?el.valueAsNumber:val;
   if(el.type==='number'&&(!Number.isFinite(value)||!el.checkValidity())){el.reportValidity();return}
   const draft={...p,[k]:value};
   for(const def of settingsFor(meta))if(def.visibleIf&&Object.entries(def.visibleIf).some(([key,v])=>draft[key]!==v)){
    draft[def.key]=def.default??def.init;
   }
   try{
    const params=ltParams(n.circuitId,draft);
    stopLtPlayback(doc,n.id);t.patchObject({params});
   }catch(e){
    if('value'in el)el.value=String(p[k]??'');
    t.toast?.(e.message||'参数无效',true);
   }
  };
  if(el.matches('button'))el.onclick=set;else el.onchange=set;
 }
 for(const [target,cmd] of [['ltspice','ltspice'],['open-lt','open-ltspice'],['compare','compare'],['stop','stop'],['use-snapshot','use-snapshot']]){
  const el=host.querySelector('[data-cb-'+target+']');if(el)el.onclick=()=>{stopLtPlayback(doc,n.id);emit(cmd)};
 }
 for(const chip of host.querySelectorAll('[data-cb-probe]')){
  chip.onclick=ev=>{ev.stopPropagation();toggleProbeById(chip.dataset.cbProbe);};
 }
 // Clickable SVG net nodes (voltage probes) and components (3D highlight + current probes)
 const svg=host.querySelector('.lt-asc-svg');
 if(svg){
  for(const netEl of svg.querySelectorAll('[data-probe]')){
   netEl.onclick=ev=>{
    ev.stopPropagation();
    if(!toggleProbeByExpr(netEl.dataset.probe)){
     t.toast?.('测点 '+netEl.dataset.probe+' 不在当前保存结果中；请先运行 LTspice 或在 .asc 中保存该节点');
    }
   };
  }
  for(const partEl of svg.querySelectorAll('[data-part]')){
   partEl.onclick=ev=>{
    ev.stopPropagation();
    if(!t.current())return;
    const pid=partEl.dataset.part||'';
    const expr=partEl.dataset.probeCurrent||'';
    const ch=findProbeByExpr(expr);
    const patch={selectedPart:n.selectedPart===pid?'':pid};
    if(ch){
     const ordered=nextProbesAfterToggle(ch.id);
     if(ordered)patch.probes=ordered;
    }
    t.patchObject(patch);
    if(!ch&&expr)t.toast?.('已选中元件 '+pid+'（未保存电流探针 '+expr+'）');
   };
  }
 }

 const range=host.querySelector('[data-cb-time]');if(range)range.onchange=()=>{
  if(!t.current()||!axis.canPlayback)return;stopLtPlayback(doc,n.id);
  const normalized=Number(range.value)/1000;
  t.patchObject({time:axis.freq?normalized:axis.first+(axis.last-axis.first)*normalized});
 };
 const play=host.querySelector('[data-cb-play]');if(play)play.onclick=()=>{
  if(!t.current()||!axis.canPlayback)return;
  if(timers.has(idx)){stopLtPlayback(doc,n.id);t.refresh();return}
  let v=axis.time>=axis.last?axis.first:axis.time,delta=(axis.last-axis.first)/45;
  const timer=setInterval(()=>{
   if(!t.current()){stopLtPlayback(doc,n.id);return}
   v=Math.min(axis.last,v+delta);if(v>=axis.last)stopLtPlayback(doc,n.id);
   t.patchObject({time:axis.freq?(v-axis.first)/(axis.last-axis.first):v});
  },70);
  timers.set(idx,timer);t.refresh();
 };
 externalSources().then(()=>{if(!host.dataset.ltSourcesReady){host.dataset.ltSourcesReady='1';t.refresh()}}).catch(()=>{});
}
export function nativeBenchInspector(n,{computePanel,...ctx}){
 const {st,meta}=runtime(n,ctx),metrics=metricRows(st,meta);
 return computePanel()+'<section class="cb-insp lt-inspector"><b>LTspice 结果来源</b>'+
  (st.result?ltDetails(st.result)+'<ul>'+metrics.map(([label,value,basis])=>'<li>'+ltEsc(label)+' '+ltEsc(value)+' · '+ltEsc(basis)+'</li>').join('')+'</ul>':
    '<p>当前没有完整结果。不会用白板计算补齐。</p>')+
  (meta.ltspiceSpec?.description?'<p>'+ltEsc(meta.ltspiceSpec.description)+'</p>':'')+
  '<small>全部电路拓扑与波形均来自 LTspice .asc 源件。游标与探针切换均在已保存样点间读取，不自动重跑。</small></section>';
}
export function nativeBenchSignature(n,ctx={}){
 const {st,run,status,available}=runtime(n,ctx);
 const cached=svgCache.get(schematicKey(n,st));
 return [n.circuitId,n.ascFile,n.selectedPart,n.probes,st.status,st.fileChanged,st.params,status,available,run?.stamp,resultId(st.result),st.time,!!(st.matchingSnapshot??st.canUseSnapshot),timers.has(key(ctx.scene?.docId,n.id)),cached?.stamp??0,workspaceListCache?.files?.length??-1];
}
