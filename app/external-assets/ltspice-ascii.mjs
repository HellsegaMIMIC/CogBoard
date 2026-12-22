// ASCII RAW parser for local Windows LTspice transient runs.
// Accepts only real, unstepped ASCII transient data; never binary or stepped sweeps.
const fail=(code,message)=>{throw Object.assign(Error(message),{code})};
const asciiNumber=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function decimal(s){
 if(typeof s!=='string'||s.length>50||!asciiNumber.test(s))fail('LTSPICE_BAD_VALUE','LTspice ASCII 采样包含无效数值');
 const v=+s;if(!Number.isFinite(v)||Math.abs(v)>1e6)fail('LTSPICE_BAD_VALUE','LTspice ASCII 采样超出允许范围');
 return v;
}
function text(data,maxBytes=4*1024*1024){
 if(typeof data==='string'){
  if(data.length>maxBytes)fail('LTSPICE_OUTPUT_SIZE','LTspice ASCII 输出超限');
  return data.replace(/^\uFEFF/,'');
 }
 if(!(data instanceof Uint8Array)||!data.byteLength||data.byteLength>maxBytes)
  fail('LTSPICE_OUTPUT_SIZE','LTspice ASCII 输出为空或超限');
 const big=data[0]===254&&data[1]===255;
 const little=data[0]===255&&data[1]===254||data[1]===0&&data[3]===0;
 try{return new TextDecoder(big?'utf-16be':little?'utf-16le':'utf-8',{fatal:true}).decode(data)}
 catch{fail('LTSPICE_BAD_FORMAT','LTspice 的 RAW 不是受支持的 ASCII 数据')}
}
export function parseLtspiceAscii(data){
 const s=text(data,2*1024*1024).replace(/\r\n?/g,'\n');
 if(/\x00/.test(s)||/^Binary:/im.test(s))fail('LTSPICE_BAD_FORMAT','LTspice 的 RAW 为二进制或含非法字段；需要 ASCII');
 const vars=/^Variables:[ \t]*$/im.exec(s),values=/^Values:[ \t]*$/im.exec(s);
 if(!vars||!values||vars.index>=values.index)fail('LTSPICE_BAD_FORMAT','LTspice RAW 缺少 Variables 或 Values 区段');
 const header=s.slice(0,vars.index);
 const varCount=/^No\.\s*Variables:\s*(\d+)\s*$/im.exec(header);
 const pointCount=/^No\.\s*Points:\s*(\d+)\s*$/im.exec(header);
 const flags=/^Flags:[ \t]*(.*)$/im.exec(header)?.[1]?.trim().toLowerCase().split(/\s+/);
 const plot=/^Plotname:[ \t]*(.*)$/im.exec(header)?.[1]?.trim().toLowerCase();
 if(varCount?.[1]!=='3'||!pointCount||plot!=='transient analysis'||!flags?.includes('real')||flags.includes('complex')||flags.includes('stepped'))
  fail('LTSPICE_BAD_FORMAT','只接受固定三列、实数、非参数扫描的 LTspice 瞬态结果');
 const n=+pointCount[1];if(!Number.isSafeInteger(n)||n<2||n>4096)fail('LTSPICE_OUTPUT_SIZE','LTspice 的采样点数超限（最多 4096）');
 const columns=s.slice(vars.index+vars[0].length,values.index).trim().split('\n').map(l=>l.trim().toLowerCase().split(/\s+/));
 const ids=['time','v(in)','v(out)'];
 if(columns.length!==3||columns.some((c,i)=>c.length<3||c[0]!==String(i)||!ids.includes(c[1])||c[2]!==(c[1]==='time'?'time':'voltage'))||
  new Set(columns.map(c=>c[1])).size!==3||columns[0][1]!=='time')fail('LTSPICE_BAD_FORMAT','LTspice 的通道必须为 time、V(in)、V(out)');
 const out=columns.findIndex(c=>c[1]==='v(out)'),input=columns.findIndex(c=>c[1]==='v(in)');
 const raw=s.slice(values.index+values[0].length).trim().split(/\s+/);
 if(raw.length!==4*n)fail('LTSPICE_BAD_FORMAT','LTspice 采样数量与头部不一致');
 let previous=-Infinity;
 const points=[];
 for(let i=0;i<n;i++){
  const start=i*4;
  if(raw[start]!==String(i))fail('LTSPICE_BAD_FORMAT','LTspice 采样序号不连续');
  const t=decimal(raw[start+1]),a=decimal(raw[start+1+input]),b=decimal(raw[start+1+out]);
  if(t<=previous||t<0||t>0.00600001)fail('LTSPICE_BAD_VALUE','LTspice 样片的时间不是 0–6 ms 的严格递增序列');
  previous=t;points.push({t,values:{in:a,out:b}});
 }
 if(points[0].t>0.0001||points.at(-1).t<0.00599999)fail('LTSPICE_BAD_VALUE','LTspice 未完成整个固定 6 ms 的运行');
 return points;
}
export function parseLtspiceTransient(data,{channelMap,maxDuration=10,maxPoints=1600}){
 const s=text(data,8*1024*1024).replace(/\r\n?/g,'\n');
 if(/\x00/.test(s)||/^Binary:/im.test(s))fail('LTSPICE_BAD_FORMAT','LTspice 的 RAW 为二进制或含非法字段；需要 ASCII');
 const vars=/^Variables:[ \t]*$/im.exec(s),values=/^Values:[ \t]*$/im.exec(s);
 if(!vars||!values||vars.index>=values.index)fail('LTSPICE_BAD_FORMAT','LTspice RAW 缺少 Variables 或 Values 区段');
 const header=s.slice(0,vars.index);
 const varCount=/^No\.\s*Variables:\s*(\d+)\s*$/im.exec(header);
 const pointCount=/^No\.\s*Points:\s*(\d+)\s*$/im.exec(header);
 const flags=/^Flags:[ \t]*(.*)$/im.exec(header)?.[1]?.trim().toLowerCase().split(/\s+/);
 const plot=/^Plotname:[ \t]*(.*)$/im.exec(header)?.[1]?.trim().toLowerCase();
 const nv=Number(varCount?.[1]),np=Number(pointCount?.[1]);
 if(!Number.isSafeInteger(nv)||nv<2||nv>16||!Number.isSafeInteger(np)||np<2||np>120000||
  plot!=='transient analysis'||!flags?.includes('real')||flags.includes('complex')||flags.includes('stepped'))
  fail('LTSPICE_BAD_FORMAT','只接受实数、非参数扫描的 LTspice 瞬态结果');
 const columns=s.slice(vars.index+vars[0].length,values.index).trim().split('\n').map(l=>l.trim().toLowerCase().split(/\s+/));
 if(columns.length!==nv||columns[0]?.[1]!=='time')fail('LTSPICE_BAD_FORMAT','LTspice 通道表头无效');
 const indexById=[];
 for(const [spiceName,outId] of Object.entries(channelMap)){
  const idx=columns.findIndex(c=>c[1]===spiceName.toLowerCase());
  if(idx<1)fail('LTSPICE_BAD_FORMAT','LTspice 缺少预期测点 '+spiceName);
  indexById.push([idx,outId]);
 }
 const raw=s.slice(values.index+values[0].length).trim().split(/\s+/);
 const stride=nv+1;
 if(raw.length!==stride*np)fail('LTSPICE_BAD_FORMAT','LTspice 采样数量与头部不一致');
 const all=[];
 let prev=-Infinity;
 for(let i=0;i<np;i++){
  const start=i*stride;
  if(raw[start]!==String(i))fail('LTSPICE_BAD_FORMAT','LTspice 采样序号不连续');
  const t=decimal(raw[start+1]);
  if(t<0||t>maxDuration*1.01+1e-9)fail('LTSPICE_BAD_VALUE','LTspice 采样时间超出预期范围');
  // LTspice adaptive solver can emit duplicate timestamps at sharp pulse edges; keep strictly increasing.
  if(t<=prev)continue;
  prev=t;
  const row=Object.create(null);
  for(const [idx,outId] of indexById)row[outId]=decimal(raw[start+1+idx]);
  all.push({t,values:row});
 }
 if(all.length<2)fail('LTSPICE_BAD_VALUE','LTspice 有效采样不足');
 if(all.length<=maxPoints)return all;
 // Uniformly decimate while preserving first and last samples.
 const sampled=[all[0]];
 const step=(all.length-1)/(maxPoints-1);
 for(let k=1;k<maxPoints-1;k++){
  const pt=all[Math.round(k*step)];
  if(pt.t>sampled.at(-1).t)sampled.push(pt);
 }
 if(all.at(-1).t>sampled.at(-1).t)sampled.push(all.at(-1));
 return sampled;
}

