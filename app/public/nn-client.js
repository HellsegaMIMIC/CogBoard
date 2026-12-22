// User-triggered local training. No task starts on page load, graph
// evaluation, opening an example, import, autosave or AI board transactions.
import {historyLimit,stepLimit,trainerRequest,validateTraining} from './nn-tools.js';
const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
export function makeNNController(host){
 const states=new Map();let job=null;
 const status=n=>states.get(n.id);
 const set=(id,state)=>{states.set(id,state);host.paint()};
 function stop(message='已暂停 · 保留上一次提交的步数',paint=true){
  if(!job)return;
  const {id,controller}=job;job=null;controller.abort();
  states.set(id,{status:'paused',message});if(paint)host.paint();
 }
 function dispose(){stop('',false);states.clear()}
 async function request(scene,input,steps,signal){
  const {network,dataset,settings,checkpoint,sampleIndex}=input;
  const requestId='training-'+crypto.randomUUID(),revision=scene.revision;
  const timeout=AbortSignal.timeout(100000);
  let response;
  try{
   const result=await fetch('/science/compute',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',
    headers:{'Content-Type':'application/json','X-MathBoard-Client':'1'},signal:AbortSignal.any([signal,timeout]),
    body:JSON.stringify({requestId,revision,precision:'approx',operation:'nnRun',inputs:{network,dataset,settings,checkpoint,sampleIndex,steps}})});
   response=await result.json();
  }catch(e){
   if(signal.aborted)throw e;
   throw Error(timeout.aborted?'本次训练超时；仅保留上一次提交的结果。':'本机科学后端无法连接，请检查服务。');
  }
  if(response.requestId!==requestId||response.revision!==revision||response.operation!=='nnRun'||response.engine!=='PyTorch')throw Error('结果与当前请求不匹配');
  if(!response.ok)throw Error(response.error?.code==='MISSING_DEPENDENCY'?'未安装 PyTorch CPU。运行安装或诊断入口并启用 PyTorch 后再试。':response.error?.message??'本次训练失败');
  if(response.type!=='nnRun'||response.precision!=='approx'||!response.value||typeof response.version!=='string')throw Error('PyTorch 返回格式不匹配');
  return response;
 }
 async function action(kind,n){
  if(kind==='pause'){if(job?.id===n.id)stop();return}
  if(kind==='reset'){
   if(job?.id===n.id)stop('',false);
   states.delete(n.id);
   host.update(copy=>{const o=copy.nodes.find(o=>o.id===n.id);delete o.training});
   return;
  }
  if(!['inspect','step','run'].includes(kind))throw Error('未知训练操作');
  if(job)throw Error('本白板已有训练任务；请先暂停或等待。');
  const active={id:n.id,controller:new AbortController(),epoch:host.epoch(),doc:host.scene().docId};
  const same=(scene)=>job===active&&scene.docId===active.doc&&host.epoch()===active.epoch;
  job=active;set(n.id,{status:'running',message:kind==='inspect'?'正在计算单样本前向与梯度（不更新参数）…':'正在运行本机 PyTorch…'});
  try{
   do{
    if(!same(host.scene()))return;
    const scene=host.scene(),current=scene.nodes.find(o=>o.id===n.id);
    if(!current||current.locked||current.hidden){stop();return}
    const computed=host.evaluate(scene);
    const input=trainerRequest(scene,current,computed);
    const last=input.checkpoint?current.training:null;
    const steps=kind==='inspect'?0:kind==='step'?1:Math.min(current.config.runSteps??10,stepLimit-(last?.step??0));
    if(steps===0&&kind!=='inspect'){job=null;set(n.id,{status:'paused',message:'已到 10000 步教学上限；可保留或重置。'});return}
    const revision=scene.revision;
    const reply=await request(scene,input,steps,active.controller.signal);
    if(!same(host.scene()))return;
    if(host.scene().revision!==revision||host.busy()){stop('白板在计算期间已编辑，未写入过期结果；可继续训练。');return}
    const v=reply.value;
    if(v.step!==(last?.step??0)+steps||!Array.isArray(v.history))throw Error('检查点步数未按本次指令更新');
    const hist=new Map((last?.history??[]).map(h=>[h.step,h]));
    for(const h of v.history)hist.set(h.step,h);
    const training=validateTraining({signature:input.signature,step:v.step,history:[...hist.values()].sort((a,b)=>a.step-b.step).slice(-historyLimit),
     trace:v.trace,checkpoint:v.checkpoint,engine:reply.engine,version:reply.version});
    // A single committed batch is the undo/save unit. No Python process
    // owns the board; aborts and stale responses cannot mutate its state.
    if(kind!=='run'){job=null;states.set(n.id,{status:'ready',message:kind==='inspect'?'已观察 · 参数未更新':'已完成单步'})}
    host.update(copy=>{copy.nodes.find(o=>o.id===n.id).training=training});
    if(kind!=='run')return;
    if(v.step>=stepLimit){job=null;set(n.id,{status:'paused',message:'已到 10000 步教学上限。'});return}
    const nextRevision=host.scene().revision;
    await wait(160);
    if(!same(host.scene()))return;
    if(host.scene().revision!==nextRevision||host.busy()){stop('白板已编辑，本次连续训练暂停。');return}
   }while(same(host.scene()));
  }catch(e){
   // One-shot success may clear the job immediately before validation/commit.
   if(job!==active&&!(!job&&!active.controller.signal.aborted&&host.scene().docId===active.doc))return;
   job=null;set(n.id,{status:'error',message:e.message});
  }
 }
 function clear(id){if(job?.id===id)stop(undefined,false);states.delete(id)}
 return {status,action,stop,dispose,clear};
}
