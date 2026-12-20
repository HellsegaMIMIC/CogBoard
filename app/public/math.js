// Backward-compatible generic math UI exports; no experiment side effects.
export {renderLatex,validateMath,mathHTML} from './formula-render.js';
const navy='#162239', gray='#566478', faint='#e3eaf2', axis='#94a4b8';
const blue='#315cec', amber='#c15a06', teal='#00847a';
const clamp=(z,l,h)=>Math.max(l,Math.min(h,z));
const snap=(z,step)=>+(Math.round(z/step)*step).toFixed(6);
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
const slider=(id,label,value,min,max)=>{
  const perc=clamp((value-min)*100/(max-min),0,100);
  return `<div role="slider" tabindex="0" aria-label="${label}" title="${label}" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${value}" class="mb-track" data-math="${id}" data-${id==='k'?'fn':'rc'}="${id}" style="--progress:${perc}%"><i></i></div>`;
};
// Retain the 1.0/1.1 k-slider, but never re-parse a second copy of the curve.
export function coefficientSlider(k) {
  const max=Math.max(5,Math.abs(k));
  return '<div class="mb-line mb-controls"><b>k</b>'+slider('k','系数 k',k,-max,max)+read('k',fmt(k))+'</div>';
}

// Clip an infinite parametric line (x,y)+t·(a,b) against an axis-aligned window.
function clip(x,y,a,b,rx,ry){
  let lo=-Infinity,hi=Infinity;
  for(const [p,q,r] of [[x,a,rx],[y,b,ry]]){
    if(q===0){ if(Math.abs(p)>r) return null; continue; }
    const t=(-r-p)/q,u=(r-p)/q;
    lo=Math.max(lo,Math.min(t,u)); hi=Math.min(hi,Math.max(t,u));
  }
  if(lo>hi||!Number.isFinite(lo)||!Number.isFinite(hi)) return null;
  return [x+a*lo,y+b*lo,x+a*hi,y+b*hi];
}
function arrow(x,y,X,Y,color){
  const dx=X-x, dy=Y-y;
  const len=Math.hypot(dx,dy);
  if(len<2) return dot(X,Y,4,color);
  const tip=Math.min(11,len/2);
  const a=dx*tip/len,b=dy*tip/len;
  return line(x,y,X-a*.55,Y-b*.55,color,2.5)+
    `<path d="M${pos(X)} ${pos(Y)}l${pos(-a-b*.44)} ${pos(-b+a*.44)}l${pos(b*.88)} ${pos(-a*.88)}Z" fill="${color}"/>`;
}
function niceStep(value) {
  const d=10**Math.floor(Math.log10(value));
  return d*([1,2,5,10].find(t=>t*d>=value)??10);
}
const identity=[[1,0],[0,1]];
// Geometry only. The graph supplies the typed input, output and determinant;
// editing a view never mutates a separately bound vector or the local fallback.
export function vectorHTML(v,rows,av,det,draggable,origin) {
  const M=rows??identity;
  if (!rows) det=1;
  const ox=181, oy=116, rx=170, ry=105;
  // A fixed floor for voltage inputs makes small values easier to read
  // without normalizing away the decay over time.
  const volts=origin?.quantity==='voltage' && origin?.unit==='V';
  const scale=Math.max(volts?1.5:6, Math.abs(v[0])*ry/rx, Math.abs(av[0])*ry/rx, Math.abs(v[1]),Math.abs(av[1]));
  const unit=(ry-9)/scale;
  const X=x=>ox+x*unit,Y=y=>oy-y*unit;
  const step=niceStep(14/unit);
  let grid='',trans='',labels='';
  for(let i=-Math.floor(rx/(unit*step));i<=Math.floor(rx/(unit*step));i++){
    grid+=line(X(i*step),oy-ry,X(i*step),oy+ry);
    if(i && i%2===0 && i*unit*step<rx-17 && i*unit*step>-rx+12) labels+=text(X(i*step),oy+14,fmt(i*step),gray,'middle',10);
  }
  for(let i=-Math.floor(ry/(unit*step));i<=Math.floor(ry/(unit*step));i++){
    grid+=line(ox-rx,Y(i*step),ox+rx,Y(i*step));
    if(i && i%2===0 && i*unit*step<ry-15) labels+=text(ox-6,Y(i*step)+3,fmt(i*step),gray,'end',10);
  }
  const [[a,b],[c,d]]=M;
  const rank=!Number.isFinite(det)?null:det!==0?2:(a||b||c||d)?1:0;
  if(rows && rank===2) {
    // A family is spaced |det A|/||column|| apart; coarsen it when it would alias.
    for (const [u,w,p,q] of [[a,c,b,d],[b,d,a,c]]) {
      const s=unit*Math.abs(det)/Math.hypot(u,w);
      if(!Number.isFinite(s)||!s) continue;
      const stride=Math.max(1,niceStep(12/s)), n=Math.min(20,Math.ceil(Math.hypot(rx,ry)/(s*stride)));
      if(!Number.isFinite(stride)) continue;
      for(let i=-n;i<=n;i++){
        const t=i*stride;
        const seg=clip(t*p,t*q,u,w,rx/unit,ry/unit);
        if(seg?.every(Number.isFinite)) trans+=line(X(seg[0]),Y(seg[1]),X(seg[2]),Y(seg[3]),teal,i?1:1.6,`opacity="${i?.34:.55}"`);
      }
    }
  } else if (rank===1) {
    const seg=clip(0,0,...(a||c?[a,c]:[b,d]),rx/unit,ry/unit);
    if(seg?.every(Number.isFinite)) trans+=line(X(seg[0]),Y(seg[1]),X(seg[2]),Y(seg[3]),teal,5,'opacity=".55"');
  } else if(rank===0) trans+=dot(ox,oy,10,teal,'opacity=".35"');
  const axisLines=line(ox-rx,oy,ox+rx,oy,axis,1.2)+line(ox,oy-ry,ox,oy+ry,axis,1.2);
  const pointX=X(v[0]),pointY=Y(v[1]),endX=X(av[0]),endY=Y(av[1]);
  const provenance=volts?'A/B · V · '+origin.time.toFixed(3)+' ms':origin?'已关联向量':'本地向量';
  const state=!rows?'单位矩阵':rank===null?'行列式超出范围':rank===0?'秩 0 · 全部映到原点':rank===1?'秩 1 · 平面压成直线':'变换网格';
  const masked=Math.hypot(pointX-endX,pointY-endY)<7;
  return `<div class="mb-vector">
    <div class="mb-line mb-vector-note"><span class="mb-teal" title="${provenance} · ${state}">${provenance} · ${state}</span><span>det <i>A</i> = ${read('det',fmt(det))}</span></div>
    <svg class="mb-grid" data-plot="vector" data-ox="${ox}" data-oy="${oy}" data-unit="${unit}" data-rank="${rank}" viewBox="0 0 362 232" aria-label="${draggable?'拖动蓝色圆点设置 v':'向量与投影；请编辑来源改变 v'}">
      ${grid+trans+axisLines+labels}${text(ox+rx-2,oy-6,'x',gray,'end',12)}${text(ox+8,oy-ry+7,'y',gray,'start',12)}
      ${dot(ox,oy,2.8,navy)}${arrow(ox,oy,endX,endY,amber)}${arrow(ox,oy,pointX,pointY,blue)}
      ${masked?dot(endX,endY,9,'none',`stroke="${amber}" stroke-width="2"`):''}
      ${dot(pointX,pointY,11,blue,'opacity=".1"')}
      ${dot(pointX,pointY,6,blue,draggable?'data-math="v" data-handle="v" stroke="white" stroke-width="2" tabindex="0" aria-label="拖动原向量 v 或按方向键移动"':'stroke="white" stroke-width="2"')}
    </svg>
    <div class="mb-line mb-values"><span class="mb-blue" title="${v.join(', ')}"><b>v</b> ${read('v',pair(v))}</span><span class="mb-amber" title="${av.join(', ')}"><b>Av</b> ${read('av',pair(av))}</span></div></div>`;
}

