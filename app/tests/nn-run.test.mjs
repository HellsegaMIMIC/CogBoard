// Run the real trained CPU backend: MB_PYTHON=<absolute venv/python> node --test tests/nn-run.test.mjs
import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {ChildProcess,spawn} from 'node:child_process';
import {once} from 'node:events';
import {writeFileSync} from 'node:fs';
import {runScience,scienceStatus,stopScience} from '../science-service.mjs';

import {signatureOf,validateTraining} from '../public/nn-tools.js';

const status=await scienceStatus();
const withTorch=status.engines?.PyTorch?{}:{skip:'Optional PyTorch CPU dependency is not installed.'};
const records=[];
let counter=0;
const wrap=(inputs,operation='nnRun')=>({requestId:'nn-'+(++counter),revision:counter,operation,precision:'approx',inputs});
const call=async(inputs,operation)=>{
 const request=wrap(inputs,operation);
 const reply=await runScience(request);
 for(const k of ['requestId','revision','operation','precision'])assert.equal(reply[k],request[k]);
 if(reply.ok&&request.operation==='nnRun'){
  const {network,dataset,settings}=inputs;
  validateTraining({...reply.value,signature:signatureOf(network,dataset,settings),engine:reply.engine,version:reply.version});
 }
 records.push({request,reply});
 return reply;
};
const ok=(r,type='nnRun')=>{
 assert.equal(r.ok,true,JSON.stringify(r));
 assert.equal(r.engine,'PyTorch');
 assert.equal(r.version,status.engines.PyTorch);
 assert.equal(r.type,type);
 assert.equal(r.diagnostics.device,'cpu');
 assert.equal(r.diagnostics.dtype,'float64');
 assert.ok(r.diagnostics.torchWorker.computeMs>=0);
 return r.value;
};
const fail=(r,code)=>{
 assert.equal(r.ok,false,JSON.stringify(r));
 assert.equal(r.error.code,code,JSON.stringify(r));
 assert.ok(!Object.hasOwn(r,'value'));
};
const near=(a,b,tol=1e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol,`${a} ≠ ${b}`);

const linear={
 network:{inputSize:2,layers:[{size:1,activation:'linear'}]},
 dataset:{features:[[2,-1],[3,4]],targets:[[1],[6]],split:['train','validation']},
 settings:{learningRate:.1,optimizer:'sgd',loss:'mse',seed:19},steps:0,sampleIndex:0,
};
const xor={
 network:{inputSize:2,layers:[{size:4,activation:'tanh'},{size:1,activation:'sigmoid'}]},
 dataset:{features:[[0,0],[0,1],[1,0],[1,1],[.05,.92]],targets:[[0],[1],[1],[0],[1]],
  split:['train','train','train','train','validation']},
 settings:{learningRate:.15,optimizer:'adam',loss:'bce',seed:42},steps:0,sampleIndex:3,
};

after(()=>{
 stopScience();
 if(process.env.MB_NN_EVIDENCE)writeFileSync(process.env.MB_NN_EVIDENCE,JSON.stringify({
  platform:process.platform,node:process.version,python:status.python,torchVersion:status.engines?.PyTorch,
  scope:'Real pinned CPU engine via existing Node science supervisor; browser UI checked separately.',
  records
 },null,2)+'\n');
});

test('nnRun validates precision and cancellation without scheduling any new work',async()=>{
 const req=wrap(linear);
 const previous=process.env.MB_DISABLE_PYTHON;
 try{
  process.env.MB_DISABLE_PYTHON='1';
  fail(await runScience(req),'PYTHON_UNAVAILABLE');
 }finally{
  if(previous===undefined)delete process.env.MB_DISABLE_PYTHON;
  else process.env.MB_DISABLE_PYTHON=previous;
 }
 fail(await runScience({...req,precision:'exact'}),'PRECISION');
 const already=new AbortController();already.abort();
 fail(await runScience(req,{signal:already.signal}),'CANCELLED');
});

test('nnRun analytic SGD and backward trace agree for an arbitrary linear network',withTorch,async()=>{
 const first=ok(await call(linear));
 assert.equal(first.step,0);
 assert.deepEqual(first.history.map(x=>x.step),[0]);
 assert.equal(first.trace.phase,'after');
 const seedCheckpoint=structuredClone(first.checkpoint);
 seedCheckpoint.parameters=[[[.5,-.5]],[.1]];
 const before=ok(await call({...linear,checkpoint:seedCheckpoint}));
 const layer=before.trace.layers[0];
 near(before.trace.output[0],1.6);
 near(before.trace.loss,.36);
 near(before.history[0].trainingLoss,.36);
 near(before.history[0].validationLoss,6.4**2);
 near(layer.preactivation[0],1.6);
 near(layer.activationGradient[0],1.2);
 near(layer.preactivationGradient[0],1.2);
 near(layer.weightGradient[0][0],2.4);
 near(layer.weightGradient[0][1],-1.2);
 near(layer.biasGradient[0],1.2);
 near(before.trace.inputGradient[0],.6);
 near(before.trace.inputGradient[1],-.6);
 const after=ok(await call({...linear,checkpoint:seedCheckpoint,steps:1}));
 assert.deepEqual(after.history.map(x=>x.step),[0,1]);
 assert.equal(after.trace.step,1);
 near(after.trace.layers[0].weights[0][0],.26);
 near(after.trace.layers[0].weights[0][1],-.38);
 near(after.trace.layers[0].bias[0],-.02);
 near(after.trace.output[0],.88);
 near(after.history[1].trainingLoss,.0144);
 assert.deepEqual(after.checkpoint.parameters,[after.trace.layers[0].weights,after.trace.layers[0].bias]);
});