// The active adapter uses this stricter reader. Legacy parser exports above
// remain only for old evidence replay; no circuit equation is evaluated here.
const unitsByType={voltage:'V',current:'A',device_current:'A',time:'s',frequency:'Hz'};
const numeric=(s)=>{
 if(typeof s!=='string'||s.length>50||!asciiNumber.test(s))fail('LTSPICE_BAD_VALUE','LTspice RAW/LOG 中的数值格式不受支持');
 const v=Number(s);
 if(!Number.isFinite(v)||Math.abs(v)>1e15)fail('LTSPICE_BAD_VALUE','LTspice RAW/LOG 数值非有限或超限');
 return v;
};
const pair=(s)=>{
 const a=s?.split(',');
 if(a?.length!==2)fail('LTSPICE_BAD_FORMAT','交流 RAW 必须保存实部、虚部');
 return a.map(numeric);
};
function rangeMatch(a,b,span) {
 return Math.abs(a-b)<=Math.max(1e-12,Math.abs(span)*1e-7,Math.abs(b)*1e-10);
}
export function parseLtspiceBatch(data,{channelMap,channels,analysis,maxPoints=1200}={}){
 const raw=text(data,8*1024*1024).replace(/\r\n?/g,'\n');
 if(/\x00/.test(raw)||/^Binary:/im.test(raw))fail('LTSPICE_BAD_FORMAT','只支持完整的 ASCII RAW，不支持二进制或多段/扫参文件');
 const vars=/^Variables:[ \t]*$/im.exec(raw),values=/^Values:[ \t]*$/im.exec(raw);
 if(!vars||!values||vars.index>=values.index)fail('LTSPICE_BAD_FORMAT','LTspice RAW 缺少测点表或数据区');
 const h=raw.slice(0,vars.index);
 const read=k=>h.split('\n').find(l=>l.startsWith(k+':'))?.slice(k.length+1).trim();
 const nv=Number(read('No. Variables')),sourceCount=Number(read('No. Points'));
 if(!Number.isSafeInteger(nv)||nv<2||nv>32||!Number.isSafeInteger(sourceCount)||sourceCount<2||sourceCount>120000)
  fail('LTSPICE_OUTPUT_SIZE','LTspice RAW 测点列或点数超限');
 const ac=analysis?.kind==='ac',axis=ac?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:'s'};
 if(!analysis||!['ac','transient'].includes(analysis.kind)||!Number.isFinite(analysis.start)||!Number.isFinite(analysis.end)||analysis.end<=analysis.start||analysis.start<0||
     !Number.isSafeInteger(maxPoints)||maxPoints<2||maxPoints>4096)fail('LTSPICE_TEMPLATE','此登记案例的分析设置无效');
 const flags=read('Flags')?.toLowerCase().split(/\s+/)??[];
 const expectedPlot=ac?'ac analysis':'transient analysis';
 if(read('Plotname')?.toLowerCase()!==expectedPlot||!flags.includes(ac?'complex':'real')||flags.includes(ac?'real':'complex')||flags.includes('stepped'))
  fail('LTSPICE_BAD_FORMAT','LTspice RAW 的分析类型或复数表示与登记案例不符');
 const columns=raw.slice(vars.index+vars[0].length,values.index).trim().split('\n').map(l=>l.trim().toLowerCase().split(/\s+/));
 if(columns.length!==nv||columns.some((c,i)=>c.length<3||c[0]!==String(i))||columns[0][1]!==axis.kind||columns[0][2]!==axis.kind||
     new Set(columns.map(c=>c[1])).size!==nv)
  fail('LTSPICE_BAD_FORMAT','LTspice RAW 列编号、横轴或测点名称无效');
 const mapped=Object.entries(channelMap??{}).map(([sp,id])=>{
  const ix=columns.findIndex(f=>f[1]===sp.toLowerCase()),ch=channels?.find(c=>c.id===id);
  if(ix<1||!ch||unitsByType[columns[ix][2]]!==ch.unit)fail('LTSPICE_BAD_FORMAT','LTspice RAW 缺失登记测点或单位不匹配');
  return [ix,id];
 });
 if(!mapped.length||mapped.length!==channels?.length||new Set(mapped.map(([,k])=>k)).size!==channels.length)
  fail('LTSPICE_TEMPLATE','案例测点登记无效');
 const tokens=raw.slice(values.index+values[0].length).trim().split(/\s+/);
 const stride=nv+1;
 if(tokens.length!==stride*sourceCount||analysis.points!==undefined&&sourceCount!==analysis.points)
  fail('LTSPICE_BAD_FORMAT','包含截断、重复或与登记点数不符的 RAW 数据');
 const all=[],extrema=Object.create(null);
 let previous=-Infinity,duplicates=0;
 for(let i=0;i<sourceCount;i++){
  const at=i*stride;
  if(tokens[at]!==String(i))fail('LTSPICE_BAD_FORMAT','RAW 的采样序号不连续');
  const row=tokens.slice(at+1,at+stride).map(ac?pair:numeric); // validate even unplotted columns
  if(ac&&row[0][1]!==0)fail('LTSPICE_BAD_FORMAT','交流频率轴包含非零虚部');
  const t=ac?row[0][0]:row[0];
  if(t<0||t<previous||ac&&t===previous)fail('LTSPICE_BAD_VALUE','RAW 的采样轴重复、逆序或无效');
  const item={t,values:Object.create(null),...(ac?{complex:Object.create(null)}:{})};
  for(const [ix,id] of mapped){
   const p=row[ix],v=ac?Math.hypot(...p):p;
   if(!Number.isFinite(v)||Math.abs(v)>1e15)fail('LTSPICE_BAD_VALUE','复数幅值非有限或超限');
   item.values[id]=v;if(ac)item.complex[id]=p;
   const e=extrema[id]??(extrema[id]={min:v,max:v,minAt:t,maxAt:t});
   if(v<e.min){e.min=v;e.minAt=t}
   if(v>e.max){e.max=v;e.maxAt=t}
  }
  // Native transient data can emit two states at the same instant. Keep
  // the last one for the strictly increasing chart, but compute extrema
  // on every raw sample (including the preceding state).
  if(t===previous){all[all.length-1]=item;duplicates++}
  else all.push(item);
  previous=t;
 }
 const start=all[0]?.t,end=all.at(-1)?.t,span=analysis.end-analysis.start;
 if(all.length<2||!rangeMatch(start,analysis.start,span)||!rangeMatch(end,analysis.end,span))
  fail('LTSPICE_BAD_VALUE','LTspice RAW 没有覆盖登记的完整分析区间');
 const keep=new Set([0,all.length-1]);
 if(all.length>maxPoints){
  const m=mapped.length, buckets=Math.floor((maxPoints-2)/(m*2)),n=all.length-2;
  if(!buckets)fail('LTSPICE_TEMPLATE','此案例的展示预算不足以保留全部测点极值');
  for(let k=0;k<buckets;k++){
   const l=1+Math.floor(k*n/buckets),r=1+Math.floor((k+1)*n/buckets);
   for(const [,id] of mapped){
    let lo=l,hi=l;
    for(let j=l+1;j<r;j++){
     if(all[j].values[id]<all[lo].values[id])lo=j;
     if(all[j].values[id]>all[hi].values[id])hi=j;
    }
    keep.add(lo);keep.add(hi);
   }
  }
  // Fill any remaining budget with a uniform pass, then walk forward.
  // Neither step discards bucket extrema, and both keep the raw times.
  for(let k=1;k<maxPoints-1&&keep.size<maxPoints;k++)keep.add(Math.round(k*(all.length-1)/(maxPoints-1)));
  for(let k=1;keep.size<maxPoints;k++)keep.add(k);
 }
 const points=all.length<=maxPoints?all:[...keep].sort((a,b)=>a-b).map(i=>all[i]);
 return {points,result:{analysis:analysis.kind,axis,sourceCount,pointCount:points.length,duplicates,start,end,extrema,
   complete:true,extremaSource:'ltspice-raw-samples',...(ac?{complexRepresentation:'linear-magnitude-with-real-imaginary'}:{})}};
}

