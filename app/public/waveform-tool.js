// Local, typed data only. No code, fetch, service or DOM needed to parse a file.
const TIME = Object.freeze({s:1,ms:1e-3,us:1e-6});
const VALUE = new Set(['V','mV','uV','A','mA','uA','W','mW','Hz','kHz','K','°C','1']);
const KIND = Object.freeze({synthetic:'合成样例（非实测）',imported:'导入 CSV（未经实测核验）',measurement:'用户标注实测（未经核验）'});
const FIXTURE_HASH = '7fe9c67fa4e805a1659688fa5107ee4451db5329b19247f25455995db52a789b';
const fullHash = /^[a-f0-9]{64}$/;
const numeric = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[+-]?[0-9]+)?$/i;
const token = /^[\p{L}\p{N}_.（）()+ \-]{1,40}$/u;
const finite = v => typeof v==='number' && Number.isFinite(v) && Math.abs(v)<=1e12;
export const WAVEFORM_LIMITS = Object.freeze({bytes:512*1024,points:4096,maxAbs:1e12});
const fail=(code,message)=>{const e=new TypeError(message);e.code=code;throw e};
const deepCopy = x => structuredClone(x);
const own=(obj,key)=>Object.hasOwn(obj,key);
const safeLabel=(value,limit)=>typeof value==='string' && value.trim()===value && value.length>0 && value.length<=limit && !/[\x00-\x1F\x7F<>&:\/\\]/.test(value);
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function keys(x,allowed,label){
 if(!x||Object.getPrototypeOf(x)!==Object.prototype||Reflect.ownKeys(x).some(k=>typeof k!=='string'||!allowed.includes(k)||!Object.hasOwn(Object.getOwnPropertyDescriptor(x,k),'value')))
  fail('BAD_SNAPSHOT',label+'字段无效');
}
const normalizeUnit=s=>s.replace(/[\u00b5\u03bc]/g,'u');
function axisUnit(header,label){
 // Both time_s / B_V, and quoted "time [ms]" / "CH1 (mV)".
 const m=/^(.+?)\s*(?:_([A-Za-z0-9\u00b5\u03bc°]+)|\[([A-Za-z0-9\u00b5\u03bc°]+)\]|\(([A-Za-z0-9\u00b5\u03bc°]+)\))$/.exec(header.trim());
 if(!m)fail('MISSING_UNIT',label+'表头应含单位，例如 time_s,B_V');
 const name=m[1].trim(),unit=normalizeUnit(m[2]??m[3]??m[4]);
 if(!token.test(name))fail('BAD_HEADER',label+'名称无效；允许 1–40 字的字母、数字和普通标点');
 return {name,unit};
}
function readRow(line,index){
 // A data cell cannot span lines: neither the unit vocabulary nor a finite
 // number allows a line break. Reject it rather than silently joining data.
 const row=[];
 let i=0;
 do{
  let cell='';
  if(line[i]==='"'){
   let closed=false;
   while(++i<line.length){
    if(line[i]==='"'){
     if(line[i+1]==='"'){cell+='"';i++;continue}
     closed=true;i++;break
    }
    cell+=line[i];
   }
   if(!closed || (i<line.length&&line[i]!==','))fail('BAD_CSV','CSV 第 '+index+' 行的引号不匹配');
  }else{
   const end=line.indexOf(',',i);
   cell=line.slice(i,end<0?line.length:end);i=end<0?line.length:end;
   if(cell.includes('"'))fail('BAD_CSV','CSV 第 '+index+' 行引号有误');
  }
  row.push(cell.trim());
  if(i===line.length)break;
  i++;
 }while(i<=line.length&&row.length<3);
 if(row.length!==2)fail('BAD_COLUMNS','CSV 第 '+index+' 行应恰有两列');
 return row;
}
function numberCell(s,line){
 if(s.length>82||!numeric.test(s))fail('BAD_NUMBER','CSV 第 '+line+' 行含空值或非有限数值');
 const n=Number(s);
 if(!finite(n))fail('BAD_NUMBER','CSV 第 '+line+' 行数值超限，须为 ±1e12 内的有限数');
 // Reject values that underflow away, rather than recording a physical zero.
 if(n===0&&/[1-9]/.test(s.split(/[eE]/)[0]))fail('BAD_NUMBER','CSV 第 '+line+' 行数值低于双精度范围');
 return n===0?0:n;
}
export function validateWaveformSnapshot(snapshot){
 keys(snapshot,['timeUnit','valueUnit','channel','samples','source'],'采样快照');
 if(typeof snapshot.timeUnit!=='string'||!own(TIME,snapshot.timeUnit)||!VALUE.has(snapshot.valueUnit)||typeof snapshot.channel!=='string'||!token.test(snapshot.channel))
  fail('BAD_UNITS','时间单位须为 s、ms 或 us；采样值须带受支持单位，且注明通道');
 const s=snapshot.source;
 keys(s,['kind','name','runId','importedAt','sha256'],'采样来源');
 if(typeof s.kind!=='string'||!own(KIND,s.kind)||!safeLabel(s.name,120)||!safeLabel(s.runId,80)||
   typeof s.importedAt!=='string'||!Number.isFinite(Date.parse(s.importedAt))||
   !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s.importedAt)||
   (s.sha256!==undefined&&(typeof s.sha256!=='string'||!fullHash.test(s.sha256))))
  fail('BAD_SOURCE','采样快照的来源、运行标识、日期或摘要无效');
 if(!Array.isArray(snapshot.samples) || snapshot.samples.length===0 || snapshot.samples.length>WAVEFORM_LIMITS.points)
  fail('POINT_LIMIT','采样数须在 1–4096 点之间');
 let previous=-Infinity;
 for(let i=0;i<snapshot.samples.length;i++){
  const p=snapshot.samples[i];
  if(!Array.isArray(p)||p.length!==2||!finite(p[0])||!finite(p[1]))
   fail('BAD_NUMBER','第 '+(i+1)+' 点不含两个有效有限数值');
  if(p[0]<=previous)fail('TIME_ORDER','第 '+(i+1)+' 点时间未严格递增；禁止重排或覆盖原始采样');
  previous=p[0];
 }
 return snapshot;
}
export function importWaveformCSV(text,options={}){
 if(typeof text!=='string'||text.length>WAVEFORM_LIMITS.bytes||new TextEncoder().encode(text).byteLength>WAVEFORM_LIMITS.bytes)
  fail('BYTE_LIMIT','CSV 本地导入上限 512 KiB');
 if(text.includes('\u0000')||text.includes('\uFFFD'))fail('BAD_CSV','CSV 须为 UTF-8 纯文本');
 const lines=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trimEnd().split('\n');
 if(lines.length-1>WAVEFORM_LIMITS.points)fail('POINT_LIMIT','采样数不得超过 4096 点');
 if(lines.length<2)fail('BAD_CSV','CSV 需要含单位的表头，后接至少一个采样点');
 const raw=readRow(lines[0],1);
 const time=axisUnit(raw[0],'时间'),value=axisUnit(raw[1],'采样');
 if(!/^(?:t|time|时间)$/i.test(time.name)||!own(TIME,time.unit)||!VALUE.has(value.unit))
  fail('BAD_UNITS','时间列使用 time_s、time_ms 或 time_us 等，采样列注明单位，如 B_V');
 const samples=lines.slice(1).map((line,i)=>readRow(line,i+2).map(x=>numberCell(x,i+2)));
 const name=options.name??'本地采样.csv';
 const importedAt=options.importedAt??new Date().toISOString();
 const runId=options.runId??'csv-'+crypto.randomUUID();
 const source={kind:options.kind??'imported',name,runId,importedAt};
 if(options.sha256!==undefined)source.sha256=options.sha256;
 const snapshot=validateWaveformSnapshot({timeUnit:time.unit,valueUnit:value.unit,channel:value.name,samples,source});
 return {snapshot,displayTimeUnit:time.unit==='s'?'ms':time.unit};
}
export async function importWaveformFile(file){
 if(!file||typeof file.size!=='number'||typeof file.arrayBuffer!=='function')fail('BAD_CSV','请选择本地 CSV 文件');
 if(file.size>WAVEFORM_LIMITS.bytes)fail('BYTE_LIMIT','CSV 本地导入上限 512 KiB');
 const bytes=await file.arrayBuffer();
 if(bytes.byteLength>WAVEFORM_LIMITS.bytes)fail('BYTE_LIMIT','CSV 本地导入上限 512 KiB');
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{fail('BAD_CSV','CSV 无法以 UTF-8 解码，另存为 UTF-8 后重试')}
 const hash=crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('') : undefined;
 // Identity of a bundled teaching trace is established from bytes, never
 // the user's filename. Unknown imports are not declared physical readings.
 const importedAt=new Date().toISOString();
 const raw=String(file.name??'本地采样.csv');
 const name=raw.replace(/[\x00-\x1F\x7F<>&:\/\\]/g,'_').trim().slice(0,120)||'本地采样.csv';
 return importWaveformCSV(text,{name,importedAt,sha256:hash,kind:hash===FIXTURE_HASH?'synthetic':'imported',
   runId:hash===FIXTURE_HASH?'synthetic-rc-trace-1':'csv-'+crypto.randomUUID()});
}
export function validateWaveform(n){
 if(typeof n.displayTimeUnit!=='string'||!own(TIME,n.displayTimeUnit))fail('BAD_UNITS','横轴显示单位须为 s、ms 或 us');
 validateWaveformSnapshot(n.snapshot);
}
function ports(n){
 return {inputs:[],outputs:[{id:'series',type:'series',label:'采样 · 冻结',unit:n.snapshot?.valueUnit,timeUnit:n.snapshot?.timeUnit,readOnly:true}]};
}
function compute(n){
 validateWaveform(n);
 return {type:'series',value:deepCopy(n.snapshot),unit:n.snapshot.valueUnit,timeUnit:n.snapshot.timeUnit,readOnly:true,provenance:'snapshot'};
}
const pretty=n=>n===0?'0':Math.abs(n)<1e-3||Math.abs(n)>=10000?n.toExponential(3):String(Number(n.toPrecision(6)));
const fmtUnit=u=>u.replace(/^u/,'µ');
function chart(snapshot,displayTimeUnit){
 const p=snapshot.samples;
 const factor=TIME[snapshot.timeUnit]/TIME[displayTimeUnit],first=p[0][0]*factor,last=p.at(-1)[0]*factor;
 let low=Infinity,high=-Infinity;
 for(const [,y] of p){low=Math.min(low,y);high=Math.max(high,y)}
 if(low===high){const width=Math.max(1e-300,Math.abs(low)*0.2,low===0?0.5:0);low-=width;high+=width}
 const dx=last-first,dy=high-low,wx=348,hy=125,x0=76,y0=23;
 const x=a=>x0+(dx?(a*factor-first)/dx*wx:wx/2);
 const y=b=>y0+(high-b)/dy*hy;
 const coords=p.map(([a,b])=>x(a).toFixed(2)+','+y(b).toFixed(2)).join(' ');
 const area=p.length>1?x(p[0][0]).toFixed(2)+',148 '+coords+' '+x(p.at(-1)[0]).toFixed(2)+',148':'';
 const circles=p.length<=40?p.map(([a,b])=>'<circle cx="'+x(a).toFixed(2)+'" cy="'+y(b).toFixed(2)+'" r="3.6" fill="#0d9488" stroke="#ffffff" stroke-width="1.2"><title>'+
   esc(pretty(a*factor)+' '+fmtUnit(displayTimeUnit)+' · '+pretty(b)+' '+fmtUnit(snapshot.valueUnit))+'</title></circle>').join(''):'';
 const xt=(a,label)=>'<text x="'+a+'" y="169" text-anchor="middle">'+esc(label)+'</text>';
 const yt=(b,label)=>'<text x="68" y="'+b+'" text-anchor="end">'+esc(label)+'</text>';
 return '<svg data-waveform-chart role="img" aria-label="'+esc(snapshot.channel+' 采样曲线')+'" width="100%" height="156" viewBox="0 0 450 193">'+
  '<rect x="76" y="23" width="348" height="125" rx="6" fill="#f8fbff" stroke="#dbe6f2"/>'+
  '<path d="M76 54.25H424 M76 85.5H424 M76 116.75H424 M163 23V148 M250 23V148 M337 23V148" fill="none" stroke="#e2ecf5" stroke-dasharray="3 3"/>'+
  '<g fill="#475569" font-size="10.5" font-family="ui-monospace,Consolas,sans-serif">'+yt(27,pretty(high))+yt(89.5,pretty((low+high)/2))+yt(152,pretty(low))+
  (dx?xt(76,pretty(first))+xt(250,pretty((first+last)/2))+xt(424,pretty(last)):xt(250,pretty(first)))+
  '<text x="76" y="15" font-family="system-ui,sans-serif" font-weight="600" fill="#0f172a">'+esc(snapshot.channel+' / '+fmtUnit(snapshot.valueUnit))+'</text><text x="424" y="187" text-anchor="end" font-family="system-ui,sans-serif" fill="#64748b">时间 / '+esc(fmtUnit(displayTimeUnit))+'</text></g>'+
  '<g>'+ (area?'<polygon points="'+area+'" fill="rgba(13,148,136,0.09)"/>':'') +
  '<polyline points="'+coords+'" fill="none" stroke="#0d9488" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>'+circles+'</g></svg>';
}
function render(n){
 const p=n.snapshot;
 if(!p)return '<p role="status">无采样快照，请从本地导入 CSV。</p>';
 const f=TIME[p.timeUnit]/TIME[n.displayTimeUnit];
 const range=pretty(p.samples[0][0]*f)+' 至 '+pretty(p.samples.at(-1)[0]*f)+' '+fmtUnit(n.displayTimeUnit);
 return '<div class="cb-wave-card"><div class="cb-wave-head" data-waveform-source><b>冻结快照</b><span>'+esc(KIND[p.source.kind])+' · '+esc(p.source.name)+'</span></div>'+
  '<div class="cb-wave-stage">'+chart(p,n.displayTimeUnit)+'</div>'+
  '<div class="cb-wave-meta" data-waveform-count>'+esc(p.channel)+' · '+p.samples.length+' 个采样点 · <span data-waveform-range>'+esc(range)+'</span></div>'+
  '<small class="cb-wave-foot">原始时间 '+esc(fmtUnit(p.timeUnit))+' · '+esc(p.source.runId)+' · RC 参数变更不会重写</small></div>';
}
function inspect(n,ctx={}){
 const {snapshot:p,displayTimeUnit}=n;if(!p)return '';
 const f=TIME[p.timeUnit]/TIME[displayTimeUnit], samples=p.samples.length<=24?p.samples:p.samples.slice(0,12).concat(p.samples.slice(-12));
 const examples=samples.map(([time,value],i)=>(i===12&&p.samples.length>24?'<tr><td colspan="2">…</td></tr>':'')+
  '<tr><td>'+esc(pretty(time*f))+'</td><td>'+esc(pretty(value))+'</td></tr>').join('');
 const select='<select data-waveform-units data-prop="displayTimeUnit" '+(n.locked?'disabled':'')+' aria-label="横轴显示单位">'+
  Object.keys(TIME).map(u=>'<option value="'+u+'"'+(u===displayTimeUnit?' selected':'')+'>'+fmtUnit(u)+'</option>').join('')+'</select>';
 return '<section data-waveform-inspect><h3>冻结 CSV 快照</h3><p>'+esc(KIND[p.source.kind])+' · '+esc(p.source.name)+'<br>'+
 '<small>'+esc(p.source.importedAt)+'</small></p>'+
 '<details style="margin-bottom:10px"><summary>来源核对</summary><p style="overflow-wrap:anywhere"><small>'+esc(p.source.runId)+(p.source.sha256?'<br>SHA-256 '+esc(p.source.sha256):'')+'</small></p></details>'+
 '<p><label>横轴显示单位 '+select+'</label><br><small>仅换算读数；原始文件时间为 '+esc(fmtUnit(p.timeUnit))+'，采样不会被其他对象改写。</small></p>'+
 '<div style="overflow-x:auto"><table aria-label="采样读数"><thead><tr><th>时间 ('+esc(fmtUnit(displayTimeUnit))+')</th><th>'+esc(p.channel)+' ('+esc(fmtUnit(p.valueUnit))+')</th></tr></thead><tbody>'+examples+'</tbody></table></div></section>';
}
export const tools = {
 waveform:{
  defaults:()=>({displayTimeUnit:'ms'}),
  validate:validateWaveform,ports,compute,render,inspect,
  signature:n=>[n.snapshot,n.displayTimeUnit],loadUI:()=>waveformUI,
 }
};
export const waveformUI={
 html:render,inspector:inspect,importFile:importWaveformFile,
 file:{accept:'.csv,text/csv',label:'导入采样曲线',maxBytes:WAVEFORM_LIMITS.bytes}
};
