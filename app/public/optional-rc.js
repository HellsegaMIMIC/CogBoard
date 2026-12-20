// Optional RC instrument. It can be loaded as an ordinary board object or omitted from a board.
import {rcState,bridgeCurrent,modes} from './rc-tool.js';
import {readRun} from './external-stream.js';
import {equalParams,matchSnapshot} from './lt-circuit-state.js';
import {renderLatex} from './formula-render.js';
const navy='#162239', gray='#566478', faint='#e3eaf2', axis='#94a4b8';
const blue='#315cec', amber='#c15a06', teal='#00847a';
const clamp=(z,l,h)=>Math.max(l,Math.min(h,z));
const pos=z=>+z.toFixed(3);
const fmt=(x,n=3)=>{
  if (!Number.isFinite(x)) return '未定义';
  if (x===0) return '0';
  return (Math.abs(x)>=1e6 || Math.abs(x)<0.5*10**(-n))
    ? x.toExponential(2) : String(+x.toFixed(n));
};
const pair=([a,b])=>'('+fmt(a)+', '+fmt(b)+')';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const text=(x,y,v,color=gray,anchor='middle',size=11,extra='')=>
  `<text x="${pos(x)}" y="${pos(y)}" fill="${color}" text-anchor="${anchor}" font-size="${size}" ${extra}>${esc(v)}</text>`;
