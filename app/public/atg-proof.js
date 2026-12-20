// Arithmetic Tensor Geometry · MathBoard 1.4
// Pure computation. Stored config/port data and returned values are plain JSON;
// ephemeral math.js fractions never escape. No renderer, model or private state.
import {math, countCall, mathVersion} from './engine.js';
import {parseExpression} from './expressions.js';
import {teachingGraph} from './legacy-proof-fixture.js';

const fail = message => { throw Error(message) };
const has = (obj,key) => Object.hasOwn(obj,key);
const plain = o => !!o && typeof o==='object' && !Array.isArray(o) &&
  (Object.getPrototypeOf(o)===Object.prototype || Object.getPrototypeOf(o)===null);
function fields(x,allowed,label) {
  if(!plain(x)) fail(label+'须是普通对象');
  for(const k of Object.keys(x)) if(!allowed.includes(k)) fail(label+'含未知字段 '+k.slice(0,30));
}
function nat(x,label,min=0,max=1e12) {
  if(!Number.isSafeInteger(x)||x<min||x>max) fail(label+' 须为 '+min+' 到 '+max+' 的整数');
  return x;
}
function option(x,allowed,label) {
  if(!allowed.includes(x)) fail(label+' 请选择 '+allowed.join(' / '));
  return x;
}
function text(v,label,limit=2000) {
  if(typeof v!=='string'||v.length>limit||/[\x00-\x08\x0B\x0C\x0E-\x1f]/.test(v) ||
     /<\s*(?:[a-z]|!|\?|\/)[^>]*>|(?:javascript|vbscript)\s*:/i.test(v)) fail(label+' 包含非法字符或超过 '+limit+' 字');
  return v;
}
const show = n => n==null?'待定':String(+n.toPrecision(6));
const fracEngine = 'Math.js '+mathVersion+' Fraction / BigInt；范数、对数与几何量为 IEEE 754 近似';
const two = 2n;
// No expression evaluator. Convert an explicitly given rational or short
// base-10 decimal only. Never coerce rounded machine values to nearby fractions.
function rational(raw,label='有理数') {
  if(typeof raw==='number') {
    if(!Number.isFinite(raw) || (Number.isInteger(raw)&&!Number.isSafeInteger(raw)))
      fail(label+' 不是安全实数；大整数请用十进制字符串');
  } else if(typeof raw!=='string') fail(label+' 必须是整数、小数或形如 1/8 的分数');
  if(String(raw).length>168) fail(label+' 原始输入过长');
  const s=String(raw).trim().replaceAll('−','-').replace(/\s*\/\s*/g,'/');
  if(!s.length||s.length>84) fail(label+' 需要 1–84 个字符');
  let a,b;
  const ratio=/^([+-]?\d+)\/([+-]?\d+)$/.exec(s);
  if(ratio) {
    a=BigInt(ratio[1]); b=BigInt(ratio[2]);
    if(!b) fail(label+' 分母不能为零');
  } else {
    const dec=/^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+-]?\d{1,2}))?$/.exec(s);
    if(!dec) fail(label+' 仅支持有理数，不执行表达式');
    const [whole,part='']=dec[2].split('.');
    const places=part.length-Number(dec[3]||0);
    if(Math.abs(places)>84) fail(label+' 小数位数超出 84 位限制');
    a=(dec[1]==='-'?-1n:1n)*BigInt(whole+part); b=1n;
    if(places>0) b=10n**BigInt(places); else a*=10n**BigInt(-places);
  }
  if((a<0n?-a:a).toString().length>85 || (b<0n?-b:b).toString().length>85) fail(label+' 约分前不超过 85 位');
  countCall('fraction');
  return math.fraction(a,b);
}
const exact = f => f.toFraction();
const real = f => {
  // A derived result may have a numerator or denominator beyond Float64.
  if(!f.n) return 0;
  if(!Number.isFinite(f.valueOf())||f.valueOf()===0) fail('数值超出双精度范围，请按数量级缩放后重试；未用近似零替代');
  return f.valueOf();
};
const nextPow = (n,p) => {
  if(!n) return ['∞',0n];
  let v=0;
  while(n%p===0n) { n/=p; v++; }
  return [v,n];
};
function metricEntry(f,p,q) {
  const [numPower,u]=nextPow(f.n,p),[denPower,v]=nextPow(f.d,p);
  const valuation=f.n ? numPower-denPower : '∞';
  const absolute=!f.n?'0':valuation===0?'1':(valuation>0?'1/':'')+String(p**BigInt(Math.abs(valuation)));
  const integer=f.d===1n, member=integer&&(!f.n||valuation>=q);
  return {value:exact(f),real:real(f),absReal:Math.abs(real(f)),integer,numPower,denPower,valuation,
    unit:exact(math.fraction(f.s*u,v)),absolute,member,
    reason:!integer?'分母约分后不是 1，故非整数':member?'整数且可被 p^q 整除':'整数，但 p 的因子个数不足 q'};
}
// In Z/p^k, a rational with unit denominator has a unique residue. For
// nonunits we show no residue, never round to make a layer look occupied.
function residue(f,p,m) {
  if(m===1n) return '0';
  if(f.d%p===0n) return null;
  let a=f.d,b=m,x=1n,y=0n;
  while(b!==0n) { const q=a/b; [a,b]=[b,a%b]; [x,y]=[y,x-q*y]; }
  return String(((f.s*f.n*x)%m+m)%m);
}
function metric(c,inputs) {
  const p=nat(c.p,'p',2,1e6),q=nat(c.q,'q',1);
  if(!math.isPrime(p)) fail('p 必须是素数，'+p+' 是合数');
  if(typeof c.trace!=='boolean') fail('trace 只能为布尔值');
  const a=rational(has(inputs,'a')?inputs.a:c.a,'a'),b=rational(c.b,'b'),bp=BigInt(p);
  const difference=a.sub(b), vals=[a,b,difference], layers=[];
  let mod=1n;
  for(let power=0;power<=Math.min(q,12);power++,mod*=bp)
    layers.push({power,modulus:String(mod),residues:vals.map(f=>residue(f,bp,mod))});
  const [ma,mb,md]=vals.map(f=>metricEntry(f,bp,q));
  const trace=c.trace?{plus:real(a)+real(b)*Math.SQRT2,minus:real(a)-real(b)*Math.SQRT2,
    sum:exact(a.add(a)),integral:ma.integer&&mb.integer,
    field:'ℚ(√2)'}:null;
  const info={p,q,a:ma,b:mb,difference:md};
  return {...info,metric:info,real:ma.real,absoluteReal:ma.absReal,valuation:ma.valuation==='∞'?null:ma.valuation,
    valuationExact:ma.valuation,pAbsolute:ma.valuation==='∞'?0:p**(-ma.valuation),differenceReal:md.real,
    integerFlag:Number(ma.integer),latticeFlag:Number(ma.member),trace,layers,summary:
     'v'+p+'(a) = '+ma.valuation+'，v'+p+'(b) = '+mb.valuation+'；a '+(ma.member?'∈':'∉')+' '+p+'^'+q+'ℤ',
     note:'实数绝对值、p 进绝对值和整数格点是不同判定。余数展示到第 12 层，— 表示分母不可逆。',
     algorithm:fracEngine};
}

