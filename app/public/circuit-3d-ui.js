import {CIRCUIT_LIST,defaults} from './circuit-model.js';
import {loadThree,createBench} from './circuit-board3d.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MAX_ACTIVE_WEBGL=6;
const instances=new Map();

function disposeEntry(nodeId){
 const entry=instances.get(nodeId);
 if(!entry)return;
 entry.bench?.dispose?.();
 instances.delete(nodeId);
}
function disposeAll(){
 for(const id of [...instances.keys()])disposeEntry(id);
}

function readState(n,{computed}){
 return computed?.values?.[n.id]??{circuitId:n.circuitId||'01',params:n.ltspice===true?n.params??{}:defaults(n.circuitId||'01',n.params),time:n.time||0,selectedPart:n.selectedPart||'',sample:null,linked:false,ltspiceMode:n.ltspice===true};
}

function mapLtSampleTo3d(st){
 const v=st?.sample?.values;
 if(!v)return null;
 const id=st.circuitId,p=st.params||{},t=st.time||0;
 if(id==='01')return {t,on:v.ref<1.65,v:v.sense};
 if(id==='02')return {t,on:v.ref>1.65,v:v.sense};
 if(id==='03')return {t,on:v.key>1.65,v:v.sense};
 if(id==='04')return {t,high:v.pin>1.65,sinkOn:v.sd>0.2,sourceOn:v.ld>0.2,on:v.sd>0.2||v.ld>0.2};
 if(id==='05')return {t,a:v.ga>1.65,b:v.gb>1.65,on:v.ga>1.65||v.gb>1.65};
 if(id==='07')return {t,on:v.c<3.1,v:v.c,w:v.in};
 if(id==='08')return {t,on:v.g>1.5,v:v.g,w:v.d};
 if(id==='09')return {t,on:v.inputa>1.5,receives:v.out<2.5};
 if(id==='10')return {t,v:v.hyst,x:v.noisy>=1.65?3.3:0};
 if(id==='11'){
  const lVal=Number.isFinite(p.l)?p.l:0.01,cVal=Number.isFinite(p.c)?p.c:1e-7;
  const e0=0.5*cVal*3.3*3.3||1;
  const iL=Number.isFinite(v.i_l1)?v.i_l1:0;
  const eL=Math.min(1,0.5*lVal*iL*iL/e0);
  return {t,v:v.c,energy:[0,eL,0]};
 }
 if(id==='12'){
  const peakI=st.result?.extrema?.itest?.max||0.025;
  const norm=Number.isFinite(v.itest)&&peakI>0?Math.min(1,v.itest/peakI):0;
  return {t,deflect:norm};
 }
 if(id==='plc-do')return {t,on:v.drv>2.5,flyback:Boolean(p.flyback),spike:v.vd>30};
 if(id==='plc-di')return {t,on:v.vmcu<1.65};
 if(id==='plc-surge')return {t,on:true,tvs:Boolean(p.tvs),clamping:v.vbus>31,spike:v.vbus>36};
 return {t};
}

