// Universal LTspice .asc + .asy -> interactive SVG renderer and .plt/.asc parser.
// Reads canonical or controlled workspace .asc files and resolves .asy symbols
// from local LTspice installation or built-in offline vector fallbacks.
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,normalize,resolve,sep} from 'node:path';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sha=b=>createHash('sha256').update(b).digest('hex');

const FALLBACK_ASY=Object.freeze({
 res:`LINE Normal 16 88 16 96
LINE Normal 0 80 16 88
LINE Normal 32 64 0 80
LINE Normal 0 48 32 64
LINE Normal 32 32 0 48
LINE Normal 16 16 16 24
LINE Normal 16 24 32 32
WINDOW 0 36 40 Left 2
WINDOW 3 36 76 Left 2
PIN 16 16 NONE 0
PIN 16 96 NONE 0`,
 cap:`LINE Normal 16 36 16 64
LINE Normal 16 28 16 0
LINE Normal 0 28 32 28
LINE Normal 0 36 32 36
WINDOW 0 24 8 Left 2
WINDOW 3 24 56 Left 2
PIN 16 0 NONE 0
PIN 16 64 NONE 0`,
 polcap:`LINE Normal 16 36 16 64
LINE Normal 16 28 16 0
LINE Normal 0 28 32 28
LINE Normal 0 36 32 36
LINE Normal 4 12 12 12
LINE Normal 8 8 8 16
WINDOW 0 24 8 Left 2
WINDOW 3 24 56 Left 2
PIN 16 0 NONE 0
PIN 16 64 NONE 0`,
 ind:`ARC Normal 0 40 32 72 4 68 4 44
ARC Normal 0 64 32 96 16 96 4 68
ARC Normal 0 16 32 48 4 44 16 16
WINDOW 0 36 40 Left 2
WINDOW 3 36 80 Left 2
PIN 16 16 NONE 0
PIN 16 96 NONE 0`,
 voltage:`LINE Normal -8 36 8 36
LINE Normal -8 76 8 76
LINE Normal 0 28 0 44
LINE Normal 0 96 0 88
LINE Normal 0 16 0 24
CIRCLE Normal -32 24 32 88
WINDOW 0 24 16 Left 2
WINDOW 3 24 96 Left 2
PIN 0 16 NONE 0
PIN 0 96 NONE 0`,
 bv:`LINE Normal -8 36 8 36
LINE Normal -8 76 8 76
LINE Normal 0 28 0 44
LINE Normal 0 96 0 88
LINE Normal 0 16 0 24
CIRCLE Normal -32 24 32 88
WINDOW 0 24 16 Left 2
WINDOW 3 24 96 Left 2
PIN 0 16 NONE 0
PIN 0 96 NONE 0`,
 current:`LINE Normal 0 56 4 44
LINE Normal 0 56 -4 44
LINE Normal -4 44 4 44
LINE Normal 0 24 0 44
LINE Normal 0 80 0 72
LINE Normal 0 0 0 8
CIRCLE Normal -32 8 32 72
WINDOW 0 24 0 Left 2
WINDOW 3 24 80 Left 2
PIN 0 0 NONE 0
PIN 0 80 NONE 0`,
 bi:`LINE Normal 0 56 4 44
LINE Normal 0 56 -4 44
LINE Normal -4 44 4 44
LINE Normal 0 24 0 44
LINE Normal 0 80 0 72
LINE Normal 0 0 0 8
CIRCLE Normal -32 8 32 72
WINDOW 0 24 0 Left 2
WINDOW 3 24 80 Left 2
PIN 0 0 NONE 0
PIN 0 80 NONE 0`,
 sw:`LINE Normal -48 32 -32 32
LINE Normal -32 32 -24 36
LINE Normal -48 80 -32 80
LINE Normal -32 80 -24 76
LINE Normal 0 96 0 72
LINE Normal 0 16 0 36
LINE Normal 0 36 20 60
LINE Normal -48 72 -40 72
LINE Normal -44 76 -44 68
LINE Normal -48 40 -40 40
CIRCLE Normal -32 24 32 88
CIRCLE Normal -4 76 4 68
CIRCLE Normal 16 56 24 64
WINDOW 0 24 16 Left 2
WINDOW 3 24 96 Left 2
PIN 0 16 NONE 0
PIN 0 96 NONE 0
PIN -48 80 NONE 0
PIN -48 32 NONE 0`,
 diode:`LINE Normal 0 44 32 44
LINE Normal 0 20 32 20
LINE Normal 32 20 16 44
LINE Normal 0 20 16 44
LINE Normal 16 0 16 20
LINE Normal 16 44 16 64
WINDOW 0 24 0 Left 2
WINDOW 3 24 64 Left 2
PIN 16 0 NONE 0
PIN 16 64 NONE 0`,
 led:`LINE Normal 0 44 32 44
LINE Normal 0 20 32 20
LINE Normal 32 20 16 44
LINE Normal 0 20 16 44
LINE Normal 16 0 16 20
LINE Normal 16 44 16 64
LINE Normal 40 24 56 12
LINE Normal 44 38 60 26
WINDOW 0 24 0 Left 2
WINDOW 3 24 64 Left 2
PIN 16 0 NONE 0
PIN 16 64 NONE 0`,
 zener:`LINE Normal 0 44 -4 48
LINE Normal 32 44 36 40
LINE Normal 0 44 32 44
LINE Normal 0 20 32 20
LINE Normal 32 20 16 44
LINE Normal 0 20 16 44
LINE Normal 16 0 16 20
LINE Normal 16 44 16 64
WINDOW 0 24 0 Left 2
WINDOW 3 24 64 Left 2
PIN 16 0 NONE 0
PIN 16 64 NONE 0`,
 schottky:`LINE Normal 0 36 4 36
LINE Normal 0 44 0 36
LINE Normal 0 44 32 44
LINE Normal 32 44 32 52
LINE Normal 32 52 28 52
LINE Normal 0 20 32 20
LINE Normal 32 20 16 44
LINE Normal 0 20 16 44
LINE Normal 16 0 16 20
LINE Normal 16 44 16 64
WINDOW 0 24 0 Left 2
WINDOW 3 24 64 Left 2
PIN 16 0 NONE 0
PIN 16 64 NONE 0`,
 npn:`LINE Normal 44 76 36 84
LINE Normal 64 96 44 76
LINE Normal 64 96 36 84
LINE Normal 40 80 16 64
LINE Normal 16 80 16 16
LINE Normal 16 32 64 0
LINE Normal 16 48 0 48
WINDOW 0 56 32 Left 2
WINDOW 3 56 68 Left 2
PIN 64 0 NONE 0
PIN 0 48 NONE 0
PIN 64 96 NONE 0`,
 nmos:`LINE Normal 48 48 48 96
LINE Normal 16 80 48 80
LINE Normal 40 48 48 48
LINE Normal 16 48 40 44
LINE Normal 16 48 40 52
LINE Normal 40 44 40 52
LINE Normal 16 8 16 24
LINE Normal 16 40 16 56
LINE Normal 16 72 16 88
LINE Normal 0 80 8 80
LINE Normal 8 16 8 80
LINE Normal 48 16 16 16
LINE Normal 48 0 48 16
WINDOW 0 56 32 Left 2
WINDOW 3 56 72 Left 2
PIN 48 0 NONE 0
PIN 0 80 NONE 0
PIN 48 96 NONE 0`,
 tline:`LINE Normal -48 16 48 16
LINE Normal -32 8 32 8
LINE Normal -32 -8 32 -8
LINE Normal -48 -16 48 -16
LINE Normal -48 16 -32 8
LINE Normal -48 -16 -32 -8
LINE Normal 48 16 32 8
LINE Normal 48 -16 32 -8
WINDOW 0 0 -16 Bottom 2
WINDOW 3 0 16 Top 2
PIN -48 -16 NONE 0
PIN -48 16 NONE 0
PIN 48 -16 NONE 0
PIN 48 16 NONE 0`,
 'misc/xtal':`LINE Normal 16 44 16 64
LINE Normal 16 20 16 0
LINE Normal 0 20 32 20
LINE Normal 0 44 32 44
LINE Normal 8 36 24 36
LINE Normal 24 36 24 28
LINE Normal 24 28 8 28
LINE Normal 8 28 8 36
WINDOW 0 24 0 Left 2
WINDOW 3 24 72 Left 2
PIN 16 0 NONE 0
PIN 16 64 NONE 0`
});