// T7. A closed vocabulary with an analytic explanation for each sequence.
// Neither expression strings nor user-provided functions are evaluated.
function preset(x,label) {
  if(typeof x!=='number'&&typeof x!=='string') fail(label+' 请给出预设或数值');
  return text(String(x),label,84).trim().replaceAll('²','^2').replaceAll('³','^3').replaceAll('ⁿ','^n').replaceAll('√n','sqrt(n)');
}
function polynomial(s,min,label) {
  if(s==='n'||s==='n^2') return {power:s==='n'?1:2,at:n=>s==='n'?n:n*n};
  if(!/^\d+$/.test(s)) fail(label+' 仅支持 n、n^2 或常整数');
  const k=nat(Number(s),label,min);
  return {power:0,at:()=>k};
}
function countLaw(s) {
  const exponential=/^(\d+)\^n$/.exec(s);
  if(exponential) {
    const base=nat(Number(exponential[1]),'指数底数',1);
    return {log:n=>n*Math.log2(base),display:n=>base+'^'+n,limit:Math.log2(base),
      why:'m = '+base+'ⁿ，按对数幂法则，每份精确等于 log₂ '+base+'。'};
  }
  if(['n','n^2','n^3'].includes(s)) {
    const k=s==='n'?1:Number(s[2]);
    return {log:n=>k*Math.log2(n),display:n=>n+'^'+k,limit:0,
      why:'m = '+s+'，每份为 '+k+'·log₂(n)/n；由 log₂(n)=o(n) 得极限 0。'};
  }
  const constant=polynomial(s,1,'m').at(1);
  return {log:()=>Math.log2(constant),display:()=>String(constant),limit:0,why:'m 不变，固定对数除以 n 趋于 0。'};
}
// For finite display only. Reuse the whiteboard's guarded Math.js adapter,
// with one named independent variable. No sample ever certifies a limit.
function sampleLaw(s,label) {
  const parsed=parseExpression(s,{allowX:true,equation:false,parameter:'n'});
  if(parsed.symbols.length||parsed.calls.length) fail(label+' 仅可使用 n、常数和内置函数');
  return n=>{const x=parsed.run(()=>n); return Number.isFinite(x)?x:null;};
}
function range(c) {
  const start=nat(c.start,'起始 n',1,1e6),end=nat(c.end,'末尾 n',start,1e6),at=nat(c.n,'n',1,1e6);
  option(c.scale,['linear','log'],'坐标');
  const points=new Set([start,end]);
  if(at>=start&&at<=end) points.add(at);
  if(end-start<=64) { for(let n=start;n<=end;n++) points.add(n); }
  else {
    for(let i=1;i<49;i++) points.add(Math.round(c.scale==='log'?start*(end/start)**(i/49):start+(end-start)*i/49));
    for(let n=1;n<=end;n*=2) if(n>=start) points.add(n);
  }
  return {at,indices:[...points].sort((x,y)=>x-y)};
}
function tryAnalytic(s,mode,parse,label,convert) {
  try {return parse(s);} catch(e) {
    if(mode!=='budget') throw e;
    const at=sampleLaw(s,label);
    return convert(at);
  }
}
function fact(value,expression,reason, method='analytic') {
  return {state:value===null?'unknown':value===0?'satisfied':'violated',value,expression,reason,method:value===null?'unknown':method};
}
function compareFact(check,left,right) {
  fields(check,['field','relation','target'],'条件规则');
  const actual={left,right,difference:left===null||right===null?null:left-right}[option(check.field,['left','right','difference'],'条件取值')];
  const compare=exactComparison(actual,check.relation,check.target);
  return {...compare,expression:check.field+' '+check.relation+' '+compare.target,
    reason:actual===null?'当前没有可比较的有限实数样本。':'根据所选 n 的值判断单个实例；不是极限或定理核验。',method:'instance'};
}
function compareSequences(c,inputs) {
  const {at,indices}=range(c);
  option(c.seriesView,['value','log2-over-n'],'序列视图');
  const labelA=text(c.leftLabel,'序列 A 名称',60),labelB=text(c.rightLabel,'序列 B 名称',60);
  const a=has(inputs,'left')?null:preset(c.left,'序列 A'),b=has(inputs,'right')||c.right===null||c.right===''?null:preset(c.right,'序列 B');
  const reference=c.reference;
  if(reference!==null&&!Number.isFinite(reference)) fail('参考线需为有限数，或留空');
  function get(s,label) {
    const sampled=sampleLaw(s,label);
    if(c.seriesView==='value') {
      const constant=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)?Number(s):null;
      const growth=/^n(?:\^[1-9]\d*)?$/.test(s)||/^([2-9]|\d{2,})\^n$/.test(s);
      const limit=constant!==null&&Number.isFinite(constant)?constant:growth?'∞':null;
      return {at:sampled,limit};
    }
    let known=null;
    try{known=countLaw(s);}catch{}
    if(known)return {at:n=>known.log(n)/n,limit:known.limit};
    return {at:n=>{const x=sampled(n);return x>0?Math.log2(x)/n:null},limit:null};
  }
  function linked(fn) {
    if(typeof fn!=='function')fail('序列输入需要可求值的函数对象');
    return {at:n=>{
      let v;
      try{v=fn(n);}catch{return null;}
      if(!Number.isFinite(v))return null;
      return c.seriesView==='value'?v:v>0?Math.log2(v)/n:null;
    },limit:null,fromInput:true};
  }
  const A=has(inputs,'left')?linked(inputs.left):get(a,'序列 A');
  const B=has(inputs,'right')?linked(inputs.right):b===null?null:get(b,'序列 B');
  const sample=n=>({n,left:A.at(n),right:B?B.at(n):null,reference});
  const rows=indices.map(sample),current=sample(at);
  const facts=c.check?{comparison:compareFact(c.check,current.left,current.right)}:{};
  const summary='n = '+at+' · '+labelA+' = '+show(current.left)+(B?' · '+labelB+' = '+show(current.right):'');
  const series={left:{label:labelA,expression:a,limit:A.limit,fromInput:A.fromInput===true},
    right:{label:labelB,expression:b,limit:B?.limit??null,fromInput:B?.fromInput===true}};
  return {mode:'compare',rows,current,reference,series,leftValue:current.left,rightValue:current.right,samples:{rows,series,reference,view:c.seriesView},
    limits:{left:A.limit,right:B?.limit??null},conditions:{version:1,facts},summary,
    note:'这是有限整数采样。无解析依据时，极限为未知；未定义或溢出格留空。',
    algorithm:'Math.js 约束表达式；可识别幂法则在对数空间求值'};
}
function sequence(c,inputs) {
  if(c.mode==='compare')return compareSequences(c,inputs);
  option(c.mode,['legacy','budget'],'序列用途');
  const {at,indices}=range(c),ms=preset(c.m,'m'),bs=preset(c.b,'b'),qs=preset(c.q,'q');
  const m=tryAnalytic(ms,c.mode,countLaw,'m',at=>({log:n=>{const x=at(n);return Number.isSafeInteger(x)&&x>0?Math.log2(x):null},display:n=>String(at(n)??'—'),limit:null,
    why:'对这一表达式没有可用的解析极限定律；有限样本不能确定是否次指数。'}));
  const intLaw=(s,min,label)=>tryAnalytic(s,c.mode,v=>polynomial(v,min,label),label,at=>({power:null,at:n=>{
    const x=at(n);return Number.isSafeInteger(x)&&x>=min?x:null}}));
  const b=intLaw(bs,0,'b'),q=intLaw(qs,1,'q');
  const e=preset(c.epsilon,'误差');
  const laws=new Map([['1/n',n=>1/n],['1/sqrt(n)',n=>1/Math.sqrt(n)],['1/n^2',n=>1/(n*n)]]);
  let constant=null,epsilon=laws.get(e),epsLimit=epsilon?0:null;
  if(!epsilon) {
    try {constant=real(rational(e,'误差 ε'));epsLimit=constant;epsilon=()=>constant;}
    catch(error) {
      if(c.mode!=='budget')throw error;
      const approx=sampleLaw(e,'误差 ε');epsilon=n=>{const x=approx(n);return x!==null&&x>=0&&x<=1e100?x:null;};
    }
  }
  if(constant<0||constant>1e100) fail('误差 ε 需在 0 与 10^100 之间');
  const cost=has(inputs,'cost')?inputs.cost:c.cost;
  if(!Number.isFinite(cost)||cost<0||cost>1e100) fail('每份成本需在 0 与 10^100 之间');
  option(c.view,['total','per','gap'],'视图');
  function sample(n) {
    const logM=m.log(n),per=logM===null?null:logM/n,B=b.at(n),Q=q.at(n),eps=epsilon(n),
      beta=B===null||Q===null?null:B/(B+Q),alpha=eps===null?null:Math.log1p(3*eps)/Math.LN2;
    return {n,logM,per,total:logM,gap:per===null?null:per-cost,b:B,q:Q,ratio:Q===null||B===null?null:B/Q,beta,epsilon:eps,cost,
      totalCost:cost*n,alpha,t:alpha===null||beta===null?null:alpha+beta,mText:m.display(n)};
  }
  const rows=indices.map(sample),current=sample(at);
  const ratioLimit=b.power===null||q.power===null?null:!b.at(1)||b.power<q.power?0:b.power===q.power?b.at(1)/q.at(1):'∞';
  const ratioWhy=ratioLimit===null?'未识别分子或分母的解析次数；有限采样不是极限依据。':'对已知正整数规模按 n 次数与系数比较：b/q → '+(ratioLimit==='∞'?'∞':show(ratioLimit))+'。';
  const errorWhy=epsLimit===null?'未识别误差的解析极限，不能从有限样本推断消失。':constant===null?'正幂分母趋于无穷，故 ε → 0。':'误差恒为 '+show(constant)+'，其极限等于该常量。';
  const facts={
    terms:fact(m.limit,'log₂('+ms+') / n → 0',m.why),
    ratio:fact(ratioLimit,'('+bs+') / ('+qs+') → 0',ratioWhy),
    error:fact(epsLimit,e+' → 0',errorWhy)
  };
  return {rows,current,limit:m.why+' '+ratioWhy+' '+errorWhy,ratioLimit,perLimit:m.limit,epsilonLimit:epsLimit,per:current.per,
    budget:current.b===null||current.q===null?null:{...current},conditions:{version:1,facts},
    summary:'n = '+at+'，log₂(m)/n = '+show(current.per)+'，b/q = '+show(current.ratio),
    note:'表和曲线仅为有限采样，不能证明极限。预算端口只传当前 b、q；条件端口只在解析依据可用时确认极限，不认证 n 次幂、真实来源或实际误差。',
    algorithm:'对数幂法则；不分配 m 个对象'};

}