const path=(d,stroke,width=1,extra='')=>`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" ${extra}/>`;
const line=(x,y,X,Y,color=faint,w=1,extra='')=>path(`M${pos(x)} ${pos(y)}L${pos(X)} ${pos(Y)}`,color,w,extra);
const dot=(x,y,r,color,extra='')=>`<circle cx="${pos(x)}" cy="${pos(y)}" r="${r}" fill="${color}" ${extra}/>`;
const read=(id,value)=>`<output data-read="${id}">${esc(value)}</output>`;
const button=(id,label,title,attrs='')=>`<button type="button" data-math="${id}" data-rc="${id}" aria-label="${title}" title="${title}" ${attrs}>${label}</button>`;
const slider=(id,label,value,min,max)=>{
  const perc=clamp((value-min)*100/(max-min),0,100);
  return `<div role="slider" tabindex="0" aria-label="${label}" title="${label}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${value}" class="mb-track" data-math="${id}" data-rc="${id}" style="--progress:${perc}%"><i></i></div>`;
};
export const presets=[[1,0],[1,1],[1,-1],[0,1]], presetNames=['单侧充电','同向等幅','反向等幅','交换两端'];
function circuit(current){
  const branch=(x,dir,color)=>`<g transform="translate(${x} 0) scale(${dir} 1)">
    <path d="M0 28H-21V54l-4 4 8 7-8 7 8 7-8 7 4 4V113H21V76M21 68V28H0M10 68H32M10 76H32M0 113V125m-10 0H10m-17 5H7m-11 5H4" stroke="${color}" stroke-width="1.9" fill="none" stroke-linejoin="round"/>
    ${dot(0,28,3.7,color)}</g>`;
  return `<svg viewBox="0 0 190 150" aria-label="两节点各有并联接地的一千欧电阻和一微法电容，节点之间串接一千欧电阻">
    ${path('M34 28H73l5 -5 7 10 7-10 7 10 7-10 7 10 5-5H156',navy,1.9)}
    ${branch(34,1,blue)+branch(156,-1,amber)}
    ${text(34,16,'A',blue,'middle',13)+text(156,16,'B',amber,'middle',13)+text(95,15,'R')}
    ${text(26,76,'R',blue)+text(164,76,'R',amber)+text(40,76,'C',blue)+text(151,76,'C',amber)}
    ${text(95,77,current===0?'I = 0':current>0?'A → B':'B → A',navy,'middle',12,'data-rc="flow"')}
    </svg>`;
}
const rcCurves=new Map();
function curveSet(initial) {
  const key=initial.join(',');
  if(rcCurves.has(key)) return rcCurves.get(key);
  let a='',b='',state='';
  for(let i=0;i<=240;i++){
    const t=5*i/240, [A,B]=rcState(initial,t), p=i?'L':'M';
    a+=p+pos(26+46*t)+' '+pos(66-55*A);
    b+=p+pos(26+46*t)+' '+pos(66-55*B);
    state+=p+pos(90+61*A)+' '+pos(75-61*B);
  }
  const result={a,b,state};
  if(rcCurves.size>=12) rcCurves.delete(rcCurves.keys().next().value);
  rcCurves.set(key,result);
  return result;
}
function voltages([a,b],time,curves){
  const x=26+46*time;
  let g='';
  for(let i=0;i<=5;i++) g+=line(26+i*46,11,26+i*46,121,i?faint:axis)+text(26+i*46,139,i);
  for(let i=-2;i<=2;i++) g+=line(26,66-27.5*i,256,66-27.5*i,i?faint:axis)+text(20,70-27.5*i,i*.5,gray,'end',10);
  return `<svg viewBox="0 0 268 150" data-plot="voltage" aria-label="A 实线与 B 虚线的电压随时间变化">
  ${g}
  ${path(curves.a,blue,2.3)+path(curves.b,amber,2.3,'stroke-dasharray="5 3"')}
  <g data-rc="cursor">${line(x,8,x,125,navy,1.1)}
  ${dot(x,66-55*a,4.7,blue,'stroke="white" stroke-width="1.3"')}
  ${dot(x,66-55*b,a===b?2.5:4.7,amber,'stroke="white" stroke-width="1.3"')}</g></svg>`;
}
function phase([a,b],[A,B],curves) {
  let grid='';
  for(let i=-2;i<=2;i++) grid+=line(90+i*30.5,14,90+i*30.5,136,i?faint:axis)+line(29,75+i*30.5,151,75+i*30.5,i?faint:axis);
  return `<svg viewBox="0 0 180 150" data-rc="phase" data-math="phase" data-ox="90" data-oy="75" data-unit="61" tabindex="0" aria-label="拖动改变初始电压，横轴 A，纵轴 B，范围负一到正一伏">
  ${grid}
  ${line(29,14,151,136,axis,1,'stroke-dasharray="4 4"')+line(29,136,151,14,axis,1,'stroke-dasharray="4 4"')}
  ${text(161,80,'A',blue)+text(89,10,'B',amber)+text(151,146,'1')+text(29,146,'−1')+text(18,18,'1')+text(18,139,'−1')}
  ${path(curves.state,teal,2.6)+line(90,75,90+61*A,75-61*B,navy,1,'stroke-dasharray="3 2"')}
  ${dot(90+61*a,75-61*b,6.5,'white',`stroke="${teal}" stroke-width="2" data-rc="initial"`)}
  ${dot(90+61*A,75-61*B,4,navy,'stroke="white" stroke-width="1.1" data-rc="point"')}</svg>`;
}
function modeSummary(initial,time){
  const [s,d]=modes(initial,time);
  return `此刻 s = ${fmt(s,4)} V，d = ${fmt(d,4)} V。`;
}
function derivation(step,initial,time){
  const [s0,d0]=modes(initial,0);
  const equations=[
    ['模型方程',''],
    ['节点电流',String.raw`A'=-2A+B,\qquad B'=A-2B`],
    ['模态分解',String.raw`s'=-s,\quad d'=-3d,\qquad s_0=${fmt(s0,4)},\quad d_0=${fmt(d0,4)}`],
    ['叠加解',String.raw`A=s+d,\quad B=s-d,\qquad s=s_0 e^{-\tau},\quad d=d_0 e^{-3\tau}`]
  ];
  const [title,tex]=equations[step];
  return `<div class="mb-steps" data-step="${step}">
    <div><b>${title}</b><p>${step===3?modeSummary(initial,time):''}</p>${tex?renderLatex(tex):''}</div>
    <div class="mb-steps-tools">${button('step',['逐步推导','下一步','下一步','收起推导'][step],'推导第 '+step+' 步，点击'+(step===3?'收起':'继续'))}
    ${step?button('previous','上一步','返回上一步'):''}</div></div>`;
}
export function rcHTML({initial,time,step,speed},playing) {
  const now=rcState(initial,time), [a,b]=now;
  const current=bridgeCurrent(now)*1e6;
  const curves=curveSet(initial);
  return `<div class="mb-rc">
    <div class="mb-line mb-presets">
      <div>${presets.map(([a,b],i)=>button('preset'+i,presetNames[i],presetNames[i]+' ('+a+', '+b+') V',
        `aria-pressed="${a===initial[0]&&b===initial[1]}"`)).join('')}</div>
      <span>R = 1 kΩ　C = 1 µF　RC = 1 ms</span>
    </div>
    <div class="mb-instruments">
      <div><b>节点电路</b>${circuit(current)}
        <span title="正方向由 A 到 B">I<sub>AB</sub> = ${read('current',fmt(current,3))} µA</span></div>
      <div><b>电压 <small>V / ms</small></b>${voltages(now,time,curves)}
        <span><strong class="mb-blue">A ${read('a',a.toFixed(5))} V</strong>　　 <strong class="mb-amber">B ${read('b',b.toFixed(5))} V</strong></span></div>
      <div><b>状态平面 <small>拖动设初态</small></b>${phase(initial,now,curves)}
        <span>初态 ${read('initial',pair(initial))} V</span></div>
    </div>
    <div class="mb-line mb-timing">
      ${button('play',playing?'暂停':'播放',playing?'暂停':'播放','aria-pressed="'+playing+'"')}
      ${button('reset','回零','时间回零')}
      ${slider('time','实验时间（毫秒）',time,0,5)}
      <span>${read('clock',time.toFixed(3))} ms</span><span title="在右栏调整播放速度">×${fmt(speed)}</span>
    </div>
    ${derivation(step,initial,time)}</div>`;
}
// Modern branch uses only the two RAW-derived LTspice channels. Keep the old
// render helpers for previously saved boards, never as a missing-data fallback.
function modernHTML(n,{computed,scene,playing=false}){
  const entry=n.ltResults?.[0],correct=equalParams(entry?.params,{a:n.initial[0],b:n.initial[1]});
  const job=scene&&readRun(scene.docId,n.id),busy=['starting','running','receiving','stopping'].includes(job?.state);
  const value=computed?.values?.[n.id],use=Array.isArray(value)&&value.length===2&&value.every(Number.isFinite);
  const st=job?.error?'运行失败 · '+job.error:busy?(job.state==='receiving'?'接收中 · 结果未收齐':'LTspice 任务进行中'):entry?(correct?'已取得完整 LTspice 结果':'参数已变 · 上次结果继续保留'):'暂无已核验快照；请显式运行 LTspice';
  const parts={a:'',b:'',state:''};
  for(const [i,r] of (entry?.series.samples??[]).entries()){
    const A=r.values.a,B=r.values.b,x=r.t*1000,p=i?'L':'M';
    if(!Number.isFinite(A)||!Number.isFinite(B))continue;
    parts.a+=p+pos(26+46*x)+' '+pos(66-55*A);
    parts.b+=p+pos(26+46*x)+' '+pos(66-55*B);
    parts.state+=p+pos(90+61*A)+' '+pos(75-61*B);
  }
  const canSnap=!correct&&Boolean(matchSnapshot('ltspice-dual-rc',{a:n.initial[0],b:n.initial[1]}));
  return `<div class="mb-rc"><div class="mb-line mb-presets">
   <div>${presets.map(([a,b],i)=>button('preset'+i,presetNames[i],presetNames[i]+' ('+a+', '+b+') V',
    `aria-pressed="${a===n.initial[0]&&b===n.initial[1]}"`)).join('')}</div><span>LTspice · 双节点 .asc · 非实测</span></div>
   <div class="mb-line"><strong>${esc(st)}</strong></div>
   <div class="mb-line">设定 A₀=${fmt(n.initial[0])} V · B₀=${fmt(n.initial[1])} V
    ${entry&&!correct?'<span>图线仍使用 A₀='+esc(entry.params.a)+' V、B₀='+esc(entry.params.b)+' V</span>':''}</div>
   <div class="mb-instruments">
    <div><b>双节点拓扑（.asc）</b><img src="/circuit-results/ltspice-dual-rc-schematic.svg" alt="双节点 RC · LTspice 原理图" style="width:100%;max-height:112px;object-fit:contain;border-radius:6px;background:#0d2036"><small>1 kΩ / 1 µF 对地；桥臂 Rlink = 1 kΩ</small></div>
    <div><b>电压（V / ms）</b>${entry?use?voltages(value,n.time,parts):`<svg viewBox="0 0 268 150" aria-label="上次 A、B 电压曲线">${path(parts.a,blue,2)+path(parts.b,amber,2,'stroke-dasharray="5 3"')}</svg>`:'<p>无采样</p>'}
    <output data-rc-output>${use?esc(voltageText(value)):'未知 · 未对当前条件输出新数值'}</output></div>
    <div><b>状态平面</b>${use?phase(n.initial,value,parts):'<p>需匹配的 A、B 样本</p>'}<small>列向量输出：[A, B]ᵀ · V</small></div>
   </div>
   <div class="mb-line mb-timing">${busy?button('lt-stop','取消本次运行','取消本次运行'):button('lt-run','用 LTspice 运行','用 LTspice 运行')}
    ${canSnap?button('lt-snap','查看匹配快照','读取已验证的 LTspice 快照'):''}
    ${button('play',playing?'暂停采样':'播放采样','播放采样',!correct?'disabled':'')}${slider('time','采样位置（毫秒）',n.time,0,5)}<span>${n.time.toFixed(3)} ms</span></div>
   <p>播放只移动采样位置。初态变化后不沿用旧值作为当前向量。倍速不改变物理时间。</p></div>`;
}

