// Independent numerical oracles for T1–T5. No course IDs or app fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { defaultMath, evaluateMath, validateMathConfig } from '../public/atg-math.js';
import { engineEvidence } from '../public/engine.js';

const run=(t,c={},inputs={})=>evaluateMath('T'+t,c,inputs);
const defaults=i=>defaultMath('T'+i);
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const xyz=(i,j,k)=>100*i+10*j+k;
const sensor={
  axes:['设备','时刻','通道'],shape:[2,3,4],
  values:seq(24,n=>xyz((n/12)|0,Math.floor(n/4)%3,n%4)),
  basis:[['甲','乙'],['晨','午','晚'],['电压','电流','温度','位移']]
};
const almost=(actual,expected)=>assert.ok(Math.abs(actual-expected)<=1e-10*Math.max(1,Math.abs(expected)),actual+' ≠ '+expected);
const reject=(t,c,reason)=>assert.throws(()=>run(t,c),reason);
let seed=163857;
const rnd=n=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>8)%n;
const matrix=(m,n)=>seq(m,()=>seq(n,()=>rnd(11)-5));
function permutations(xs){
  if(!xs.length)return [[]];
  return xs.flatMap(x=>permutations(xs.filter(y=>y!==x)).map(rest=>[x,...rest]));
}
// Independent small-integer rank via nonzero minors (no elimination).
function combinations(a,n) {
  if(!n)return [[]];if(!a.length)return [];
  return combinations(a.slice(1),n-1).map(b=>[a[0],...b]).concat(combinations(a.slice(1),n));
}
function determinant(a){
  if(a.length===1)return a[0][0];
  return a[0].reduce((s,v,j)=>s+v*(j%2?-1:1)*determinant(a.slice(1).map(r=>r.filter((_,k)=>k!==j))),0);
}
function minorRank(a){
  for(let size=Math.min(a.length,a[0].length);size>0;size--){
    const cols=combinations(seq(a[0].length,i=>i),size);
    for(const rows of combinations(a,size))for(const ids of cols)
      if(determinant(rows.map(r=>ids.map(j=>r[j])))!==0)return size;
  }
  return 0;
}

test('T1 × T2 • 共享表、固定切片、同格回查、候选来源边界',()=>{
  const c=defaults(2), src=run(2,c);
  assert.deepEqual(src.allowed,['000','111']);
  assert.match(src.reason,/x=0.*w=1.*x = w/);
  const result=run(1,{},src);
  assert.deepEqual(result.matrix,[[1,0,0,0],[0,0,0,1]]);
  assert.equal(result.rank,2);
  assert.deepEqual(result.tensor.shared,src.groups);
  assert.equal(run(1,{tensor:result.tensor}).tensor.shared,undefined);
  const s=run(1,{fixed:{x:1}},src);assert.deepEqual(s.matrix,[[0,0],[0,1]]);
  assert.deepEqual(s.indices[1][1],[1,1,1]);
  assert.equal(s.slice.shared,undefined);
  const scalar=run(1,{fixed:{x:1,w:1,y:1}},src);assert.deepEqual(scalar.matrix,[[1]]);
  assert.deepEqual(scalar.slice,{axes:[],shape:[],values:[1]});
  assert.deepEqual(c,defaults(2));
});

test('T1 • 非对称传感器读数，所有换轴顺序、不同切分与基序',()=>{
  for(const order of permutations(sensor.axes))for(const rows of [[order[0]],order.slice(1),[order[1],order[0]]]){
    const r=run(1,{tensor:sensor,order,rows,focus:[1,2,3]});
    assert.equal(r.value,123);assert.equal(r.matrix[r.row][r.col],123);
    assert.deepEqual(r.indices[r.row][r.col],[1,2,3]);
    assert.equal(r.nonzero,23);assert.deepEqual(r.tensor,sensor);
    let seen=new Set();
    r.indices.forEach((line,i)=>line.forEach(([a,b,c],j)=>{
      assert.equal(r.matrix[i][j],xyz(a,b,c));
      seen.add(''+a+b+c);
    }));
    assert.equal(seen.size,24);
  }
  const slice=run(1,{tensor:sensor,order:['设备','通道','时刻'],fixed:{设备:1}});
  assert.deepEqual(slice.matrix,[[100,110,120],[101,111,121],[102,112,122],[103,113,123]]);
  assert.equal(slice.rowLabels[3],'位移[3]');assert.equal(slice.colLabels[2],'晚[2]');
  assert.deepEqual(slice.slice.axes,['通道','时刻']);
  assert.equal(run(1,{tensor:[1,2,3,4]}).rank,1);
  assert.equal(run(1,{tensor:[[[[0,2]]]],focus:[0,0,0,1]}).value,2);
});

