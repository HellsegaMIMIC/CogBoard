// Three fresh Node + Python processes against the exact service implementation.
// Optional baseline: MB_TORCH_BASELINE=<absolute 1.2 app directory>.
// This measures local process-cold loading; OS disk cache is not flushed.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {release} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [, , flag, target]=process.argv;
const app=join(import.meta.dirname,'..');
const expr='exp(x*y)+x^2';
const cases=[{point:[0,-3],expected:[-3,0]}, {point:[1,.5],expected:[.5*Math.exp(.5)+2,Math.exp(.5)]}];
const exprAt=(x,y)=>Math.exp(x*y)+x*x;
const close=(actual,expected,tol)=>assert.ok(Math.abs(actual-expected)<tol, actual+' != '+expected);
if(flag==='--sample'){
  const {runScience,scienceStatus,stopScience}=await import(pathToFileURL(join(target,'science-service.mjs')));
  try {
    const status=await scienceStatus();
    assert.ok(status.ok&&status.engines.PyTorch?.endsWith('+cpu'),JSON.stringify(status));
    const startupState=status.torchWorker?.state;
    if(startupState!==undefined)assert.equal(startupState,'cold');
    const results=[];
    for(const [i,{point,expected}] of cases.entries()){
      const request={requestId:'cold-sample-'+i,revision:i,operation:'gradient',precision:'approx',inputs:{
        source:{type:'expression',value:expr},variables:{type:'vector',value:['x','y']},point:{type:'vector',value:point}}};
      const began=performance.now(), response=await runScience(request), roundTripMs=performance.now()-began;
      assert.equal(response.ok,true,JSON.stringify(response));
      assert.equal(response.version,status.engines.PyTorch);
      assert.equal(response.diagnostics.method,'torch.autograd.grad');
      assert.equal(response.diagnostics.dtype,'float64');
      assert.equal(response.diagnostics.device,'cpu');
      const centered=point.map((_,axis)=>{
        const h=1e-5,low=point.slice(),high=point.slice();low[axis]-=h;high[axis]+=h;
        return (exprAt(...high)-exprAt(...low))/(2*h);
      });
      response.value.forEach((v,axis)=>{close(v,expected[axis],1e-12);close(v,centered[axis],5e-10);});
      const w=response.diagnostics.torchWorker;
      if(startupState!==undefined){
        assert.equal(w.generation,1);
        assert.equal(w.job,i+1);
        assert.equal(w.reusedRuntime,i>0);
        for(const k of ['interpreterMs','loadMs','readyMs','computeMs','exchangeMs']) assert.ok(Number.isFinite(w[k]));
      }
      results.push({request,response,roundTripMs,reference:{expected,centered}});
    }
    const after=await scienceStatus();
    if(startupState!==undefined)assert.equal(after.torchWorker.state,'ready');
    console.log(JSON.stringify({parentPid:process.pid,python:status.python,torch:status.engines.PyTorch,
      startupState:startupState??null,results,finalWorker:after.torchWorker??null}));
  }finally {stopScience();}
}else {
  const script=fileURLToPath(import.meta.url);
  const run=(dir)=>Array.from({length:3},()=>{
    const c=spawnSync(process.execPath,[script,'--sample',dir],{encoding:'utf8',timeout:100000});
    assert.equal(c.status,0,c.stderr||String(c.error));return JSON.parse(c.stdout);
  });
  const out={recordedAt:new Date().toISOString(),platform:process.platform,arch:process.arch,
    node:process.version,osRelease:release(),note:'Fresh Node processes and Python workers, same installed CPU environment; OS filesystem cache not flushed.',
    current:run(app),...(process.env.MB_TORCH_BASELINE?{baseline:run(process.env.MB_TORCH_BASELINE)}:{})};
  assert.equal(new Set(out.current.map(r=>r.parentPid)).size,3);
  if(process.env.MB_TORCH_COLD_EVIDENCE)writeFileSync(process.env.MB_TORCH_COLD_EVIDENCE,JSON.stringify(out,null,2)+'\n');
  console.log(JSON.stringify({
    platform:out.platform,python:out.current[0].python,torch:out.current[0].torch,
    coldMs:out.current.map(r=>Math.round(r.results[0].roundTripMs)),
    phasesMs:out.current.map(r=>r.results[0].response.diagnostics.torchWorker),
    warmMs:out.current.map(r=>Math.round(r.results[1].roundTripMs)),
    ...(out.baseline?{previousBothColdMs:out.baseline.map(r=>r.results.map(rr=>Math.round(rr.roundTripMs)))}:{})
  },null,2));
}