// Parse only registration-listed .meas names; discard all paths, solver
// printouts and environment text. The unit comes from the trusted definition.
export function parseLtspiceLog(data,measurements={}){
 const s=text(data,1024*1024).replace(/\r\n?/g,'\n');
 const engine=/^LTspice\s+[0-9][0-9.A-Za-z_-]*(?:\s+for\s+(?:Windows|macOS))?[ \t]*$/im.exec(s)?.[0]?.trim();
 if(!engine||/\x00/.test(s)||/^\s*(?:fatal error|simulation aborted|error on line|singular matrix[:.]?\s*$)/im.test(s))
  fail('LTSPICE_LOG_FORMAT','LTspice 日志缺少版本或报告仿真失败');
 const entries=Object.entries(measurements),num=asciiNumber.source.replace(/^\^|\$$/g,'');
 if(entries.length>24)fail('LTSPICE_TEMPLATE','案例日志测量说明超限');
 const meas=entries.map(([id,ch])=>{
  if(!/^[a-z][a-z0-9_]{0,39}$/i.test(id)||typeof ch?.unit!=='string'||ch.unit.length>16)
   fail('LTSPICE_TEMPLATE','案例的测量名称或单位登记无效');
  const lines=[...s.matchAll(new RegExp('^\\s*'+id+'(?:\\s*:\\s*[^=\\n]{1,120})?\\s*=\\s*('+num+')(?=[ \\t]|$)[^\\n]*$','gim'))];
  if(lines.length!==1)fail('LTSPICE_LOG_MEAS','日志测量缺失、失败或重复：'+id);
  return {id,label:String(ch.label??id).slice(0,80),value:numeric(lines[0][1]),unit:ch.unit,source:'ltspice-log'};
 });
 return {engine,meas};
}

