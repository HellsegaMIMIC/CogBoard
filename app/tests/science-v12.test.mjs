/**
 * Exercise the same supervision + Python worker as POST /science/compute.
 * No direct Python library calls in assertions. Set MB_SCIENCE_EVIDENCE to a
 * JSON filename to save reproducible request/responses from these synthetic cases.
 */
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {release} from 'node:os';
import {runScience, stopScience, scienceStatus} from '../science-service.mjs';

const start = new Date().toISOString(), status = await scienceStatus();
const records=[], comparisons=[];
const expression=value=>({type:'expression',value});
const vector=value=>({type:'vector',value});
const matrix=value=>({type:'matrix',value});
const scalar=value=>({type:'scalar',value});
const symbolic=new Set(['exact','differentiate','symbolicDet']);
let counter=0;
const request=(operation,inputs,precision=symbolic.has(operation)?'exact':'approx')=>({
  requestId:'sci-'+(++counter),revision:counter,operation,precision,inputs
});
const call=async(operation,inputs,precision)=>{
  const req=request(operation,inputs,precision);
  const res=await runScience(req);
  records.push({request:req,response:res});
  for(const name of ['requestId','revision','operation','precision']) assert.equal(res[name],req[name]);
  return res;
};
const ok=(res,engine,type,shape)=>{
  assert.equal(res.ok,true,JSON.stringify(res.error));
  assert.equal(res.engine,engine);
  assert.equal(res.version,status.engines[engine]);
  assert.equal(res.type,type);
  assert.deepEqual(res.shape,shape);
  assert.ok(res.diagnostics.method);
  return res;
};
const bad=(res,code)=>{
  assert.equal(res.ok,false);
  assert.equal(res.error.code,code,JSON.stringify(res));
  assert.ok(res.error.message.length>0);
  assert.ok(!Object.hasOwn(res,'value'));
};
const near=(a,b,tol=1e-10)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<=tol, a+' != '+b);
const withEnv=async(key,value,work)=>{
  const prev=process.env[key];
  try { process.env[key]=value; return await work(); }
  finally { if(prev===undefined)delete process.env[key];else process.env[key]=prev; }
};
const vals=(names,point)=>({variables:vector(names),point:vector(point)});

