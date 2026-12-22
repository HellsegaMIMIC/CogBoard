import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readdir,readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const dir=new URL('../public/circuit-results/',import.meta.url);
test('built-in schematic probes and labels clear all symbols and each other',async t=>{
 const files=(await readdir(dir)).filter(f=>f.endsWith('-schematic.svg')).sort();
 assert.ok(files.length>=27,'missing built-in schematics');
 const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||(existsSync(edge)?edge:undefined)});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.route('**/*',route=>route.abort());
 const conflicts=[],counts={};
 for(const file of files){
  const boxes=await page.evaluate(async xml=>{
   const svg=new DOMParser().parseFromString(xml,'image/svg+xml').documentElement;
   if(svg.localName!=='svg')throw Error('Invalid SVG');
   document.body.replaceChildren(document.importNode(svg,true));
   await document.fonts.ready;
   const root=document.querySelector('svg'),inverse=root.getScreenCTM().inverse();
   const ctx=document.createElement('canvas').getContext('2d');
   const shapes=root.querySelectorAll('.lt-net-pill,.lt-part-name,.lt-part-val,.lt-gnd,.lt-part-geo :is(line,ellipse,circle,rect,path,polyline,polygon)');
   return Array.from(shapes,e=>{
    // Native SVG bounds include arc extrema. Express transformed grounds in viewBox units.
    let b=e.getBBox();
    const m=inverse.multiply(e.getScreenCTM());
    if(e.matches('text')){
     // SVG text getBBox includes blank font ascent/descent. Measure painted glyphs.
     const css=getComputedStyle(e);
     ctx.font=css.fontWeight+' '+css.fontSize+' '+css.fontFamily;
     ctx.textAlign=css.textAnchor==='middle'?'center':css.textAnchor;
     const ink=ctx.measureText(e.textContent);
     b={x:e.x.baseVal[0].value-ink.actualBoundingBoxLeft,y:e.y.baseVal[0].value-ink.actualBoundingBoxAscent,
      width:ink.actualBoundingBoxLeft+ink.actualBoundingBoxRight,height:ink.actualBoundingBoxAscent+ink.actualBoundingBoxDescent};
    }
    const p=[0,1].flatMap(i=>[0,1].map(j=>new DOMPoint(b.x+i*b.width,b.y+j*b.height).matrixTransform(m)));
    const xs=p.map(v=>v.x),ys=p.map(v=>v.y);
    const kind=e.matches('.lt-net-pill')?'probe':e.matches('text')?'label':'body';
    const part=e.closest('.lt-part')?.querySelector('.lt-part-name')?.textContent;
    const name=part||e.closest('.lt-net')?.querySelector('text')?.textContent||'GND';
    const pad=e.matches('line,path,polyline')?parseFloat(getComputedStyle(e).strokeWidth)/2:0;
    return {kind,name,tag:e.localName,text:e.matches('text')?e.textContent:undefined,
     l:Math.min(...xs)-pad,r:Math.max(...xs)+pad,t:Math.min(...ys)-pad,b:Math.max(...ys)+pad};
   });
  },await readFile(new URL(file,dir),'utf8'));
  for(const kind of ['probe','label','body'])assert.ok(boxes.some(b=>b.kind===kind),file+' missing '+kind);
  for(const [i,a] of boxes.entries()){
   counts[a.tag]=(counts[a.tag]??0)+1;
   for(const b of boxes.slice(i+1)){
    if(a.kind==='body'&&b.kind==='body')continue;
    const x=Math.max(a.l,b.l),y=Math.max(a.t,b.t);
    const w=Math.min(a.r,b.r)-x,h=Math.min(a.b,b.b)-y;
    if(w>1e-6&&h>1e-6)conflicts.push({file,a,b,x,y,area:w*h});
   }
  }
 }
 t.diagnostic(JSON.stringify({files:files.length,counts,overlaps:conflicts.length}));
 assert.ok(counts.path>0);
 assert.equal(conflicts.length,0,JSON.stringify(conflicts,null,2));
});