// Generic parser for controlled workspace .asc simulations (auto-detects
// transient vs AC, extracts all voltage/current channels and any .meas results).
function makeChannelId(spiceName,used){
 const raw=spiceName.toLowerCase().replace(/^v\(([^)]+)\)$/,'$1').replace(/^i\(([^)]+)\)$/,'i_$1')
  .replace(/[^a-z0-9_]+/g,'_').replace(/^_+|_+$/g,'');
 let base=/^[a-z]/.test(raw)?raw:'ch_'+raw;
 base=base.slice(0,40)||'ch';
 let id=base,k=2;
 while(used.has(id))id=base.slice(0,36)+'_'+k++;
 used.add(id);
 return id;
}

export function parseLtspiceGenericBatch(data,{maxPoints=1200,maxChannels=16}={}){
 const raw=text(data,8*1024*1024).replace(/\r\n?/g,'\n');
 if(/\x00/.test(raw)||/^Binary:/im.test(raw))fail('LTSPICE_BAD_FORMAT','只支持完整的 ASCII RAW，不支持二进制文件');
 const vars=/^Variables:[ \t]*$/im.exec(raw),values=/^Values:[ \t]*$/im.exec(raw);
 if(!vars||!values||vars.index>=values.index)fail('LTSPICE_BAD_FORMAT','LTspice RAW 缺少测点表或数据区');
 const h=raw.slice(0,vars.index);
 const read=k=>h.split('\n').find(l=>l.startsWith(k+':'))?.slice(k.length+1).trim();
 const nv=Number(read('No. Variables')),sourceCount=Number(read('No. Points'));
 if(!Number.isSafeInteger(nv)||nv<2||nv>64||!Number.isSafeInteger(sourceCount)||sourceCount<2||sourceCount>120000)
  fail('LTSPICE_OUTPUT_SIZE','LTspice RAW 测点列或点数超限');
 const flags=read('Flags')?.toLowerCase().split(/\s+/)??[];
 const plot=read('Plotname')?.toLowerCase()??'';
 if(flags.includes('stepped'))fail('LTSPICE_BAD_FORMAT','暂不支持多步 .step 扫描结果');
 const ac=plot==='ac analysis';
 if(!ac&&plot!=='transient analysis')fail('LTSPICE_BAD_FORMAT','当前仅支持瞬态 (.tran) 与交流扫频 (.ac) 分析');
 if(!flags.includes(ac?'complex':'real')||flags.includes(ac?'real':'complex'))fail('LTSPICE_BAD_FORMAT','RAW 数据实复标志与分析类型不符');
 const axis=ac?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:'s'};
 const rawCols=raw.slice(vars.index+vars[0].length,values.index).trim().split('\n').map(l=>l.trim().split(/\s+/));
 if(rawCols.length!==nv||rawCols.some((c,i)=>c.length<3||c[0]!==String(i))||rawCols[0][1].toLowerCase()!==axis.kind||
    rawCols[0][2].toLowerCase()!==axis.kind||new Set(rawCols.map(c=>c[1].toLowerCase())).size!==nv)
  fail('LTSPICE_BAD_FORMAT','LTspice RAW 横轴或测点列格式无效');
 const used=new Set(),channels=[],mapped=[];
 for(let ix=1;ix<nv;ix++){
  const origName=rawCols[ix][1],colType=rawCols[ix][2].toLowerCase();
  const unit=unitsByType[colType];
  if(!unit||(unit!=='V'&&unit!=='A'))continue;
  if(channels.length>=maxChannels)break;
  const id=makeChannelId(origName,used);
  channels.push({id,label:origName,spice:origName,unit,...(ac?{complex:true}:{})});
  mapped.push([ix,id]);
 }
 if(!channels.length)fail('LTSPICE_BAD_FORMAT','LTspice RAW 中未找到可用的电压或电流测点');
 const tokens=raw.slice(values.index+values[0].length).trim().split(/\s+/);
 const stride=nv+1;
 if(tokens.length!==stride*sourceCount)fail('LTSPICE_BAD_FORMAT','LTspice RAW 采样数据不完整');
 const all=[],extrema=Object.create(null);
 let previous=-Infinity,duplicates=0;
 for(let i=0;i<sourceCount;i++){
  const at=i*stride;
  if(tokens[at]!==String(i))fail('LTSPICE_BAD_FORMAT','RAW 的采样序号不连续');
  const row=tokens.slice(at+1,at+stride).map(ac?pair:numeric);
  if(ac&&row[0][1]!==0)fail('LTSPICE_BAD_FORMAT','交流频率轴包含非零虚部');
  const t=ac?row[0][0]:row[0];
  if(t<0||t<previous||ac&&t===previous)fail('LTSPICE_BAD_VALUE','RAW 的采样轴无效');
  const item={t,values:Object.create(null),...(ac?{complex:Object.create(null)}:{})};
  for(const [ix,id] of mapped){
   const p=row[ix],v=ac?Math.hypot(...p):p;
   if(!Number.isFinite(v)||Math.abs(v)>1e15)fail('LTSPICE_BAD_VALUE','采样数值超限');
   item.values[id]=v;if(ac)item.complex[id]=p;
   const e=extrema[id]??(extrema[id]={min:v,max:v,minAt:t,maxAt:t});
   if(v<e.min){e.min=v;e.minAt=t}
   if(v>e.max){e.max=v;e.maxAt=t}
  }
  if(t===previous){all[all.length-1]=item;duplicates++}
  else all.push(item);
  previous=t;
 }
 if(all.length<2)fail('LTSPICE_BAD_VALUE','有效采样点不足');
 const limit=ac?4096:Math.min(maxPoints,1200);
 const keep=new Set([0,all.length-1]);
 if(all.length>limit){
  const m=Math.max(1,mapped.length),buckets=Math.max(1,Math.floor((limit-2)/(m*2))),n=all.length-2;
  for(let k=0;k<buckets;k++){
   const l=1+Math.floor(k*n/buckets),r=1+Math.floor((k+1)*n/buckets);
   for(const [,id] of mapped){
    let lo=l,hi=l;
    for(let j=l+1;j<r;j++){
     if(all[j].values[id]<all[lo].values[id])lo=j;
     if(all[j].values[id]>all[hi].values[id])hi=j;
    }
    keep.add(lo);keep.add(hi);
   }
  }
  for(let k=1;k<limit-1&&keep.size<limit;k++)keep.add(Math.round(k*(all.length-1)/(limit-1)));
  for(let k=1;keep.size<limit;k++)keep.add(k);
 }
 const points=all.length<=limit?all:[...keep].sort((a,b)=>a-b).map(i=>all[i]);
 return {channels,points,result:{analysis:ac?'ac':'transient',axis,sourceCount,pointCount:points.length,duplicates,
  start:all[0].t,end:all.at(-1).t,extrema,complete:true,extremaSource:'ltspice-raw-samples',
  ...(ac?{complexRepresentation:'linear-magnitude-with-real-imaginary'}:{})}};
}