// T8. Avoid enumerating / materializing until a rectangular shape and work
// budget have been checked. A tensor is read from a live port, never trusted
// merely because a persisted config labels itself "shared".
const MAX_CELLS=4096, MAX_AXES=8;
const operands=['Y','Z','G','L'];
function volume(shape,name) {
  if(!Array.isArray(shape)||!shape.length||shape.length>MAX_AXES) fail(name+' 需要 1–8 个非空轴');
  let d=1;
  for(const n of shape) {
    if(!Number.isSafeInteger(n)||n<1||n>MAX_CELLS/d)
      fail(name+' 维度不合法或超过 '+MAX_CELLS+' 格；请先切片或缩小算例');
    d*=n;
  }
  return d;
}
function dataArray(x,name,fromPort=false) {
  const shape=[],values=[];
  const append=v=>values.push(rational(v,name+' 第 '+values.length+' 格'));
  if(plain(x)&&fromPort) {
    const tensor=x.tensor??x;
    const D=volume(tensor.shape,name);
    if(!Array.isArray(tensor.values)||tensor.values.length!==D) fail(name+' 需要同形的稠密实值张量（至多 '+MAX_CELLS+' 格）');
    shape.push(...tensor.shape);
    for(const v of tensor.values) append(v);
  } else {
    let r=x;
    while(Array.isArray(r)) {
      shape.push(r.length);volume(shape,name);r=r[0];
    }
    volume(shape,name);
    function visit(item,i) {
      if(i===shape.length) { append(item); return; }
      if(!Array.isArray(item)||item.length!==shape[i]) fail(name+' 数组不规则，第 '+(i+1)+' 轴长度应为 '+shape[i]);
      for(const child of item) visit(child,i+1);
    }
    visit(x,0);
  }
  return {shape,values};
}
function unflat(n,shape) {
  const result=[];
  for(let k=shape.length-1;k>=0;k--) { result[k]=n%shape[k]; n=Math.floor(n/shape[k]); }
  return result;
}
function nested(values,shape) {
  let i=0;
  const at=k=>k===shape.length?values[i++]:Array.from({length:shape[k]},()=>at(k+1));
  return at(0);
}
function traceShared(c,inputs,shape,Y,abstractCut=false) {
  const supplied=has(inputs,'Y');
  const tensor=inputs.Y?.tensor??inputs.Y;
  const placement=inputs.geometry?.geometry??inputs.geometry;
  if(!supplied && c.source==='unit') {
    // Unit line is an explicit built-in construction, not a heuristic that
    // tries to recognize every identity-shaped matrix as a known source.
    const n=shape[0];
    if(shape.length!==2||shape[1]!==n||!Y.every((f,i)=>f.equals(i%(n+1)===0?1:0)))
      return {why:'Y 不等于所选单位线段共享指标 D(d) 的单位矩阵；仅检查数值条件'};
    if(placement&&!abstractCut) return {why:'外接几何图时请同时接入对应的 T2 指示张量；不把内置单位线段套到其它点集'};
    return {axes:['x','y'],groups:[{id:'unit',ports:['x','y'],d:n}],points:[{id:'x',x:0,y:0},{id:'y',x:1,y:0}],
      w:Math.log2(n),delta:1,diameter:1,source:'单位线段两点共享同一 '+n+' 档指标 D(d)'};
  }
  if(!supplied||!Array.isArray(tensor?.shared)||!tensor.shared.length)
    return {why:'普通数组无共享指标构造证明；仅检查数值条件。可连接 T2 与对应的 T4'};
  const {axes,shared:groups}=tensor;
  if(!Array.isArray(axes)||axes.length!==shape.length||new Set(axes).size!==shape.length||
      groups.length>shape.length||groups.some(g=>!Array.isArray(g.ports)||!g.ports.length||g.ports.length>shape.length))
    return {why:'来源轴与共享端口数量不匹配'};
  const ports=groups.flatMap(g=>g.ports);
  if(ports.length!==axes.length||new Set(ports).size!==ports.length||
     groups.some(g=>g.ports.some(id=>!axes.includes(id)||shape[axes.indexOf(id)]!==g.d)))
    return {why:'共享端口与各轴的档数不一致'};
  // Verify every entry, not just counts. A projection or local map must not
  // acquire the source certificate simply by matching the previous shape.
  const indices=groups.map(g=>g.ports.map(p=>axes.indexOf(p)));
  for(let i=0;i<Y.length;i++) {
    const coord=unflat(i,shape);
    const allowed=indices.every(a=>a.every(k=>coord[k]===coord[a[0]]));
    if(!Y[i].equals(allowed?1:0)) return {why:'Y 的 '+coord.join(',')+' 格和共享指标不符'};
  }
  if(abstractCut)return {axes,groups,source:'具名共享指标（逐格匹配）；按端口因子切分，不借用点坐标'};
  const geometry=placement, points=geometry?.points, used=geometry?.groups;
  if(!Array.isArray(points)||!Array.isArray(used)||used.length!==groups.length||
     !axes.every(a=>points.some(p=>p.id===a))||
     !groups.every(g=>used.some(h=>h.id===g.id&&h.d===g.d&&h.ports.length===g.ports.length&&g.ports.every(a=>h.ports.includes(a)))))
    return {why:'尚未连接匹配的 T4 点集，或两处指标分组不一致（含额外指标）'};
  if(![geometry.cost,geometry.diameter,geometry.delta].every(x=>Number.isFinite(x)&&x>=0))
    return {why:'几何量无效'};
  // Distinct port labels at a single site require a grouped local space.
  // A simple bipartition of coincident labels is not a valid point cut.
  const bySite=new Map(),byAxis=new Map();
  for(let i=0;i<axes.length;i++) {
    const a=axes[i],pt=points.find(p=>p.id===a),site=pt.x+','+pt.y;
    if(!bySite.has(site)) bySite.set(site,{at:[pt.x,pt.y],axes:[],dimension:1});
    const group=bySite.get(site);
    group.axes.push(a);group.dimension*=shape[i];byAxis.set(a,site);
  }
  // Distinct variables at the same point are grouped without changing
  // row-major data. D is preserved, and a cut must take every local leg.
  // A repeated *copy of the same variable* at one point is different:
  // this implementation does not infer the extra diagonal compression.
  if(groups.some(g=>new Set(g.ports.map(a=>byAxis.get(a))).size!==g.ports.length))
    return {why:'同一指标在同一位置重复出现；请先合并该指标的重复副本。不同指标在同一点可联合分组。'};
  const sites=[...bySite.values()];
  return {axes,groups,points,sites,w:geometry.cost,diameter:geometry.diameter,delta:geometry.delta,
    source:'T2 共享约束 × T4 几何点集（逐格匹配）'+(sites.length<axes.length?'；同址合并：'+sites.map(s=>s.axes.join('·')+' 维数 '+s.dimension).join('；'):'')};
}
function readData(c,inputs) {
  const table={};
  let shape=null;
  for(const key of operands) {
    if(key===c.solve) {
      if(has(inputs,key)||(key==='G'&&has(inputs,'metric'))) fail(key+' 已作为待求项，不可同时连接其输入；先切换「核对」');
      continue;
    }
    const fromPort=has(inputs,key), x=fromPort?inputs[key]:c[key];
    if(x==null) fail('缺少 '+key+'；请选择求 '+key+'，或补齐四个同形数组');
    const src=dataArray(x,key,fromPort);
    if(shape&&shape.join(',')!==src.shape.join(',')) fail(key+' 形状是 '+src.shape.join('×')+'，需要 '+shape.join('×')+'；四项必须同形');
    shape=src.shape;
    table[key]=src.values;
  }
  if(has(inputs,'metric')) {
    if(has(inputs,'G')) fail('G 与度量首格不能重复接入，请只保留一种来源');
    const m=inputs.metric?.metric??inputs.metric;
    table.G[0]=rational(m?.a?.value??m?.value,'T6 的 a');
  }
  const D=volume(shape,'Y');
  if(c.solve!=='check') {
    const missing=c.solve, known=operands.filter(k=>k!==missing);
    table[missing]=Array.from({length:D},(_,i)=>{
      const [a,b,d]=known.map(k=>table[k][i]);
      return missing==='Y'?a.add(b).add(d):a.sub(b).sub(d);
    });
  }
  return {table,shape,D};
}
function rankCut(origin,left) {
  const {axes,groups}=origin;
  if(!axes || axes.length===1 || origin.sites?.length===1) return null;
  const first=left?.length?left.map(key=>typeof key==='number'?axes[key]:key):(origin.sites?.[0]?.axes??[axes[0]]);
  for(const site of origin.sites??[])
    if(site.axes.some(a=>first.includes(a))&&!site.axes.every(a=>first.includes(a)))
      fail('同一地点的 '+site.axes.join('、')+' 须置于切分的同一侧');
  if(first.length>=axes.length||new Set(first).size!==first.length||first.some(v=>!axes.includes(v)))
    fail('切分左侧须为互异的原轴，且左右两侧均非空');
  const crossing=groups.filter(g=>g.ports.some(i=>first.includes(i))&&g.ports.some(i=>!first.includes(i)));
  return {left:first,right:axes.filter(v=>!first.includes(v)),crossing:crossing.map(g=>g.id),
    rank:crossing.reduce((r,g)=>r*g.d,1)};
}
function residual(c,inputs) {
  option(c.operation,['difference','decomposition'],'数组运算');
  const keys=c.operation==='difference'?['Y','Z']:operands;
  const b=nat(c.b,'格点分母预算'),q=nat(c.q,'格点整除幂',1);
  const check=option(c.elementChecks,['none','integer','dyadic'],'逐格检查');
  if(c.threshold!==null&&(!Number.isFinite(c.threshold)||c.threshold<0))fail('范数阈值须非负，或留空');
  const {table,shape,D}=c.operation==='decomposition'?readData(c,inputs):(()=>{
    const [y,z]=keys.map(k=>dataArray(has(inputs,k)?inputs[k]:c[k],k,has(inputs,k)));
    if(y.shape.join(',')!==z.shape.join(','))fail('残差需要同形数组，Y 为 '+y.shape.join('×')+'，Z 为 '+z.shape.join('×'));
    return {table:{Y:y.values,Z:z.values},shape:y.shape,D:volume(y.shape,'Y')};
  })();
  const diffs=table.Y.map((v,i)=>keys.slice(1).reduce((a,k)=>a.sub(table[k][i]),v));
  let abnormal=0;
  const cells=diffs.map((delta,i)=>{
    const issues=[],values=Object.fromEntries(keys.map(k=>[k,exact(table[k][i])]));
    if(delta.n)issues.push('残差 = '+exact(delta));
    const z=table.Z[i],g=table.G?.[i];
    if(check==='integer')keys.forEach(k=>{if(table[k][i].d!==1n)issues.push(k+' 非整数');});
    if(check==='dyadic') {
      const [zp,zo]=nextPow(z.d,two);
      if(zp>b||zo!==1n)issues.push('2^b Z 非整数');
      if(g&&(g.d!==1n||(g.n&&nextPow(g.n,two)[0]<q)))issues.push('G 不属于 2^q ℤ');
    }
    if(issues.length)abnormal++;
    return {index:unflat(i,shape),...values,residual:exact(delta),issues};
  });
  const normY=Math.hypot(...table.Y.map(real)),residualNorm=Math.hypot(...diffs.map(real));
  const epsilon=normY?residualNorm/normY:null;
  const thresholdOK=c.threshold===null?null:residualNorm<=c.threshold;
  const elementCheckOK=cells.every(cell=>cell.issues.every(issue=>issue.startsWith('残差 =')));
  const ok=(thresholdOK===null?diffs.every(x=>!x.n):thresholdOK)&&elementCheckOK;
  const summary='残差 Frobenius 范数 ≈ '+show(residualNorm)+(epsilon===null?'；基准为零，相对误差未定义':'；相对范数 ≈ '+show(epsilon));
  const issues=cells.flatMap(cell=>cell.issues.map(issue=>'('+cell.index.join(',')+') '+issue)).slice(0,64);
  const arrays=Object.fromEntries(keys.map(k=>[k,nested(cells.map(x=>x[k]),shape)]));
  const values=diffs.map(real),residualTensor={axes:shape.map((_,i)=>'a'+(i+1)),shape,values};
  return {mode:'residual',operation:c.operation,...arrays,shape,D,cells,ok,residualTensor,residualNorm,normY,epsilon,
    threshold:c.threshold,thresholdOK,elementChecks:check,elementCheckOK,residualOK:diffs.every(x=>!x.n),lower:null,
    issues,summary,algorithm:fracEngine};
}
function bound(c,inputs) {
  if(c.mode==='residual')return residual(c,inputs);
  option(c.mode,['legacy','theorem'],'数组用途');
  option(c.cutBasis,['sites','ports'],'切分对象');
  option(c.rule,['both','planar','plane','rank'],'估计规则');
  option(c.solve,[...operands,'check'],'求解');
  option(c.source,['unit','array','linked'],'来源');
  if(!Array.isArray(c.cut)||c.cut.length>MAX_AXES||c.cut.some(x=>!(Number.isSafeInteger(x)&&x>=0&&x<8)&&typeof x!=='string')) fail('切分需要至多八个轴名或下标');
  const budget=inputs.budget?.current??inputs.budget;
  const b=nat(has(inputs,'budget')?budget?.b:c.b,'b'),q=nat(has(inputs,'budget')?budget?.q:c.q,'q',1);
  const {shape,table,D}=readData(c,inputs),{Y,Z,G,L}=table;
  const origin=traceShared(c,inputs,shape,Y);
  const cells=[],issues=[],residualValues=[],counts={residual:0,z:0,g:0};
  for(let i=0;i<D;i++) {
    const f=Y[i].sub(Z[i]).sub(G[i]).sub(L[i]), trouble=[];
    residualValues.push(real(f));
    if(f.n) { counts.residual++;trouble.push('残差不为零：Y−Z−G−L = '+exact(f)); }
    // Testing the reduced denominator is equivalent to 2^b Z ∈ Z.
    // No huge power of 2 is constructed even for budgets in the billions.
    const [dp,odd]=nextPow(Z[i].d,two),[gp]=nextPow(G[i].n,two);
    if(odd!==1n||dp>b) {
      counts.z++;trouble.push('Z 的约分分母 '+Z[i].d+' 不能整除 2^'+b+'；2^b Z 不是整数');
    }
    if(G[i].d!==1n||(G[i].n&&gp<q)) {
      counts.g++;trouble.push(G[i].d!==1n?'G 不是整数，即使 2 进赋值足够也不属于 2^qℤ':'G 的 2 进赋值 '+gp+' 小于 '+q+'，整除失败');
    }
    cells.push({index:unflat(i,shape),Y:exact(Y[i]),Z:exact(Z[i]),G:exact(G[i]),L:exact(L[i]),
      residual:exact(f),issues:trouble,denPower:dp,gPower:gp});
  }
  if(counts.residual) issues.push(counts.residual+' 格残差非零');
  if(counts.z) issues.push(counts.z+' 格未满足 2^b Z 为整数');
  if(counts.g) issues.push(counts.g+' 格未满足 G 属于 2^q ℤ 的整除条件');
  const yn=Math.hypot(...Y.map(real)),ln=Math.hypot(...L.map(real));
  if(!yn) issues.push('Y 为零，无法定义相对误差');
  const residualOK=counts.residual===0;
  const residualNorm=Math.hypot(...residualValues);
  const residualTensor={shape:[...shape],axes:shape.map((_,i)=>'d'+i),values:residualValues};
  const numericOK=issues.length===0;
  const eps=yn?ln/yn:null;
  if(yn&&(!Number.isFinite(eps)||(!eps&&ln))) fail('相对误差超出双精度范围，请先缩放数据');
  const alpha=yn?Math.log1p(3*eps)/Math.LN2:null,beta=b/(b+q),t=yn?alpha+beta:null;
  if(t!==null&&!Number.isFinite(t)) fail('门槛计算超出双精度范围');
  const gate=!yn||Math.abs(t-1)<=1e-12?null:t<1;
  if(gate===false) issues.push('α + β ≥ 1：平面估计的门槛失败，不能据此断言命题不成立');
  if(gate===null&&yn) issues.push('α + β 距 1 不足 10⁻¹²，精度不足，门槛待定');
  if(origin.why) issues.push(origin.why);
  const planarOK=numericOK&&!origin.why&&gate===true;
  const isPlane=c.rule!=='rank',isRank=!['planar','plane'].includes(c.rule);
  const lower=isPlane&&planarOK?origin.w-(t*origin.diameter*Math.log2(D)+origin.delta*Math.log2(3))/(1-t):null;
  // Theorem thm:robust-cut-rank (L458–473), not a corollary of the planar
  // estimate. It requires eps<1, not alpha+beta<1. Report an unrounded RHS.
  const cutOrigin=c.cutBasis==='ports'?traceShared(c,inputs,shape,Y,true):origin;
  const cut=isRank?rankCut(cutOrigin,c.cut):null;
  const rankOK=numericOK&&!!cut&&eps<1-1e-12;
  const rankBound=isRank&&rankOK?
    (1-eps*eps)*cut.rank*(q-Math.log1p(eps/Math.sqrt(1-eps*eps))/Math.LN2)/(q+b):null;
  const planarReason=!numericOK?'逐格要求未通过：'+issues[0]:origin.why??(gate===null?'门槛相差过小或误差未定义，现有精度不足。':gate===false?'t < 1 未通过。':'平面条件通过。');
  const rankReason=!numericOK?'逐格要求未通过：'+issues[0]:cutOrigin.why??(!cut?'缺少可用的非平凡切分。':rankOK?'共享切分及相对误差门槛通过。':eps>1+1e-12?'相对误差 ε 超过 1。':'相对误差过于接近 1，精度不足。');
  const rules={
    planar:{enabled:isPlane,state:!isPlane?'unconditioned':!numericOK?'violated':origin.why||gate===null?'unknown':gate?'satisfied':'violated',lower,reason:isPlane?planarReason:'未选择平面规则。'},
    rank:{enabled:isRank,state:!isRank?'unconditioned':!numericOK?'violated':!cut||Math.abs(eps-1)<=1e-12?'unknown':rankOK?'satisfied':'violated',lower:rankBound,reason:isRank?rankReason:'未选择切分秩规则。'}
  };
  const ok=isPlane?planarOK:rankOK;
  const summary=isPlane?
    (ok?'𝒫(Z) ≥ '+show(lower)+(lower<0?'（负下界可能无信息）':''):'不代入平面估计：'+planarReason):
    (ok?'rank Z ≥ '+show(rankBound)+(rankBound<0?'（负下界可能无信息）':''):'不代入切分秩估计：'+rankReason);
  const experiment={ok,summary,lower,rankBound,issues:isPlane?issues:rankOK?[]:[rankReason],gate,rules};
  const arrays=Object.fromEntries(operands.map(key=>[key,nested(cells.map(x=>x[key]),shape)]));
  return {...arrays,...experiment,experiment,cells,counts,b,q,shape,epsilon:eps,alpha,beta,t,D,normY:yn,normL:ln,
    provenance:!origin.why,source:origin.source??origin.why,w:origin.w??null,delta:origin.delta??null,diameter:origin.diameter??null,
    trace:origin,cut,numericOK,residualOK,residualNorm,residualTensor,algorithm:fracEngine,rankSource:cutOrigin.source??cutOrigin.why??null,rankTheorem:'§2 · thm:robust-cut-rank，仅用于切分展开的秩，要求 ε < 1',
    note:'仅在逐格数值、共享来源及门槛均通过时计算平面下界；下界不等于实际谱值。T6 只提供 G 首格，T7 只提供 b、q。'};
}