const symCache=new Map();

function decodeText(input){
 if(typeof input==='string')return input.replace(/^\uFEFF/,'');
 if(input instanceof Uint8Array){
  const big=input[0]===254&&input[1]===255;
  const little=input[0]===255&&input[1]===254||input.length>=4&&input[1]===0&&input[3]===0;
  return new TextDecoder(big?'utf-16be':little?'utf-16le':'utf-8').decode(input).replace(/^\uFEFF/,'');
 }
 return String(input??'');
}

function parseAsy(text){
 const lines=[],rects=[],circles=[],arcs=[],pins=[],windows=new Map();
 for(const raw of decodeText(text).replace(/\r\n?/g,'\n').split('\n')){
  const t=raw.trim();if(!t)continue;
  const p=t.split(/\s+/);
  const cmd=p[0];
  if(cmd==='LINE'&&p.length>=6){
   lines.push([+p[2],+p[3],+p[4],+p[5]]);
  }else if(cmd==='RECTANGLE'&&p.length>=6){
   rects.push([+p[2],+p[3],+p[4],+p[5]]);
  }else if(cmd==='CIRCLE'&&p.length>=6){
   circles.push([+p[2],+p[3],+p[4],+p[5]]);
  }else if(cmd==='ARC'&&p.length>=10){
   arcs.push([+p[2],+p[3],+p[4],+p[5],+p[6],+p[7],+p[8],+p[9]]);
  }else if(cmd==='PIN'&&p.length>=3){
   pins.push([+p[1],+p[2]]);
  }else if(cmd==='WINDOW'&&p.length>=5){
   windows.set(+p[1],{x:+p[2],y:+p[3],align:p[4]||'Left'});
  }
 }
 return {lines,rects,circles,arcs,pins,windows};
}