test('nnRun holds out validation data from SGD and reports its own loss',withTorch,async()=>{
 const original=ok(await call({...linear,steps:3,sampleIndex:1}));
 const changed=ok(await call({...linear,steps:3,sampleIndex:1,dataset:{
  ...linear.dataset,features:[[2,-1],[10,8]],targets:[[1],[-12]]
 }}));
 assert.equal(original.trace.split,'validation');
 assert.deepEqual(original.trace.target,[6]);
 assert.deepEqual(changed.trace.target,[-12]);
 assert.deepEqual(original.checkpoint.parameters,changed.checkpoint.parameters);
 assert.deepEqual(original.history.map(x=>x.trainingLoss),changed.history.map(x=>x.trainingLoss));
 assert.notEqual(original.history[3].validationLoss,changed.history[3].validationLoss);
 const noValidation=ok(await call({...linear,dataset:{features:[[2,-1]],targets:[[1]],split:['train']}}));
 assert.equal(noValidation.history[0].validationLoss,null);
});

test('nnRun Adam JSON checkpoint resumes identically after recycling the Python worker',withTorch,async()=>{
 const whole=await call({...xor,steps:17}), batch=await call({...xor,steps:7});
 const a=ok(whole),b=ok(batch);
 assert.equal(b.checkpoint.optimizerState.length,4);
 assert.ok(b.checkpoint.optimizerState.some(o=>JSON.stringify(o.variance).includes('.')));
 stopScience();
 const cRes=await call({...xor,checkpoint:JSON.parse(JSON.stringify(b.checkpoint)),steps:10});
 const c=ok(cRes);
 assert.ok(cRes.diagnostics.torchWorker.generation>batch.diagnostics.torchWorker.generation);
 assert.deepEqual(c.checkpoint,a.checkpoint);
 assert.deepEqual(c.trace,a.trace);
 assert.deepEqual(c.history,a.history.slice(7));
 const differentLR=ok(await call({...xor,settings:{...xor.settings,learningRate:.03},checkpoint:b.checkpoint,steps:10}));
 assert.equal(differentLR.step,17);
 assert.notDeepEqual(differentLR.checkpoint.parameters,a.checkpoint.parameters);
});

test('nnRun learns XOR with real gradients and validation tracked separately',withTorch,async()=>{
 const initial=ok(await call(xor));
 let checkpoint=initial.checkpoint,result;
 for(let i=0;i<5;i++){
  result=ok(await call({...xor,checkpoint,steps:25}));
  checkpoint=result.checkpoint;
 }
 assert.equal(result.step,125);
 assert.ok(result.history.at(-1).trainingLoss<.04,JSON.stringify(result.history.at(-1)));
 assert.ok(result.history.at(-1).validationLoss<.07,JSON.stringify(result.history.at(-1)));
 for(let index=0;index<4;index++){
  const result=ok(await call({...xor,checkpoint,sampleIndex:index}));
  assert.equal(Number(result.trace.output[0]>=.5),xor.dataset.targets[index][0]);
 }
});

test('nnRun multiclass linear and Softmax losses agree on the same weights',withTorch,async()=>{
 const req={network:{inputSize:2,layers:[{size:3,activation:'relu'},{size:3,activation:'linear'}]},
  dataset:{features:[[.8,-.4],[.1,.2]],targets:[[0,1,0],[.3,.1,.6]],split:['train','validation']},
  settings:{learningRate:.07,optimizer:'sgd',loss:'crossEntropy',seed:147},steps:0,sampleIndex:1};
 const other={...req,network:{...req.network,layers:[req.network.layers[0],{size:3,activation:'softmax'}]}};
 const logits=ok(await call(req));
 const soft=ok(await call(other));
 near(logits.trace.loss,soft.trace.loss);
 near(logits.history[0].trainingLoss,soft.history[0].trainingLoss);
 near(soft.trace.output.reduce((a,b)=>a+b),1);
 logits.trace.layers.forEach((l,i)=>l.weightGradient.forEach((r,j)=>r.forEach((v,k)=>
  near(v,soft.trace.layers[i].weightGradient[j][k]))));
});

