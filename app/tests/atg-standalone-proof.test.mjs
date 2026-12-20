import test from 'node:test';
import assert from 'node:assert/strict';
import {standaloneProof,proofDefaults,computeProof,validateProof} from '../public/atg-proof.js';
import {evaluateMath} from '../public/atg-math.js';

const tool=(t,config={},inputs={})=>computeProof(t,{...standaloneProof(t),...config},inputs);
const budget=changes=>computeProof('T7',{n:16,mode:'budget',...changes});
const dependency={
  nodes:[
    {id:'small-errors',title:'误差前提',kind:'condition',requires:[{id:'ratio',method:'analytic'},{id:'error',method:'analytic'}]},
    {id:'terms',title:'项数前提',kind:'condition',requires:[{id:'terms',method:'analytic'}]},
    {id:'spectral',title:'谱分支',kind:'argument'},
    {id:'largest',title:'最大项分支',kind:'argument'},
    {id:'cut',title:'独立秩分支',kind:'proposition'}
  ],focus:'largest',collapsed:[],removed:[],
  edges:[{from:'small-errors',to:'spectral',kind:'logic'},{from:'spectral',to:'largest',kind:'logic'},
    {from:'terms',to:'largest',kind:'logic'},{from:'terms',to:'cut',kind:'read'}]};
const proof=(conditions,config=dependency)=>tool('T9',config,conditions?{conditions}:{});