function defaultSymRoots(){
 const roots=[];
 if(process.env.LOCALAPPDATA)roots.push(join(process.env.LOCALAPPDATA,'LTspice','lib','sym'));
 if(process.env.USERPROFILE)roots.push(join(process.env.USERPROFILE,'Documents','LTspiceXVII','lib','sym'));
 if(process.env.MB_EXTERNAL_LTSPICE_EXE){
  roots.push(join(dirname(process.env.MB_EXTERNAL_LTSPICE_EXE),'lib','sym'));
 }
 return roots.filter(r=>{try{return existsSync(r)}catch{return false}});
}

function loadSymbol(name,extraDirs=[]){
 const clean=String(name||'').replaceAll('\\','/').replace(/^\/+/,'');
 if(!clean||clean.includes('..')||!/^[A-Za-z0-9_./ -]{1,120}$/.test(clean))return null;
 const key=clean.toLowerCase();
 const cacheKey=extraDirs.join('|')+'::'+key;
 if(symCache.has(cacheKey))return symCache.get(cacheKey);
 const dirs=[...extraDirs,...defaultSymRoots()];
 for(const root of dirs){
  const absRoot=resolve(root);
  const candidate=resolve(absRoot,normalize(clean+(key.endsWith('.asy')?'':'.asy')));
  if(candidate.startsWith(absRoot+sep)&&existsSync(candidate)){
   try{
    const parsed=parseAsy(readFileSync(candidate));
    symCache.set(cacheKey,parsed);
    return parsed;
   }catch{}
  }
 }
 const fb=FALLBACK_ASY[key]??FALLBACK_ASY[key.split('/').at(-1)];
 if(fb){
  const parsed=parseAsy(fb);
  symCache.set(cacheKey,parsed);
  return parsed;
 }
 return null;
}

export function transformPoint(x,y,orient='R0'){
 switch(orient){
  case 'R90':return [-y,x];
  case 'R180':return [-x,-y];
  case 'R270':return [y,-x];
  case 'M0':return [-x,y];
  case 'M90':return [-y,-x];
  case 'M180':return [x,-y];
  case 'M270':return [y,x];
  default:return [x,y];
 }
}
const isMirrored=orient=>typeof orient==='string'&&orient.startsWith('M');

export function checkAscSafety(ascText){
 const s=decodeText(ascText);
 if(/\x00/.test(s))throw Object.assign(Error('原理图文件含非法空字节'),{code:'LTSPICE_UNSAFE_ASC'});
 const bad=/^\s*\.(?:inc(?:lude)?|lib|load(?:bias)?|shell|exec|write|savebias|wave|hdl|osdi)\b/i;
 for(const raw of s.replace(/\r\n?/g,'\n').split('\n')){
  const m=/^TEXT\s+\S+\s+\S+\s+\S+\s+\S+\s+!(.*)$/.exec(raw.trim());
  if(m){
   const expanded=m[1].replace(/\\n/g,'\n');
   for(const line of expanded.split('\n')){
    if(bad.test(line))throw Object.assign(Error('原理图包含受限 SPICE 指令：'+line.trim().slice(0,40)),{code:'LTSPICE_UNSAFE_ASC'});
   }
  }
  const attr=/^SYMATTR\s+(?:SpiceLine2?|ModelFile|Value2?)\s+(.*)$/i.exec(raw.trim());
  if(attr&&bad.test(attr[1]))throw Object.assign(Error('元件属性包含受限 SPICE 指令'),{code:'LTSPICE_UNSAFE_ASC'});
 }
 return s;
}

