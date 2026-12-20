// Snapshot DOM in *world* coordinates, without touching the live selection or viewport.
// Our own static CSS keeps SVG markers, KaTeX, pseudo-elements and styles in sync.
// Only local KaTeX fonts are embedded, since the SVG cannot load external assets and
// a generic HTML renderer's temporary <base> is intentionally blocked by our CSP.
import {bounds,idsOf} from './core.js';
import {inkVisible,strokePath,strokeBounds,annotationBounds,annotationSvg} from './ink.js';

const embeddedFonts = new Map();
async function fontRule(rule) {
  const style=rule.style;
  const file=style.getPropertyValue('src').match(/KaTeX_[a-zA-Z0-9_-]+\.woff2/)?.[0];
  if(!file) return '';
  if(!embeddedFonts.has(file)) {
    const response=await fetch('/vendor/katex/fonts/'+file);
    if(!response.ok) throw Error('缺少公式字体，请检查本地安装后重试');
    const bytes=new Uint8Array(await response.arrayBuffer());
    let raw='';
    for(let i=0;i<bytes.length;i+=4096) raw+=String.fromCharCode(...bytes.subarray(i,i+4096));
    embeddedFonts.set(file,'@font-face{font-family:'+style.fontFamily+';font-style:'+style.fontStyle+
      ';font-weight:'+style.fontWeight+';src:url("data:font/woff2;base64,'+btoa(raw)+'") format("woff2")}');
  }
  return embeddedFonts.get(file);
}
async function sceneCSS(needFonts){
  const rules=[];
  for (const sheet of document.styleSheets) {
    if(!sheet.href) continue;
    const url=new URL(sheet.href);
    if(url.origin!==location.origin||!['/vendor/katex/katex.min.css','/style.css','/math.css','/compute-ui.css','/atg-ui.css','/atg-courses.css','/atg-integration.css','/external-ui.css','/circuit-ui.css','/tool-identity.css'].includes(url.pathname)) continue;
    for(const row of sheet.cssRules) {
      if(row.type===CSSRule.STYLE_RULE) rules.push(row.cssText);
      if(needFonts && row.type===CSSRule.FONT_FACE_RULE) rules.push(fontRule(row));
    }
  }
  return (await Promise.all(rules)).join('\n');
}

async function paint(snapshot,w,h,{scene,strokes,marks,dx,dy}){
  const svgNS='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(svgNS,'svg');
  const fo=document.createElementNS(svgNS,'foreignObject');
  const ratio=Math.min(2,8192/Math.max(w,h),Math.sqrt(25e6/(w*h)));
  if(ratio<.12) throw Error('画布跨度太大，请缩小对象间距或分组选区导出');
  const width=Math.ceil(w*ratio),height=Math.ceil(h*ratio);
  svg.setAttribute('width',width);svg.setAttribute('height',height);
  svg.setAttribute('viewBox','0 0 '+w+' '+h);
  fo.setAttribute('width',w);fo.setAttribute('height',h);
  fo.append(snapshot);svg.append(fo);
  // Rebuild from the committed vectors, never from the live view. This also
  // captures offscreen ink and excludes hover, selection and half-finished marks.
  if(strokes.length){
    const ink=document.createElementNS(svgNS,'g');
    ink.setAttribute('transform','translate('+dx+' '+dy+')');
    for(const st of strokes){
      const path=document.createElementNS(svgNS,'path');
      path.setAttribute('d',strokePath(st,scene));
      path.setAttribute('fill',st.color);path.setAttribute('opacity',st.opacity);
      ink.append(path);
    }
    if(marks.length){
      const overlay=document.createElementNS(svgNS,'g');
      overlay.setAttribute('font-family','system-ui, sans-serif');
      overlay.innerHTML=marks.map(a=>annotationSvg(scene,a)).join('');
      ink.append(overlay);
    }
    svg.append(ink);
  }
  const img=new Image();
  const doc=new XMLSerializer().serializeToString(svg);
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(doc);
  try { await img.decode(); } catch { throw Error('图像生成失败，请检查本地参考图或缩小导出范围'); }
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('无法创建图像，请减少导出范围');
  ctx.drawImage(img,0,0,width,height);
  const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!png) throw Error('PNG 编码失败，请缩小导出范围');
  return png;
}

