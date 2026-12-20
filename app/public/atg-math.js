// MathBoard 1.4 • T1–T5. Native graph values, independent of lessons and the DOM.
// Axis identity is a string. Coordinates always refer to the source tensor,
// never the currently projected viewport. The last axis changes fastest.
import { math, countCall } from './engine.js';
import { parseExpression } from './expressions.js';

const AXES = 8, SIDE = 1_000_000, DENSE = 16_384, SPARSE = 4_096,
      TOTAL = 1_000_000_000_000, WORK = 1_048_576, TRACE = 512;
export const mathLimits = Object.freeze({AXES, SIDE, DENSE, SPARSE, TOTAL, WORK, TRACE});
const fail = message => {throw Error(message)};
const check = (test, message) => {if (!test) fail(message)};
const record = x => !!x && typeof x === 'object' && !Array.isArray(x) &&
                    (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const unique = values => new Set(values).size === values.length;
const seq = (n, fn) => Array.from({length:n}, (_, i) => fn(i));
const range = n => seq(n, i=>i);
const integer = (value, max = SIDE) => Number.isSafeInteger(value) && value >= 1 && value <= max;
const finite = (value, label='数值') => {
  check(Number.isFinite(value), label+' 不是有限实数；请检查输入或缩小数值'); return value === 0 ? 0 : value;
};
const key = (s,what='轴名') => {
  check(typeof s === 'string' && s.trim() && s.length <= 64 && !/[<>\x00-\x1f]/.test(s)
    && !['__proto__','constructor','prototype'].includes(s), what+' 需要 1–64 个普通字符');
  return s;
};
const list = (x, max, label) => {check(Array.isArray(x) && x.length <= max, label+' 需为长度不超过 '+max+' 的数组');return x};
const product = (shape, limit = TOTAL, what = '格数') => {
  let n = 1;
  for (const d of shape) {
    check(integer(d, TOTAL), what+' 的维数必须是正整数');
    check(d <= limit/n, what+' 超过上限 '+limit+'，请先固定轴、缩小维度或采用稀疏表示');
    n *= d;
  }
  return n;
};
const coord = (index,shape,label='坐标') => {
  check(Array.isArray(index) && index.length === shape.length, label+' 应有 '+shape.length+' 个下标');
  for(let i=0;i<shape.length;i++) check(Number.isSafeInteger(index[i]) && index[i] >= 0 && index[i] < shape[i],
    label+' 越界：第 '+(i+1)+' 轴下标应在 0–'+(shape[i]-1)+' 之间');
  return index;
};
const focusOf = (c, shape) => coord(c.focus?.length === 0 || c.focus === undefined ? shape.map(()=>0) : c.focus, shape, '所选格坐标').slice();
const flat = (v, shape) => v.reduce((offset, i, axis) => offset * shape[axis] + i, 0);
const unflat = (n, shape) => {
  const v = new Array(shape.length);
  for(let k=shape.length-1;k>=0;k--) {v[k] = n%shape[k];n=Math.floor(n/shape[k])}
  return v;
};
const take = (a,keys) => keys.map(k=>a[k]);
const call = (name,...args) => {countCall(name); return math[name](...args)};
const fresh = () => ({axes:['x','w','y'],shape:[2,2,2],values:[1,0,0,0,0,0,0,1]});
const normalAxes = ['i','j','k','l','m','n','o','p'];
const swap = () => [[0,1],[1,0]];

export function defaultMath(tool) {
  switch(tool) {
    case 'T1': return {tensor:fresh(),order:[],rows:[],fixed:{},focus:[]};
    case 'T2': return {ports:['x','w','y'].map(id=>({id,name:id,group:'a',d:2})),focus:[0,1,0]};
    case 'T3': return {left:[[1,2],[3,4]],right:swap(),op:'contract',pairs:[[1,0]],order:[],focus:[]};
    case 'T4': return {points:[{id:'x',x:0,y:0},{id:'w',x:1,y:0},{id:'y',x:0.5,y:Math.sqrt(3)/2}],
      groups:[{id:'a',ports:['x','w','y'],d:2}],extra:[]};
    case 'T5': return {tensor:fresh(),axes:[0],matrix:swap(),maps:[],focus:[]};
    default: fail('未知工具：'+tool);
  }
}


// Keep archived 1.4.1 recipes intact; the new toolbar creates neutral tools.
// No component assumes an exercise, quantity name, or course id.
export function standaloneMath(tool) {
  switch(tool) {
    case 'T1': return {tensor:{axes:['i','j'],shape:[2,2],values:[0,0,0,0]},
      order:[],rows:[],fixed:{},focus:[],view:'table',measureRank:false};
    case 'T2': return {ports:[{id:'p1',name:'p1',group:'g1',d:2}],focus:[]};
    case 'T3': return {left:[[0]],right:[[0]],op:'contract',pairs:[],order:[],focus:[]};
    case 'T4': return {mode:'measure',points:[{id:'P1',x:0,y:0}],groups:[],extra:[]};
    case 'T5': return {tensor:{axes:['i'],shape:[2],values:[0,0]},axes:[0],matrix:[[1,0],[0,1]],maps:[],
      focus:[],progress:1,measureRank:false};
    default: fail('未知工具：'+tool);
  }
}
const optionalFields = Object.freeze({T1:['view','measureRank'],T4:['mode','selection'],T5:['progress','measureRank']});
function configuration(tool,config){
  const defaults=defaultMath(tool);
  fields(config,[...Object.keys(defaults),...(optionalFields[tool]??[])],tool+' 参数');
  const c={...defaults,...config};
  if(c.view!==undefined)check(c.view==='table'||c.view==='layers','张量视图须为 table 或 layers');
  if(c.measureRank!==undefined)check(typeof c.measureRank==='boolean','展开秩开关须为布尔值');
  if(c.mode!==undefined)check(['points','measure','cost'].includes(c.mode),'凸包模式须为 points、measure 或 cost');
  if(c.selection!==undefined){
    check(c.mode==='measure','参与点选择只用于凸包测量');
    list(c.selection,128,'测量参与点').forEach(id=>key(id,'参与点 ID'));
    check(unique(c.selection),'参与点不能重复');
  }
  if(c.progress!==undefined)check(typeof c.progress==='number'&&Number.isFinite(c.progress)&&c.progress>=0&&c.progress<=1,
    '变换进度须在 0–1 之间');
  return c;
}

// Tensor input normalisation also strips any claimed provenance. Only T2 can
// mint a shared-index construction. A snapshot or a local map cannot do so.
function tensorOf(raw, what='张量') {
  if(Array.isArray(raw)){
    let row=raw, count=1;
    const shape=[];
    while(Array.isArray(row)) {
      check(row.length && shape.length < AXES,what+' 不能为空或超过 '+AXES+' 轴');
      count=product([count,row.length], DENSE, what+' 稠密格数');
      shape.push(row.length);row=row[0];
    }
    const values=[];
    function read(x,i) {
      if(i===shape.length){values.push(finite(x,what+' 第 '+values.length+' 格'));return}
      check(Array.isArray(x)&&x.length===shape[i],what+' 各行长度不符，不能使用锯齿数组');
      for(const v of x)read(v,i+1);
    }
    read(raw,0); raw={axes:normalAxes.slice(0,shape.length),shape,values};
  }
  check(record(raw),what+' 需要带 axes、shape 与 values 或 sparse 的张量');
  const shape = [...list(raw.shape,AXES,what+' 各轴长度')], axes = [...list(raw.axes,AXES,what+' 轴名')];
  check(axes.length===shape.length && unique(axes),what+' 轴名重复或轴数与长度不符');
  axes.forEach(x=>key(x));
  shape.forEach((d,i)=>check(integer(d),what+' 轴 '+axes[i]+' 长度应为 1–'+SIDE+' 的整数'));
  const n=product(shape), tensor={axes,shape};
  fields(raw,['axes','shape','basis','directions','values','sparse','shared'],what);
  if(raw.basis!==undefined){
    check(Array.isArray(raw.basis) && raw.basis.length===axes.length,what+' 基序与轴数不符');
    tensor.basis=raw.basis.map((v,i)=>{
      check(Array.isArray(v)&&v.length===shape[i]&&v.length<=DENSE,what+' 轴 '+axes[i]+' 基序长度不符或超限');
      const labels=v.map(z=>key(typeof z==='number' ? String(finite(z)) : z,'基序'));
      check(unique(labels),what+' 轴 '+axes[i]+' 基序标签重复');return labels;
    });
  }
  if(raw.directions!==undefined) {
    check(Array.isArray(raw.directions)&&raw.directions.length===axes.length,what+' 腿方向数量不符');
    tensor.directions=raw.directions.map(x=>key(x,'腿方向'));
  }
  check((raw.values!==undefined)!==(raw.sparse!==undefined),what+' 请选择 values 或 sparse 一种存储方式');
  let nonzero=0, read;
  if(raw.values!==undefined) {
    check(n<=DENSE,what+' 稠密上限 '+DENSE+' 格，请改用稀疏条目');
    check(Array.isArray(raw.values)&&raw.values.length===n,what+' 长度不符：需要 '+n+' 格');
    tensor.values=seq(n,i=>{const x=finite(raw.values[i],what+' 第 '+i+' 格'); if(x!==0)nonzero++;return x});
    read=idx=>tensor.values[flat(idx,shape)];
  } else {
    const entries=new Map();
    tensor.sparse=list(raw.sparse,SPARSE,what+' 稀疏条目').map(e=>{
      fields(e,['index','value'],what+' 稀疏值 {index:[…], value:数值}');
      const index=[...coord(e.index,shape)], offset=flat(index,shape), value=finite(e.value);
      check(!entries.has(offset),what+' 重复稀疏坐标 '+index.join(','));
      entries.set(offset,value);if(value!==0)nonzero++;
      return {index,value};
    });
    read=idx=>entries.get(flat(idx,shape))??0;
  }
  return {tensor,shape,axes,n,nonzero,read};
}

// Numerical rank of this flattening only, never tensor rank. Safe integer entries
// use exact Math.js BigInt operations and a fraction-free Bareiss reduction. In the floating
// path use complete pivoting, reporting the actual absolute cutoff.
function matrixRank(rows) {
  const h=rows.length,w=rows[0].length, work=h*w*Math.min(h,w);
  const exact=rows.every(row=>row.every(Number.isSafeInteger));
  if(work>100_000 || Math.max(h,w)>512)
    return {rank:null,threshold:null,algorithm:'未计算：矩阵秩超出单次预算（长边 ≤ 512 且行×列×短边 ≤ 100000）'};
  const scale=Math.max(...rows.flat().map(Math.abs)), cutoff=exact?0:Math.max(h,w)*Number.EPSILON;
  // Compare pivots in units of max |Aij| to avoid overflow on large finite
  // inputs and underflow on tiny ones. Any non-integer branch has scale > 0.
  const threshold=scale*cutoff;
  const a=rows.map(r=>exact?r.map(BigInt):r.map(v=>v/scale));
  let rank=0,previous=1n;
  for(let k=0;k<Math.min(h,w);k++){
    let pi=-1,pj=-1, best=cutoff;
    search:for(let i=k;i<h;i++)for(let j=k;j<w;j++){
      if(exact){if(a[i][j]!==0n){pi=i;pj=j;break search}}
      else if(Math.abs(a[i][j])>best){best=Math.abs(a[i][j]);pi=i;pj=j}
    }
    if(pi===-1)break;
    [a[pi],a[k]]=[a[k],a[pi]];
    if(pj!==k)for(const row of a)[row[pj],row[k]]=[row[k],row[pj]];
    rank++;
    const head=a[k].slice(k+1);
    if(!head.length) break;
    for(let i=k+1;i<h;i++){
      if(exact){
        // Bareiss invariant: all entries are signed minors. The division by
        // the previous pivot is exact, including after row/column swaps.
        const p=a[k][k], u=a[i][k];
        if(u===0n&&p===previous) continue;
        const x=a[i].slice(k+1), v=call('subtract',call('multiply',x,p),call('multiply',head,u));
        const tail=previous===1n?v:call('divide',v,previous);
        for(let j=k+1;j<w;j++)a[i][j]=tail[j-k-1];
      }else if(a[i][k]!==0){
        const coefficient=call('divide',a[i][k],a[k][k]);
        const tail=call('subtract',a[i].slice(k+1),call('multiply',head,coefficient));
        for(let j=k+1;j<w;j++)a[i][j]=finite(tail[j-k-1],'消元结果');
      }
    }
    if(exact)previous=a[k][k];
  }
  return {rank,threshold,algorithm:exact?'Math.js BigInt · Bareiss 消元（安全整数精确）':'Math.js · 全主元消元（阈值 = 最大元绝对值 × 较长边 × ε）'};
}
// A detachable consumer of the matrix output. It does not read T1's
// viewport state, and its cutoff belongs to this matrix alone.
export function analyzeMatrix(raw) {
  const source=tensorOf(raw,'待判秩矩阵');
  check(source.shape.length===2,'矩阵秩需要二维输入');
  return {...matrixRank(asGrid(source,[0],[1])),shape:[...source.shape]};
}
const deferredRank={rank:null,threshold:null,algorithm:'未请求矩阵秩；可把展开矩阵连接到独立的秩工具'};
const firstMatrix = t => {
  const h=t.shape[0]??1,w=t.values.length/h;
  return seq(h,i=>t.values.slice(i*w,(i+1)*w));
};
const permutation = (keys, labels, name) => {
  check(Array.isArray(keys)&&keys.length===labels.length&&unique(keys)&&keys.every(k=>labels.includes(k)),name+' 必须不重不漏地列出所有轴');return keys;
};
function browse(c, inputs) {
  const source=tensorOf(inputs.tensor??c.tensor), {tensor,axes,shape,read,n,nonzero}=source;
  // An unchanged, live source may carry its actual equation classes through
  // the tensor port. This metadata never propagates into a slice or snapshot.
  if(Array.isArray(inputs.tensor?.shared))tensor.shared=structuredClone(inputs.tensor.shared);
  const order=permutation(c.order?.length===0?axes:c.order,axes,'换轴顺序');
  check(record(c.fixed),'固定切片格式应为 {轴名:下标}');
  const focus=focusOf(c,shape);
  for(const [id,v] of Object.entries(c.fixed)){
    const i=axes.indexOf(id);check(i>=0,'不存在轴 '+id);
    coord([v],[shape[i]],id+' 轴切片');focus[i]=v;
  }
  const open=order.filter(id=>!Object.hasOwn(c.fixed,id));
  const rows=c.rows?.length===0?open.slice(0,1):c.rows;
  check(Array.isArray(rows)&&unique(rows)&&rows.every(id=>open.includes(id)),'展开行轴无效、重复或已固定');
  const cols=open.filter(id=>!rows.includes(id));
  const axisNumbers=labels=>labels.map(id=>axes.indexOf(id)), ri=axisNumbers(rows), ci=axisNumbers(cols), si=axisNumbers(open);
  const rs=take(shape,ri),cs=take(shape,ci),ss=take(shape,si);
  const height=product(rs),width=product(cs),count=height*width;
  const row=flat(take(focus,ri),rs),col=flat(take(focus,ci),cs);
  const windowOnly=count>DENSE || height>512 || width>512;
  const projected=windowOnly||height>48||width>64;
  const rowStart=projected?Math.max(0,Math.min(row-6,height-12)):0;
  const colStart=projected?Math.max(0,Math.min(col-6,width-12)):0;
  const rowKeys=seq(projected?Math.min(12,height):height,i=>unflat(i+rowStart,rs));
  const colKeys=seq(projected?Math.min(12,width):width,i=>unflat(i+colStart,cs));
  const original=(positions,indices,v)=>{positions.forEach((p,i)=>v[p]=indices[i]);return v};
  const indices=rowKeys.map(r=>colKeys.map(k=>original(ci,k,original(ri,r,focus.slice()))));
  const window=indices.map(r=>r.map(read));
  const labels=(positions,coords)=>coords.length?coords.map((v,i)=>tensor.basis?tensor.basis[positions[i]][v]+'['+v+']':String(v)).join(','):'∅';
  const slice={axes:open,shape:ss};
  if(tensor.basis)slice.basis=take(tensor.basis,si);
  if(tensor.directions)slice.directions=take(tensor.directions,si);
  if(tensor.sparse) slice.sparse=tensor.sparse.filter(e=>Object.entries(c.fixed).every(([k,v])=>e.index[axes.indexOf(k)]===v))
    .map(e=>({index:take(e.index,si),value:e.value}));
  else slice.values=seq(count,k=>read(original(si,unflat(k,ss),focus.slice())));
  const matrix=windowOnly?null:!projected?window:seq(height,i=>seq(width,j=>
    read(original(ci,unflat(j,cs),original(ri,unflat(i,rs),focus.slice())))));
  const rank=c.measureRank===false?deferredRank:windowOnly?{rank:null,threshold:null,algorithm:'仅给出可验证统计；不以局部窗口代替整个展开秩'}:matrixRank(matrix);
  const note=windowOnly?'仅显示所选格附近窗口，完整展开 '+height+'×'+width+'。切片或缩小后再连接矩阵。':projected?'展开 '+height+'×'+width+'，仅展示所选格附近窗口；矩阵端口仍输出全表。':'';
  const sliceNonzero=(slice.values??slice.sparse.map(e=>e.value)).filter(v=>v!==0).length;
  return {tensor,slice,order,rows,cols,matrix,window,indices,shape,count:n,nonzero,
    row,col,rowStart,colStart,height,width,sliceCount:count,sliceNonzero,
    rowLabels:rowKeys.map(v=>labels(ri,v)),colLabels:colKeys.map(v=>labels(ci,v)),
    focus,value:read(focus),...rank,note,
    summary:shape.join('×')+' · '+nonzero+'/'+n+' 非零 · 展开 '+height+'×'+width+' · 秩 '+(rank.rank??'未算')};
}

// Each equality class has exactly one independent choice. Enumerate those
// choices, not every forbidden tuple. A port is never lost on unbinding.
function bind(c,inputs){
  const portList=list(c.ports,AXES,'端口');check(portList.length,'至少需要一个端口');
  const table=new Map(), axes=[],shape=[],labels=[];
  for(const p of portList){
    fields(p,['id','name','group','d','domain'],'端口');
    const id=key(p.id,'端口 ID'),name=key(p.name??id,'端口名'),g=key(p.group,'变量'),d=inputs.d??p.d;
    check(!axes.includes(id),'重复端口 ID：'+id);
    check(integer(d),'端口 '+name+' 的档数必须为 1–'+SIDE+' 的整数');
    if(p.domain!==undefined){
      check(Array.isArray(p.domain)&&p.domain.length===d&&d<=SPARSE,'端口 '+name+' 的取值域与档数不符');
      const values=p.domain.map(v=>key(typeof v==='number'?String(finite(v)):v,'取值'));
      check(unique(values),'端口 '+name+' 的取值域有重复值');
    }
    if(!table.has(g))table.set(g,{id:g,ports:[],d});
    const group=table.get(g),prev=portList[axes.indexOf(group.ports[0])];
    const labelSet=p.domain?.map(String);
    // A named domain is normalized with the same string representation
    // as tensor basis labels. An omitted domain is structurally identical
    // to literal labels '0', '1', ... in their natural order.
    if(prev){
      const prior=prev.domain?.map(String);
      const sameDomain=(!prior&&!labelSet)||
        (prior&&labelSet?prior.length===labelSet.length&&prior.every((v,i)=>v===labelSet[i]):
        (prior??labelSet).every((v,i)=>v===String(i)));
      check(group.d===d&&sameDomain,
        '取值域冲突：'+(prev?.name??prev?.id)+' 与 '+name+' 的变量 '+g+' 档数或基序不同');
    }
    axes.push(id);shape.push(d);labels.push(name);group.ports.push(id);
  }
  const groups=[...table.values()],dims=groups.map(g=>g.d), count=product(shape),nonzero=product(dims);
  check(count<=DENSE||nonzero<=SPARSE,'合法元组数 '+nonzero+' 超过窗口稀疏预算 '+SPARSE+'，请先减少独立指标或档数');
  const groupIndices=portList.map(p=>groups.findIndex(g=>g.id===p.group));
  const all=seq(nonzero,k=>take(unflat(k,dims),groupIndices));
  const tensor={axes,shape,shared:groups};
  if(portList.some(p=>p.domain!==undefined)){
    check(shape.every(d=>d<=SPARSE),'带命名取值域时单端至多 '+SPARSE+' 档');
    tensor.basis=portList.map(p=>p.domain?.map(String)??range(inputs.d??p.d).map(String));
  }
  if(count<=DENSE){
    tensor.values=new Array(count).fill(0);for(const v of all)tensor.values[flat(v,shape)]=1;
  } else tensor.sparse=all.map(index=>({index,value:1}));
  const focus=focusOf(c,shape);
  const conflict=[],equations=[],constraints=[];
  for(const g of groups){
    const positions=g.ports.map(id=>axes.indexOf(id));
    equations.push(positions.map(i=>labels[i]).join(' = ')+(positions.length===1?' 独立':''));
    for(const i of positions.slice(1)){
      const a=positions[0];
      const displayAt=(p,v)=>tensor.basis?.[p]?.[v]??String(v);
      const equal=focus[a]===focus[i];
      constraints.push({left:axes[a],right:axes[i],relation:'equals',variable:g.id,satisfied:equal,
        leftValue:displayAt(a,focus[a]),rightValue:displayAt(i,focus[i])});
      if(!equal)conflict.push(labels[a]+'='+displayAt(a,focus[a])+' 与 '+labels[i]+'='+displayAt(i,focus[i])+' 违反 '+labels[a]+' = '+labels[i]);
    }
  }
  const value=conflict.length?0:1,tuples=all.slice(0,TRACE);
  const text=equations.join('；');
  const domains=portList.map((p,i)=>({port:axes[i],name:labels[i],size:shape[i],...(p.domain?{labels:p.domain.map(String)}:{})}));
  return {tensor,groups,nonzero,count,shape,focus,value,equations:text,tuples,domains,constraints,
    allowed:tuples.map(v=>v.join(shape.some(d=>d>10)?',':'')),
    reason:conflict.join('；')||'允许：'+text+'；各独立变量可分别取值。',
    note:nonzero>TRACE?'允许列表仅列前 '+TRACE+' 项；非零计数为精确值。':'',
    summary:text+' · 允许 '+nonzero+'/'+count};
}

function fields(o,allowed,kind){
  check(record(o),kind+' 需要普通对象');
  for(const k of Object.keys(o))check(allowed.includes(k),kind+' 未知字段：'+k.slice(0,64));
}
function asGrid(source,rowDims,colDims){
  check(source.n<=DENSE,'矩阵化前请先切片，最多 '+DENSE+' 格');
  const {shape,read}=source, h=take(shape,rowDims),w=take(shape,colDims);
  const assign=(a,keys,values)=>keys.forEach((key,i)=>a[key]=values[i]);
  const cols=seq(product(w),i=>unflat(i,w));
  return seq(product(h),i=>{
    const idx=shape.map(()=>0);assign(idx,rowDims,unflat(i,h));
    return cols.map(c=>{assign(idx,colDims,c);return read(idx)});
  });
}
function transformGrid(A,B){
  // Both arguments have exactly two dimensions, even for scalar contractions.
  const result=call('multiply',A,B);
  return result.map(r=>r.map(v=>finite(v,'矩阵乘积')));
}
const display = v=>'['+v.join(',')+']';
function dotTrace(A,B,i,j,indices,tag=''){
  let s=0;
  return seq(Math.min(A[i].length,TRACE),k=>{
    const a=A[i][k],b=B[k][j],v=finite(a*b,'乘积');
    s=finite(s+v,'部分和');
    return {label:tag+display(unflat(k,indices))+'：'+a+' × '+b,product:v,sum:s};
  });
}
function combine(c,inputs){
  const L=tensorOf(inputs.left??c.left,'左张量'), R=tensorOf(inputs.right??c.right,'右张量');
  const left=L.axes.map(x=>'A:'+x),right=R.axes.map(x=>'B:'+x);
  const legs={left,right,leftShape:L.shape,rightShape:R.shape,
    leftDirections:L.tensor.directions??L.axes.map(()=> '未指定'),rightDirections:R.tensor.directions??R.axes.map(()=>'未指定')};
  const {op}=c;
  check(['contract','product','sum'].includes(op),'操作必须是 contract、product 或 sum');
  const ln=range(left.length),rn=range(right.length);
  let free, dims, lp,rp,lf,rf,summed,formula,inner=1;
  if(op==='contract'){
    const pairs=list(c.pairs,AXES,'收缩线');
    pairs.forEach(pair=>coord(pair,[ln.length,rn.length],'收缩线'));
    lp=pairs.map(pair=>pair[0]); rp=pairs.map(pair=>pair[1]);
    check(unique(lp)&&unique(rp),'同一条腿不能重复接线；多端相等请接入显式复制张量');
    for(const [a,b] of pairs)check(L.shape[a]===R.shape[b],left[a]+' 长度 '+L.shape[a]+' 与 '+right[b]+' 长度 '+R.shape[b]+' 不匹配');
    lf=ln.filter(i=>!lp.includes(i));rf=rn.filter(i=>!rp.includes(i));
    free=take(left,lf).concat(take(right,rf));dims=take(L.shape,lf).concat(take(R.shape,rf));summed=take(L.shape,lp);
    inner=product(summed,WORK,'求和项数');
    formula=pairs.length?'Σ ('+pairs.map(([a,b])=>left[a]+'='+right[b]+' ∈ [0,'+(L.shape[a]-1)+']').join('，')+') A · B':'A ⊗ B（无求和，保留所有自由腿）';
  }else{
    check(ln.length===rn.length&&ln.length>=1,'按点配对或分块需要相同的非零轴数');
    const sign=op==='product'?'×':'⊕';
    free=ln.map(i=>left[i]+sign+right[i]);
    dims=ln.map(i=>op==='product'?L.shape[i]*R.shape[i]:L.shape[i]+R.shape[i]);
    formula=op==='product'?'逐点配对：k = i · dim(B) + j；值 A[i] × B[j]':'逐点直和：全在前段取 A，全在后段取 B，跨块为 0';
  }
  check(free.length<=AXES,'输出轴数超过 '+AXES+'，请先收缩或固定切片');
  const order=permutation(c.order?.length===0?range(free.length):c.order,range(free.length),'输出轴序');
  const shape=take(dims,order),count=product(shape,DENSE,'输出格数'),cost=product([count,inner],WORK,'收缩乘加数');
  check(L.n<=DENSE && R.n<=DENSE,'输入展开超过 '+DENSE+' 格，请先切片');
  const focus=focusOf(c,shape), inverse=range(free.length).map(k=>order.indexOf(k));
  // Parenthesized leg names may collide after repeated composition. IDs remain
  // unambiguous within each tensor even for identical input labels.
  const names=take(free,order), axes=names.map((s,i)=>s.length>64||!unique(names)?'out'+i:s);
  if(!unique(axes))axes.splice(0,axes.length,...normalAxes.slice(0,axes.length));
  let values,terms;
  if(op==='contract'){
    const A=asGrid(L,lf,lp),B=asGrid(R,rp,rf),AB=transformGrid(A,B);
    const pick=idx=>{
      const xy=take(idx,inverse);
      return [flat(xy.slice(0,lf.length),take(L.shape,lf)),flat(xy.slice(lf.length),take(R.shape,rf))];
    };
    values=seq(count,i=>{const [a,b]=pick(unflat(i,shape));return AB[a][b]});
    const [i,j]=pick(focus);
    terms=dotTrace(A,B,i,j,summed);
    const ox=take(focus,inverse),a0=new Array(L.axes.length),b0=new Array(R.axes.length);
    lf.forEach((axis,k)=>a0[axis]=ox[k]);rf.forEach((axis,k)=>b0[axis]=ox[k+lf.length]);
    terms.forEach((term,k)=>{
      const digits=unflat(k,summed),a=a0.slice(),b=b0.slice();
      lp.forEach((axis,i)=>a[axis]=digits[i]);rp.forEach((axis,i)=>b[axis]=digits[i]);
      term.leftIndex=a;term.rightIndex=b;term.leftValue=L.read(a);term.rightValue=R.read(b);
    });
  }else{
    values=seq(count,i=>{
      const xy=take(unflat(i,shape),inverse);
      let label,v;
      if(op==='product'){
        const a=xy.map((k,j)=>Math.floor(k/R.shape[j])), b=xy.map((k,j)=>k%R.shape[j]);
        const l=L.read(a),r=R.read(b);v=finite(call('multiply',l,r),'配对积');
        label='A'+display(a)+' × B'+display(b)+' = '+l+' × '+r;
      } else if(xy.every((x,k)=>x<L.shape[k])) {v=L.read(xy);label='前块 A'+display(xy)}
      else if(xy.every((x,k)=>x>=L.shape[k])){const b=xy.map((x,k)=>x-L.shape[k]);v=R.read(b);label='后块 B'+display(b)}
      else{v=0;label='不同点落在不同块，故为零'}
      if(i===flat(focus,shape))terms=[{label,product:v,sum:v}];
      return v;
    });
  }
  const tensor={axes,shape,values}, matrix=firstMatrix(tensor);
  return {tensor,matrix,leftTensor:L.tensor,rightTensor:R.tensor,shape,count,cost,formula,legs,free,order,terms,focus,value:values[flat(focus,shape)],
    note:inner>TRACE?'展开前 '+TRACE+' 项（共 '+inner+' 项），总值为完整计算结果。':'',
    summary:({contract:inner===1&&c.pairs.length===0?'外积':'收缩',product:'配对积',sum:'分块直和'})[op]+' · '+(shape.join('×')||'标量')+' · '+cost+' 格次'};
}

function coordinate(v){
  if(typeof v==='string'){
    const source=v.replace(/√\s*(\d+(?:\.\d+)?)/g,'sqrt($1)').replaceAll('√(','sqrt(');
    const p=parseExpression(source);
    check(!p.symbols.length&&!p.calls.length,'坐标只支持常量表达式，如 sqrt(3)/2');
    v=p.run(()=>NaN);
  }
  check(Math.abs(finite(v,'坐标'))<=1e12,'坐标绝对值须 ≤ 10¹²');return v;
}
function measure(points) {
  // Andrew monotone chain on geometric locations, never on variable IDs.
  // Collinear endpoints contribute one segment in each direction, so that
  // Δ for a single segment equals its length, not half its length.
  const sorted=points.slice().sort((a,b)=>a.x-b.x||a.y-b.y);
  const uniquePoints=sorted.filter((p,i)=>i===0||p.x!==sorted[i-1].x||p.y!==sorted[i-1].y);
  const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  function chain(ordered){
    const stack=[];
    for(const p of ordered){
      while(stack.length>=2&&cross(stack.at(-2),stack.at(-1),p)<=0) stack.pop();
      stack.push(p);
    }
    return stack.slice(0,-1);
  }
  const loop=uniquePoints.length<=2?uniquePoints:chain(uniquePoints).concat(chain(uniquePoints.slice().reverse()));
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const lengths=loop.length===1?[]:loop.map((p,i)=>dist(p,loop[(i+1)%loop.length]));
  let diameter=0;
  for(let i=0;i<loop.length;i++)for(let j=0;j<i;j++)diameter=Math.max(diameter,dist(loop[i],loop[j]));
  const perimeter=lengths.reduce((a,b)=>a+b,0);
  // A convex polygon is the union of triangles from its first vertex.
  // Use relative coordinates (not x·y products about the canvas origin);
  // this preserves the area of small regions far away from the origin.
  let area=0;
  for(let i=2;i<loop.length;i++)area+=cross(loop[0],loop[i-1],loop[i])/2;
  return {hull:loop.map(p=>p.id),lengths,perimeter,diameter,delta:perimeter/2,area:Math.abs(area)};

}
function geometry(c,inputs){
  const byId=new Map();
  const points=list(inputs.points??c.points,128,'点集').map(p=>{
    fields(p,['id','x','y','name','locked'],'几何点');
    const id=key(p.id,'点 ID');check(!byId.has(id),'重复的点 ID：'+id);
    if(p.name!==undefined)key(p.name,'点名');
    check(p.locked===undefined||typeof p.locked==='boolean','点锁定标记必须为布尔值');
    const point={...p,x:coordinate(p.x),y:coordinate(p.y)};byId.set(id,point);return point;
  });
  check(points.length,'点集不能为空');
  if(c.mode==='points')return {points,hull:[],lengths:[],summary:points.length+' 个点'};
  const selected=c.selection?.length?c.selection.map(id=>{
    check(byId.has(id),'测量找不到参与点 '+id+'；请核对被引用的点集');
    return byId.get(id);
  }):points;
  const measurement={...measure(selected),points:selected};

  if(c.mode==='measure')return {...measurement,points,measurement,
    summary:'周长 '+Number(measurement.perimeter.toPrecision(6))+' · 面积 '+Number(measurement.area.toPrecision(6))+' · 直径 '+Number(measurement.diameter.toPrecision(6))};
  const source=list(inputs.groups??c.groups,64,'参与点组').concat(list(c.extra,64,'附加变量'));
  const seen=new Set();
  const groups=source.map(g=>{
    fields(g,['id','ports','d'],'独立变量');
    const id=key(g.id,'独立变量 ID'), ports=list(g.ports,128,'参与点'), d=g.d;
    check(!seen.has(id),'重复变量 ID：'+id);seen.add(id);
    check(integer(d,Number.MAX_SAFE_INTEGER),id+' 的档数必须是正的安全整数');
    check(ports.length&&unique(ports),id+' 的参与点不能为空或重复');
    const selected=ports.map(p=>{check(byId.has(p),'找不到参与点 '+p+'，请核对变量 '+id+' 的端口 ID');return byId.get(p)});
    const stats=measure(selected),log=Math.log2(d);
    return {id,ports,d,...stats,log,cost:stats.delta*log};
  });
  const cost=groups.reduce((a,g)=>a+g.cost,0), geometry={...measurement,cost,groups};
  return {...geometry,measurement,geometry,summary:'Δ = '+Number(geometry.delta.toPrecision(6))+' · 成本 '+Number(cost.toPrecision(6))+'（辅助平面）'};
}

function local(c,inputs) {
  const source=tensorOf(inputs.tensor??c.tensor), before=source.tensor, progress=c.progress??1;
  check(source.n<=DENSE,'局部映射前请先固定部分轴，最多 '+DENSE+' 格');
  const specs=[{axes:c.axes,matrix:inputs.matrix??c.matrix}, ...list(c.maps,AXES-1,'附加映射')];
  const used=new Set();
  const maps=specs.map((m,i)=>{
    fields(m,['axes','matrix'],'局部映射');
    const chosen=list(m.axes,AXES,'联合轴序');
    check(chosen.length>0,'请选择至少一条腿');
    chosen.forEach(k=>{
      check(Number.isSafeInteger(k)&&k>=0&&k<source.shape.length,'局部映射的轴越界');
      check(!used.has(k),'同一轴不能重复映射：'+source.axes[k]);used.add(k);
    });
    const columns=product(take(source.shape,chosen)), mat=tensorOf(m.matrix,'映射矩阵');
    check(mat.shape.length===2&&mat.shape[1]===columns,'第 '+(i+1)+' 个映射期望 '+columns+' 列（按 '+take(source.axes,chosen).join('、')+' 顺序）');
    check(mat.n<=DENSE,'局部映射矩阵超过 '+DENSE+' 格，请先缩小维数');
    const targetMatrix=asGrid(mat,[0],[1]);
    check(progress===1||targetMatrix.length===columns,
      '逐步变换只适用于等维方阵；长方矩阵直接使用完整变换');
    const matrix=progress===1?targetMatrix:targetMatrix.map((r,i)=>r.map((v,j)=>
      finite((i===j?1-progress:0)+progress*v,'插值矩阵')));
    return {chosen, columns, matrix, targetMatrix};
  });
  // Group all legs of each joint map in the order specified by the user.
  // The output axis replaces the first participant in the original spatial
  // order. The flattening cut compares whole groups, never half a joint map.
  const blocks=[];
  for(const k of range(source.axes.length)){
    const m=maps.find(m=>m.chosen.includes(k));
    if(!m)blocks.push({chosen:[k],columns:source.shape[k]});
    else if(k===Math.min(...m.chosen))blocks.push(m);
  }
  const positions=blocks.flatMap(b=>b.chosen), inputShape=blocks.map(b=>b.columns);
  const shape=blocks.map(b=>b.matrix?.length??b.columns), count=product(shape,DENSE,'局部变换的输出格数');
  const axes=blocks.map(b=>take(source.axes,b.chosen).join('·'));
  if(!unique(axes)||axes.some(a=>a.length>64))axes.splice(0,axes.length,...normalAxes.slice(0,blocks.length));
  const focus=focusOf(c,shape);
  const intermediates=[],dims=inputShape.slice();let cost=0;
  for(let k=0;k<blocks.length;k++){
    const b=blocks[k];if(!b.matrix)continue;
    dims[k]=shape[k];const n=product(dims,DENSE,'中间张量格数');
    cost+=n*b.columns;
    check(cost<=WORK,'局部映射超出 '+WORK+' 次乘加，先缩小映射维数');
  }
  // Matricize along the selected block and reuse the installed Math.js
  // multiply routine. No hidden writes into the source or assumed branch.
  const initial={axes,shape:inputShape,values:seq(source.n,k=>{
    const reordered=unflat(k,take(source.shape,positions)), original=[];
    positions.forEach((v,i)=>original[v]=reordered[i]);return source.read(original);
  })};
  let t=initial;
  for(let k=0;k<blocks.length;k++){
    const b=blocks[k];if(!b.matrix)continue;
    const other=range(t.shape.length).filter(i=>i!==k),out=t.shape.slice();out[k]=shape[k];
    const grid=asGrid(tensorOf(t),[k],other);
    const result=transformGrid(b.matrix,grid);
    const columns=take(t.shape,other),n=product(out);
    const next={axes,shape:out,values:seq(n,j=>{
      const coord=unflat(j,out);return result[coord[k]][flat(take(coord,other),columns)];
    })};
    intermediates.push({point:axes[k],input:t.shape,output:out});
    t=next;
  }
  const matrix=firstMatrix(t), prior=c.measureRank===false?deferredRank:matrixRank(firstMatrix(initial)),
    after=c.measureRank===false?deferredRank:matrixRank(matrix);
  // For the inspected cell enumerate original coordinates contributing to it.
  // Unselected points contribute Kronecker deltas, so their coordinates stay fixed.
  const terms=[], activeDims=blocks.filter(b=>b.matrix).map(b=>b.columns);
  const termCount=product(activeDims), show=Math.min(termCount,TRACE);
  let sum=0;
  for(let i=0;i<show;i++){
    const choices=unflat(i,activeDims);let col=0;
    const index=blocks.map((b,k)=>b.matrix?choices[col++]:focus[k]), origin=[];
    const factors=[];
    for(let k=0;k<blocks.length;k++){
      const b=blocks[k], digits=unflat(index[k],take(source.shape,b.chosen));
      b.chosen.forEach((v,j)=>origin[v]=digits[j]);
      if(b.matrix)factors.push(b.matrix[focus[k]][index[k]]);
    }
    const v=source.read(origin);const productValue=factors.reduce((a,b)=>finite(a*b,'局部展开项'),v);
    sum=finite(sum+productValue,'局部展开部分和');
    terms.push({label:factors.join(' × ')+' × A'+display(origin)+' ('+v+')',product:productValue,sum});
  }
  const formula=blocks.filter(b=>b.matrix).map(b=>'M['+take(source.axes,b.chosen).join(',')+'] '+b.matrix.length+'×'+b.columns).join('；')+'；行=输出，列=输入；其余点恒等';
  return {tensor:t,matrix,before,progress,maps:maps.map(m=>({axes:take(source.axes,m.chosen),matrix:m.matrix,targetMatrix:m.targetMatrix})),beforeRank:prior.rank,beforeThreshold:prior.threshold,beforeAlgorithm:prior.algorithm,...after,
    shape,count,focus,value:t.values[flat(focus,shape)],cost,formula,terms,termCount,intermediates,
    note:termCount>TRACE?'完整结果由逐点乘法计算；仅列前 '+TRACE+' 项（共 '+termCount+' 项）。':'',
    summary:'按首点切分的矩阵秩 '+(prior.rank??'未算')+' → '+(after.rank??'未算')+' · 不自动推断谱值'};
}

const evaluators={T1:browse,T2:bind,T3:combine,T4:geometry,T5:local};
export function evaluateMath(tool,config={},inputs={}){
  const c=configuration(tool,config);
  if(tool==='T2'&&config.focus===undefined&&(c.ports?.length!==3||c.ports?.[1]?.d===1||inputs.d===1))c.focus=[];
  return evaluators[tool](c,inputs);
}

// The graph validator has no access to upstream values. Check structural
// invariants here; shape- and name-dependent checks run on resolved inputs.
export function validateMathConfig(tool,config){
  const c=configuration(tool,config);
  function indices(a,label){
    list(a,AXES,label).forEach(v=>check(Number.isSafeInteger(v)&&v>=0&&v<SIDE,label+' 应为非负整数下标'));
  }
  if('focus'in c)indices(c.focus,'所选格');
  if('tensor'in c)tensorOf(c.tensor);
  if(tool==='T1'){
    check(record(c.fixed),'切片须为对象');
    check(Object.keys(c.fixed).length<=AXES,'固定轴数过多');
    for(const [a,v] of Object.entries(c.fixed)){key(a);indices([v],'切片坐标')}
    for(const a of [c.rows,c.order]){list(a,AXES,'轴序').forEach(k=>key(k));check(unique(a),'重复轴')}
  } else if(tool==='T2'){bind({...c,focus:[]},{});}
  else if(tool==='T3'){
    tensorOf(c.left);tensorOf(c.right);indices(c.order,'输出轴序');
    check(unique(c.order)&&['contract','sum','product'].includes(c.op),'重复轴或操作无效');
    const pairs=list(c.pairs,AXES,'收缩线');
    pairs.forEach(p=>coord(p,[AXES,AXES],'收缩线'));
    check(unique(pairs.map(p=>p[0]))&&unique(pairs.map(p=>p[1])),'腿不能重复接线');
  } else if(tool==='T4'){
    // A connected group's ports may differ from the unconnected defaults.
    geometry({...c,groups:[],...(c.mode==='measure'?{selection:[]}:{})},{});
    list(c.groups,64,'参与点组').forEach(g=>{
      fields(g,['id','ports','d'],'独立变量');key(g.id);
      check(integer(g.d,Number.MAX_SAFE_INTEGER),'档数须为正整数');
      list(g.ports,128,'参与点').forEach(p=>key(p));check(g.ports.length&&unique(g.ports),'参与点不能为空或重复');
    });
    check(unique(c.groups.map(g=>g.id)),'重复变量 ID');
  }else if(tool==='T5'){
    const used=[];
    for(const m of [{axes:c.axes,matrix:c.matrix},...list(c.maps,AXES-1,'局部映射')]){
      fields(m,['axes','matrix'],'局部映射');
      check(list(m.axes,AXES,'映射轴').length&&m.axes.every(k=>Number.isSafeInteger(k)&&k>=0&&k<AXES),'局部映射轴应为 0–7');
      used.push(...m.axes);check(tensorOf(m.matrix).shape.length===2,'局部线性变换需要矩阵');
    }
    check(unique(used),'两点不能使用同一条腿');
  }
  return true;
}