test('T1 • 10¹² 格稀疏源不枚举；窗口统计、改固定层、非法输入',()=>{
  const idx=[999999,999999], tensor={axes:['a','b'],shape:[1000000,1000000],sparse:[{index:idx,value:5}]};
  const r=run(1,{tensor,focus:idx});
  assert.equal(r.matrix,null);assert.equal(r.rank,null);assert.equal(r.count,1e12);assert.equal(r.nonzero,1);
  assert.equal(r.window.length,12);assert.equal(r.window.at(-1).at(-1),5);
  assert.deepEqual(r.indices.at(-1).at(-1),idx);
  assert.equal(run(1,{tensor,fixed:{a:0}}).sliceNonzero,0);
  reject(1,{tensor:{...tensor,sparse:[...tensor.sparse,...tensor.sparse]}},/重复/);
  reject(1,{tensor:{...tensor,values:[]}},/请选择/);
  reject(1,{tensor:{...sensor,axes:['a','a','c']}},/重复/);
  reject(1,{tensor:{...sensor,values:[1,2]}},/长度/);
  reject(1,{tensor:[[1],[2,3]]},/长度/);
  reject(1,{tensor:sensor,order:['a','b','c']},/轴/);
  reject(1,{fixed:{x:2}},/越界/);
  reject(1,{focus:[1,0,-1]},/越界/);
  reject(1,{tensor:{shape:[1000,1000],axes:['a','b'],values:[]}},/稠密/);
  reject(1,{tensor:{shape:[1e6,1e6,2],axes:['a','b','c'],sparse:[]}},/上限/);
  const w=run(1,{tensor:seq(65,i=>i),focus:[64]});
  assert.equal(w.window.at(-1)[0],64);assert.equal(w.matrix.length,65);assert.equal(w.rank,1);
});

test('T1 • 96 组随机整数矩阵与独立子式判秩；近似阈值；长边降级',()=>{
  for(let k=0;k<96;k++){
    const a=matrix(1+rnd(4),1+rnd(4));
    if(k%3===0)a[0].fill(0);
    if(k%4===0)a.forEach(r=>r[0]=0);
    if(k%5===0&&a.length>1)a[1]=a[0].map(x=>x*3);
    const r=run(1,{tensor:a});assert.equal(r.rank,minorRank(a),JSON.stringify(a));assert.equal(r.threshold,0);
  }
  const p=run(1,{tensor:[[0,1.2,0],[0,0,2.1]]});assert.equal(p.rank,2);assert.ok(p.threshold>0);
  const q=run(1,{tensor:[[0.5,1.5],[1.5,4.5]]});assert.equal(q.rank,1);
  const z=run(1,{tensor:[[0,0],[0,0]]});assert.equal(z.rank,0);
  const m=Number.MAX_SAFE_INTEGER;
  assert.equal(run(1,{tensor:[[m,m-1],[m-1,m-2]]}).rank,2); // exact determinant −1
  for(const v of [1e308,1e-308,Number.MIN_VALUE]){
    assert.equal(run(1,{tensor:[[v,v],[v,-v]]}).rank,2);
    assert.equal(run(1,{tensor:[[v,v],[v,v]]}).rank,1);
  }
  const u=run(1,{tensor:matrix(51,51)});assert.equal(u.rank,null);assert.equal(u.matrix.length,51);
});

test('T2 • 共享→解除中端→全独立；改名 ID 不变，三联锁真值表；拒绝域冲突',()=>{
  const c=defaults(2); c.ports[1].group='g2';
  const r=run(2,c);assert.equal(r.value,1);assert.deepEqual(r.allowed,['000','010','101','111']);
  assert.equal(run(1,{focus:r.focus},r).value,1);
  c.ports[2].group='g3';assert.equal(run(2,c).nonzero,8);
  const four=run(2,{}, {d:4});assert.equal(four.nonzero,4);assert.equal(four.count,64);
  const signals=defaults(2);
  signals.ports.forEach((p,i)=>{p.name=['门闭','上锁','反馈'][i];p.domain=['低','高']});
  const rt=run(2,signals);assert.match(rt.reason,/门闭.*上锁/);
  assert.deepEqual(rt.tensor.axes,['x','w','y']);assert.deepEqual(rt.tensor.basis[1],['低','高']);
  signals.ports[0].domain=['高','低'];reject(2,signals,/取值域冲突.*门闭.*上锁/);
  const bad=defaults(2);bad.ports[2].d=3;reject(2,bad,/取值域冲突.*x.*y/);
  assert.throws(()=>run(2,{}, {d:0}),/档数/);
  assert.equal(run(2,{}, {d:1}).nonzero,1);
  assert.equal(run(2,{}, {d:100}).tensor.sparse.length,100);
  assert.equal(run(2,{ports:[{id:'独立',name:'灯',group:'a',d:3}]}).nonzero,3);
});