export function parsePltProbes(pltText){
 const s=decodeText(pltText);
 const probes=[];
 const seen=new Set();
 for(const m of s.matchAll(/\b([VI]\([A-Za-z0-9_:.+-]+(?:\s*,\s*[A-Za-z0-9_:.+-]+)?\))/gi)){
  const p=m[1].replace(/\s+/g,''),k=p.toLowerCase();
  if(!seen.has(k)){seen.add(k);probes.push(p);}
 }
 return probes;
}

export function parseAsc(ascText){
 const s=decodeText(ascText).replace(/\r\n?/g,'\n');
 const wires=[],flags=[],symbols=[],texts=[],shapes=[];
 let current=null;
 for(const raw of s.split('\n')){
  const line=raw.trimEnd();
  if(!line)continue;
  const p=line.trim().split(/\s+/);
  const cmd=p[0];
  if(cmd==='WIRE'&&p.length>=5){
   current=null;
   wires.push({x1:+p[1],y1:+p[2],x2:+p[3],y2:+p[4]});
  }else if(cmd==='FLAG'&&p.length>=4){
   current=null;
   flags.push({x:+p[1],y:+p[2],name:p.slice(3).join(' ')});
  }else if(cmd==='SYMBOL'&&p.length>=5){
   current={type:p[1],x:+p[2],y:+p[3],orient:p[4]||'R0',attrs:{},windows:new Map()};
   symbols.push(current);
  }else if(cmd==='SYMATTR'&&current&&p.length>=3){
   current.attrs[p[1]]=line.trim().slice(cmd.length).trim().slice(p[1].length).trim();
  }else if(cmd==='WINDOW'&&current&&p.length>=5){
   current.windows.set(+p[1],{x:+p[2],y:+p[3],align:p[4]||'Left'});
  }else if(cmd==='TEXT'&&p.length>=6){
   current=null;
   const head=/^TEXT\s+(-?\d+)\s+(-?\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line.trim());
   if(head){
    const rawBody=head[5];
    const isDirective=rawBody.startsWith('!');
    const body=(isDirective||rawBody.startsWith(';')?rawBody.slice(1):rawBody).replace(/\\n/g,'\n');
    texts.push({x:+head[1],y:+head[2],align:head[3],isDirective,text:body});
   }
  }else if((cmd==='LINE'||cmd==='RECTANGLE'||cmd==='CIRCLE')&&p.length>=6){
   current=null;
   shapes.push({cmd,coords:[+p[2],+p[3],+p[4],+p[5]]});
  }
 }
 return {wires,flags,symbols,texts,shapes};
}

function pointOnSegment(px,py,w){
 const minX=Math.min(w.x1,w.x2),maxX=Math.max(w.x1,w.x2);
 const minY=Math.min(w.y1,w.y2),maxY=Math.max(w.y1,w.y2);
 if(px<minX||px>maxX||py<minY||py>maxY)return false;
 return (px-w.x1)*(w.y2-w.y1)===(py-w.y1)*(w.x2-w.x1);
}
function isInteriorPoint(px,py,w){
 if((px===w.x1&&py===w.y1)||(px===w.x2&&py===w.y2))return false;
 return pointOnSegment(px,py,w);
}

