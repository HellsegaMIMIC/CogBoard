import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeMatrix,defaultMath,evaluateMath,standaloneMath,validateMathConfig} from '../public/atg-math.js';

const run=(n,c={},i={})=>evaluateMath('T'+n,c,i);
const seed=n=>standaloneMath('T'+n);
const metric=(r)=>[r.perimeter,r.area,r.diameter];
const rectangle=[[0,0],[3,0],[3,4],[0,4],[1,1]].map(([x,y],i)=>({id:'survey'+i,x,y}));

test('T4 begins with an unweighted point and computes detachable world-coordinate measurements',()=>{
  assert.equal(seed(4).points.length,1);
  const src=run(4,{...seed(4),mode:'points',points:rectangle});
  assert.equal(src.cost,undefined);
  assert.equal(src.perimeter,undefined);
  const measure=run(4,seed(4),{points:src.points});
  assert.deepEqual(metric(measure),[14,12,5]);
  assert.deepEqual(measure.lengths,[3,4,3,4]);
  assert.equal(measure.delta,7);
  assert.equal(measure.hull.length,4);
  const selected=run(4,{...seed(4),selection:['survey0','survey2']},{points:src.points});
  assert.deepEqual(metric(selected),[10,0,5]);
  assert.equal(selected.points.length,5);
  assert.deepEqual(selected.measurement.points.map(p=>p.id),['survey0','survey2']);
  assert.throws(()=>run(4,{...seed(4),selection:['removed-id']},{points:src.points}),/测量找不到参与点/);
  assert.equal(measure.geometry,undefined);
  assert.equal(measure.groups,undefined);
  assert.equal(measure.cost,undefined);
  assert.deepEqual(metric(run(4,{...seed(4),points:rectangle.map(p=>({...p,x:p.x+1e10,y:p.y-1e10}))})),[14,12,5]);
  const original=run(4,{...seed(4),points:rectangle});
  assert.deepEqual(original.measurement,measure.measurement);
  const duplicate={...rectangle[0],id:'duplicate'};
  assert.deepEqual(metric(run(4,{...seed(4),points:[rectangle[0],rectangle[2],duplicate]})),[10,0,5]);
  assert.deepEqual(metric(run(4,{...seed(4),points:[rectangle[0],duplicate]})),[0,0,0]);
});

test('T4 regrouping changes only the independent weighted consumer, not the measurement',()=>{
  const [a,b,c]=[{id:'a',x:0,y:0},{id:'b',x:1,y:0},{id:'c',x:0.5,y:Math.sqrt(3)/2}];
  const sample={...seed(4),mode:'points',points:[a,b,c]};
  const groups=[{id:'free',ports:['a','b','c'],d:4}];
  const source=run(4,sample), external={points:source.points,groups};
  const weighted=run(4,{mode:'cost'},external);
  assert.equal(weighted.cost,3);
  assert.equal(weighted.geometry.groups[0].log,2);
  const direct=run(4,seed(4),{points:source.points});
  assert.deepEqual(direct.measurement,weighted.measurement);
  assert.deepEqual(metric(direct),[3,Math.sqrt(3)/4,1]);
  const flat=run(4,{...sample,points:[a,b,{...c,y:0}]});
  assert.equal(run(4,{mode:'cost'},{points:flat.points,groups}).cost,2);
  assert.equal(run(4,seed(4),{points:flat.points}).area,0);
});

test('T1 view/cut/output matrix keep original 123 cell; independent rank cannot change a slice',()=>{
  const tensor={axes:['设备','时刻','通道'],shape:[2,3,4],values:Array.from({length:24},(_,i)=>
    100*Math.floor(i/12)+10*(Math.floor(i/4)%3)+i%4)};
  const focus=[1,2,3], base={...seed(1),tensor,focus,fixed:{设备:1}};
  const first=run(1,base), rotated=run(1,{...base,view:'layers',order:['通道','设备','时刻']});
  for(const r of [first,rotated]){
    assert.deepEqual(r.focus,focus);
    assert.equal(r.value,123);
    assert.deepEqual(r.indices[r.row][r.col],focus);
    assert.equal(r.matrix[r.row][r.col],123);
    assert.equal(r.rank,null);
    const rank=analyzeMatrix(r.matrix);
    assert.equal(rank.rank,2);
    assert.equal(rank.threshold,0);
  }
  const copy=run(1,{...base,measureRank:true});
  assert.deepEqual(copy.slice,first.slice);
  assert.equal(copy.rank,2);
});