test('T3 • 接线、断开、重排、闭合双线、不同数据与错误',()=>{
  const r=run(3,{focus:[1,0]});assert.deepEqual(r.matrix,[[2,1],[4,3]]);
  assert.deepEqual(r.terms.map(t=>t.sum),[0,4]);
  assert.deepEqual(run(3,{pairs:[]}).shape,[2,2,2,2]);
  assert.deepEqual(run(3,{order:[1,0]}).matrix,[[2,4],[1,3]]);
  const closed=run(3,{pairs:[[0,1],[1,0]]});
  assert.deepEqual(closed.shape,[]);assert.equal(closed.value,5);assert.deepEqual(closed.matrix,[[5]]);
  const right=run(2).tensor;
  const copy=run(3,{left:[1,3],right,pairs:[[0,0]]});assert.deepEqual(copy.matrix,[[1,0],[0,3]]);
  reject(3,{pairs:[[0,0],[0,1]]},/重复/);reject(3,{order:[1,1]},/不重/);
  reject(3,{pairs:[[2,0]]},/越界/);
  reject(3,{right:[[1],[2],[3]]},/长度.*不匹配/);
  reject(3,{left:matrix(120,100),right:matrix(100,120)},/乘加/);
  reject(3,{left:matrix(40,40),right:matrix(40,40),pairs:[]},/输出格数/);
});

test('T3 • 按点张量积与直和（向量、矩阵、多点），保留方向说明',()=>{
  const v={left:[1,2],right:[3,4,5],pairs:[]};
  assert.deepEqual(run(3,{...v,op:'product'}).tensor.values,[3,4,5,6,8,10]);
  assert.deepEqual(run(3,{...v,op:'sum'}).tensor.values,[1,2,3,4,5]);
  const block=run(3,{op:'sum',focus:[0,2]});
  assert.deepEqual(block.matrix,[[1,2,0,0],[3,4,0,0],[0,0,0,1],[0,0,1,0]]);
  assert.match(block.terms[0].label,/不同块/);
  const a=run(2).tensor,b=run(2,{}, {d:3}).tensor;
  assert.deepEqual(run(3,{op:'product',left:a,right:b}).shape,[6,6,6]);
  assert.deepEqual(run(3,{op:'sum',left:a,right:b}).shape,[5,5,5]);
  const named=run(3,{left:{axes:['控制源','中间'],shape:[2,2],values:[1,2,3,4],directions:['输出','输入']}});
  assert.deepEqual(named.legs.leftDirections,['输出','输入']);
  reject(3,{op:'sum',left:[1,2]},/相同/);
});

test('T3 • 独立的两级系统 32 组随机矩阵和 32 组三轴双收缩',()=>{
  for(let k=0;k<32;k++){
    const m=1+rnd(4),n=1+rnd(4),p=1+rnd(4);
    const left=matrix(m,n),right=matrix(n,p);
    const expected=seq(m,i=>seq(p,j=>left[i].reduce((s,v,z)=>s+v*right[z][j],0)));
    assert.deepEqual(run(3,{left,right}).matrix,expected);
    const A=seq(m,()=>matrix(n,p)),B=seq(p,()=>matrix(3,n));
    const actual=run(3,{left:A,right:B,pairs:[[1,2],[2,0]],focus:[m-1,2]});
    const target=seq(m,i=>seq(3,j=>{
      let sum=0;
      for(let w=0;w<n;w++)for(let v=0;v<p;v++)sum+=A[i][w][v]*B[v][j][w];
      return sum;
    }));
    assert.deepEqual(actual.matrix,target);
    assert.equal(actual.terms.at(-1).sum,target.at(-1).at(-1));
  }
});