// On either side of a domain hole, begin a new subpath. Subpixel midpoint
// checks also break steep unsampled poles (e.g. 1/(x-0.013)).
export function curveD(fn,k,Yspan) {
  let d='', last=null;
  const half=2*Math.PI, ox=179, oy=89;
  const X=x=>pos(ox+155*x/half), Y=y=>pos(oy-78*(y/Yspan));
  const visible=y=>Number.isFinite(y)&&Math.abs(y)<=Yspan;
  function traces(x,y,X,Y,n){
    const m=(x+X)/2,z=fn(m,k);
    if(!visible(z)) return false;
    for(const denominator of fn.denominators??[]) {
      const s=Math.sign(denominator(x,k));
      if(!s || Math.sign(denominator(m,k))!==s || Math.sign(denominator(X,k))!==s) return false;
    }
    if(Math.abs(z-(y+Y)/2)<Yspan/200) return true;
    return n>0 && traces(x,y,m,z,n-1)&&traces(m,z,X,Y,n-1);
  }
  for(let i=-300;i<=300;i++){
    const x=i*half/300,y=fn(x,k);
    if(!visible(y)){last=null;continue;}
    const valid=last&&traces(last.x,last.y,x,y,4);
    d+=(valid?'L':'M')+X(x)+' '+Y(y);
    last={x,y};
  }
  return d;
}
// Generic pointer controls used by the existing math view (v and k only).
export function mathStart(e,node,rows,container,api) {
  const target=e.target.closest('[data-math]');
  if(!target||node.locked) return api.cancel();
  const action=target.dataset.math;
  if(action!=='k'&&action!=='v')return api.cancel();
  const key=e.type==='keydown',scalar=action==='k',hi=Math.max(5,Math.abs(node.k));
  const find=()=>document.querySelector('.node[data-id="'+CSS.escape(node.id)+'"] [data-math="'+CSS.escape(action)+'"]');
  const commit=patch=>{api.commit(patch);if(key)find()?.focus({preventScroll:true});};
  e.preventDefault();e.stopPropagation();
  if(key){
    const dec=['ArrowLeft','ArrowDown'].includes(e.key),inc=['ArrowRight','ArrowUp'].includes(e.key);
    if(!dec&&!inc&&(!scalar||!['Home','End'].includes(e.key)))return api.cancel();
    const dir=(inc?1:-1)*(e.shiftKey?10:1);
    if(scalar) return commit({k:clamp(+(e.key==='Home'?-hi:e.key==='End'?hi:node.k+dir*.05).toFixed(6),-hi,hi)});
    const v=node.v.slice(),i=['ArrowUp','ArrowDown'].includes(e.key)?1:0;
    v[i]=clamp(+(v[i]+dir*.1).toFixed(6),-1000,1000);
    return commit({v});
  }
  const current=target.isConnected?target:find();
  if(!current)return api.cancel();
  const bar=current.getBoundingClientRect(),svg=scalar?null:current.closest('svg'),inverse=svg?.getScreenCTM()?.inverse();
  if(scalar?!bar.width:!inverse)return api.cancel();
  const point=ev=>{
    if(scalar)return {k:clamp(snap(-hi+2*hi*(ev.clientX-bar.left)/bar.width,.05),-hi,hi)};
    const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(inverse);
    const {ox,oy,unit}=svg.dataset;
    return {v:[(p.x-Number(ox))/Number(unit),(Number(oy)-p.y)/Number(unit)].map(v=>clamp(snap(v,.1),-1000,1000))};
  };
  const abort=new AbortController(),id=e.pointerId;
  const on=(type,fn)=>window.addEventListener(type,fn,{capture:true,signal:abort.signal});
  const dispose=()=>abort.abort();
  const cancel=()=>{dispose();api.cancel();};
  const moved=ev=>Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)>=1;
  on('pointermove',ev=>{
    if(ev.pointerId!==id||!moved(ev))return;
    ev.preventDefault();ev.stopImmediatePropagation();api.preview(point(ev));
  });
  on('pointerup',ev=>{
    if(ev.pointerId!==id)return;
    ev.preventDefault();ev.stopImmediatePropagation();dispose();
    if(!scalar&&!moved(ev))return api.cancel();
    commit(point(ev));
  });
  on('pointercancel',ev=>{if(ev.pointerId===id)cancel();});
  on('blur',cancel);
  on('keydown',ev=>{if(ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();cancel();}});
  if(scalar) api.preview(point(e));
  return dispose;
}