export async function exportPng(scene,selectedOnly=false,strokeIds=[]){
  const chosen=new Set(scene.selection);
  if(selectedOnly) for (const e of scene.edges) if(chosen.has(e.id)) idsOf(e).forEach(id=>chosen.add(id));
  const nodes=scene.nodes.filter(n=>!n.hidden&&(!selectedOnly||chosen.has(n.id)));
  const selectedIds=new Set(strokeIds);
  const strokes=(scene.ink?.strokes??[]).filter(st=>inkVisible(st,scene)&&
    (!selectedOnly||selectedIds.has(st.id)||chosen.has(st.attachment?.targetId)));
  const kept=new Set(strokes.map(st=>st.id));
  const marks=(scene.ink?.annotations??[]).filter(a=>a.strokeIds.every(key=>kept.has(key)));
  if(!nodes.length&&!strokes.length) throw Error(selectedOnly?'请先选中可见对象':'画布上没有可导出的可见对象');
  const ids=new Set(nodes.map(n=>n.id));
  const edges=new Set(scene.edges.filter(e=>idsOf(e).every(id=>ids.has(id))).map(e=>e.id));
  const live=document.getElementById('world');
  const copy=live.cloneNode(true);
  // Rasterize live WebGL/2D canvases (e.g. 3D Three.js boards) into static images for SVG foreignObject export.
  const liveCanvases=[...live.querySelectorAll('canvas[data-export-canvas]')];
  const copyCanvases=[...copy.querySelectorAll('canvas[data-export-canvas]')];
  for(let i=0;i<Math.min(liveCanvases.length,copyCanvases.length);i++){
    try{
      const url=liveCanvases[i].toDataURL('image/png');
      const img=document.createElement('img');
      img.src=url;
      img.style.cssText='display:block;width:100%;height:100%;object-fit:contain';
      copyCanvases[i].replaceWith(img);
    }catch{}
  }
  delete copy.dataset.identityZoom
  copy.querySelectorAll('.cg-narrow').forEach(n=>n.classList.remove('cg-narrow'))
  copy.querySelectorAll('#ink-layer,#overlay,.pinlock,.resize,.port,[data-noexport],.hit,.katex-mathml').forEach(n=>n.remove());
  copy.querySelectorAll('.selected,.drop-target').forEach(n=>n.classList.remove('selected','drop-target'));
  copy.querySelectorAll('.node').forEach(n=>{if(!ids.has(n.dataset.id)) n.remove();});
  copy.querySelectorAll('g.edge').forEach(n=>{if(!edges.has(n.dataset.id)) n.remove();});
  const boxes=[...nodes,...strokes.map(st=>strokeBounds(st,scene)),...marks.map(a=>annotationBounds(scene,a)).filter(Boolean)];
  live.querySelectorAll('g.edge').forEach(g=>{
    if(edges.has(g.dataset.id)){
      const {x,y,width:w,height:h}=g.getBBox();
      boxes.push({x,y,w,h});
    }
  });
  const {x,y,w,h}=bounds(boxes);
  const pad=30,width=Math.ceil(w)+2*pad,height=Math.ceil(h)+2*pad;
  copy.style.cssText=`transform:none;left:${pad-x}px;top:${pad-y}px;--iz:1;will-change:auto`;
  const snapshot=document.createElement('div');
  snapshot.id='scratch';
  snapshot.style.cssText=`left:0;top:0;position:relative;width:${width}px;height:${height}px;background-color:#f9fbfd`;
  const styles=document.createElement('style');

  // The clone stays detached, so it cannot create duplicate interactive IDs or expose a second board to tools.
  await document.fonts.ready;
  styles.textContent=await sceneCSS(!!copy.querySelector('.katex'));
  snapshot.append(styles,copy);
  const png=await paint(snapshot,width,height,{scene,strokes,marks,dx:pad-x,dy:pad-y});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(png);
  a.download=(scene.title.replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').trim()||'CogBoard')+(selectedOnly?'-选区':'')+'.png';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