test('T4 • 成本来自约束与坐标；三角形、共线、重合、内点、附加底边、多组测点',()=>{
  const c=defaults(4);c.points[2].y='√3/2';
  const s2=run(2),s4=run(2,{}, {d:4});
  assert.equal(run(4,c,s2).cost,1.5);assert.equal(run(4,c,s4).cost,3);
  c.extra.push({id:'b',ports:['x','w'],d:4});
  const g=run(4,c,s2);assert.equal(g.cost,3.5);
  assert.deepEqual(g.groups[1].lengths,[1,1]);
  c.points.push({id:'inside',x:.5,y:.2});
  assert.equal(run(4,c,s2).perimeter,3);
  c.points[3].y=0;c.points[2].y=0;
  assert.equal(run(4,c,s2).cost,3);
  c.extra=[];assert.equal(run(4,c,s4).cost,2);
  c.points[2].x=1;const dup=run(4,c,s2);
  assert.equal(dup.points.length,4);assert.equal(dup.hull.length,2);assert.equal(dup.diameter,1);
  const points=[{id:'南',x:-1,y:-1},{id:'北',x:-1,y:2},{id:'东',x:3,y:-1},{id:'角',x:3,y:2}];
  const groups=[{id:'甲',ports:points.map(p=>p.id),d:4},{id:'乙',ports:['南','北'],d:2},{id:'丙',ports:['角'],d:3}];
  const result=run(4,{groups,points});
  assert.equal(result.diameter,5);assert.equal(result.perimeter,14);assert.equal(result.cost,17);
  assert.equal(result.groups[2].cost,0);
  assert.equal(run(4,{groups,points:points.map(p=>({...p,x:p.x+6,y:p.y-3}))}).cost,17);
  reject(4,{groups:[{id:'a',ports:['x'],d:0}]},/档数/);
  reject(4,{groups:[{id:'b',ports:['q'],d:3}]},/找不到/);
  reject(4,{groups:[{id:'b',ports:['w'],d:1.5}]},/档数/);
  reject(4,{points:[{id:'x',x:'import(2)',y:1}],groups:[]},/不支持/);
});

test('T5 • 交换、投影、三通道合成、任意映射不得继承共享标记',()=>{
  const src=run(2), swap=run(5,{focus:[1,0,0]},src);
  assert.deepEqual(swap.tensor.values,[0,0,0,1,1,0,0,0]);
  assert.equal(swap.beforeRank,2);assert.equal(swap.rank,2);
  assert.equal(swap.tensor.shared,undefined);
  assert.equal(swap.terms.at(-1).sum,1);
  const r=run(5,{}, {tensor:src.tensor,matrix:[[1,0],[0,0]]});
  assert.deepEqual(r.tensor.values,[1,0,0,0,0,0,0,0]);assert.equal(r.rank,1);
  const v=run(5,{tensor:[1,4,6],matrix:[[1,0,1],[0,1,0]]});
  assert.deepEqual(v.tensor.values,[7,4]);
  reject(5,{matrix:[[1,2,3]]},/期望 2 列/);reject(5,{axes:[0,0]},/重复/);
  reject(5,{maps:[{axes:[0],matrix:[[1,2]]}]},/重复/);
  reject(5,{axes:[5]},/越界/);
  reject(5,{matrix:{shape:[1000000,2],axes:['i','j'],sparse:[]}},/超/);
});

test('T5 • 非邻接联合轴 [2,0] 与另一点独立映射；24 组独立四重循环',()=>{
  for(let k=0;k<24;k++){
    const A=seq(2,()=>matrix(3,4)), M=matrix(3,8), N=matrix(2,3);
    const actual=run(5,{tensor:A,axes:[2,0],matrix:M,maps:[{axes:[1],matrix:N}],focus:[2,1]});
    const expected=seq(3,u=>seq(2,v=>{
      let sum=0;
      for(let z=0;z<4;z++)for(let w=0;w<3;w++)for(let x=0;x<2;x++)
        sum+=M[u][z*2+x]*N[v][w]*A[x][w][z];
      return sum;
    }));
    assert.deepEqual(actual.matrix,expected);assert.equal(actual.terms.at(-1).sum,actual.value);
    assert.ok(actual.rank<=actual.beforeRank);
  }
  const read=run(5,{tensor:sensor,axes:[2],matrix:[[.25,.25,.25,.25]]});
  assert.deepEqual(read.shape,[2,3,1]);almost(read.tensor.values[5],121.5);
});

test('T1–5 • 原配置只读、拒绝未知字段、JSON 可往返、打印限额和实测时间',()=>{
  const evidence=[];
  for(let i=1;i<=5;i++){
    const c=defaults(i), before=JSON.stringify(c);
    assert.equal(validateMathConfig('T'+i,c),true);assert.throws(()=>validateMathConfig('T'+i,{...c,unrecognized:1}),/未知字段/);
    const start=performance.now();
    let r;
    for(let k=0;k<50;k++)r=run(i,c);
    evidence.push({tool:'T'+i,meanMs:+((performance.now()-start)/50).toFixed(4)});
    assert.deepEqual(JSON.parse(JSON.stringify(r)),r);assert.equal(JSON.stringify(c),before);
  }
  assert.throws(()=>validateMathConfig('T3',{pairs:[[0,0],[0,1]]}),/重复/);
  assert.throws(()=>validateMathConfig('T2',{ports:[]}),/端口/);
  const proof=engineEvidence();
  assert.ok(proof.calls.multiply>0&&proof.calls.divide>0&&proof.calls.subtract>0);
  console.log('T1–T5 default evaluation 50 runs, Node '+process.version+' '+process.platform+' (not wall-clock browser latency): '+JSON.stringify(evidence));
  console.log('ATG numerical engine calls: '+JSON.stringify(proof));
});