// Playback mutates only readouts and cursor geometry. Keeping the controls mounted
// means a user can reliably press Pause even as the experiment redraws at 60 Hz.
export function advanceRC(host,{initial,time,step},voltage=rcState(initial,time)){
  const body=host?.querySelector('.mb-rc');
  if(!body) return;
  host._sig=null;
  const at=key=>body.querySelector('[data-rc="'+key+'"]');
  const out=(key,val)=>{body.querySelector('[data-read="'+key+'"]').textContent=val;};
  const [a,b]=voltage, current=bridgeCurrent([a,b])*1e6;
  out('a',a.toFixed(5));out('b',b.toFixed(5));out('clock',time.toFixed(3));
  out('current',fmt(current,3));
  const flow=current===0?'I = 0':current>0?'A → B':'B → A';
  if(at('flow').textContent!==flow) at('flow').textContent=flow;
  const slider=at('time');
  slider.setAttribute('aria-valuenow',time);
  slider.style.setProperty('--progress',time*20+'%');
  const play=at('play');
  if(play.textContent!=='暂停'){
    play.textContent='暂停';play.setAttribute('aria-pressed','true');play.setAttribute('aria-label','暂停');play.title='暂停';
  }
  const [bar,A,B]=at('cursor').children, x=pos(26+46*time);
  bar.setAttribute('d',`M${x} 8L${x} 125`);
  A.setAttribute('cx',x);A.setAttribute('cy',pos(66-55*a));
  B.setAttribute('cx',x);B.setAttribute('cy',pos(66-55*b));B.setAttribute('r',a===b?2.5:4.7);
  const point=at('point'),u=pos(90+61*a),v=pos(75-61*b);
  point.setAttribute('cx',u);point.setAttribute('cy',v);
  at('initial').previousElementSibling.setAttribute('d',`M90 75L${u} ${v}`);
  if(step===3) body.querySelector('.mb-steps p').textContent=modeSummary(initial,time);
}

