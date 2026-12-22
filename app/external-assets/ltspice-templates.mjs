// Unified LTspice canonical .asc template registry.
// Every built-in circuit has ONE authoritative .asc source file in ./canonical/.
// Changing parameters patches ONLY whitelisted SYMATTR/TEXT lines in that .asc;
// LTspice generates the netlist (-netlist) and runs the simulation (-b -ascii).
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {normalizeLtspiceParams} from '../public/circuit-parameters.js';

const catalog=JSON.parse(readFileSync(new URL('../public/circuit-catalog.json',import.meta.url),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sci=x=>Number(x).toExponential(6);

const trustedAssets=new Set([
 '01.asc','02.asc','03.asc','04.asc','05.asc','06.asc','06-asc.asc',
 '07.asc','08.asc','09.asc','10.asc','11.asc','12.asc',
 'plc-do.asc','plc-di.asc','plc-surge.asc',
 'f01.asc','f02.asc','f03.asc','f04.asc','f05.asc','f06.asc','f07.asc','f08.asc',
 'ltspice-rc.asc','ltspice-rlc-step.asc','ltspice-dual-rc.asc'
]);

const assetCache=new Map();
function readCanonicalAsc(name){
 if(!trustedAssets.has(name))throw Error('LTspice 原理图资源未授权：'+name);
 if(!assetCache.has(name)){
  assetCache.set(name,readFileSync(new URL('./canonical/'+name,import.meta.url)));
 }
 return assetCache.get(name);
}

// Structured .asc patching helpers (operate strictly on exact SYMBOL / TEXT blocks)
function splitBlocks(asc){
 const eol=asc.includes('\r\n')?'\r\n':'\n';
 const lines=asc.replace(/\r\n?/g,'\n').split('\n');
 return {eol,lines};
}
function setSymAttr(asc,instName,attrName,value){
 const {eol,lines}=splitBlocks(asc);
 let inSym=false,symStart=-1,symEnd=-1,found=false;
 for(let i=0;i<=lines.length;i++){
  const l=lines[i]??'';
  const startsBlock=i===lines.length||/^(?:SYMBOL|WIRE|FLAG|IOPIN|TEXT|SHEET|Version|LINE|RECTANGLE|CIRCLE|ARC)\b/.test(l);
  if(startsBlock&&inSym){
   if(found){symEnd=i;break;}
   inSym=false;symStart=-1;
  }
  if(i<lines.length&&l.startsWith('SYMBOL ')){
   inSym=true;symStart=i;found=false;
  }else if(inSym&&l===`SYMATTR InstName ${instName}`){
   found=true;
  }
 }
 if(!found)throw Error(`审定 .asc 缺少元件 ${instName}`);
 const prefix=`SYMATTR ${attrName} `;
 let replaced=false;
 for(let j=symStart;j<symEnd;j++){
  if(lines[j].startsWith(prefix)){lines[j]=prefix+value;replaced=true;break;}
 }
 if(!replaced)lines.splice(symEnd,0,prefix+value);
 return lines.join(eol);
}
function removeSymbol(asc,instName){
 const {eol,lines}=splitBlocks(asc);
 let inSym=false,symStart=-1,found=false;
 for(let i=0;i<=lines.length;i++){
  const l=lines[i]??'';
  const startsBlock=i===lines.length||/^(?:SYMBOL|WIRE|FLAG|IOPIN|TEXT|SHEET|Version|LINE|RECTANGLE|CIRCLE|ARC)\b/.test(l);
  if(startsBlock&&inSym){
   if(found){lines.splice(symStart,i-symStart);return lines.join(eol);}
   inSym=false;symStart=-1;
  }
  if(i<lines.length&&l.startsWith('SYMBOL ')){inSym=true;symStart=i;found=false;}
  else if(inSym&&l===`SYMATTR InstName ${instName}`){found=true;}
 }
 throw Error(`审定 .asc 缺少元件 ${instName}`);
}
function replaceDirective(asc,re,fn){
 if(!re.test(asc))throw Error('审定 .asc 缺少目标 SPICE 指令');
 return asc.replace(re,fn);
}

const patchers={
 '01'(asc,p){
  const {r,c,press}=p;
  const tau=press?r*c*100/(r+100):r*c;
  const dur=Math.max(1e-6,Math.min(2,5.8*tau)),pre=0.08*dur,step=Math.max(dur/800,1e-9);
  const v0=press?3.3:3.3*100/(r+100);
  const ctrl=press?`PULSE(0 3.3 ${sci(pre)} 1n 1n ${sci(dur*2)} ${sci(dur*4)})`:`PULSE(3.3 0 ${sci(pre)} 1n 1n ${sci(dur*2)} ${sci(dur*4)})`;
  const ref=press?`PULSE(3.3 0 ${sci(pre)} 1n 1n ${sci(dur*2)} ${sci(dur*4)})`:`PULSE(0 3.3 ${sci(pre)} 1n 1n ${sci(dur*2)} ${sci(dur*4)})`;
  let out=setSymAttr(asc,'R1','Value',sci(r));
  out=setSymAttr(out,'C1','Value',sci(c));
  out=setSymAttr(out,'C1','SpiceLine',`IC=${sci(v0)}`);
  out=setSymAttr(out,'Vctrl','Value',ctrl);
  out=setSymAttr(out,'Vref','Value',ref);
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)} UIC`);
  return {asc:out,duration:Number(sci(dur))};
 },
 '02'(asc,p){
  const {r,c,press}=p;
  const tau=press?r*c*100/(r+100):r*c;
  const dur=Math.max(1e-6,Math.min(2,5.8*tau)),pre=0.08*dur,step=Math.max(dur/800,1e-9);
  const v0=press?0:3.3*r/(r+100);
  const ctrl=press?`PULSE(0 3.3 ${sci(pre)} 1n 1n ${sci(dur*2)} ${sci(dur*4)})`:`PULSE(3.3 0 ${sci(pre)} 1n 1n ${sci(dur*2)} ${sci(dur*4)})`;
  let out=setSymAttr(asc,'R1','Value',sci(r));
  out=setSymAttr(out,'C1','Value',sci(c));
  out=setSymAttr(out,'C1','SpiceLine',`IC=${sci(v0)}`);
  out=setSymAttr(out,'Vctrl','Value',ctrl);
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)} UIC`);
  return {asc:out,duration:Number(sci(dur))};
 },
 '03'(asc,p,spec){
  let out=asc;
  if(p.bounce!==.004){
   const retime=x=>1+(x-1)*(p.bounce/.004);
   out=replaceDirective(out,/^(SYMATTR Value PWL\()([^\r\n]+)\)$/m,(_,head,v)=>{
    const tokens=v.trim().split(/\s+/);
    for(let i=0;i<tokens.length;i+=2){
     const m=/^(\d+(?:\.\d+)?)m$/.exec(tokens[i]);
     if(m)tokens[i]=sci(retime(Number(m[1]))/1000);
    }
    return head+tokens.join(' ')+')';
   });
   for(const [id,time] of [['close1',1.24],['open1',1.60]]){
    const re=new RegExp(`^(TEXT\\s+[^\\r\\n]+?!\\.meas tran ${id} FIND V\\(sense\\) AT=)[^\\r\\n]+`,'m');
    out=replaceDirective(out,re,(_,anchor)=>anchor+sci(retime(time)/1000));
   }
  }
  if(p.r!==10000)out=setSymAttr(out,'R1','Value',sci(p.r));
  if(p.c!==1e-7)out=setSymAttr(out,'C1','Value',sci(p.c));
  return {asc:out,duration:spec.analysis.end};
 },
 '04'(asc,p,spec){
  let out=asc;
  if(p.r!==510){
   out=setSymAttr(out,'R7','Value',sci(p.r));
   out=setSymAttr(out,'Rsource','Value',sci(p.r));
  }
  return {asc:out,duration:spec.analysis.end};
 },
 '05'(asc,p){
  const {r,c}=p;
  const dur=Math.max(10e-6,Math.min(0.01,10*r*c)),step=Math.max(dur/800,1e-9);
  const va=p.mode==='manual'?(p.a?'3.3':'0'):`PULSE(3.3 0 ${sci(dur*0.1)} 1n 1n ${sci(dur*1.5)} ${sci(dur*3)})`;
  const vb=p.mode==='manual'?(p.b?'3.3':'0'):`PULSE(3.3 0 ${sci(dur*0.3)} 1n 1n ${sci(dur*1.5)} ${sci(dur*3)})`;
  let out=setSymAttr(asc,'VA','Value',va);
  out=setSymAttr(out,'VB','Value',vb);
  out=setSymAttr(out,'Cbus','Value',sci(c));
  out=p.pull?setSymAttr(out,'Rup','Value',sci(r)):removeSymbol(out,'Rup');
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)}`);
  return {asc:out,duration:Number(sci(dur))};
 },
 '06'(asc,p){
  const {r,c,f,wave}=p;
  const T=1/f,dur=3*T,step=Math.max(dur/900,1e-9);
  const src=wave==='sine'?`SINE(1.65 1.65 ${sci(f)})`:
   wave==='pulse'?`PULSE(0 3.3 ${sci(T*0.1)} 10n 10n ${sci(T*0.15)} ${sci(T)})`:
   `PULSE(0 3.3 0 10n 10n ${sci(T*0.5)} ${sci(T)})`;
  let out=setSymAttr(asc,'Vin','Value',src);
  out=setSymAttr(out,'R1','Value',sci(r));
  out=setSymAttr(out,'C1','Value',sci(c));
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)}`);
  return {asc:out,duration:Number(sci(dur))};
 },
 '07'(asc,p){
  const {rb,rc,beta,vin}=p;
  let out=setSymAttr(asc,'Vdrive','Value',`PWL(0 0 2m ${sci(vin)} 4m ${sci(vin)})`);
  out=setSymAttr(out,'RB','Value',sci(rb));
  out=setSymAttr(out,'RC','Value',sci(rc));
  out=setSymAttr(out,'Bcollector','Value',`I=min(${sci(beta)}*V(in,b)/${sci(rb)},max(V(vcc)-0.2,0)/${sci(rc)})`);
  return {asc:out,duration:0.004};
 },
 '08'(asc,p){
  const {r,c,vg}=p;
  const tau=r*c,dur=Math.max(13e-6,Math.min(0.05,13*tau)),step=Math.max(dur/800,1e-9);
  let out=setSymAttr(asc,'Vdrive','Value',`PULSE(0 ${sci(vg)} ${sci(dur*0.08)} 1n 1n ${sci(dur*0.46)} ${sci(dur*2)})`);
  out=setSymAttr(out,'RG','Value',sci(r));
  out=setSymAttr(out,'CG','Value',sci(c));
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)}`);
  return {asc:out,duration:Number(sci(dur))};
 },
 '09'(asc,p){
  const {r,rl,ctr,delay}=p;
  const dur=Math.max(180e-6,delay*12),step=Math.max(dur/900,10e-9);
  let out=setSymAttr(asc,'Vin','Value',`PULSE(0 3.3 ${sci(dur*0.12)} 10n 10n ${sci(dur*0.45)} ${sci(dur*2)})`);
  out=setSymAttr(out,'Rin','Value',sci(r));
  out=setSymAttr(out,'Tdelay','Value',`Z0=50 Td=${sci(delay)}`);
  out=setSymAttr(out,'RL','Value',sci(rl));
  out=setSymAttr(out,'Bphoto','Value',`I=min(max(${sci(ctr)}*V(rx)/${sci(r)},0),max(V(vb)-0.2,0)/${sci(rl)})`);
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)}`);
  return {asc:out,duration:Number(sci(dur))};
 },
 '10'(asc,p){
  const {noise,lo,hi}=p;
  const vt=(lo+hi)/2,vh=(hi-lo)/2;
  let out=setSymAttr(asc,'Bvin','Value',`V=V(tri)+${sci(noise)}*(0.7*sin(6.28318530718*7100*time)+0.3*sin(6.28318530718*11900*time))`);
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.model HYS\b[^\r\n]*/m,(_,preText)=>`${preText}.model HYS SW(Ron=1 Roff=1T Vt=${sci(vt)} Vh=${sci(vh)})`);
  return {asc:out,duration:0.01};
 },
 '11'(asc,p){
  const {l,c,damping}=p;
  const r=2*damping*Math.sqrt(l/c),w0=1/Math.sqrt(l*c);
  const dur=Math.max(1e-4,Math.min(0.2,14*Math.PI/w0)),step=Math.max(dur/1000,1e-8);
  let out=setSymAttr(asc,'R1','Value',sci(r));
  out=setSymAttr(out,'L1','Value',sci(l));
  out=setSymAttr(out,'C1','Value',sci(c));
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)} UIC`);
  return {asc:out,duration:Number(sci(dur)),derivedParams:{r:Number(sci(r))}};
 },
 'plc-do'(asc,p,spec){
  const i0=Number(sci(24/p.r));
  let out=setSymAttr(asc,'L1','Value',sci(p.l));
  out=setSymAttr(out,'L1','SpiceLine',`IC=${sci(i0)} Rser=0`);
  out=setSymAttr(out,'R1','Value',sci(p.r));
  out=setSymAttr(out,'Bfly','Value',`I=${sci(p.flyback)}*max(V(vd,vcc)-0.85,0)/1.5`);
  return {asc:out,duration:spec.analysis.end,derivedParams:{i0}};
 },
 'plc-di'(asc,p,spec){
  let out=setSymAttr(asc,'Vin','Value',`PWL(0 0 5m ${sci(p.vin)} 10m 0)`);
  out=setSymAttr(out,'Rin','Value',sci(p.rin));
  out=setSymAttr(out,'Bphoto','Value',`I=min(max(${sci(p.ctr)}*V(in,led)/${sci(p.rin)},0),max(V(vcc)-0.2,0)/4700)`);
  return {asc:out,duration:spec.analysis.end};
 },
 'plc-surge'(asc,p,spec){
  let out=setSymAttr(asc,'Vsrc','Value',`PULSE(24 ${sci(p.vpeak)} 0.5m 50u 50u 1.5m 10m)`);
  out=setSymAttr(out,'Rsrc','Value',sci(p.rsrc));
  out=setSymAttr(out,'Btvs','Value',`I=${sci(p.tvs)}*max(V(vbus)-31,0)/0.8`);
  return {asc:out,duration:spec.analysis.end};
 },
 'ltspice-dual-rc'(asc,p,spec){
  let out=setSymAttr(asc,'Cleft','SpiceLine',`IC=${sci(p.a)}`);
  out=setSymAttr(out,'Cright','SpiceLine',`IC=${sci(p.b)}`);
  return {asc:out,duration:spec.analysis.end};
 },
 'f01'(asc,p,spec){
  let out=setSymAttr(asc,'V1','Value',sci(p.e));
  out=setSymAttr(out,'Iload','Value',`PULSE(0 ${sci(p.iload)} 1m 50u 50u 3m 6m)`);
  out=setSymAttr(out,'Rret','Value',sci(p.rret));
  return {asc:out,duration:spec.analysis.end};
 },
 'f02'(asc,p,spec){
  let out=setSymAttr(asc,'V1','Value',sci(p.e));
  out=setSymAttr(out,'Ri','Value',sci(p.ri));
  out=setSymAttr(out,'RL','Value',sci(p.rl));
  return {asc:out,duration:spec.analysis.end};
 },
 'f03'(asc,p,spec){
  let out=setSymAttr(asc,'V1','Value',sci(p.e));
  out=setSymAttr(out,'R1','Value',sci(p.r1));
  out=setSymAttr(out,'R2','Value',sci(p.r2));
  out=setSymAttr(out,'RL','Value',sci(p.rl));
  return {asc:out,duration:spec.analysis.end};
 },
 'f04'(asc,p,spec){
  let out=setSymAttr(asc,'V1','Value',sci(p.e));
  out=setSymAttr(out,'R1','Value',sci(p.r));
  out=setSymAttr(out,'R2','Value',sci(p.r));
  out=setSymAttr(out,'R3','Value',sci(p.r));
  out=setSymAttr(out,'Ileak','Value',`PULSE(0 ${sci(p.ileak)} 1m 20u 20u 6m 12m)`);
  return {asc:out,duration:spec.analysis.end};
 },
 'f05'(asc,p,spec){
  let out=setSymAttr(asc,'RL1','Value',sci(p.rl));
  out=setSymAttr(out,'RL2','Value',sci(p.rl));
  out=setSymAttr(out,'RL3','Value',sci(p.rl));
  return {asc:out,duration:spec.analysis.end};
 },
 'f06'(asc,p,spec){
  let out=setSymAttr(asc,'Rp','Value',sci(p.rp));
  out=setSymAttr(out,'Ileak','Value',sci(p.ileak));
  out=setSymAttr(out,'Cbus','Value',sci(p.cbus));
  return {asc:out,duration:spec.analysis.end};
 },
 'f07'(asc,p,spec){
  let out=setSymAttr(asc,'C2','Value',sci(p.c2));
  out=setSymAttr(out,'R1','Value',sci(p.r));
  out=setSymAttr(out,'L1','Value',sci(p.l));
  return {asc:out,duration:spec.analysis.end};
 },
 'f08'(asc,p,spec){
  const {u0,uinf,r,c}=p;
  const tau=r*c,dur=Math.max(1e-5,Math.min(1,5*tau)),step=Math.max(dur/500,1e-8);
  let out=setSymAttr(asc,'Vinf','Value',sci(uinf));
  out=setSymAttr(out,'R1','Value',sci(r));
  out=setSymAttr(out,'C1','Value',sci(c));
  out=setSymAttr(out,'C1','SpiceLine',`IC=${sci(u0)}`);
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.tran\b[^\r\n]*/m,(_,preText)=>`${preText}.tran 0 ${sci(dur)} 0 ${sci(step)} UIC`);
  out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.meas tran u_1tau\b[^\r\n]*/m,(_,preText)=>`${preText}.meas tran u_1tau FIND V(u) AT=${sci(tau)}`);
  const th=(u0<2.31&&uinf>2.31)||(u0>2.31&&uinf<2.31)?2.31:(u0<1.65&&uinf>1.65)||(u0>1.65&&uinf<1.65)?1.65:null;
  if(th!==null){
   const edge=uinf>u0?'RISE=1':'FALL=1';
   out=replaceDirective(out,/^(TEXT\s+[^\r\n]+?!)\.meas tran t_th\b[^\r\n]*/m,(_,preText)=>`${preText}.meas tran t_th TRIG AT=0 TARG V(u)=${th} ${edge}`);
  }else{
   out=out.replace(/^TEXT\s+[^\r\n]+?!\.meas tran t_th\b[^\r\n]*\r?\n?/m,'');
  }
  return {asc:out,duration:Number(sci(dur)),measurements:th===null?{u_1tau:spec.measurements.u_1tau}:spec.measurements,derivedParams:{tau:Number(sci(tau))}};
 }
};

function unitTopology(circuitId){
 if(circuitId==='ltspice-rc')return {kind:'rc',resistanceOhms:1000,capacitanceFarads:1e-6,inputVolts:1};
 if(circuitId==='ltspice-rlc-step')return {kind:'rlc',resistanceOhms:50,inductanceHenries:.01,capacitanceFarads:1e-6,inputVolts:1};
 return undefined;
}

function register(spec,circuitId){
 if(!spec?.id||!spec?.version||!spec?.analysis||!Array.isArray(spec.channels)||!spec.channels.length)
  throw Error('LTspice 目录缺少案例字段');
 const assetName=spec.asset??`${circuitId}.asc`;
 return Object.freeze({...spec,circuitId,asset:assetName,topology:unitTopology(circuitId),build(input={}){
  const effectiveParams=normalizeLtspiceParams(spec,input);
  const rawBytes=readCanonicalAsc(assetName);
  const patcher=patchers[circuitId];
  let ascBytes=rawBytes,duration=spec.analysis.end,derivedParams,measurements=spec.measurements??{};
  if(patcher){
   const patched=patcher(rawBytes.toString('utf8'),effectiveParams,spec);
   ascBytes=Buffer.from(patched.asc,'utf8');
   duration=patched.duration;
   derivedParams=patched.derivedParams;
   measurements=patched.measurements??measurements;
  }
  const analysis={...spec.analysis,...(spec.analysis.kind==='transient'?{end:duration}:{})};
  const source={type:'asc',sha256:sha(ascBytes),text:ascBytes};
  return {netlist:null,duration,source,analysis,effectiveParams,...(derivedParams?{derivedParams}:{}),
   measurements,templateVersion:spec.version};
 }});
}

export const ltspiceCircuitTemplates=Object.freeze([
 ...catalog.circuits.map(c=>register(c.ltspiceSpec,c.id)),
 ...(catalog.foundationCircuits??[]).map(c=>register(c.ltspiceSpec,c.id)),
 ...(catalog.nativeSources??[]).map(sp=>register(sp,sp.circuitId)),
]);
export const templateByCircuitId=id=>ltspiceCircuitTemplates.find(t=>t.circuitId===id||t.id===id);
