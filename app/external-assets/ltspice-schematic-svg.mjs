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

function symbolBaseName(type){
 return String(type||'').toLowerCase().replaceAll('\\','/').split('/').at(-1).replace(/\.asy$/i,'');
}

function classifySymbol(base){
 if(base==='voltage'||base==='bv')return 'src';
 if(base==='current'||base==='bi')return 'cur';
 if(base==='sw'||base==='csw')return 'sw';
 if(/^(?:nmos|pmos|npn|pnp|njf|pjf|mesfet)\d*$/.test(base))return 'semi';
 if(/^(?:diode|led|zener|schottky|varactor)$/.test(base))return 'diode';
 return 'std';
}

function trimZeros(n,digits=3){
 return Number(n).toFixed(digits).replace(/\.?0+$/,'');
}

function formatSciToken(tok){
 const n=Number(tok);
 if(!Number.isFinite(n))return tok;
 if(n===0)return '0';
 const abs=Math.abs(n);
 if(abs>=1e-3&&abs<1e4)return trimZeros(n,3);
 if(abs>=1e6)return trimZeros(n/1e6,2)+'M';
 if(abs>=1e3)return trimZeros(n/1e3,2)+'k';
 if(abs>=1e-6)return trimZeros(n*1e6,2)+'u';
 if(abs>=1e-9)return trimZeros(n*1e9,2)+'n';
 if(abs>=1e-12)return trimZeros(n*1e12,2)+'p';
 return n.toExponential(1);
}