test('1.4.2 / T6 zero, signs, exact rational, prime requirement and integer lattice independent of valuation',()=>{
  const neutral=tool('T6');assert.equal(neutral.trace,null);assert.equal(neutral.a.value,'0');
  const d=tool('T6',{a:'27/2',b:'-9/2',p:3,q:3});
  assert.equal(d.a.valuation,3);assert.equal(d.a.absolute,'1/27');assert.equal(d.a.member,false);
  assert.equal(d.difference.value,'18');assert.equal(d.differenceReal,18);
  const n=tool('T6',{a:'-27',p:3,q:3});assert.equal(n.a.member,true);assert.equal(n.absoluteReal,27);
  assert.equal(tool('T6',{p:3}).valuationExact,'∞');
  assert.throws(()=>tool('T6',{a:'1/0'}),/分母/);
  assert.throws(()=>tool('T6',{p:9}),/素数/);
});
test('1.4.2 / T7 compare self-supplied progress and sample undefined sites safely',()=>{
  const config={n:16,left:'n',right:'n^2',leftLabel:'线性算法',rightLabel:'二次算法'};
  const actual=tool('T7',config);
  assert.deepEqual(actual.current,{n:16,left:16,right:256,reference:null});
  assert.equal(actual.series.left.label,'线性算法');assert.deepEqual(actual.conditions.facts,{});
  const compared=tool('T7',{...config,left:'n^2',right:'2^n',seriesView:'log2-over-n'});
  assert.deepEqual(compared.current,{n:16,left:.5,right:1,reference:null});
  assert.deepEqual(compared.limits,{left:0,right:1});
  const large=tool('T7',{n:1e6,left:'3^n',right:'n^2',seriesView:'log2-over-n'});
  assert.ok(Math.abs(large.current.left-Math.log2(3))<1e-12);
  const noDomain=tool('T7',{n:3,left:'1/(n-3)',right:'n+1'});
  assert.equal(noDomain.current.left,null);
  assert.throws(()=>tool('T7',{left:'a(n)'}),/只|仅/);
  assert.throws(()=>tool('T7',{left:'x=1'}));
  const single=tool('T7',{left:'3*n',right:''});
  assert.equal(single.current.right,null); assert.equal(single.series.right.expression,null);
  const upstream=tool('T7',{n:5,right:null},{left:n=>n**3-1});
  assert.equal(upstream.current.left,124);assert.equal(upstream.series.left.fromInput,true);
  assert.equal(upstream.series.left.limit,null);assert.equal(upstream.leftValue,124);
  assert.equal(upstream.samples.rows.find(x=>x.n===5).left,124);
});
test('1.4.2 / R1 analytic admissibility stays separate from structural gaps and proof verification',()=>{
  for(const [changes,term,errors,max,spectrum] of [
    [{},'satisfied','satisfied','satisfied','satisfied'],
    [{m:'2^n'},'violated','satisfied','violated','satisfied'],
    [{m:'2^n',n:1e6},'violated','satisfied','violated','satisfied'],
    [{m:'n+1'},'unknown','satisfied','unknown','satisfied'],
    [{b:'n',q:'n'},'satisfied','violated','violated','violated'],
    [{epsilon:'1/20'},'satisfied','violated','violated','violated'],
    [{epsilon:'1/(n+1)'},'satisfied','unknown','unknown','unknown'],
    [{q:'n+n'},'satisfied','unknown','unknown','unknown']
  ]) {
    const r=budget(changes);
    assert.equal(r.conditions.facts.terms.state,term);
    const x=proof(r.conditions);
    assert.equal(x.applicabilityMap['small-errors'],errors);
    assert.equal(x.applicabilityMap.largest,max);
    assert.equal(x.applicabilityMap.spectral,spectrum);
    assert.equal(x.applicabilityMap.cut,'unconditioned');
    assert.deepEqual(x.gaps,[]);
    assert.equal(x.verification,'not-verified');
  }
  assert.equal(budget({m:'n^2'}).current.per,.5);
  assert.equal(budget({m:'2^n'}).current.per,1);
  assert.equal(proof().applicabilityMap.largest,'unknown');
  assert.equal(proof(budget({}).conditions,{...dependency,removed:['terms']}).applicabilityMap.largest,'unknown');
  assert.equal(proof(budget({}).conditions).applicabilityMap.largest,'satisfied');
  const wrongMethod={version:1,facts:{terms:{...budget({}).conditions.facts.terms,method:'instance'}}};
  assert.equal(proof(wrongMethod).applicabilityMap.terms,'unknown');
});
test('1.4.2 / T8 generic engineering residual path is independent of hypothesis checks',()=>{
  const result=tool('T8',{Y:[['17/4',1],['-2',2]],Z:[[4,1],['-3/2',2]],threshold:.6});
  assert.deepEqual(result.cells.map(c=>c.residual),['1/4','0','-1/2','0']);
  assert.equal(result.residualNorm,Math.sqrt(5)/4);
  assert.equal(result.thresholdOK,true);assert.equal(result.lower,null);
  assert.deepEqual(result.residualTensor.values,[.25,0,-.5,0]);
  assert.equal(result.cells[2].index.join(','),'1,0');
  assert.equal(tool('T8',{Y:[[0]],Z:[[1]]}).epsilon,null);
  assert.throws(()=>tool('T8',{Y:[[1,2]],Z:[[1]]}),/同形/);
  const check=tool('T8',{Y:[[1]],Z:[['1/3']],G:[[0]],L:[['2/3']],solve:'check',operation:'decomposition',elementChecks:'dyadic',b:4,q:4});
  assert.equal(check.residualOK,true);assert.match(check.cells[0].issues[0],/非整数/);
  assert.doesNotMatch(check.summary,/论文|下界|ATG/);
});
test('1.4.2 / T8 planar and rank rules assess separate hypotheses',()=>{
  const config={...proofDefaults('T8'),mode:'theorem'};
  const inspect=(patch)=>computeProof('T8',{...config,...patch});
  assert.equal(inspect({}).Z[0][0],'-1021/4');
  assert.equal(inspect({G:[[255,0],[0,0]]}).rules.rank.state,'violated');
  const change=inspect({L:[['1/2',0],[0,0]]});
  assert.equal(change.rules.planar.state,'violated');
  assert.equal(change.rules.rank.state,'satisfied');
  assert.ok(change.rankBound>0);
  assert.equal(inspect({rule:'rank'}).lower,null);
  assert.equal(inspect({rule:'planar'}).rankBound,null);
  const {tensor:Y}=evaluateMath('T2',{ports:['u','v'].map(id=>({id,group:'g',d:2})),focus:[]});
  const x=computeProof('T8',{...config,cutBasis:'ports',source:'linked',rule:'rank',G:[[0,0],[0,0]],L:[[0,0],[0,0]]},{Y});
  assert.equal(x.rules.rank.state,'satisfied');assert.equal(x.rules.planar.state,'unconditioned');
  assert.equal(x.ok,true);assert.equal(x.lower,null);assert.match(x.summary,/^rank Z ≥ /);
  assert.equal(x.issues.length,0);
});
test('1.4.2 / T9 truly empty graph and a reusable angle predicate do not assert theorem truth',()=>{
  const blank=tool('T9');assert.deepEqual(blank.nodes,[]);assert.deepEqual(blank.edges,[]);assert.equal(blank.focus,'');
  assert.ok(validateProof('T9',standaloneProof('T9')));
  const n=(angle)=>{
    const nodes=[{id:'angle',kind:'condition',title:'夹角为直角',check:{actual:angle,relation:'=',target:'90'}},
      {id:'sum',kind:'theorem',title:'可用勾股定理'}];
    return tool('T9',{nodes,edges:[{from:'angle',to:'sum',kind:'logic'}],focus:'sum'});
  };
  const trueCase=n(90),falseCase=n(60);
  assert.equal(trueCase.applicability,'satisfied');
  assert.equal(falseCase.applicability,'violated');
  assert.deepEqual(falseCase.gaps,[]);
  assert.equal(falseCase.nodes[1].verification,'not-verified');
  assert.equal(n(null).applicability,'unknown');
  const sequence=tool('T7',{n:8,left:'n-2',right:'6',check:{field:'difference',relation:'=',target:0}});
  const p=tool('T9',{nodes:[{id:'signal',title:'外部对比信号',kind:'condition',requires:[{id:'comparison',method:'instance'}]}],focus:'signal'},{conditions:sequence.conditions});
  assert.equal(p.applicability,'satisfied');
});

test('1.4.2 / T7 compatible function object feeds real samples and typed downstream values',async()=>{
  const {empty,node,edge,validate}=await import('../public/core.js');
  const {evaluateScene}=await import('../public/compute.js');
  const board=empty('Independent sequence linkage');
  const f=node('function',0,0,{id:'law',source:'n^2-1',symbol:'f',parameter:'n'});
  const t=node('atg',300,0,{id:'compare',tool:'T7',config:{...standaloneProof('T7'),n:7,right:null}});
  const d=node('scalar',600,0,{id:'observer',source:'2*series',symbol:'obs'});
  board.nodes.push(f,t,d);board.edges.push(edge('law.value','compare.left','data'),edge('compare.leftValue','observer.series','data'));
  const v=evaluateScene(validate(board));
  assert.deepEqual(Object.keys(v.errors),[]);
  assert.equal(v.atg.compare.current.left,48);assert.equal(v.values.observer,96);
  assert.equal(v.atg.compare.limits.left,null);assert.equal(v.atg.compare.series.left.fromInput,true);
  f.source='n^2+1';
  const v2=evaluateScene(validate(board));assert.equal(v2.atg.compare.current.left,50);assert.equal(v2.values.observer,100);
});