test('T2 finite domains, named mismatch values, bindings, independence and unsupported domain',()=>{
  const ports=['A','B','C'].map(id=>({id,name:'输入'+id,group:'g',d:2,domain:['关','开']}));
  const shared=run(2,{...seed(2),ports,focus:[0,1,0]});
  assert.equal(shared.nonzero,2);
  assert.deepEqual(shared.domains[0].labels,['关','开']);
  assert.deepEqual(shared.constraints[0],{left:'A',right:'B',relation:'equals',variable:'g',
    satisfied:false,leftValue:'关',rightValue:'开'});
  assert.equal(run(2,{...seed(2),ports:ports.map((p,i)=>i===1?{...p,group:'h'}:p)}).nonzero,4);
  assert.equal(run(2,{...seed(2),ports:ports.map((p,i)=>({...p,group:'g'+i}))}).nonzero,8);
  const four=run(2,{...seed(2),ports:ports.map(p=>({...p,d:4,domain:['a','b','c','d']}))});
  assert.deepEqual([four.nonzero,four.count],[4,64]);
  assert.throws(()=>run(2,{...seed(2),ports:ports.map((p,i)=>i===1?{...p,domain:['开','关']}:p)}),/取值域冲突/);
});

test('T3 network row trace records original coordinates and distinct operator outputs',()=>{
  const cfg={...seed(3),left:[[1,2],[3,4]],right:[[0,1],[1,0]],pairs:[[1,0]],focus:[1,0]};
  const r=run(3,cfg);
  assert.deepEqual(r.matrix,[[2,1],[4,3]]);
  assert.deepEqual(r.terms.map(z=>[z.leftIndex,z.rightIndex,z.leftValue,z.rightValue,z.sum]),
    [[[1,0],[0,0],3,0,0],[[1,1],[1,0],4,1,4]]);
  const detached=run(3,{...cfg,pairs:[],focus:[]});
  assert.deepEqual(detached.leftTensor,r.leftTensor);
  assert.deepEqual(detached.rightTensor,r.rightTensor);
  assert.deepEqual(detached.shape,[2,2,2,2]);
  const vectors={...seed(3),left:[3,5],right:[7,2,1]};
  assert.deepEqual(run(3,{...vectors,op:'product'}).tensor.values,[21,6,3,35,10,5]);
  assert.deepEqual(run(3,{...vectors,op:'sum'}).tensor.values,[3,5,7,2,1]);
});

test('T5 interpolation computes actual intermediate matrix, preserving original vector and provenance',()=>{
  const data={axes:['通道'],shape:[2],values:[3,5]};
  const cfg={...seed(5),tensor:data,matrix:[[0,1],[1,0]]};
  const stages=[0,.25,1].map(progress=>run(5,{...cfg,progress}));
  assert.deepEqual(stages.map(r=>r.tensor.values),[[3,5],[3.5,4.5],[5,3]]);
  assert.deepEqual(stages[1].maps[0],{axes:['通道'],matrix:[[.75,.25],[.25,.75]],targetMatrix:[[0,1],[1,0]]});
  for(const r of stages){
    assert.deepEqual(r.before,data);
    assert.equal(r.tensor.shared,undefined);
    assert.equal(r.rank,null);
  }
  assert.deepEqual(run(5,{...cfg,matrix:[[1,1]],progress:1}).tensor.values,[8]);
  assert.throws(()=>run(5,{...cfg,matrix:[[1,1]],progress:.5}),/等维方阵/);
  assert.throws(()=>run(5,{...cfg,progress:2}),/0–1/);
  const shared=run(2,defaultMath('T2')).tensor;
  const stages2=[[[0,1],[1,0]],[[1,0],[0,0]]].map(matrix=>run(5,{...cfg,tensor:shared,matrix}));
  assert.deepEqual(stages2.map(r=>r.tensor.values),[[0,0,0,1,1,0,0,0],[1,0,0,0,0,0,0,0]]);
});

test('neutral constructors are pure ordinary board data, separate from legacy recipe defaults',()=>{
  for(let n=1;n<=5;n++){
    const c=seed(n), before=structuredClone(c);
    assert.equal(validateMathConfig('T'+n,c),true);
    assert.deepEqual(run(n,c),run(n,JSON.parse(JSON.stringify(c))));
    assert.deepEqual(c,before);
    assert.notDeepEqual(c,defaultMath('T'+n));
  }
});