function bodyHtml(n,ctx){
 const st=readState(n,ctx);
 const linked=!!st.linked,native=!!st.ltspiceMode||n.ltspice===true;
 const hasBoard=st.circuitId!=='06-asc'&&st.circuitId!=='custom'&&!/^f0\d$/.test(st.circuitId);
 const entry=instances.get(n.id);
 const engaged=!!entry?.engaged;
 const showTags=n.showTags!==false;
 const probes=native&&linked&&Array.isArray(st.values)?st.values.slice(0,2).map(([k,v])=>k+' '+v).join(' · '):'';
 return '<section class="cb-3d" data-circuit-3d="'+esc(st.circuitId)+'" data-linked="'+(linked?'1':'0')+'" data-cb-3d-source="'+(native?(linked?'ltspice-linked':'static'):'legacy')+'">'+
  '<div class="cb-top cb-3d-top">'+
   (linked?'<span class="cb-chip live"><i></i>'+(native?'跟随 LTspice 采样':'跟随历史教学状态')+' · '+esc(st.circuitId==='custom'?(st.ascFile||'custom'):st.circuitId)+'</span>':
    '<select class="cb-select" data-3d-circuit aria-label="选择 3D 元件板">'+
     CIRCUIT_LIST.map(c=>'<option value="'+c.id+'"'+(c.id===st.circuitId?' selected':'')+'>'+esc(c.title)+'</option>').join('')+
    '</select>')+
   (hasBoard?'<div class="cb-3d-views">'+
    '<button type="button" class="cb-btn" data-cam="top" title="顶视">顶</button>'+
    '<button type="button" class="cb-btn" data-cam="front" title="前视">前</button>'+
    '<button type="button" class="cb-btn" data-cam="side" title="侧视">侧</button>'+
    '<button type="button" class="cb-btn" data-cam="reset" title="复位">复位</button>'+
    '<button type="button" class="cb-btn'+(showTags?' active':'')+'" data-3d-tags title="元件标牌">标牌</button>'+
    '<button type="button" class="cb-btn'+(engaged?' active':'')+'" data-3d-wheel title="开启后滚轮缩放 3D 模型而非白板">'+(engaged?'3D滚轮:开':'3D滚轮:关')+'</button>'+
   '</div>':'')+
  '</div>'+
  '<div class="cb-3d-stage"'+(hasBoard?' data-3d-slot':'')+'><div class="cb-3d-loading">'+(hasBoard?'正在初始化离线 3D 元件板…':st.circuitId==='custom'?'自定义 .asc 工程无独立 3D 元件板；请在电路卡中查看矢量原理图与探针。':'双脉冲 .asc 案例无独立 3D 元件板；请查看关联矢量原理图。')+'</div></div>'+
  '<div class="cb-3d-info" data-3d-info>'+(st.selectedPart?'选中元件：<b>'+esc(st.selectedPart)+'</b>':probes?'<span title="'+esc(probes)+'">'+(st.status==='stale'?'上次结果 · ':'')+esc(probes)+'</span>':'拖动画布旋转 3D 元件板 · Shift+拖动平移 · 点击元件查看说明')+'</div>'+
  '<div class="cb-foot"><span>Three.js 离线 3D · 示意封装，由 LTspice 探针驱动显示</span><span>'+(native?(linked?'跟随 LTspice 采样':'独立查看 · 不计算'):(linked?'历史解析状态':'旧板 · 独立浏览'))+'</span></div>'+
 '</section>';
}

function updateInfo(host,entry,pid){
 const box=host.querySelector('[data-3d-info]');
 if(!box)return;
 const info=pid&&entry?.bench?.info?.(pid);
 if(info)box.innerHTML='<b>'+esc(info.pid+' · '+info.name)+'</b> — '+esc(info.desc);
 else if(pid)box.innerHTML='选中元件：<b>'+esc(pid)+'</b>';
}

