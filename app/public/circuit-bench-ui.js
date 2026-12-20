import {CIRCUIT_LIST,circuitMeta,settings,defaults,makeModel,timeStr,clamp} from './circuit-model.js';
import {renderSchematic} from './circuit-schematic.js';
import {nativeBenchBody,nativeBenchMount,nativeBenchInspector,nativeBenchSignature,stopLtPlayback} from './circuit-ltspice-ui.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const timers=new Map();

function stopPlay(nodeId){
 const h=timers.get(nodeId);
 if(h){clearInterval(h);timers.delete(nodeId);}
}
function stopAllPlay(){
 for(const id of [...timers.keys()])stopPlay(id);
}

function bodyHtml(n,ctx){
 if(n.ltspice===true)return nativeBenchBody(n,ctx);
 const {ic}=ctx;
 const id=n.circuitId||'01';
 const p=defaults(id,n.params);
 const m=makeModel(id,p);
 const t=clamp(Number(n.time)||0,0,m.duration);
 const samp=m.sample(t);
 const playing=timers.has(n.id);
 const meta=circuitMeta(id);
 const compareLabel='创建 LTspice 副本';
 const controls=(settings[id]||[]).map(def=>{
  const cur=p[def.key];
  if(def.switch){
   const on=cur===def.values[1][0];
   return '<button type="button" class="cb-toggle'+(on?' on':'')+'" data-cb-toggle="'+esc(def.key)+'" data-next="'+esc(on?def.values[0][0]:def.values[1][0])+'">'+
    '<span>'+esc(def.title)+'</span><b>'+esc(on?def.values[1][1]:def.values[0][1])+'</b></button>';
  }
  return '<label class="cb-param"><span>'+esc(def.title)+'</span><select data-cb-param="'+esc(def.key)+'">'+
   def.values.map(([val,label])=>'<option value="'+esc(val)+'"'+(String(cur)===String(val)?' selected':'')+'>'+esc(label)+'</option>').join('')+
   '</select></label>';
 }).join('');
 const meters=m.values(samp).map(([k,v])=>'<span>'+esc(k)+' <b>'+esc(v)+'</b></span>').join('');
 const pct=m.duration>0?Math.round((t/m.duration)*1000):0;
 return '<section class="cb-bench" data-circuit-bench="'+esc(id)+'">'+
  '<div class="cb-top">'+
   '<select class="cb-select" data-cb-circuit aria-label="选择电路拓扑">'+
    CIRCUIT_LIST.map(c=>'<option value="'+c.id+'"'+(c.id===id?' selected':'')+'>'+esc(c.title)+'</option>').join('')+
   '</select>'+
   '<button type="button" class="cb-btn'+(playing?' active':'')+'" data-cb-play>'+ic(playing?'Pause':'Play')+(playing?'暂停':'播放')+'</button>'+
   '<button type="button" class="cb-btn" data-cb-reset title="回到起点">'+ic('RotateCcw')+'</button>'+
   (meta.ltspice?'<button type="button" class="cb-btn cb-lt" data-cb-ltspice="'+esc(meta.ltspice)+'" title="保留这份历史记录，另外创建独立的 LTspice 案例卡">'+ic('Zap')+compareLabel+'</button>':'')+
  '</div>'+
  '<div class="cb-controls">'+controls+'</div>'+
  '<div class="cb-sch-wrap" data-cb-schematic>'+renderSchematic(id,p,{...samp,selectedPart:n.selectedPart||'',running:playing})+'</div>'+
  '<div class="cb-time-bar">'+
   '<input type="range" min="0" max="1000" step="1" value="'+pct+'" data-cb-time aria-label="时间游标">'+
   '<span class="cb-clock">'+esc(timeStr(t))+' / '+esc(timeStr(m.duration))+'</span>'+
  '</div>'+
  '<div class="cb-meters">'+meters+'</div>'+
  '<div class="cb-foot"><span>'+'历史教学模型 · '+esc(m.mode||'解析模型')+' · 非 LTspice</span>'+(n.selectedPart?'<b class="cb-picked">选中：'+esc(n.selectedPart)+'</b>':'<span>点击原理图元件可同步高亮 3D 板</span>')+'</div>'+
 '</section>';
}