// T9. A logical edge is not a proof checker. We report reachability and
// missing premises, not truth. An example or a reading-order edge never
// supplies a proof and never changes the logical prerequisites.
const labels={
  definition:'定义',assumption:'假设',lemma:'引理',theorem:'定理',
  corollary:'推论',example:'例证',conjecture:'未证猜想',
  proposition:'命题',condition:'条件',citation:'引用',argument:'论证'
};
const graphId=id=>{
  if(typeof id!=='string'||!/^[\w\u3400-\u9fff.:/-]{1,80}$/u.test(id)||['__proto__','prototype','constructor'].includes(id))
    fail('证明节点 ID 须是 1–80 位的字母、数字、汉字或 _ . : / -');
  return id;
};
function exactComparison(raw,relation,goal) {
  option(relation,['=','≠','<','≤','>','≥'],'比较关系');
  const expected=rational(goal,'阈值');
  const actual=raw===null?null:rational(raw,'实例值');
  const cmp=actual?.compare(expected)??null;
  const yes=cmp===null?null:({'=':cmp===0,'≠':cmp!==0,'<':cmp<0,'≤':cmp<=0,'>':cmp>0,'≥':cmp>=0})[relation];
  return {state:yes===null?'unknown':yes?'satisfied':'violated',value:actual===null?null:exact(actual),target:exact(expected)};
}
function localFact(check) {
  fields(check,['actual','relation','target'],'实例条件');
  const f=exactComparison(check.actual,check.relation,check.target);
  return {...f,expression:'实例值 '+check.relation+' '+f.target,
    reason:f.value===null?'未提供实例值。':'以实例值 '+f.value+' 精确比较；不核验一般命题或判定真伪。',method:'instance'};
}
function wanted(spec) {
  if(typeof spec==='string')return {id:graphId(spec),method:null};
  fields(spec,['id','method'],'所需条件');
  return {id:graphId(spec.id),method:option(spec.method,['analytic','instance'],'条件证据类型')};
}
function requiredEvidence(spec,conditionSource) {
  const {id,method}=wanted(spec);
  const facts=conditionSource?.version===1?conditionSource.facts:null;
  const raw=plain(facts)&&has(facts,id)?facts[id]:null;
  if(!raw||method&&method!==raw.method||!['satisfied','violated','unknown'].includes(raw.state))return {
    id,state:'unknown',value:null,expression:id,reason:raw&&method?'上游未提供所需类别的证据。':'条件信号未连接、不可用或未包含此项。',method:'unknown'};
  return {id,state:raw.state,value:raw.value??null,expression:text(raw.expression,'条件公式',400),reason:text(raw.reason,'条件依据',1000),method:raw.method};
}
function joinState(states) {
  if(states.includes('violated'))return 'violated';
  if(states.includes('unknown'))return 'unknown';
  return states.includes('satisfied')?'satisfied':'unconditioned';
}
function proofGraph(c,inputs) {
  if(!Array.isArray(c.nodes)||c.nodes.length>128||!Array.isArray(c.edges)||c.edges.length>512)
    fail('证明图至多 128 个节点和 512 条边');
  const byId=new Map(),inbound=new Map(),outbound=new Map();
  for(const node of c.nodes) {
    fields(node,['id','title','kind','quantifier','conditions','conclusion','source','explain','object','status','requires','check'],'证明节点');
    const id=graphId(node.id);
    if(byId.has(id)) fail('重复证明节点 '+id);
    if(!text(node.title,'节点标题',160).trim()) fail('节点标题不可留空');
    option(node.kind,[...Object.keys(labels),...Object.values(labels)],'节点类型');
    for(const field of ['quantifier','conditions','conclusion','source','explain','object','status'])
      if(node[field]!==undefined) text(node[field],field,field==='explain'?4096:2000);
    if(node.requires!==undefined){
      if(!Array.isArray(node.requires)||node.requires.length>16||new Set(node.requires.map(v=>wanted(v).id)).size!==node.requires.length)
        fail('所需条件须为不重复的条件键，至多 16 项');
    }
    if(node.check!==undefined)localFact(node.check);
    byId.set(id,node);inbound.set(id,[]);outbound.set(id,[]);
  }
  const requireId=id=>{if(!byId.has(graphId(id))) fail('找不到证明节点 '+id+'，请修复悬空引用');return id;};
  const seenEdges=new Set();
  for(const edge of c.edges) {
    fields(edge,['from','to','kind'],'证明关系');
    const a=requireId(edge.from),b=requireId(edge.to);
    option(edge.kind,['logic','read','example'],'关系类型');
    const key=[a,b,edge.kind].join('\x1f');
    if(seenEdges.has(key)) fail('重复关系 '+a+' → '+b);
    seenEdges.add(key);
    if(edge.kind==='logic') { inbound.get(b).push(a);outbound.get(a).push(b); }
  }
  for(const name of ['removed','collapsed']) {
    const a=c[name];
    if(!Array.isArray(a)||a.length>byId.size||new Set(a).size!==a.length) fail(name+' 需要互异的节点 ID 列表');
    a.forEach(requireId);
  }
  const focus=byId.size?requireId(c.focus):'';
  if(!byId.size&&c.focus!=='')fail('空图没有可聚焦节点');
  const order=[],done=new Set(),stack=[];
  function visit(id) {
    if(done.has(id)) return;
    const i=stack.indexOf(id);
    if(i!==-1) fail('证明逻辑循环：'+[...stack.slice(i),id].join(' → '));
    stack.push(id);
    for(const n of outbound.get(id)) visit(n);
    stack.pop();done.add(id);order.push(id);
  }
  byId.forEach((_,id)=>visit(id)); order.reverse();
  const removed=new Set(c.removed), blocked=new Map(), unavailable=new Set(),applicable=new Map(),instanceFacts=new Map(),impact=new Map();
  for(const id of order) {
    const block=inbound.get(id).filter(p=>unavailable.has(p));
    const kind=byId.get(id).kind;
    const illustrative=['example','例证','conjecture','未证猜想'].includes(kind);
    if(removed.has(id)||block.length||illustrative) unavailable.add(id);
    blocked.set(id,block);
    const node=byId.get(id), upstream=inbound.get(id), parentStates=upstream.map(k=>applicable.get(k));
    const evidence=(node.requires??[]).map(spec=>requiredEvidence(spec,inputs.conditions));
    if(node.check)evidence.push({id:'local-instance',...localFact(node.check)});
    instanceFacts.set(id,evidence);
    const state=joinState([...evidence.map(f=>f.state),...parentStates,...(removed.has(id)||block.length?['unknown']:[])]);
    applicable.set(id,state);
    impact.set(id,upstream.filter((_,i)=>parentStates[i]==='violated'||parentStates[i]==='unknown'));
  }
  function related(edges) {
    const visited=new Set();
    function walk(v) { for(const k of edges.get(v))if(!visited.has(k)){visited.add(k);walk(k);} }
    if(focus)walk(focus);
    return [...visited];
  }
  const nodes=c.nodes.map(n=>{
    const blockedBy=blocked.get(n.id);
    const gap=removed.has(n.id)||!!blockedBy.length;
    return {...n,kindLabel:labels[n.kind]??n.kind,gap,removed:removed.has(n.id),
      blockedBy,available:!unavailable.has(n.id),collapsed:c.collapsed.includes(n.id),
      applicability:applicable.get(n.id),applicabilityBy:impact.get(n.id),conditionEvidence:instanceFacts.get(n.id),
      verification:'not-verified'};
  });
  const gaps=nodes.filter(n=>n.gap).map(n=>n.id);
  const ex=inputs.experiment?.experiment??inputs.experiment;
  const experiment=ex?{summary:text(ex.summary,'关联实验'),ok:ex.ok===true,lower:ex.lower??null,rankBound:ex.rankBound??null}:null;
  const summary=!nodes.length?'空的推理图；添加命题、条件或引用后可连接。':gaps.length?'有 '+gaps.length+' 处缺口（含移除项）：'+gaps.slice(0,5).map(id=>byId.get(id).title).join('、'):
    '逻辑边未发现缺口；路径完整不等于证明成立';
  return {nodes,edges:c.edges.map(e=>({...e})),order,gaps,upstream:related(inbound),downstream:related(outbound),focus,experiment,summary,
    applicability:focus?applicable.get(focus):'unconditioned',
    applicabilityMap:Object.fromEntries(applicable),
    verification:'not-verified',
    note:'结构、当前实例条件和证明核验分别显示。只沿逻辑边传播；实验和陈述不能自动核验证明。',
    algorithm:'有向无环图 · DFS 拓扑排序、结构缺口与实例条件分别传播'};
}