function resolveNets(wires,flags,pinLocations){
 const n=wires.length;
 const parent=Array.from({length:n},(_,i)=>i);
 const find=i=>parent[i]===i?i:(parent[i]=find(parent[i]));
 const unite=(a,b)=>{const ra=find(a),rb=find(b);if(ra!==rb)parent[ra]=rb;};
 const ptKey=(x,y)=>x+','+y;
 const endpointCount=new Map();
 const addEnd=(x,y,idx)=>{
  const k=ptKey(x,y);
  const arr=endpointCount.get(k)??[];
  arr.push(idx);
  endpointCount.set(k,arr);
 };
 wires.forEach((w,i)=>{addEnd(w.x1,w.y1,i);addEnd(w.x2,w.y2,i);});
 for(const arr of endpointCount.values()){
  for(let i=1;i<arr.length;i++)unite(arr[0],arr[i]);
 }
 const junctions=new Set();
 for(const [k,arr] of endpointCount.entries()){
  if(arr.length>=3)junctions.add(k);
 }
 // T-junctions: endpoint of wire i lies strictly inside wire j
 for(let i=0;i<n;i++){
  for(const [px,py] of [[wires[i].x1,wires[i].y1],[wires[i].x2,wires[i].y2]]){
   for(let j=0;j<n;j++){
    if(i!==j&&isInteriorPoint(px,py,wires[j])){
     unite(i,j);
     junctions.add(ptKey(px,py));
    }
   }
  }
 }
 // Pin touching wire interior also creates a junction dot
 for(const [px,py] of pinLocations){
  for(let j=0;j<n;j++){
   if(isInteriorPoint(px,py,wires[j]))junctions.add(ptKey(px,py));
  }
 }
 const groupNet=new Map();
 const assignGroup=(g,name)=>{
  if(!groupNet.has(g)||name==='0')groupNet.set(g,name);
 };
 for(const f of flags){
  for(let i=0;i<n;i++){
   if(pointOnSegment(f.x,f.y,wires[i]))assignGroup(find(i),f.name);
  }
 }
 const wireNets=wires.map((_,i)=>groupNet.get(find(i))??'');
 return {wireNets,junctions:[...junctions].map(k=>k.split(',').map(Number))};
}

function arcToSvgPath(x1,y1,x2,y2,x3,y3,x4,y4,orient,sx,sy){
 const cx=(x1+x2)/2,cy=(y1+y2)/2,rx=Math.abs(x2-x1)/2,ry=Math.abs(y2-y1)/2;
 if(rx<1e-6||ry<1e-6)return '';
 const a1=Math.atan2((y3-cy)/ry,(x3-cx)/rx);
 const a2=Math.atan2((y4-cy)/ry,(x4-cx)/rx);
 const lx1=cx+rx*Math.cos(a1),ly1=cy+ry*Math.sin(a1);
 const lx2=cx+rx*Math.cos(a2),ly2=cy+ry*Math.sin(a2);
 // LTspice draws CCW in Y-down screen coordinates (decreasing angle)
 let delta=a1-a2;
 while(delta<=0)delta+=Math.PI*2;
 const largeArc=delta>Math.PI?1:0;
 const sweep=isMirrored(orient)?1:0;
 const [px1,py1]=transformPoint(lx1,ly1,orient);
 const [px2,py2]=transformPoint(lx2,ly2,orient);
 const rot90=orient==='R90'||orient==='R270'||orient==='M90'||orient==='M270';
 const trx=rot90?ry:rx,try_=rot90?rx:ry;
 return `M${(sx+px1).toFixed(1)} ${(sy+py1).toFixed(1)} A${trx.toFixed(1)} ${try_.toFixed(1)} 0 ${largeArc} ${sweep} ${(sx+px2).toFixed(1)} ${(sy+py2).toFixed(1)}`;
}

function formatDirective(text){
 return text.split('\n').map(l=>l.trim()).filter(Boolean);
}