const gestures=new Map();
function start(e,n,api) {
  const original=e.target.closest('[data-rc][data-math]');
  if(!original||n.locked)return api.cancel();
  const action=original.dataset.rc,keyboard=e.type==='keydown';
  const find=()=>document.querySelector('.node[data-id="'+CSS.escape(n.id)+'"] [data-rc="'+CSS.escape(action)+'"][data-math]');
  const focus=()=>{if(keyboard)find()?.focus({preventScroll:true});};
  const commit=patch=>{api.commit(patch);focus();};
  e.preventDefault();e.stopPropagation();
  if(keyboard&&original.tagName==='BUTTON'&&!['Enter',' '].includes(e.key))return api.cancel();
  if(action==='lt-run'||action==='lt-stop'||action==='lt-snap'){
    api.cancel();
    const evName=action==='lt-run'?'mathboard:circuit-ltspice':action==='lt-stop'?'mathboard:circuit-stop':'mathboard:circuit-use-snapshot';
    queueMicrotask(()=>window.dispatchEvent(new CustomEvent(evName,{detail:{nodeId:n.id}})));
    return;
  }
  if(action==='play'){if(n.ltspice&&!equalParams(n.ltResults?.[0]?.params,{a:n.initial[0],b:n.initial[1]}))return api.cancel();api.play();focus();return;}
  if(action==='reset')return commit({time:0});
  if(action==='step')return commit({step:(n.step+1)%4});
  if(action==='previous')return commit({step:Math.max(0,n.step-1)});
  if(/^preset[0-3]$/.test(action))return commit({initial:[...presets[Number(action.at(-1))]],time:0});
  if(action!=='time'&&action!=='phase')return api.cancel();
  const clock=action==='time';
  if(keyboard){
    const dec=['ArrowLeft','ArrowDown'].includes(e.key),inc=['ArrowRight','ArrowUp'].includes(e.key);
    if(!dec&&!inc&&(!clock||!['Home','End'].includes(e.key)))return api.cancel();
    const dir=(inc?1:-1)*(e.shiftKey?10:1);
    if(clock)return commit({time:clamp(+(e.key==='Home'?0:e.key==='End'?5:n.time+dir*.01).toFixed(6),0,5)});
    const i=['ArrowUp','ArrowDown'].includes(e.key)?1:0,initial=n.initial.slice();
    initial[i]=clamp(+(initial[i]+dir*.05).toFixed(6),-1,1);
    return commit({initial,time:0});
  }
  const control=original.isConnected?original:find();
  if(!control)return api.cancel();
  const bar=control.getBoundingClientRect(),svg=clock?null:control.closest('svg'),inverse=svg?.getScreenCTM()?.inverse();
  if(clock?!bar.width:!inverse)return api.cancel();
  const snap=(v,s,lo,hi)=>clamp(+(Math.round(v/s)*s).toFixed(6),lo,hi);
  const point=ev=>{
    if(clock)return {time:snap(5*(ev.clientX-bar.left)/bar.width,.001,0,5)};
    const pos=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(inverse);
    const {ox,oy,unit}=svg.dataset;
    return {initial:[(pos.x-Number(ox))/Number(unit),(Number(oy)-pos.y)/Number(unit)].map(v=>snap(v,.05,-1,1)),time:0};
  };
  gestures.get(n.id)?.();
  const abort=new AbortController(),id=e.pointerId;
  const dispose=()=>{abort.abort();if(gestures.get(n.id)===dispose)gestures.delete(n.id);};
  const cancel=()=>{dispose();api.cancel();};
  gestures.set(n.id,dispose);
  const on=(type,fn)=>window.addEventListener(type,fn,{signal:abort.signal,capture:true});
  on('pointermove',ev=>{
    if(ev.pointerId!==id||Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<1)return;
    ev.preventDefault();ev.stopImmediatePropagation();api.preview(point(ev));
  });
  on('pointerup',ev=>{
    if(ev.pointerId!==id)return;
    ev.preventDefault();ev.stopImmediatePropagation();dispose();commit(point(ev));
  });
  on('pointercancel',ev=>{if(ev.pointerId===id)cancel();});
  on('blur',cancel);
  on('keydown',ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();cancel();}});
  api.preview(point(e));
  return dispose;
}
function voltageText([a,b]){
  const format=v=>!Number.isFinite(v)?'未定义':Math.abs(v)>0&&Math.abs(v)<1e-5?v.toExponential(5):String(+v.toFixed(6));
  return 'A '+format(a)+' V  ·  B '+format(b)+' V';
}
function inspector(n,{field,computePanel,computed}) {
  const [a,b]=computed?.values?.[n.id]??[NaN,NaN];
  const quick=[['vectorPlot','关联投影图'],['transpose','转置'],['multiply','v × B'],['asRight','A × v'],['dot','点积'],['outer','外积'],['add','相加'],['scale','数乘']];
  return '<div class="fields">'+field('a',n.initial[0],'A₀')+field('b',n.initial[1],'B₀')+
    field('time',n.time,'ms')+field('speed',n.speed,'倍速')+'</div>'+
    (n.ltspice?'<small>当前向量只读取 LTspice 的 A、B 两条采样；缺少匹配结果时未知。</small>':'<small>旧板 · 双节点 RC 解析结果，不是 LTspice。</small>')+
    '<div class="mb-rc-source"><b>当前电压 · 只读列向量 2 × 1</b><output data-rc-output title="顺序 A、B；完整精度参与计算">'+
    esc(voltageText([a,b]))+'</output><small>改变初态或时间可驱动所有关联视图。</small></div>'+computePanel()+
    '<div class="math-quick"><small>从此输出创建</small><div>'+quick.map(([k,t])=>'<button type="button" data-quick-math="'+k+'">'+t+'</button>').join('')+'</div></div>';
}
function inspectLive(box,n,value) {
  const out=box.querySelector('[data-rc-output]');
  if(out&&Array.isArray(value))out.textContent=voltageText(value);
  for(const [key,v] of [['time',n.time],['a',n.initial[0]],['b',n.initial[1]]]){
    const input=box.querySelector('[data-prop="'+key+'"]');
    if(input)input.value=String(v);
  }
}
function change(n,key,v) {
  if(key==='a'||key==='b'){n.initial[key==='a'?0:1]=v;n.time=0;return true;}
  if(key==='time'||key==='speed'){n[key]=v;return true;}
  return false;
}
const clock=Object.freeze({
  restart(n){if(n.time>=5)n.time=0;},
  advance(n,elapsedMs){n.time=clamp(n.time+elapsedMs*n.speed/2500,0,5);return n.time>=5;}
});
export const ui=Object.freeze({
  html:(n,ctx={})=>n.ltspice?modernHTML(n,ctx):'<small class="mb-rc-legacy">旧板 · 解析结果（非 LTspice）</small>'+rcHTML(n,ctx.playing),
  inspector,start,inspectLive,
  advance:(host,n,value)=>{if(!n.ltspice){advanceRC(host,n,value);return;}const out=host?.querySelector('[data-rc-output]');if(out&&Array.isArray(value))out.textContent=voltageText(value)},
  signature:(n,{scene})=>n.ltspice?readRun(scene.docId,n.id)?.stamp:undefined,change,clock,
  keepRunning:key=>key==='speed',
  dispose(n){if(n?.id){gestures.get(n.id)?.();return;}for(const off of [...gestures.values()])off();rcCurves.clear();}
});
