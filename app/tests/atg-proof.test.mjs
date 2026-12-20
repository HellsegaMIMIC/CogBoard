// Replay: node --test tests/atg-proof.test.mjs
// No imported board fixtures. Assertions derive expected values by unrelated
// integer arithmetic / combinatorics; the package-level reference.py is separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {proofDefaults,validateProof,computeProof} from '../public/atg-proof.js';
import {evaluateMath,defaultMath} from '../public/atg-math.js';
const run=(tool,c={},input={})=>computeProof(tool,c,input);
const zero=[[0,0],[0,0]],eye=[[1,0],[0,1]];
const values=x=>x.map(row=>row.map(cell=>String(cell)));
const eq=(x,y)=>assert.ok(Math.abs(x-y)<=1e-12*Math.max(1,Math.abs(y)),x+' ≠ '+y);
test('ATG / T6–9 • JSON-only, no hidden state, no mutation or default aliasing',()=>{
  for(const t of ['T6','T7','T8','T9']) {
    const cfg=proofDefaults(t),original=JSON.stringify(cfg);
    assert.equal(validateProof(t,cfg),true);
    assert.equal(JSON.stringify(cfg),original);
    const a=run(t,cfg),b=run(t,cfg);
    assert.deepEqual(JSON.parse(JSON.stringify(a)),a);
    assert.deepEqual(a,b);assert.equal(JSON.stringify(cfg),original);
    assert.throws(()=>validateProof(t,{...cfg,unknown:'x'}),/未知/);
    assert.notStrictEqual(cfg,proofDefaults(t));
  }
});
test('ATG / T6 • p-adic size, zero, signs and exact reductions',()=>{
  const x=run('T6');
  assert.deepEqual([x.a.valuation,x.b.valuation,x.a.absolute,x.b.absolute],[3,-3,'1/8','8']);
  assert.equal(x.difference.value,'63/8');
  assert.equal(x.a.member,true);assert.equal(x.b.member,false);
  const y=run('T6',{a:'-24/9',b:0,p:2,q:3});
  assert.equal(y.a.valuation,3);assert.equal(y.a.unit,'-1/3');assert.equal(y.a.member,false);
  assert.equal(y.b.valuation,'∞');assert.equal(y.b.member,true);assert.equal(y.b.absolute,'0');
  assert.equal(run('T6',{a:'8/3'}).a.member,false);
  assert.equal(run('T6',{a:'8/3',p:3}).a.valuation,-1);
  assert.equal(run('T6',{a:'10/−5'}).a.value,'-2');
  assert.equal(run('T6',{a:'1.25e-2'}).a.value,'1/80');
  assert.equal(run('T6',{a:'9007199254740993',b:'9007199254740992'}).difference.value,'1');
  assert.equal(run('T6',{a:'0.3',b:'0.2'}).difference.value,'1/10');
  assert.equal(run('T6',{}, {a:9}).a.value,'9');
  for(const p of [4,0,1,3.1,-2,1000003]) assert.throws(()=>run('T6',{p}),/素数|整数/);
  for(const a of ['1/0','2.3/3','NaN',undefined,null,1e100,{},'2**3','7'.repeat(1000)]) assert.throws(()=>run('T6',{a}));
  assert.throws(()=>run('T6',{q:0}),/整数/);
});
test('ATG / T6 • residue classes independently checked on reduced/unreduced fractions',()=>{
  for(const p of [2,3,5,7]) for(let i=-10;i<10;i++) for(let d=1;d<=10;d++) {
    const x=run('T6',{p,q:3,a:i+'/'+d,b:i});
    const factor=k=>k===0?Infinity:k%p===0?1+factor(k/p):0;
    const v=factor(i)-factor(d);
    assert.equal(x.a.valuation,i===0?'∞':v);
    assert.equal(x.a.member,i%(d*p**3)===0);
    for(const {power,modulus,residues:[r]} of x.layers) {
      assert.equal(Number(modulus),p**power);
      if(!power) assert.equal(r,'0');
      else if(factor(d)>factor(i))assert.equal(r,null);
      else assert.equal(Math.abs((Number(r)*d-i)%Number(modulus)),0);
    }
  }
  const cycle=run('T6',{a:41,b:5,p:3,q:2});
  assert.equal(cycle.difference.valuation,2);assert.equal(cycle.difference.member,true);
  assert.deepEqual(cycle.layers.at(-1).residues,['5','5','0']);
});
test('ATG / T6 • Q(√2) both embeddings, exact trace, converse counterexample',()=>{
  const x=run('T6',{a:1,b:1,trace:true}).trace;
  eq(x.plus,1+Math.SQRT2);eq(x.minus,1-Math.SQRT2);
  assert.equal(x.sum,'2');assert.equal(x.integral,true);
  const y=run('T6',{a:'1/3',b:0,trace:true}).trace;
  assert.deepEqual([y.sum,y.integral],['2/3',false]);
  const z=run('T6',{a:'1/2',b:1,trace:true}).trace;
  assert.deepEqual([z.sum,z.integral],['1',false]);
});
test('ATG / T7 • finite observations vs known laws, no exponential allocation, imported cost',()=>{
  for(const [n,f] of [[16,.5],[1024,20/1024],[1e6,2*Math.log2(1e6)/1e6]]) {
    const p=run('T7',{n,m:'n²',end:n}),e=run('T7',{n,m:'2ⁿ',end:n,b:'n',q:'n',scale:'log'});
    eq(p.current.per,f);eq(e.current.per,1);
    eq(p.current.ratio,1/n);eq(e.current.ratio,1);
    assert.equal(p.perLimit,0);assert.equal(e.perLimit,1);
    assert.equal(e.ratioLimit,1);assert.equal(p.ratioLimit,0);
    assert.ok(e.rows.length<=80&&e.rows.some(v=>v.n===n));assert.ok(e.current.mText.includes('^'));
    assert.ok(e.note.includes('不能证明'));
  }
  const n=37,cost=4.25,x=run('T7',{n,m:'n^3',b:'n^2',q:'n',view:'gap',epsilon:'1/sqrt(n)'},{cost});
  eq(x.current.logM,Math.log2(n*n*n));eq(x.current.gap,Math.log2(n*n*n)/n-cost);
  eq(x.current.epsilon,1/Math.sqrt(n));assert.equal(x.ratioLimit,'∞');
  eq(run('T7',{m:'3^n'}).current.per,Math.log2(3));
  assert.equal(run('T7',{m:'54',n:17,start:15,end:18}).rows.length,4);
  assert.deepEqual(run('T7',{n:4,start:4,end:4}).rows.map(r=>r.n),[4]);
  assert.equal(run('T7',{b:0,q:'1',epsilon:'1/5'}).epsilonLimit,.2);
  assert.throws(()=>run('T7',{}, {cost:-10}));
  for(const bad of [{n:0},{m:'0'},{start:9,end:1},{n:1e8},{q:0},{epsilon:-1},{b:-1},{m:'process.exit()'},{m:'globalThis.injected=1'},{m:'3^n + n'},{epsilon:'1/(n-n)'},{cost:NaN},{scale:'hidden'}])
    assert.throws(()=>run('T7',bad));
  assert.equal(globalThis.injected,undefined);
});
test('ATG / T8 • exact three-case lesson, independent planar formula and cut theorem',()=>{
  const r=run('T8'),eps=Math.sqrt((1/16)/2),t=Math.log2(1+3*eps)+.2;
  assert.equal(r.Z[0][0],'-1021/4');assert.equal(r.D,4);
  eq(r.epsilon,eps);eq(r.beta,.2);eq(r.lower,1-(2*t+Math.log2(3))/(1-t));
  eq(r.rankBound,2*(1-eps**2)*(8-Math.log2(1+eps/Math.sqrt(1-eps**2)))/10);
  assert.ok(r.lower<0&&r.ok&&r.provenance);
  const failG=run('T8',{G:[[255,0],[0,0]]});
  assert.equal(failG.Z[0][0],'-1017/4');assert.ok(failG.gate&& !failG.numericOK);
  assert.equal(failG.lower,null);assert.equal(failG.rankBound,null);
  assert.equal(failG.counts.g,1);assert.match(failG.cells[0].issues[0],/整除/);
  const failL=run('T8',{L:[['1/2',0],[0,0]]});
  assert.equal(failL.Z[0][0],'-511/2');assert.ok(failL.numericOK&&!failL.gate&&!failL.ok);
  assert.equal(failL.lower,null);
  assert.ok(failL.rankBound>0,'cut theorem has a different threshold');
  const noErr=run('T8',{G:zero,L:zero,b:0,q:1});
  assert.equal(noErr.rankBound,2);assert.deepEqual(noErr.Z,values(eye));
  assert.equal(noErr.epsilon,0);assert.equal(noErr.alpha,0);
  assert.equal(run('T8',{L:eye}).rankBound,null);
});
test('ATG / T8 • solve any component; exact residuals and denominator tests',()=>{
  const exactCase={Y:[[7,'1/8'],[-123,'3/5']],L:[[1,0],[5,'3/5']],G:[[4,0],[-132,0]],Z:[[2,'1/8'],[4,0]],b:3,q:2,source:'array'};
  for(const solve of ['Y','Z','G','L','check']) {
    const config={...exactCase,solve};
    if(solve!=='check')config[solve]=null;
    const r=run('T8',config);
    assert.equal(r.numericOK,true);assert.equal(r.lower,null);assert.equal(r.provenance,false);
    for(const k of ['Y','Z','G','L'])assert.deepEqual(r[k],values(exactCase[k]));
    assert.ok(r.cells.every(v=>v.residual==='0'));
  }
  const r=run('T8',{...exactCase,solve:'check',Z:[[2,'1/8'],[4,'1/3']]});
  assert.equal(r.cells[3].residual,'-1/3');assert.deepEqual(r.cells[3].index,[1,1]);
  assert.deepEqual(r.counts,{residual:1,z:1,g:0});
  assert.ok(!r.numericOK);
  assert.equal(run('T8',{...exactCase,b:2}).counts.z,1);
  assert.equal(run('T8',{...exactCase,G:[['8/3',0],[-132,0]]}).counts.g,1);
  const edge=run('T8',{b:0,q:1,Y:[[3]],G:[[0]],L:[[1]]});
  assert.equal(edge.t,1);assert.equal(edge.gate,null);assert.equal(edge.lower,null);
  const noY=run('T8',{Y:zero,G:zero,L:zero});
  assert.equal(noY.epsilon,null);assert.ok(!noY.ok);
  for(const bad of [{q:-1},{q:0},{b:.5},{b:-1},{G:[[1],[]]},{G:[[true]]},{Y:[[1,2]]},{solve:'check'},{G:Array(5000).fill(1)},{L:[['2/0',0],[0,0]]},{cut:[0,1]},{cut:[2]}])
    assert.throws(()=>run('T8',bad));
  // Exponent budgets may be huge, but their powers should never be allocated.
  assert.equal(run('T8',{b:1e12,q:1e12,G:zero,L:zero}).beta,.5);
});
test('ATG / T8 • traceability, T2/T4 reactive changes and cross-tool ports',()=>{
  const a=evaluateMath('T2',defaultMath('T2')),g=evaluateMath('T4',defaultMath('T4'),{groups:a.groups});
  const zeros=[zero,zero];
  const cfg={G:zeros,L:zeros,b:0,q:1,cut:[1]},input={Y:a.tensor,geometry:g.geometry};
  const r=run('T8',cfg,input);
  assert.equal(r.ok,true);eq(r.w,1.5);eq(r.diameter,1);eq(r.delta,1.5);assert.equal(r.D,8);
  assert.equal(r.rankBound,2);assert.deepEqual(r.cut.left,['w']);
  const change=structuredClone(defaultMath('T2'));change.ports[1].group='free';
  const edited=evaluateMath('T2',change),geometry=evaluateMath('T4',defaultMath('T4'),{groups:edited.groups}).geometry;
  assert.ok(!run('T8',cfg,{Y:edited.tensor,geometry:g.geometry}).ok);
  const s=run('T8',cfg,{Y:edited.tensor,geometry});
  assert.equal(s.rankBound,1);eq(s.w,1);
  const cloned=structuredClone(a.tensor);cloned.values[1]=1;
  assert.ok(!run('T8',cfg,{Y:cloned,geometry:g.geometry}).ok);
  assert.equal(run('T8',{source:'array'}).lower,null);
  assert.equal(run('T8',{Y:eye}).lower,null,'no implicit certificate for arbitrary arrays');
  assert.equal(run('T8',{}, {Y:eye}).lower,null);
  assert.throws(()=>validateProof('T8',{Y:{...a.tensor}}));
  const m=run('T6',{a:255}),budget=run('T7',{n:8,b:2});
  const withPorts=run('T8',{}, {metric:m.metric,budget:budget.budget});
  assert.equal(withPorts.G[0][0],'255');assert.equal(withPorts.q,8);assert.equal(withPorts.b,2);
  assert.equal(withPorts.lower,null);
  assert.throws(()=>run('T8',{}, {Z:eye}));
  assert.throws(()=>run('T8',{}, {G:zero,metric:m.metric}));
});
test('ATG / T8 • varied denominators and placements compared to integer oracle',()=>{
  let state=8703;
  const next=n=>{state=state*16807%2147483647;return state%n};
  for(let j=0;j<110;j++) {
    const b=next(7),q=next(9)+1,den=2**b;
    const nums=Array.from({length:4},()=>next(5)-2),g=Array.from({length:4},()=>2**q*(next(19)-9));
    const rows=v=>[v.slice(0,2),v.slice(2)];
    const r=run('T8',{b,q,L:rows(nums.map(n=>n+'/'+den)),G:rows(g)});
    const eps=Math.sqrt(nums.reduce((s,x)=>s+x*x,0)/2)/den;
    eq(r.epsilon,eps);
    assert.ok(r.numericOK);
    r.cells.forEach((cell,k)=>{
      const [a,m=1]=cell.Z.split('/').map(Number);
      assert.equal(a*den,((+(k===0||k===3)-g[k])*den-nums[k])*m);
    });
    const t=Math.log2(1+3*eps)+b/(b+q);
    if(t<1-1e-12)eq(r.lower,1-(2*t+Math.log2(3))/(1-t));else assert.equal(r.lower,null);
  }
});
test('ATG / T9 • trace logical prerequisites, temporary removal, linking an experiment without proof promotion',()=>{
  const cfg=proofDefaults('T9'),proof=run('T9',cfg);
  assert.ok(proof.upstream.includes('terms')&&proof.upstream.includes('spectrum'));
  assert.ok(!proof.upstream.includes('rank')&&!proof.upstream.includes('experiment'));
  const cut=run('T9',{...cfg,removed:['terms'],collapsed:['spectrum']},{experiment:run('T8').experiment});
  assert.deepEqual(cut.gaps,['terms','max']);assert.ok(cut.experiment.ok);
  assert.ok(cut.nodes.find(n=>n.id==='spectrum').available);
  assert.deepEqual(cut.nodes.find(n=>n.id==='max').blockedBy,['terms']);
  assert.deepEqual(run('T9',{...cfg,focus:'terms'}).downstream,['max']);
  assert.deepEqual(run('T9',cfg).gaps,[]);
  assert.ok(!proof.nodes.find(n=>n.id==='experiment').available);
  assert.throws(()=>run('T9',{...cfg,edges:[...cfg.edges,{from:'max',to:'planar',kind:'logic'}]}),/planar → spectrum → max → planar/);
  assert.doesNotThrow(()=>run('T9',{...cfg,edges:[...cfg.edges,{from:'max',to:'planar',kind:'read'}]}));
  assert.throws(()=>run('T9',{...cfg,removed:['missing']}),/悬空/);
  assert.throws(()=>run('T9',{nodes:[{id:'x',title:'<script>坏</script>',kind:'theorem'}],edges:[],focus:'x'}));
});
test('ATG / T9 • transfer: Pythagoras theorem versus its converse',()=>{
  const nodes=[
    {id:'P',title:'三角形直角',kind:'假设'},{id:'Q',title:'斜边平方等于两直角边平方和',kind:'推论'},
    {id:'R',title:'两短边平方和等于最长边平方',kind:'假设'},{id:'S',title:'最长边对应角为直角',kind:'定理'},
    {id:'case',title:'三、四、五',kind:'例证'}];
  const edges=[{from:'P',to:'Q',kind:'logic'},{from:'R',to:'S',kind:'logic'},{from:'Q',to:'R',kind:'read'},{from:'case',to:'S',kind:'example'}];
  const data={nodes,edges,focus:'S',removed:['P']};
  const r=run('T9',data);
  assert.deepEqual(r.gaps,['P','Q']);assert.deepEqual(r.upstream,['R']);
  const wrong=run('T9',{...data,edges:[...edges,{from:'case',to:'S',kind:'logic'}]});
  assert.ok(wrong.gaps.includes('S'));
});
test('ATG / T8 • different indices sharing a location are one site, not two cut terminals',()=>{
  const ports=['a','b','c','d'].map(id=>({id,group:'ab'.includes(id)?'x':'y',d:2}));
  const y=evaluateMath('T2',{ports,focus:[]});
  // x crosses sites A→B, y crosses B→C, b and c jointly form site B.
  const points=ports.map(({id},i)=>({id,x:[0,1,1,2][i],y:0}));
  const {geometry}=evaluateMath('T4',{points},{groups:y.groups});
  const z=[ [zero,zero],[zero,zero] ];
  const c={source:'linked',G:z,L:z,b:0,q:1};
  const inputs={Y:y.tensor,geometry};
  const r=run('T8',c,inputs);
  assert.ok(r.ok&&r.residualOK);assert.equal(r.D,16);
  assert.equal(r.w,2);assert.equal(r.trace.sites.length,3);
  assert.equal(r.trace.sites[1].dimension,4);
  assert.equal(r.cut.rank,2);
  const middle=run('T8',{...c,cut:['b','c']},inputs);
  assert.equal(middle.rankBound,4);
  assert.throws(()=>run('T8',{...c,cut:['b']},inputs),/同一地点/);
  const repeated=structuredClone(points);repeated[1].x=0;
  const bad=run('T8',c,{Y:y.tensor,geometry:evaluateMath('T4',{points:repeated},{groups:y.groups}).geometry});
  assert.equal(bad.provenance,false);assert.equal(bad.lower,null);assert.equal(bad.rankBound,null);
  assert.match(bad.source,/重复/);
});
test('ATG / T8 • arbitrary matrix residual is separate from integral-lattice hypotheses',()=>{
  const cfg={Y:[[1]],Z:[['1/3']],G:[[0]],L:[['2/3']],b:4,q:4,source:'array',solve:'check'};
  const ok=run('T8',cfg);
  assert.equal(ok.residualOK,true);assert.equal(ok.residualNorm,0);assert.equal(ok.numericOK,false);
  assert.equal(ok.provenance,false);assert.equal(ok.lower,null);
  const mismatch=run('T8',{...cfg,Z:[['1/6']]});
  assert.equal(mismatch.residualOK,false);eq(mismatch.residualNorm,1/6);
  assert.equal(mismatch.cells[0].residual,'1/6');
});
test('ATG / T6→T8, T7→T8→T9 • production graph, bridge commands, branch and stale values',async()=>{
  const {empty,prepare,validate,snapshot,paste,copySet,remove}=await import('../public/core.js');
  const {evaluateScene}=await import('../public/compute.js');
  const doc=empty(),edit=(s,ops)=>prepare(s,{requestId:'qa-atg',docId:s.docId,baseRevision:s.revision,ops}).scene;
  const create=(tool,id,extra={})=>({op:'create',type:'atg',tool,id,config:{...proofDefaults(tool),...extra},x:10,y:100});
  const wire=(id,from,to)=>({op:'connect',id,kind:'data',from,to});
  const graph=edit(doc,[
    create('T6','value',{a:'256'}),create('T7','seq',{n:8,b:'2'}),create('T8','test'),create('T9','steps'),
    {op:'create',type:'scalar',source:'floorValue*2',symbol:'scaled',id:'trace',x:30,y:80},
    wire('me','value.metric','test.metric'),wire('bu','seq.budget','test.budget'),wire('ex','test.experiment','steps.experiment'),
    wire('lo','test.lower','trace.floorValue')
  ]);
  assert.equal(doc.nodes.length,0);
  const decoded=validate(JSON.parse(JSON.stringify(graph)));
  const g=evaluateScene(decoded);
  assert.equal(Object.keys(g.errors).length,0,JSON.stringify(g.errors));
  assert.equal(g.atg.steps.experiment.ok,true);
  eq(g.values.trace,2*g.atg.test.lower);
  const result=snapshot(decoded,{ids:['test']}).nodes[0];
  assert.equal(result.value.Z[0][0],'-1021/4');assert.equal(result.value.q,8);
  const copy=copySet(decoded,['value','seq','test','steps']);
  paste(decoded,copy); validate(decoded);
  const copyValue=decoded.nodes.find(n=>n.tool==='T6'&&n.id!=='value').id;
  const copySteps=decoded.nodes.find(n=>n.tool==='T9'&&n.id!=='steps').id;
  const changed=edit(decoded,[{op:'update',id:copyValue,changes:{config:{...proofDefaults('T6'),a:255}}}]);
  const c=evaluateScene(changed);
  assert.equal(c.atg[copySteps].experiment.ok,false);
  assert.equal(c.atg.steps.experiment.ok,true);
  const bad=edit(changed,[{op:'update',id:'seq',changes:{config:{...proofDefaults('T7'),b:'2',n:9}}}]);
  const stale=evaluateScene(bad);
  assert.equal(stale.atg.test.lower,null);
  assert.equal(stale.values.trace,undefined);assert.ok(stale.errors.trace);
  assert.equal(stale.atg.steps.experiment.ok,false);
  assert.throws(()=>edit(decoded,[wire('dup','trace.value','value.a')]),/循环/);
  assert.throws(()=>edit(decoded,[{op:'update',id:'value',changes:{config:{a:'7',p:4}}}]),/素数/);
  remove(bad,['value']);validate(bad);
  const lost=evaluateScene(bad);
  assert.match(lost.errors.test,/来源已丢失/);
  assert.equal(lost.values.test,undefined);assert.equal(lost.values.steps,undefined);
});
test('ATG / T6–9 • bounded stress timings; elapsed samples describe this run, not a service guarantee',()=>{
  const measured=[];
  const measure=(tool,c,work,validate,iterations=25)=>{
    const samples=[];
    validate(run(tool,c));
    for(let i=0;i<iterations;i++) {
      const begin=performance.now(),x=run(tool,c);
      samples.push(performance.now()-begin);validate(x);
    }
    samples.sort((a,b)=>a-b);
    const quantile=p=>+samples[Math.ceil(samples.length*p)-1].toFixed(4);
    measured.push({tool,work,iterations,p50_ms:quantile(.5),p95_ms:quantile(.95)});
  };
  measure('T6',{a:'-125/7',b:'1/64',p:999983,q:1e12},'p=999983, q=10^12, 12 residue levels',x=>assert.equal(x.layers.length,13));
  measure('T7',{n:1e6,end:1e6,m:'3^n',b:'n^2',q:'n',scale:'log'},'3^1000000 symbolic, logarithmic x',x=>eq(x.per,Math.log2(3)));
  const eye64=Array.from({length:64},(_,i)=>Array.from({length:64},(_,j)=>+(i===j)));
  const zeros=eye64.map(row=>row.map(()=>0));
  measure('T8',{Y:eye64,source:'unit',G:zeros,L:zeros,b:0,q:1},'64×64, 4096 exact entries per operand',x=>assert.equal(x.rankBound,64),5);
  const nodes=Array.from({length:128},(_,i)=>({id:'p'+i,title:'步骤'+i,kind:'lemma'}));
  const edges=[];
  for(let gap=1;edges.length<512;gap++)
    for(let i=gap;i<nodes.length&&edges.length<512;i++)
      edges.push({from:nodes[i-gap].id,to:nodes[i].id,kind:'logic'});
  measure('T9',{nodes,edges,removed:['p0'],focus:'p127'},'128 nodes × 512 logical edges',x=>assert.equal(x.gaps.length,128));
  console.log(JSON.stringify({platform:process.platform,node:process.version,scope:'computeProof only; warm, no rendering',measured}));
});