test('nnRun rejects invalid data, unexpected fields and mismatched or corrupt checkpoints, then stays healthy',withTorch,async()=>{
 const established=ok(await call({...xor,steps:1}));
 const cp=established.checkpoint;
 fail(await call({...xor,dataset:{...xor.dataset,features:[[0],...xor.dataset.features.slice(1)]}}),'NN_SHAPE');
 fail(await call({...xor,network:{...xor.network,module:'x'}}),'NN_SCHEMA');
 fail(await call({...xor,network:{...xor.network,layers:[{activation:'relu',size:17}]}}),'NN_LIMIT');
 fail(await call({...xor,steps:26}),'NN_LIMIT');
 fail(await call({...xor,sampleIndex:5}),'NN_LIMIT');
 fail(await call({...xor,dataset:{...xor.dataset,targets:[[1]]}}),'NN_SHAPE');
 fail(await call({...xor,dataset:{...xor.dataset,split:Array(5).fill('validation')}}),'NN_SPLIT');
 fail(await call({...xor,dataset:{...xor.dataset,targets:[[-1],...xor.dataset.targets.slice(1)]}}),'NN_TARGET');
 fail(await call({...xor,settings:{...xor.settings,seed:12},checkpoint:cp}),'NN_CHECKPOINT');
 fail(await call({...xor,checkpoint:{...cp,parameters:[]}}),'NN_CHECKPOINT');
 const invalid=structuredClone(cp);invalid.optimizerState[0].variance[0][0]=-1;
 fail(await call({...xor,checkpoint:invalid}),'NN_CHECKPOINT');
 assert.deepEqual(ok(await call({...xor,checkpoint:cp})).trace,established.trace);
 const old=ok(await call({source:{type:'expression',value:'x^2+3*y'},variables:{type:'vector',value:['x','y']},
  point:{type:'vector',value:[2,1]}},'gradient'),'vector');
 assert.deepEqual(old,[4,3]);
});

test('nnRun reaps a cancelled cold worker and a timed-out warm worker',withTorch,async t=>{
 stopScience();
 assert.equal((await scienceStatus()).torchWorker.state,'cold');
 const workers=[];
 const spawnChild=ChildProcess.prototype.spawn;
 t.mock.method(ChildProcess.prototype,'spawn',function(options){
  if(options.args.some(arg=>arg.endsWith('torch_worker.py')))workers.push(this);
  return spawnChild.call(this,options);
 });
 const reaped=index=>{
  const worker=workers[index];
  assert.ok(worker?.pid);
  assert.ok(worker.exitCode!==null||worker.signalCode!==null,'worker still running');
 };
 const ctrl=new AbortController();
 const cold=runScience(wrap(linear),{signal:ctrl.signal});
 ctrl.abort();
 fail(await cold,'CANCELLED');
 reaped(0);
 assert.equal((await scienceStatus()).torchWorker.state,'cold');
 ok(await call(linear));
 const old=process.env.MB_SCIENCE_TIMEOUT_MS;
 try{
  process.env.MB_SCIENCE_TIMEOUT_MS='1';
  fail(await call({...xor,steps:25}),'TIMEOUT');
  reaped(1);
 }finally{
  if(old===undefined)delete process.env.MB_SCIENCE_TIMEOUT_MS;
  else process.env.MB_SCIENCE_TIMEOUT_MS=old;
 }
 assert.equal((await scienceStatus()).torchWorker.state,'cold');
 ok(await call(linear));
 const warm=new AbortController();
 const job=runScience(wrap({...xor,steps:25}),{signal:warm.signal});
 warm.abort();
 fail(await job,'CANCELLED');
 reaped(2);
});

test('nnRun HTTP uses the current loopback session and returns native PyTorch provenance', {timeout:35000},async()=>{
 const p=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),
  env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_EXTERNAL_LTSPICE_ENABLE:'0'},
  stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';p.stderr.on('data',b=>{stderr+=b});
 try{
  const base=await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('loopback server startup: '+stderr)),5000);
   p.once('exit',()=>{clearTimeout(t);reject(Error('loopback server exit: '+stderr))});
   p.stdout.on('data',b=>{stdout+=b;const m=stdout.match(/http:\/\/127\.0\.0\.1:\d+/);
    if(m){clearTimeout(t);resolve(m[0]);}});
  });
  const get=await fetch(base+'/');
  const cookie=get.headers.get('set-cookie').split(';')[0];
  await get.arrayBuffer();
  const req=(over={})=>fetch(base+'/science/compute',{
   method:'POST',headers:{'X-MathBoard-Client':'1','Sec-Fetch-Site':'same-origin',
    'Content-Type':'application/json',Origin:base,cookie,...over},body:JSON.stringify(wrap(linear)),
  });
  assert.equal((await req({cookie:''})).status,403);
  assert.equal((await req({Origin:'https://other.invalid'})).status,403);
  if(!status.engines?.PyTorch)return;
  const res=await req();
  assert.equal(res.status,200);
  assert.equal(ok(await res.json()).step,0);
 }finally{
  if(p.exitCode===null&&p.signalCode===null){const done=once(p,'exit');p.kill();await done;}
 }
});