function mount(host,n,context){
 if(n.ltspice===true)return nativeBenchMount(host,n,context);
 const {toolContext:ctx}=context;
 const id=n.circuitId||'01';
 const p=defaults(id,n.params);
 const m=makeModel(id,p);

 const sel=host.querySelector('[data-cb-circuit]');
 if(sel)sel.onchange=e=>{
  if(!ctx.current())return;
  stopPlay(n.id);
  const nextId=e.target.value;
  const meta=circuitMeta(nextId);
  ctx.patchObject({circuitId:nextId,name:meta.title,params:defaults(nextId),time:0,selectedPart:''});
 };

 for(const btn of host.querySelectorAll('[data-cb-toggle]')){
  btn.onclick=()=>{
   if(!ctx.current())return;
   const key=btn.dataset.cbToggle,raw=btn.dataset.next;
   const val=raw==='1'?1:raw==='0'?0:Number(raw);
   const nextParams={...p,[key]:val};
   ctx.patchObject({params:nextParams});
  };
 }

 for(const input of host.querySelectorAll('[data-cb-param]')){
  input.onchange=()=>{
   if(!ctx.current())return;
   const key=input.dataset.cbParam,def=(settings[id]||[]).find(d=>d.key===key);
   const match=def?.values.find(([v])=>String(v)===input.value);
   const val=match?match[0]:input.value;
   const nextParams={...p,[key]:val};
   ctx.patchObject({params:nextParams});
  };
 }

 const range=host.querySelector('[data-cb-time]');
 if(range){
  range.oninput=()=>{
   if(!ctx.current())return;
   stopPlay(n.id);
   const nextT=(Number(range.value)/1000)*m.duration;
   ctx.patchObject({time:nextT});
  };
 }

 const resetBtn=host.querySelector('[data-cb-reset]');
 if(resetBtn)resetBtn.onclick=()=>{
  if(!ctx.current())return;
  stopPlay(n.id);
  ctx.patchObject({time:0});
 };

 const playBtn=host.querySelector('[data-cb-play]');
 if(playBtn)playBtn.onclick=()=>{
  if(!ctx.current())return;
  if(timers.has(n.id)){stopPlay(n.id);ctx.refresh();return;}
  let curT=clamp(Number(n.time)||0,0,m.duration);
  if(curT>=m.duration*0.995)curT=0;
  const stepMs=60,steps=60;
  const h=setInterval(()=>{
   if(!ctx.current()){stopPlay(n.id);return;}
   curT+=m.duration/steps;
   if(curT>=m.duration){curT=m.duration;stopPlay(n.id);}
   ctx.patchObject({time:curT});
  },stepMs);
  timers.set(n.id,h);
  ctx.refresh();
 };

 const ltBtn=host.querySelector('[data-cb-ltspice]');
 if(ltBtn)ltBtn.onclick=()=>{
  if(!ctx.current())return;
  window.dispatchEvent(new CustomEvent('mathboard:circuit-ltspice',{detail:{nodeId:n.id}}));
 };

 for(const part of host.querySelectorAll('.sch-part[data-part]')){
  part.onclick=ev=>{
   ev.stopPropagation();
   if(!ctx.current())return;
   const pid=part.dataset.part;
   ctx.patchObject({selectedPart:n.selectedPart===pid?'':pid});
  };
 }
}

function inspector(n,context){
 if(n.ltspice===true)return nativeBenchInspector(n,context);
 const {computePanel}=context;
 const id=n.circuitId||'01',p=defaults(id,n.params),m=makeModel(id,p);
 return computePanel()+
  '<div class="cb-insp"><b>当前公式（解析模型）</b><ul>'+
  m.formula.map(f=>'<li>'+esc(f)+'</li>').join('')+'</ul>'+
  '<small>'+esc(m.initial)+'</small><br><small>'+esc(m.limit)+'</small></div>';
}

export const circuitBenchUI={
 fullBleed:true,
 bodyClass:'mb-circuit-body',
 badge:()=>'电路台',
 html:bodyHtml,
 mount,
 inspector,
 signature:(n,ctx={})=>n.ltspice===true?nativeBenchSignature(n,ctx):[n.circuitId,n.params,n.time,n.selectedPart,timers.has(n.id)],
 dispose:()=>{stopAllPlay();stopLtPlayback()},
 release:(docId,nodeId)=>{stopPlay(nodeId);stopLtPlayback(docId,nodeId)}
};