function formatDisplayVal(val,base){
 const raw=String(val??'').trim();
 if(!raw)return '';
 const isV=base==='voltage'||base==='bv';
 const pulse=/^PULSE\s*\(\s*([^\s,]+)\s+([^\s,]+)/i.exec(raw);
 if(pulse){
  return `PULSE ${formatSciToken(pulse[1])}→${formatSciToken(pulse[2])}${isV?'V':''}`;
 }
 const sine=/^SINE\s*\(\s*([^\s,]+)\s+([^\s,]+)(?:\s+([^\s,]+))?/i.exec(raw);
 if(sine){
  const freq=sine[3]?` ${formatSciToken(sine[3])}Hz`:'';
  return `SINE ${formatSciToken(sine[2])}${isV?'V':''}${freq}`;
 }
 const pwl=/^PWL\s*\(([^)]*)\)/i.exec(raw);
 if(pwl){
  const nums=pwl[1].trim().split(/[\s,]+/).filter(Boolean);
  if(nums.length>=4){
   const vs=[];
   for(let i=1;i<nums.length;i+=2){const v=Number(nums[i]);if(Number.isFinite(v))vs.push(v);}
   if(vs.length>=2){
    const hi=Math.max(...vs),lo=Math.min(...vs);
    if(hi!==lo)return `PWL ${formatSciToken(lo)}→${formatSciToken(hi)}${isV?'V':''}`;
   }
  }
  return 'PWL(…)';
 }
 if(/^[+-]?\d+(?:\.\d+)?e[+-]?\d+$/i.test(raw)){
  return formatSciToken(raw);
 }
 let s=raw;
 if(/^[IV]\s*=/i.test(s)){
  s=s.replace(/\b1(?:\.0+)?(?:e\+0+)?\s*\*\s*/gi,'');
  s=s.replace(/(?<![A-Za-z0-9_])([+-]?\d+(?:\.\d+)?e[+-]?\d+)(?![A-Za-z0-9_])/gi,(_,m)=>formatSciToken(m));
  return s.length>14?s.slice(0,13)+'…':s;
 }
 return s.length>18?s.slice(0,17)+'…':s;
}

function findTriangleVertices(segList){
 // Find 3 segments whose endpoints form a closed triangle (e.g., diode body)
 const ptKey=([x,y])=>`${x.toFixed(1)},${y.toFixed(1)}`;
 const adj=new Map();
 const coords=new Map();
 for(const [a,b] of segList){
  const ka=ptKey(a),kb=ptKey(b);
  if(ka===kb)continue;
  coords.set(ka,a);coords.set(kb,b);
  if(!adj.has(ka))adj.set(ka,new Set());
  if(!adj.has(kb))adj.set(kb,new Set());
  adj.get(ka).add(kb);adj.get(kb).add(ka);
 }
 const keys=[...adj.keys()];
 for(let i=0;i<keys.length;i++){
  const k1=keys[i],n1=adj.get(k1);
  for(const k2 of n1){
   if(k2<=k1)continue;
   const n2=adj.get(k2);
   for(const k3 of n2){
    if(k3<=k2)continue;
    if(n1.has(k3)){
     const p1=coords.get(k1),p2=coords.get(k2),p3=coords.get(k3);
     const area=Math.abs((p2[0]-p1[0])*(p3[1]-p1[1])-(p3[0]-p1[0])*(p2[1]-p1[1]))/2;
     if(area>40)return [p1,p2,p3];
    }
   }
  }
 }
 return null;
}

function estTextWidth(str,fontSize){
 let w=0;
 for(const ch of String(str??'')){
  if("iIl1.,:;|!'".includes(ch))w+=0.42;
  else if('MW@#%→←↑↓Ωμ'.includes(ch))w+=0.74;
  else if(ch.charCodeAt(0)>127)w+=1.0;
  else w+=0.62;
 }
 return w*fontSize;
}

function rectOverlapArea(a,b){
 const ox=Math.min(a[2],b[2])-Math.max(a[0],b[0]);
 const oy=Math.min(a[3],b[3])-Math.max(a[1],b[1]);
 return ox>0&&oy>0?ox*oy:0;
}

function segIntersectsRect(seg,r,pad=4){
 const rx1=r[0]-pad,ry1=r[1]-pad,rx2=r[2]+pad,ry2=r[3]+pad;
 const x1=seg.x1,y1=seg.y1,x2=seg.x2,y2=seg.y2;
 if(x1===x2){
  return x1>=rx1&&x1<=rx2&&Math.max(y1,y2)>=ry1&&Math.min(y1,y2)<=ry2;
 }
 if(y1===y2){
  return y1>=ry1&&y1<=ry2&&Math.max(x1,x2)>=rx1&&Math.min(x1,x2)<=rx2;
 }
 // Liang-Barsky clipping for diagonal segments
 let t0=0,t1=1;
 const dx=x2-x1,dy=y2-y1;
 const checks=[[-dx,x1-rx1],[dx,rx2-x1],[-dy,y1-ry1],[dy,ry2-y1]];
 for(const [p,q] of checks){
  if(p===0){if(q<0)return false;}
  else{
   const t=q/p;
   if(p<0){if(t>t1)return false;if(t>t0)t0=t;}
   else{if(t<t0)return false;if(t<t1)t1=t;}
  }
 }
 return t0<=t1;
}

function rectEdgePoint(r,fx,fy){
 return [Math.max(r[0],Math.min(r[2],fx)),Math.max(r[1],Math.min(r[3],fy))];
}

function scoreCandidate(box,{placed,partBoxes,gndBoxes,wires,dots,ignoreDotIdx=-1}){
 let score=0;
 for(const pb of partBoxes){
  const area=rectOverlapArea(box,pb);
  if(area>0)score+=5000+area*10;
 }
 const padded=[box[0]-3,box[1]-3,box[2]+3,box[3]+3];
 for(const pl of placed){
  const area=rectOverlapArea(padded,pl);
  if(area>0)score+=4000+area*10;
 }
 for(const gb of gndBoxes){
  const area=rectOverlapArea(box,gb);
  if(area>0)score+=3000+area*8;
 }
 for(let i=0;i<dots.length;i++){
  if(i===ignoreDotIdx)continue;
  if(rectOverlapArea(box,dots[i])>0)score+=2000;
 }
 for(const w of wires){
  if(segIntersectsRect(w,box,4))score+=600;
  else if(segIntersectsRect(w,box,9))score+=120;
 }
 return score;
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

 // Pass 1: build component geometry & collect obstacles
 const partRecs=[];
 const parts=[];
 for(const {sym,def} of resolvedSymbols){
  const inst=sym.attrs.InstName||sym.type;
  const val=[sym.attrs.Value,sym.attrs.Value2].filter(Boolean).join(' ');
  const base=symbolBaseName(sym.type);
  const kind=classifySymbol(base);
  const isPulse=kind==='src'&&/^PULSE\s*\(/i.test(val);
  const isSine=kind==='src'&&/^(?:SINE|AC)\b/i.test(val);
  const bodyShapes=[];
  const lineShapes=[];
  const arcShapes=[];
  const termShapes=[];
  const xs=[],ys=[];
  const tPt=(x,y)=>{
   const [rx,ry]=transformPoint(x,y,sym.orient);
   const wx=sym.x+rx,wy=sym.y+ry;
   xs.push(wx);ys.push(wy);track(wx,wy);
   return [wx,wy];
  };
  let bodyCircle=null;
  if(def){
   // 1) Body rectangles and large circles first so internal glyphs render on top
   for(const [x1,y1,x2,y2] of def.rects){
    const [a,b]=tPt(x1,y1),[c,d]=tPt(x2,y2);
    const cls=kind!=='std'?` class="lt-body lt-body-${kind}"`:' class="lt-body"';
    bodyShapes.push(`<rect${cls} x="${Math.min(a,c)}" y="${Math.min(b,d)}" width="${Math.abs(c-a)}" height="${Math.abs(d-b)}"/>`);
   }
   for(const [x1,y1,x2,y2] of def.circles){
    const [a,b]=tPt(x1,y1),[c,d]=tPt(x2,y2);
    const cx=(a+c)/2,cy=(b+d)/2,rx=Math.abs(c-a)/2,ry=Math.abs(d-b)/2;
    const isLarge=Math.max(rx,ry)>=10;
    if(isLarge){
     if(!bodyCircle)bodyCircle={cx,cy,r:Math.min(rx,ry)};
     const cls=kind!=='std'?` class="lt-body lt-body-${kind}"`:' class="lt-body"';
     bodyShapes.push(`<ellipse${cls} cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>`);
    }else{
     const cls=kind==='sw'?' class="lt-term-sw"':' class="lt-term-dot"';
     termShapes.push(`<ellipse${cls} cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>`);
    }
   }
   // 2) Diode triangle fill behind outline
   const tLines=def.lines.map(([x1,y1,x2,y2])=>[tPt(x1,y1),tPt(x2,y2)]);
   if(kind==='diode'){
    const tri=findTriangleVertices(tLines);
    if(tri){
     bodyShapes.push(`<polygon class="lt-body lt-body-diode" points="${tri.map(([x,y])=>`${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"/>`);
    }
   }
   // 3) Lines on top of body shapes; classify inner glyphs vs external lead stubs
   const isInside=(p,pad=-0.5)=>bodyCircle?Math.hypot(p[0]-bodyCircle.cx,p[1]-bodyCircle.cy)<bodyCircle.r+pad:false;
   for(const [p1,p2] of tLines){
    const inner=bodyCircle&&isInside(p1,kind==='sw'?1.0:-0.5)&&isInside(p2,kind==='sw'?1.0:-0.5);
    if((isPulse||isSine)&&bodyCircle&&isInside(p1,-0.5)&&isInside(p2,-0.5)){
     // Replace internal DC +/- marks with pulse/sine waveform glyph
     continue;
    }
    let cls='';
    if(inner){
     if(kind==='src')cls=' class="lt-glyph-dc"';
     else if(kind==='cur')cls=' class="lt-glyph-cur"';
     else if(kind==='sw')cls=' class="lt-glyph-sw"';
    }
    lineShapes.push(`<line${cls} x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}"/>`);
   }
   if(bodyCircle&&isPulse){
    const {cx,cy}=bodyCircle;
    const d=`M${(cx-15).toFixed(1)} ${(cy+7).toFixed(1)} H${(cx-8).toFixed(1)} V${(cy-7).toFixed(1)} H${(cx+3).toFixed(1)} V${(cy+7).toFixed(1)} H${(cx+15).toFixed(1)}`;
    lineShapes.push(`<path class="lt-glyph-src" d="${d}"/>`);
   }else if(bodyCircle&&isSine){
    const {cx,cy}=bodyCircle;
    const d=`M${(cx-14).toFixed(1)} ${cy.toFixed(1)} C${(cx-9).toFixed(1)} ${(cy-12).toFixed(1)}, ${(cx-3).toFixed(1)} ${(cy-12).toFixed(1)}, ${cx.toFixed(1)} ${cy.toFixed(1)} C${(cx+3).toFixed(1)} ${(cy+12).toFixed(1)}, ${(cx+9).toFixed(1)} ${(cy+12).toFixed(1)}, ${(cx+14).toFixed(1)} ${cy.toFixed(1)}`;
    lineShapes.push(`<path class="lt-glyph-src" d="${d}"/>`);
   }
   // 4) Arcs
   for(const [x1,y1,x2,y2,x3,y3,x4,y4] of def.arcs){
    tPt(x1,y1);tPt(x2,y2);
    const d=arcToSvgPath(x1,y1,x2,y2,x3,y3,x4,y4,sym.orient,sym.x,sym.y);
    if(d)arcShapes.push(`<path d="${d}" fill="none"/>`);
   }
  }else{
   // Unknown custom symbol fallback box
   const [a,b]=tPt(-24,-24),[c,d]=tPt(24,24);
   bodyShapes.push(`<rect class="lt-body" x="${Math.min(a,c)}" y="${Math.min(b,d)}" width="${Math.abs(c-a)}" height="${Math.abs(d-b)}" rx="6"/>`);
  }
  const minX=xs.length?Math.min(...xs):sym.x-24,maxX=xs.length?Math.max(...xs):sym.x+24;
  const minY=ys.length?Math.min(...ys):sym.y-24,maxY=ys.length?Math.max(...ys):sym.y+24;
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  if(kind==='semi'){
   bodyShapes.unshift(`<circle class="lt-body lt-body-semi" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="30"/>`);
  }
  const shapes=[...bodyShapes,...lineShapes,...arcShapes,...termShapes];
  const shortVal=formatDisplayVal(val,base);
  const probeI=`I(${inst})`;
  parts.push({id:inst,type:sym.type,value:val,probe:probeI,x:cx,y:cy});
  partRecs.push({inst,val,shortVal,kind,shapes,minX,maxX,minY,maxY,cx,cy,probeI});
 }

 // Fixed obstacle lists for collision avoidance
 const partBoxes=partRecs.map(r=>
  r.kind==='semi'
   ?[Math.min(r.minX-6,r.cx-34),Math.min(r.minY-6,r.cy-34),Math.max(r.maxX+6,r.cx+34),Math.max(r.maxY+6,r.cy+34)]
   :[r.minX-6,r.minY-6,r.maxX+6,r.maxY+6]
 );
 const gndBoxes=[];
 const namedFlags=[];
 const dots=[];
 for(const f of parsed.flags){
  if(f.name==='0')gndBoxes.push([f.x-18,f.y-2,f.x+18,f.y+28]);
  else{
   namedFlags.push(f);
   dots.push([f.x-7,f.y-7,f.x+7,f.y+7]);
  }
 }
 const placed=[];
 const obs={placed,partBoxes,gndBoxes,wires:parsed.wires,dots};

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

 // Pass 2: place net probe pills FIRST with leader stems (avoiding parts, wires, grounds, dots, and other pills)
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
  }
 }
 namedFlags.forEach((f,dotIdx)=>{
  const probe=`V(${f.name})`;
  const bh=20;
  const bw=Math.max(38,Math.ceil(estTextWidth(f.name,13.5)+18));
  const fx=f.x,fy=f.y;
  const cands=[
   // Tight cardinal (gap=12)
   {box:[fx-bw/2,fy-12-bh,fx+bw/2,fy-12],pref:0},
   {box:[fx-12-bw,fy-bh/2,fx-12,fy+bh/2],pref:10},
   {box:[fx+12,fy-bh/2,fx+12+bw,fy+bh/2],pref:12},
   {box:[fx-bw/2,fy+12,fx+bw/2,fy+12+bh],pref:22},
   // Tight diagonals
   {box:[fx-12-bw,fy-10-bh,fx-12,fy-10],pref:28},
   {box:[fx+12,fy-10-bh,fx+12+bw,fy-10],pref:30},
   {box:[fx-12-bw,fy+10,fx-12,fy+10+bh],pref:34},
   {box:[fx+12,fy+10,fx+12+bw,fy+10+bh],pref:36},
   // Medium diagonals
   {box:[fx-20-bw,fy-14-bh,fx-20,fy-14],pref:44},
   {box:[fx+20,fy-14-bh,fx+20+bw,fy-14],pref:46},
   {box:[fx-20-bw,fy+14,fx-20,fy+14+bh],pref:50},
   {box:[fx+20,fy+14,fx+20+bw,fy+14+bh],pref:52},
   // Extended cardinal (gap=24)
   {box:[fx-bw/2,fy-24-bh,fx+bw/2,fy-24],pref:60},
   {box:[fx-24-bw,fy-bh/2,fx-24,fy+bh/2],pref:64},
   {box:[fx+24,fy-bh/2,fx+24+bw,fy+bh/2],pref:66},
   {box:[fx-bw/2,fy+24,fx+bw/2,fy+24+bh],pref:72},
   // Far diagonals
   {box:[fx-32-bw,fy-20-bh,fx-32,fy-20],pref:80},
   {box:[fx+32,fy-20-bh,fx+32+bw,fy-20],pref:82},
   {box:[fx-32-bw,fy+20,fx-32,fy+20+bh],pref:86},
   {box:[fx+32,fy+20,fx+32+bw,fy+20+bh],pref:88}
  ];
  let best=cands[0],bestCost=Infinity;
  for(const c of cands){
   const cost=scoreCandidate(c.box,{...obs,ignoreDotIdx:dotIdx})+c.pref;
   if(cost<bestCost){bestCost=cost;best=c;}
  }
  const pill=best.box;
  placed.push(pill);
  const [px1,py1,px2,py2]=pill;
  track(px1,py1);track(px2,py2);
  const [sx,sy]=rectEdgePoint(pill,fx,fy);
  flagEls.push(
   `<g class="lt-net" data-net="${esc(f.name)}" data-probe="${esc(probe)}" tabindex="0" role="button" aria-label="电压探针 ${esc(probe)}">`+
   `<title>点击切换电压探针 ${esc(probe)}</title>`+
   `<rect class="lt-net-hit" x="${(px1-3).toFixed(1)}" y="${(py1-3).toFixed(1)}" width="${(bw+6).toFixed(1)}" height="${(bh+6).toFixed(1)}" rx="8"/>`+
   `<line class="lt-net-stem" x1="${fx}" y1="${fy}" x2="${sx.toFixed(1)}" y2="${sy.toFixed(1)}"/>`+
   `<circle class="lt-net-dot" cx="${fx}" cy="${fy}" r="4.8"/>`+
   `<rect class="lt-net-pill" x="${px1.toFixed(1)}" y="${py1.toFixed(1)}" width="${bw}" height="${bh}" rx="7"/>`+
   `<text class="lt-net-label" x="${((px1+px2)/2).toFixed(1)}" y="${(py1+14.5).toFixed(1)}" text-anchor="middle">${esc(f.name)}</text>`+
   `</g>`
  );
 });

 // Pass 3: place component label blocks (InstName + Value) avoiding all geometry, wires, grounds, dots, pills, and prior labels
 const partEls=[];
 for(const r of partRecs){
  const {inst,val,shortVal,kind,shapes,minX,maxX,minY,maxY,cx,cy,probeI}=r;
  const nameW=estTextWidth(inst,15);
  const valW=shortVal?estTextWidth(shortVal,12.5):0;
  const blkW=Math.ceil(Math.max(nameW,valW)+4);
  const blkH=shortVal?32:16;
  const isHoriz=(maxX-minX)>(maxY-minY)+12;
  const geoMinX=kind==='semi'?Math.min(minX,cx-30):minX;
  const geoMaxX=kind==='semi'?Math.max(maxX,cx+30):maxX;
  const geoMinY=kind==='semi'?Math.min(minY,cy-30):minY;
  const geoMaxY=kind==='semi'?Math.max(maxY,cy+30):maxY;
  const mkRight=(m,dy,pref)=>({box:[geoMaxX+m,cy-blkH/2+dy,geoMaxX+m+blkW,cy+blkH/2+dy],anchor:'start',pref});
  const mkLeft=(m,dy,pref)=>({box:[geoMinX-m-blkW,cy-blkH/2+dy,geoMinX-m,cy+blkH/2+dy],anchor:'end',pref});
  const mkTop=(m,dx,pref)=>({box:[cx-blkW/2+dx,geoMinY-m-blkH,cx+blkW/2+dx,geoMinY-m],anchor:'middle',pref});
  const mkBot=(m,dx,pref)=>({box:[cx-blkW/2+dx,geoMaxY+m,cx+blkW/2+dx,geoMaxY+m+blkH],anchor:'middle',pref});
  const cands=isHoriz?[
   mkTop(10,0,0),mkTop(10,-24,16),mkTop(10,24,16),
   mkBot(10,0,8),mkBot(10,-24,20),mkBot(10,24,20),
   mkRight(10,0,30),mkLeft(10,0,34),
   mkTop(20,0,48),mkTop(20,-28,54),mkTop(20,28,54),
   mkBot(20,0,50),mkBot(20,-28,58),mkBot(20,28,58)
  ]:[
   mkRight(10,0,0),mkRight(10,-18,14),mkRight(10,18,14),
   mkLeft(10,0,10),mkLeft(10,-18,22),mkLeft(10,18,22),
   mkTop(10,0,32),mkBot(10,0,36),
   mkRight(20,0,52),mkRight(20,-22,60),mkRight(20,22,60),
   mkLeft(20,0,56),mkLeft(20,-22,68),mkLeft(20,22,68),
   mkTop(10,-28,72),mkTop(10,28,72),mkBot(10,-28,78),mkBot(10,28,78)
  ];
  let best=cands[0],bestCost=Infinity;
  for(const c of cands){
   const cost=scoreCandidate(c.box,obs)+c.pref;
   if(cost<bestCost){bestCost=cost;best=c;}
  }
  const [bx1,by1,bx2,by2]=best.box;
  placed.push(best.box);
  track(bx1,by1);track(bx2,by2);
  const tx=best.anchor==='start'?bx1+2:best.anchor==='end'?bx2-2:(bx1+bx2)/2;
  const anchorAttr=best.anchor==='start'?'':` text-anchor="${best.anchor}"`;
  const ty1=by1+13.5,ty2=by1+29;
  const hitMinX=Math.min(geoMinX-10,bx1-4);
  const hitMaxX=Math.max(geoMaxX+10,bx2+4);
  const hitMinY=Math.min(geoMinY-10,by1-4);
  const hitMaxY=Math.max(geoMaxY+10,by2+4);
  partEls.push(
   `<g class="lt-part lt-kind-${kind}" data-part="${esc(inst)}" data-probe-current="${esc(probeI)}" tabindex="0" role="button" aria-label="${esc(inst+(val?' '+val:''))}">`+
   `<title>${esc(inst+(val?' · '+val:''))}（点击选中 / 查看电流 ${esc(probeI)}）</title>`+
   `<rect class="lt-part-hit" x="${hitMinX.toFixed(1)}" y="${hitMinY.toFixed(1)}" width="${(hitMaxX-hitMinX).toFixed(1)}" height="${(hitMaxY-hitMinY).toFixed(1)}" rx="8"/>`+
   `<g class="lt-part-geo">${shapes.join('')}</g>`+
   `<text class="lt-part-name" x="${tx.toFixed(1)}" y="${ty1.toFixed(1)}"${anchorAttr}>${esc(inst)}</text>`+
   (shortVal?`<text class="lt-part-val" x="${tx.toFixed(1)}" y="${ty2.toFixed(1)}"${anchorAttr}>${esc(shortVal)}</text>`:'')+
   `</g>`
  );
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
  `<defs><pattern id="lt-grid-${digest.slice(0,8)}" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#cbd5e1" stroke-width="0.8" opacity="0.65"/></pattern></defs>`+
  `<style>`+
  `.lt-asc-svg{display:block;width:100%;height:100%;max-height:100%;font-family:system-ui,-apple-system,Segoe UI,sans-serif;user-select:none}`+
  `.lt-wire{stroke:#475569;stroke-width:2.6;stroke-linecap:round;fill:none}`+
  `.lt-wire-gnd{stroke:#94a3b8}`+
  `.lt-wire-hit{stroke:transparent;stroke-width:14;cursor:pointer;pointer-events:stroke}`+
  `.lt-wire-net{cursor:pointer}.lt-wire-net:hover .lt-wire-named,.lt-wire-net.probe-on .lt-wire-named{stroke:#0d9488;stroke-width:3.6}`+
  `.lt-junc{fill:#334155;pointer-events:none}.lt-gnd line{stroke:#64748b;stroke-width:2.4;stroke-linecap:round;pointer-events:none}`+
  `.lt-part{cursor:pointer;outline:none}.lt-part-hit{fill:transparent;stroke:transparent;pointer-events:all}`+
  `.lt-part-geo{stroke:#1e293b;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;fill:none}`+
  `.lt-body{fill:#ffffff;stroke:#1e293b;stroke-width:2.4}`+
  `.lt-body-src{fill:#fffbeb;stroke:#d97706;stroke-width:2.5}`+
  `.lt-body-cur{fill:#f0fdfa;stroke:#0d9488;stroke-width:2.5}`+
  `.lt-body-sw{fill:#eef2ff;stroke:#4f46e5;stroke-width:2.5}`+
  `.lt-body-semi{fill:#f5f3ff;stroke:#8b5cf6;stroke-width:1.6}`+
  `.lt-body-diode{fill:#f0fdfa;stroke:#0f766e;stroke-width:2.2}`+
  `.lt-glyph-dc{stroke:#b45309;stroke-width:2.8;stroke-linecap:round}`+
  `.lt-glyph-src{stroke:#b45309;stroke-width:2.6;fill:none;stroke-linecap:round;stroke-linejoin:round}`+
  `.lt-glyph-cur{stroke:#0f766e;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}`+
  `.lt-glyph-sw{stroke:#4338ca;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}`+
  `.lt-term-sw{fill:#ffffff;stroke:#4338ca;stroke-width:2.2}`+
  `.lt-term-dot{fill:#ffffff;stroke:#1e293b;stroke-width:2}`+
  `.lt-part:hover .lt-part-hit,.lt-part:focus-visible .lt-part-hit{fill:rgba(13,148,136,.08);stroke:#0d9488;stroke-width:1.4;stroke-dasharray:5 4}`+
  `.lt-part.active .lt-part-geo,.lt-part.probe-on .lt-part-geo,.lt-part.active .lt-body,.lt-part.probe-on .lt-body{stroke:#d97706}`+
  `.lt-part.active .lt-part-hit,.lt-part.probe-on .lt-part-hit{fill:rgba(217,119,6,.09);stroke:#d97706;stroke-width:1.8}`+
  `.lt-part-name{fill:#0f172a;font-size:15px;font-weight:650;paint-order:stroke;stroke:#f8fafc;stroke-width:3.5px;stroke-linejoin:round}`+
  `.lt-part-val{fill:#475569;font-size:12.5px;font-weight:500;paint-order:stroke;stroke:#f8fafc;stroke-width:3.2px;stroke-linejoin:round}`+
  `.lt-net{cursor:pointer;outline:none}.lt-net-hit{fill:transparent;stroke:transparent;pointer-events:all}`+
  `.lt-net-stem{stroke:#60a5fa;stroke-width:1.8;stroke-linecap:round;pointer-events:none}`+
  `.lt-net-dot{fill:#0d9488}`+
  `.lt-net-pill{fill:#eff6ff;stroke:#93c5fd;stroke-width:1.6;pointer-events:all}`+
  `.lt-net-label{fill:#1d4ed8;font-size:13.5px;font-weight:650}`+
  `.lt-net:hover .lt-net-stem,.lt-net:focus-visible .lt-net-stem{stroke:#2563eb;stroke-width:2.2}`+
  `.lt-net:hover .lt-net-pill,.lt-net:focus-visible .lt-net-pill{fill:#dbeafe;stroke:#2563eb;stroke-width:2.2}`+
  `.lt-net.probe-on .lt-net-stem{stroke:#0d9488;stroke-width:2.2}`+
  `.lt-net.probe-on .lt-net-pill{fill:#0d9488;stroke:#0f766e;stroke-width:2.4}`+
  `.lt-net.probe-on .lt-net-label{fill:#ffffff}`+
  `</style>`+
  `<rect x="${Math.round(minX)}" y="${Math.round(minY)}" width="${vw}" height="${vh}" rx="12" fill="#f8fafc" pointer-events="none"/>`+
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