function mount(host,n,ctx){
 const st=readState(n,ctx);
 const {toolContext:tctx,scene}=ctx;
 const slot=host.querySelector('[data-3d-slot]');
 if(!slot)disposeEntry(n.id);

 const sel=host.querySelector('[data-3d-circuit]');
 if(sel)sel.onchange=e=>{
  if(!tctx.current())return;
  const nextId=e.target.value;
  tctx.patchObject({circuitId:nextId,params:n.ltspice===true?{}:defaults(nextId),time:0,selectedPart:''});
 };

 const tagBtn=host.querySelector('[data-3d-tags]');
 if(tagBtn)tagBtn.onclick=()=>{
  if(!tctx.current())return;
  tctx.patchObject({showTags:!(n.showTags!==false)});
 };

 if(!slot)return;
 let entry=instances.get(n.id);
 if(entry&&entry.docId!==scene.docId){disposeEntry(n.id);entry=null;}

 const bindControls=()=>{
  const cur=instances.get(n.id);
  if(!cur?.bench)return;
  for(const btn of host.querySelectorAll('[data-cam]')){
   btn.onclick=()=>{
    const c=btn.dataset.cam;
    cur.bench.camera(c==='reset'?'':c);
   };
  }
  const wBtn=host.querySelector('[data-3d-wheel]');
  if(wBtn)wBtn.onclick=()=>{
   cur.engaged=!cur.engaged;
   cur.bench.setEngaged(cur.engaged);
   wBtn.classList.toggle('active',cur.engaged);
   wBtn.textContent=cur.engaged?'3D滚轮:开':'3D滚轮:关';
  };
 };

 const syncBench=cur=>{
  if(!cur?.bench)return;
  const loadSig=st.circuitId+'|'+JSON.stringify(st.params||{});
  if(cur.loadSig!==loadSig){
   cur.bench.load(st.circuitId,st.params||defaults(st.circuitId));
   cur.loadSig=loadSig;
  }
  cur.bench.labels(n.showTags!==false);
  cur.bench.focus(st.selectedPart||cur.picked||'');
  // Drive 3D visual indicators strictly from real LTspice probe values when in LTspice mode.
  if(st.ltspiceMode||n.ltspice===true){
   const mapped=mapLtSampleTo3d(st);
   if(mapped)cur.bench.draw(mapped);
   else cur.bench.render();
  }else if(st.sample)cur.bench.draw(st.sample);
  else cur.bench.render();
  updateInfo(host,cur,st.selectedPart||cur.picked||'');
 };

 if(entry){
  slot.replaceChildren(entry.wrap);
  syncBench(entry);
  bindControls();
  requestAnimationFrame(()=>entry.bench?.render?.());
  return;
 }

 // Guard browser WebGL context quota: evict oldest instance if exceeding cap.
 if(instances.size>=MAX_ACTIVE_WEBGL){
  const oldest=instances.keys().next().value;
  if(oldest&&oldest!==n.id)disposeEntry(oldest);
 }

 const wrap=document.createElement('div');
 wrap.className='cb-3d-canvas-wrap';
 const canvas=document.createElement('canvas');
 canvas.className='cb-3d-canvas';
 canvas.tabIndex=0;
 const tags=document.createElement('div');
 tags.className='cb-3d-tags';
 wrap.append(canvas,tags);
 entry={docId:scene.docId,wrap,canvas,tags,bench:null,loadSig:'',engaged:false,picked:''};
 instances.set(n.id,entry);
 slot.replaceChildren(wrap);

 loadThree().then(()=>{
  if(instances.get(n.id)!==entry)return;
  const bench=createBench(canvas,tags,pid=>{
   entry.picked=pid===entry.picked?'':pid;
   bench.focus(entry.picked);
   const liveHost=wrap.closest('.mb-circuit-body');
   if(liveHost)updateInfo(liveHost,entry,entry.picked);
   if(!st.linked&&tctx.current())tctx.patchObject({selectedPart:entry.picked});
  },()=>{});
  entry.bench=bench;
  if(!bench.hasGL){
   slot.innerHTML='<div class="cb-3d-loading">当前环境未启用 WebGL，无法渲染 3D 元件板。</div>';
   return;
  }
  syncBench(entry);
  bindControls();
  requestAnimationFrame(()=>bench.render());
 }).catch(err=>{
  if(instances.get(n.id)===entry)slot.innerHTML='<div class="cb-3d-loading">3D 引擎加载失败：'+esc(err.message)+'</div>';
 });
}

function inspector(n,{computePanel}){
 return computePanel()+'<small>接入「电路模型」的状态端口查看对应工况、元件选中与已采样测点。3D 封装仅作说明；未采样的状态不作推断。</small>';
}

export const circuit3dUI={
 fullBleed:true,
 bodyClass:'mb-circuit-body',
 badge:()=>'3D板',
 html:bodyHtml,
 mount,
 inspector,
 signature:(n,ctx)=>{
  const st=readState(n,ctx);
  return [st.circuitId,st.params,st.time,st.selectedPart,st.linked,n.showTags];
 },
 dispose:disposeAll,
 release:(_docId,nodeId)=>disposeEntry(nodeId)
};