// Only accept results declared in the generated deck. LTspice can print
// "name: expression=value" or just "name=value FROM ... TO ...".
export function parseLtspiceGenericLog(data,netlist){
 const {engine}=parseLtspiceLog(data);
 const declared=new Map(),seen=new Set(),meas=[];
 const deck=text(netlist,256*1024);
 for(const line of deck.split(/\r?\n/)){
  const d=/^\s*\.meas(?:ure)?\s+(?:(?:ac|tran|dc|op|noise|tf)\s+)?([a-z][a-z0-9_]{0,39})\s+/i.exec(line);
  if(!d)continue;
  const key=d[1].toLowerCase();
  if(declared.has(key)||declared.size>=24)fail('LTSPICE_LOG_MEAS','工作区测量名称重复或超过 24 项');
  declared.set(key,d[1]);
 }
 const num=asciiNumber.source.slice(1,-1);
 const result=new RegExp('^\\s*([a-z][a-z0-9_]{0,39})\\s*(?::\\s*([^=]{1,120}))?=\\s*('+num+')'+
  '(?:\\s*([a-zµμΩ°%][a-z0-9µμΩ°%/^.-]{0,15}))?\\s*$','i');
 for(const line of text(data,1024*1024).split(/\r?\n/)){
  const m=result.exec(line.replace(/\s+(?:FROM|AT|TO)\s+.*$/i,''));
  if(!m)continue;
  const key=m[1].toLowerCase(),id=declared.get(key);
  if(!id)continue;
  if(seen.has(key))fail('LTSPICE_LOG_MEAS','日志测量重复：'+id);
  seen.add(key);
  // Empty unit means unspecified, including ratios and time differences.
  meas.push({id,label:id,expression:m[2]?.trim()??'',value:numeric(m[3]),unit:m[4]??'',source:'ltspice-log'});
 }
 return {engine,meas,missingMeasurements:[...declared].filter(([k])=>!seen.has(k)).map(([,id])=>id)};
}