after(()=>{
  stopScience();
  if(process.env.MB_SCIENCE_EVIDENCE)
    writeFileSync(process.env.MB_SCIENCE_EVIDENCE,JSON.stringify({
      start,finish:new Date().toISOString(),scope:'Node runScience -> isolated fixed worker.py; not a browser or Windows desktop test.',
      environment:{platform:process.platform,arch:process.arch,release:release(),node:process.version,...status},
      operations:records,gradientComparisons:comparisons
    },null,2)+'\n');
});
test('A1 — isolated environment inventory (core required; PyTorch optional)',()=>{
  assert.ok(status.ok,JSON.stringify(status.error));
  assert.ok(status.python);
  for (const engine of ['NumPy','SymPy','SciPy'])assert.ok(status.engines[engine]);
});
test('A1 — disabled, missing executable, timeout, stop, cancellation and recovery do not return stale results',async()=>{
  const inputs={source:expression('1/7')};
  await withEnv('MB_DISABLE_PYTHON','1',async()=>{
    bad(await call('exact',inputs),'PYTHON_UNAVAILABLE');
    bad(await scienceStatus(),'PYTHON_UNAVAILABLE');
  });
  await withEnv('MB_PYTHON',process.execPath+'.not-a-real-interpreter',async()=>{
    bad(await call('exact',inputs),'PYTHON_UNAVAILABLE');
  });
  await withEnv('MB_SCIENCE_TIMEOUT_MS','1',async()=>{
    bad(await call('exact',inputs),'TIMEOUT');
  });
  const ctrl=new AbortController();
  const aborted=runScience(request('exact',inputs),{signal:ctrl.signal});
  ctrl.abort();
  bad(await aborted,'CANCELLED');
  const jobs=Array.from({length:19},()=>runScience(request('exact',inputs)));
  stopScience();
  const cancelled=await Promise.all(jobs);
  assert.equal(cancelled.filter(r=>r.error.code==='BUSY').length,1);
  assert.equal(cancelled.filter(r=>r.error.code==='CANCELLED').length,18);
  assert.equal(ok(await call('exact',inputs),'SymPy','expression',[1,1]).value,'1/7');
});
test('A3 — SymPy exact decimals, rationals, implicit multiplication, preserved logarithms and explicit approximation',async()=>{
  const answers=[
    ['1/3+1/6','1/2'],['0.1+0.2','3/10'],['1/7+0.1','17/70'],
    ['3.05e-6','61/20000000'],['log(100)+ln(e)+sin(π/2)','4'],
    ['-2^2 + 2(1 + 3)','4'],['πx/pi','x'],['E+ln(e)+e-E','1 + e'],['9007199254740993 - 9007199254740992','1'],
  ];
  await Promise.all(answers.map(async([source,expected])=>{
    const answer=ok(await call('exact',{source:expression(source)}),'SymPy','expression',[1,1]);
    assert.equal(answer.value,expected);
    assert.ok(answer.latex);
  }));
  const num=ok(await call('exact',{source:expression('1/7')},'approx'),'SymPy','scalar',[1,1]);
  near(num.value,1/7);
  bad(await call('exact',{source:expression('a+1')},'approx'),'UNBOUND');
  bad(await call('solve',{},'exact'),'PRECISION');
});
test('A3 — symbolic determinant and derivative are reusable, including log-base and point substitution',async()=>{
  const det=ok(await call('symbolicDet',{rows:matrix([['a','b'],['c','d']])}),'SymPy','expression',[1,1]);
  assert.equal(det.diagnostics.method,'Matrix.det');
  const identity=await call('exact',{source:expression('('+det.value+')-(a*d-b*c)')});
  assert.equal(identity.value,'0');
  const check3=ok(await call('symbolicDet',{rows:matrix([[1,'q',2],[2,1,'q'],[3,4,5]]),
    ...vals(['q'],[3])},'approx'),'SymPy','scalar',[1,1]);
  // 1*(5-12)-3*(10-9)+2*(8-3) = 0
  near(check3.value,0);
  const dif=ok(await call('differentiate',{source:expression('t^3+2t+ln(t)+log(t)+sin(t)'),variable:expression('t')}),
    'SymPy','expression',[1,1]);
  assert.ok(dif.value.includes('ln(10)'));
  const evaluated=ok(await call('exact',{source:expression(dif.value),...vals(['t'],[2])},'approx'),
    'SymPy','scalar',[1,1]);
  near(evaluated.value,12+2+1/2+1/(2*Math.log(10))+Math.cos(2));
  bad(await call('symbolicDet',{rows:matrix([[1,2,3],[4,5,6]])}),'DIMENSION');
});
test('A2/A3 — NumPy solve, non-square least squares, rank, condition and independently recomputed residuals',async()=>{
  const solve=(a,b,op='solve')=>call(op,{rows:matrix(a),rhs:vector(b)});
  const sol=ok(await solve([[2,1],[1,-1]],[5,1]),'NumPy','vector',[2,1]);
  assert.equal(sol.orientation,'column');
  assert.deepEqual(sol.value,[2,1]); near(sol.diagnostics.residualNorm,0);
  const fit=ok(await solve([[1,0],[1,1],[1,2],[1,3]],[2,2,4,5],'leastSquares'),'NumPy','vector',[2,1]);
  near(fit.value[0],1.6);near(fit.value[1],1.1);
  const residual=[2,2,4,5].map((actual,k)=>fit.value[0]+fit.value[1]*k-actual);
  near(fit.diagnostics.residualNorm,Math.hypot(...residual));
  near(residual.reduce((s,v)=>s+v,0),0);
  near(residual.reduce((s,v,k)=>s+v*k,0),0);
  bad(await solve([[1,2],[2,4]],[1,3]),'SINGULAR');
  bad(await solve([[1,2],[3,4]],[1]),'DIMENSION');
  bad(await solve([[1,2,3],[4,5,6]],[1,2]),'DIMENSION');
  const ill=ok(await solve([[1,0],[0,1e-11]],[1,2]),'NumPy','vector',[2,1]);
  assert.match(ill.diagnostics.warning,/病态/);
  const rank=ok(await solve([[1,2],[2,4]],[1,3],'leastSquares'),'NumPy','vector',[2,1]);
  assert.equal(rank.diagnostics.rank,1);
  assert.match(rank.diagnostics.warning,/秩不足/);
  bad(await call('solve',{rows:matrix([[1]]),rhs:{...vector([1]),orientation:'row'}}),'DIMENSION');
});
test('A3 — reproducible non-fixture linear systems, seeded coefficients and variable dimensions',async()=>{
  let state=0x117d2;
  const int=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)%11)-5;
  for (const d of [1,3,4,7,12,20]){
    const x=Array.from({length:d},int);
    const a=x.map((_,r)=>x.map((__,k)=>r===k?6*d:int())); // strictly diagonally dominant
    const b=a.map(row=>row.reduce((s,t,j)=>s+t*x[j],0));
    const result=ok(await call('solve',{rows:matrix(a),rhs:vector(b)}),'NumPy','vector',[d,1]);
    result.value.forEach((v,i)=>near(v,x[i]));
    near(result.diagnostics.residualNorm,0,1e-8);
  }
});
test('A3 — SciPy QUADPACK varying variables/limits, error estimate, convergence and domain checks',async()=>{
  const quad=(source,a,b,name='x')=>call('integrate',{source:expression(source),variable:expression(name),
    lower:scalar(a),upper:typeof b==='number'?scalar(b):expression(b)});
  await Promise.all([
    ['sin(x)',0,'pi',2],['3u^2+2u',-1,2,12,'u'],['exp(x)',1,0,1-Math.E],
    ['sqrt(x)',0,1,2/3],['log(x)',1,10,10-9/Math.log(10)]
  ].map(async([source,a,b,expected,name])=>{
    const result=ok(await quad(source,a,b,name),'SciPy','scalar',[1,1]);
    near(result.value,expected);
    assert.ok(result.diagnostics.errorEstimate>=0 && result.diagnostics.errorEstimate<1e-8);
    assert.ok(result.diagnostics.evaluations>0);
  }));
  bad(await quad('sqrt(x)',-1,1),'DOMAIN');
  bad(await quad('1/x',0,1),'CONVERGENCE');
  bad(await quad('u+1',0,1),'UNBOUND');
});
test('A1 — reject unsupported grammar, oversized requests and domain errors, including simplified-away holes',async()=>{
  const cases=[
    ['sqrt(-1)','DOMAIN'],['1/0','DOMAIN'],['tan(pi/2)','DOMAIN'],
    ['x.__class__','SYNTAX'],['__import__("os")','SYNTAX'],['open(42)','FUNCTION'],
    ['1;2','SYNTAX'],['x[0]','SYNTAX'],['1e999999','INPUT_LIMIT'],['2^2^20','INPUT_LIMIT'],
    ['9'.repeat(513),'INPUT_LIMIT'],['foo(x)','FUNCTION']
  ];
  await Promise.all(cases.map(async([text,expected])=>bad(await call('exact',{source:expression(text)}),expected)));
  bad(await call('exact',{source:expression('x/x'),...vals(['x'],[0])},'approx'),'DOMAIN');
  bad(await call('differentiate',{source:expression('ln(x)'),...vals(['x'],[-1])},'approx'),'DOMAIN');
  bad(await call('differentiate',{source:expression('abs(x)'),...vals(['x'],[0])},'approx'),'NONSMOOTH');
  bad(await call('exact',{source:vector([1,2])}),'TYPE');
  bad(await runScience(request('exact',{source:expression('a'.repeat(70000))})),'INPUT_LIMIT');
  bad(await runScience(request('notAnOperation',{})),'INVALID_REQUEST');
  bad(await runScience(request('solve',{rows:matrix([[NaN]])})),'INVALID_INPUT');
  bad(await runScience(request('exact',{source:expression('4'),executable:expression('dummy')})),'INVALID_REQUEST');
});
test('A8 — CPU optional: absence is explicit, or compare autograd to SymPy partials and centered differences',async t=>{
  const inputs=(source,point)=>({source:expression(source),...vals(['x','y'],point)});
  if(!status.engines?.PyTorch) {
    bad(await call('gradient',inputs('x*y',[1,3])),'MISSING_DEPENDENCY');
    assert.equal((await call('exact',{source:expression('2+4')})).value,'6');
    t.diagnostic('Optional PyTorch not installed: only the missing-dependency behavior was tested.');
    return;
  }
  const h=1e-5,tolerance=1e-8;
  for (const [formula,p,reference,direct] of [
    ['x^2+3*x*y+y^2',[2,3],[13,12],(x,y)=>x*x+3*x*y+y*y],
    ['sin(x*y)+x^3-exp(y)',[-0.75,0.4],null,(x,y)=>Math.sin(x*y)+x*x*x-Math.exp(y)]
  ]) {
    const body=inputs(formula,p);
    const torch=ok(await call('gradient',body),'PyTorch','vector',[2,1]);
    assert.equal(torch.diagnostics.method,'torch.autograd.grad');
    assert.equal(torch.diagnostics.dtype,'float64');
    assert.equal(torch.diagnostics.device,'cpu');
    near(torch.diagnostics.functionValue,direct(...p));
    if(reference)assert.deepEqual(torch.value,reference);
    const sympy=await Promise.all(['x','y'].map(async name=>
      ok(await call('differentiate',{...body,variable:expression(name)},'approx'),'SymPy','scalar',[1,1]).value));
    const centered=p.map((_,k)=>{
      const up=[...p],down=[...p];up[k]+=h;down[k]-=h;
      return (direct(...up)-direct(...down))/(2*h);
    });
    const error=v=>v.map((entry,i)=>Math.abs(entry-torch.value[i]));
    const detail={formula,point:p,h,tolerance,precision:'float64',torch:torch.value,sympy,centered,
      absoluteVsSympy:error(sympy),absoluteVsCentered:error(centered)};
    comparisons.push(detail);
    t.diagnostic(JSON.stringify(detail));
    for(const e of [...detail.absoluteVsSympy,...detail.absoluteVsCentered])assert.ok(e<=tolerance);
  }
});