export function proofDefaults(tool) {
  switch(tool) {
    case 'T6':return {a:'8',b:'1/8',p:2,q:3,trace:false};
    case 'T7':return {mode:'legacy',n:16,start:1,end:1024,m:'n^2',b:'1',q:'n',epsilon:'1/n',cost:1.5,scale:'linear',view:'per',
      left:'n',right:'n^2',leftLabel:'A',rightLabel:'B',seriesView:'value',reference:null,check:null};
    case 'T8':return {mode:'legacy',Y:[[1,0],[0,1]],Z:null,G:[[256,0],[0,0]],L:[['1/4',0],[0,0]],b:2,q:8,solve:'Z',source:'unit',cut:[],
      operation:'difference',threshold:null,elementChecks:'none',rule:'both',cutBasis:'sites'};
    case 'T9':return teachingGraph();
    default:fail('未知表达工具 '+tool);
  }
}
// The menu creates neutral, calculation-only objects. Keep legacy defaults
// available to old persisted configs and to the legacy test and example data.
export function standaloneProof(tool) {
  switch(tool) {
    case 'T6':return {a:'0',b:'0',p:2,q:1,trace:false};
    case 'T7':return {mode:'compare',n:1,start:1,end:20,scale:'linear',
      left:'0',right:'0',leftLabel:'A',rightLabel:'B',seriesView:'value',reference:null,check:null};
    case 'T8':return {mode:'residual',operation:'difference',Y:[[0]],Z:[[0]],G:[[0]],L:[[0]],source:'array',
      solve:'check',b:0,q:1,threshold:null,elementChecks:'none'};
    case 'T9':return {nodes:[],edges:[],removed:[],focus:'',collapsed:[]};
    default:fail('未知表达工具 '+tool);
  }
}
const runners={T6:metric,T7:sequence,T8:bound,T9:proofGraph};
function configOf(tool,config) {
  const defaults=proofDefaults(tool);
  fields(config,Object.keys(defaults),tool+' 配置');
  const c={...defaults,...config};
  if(tool==='T8'&&has(config,'Y')&&!has(config,'source')) c.source='array';
  if(tool==='T9'&&has(config,'nodes')&&!has(config,'focus')) c.focus=c.nodes?.[0]?.id??'';
  return c;
}
// Validation runs before the graph is resolved. Port shapes, inequalities
// and matching live geometry are checked only after the inputs are available.
export function validateProof(tool,config={}) {
  const c=configOf(tool,config);
  if(tool==='T8') {
    nat(c.b,'b');nat(c.q,'q',1);
    option(c.mode,['legacy','residual','theorem'],'数组用途');
    option(c.operation,['difference','decomposition'],'数组运算');
    option(c.elementChecks,['none','integer','dyadic'],'逐格检查');
    option(c.rule,['both','planar','plane','rank'],'估计规则');option(c.cutBasis,['sites','ports'],'切分对象');
    if(c.threshold!==null&&(!Number.isFinite(c.threshold)||c.threshold<0))fail('范数阈值须非负，或留空');
    option(c.source,['unit','linked','array'],'来源');option(c.solve,[...operands,'check'],'求解');
    for(const k of operands) if(c[k]!=null)dataArray(c[k],k);
    if(!Array.isArray(c.cut)||c.cut.length>MAX_AXES||c.cut.some(x=>!(Number.isSafeInteger(x)&&x>=0&&x<8)&&typeof x!=='string'))
      fail('切分需要至多八个轴名或下标');
  } else runners[tool](c,{});
  return true;
}
export function computeProof(tool,config={},inputs={}) {
  const c=configOf(tool,config);
  return runners[tool](c,inputs);
}