export function renderAscSchematic(ascText,{extraSymDirs=[],pltText=null,title='',sourceHash=null}={}){
 const raw=decodeText(ascText);
 const digest=sourceHash??sha(raw);
 const parsed=parseAsc(raw);
 const allX=[],allY=[];
 const track=(x,y)=>{if(Number.isFinite(x)&&Number.isFinite(y)){allX.push(x);allY.push(y);}};

 const pinLocations=[];
 const resolvedSymbols=parsed.symbols.map(sym=>{
  const def=loadSymbol(sym.type,extraSymDirs);
  const pins=(def?.pins??[]).map(([px,py])=>{
   const [tx,ty]=transformPoint(px,py,sym.orient);
   const wx=sym.x+tx,wy=sym.y+ty;
   pinLocations.push([wx,wy]);
   track(wx,wy);
   return [wx,wy];
  });
  return {sym,def,pins};
 });
 for(const w of parsed.wires){track(w.x1,w.y1);track(w.x2,w.y2);}
 for(const f of parsed.flags){track(f.x,f.y);}

 const {wireNets,junctions}=resolveNets(parsed.wires,parsed.flags,pinLocations);
 const namedNets=[...new Set(parsed.flags.map(f=>f.name).filter(n=>n&&n!=='0'))];

 // Extract directives and comments
 const directives=[];
 const comments=[];
 let analysisHint=null;
 const saveProbes=[];
 for(const t of parsed.texts){
  if(t.isDirective){
   for(const line of formatDirective(t.text)){
    directives.push(line);
    if(/^\.tran\b/i.test(line))analysisHint=analysisHint??'transient';
    if(/^\.ac\b/i.test(line))analysisHint='ac';
    const sm=/^\.save\s+(.+)$/i.exec(line);
    if(sm){
     for(const tok of sm[1].trim().split(/\s+/)){
      if(/^[VI]\([^)]+\)$/i.test(tok))saveProbes.push(tok);
     }
    }
   }
  }else if(t.text.trim()){
   comments.push(t.text.trim());
  }
 }
 const pltProbes=pltText?parsePltProbes(pltText):[];
 const defaultProbes=pltProbes.length?pltProbes:saveProbes;

 // Render components
 const partEls=[];
 const parts=[];
 for(const {sym,def} of resolvedSymbols){
  const inst=sym.attrs.InstName||sym.type;
  const val=[sym.attrs.Value,sym.attrs.Value2].filter(Boolean).join(' ');
  const shapes=[];
  const xs=[],ys=[];
  const tPt=(x,y)=>{
   const [rx,ry]=transformPoint(x,y,sym.orient);
   const wx=sym.x+rx,wy=sym.y+ry;
   xs.push(wx);ys.push(wy);track(wx,wy);
   return [wx,wy];
  };
  if(def){
   for(const [x1,y1,x2,y2] of def.lines){
    const [a,b]=tPt(x1,y1),[c,d]=tPt(x2,y2);
    shapes.push(`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>`);
   }
   for(const [x1,y1,x2,y2] of def.rects){
    const [a,b]=tPt(x1,y1),[c,d]=tPt(x2,y2);
    shapes.push(`<rect x="${Math.min(a,c)}" y="${Math.min(b,d)}" width="${Math.abs(c-a)}" height="${Math.abs(d-b)}" fill="#10263c"/>`);
   }
   for(const [x1,y1,x2,y2] of def.circles){
    const [a,b]=tPt(x1,y1),[c,d]=tPt(x2,y2);
    const cx=(a+c)/2,cy=(b+d)/2,rx=Math.abs(c-a)/2,ry=Math.abs(d-b)/2;
    shapes.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#10263c"/>`);
   }
   for(const [x1,y1,x2,y2,x3,y3,x4,y4] of def.arcs){
    tPt(x1,y1);tPt(x2,y2);
    const d=arcToSvgPath(x1,y1,x2,y2,x3,y3,x4,y4,sym.orient,sym.x,sym.y);
    if(d)shapes.push(`<path d="${d}" fill="none"/>`);
   }
  }else{
   // Unknown custom symbol fallback box
   const [a,b]=tPt(-24,-24),[c,d]=tPt(24,24);
   shapes.push(`<rect x="${Math.min(a,c)}" y="${Math.min(b,d)}" width="${Math.abs(c-a)}" height="${Math.abs(d-b)}" rx="6" fill="#10263c"/>`);
  }
  const minX=xs.length?Math.min(...xs):sym.x-24,maxX=xs.length?Math.max(...xs):sym.x+24;
  const minY=ys.length?Math.min(...ys):sym.y-24,maxY=ys.length?Math.max(...ys):sym.y+24;
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  const hitPad=12;
  const w0=sym.windows.get(0)??def?.windows?.get(0);
  const w3=sym.windows.get(3)??def?.windows?.get(3);
  const labelPos=(win,dx,dy)=>{
   if(win){
    const [tx,ty]=transformPoint(win.x,win.y,sym.orient);
    return [sym.x+tx,sym.y+ty];
   }
   return [cx+dx,cy+dy];
  };
  let [lx,ly]=labelPos(w0,28,-10);
  let [vx,vy]=labelPos(w3,28,16);
  // Prevent overlapping labels when rotated
  if(Math.hypot(lx-vx,ly-vy)<18){vx=lx;vy=ly+22;}
  const shortVal=val.length>28?val.slice(0,27)+'…':val;
  const labelW=Math.max(inst.length*10.5,shortVal.length*9)+8;
  track(lx+labelW,ly);
  track(lx-20,ly-16);track(vx,vy+16);
  const hitMinX=Math.min(minX-hitPad,lx-6,shortVal?vx-6:Infinity);
  const hitMaxX=Math.max(maxX+hitPad,lx+labelW,shortVal?vx+shortVal.length*9+6:-Infinity);
  const hitMinY=Math.min(minY-hitPad,ly-18,shortVal?vy-16:Infinity);
  const hitMaxY=Math.max(maxY+hitPad,ly+6,shortVal?vy+8:-Infinity);
  const probeI=`I(${inst})`;
  parts.push({id:inst,type:sym.type,value:val,probe:probeI,x:cx,y:cy});
  partEls.push(
   `<g class="lt-part" data-part="${esc(inst)}" data-probe-current="${esc(probeI)}" tabindex="0" role="button" aria-label="${esc(inst+(val?' '+val:''))}">`+
   `<title>${esc(inst+(val?' · '+val:''))}（点击选中 / 查看电流 ${esc(probeI)}）</title>`+
   `<rect class="lt-part-hit" x="${hitMinX.toFixed(1)}" y="${hitMinY.toFixed(1)}" width="${(hitMaxX-hitMinX).toFixed(1)}" height="${(hitMaxY-hitMinY).toFixed(1)}" rx="8"/>`+
   `<g class="lt-part-geo">${shapes.join('')}</g>`+
   `<text class="lt-part-name" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}">${esc(inst)}</text>`+
   (shortVal?`<text class="lt-part-val" x="${vx.toFixed(1)}" y="${vy.toFixed(1)}">${esc(shortVal)}</text>`:'')+
   `</g>`
  );
 }

 // Render wires grouped by net
 const wireEls=parsed.wires.map((w,i)=>{
  const net=wireNets[i];
  if(net&&net!=='0'){
   const probe=`V(${net})`;
   return `<g class="lt-wire-net" data-net="${esc(net)}" data-probe="${esc(probe)}">`+
    `<line class="lt-wire-hit" x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}"/>`+
    `<line class="lt-wire lt-wire-named" x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}"/>`+
    `</g>`;
  }
  return `<line class="lt-wire${net==='0'?' lt-wire-gnd':''}" x1="${w.x1}" y1="${w.y1}" x2="${w.x2}" y2="${w.y2}"/>`;
 });

 const junctionEls=junctions.map(([x,y])=>`<circle class="lt-junc" cx="${x}" cy="${y}" r="4.8"/>`);

 // Render flags (ground symbols and clickable net probe badges)
 const flagEls=[];
 for(const f of parsed.flags){
  if(f.name==='0'){
   track(f.x-16,f.y+26);track(f.x+16,f.y+26);
   flagEls.push(
    `<g class="lt-gnd" transform="translate(${f.x} ${f.y})">`+
    `<line x1="0" y1="0" x2="0" y2="10"/>`+
    `<line x1="-15" y1="10" x2="15" y2="10"/>`+
    `<line x1="-10" y1="17" x2="10" y2="17"/>`+
    `<line x1="-5" y1="24" x2="5" y2="24"/>`+
    `</g>`
   );
  }else{
   const probe=`V(${f.name})`;
   const bw=Math.max(44,f.name.length*11+22);
   track(f.x-bw/2,f.y-32);track(f.x+bw/2,f.y+12);
   flagEls.push(
    `<g class="lt-net" data-net="${esc(f.name)}" data-probe="${esc(probe)}" tabindex="0" role="button" aria-label="电压探针 ${esc(probe)}">`+
    `<title>点击切换电压探针 ${esc(probe)}</title>`+
    `<rect class="lt-net-hit" x="${(f.x-bw/2).toFixed(1)}" y="${(f.y-30).toFixed(1)}" width="${bw}" height="36" rx="7"/>`+
    `<circle class="lt-net-dot" cx="${f.x}" cy="${f.y}" r="5.5"/>`+
    `<rect class="lt-net-pill" x="${(f.x-bw/2).toFixed(1)}" y="${(f.y-30).toFixed(1)}" width="${bw}" height="22" rx="7"/>`+
    `<text class="lt-net-label" x="${f.x}" y="${(f.y-14).toFixed(1)}" text-anchor="middle">${esc(f.name)}</text>`+
    `</g>`
   );
  }
 }

 const pad=54;
 const minX=(allX.length?Math.min(...allX):0)-pad;
 const maxX=(allX.length?Math.max(...allX):480)+pad;
 const minY=(allY.length?Math.min(...allY):0)-pad;
 const maxY=(allY.length?Math.max(...allY):300)+pad;
 const vw=Math.max(360,Math.round(maxX-minX));
 const vh=Math.max(220,Math.round(maxY-minY));

 const svg=
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${Math.round(minX)} ${Math.round(minY)} ${vw} ${vh}" class="lt-asc-svg" role="group" aria-label="${esc(title||'LTspice 原理图')}">`+
  `<title>${esc(title||'LTspice .asc 原理图')}</title>`+
  `<defs><pattern id="lt-grid-${digest.slice(0,8)}" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#2c4964" stroke-width="0.8" opacity="0.42"/></pattern></defs>`+
  `<style>`+
  `.lt-asc-svg{display:block;width:100%;height:100%;max-height:100%;font-family:system-ui,-apple-system,Segoe UI,sans-serif;user-select:none}`+
  `.lt-wire{stroke:#9fc3df;stroke-width:2.6;stroke-linecap:round;fill:none}`+
  `.lt-wire-gnd{stroke:#6888a3}`+
  `.lt-wire-hit{stroke:transparent;stroke-width:14;cursor:pointer;pointer-events:stroke}`+
  `.lt-wire-net{cursor:pointer}.lt-wire-net:hover .lt-wire-named,.lt-wire-net.probe-on .lt-wire-named{stroke:#59edcf;stroke-width:3.6}`+
  `.lt-junc{fill:#9fc3df;pointer-events:none}.lt-gnd line{stroke:#7fa2be;stroke-width:2.4;stroke-linecap:round;pointer-events:none}`+
  `.lt-part{cursor:pointer;outline:none}.lt-part-hit{fill:transparent;stroke:transparent;pointer-events:all}`+
  `.lt-part-geo{stroke:#d7ebfb;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;fill:none}`+
  `.lt-part:hover .lt-part-hit,.lt-part:focus-visible .lt-part-hit{fill:#50e5c516;stroke:#59edcf;stroke-width:1.4;stroke-dasharray:5 4}`+
  `.lt-part.active .lt-part-geo,.lt-part.probe-on .lt-part-geo{stroke:#ffbf5c}`+
  `.lt-part.active .lt-part-hit,.lt-part.probe-on .lt-part-hit{fill:#ffbf5c1c;stroke:#ffbf5c;stroke-width:1.8}`+
  `.lt-part-name{fill:#eaf5ff;font-size:17px;font-weight:650}`+
  `.lt-part-val{fill:#90b4cf;font-size:14.5px;font-weight:500}`+
  `.lt-net{cursor:pointer;outline:none}.lt-net-hit{fill:transparent;stroke:transparent;pointer-events:all}`+
  `.lt-net-dot{fill:#59edcf}`+
  `.lt-net-pill{fill:#0c2841;stroke:#386182;stroke-width:1.6;pointer-events:all}`+
  `.lt-net-label{fill:#a9e6da;font-size:15px;font-weight:650}`+
  `.lt-net:hover .lt-net-pill,.lt-net:focus-visible .lt-net-pill{fill:#133d5a;stroke:#59edcf;stroke-width:2.2}`+
  `.lt-net.probe-on .lt-net-pill{fill:#0c4d49;stroke:#59edcf;stroke-width:2.4}`+
  `.lt-net.probe-on .lt-net-label{fill:#ffffff}`+
  `</style>`+
  `<rect x="${Math.round(minX)}" y="${Math.round(minY)}" width="${vw}" height="${vh}" rx="12" fill="#0d2036" pointer-events="none"/>`+
  `<rect x="${Math.round(minX)}" y="${Math.round(minY)}" width="${vw}" height="${vh}" rx="12" fill="url(#lt-grid-${digest.slice(0,8)})" pointer-events="none"/>`+
  `<g class="lt-wires">${wireEls.join('')}</g>`+
  `<g class="lt-junctions">${junctionEls.join('')}</g>`+
  `<g class="lt-parts">${partEls.join('')}</g>`+
  `<g class="lt-flags">${flagEls.join('')}</g>`+
  `</svg>`;

 return {
  svg,
  sha256:digest,
  nets:namedNets,
  parts,
  directives,
  comments,
  analysisHint,
  defaultProbes
 };
}
