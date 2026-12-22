// Local boundary for expensive operations. No shell, user-supplied command, port or module name.
// Core jobs remain one-shot. Only the optional CPU PyTorch engine reuses a bounded warm process.
import { spawn } from 'node:child_process';
import { join, isAbsolute } from 'node:path';

const app = import.meta.dirname;
const worker = join(app, 'python', 'worker.py');
const torchEntry = join(app, 'python', 'torch_worker.py');
const interpreter = join(app, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const ENGINES = Object.freeze({
  exact:'SymPy', symbolicDet:'SymPy', differentiate:'SymPy',
  solve:'NumPy', leastSquares:'NumPy', integrate:'SciPy', gradient:'PyTorch', nnRun:'PyTorch'
});
const INPUT_LIMIT = 65536;
const OUTPUT_LIMIT = 131072;
const MAX_ACTIVE = 2;
const MAX_PENDING = 16;
const active = new Set();
const pending = [];
const TORCH_START_MS = 60000;
const TORCH_QUEUE_MS = 20000;
const TORCH_RUN_MS = 12000;
const TORCH_IDLE_MS = 45000;
const TORCH_MAX_JOBS = 24;
let torchWorker, torchGeneration=0, torchLast;
const now=()=>performance.now();
const limited=(key, fallback)=>{
  const n=Number(process.env[key]);
  return Number.isInteger(n)&&n>0 ? Math.min(fallback,n) : fallback;
};
const pythonPath=()=>process.env.MB_PYTHON||interpreter;
const enabled=path=>process.env.MB_DISABLE_PYTHON!=='1' && isAbsolute(path);
const isTorch=task=>task.header.engine==='PyTorch';

const fail = (header,code,message) => ({...header,ok:false,error:{code,message}});
const OFFLINE = '本地 Python 计算服务不可用。请安装项目的 Python 环境并重启服务；浏览器计算仍可用。';
const STOPPED = '计算已中止，请重新计算。';

function childEnvironment() {
  // Keep only OS startup essentials. Avoid leaking session keys, credentials or library overrides.
  const env = {OPENBLAS_NUM_THREADS:'1',MKL_NUM_THREADS:'1',NUMEXPR_NUM_THREADS:'1',
    OMP_NUM_THREADS:'1',BLIS_NUM_THREADS:'1',VECLIB_MAXIMUM_THREADS:'1',CUDA_VISIBLE_DEVICES:''};
  for (const name of ['SystemRoot','WINDIR','TEMP','TMP','TMPDIR','PATH','LANG','LC_ALL']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return env;
}

function responseFrom(data,header,status){
  if (!data || typeof data.ok!=='boolean'
      || (!status && (data.requestId!==header.requestId || data.revision!==header.revision
        || data.operation!==header.operation || data.engine!==header.engine
        || data.precision!==header.precision))) throw new Error('worker protocol');
  if (!status && data.ok && (!Array.isArray(data.shape) || !data.version
      || !data.type || !Object.hasOwn(data,'value'))) throw new Error('empty result');
  if (!data.ok && (!data.error?.code || Object.hasOwn(data,'value'))) throw new Error('missing reason or error value');
  return data;
}

function pump(){
  // A detached preloader or a worker being reaped still uses one busy slot.
  while (pending.length) {
    const occupied=active.size+(torchWorker && !torchWorker.task &&
      torchWorker.state!=='ready'?1:0);
    const idx=pending.findIndex(task=>{
      if(task.signal?.aborted||!enabled(pythonPath()))return true;
      if(isTorch(task)){
        if(torchWorker?.task||torchWorker?.state==='closing')return false;
        return occupied < MAX_ACTIVE || torchWorker?.state==='starting';
      }
      return occupied < MAX_ACTIVE;
    });
    if(idx<0)break;
    const [task]=pending.splice(idx,1);
    if(task.signal?.aborted){task.rejectJob('CANCELLED',STOPPED);continue;}
    if(isTorch(task))launchTorch(task);
    else launch(task);
  }
}
function refs(w, method){
  w.cp[method]();
  w.cp.stdin[method]?.();w.cp.stdout[method]?.();
}
function torchTimer(w, task){
  if(w.state!=='ready'||w.task!==task)return;
  clearTimeout(w.idleTimer);
  refs(w,'ref');
  w.sentAt=now();
  w.timer=setTimeout(()=>killTorch(w,'TIMEOUT','PyTorch 已加载，但本次计算超时。可缩小输入后重试。'),
    limited('MB_SCIENCE_TIMEOUT_MS',TORCH_RUN_MS));
  w.cp.stdin.write(task.payload+'\n', err=>{
    if(err&&w.task===task&&w.state!=='closing')
      killTorch(w,'WORKER_EXIT','PyTorch 进程无法接收计算；下次请求将启动新进程。');
  });
}
function idleTorch(w){
  if(w.state!=='ready'||w.task)return;
  clearTimeout(w.idleTimer);
  w.idleTimer=setTimeout(()=>killTorch(w),TORCH_IDLE_MS);
  w.idleTimer.unref();
  refs(w,'unref');
}
function killTorch(w,code,message){
  if(w.state==='closing')return;
  w.closedFrom=w.state;
  w.state='closing';
  clearTimeout(w.timer);clearTimeout(w.idleTimer);
  refs(w,'ref');
  if(code)w.failure={code,message};
  w.failureTiming=w.startup?{...w.startup,computeElapsedMs:w.sentAt===undefined?
    null:Math.round(now()-w.sentAt)}:{startupElapsedMs:Math.round(now()-w.start),
    interpreterMs:w.bootAt===undefined?null:Math.round(w.bootAt-w.start)};
  w.cp.stdin.destroy();
  w.cp.kill('SIGKILL');
}
function configureTorchTask(w,task){
  w.task=task;
  active.add(task);
  task.cancel=(code='CANCELLED',message=STOPPED)=>{
    if(w.task!==task || w.state==='closing')return;
    if(w.state==='starting' && task.header.operation!=='nnRun'){
      // No request bytes have reached Python yet; cancelling a transient editor
      // preview need not discard an already-starting runtime.
      w.task=null;
      active.delete(task);
      task.rejectJob(code,message);
      pump();
    }else killTorch(w,code,message);
  };
  if(w.state==='ready')torchTimer(w,task);
  if(task.signal?.aborted)task.cancel();
}
function launchTorch(task){
  const path=pythonPath();
  if(!enabled(path)){task.rejectJob('PYTHON_UNAVAILABLE',OFFLINE);return;}
  if(torchWorker?.path === path){configureTorchTask(torchWorker,task); return;}
  if(torchWorker){
    pending.unshift(task);
    killTorch(torchWorker);
    return;
  }
  let cp;
  try {
    cp=spawn(path,['-I','-B','-X','utf8',torchEntry],{stdio:['pipe','pipe','ignore'],
      cwd:app,windowsHide:true,shell:false,env:childEnvironment()});
  } catch {
    task.rejectJob('PYTHON_UNAVAILABLE',OFFLINE);return;
  }
  const w={cp,path,state:'starting',task:null,generation:++torchGeneration,start:now(),jobs:0};
  torchWorker=w;
  let fragment=Buffer.alloc(0);
  const badProtocol=()=>killTorch(w,'WORKER_PROTOCOL','PyTorch 进程返回了无效响应；下次请求将启动新进程。');
  const elapsed=n=>Math.round(n*1000)/1000;
  const timing=n=>Number.isFinite(n)&&n>=0;
  const frame=f=>{
    if(w.state==='starting'&&f.event==='boot'&&w.bootAt===undefined){
      w.bootAt=now();
    }else if(w.state==='starting'&&f.event==='startupError'&&w.bootAt!==undefined){
      if(f.code==='MISSING_DEPENDENCY')killTorch(w,f.code,'未安装 PyTorch，请安装可选 CPU 扩展。其他计算不受影响。');
      else if(f.code==='IMPORT')killTorch(w,f.code,'PyTorch 或其运行库无法加载，请检查可选 CPU 扩展安装。');
      else badProtocol();
    }else if(w.state==='starting'&&f.event==='ready'&&w.bootAt!==undefined
        && typeof f.version==='string'&&f.version.length>0&&f.version.length<80
        && timing(f.importMs)&&timing(f.preflightMs)){
      clearTimeout(w.timer);
      w.state='ready';w.version=f.version;
      w.startup={interpreterMs:elapsed(w.bootAt-w.start),loadMs:f.importMs,
        metadataMs:f.preflightMs,readyMs:elapsed(now()-w.start)};
      if(w.task)torchTimer(w,w.task);
      else idleTorch(w);
      pump();
    }else if(w.state==='ready' && w.task && f.event==='result' && timing(f.computeMs)){
      const t=w.task;
      const r=responseFrom(f.response,t.header,false);
      if(r.ok&&r.version!==w.version)throw Error('worker version');
      clearTimeout(w.timer);
      w.task=null;
      active.delete(t);
      const timingData={generation:w.generation,job:++w.jobs,reusedRuntime:w.jobs>1,
        ...w.startup,computeMs:f.computeMs,exchangeMs:elapsed(now()-w.sentAt)};
      torchLast={path:w.path,code:r.ok?'OK':r.error.code,timing:timingData};
      if(r.ok)r.diagnostics={...r.diagnostics,torchWorker:timingData};
      t.finish(r);
      if(w.jobs>=TORCH_MAX_JOBS)killTorch(w);
      else idleTorch(w);
      pump();
    }else badProtocol();
  };
  cp.on('error',()=>killTorch(w,'PYTHON_UNAVAILABLE',OFFLINE));
  cp.stdin.on('error',()=>{}); // Safe after worker exit or cancellation.
  cp.stdout.on('data',chunk=>{
    if(w.state==='closing')return;
    fragment=Buffer.concat([fragment,chunk]);
    let nl;
    try{
      while(w.state!=='closing'&&(nl=fragment.indexOf(10))>=0){
        if(nl>OUTPUT_LIMIT){killTorch(w,'OUTPUT_LIMIT','PyTorch 返回结果超出限制。');return;}
        const f=JSON.parse(fragment.subarray(0,nl).toString('utf8'));
        fragment=fragment.subarray(nl+1);
        frame(f);
      }
      if(w.state!=='closing'&&fragment.length>OUTPUT_LIMIT)
        killTorch(w,'OUTPUT_LIMIT','PyTorch 返回结果超出限制。');
    }catch{badProtocol();}
  });
  cp.once('close',()=>{
    clearTimeout(w.timer);clearTimeout(w.idleTimer);
    if(torchWorker===w)torchWorker=null;
    if(w.task){
      const failure=w.failure || {code:'WORKER_EXIT',message:(w.closedFrom??w.state)==='starting'?
        'PyTorch 在加载阶段异常退出。可重试；若反复出现，请检查可选 CPU 扩展。':
        'PyTorch 进程异常退出或触及资源上限。下次计算将启动新进程。'};
      const t=w.task;active.delete(t);
      torchLast={path:w.path,code:failure.code,timing:w.failureTiming??w.startup};
      t.rejectJob(failure.code,failure.message);
    }else if(w.failure){
      torchLast={path:w.path,code:w.failure.code,timing:w.failureTiming};
    }
    pump();
  });
  w.timer=setTimeout(()=>killTorch(w,'STARTUP_TIMEOUT',
    'PyTorch CPU 运行库加载超时，计算尚未开始。可重试；若反复出现，请检查扩展安装和本机资源。'),
    limited('MB_TORCH_STARTUP_TIMEOUT_MS',TORCH_START_MS));
  configureTorchTask(w,task);
}

function launch(task) {
  const { header, payload, status, signal } = task;
  const path = pythonPath();
  if (!enabled(path)){
    task.rejectJob('PYTHON_UNAVAILABLE', OFFLINE);
    return;
  }
  const args=['-I','-B','-X','utf8',worker];
  if (status) args.push('--status');
  let cp;
  try {
    cp=spawn(path,args,{stdio:['pipe','pipe','ignore'],cwd:app,windowsHide:true,
      shell:false,env:childEnvironment()});
  } catch {
    task.rejectJob('PYTHON_UNAVAILABLE',OFFLINE);
    return;
  }
  active.add(task);
  let terminal, n = 0;
  const chunks=[];
  const timer=setTimeout(()=>task.cancel('TIMEOUT','计算超时，请简化表达式或减小矩阵后重试。'),
    limited('MB_SCIENCE_TIMEOUT_MS',status?6000:12000));
  task.cancel=(code='CANCELLED',message=STOPPED)=>{
    if (!terminal) terminal=fail(header,code,message);
    cp.kill('SIGKILL');
  };
  cp.on('error',()=>{ terminal ||= fail(header,'PYTHON_UNAVAILABLE',OFFLINE); });
  cp.stdin.on('error',()=>{}); // EPIPE is normal if Python exits before reading the request.
  cp.stdout.on('data',chunk=>{
    n += chunk.length;
    if (n>OUTPUT_LIMIT) task.cancel('OUTPUT_LIMIT','解析结果过大，请简化问题。');
    else chunks.push(chunk);
  });
  cp.once('close',(code,signalName)=>{
    clearTimeout(timer);
    active.delete(task);
    if (!terminal && (signalName || code!==0)){
      terminal=fail(header,'WORKER_EXIT','计算进程异常退出或达到资源上限。请检查环境或简化输入。');
    }
    if (!terminal) {
      try {
        terminal=responseFrom(JSON.parse(Buffer.concat(chunks).toString('utf8')),header,status);
      } catch {
        terminal=fail(header,'WORKER_PROTOCOL','计算进程没有返回有效结果，请检查 Python 依赖。');
      }
    }
    task.finish(terminal);
    pump();
  });
  cp.stdin.end(payload);
  if (signal?.aborted) task.cancel();
}

function dispatch(header,payload,status=false,signal){
  return new Promise(resolve=>{
    if (pending.length>=MAX_PENDING) {
      resolve(fail(header,'BUSY','本地计算队列已满，请稍后重算。')); return;
    }
    const task={header,payload,status,signal};
    if(signal?.aborted){resolve(fail(header,'CANCELLED',STOPPED));return;}
    const abort=()=>{
      if (active.has(task)) task.cancel();
      else if (pending.includes(task)) {
        pending.splice(pending.indexOf(task),1);
        task.rejectJob('CANCELLED',STOPPED);
      }
    };
    task.finish=result=>{
      clearTimeout(task.queueTimer);signal?.removeEventListener('abort',abort);resolve(result);
    };
    task.rejectJob=(code,message)=>task.finish(fail(header,code,message));
    signal?.addEventListener('abort',abort,{once:true});
    pending.push(task);
    if(isTorch(task))task.queueTimer=setTimeout(()=>{
      const i=pending.indexOf(task);
      if(i>=0){pending.splice(i,1);task.rejectJob('QUEUE_TIMEOUT','等待 PyTorch 计算的队列超时，请稍后重试。');}
    },TORCH_QUEUE_MS);
    pump();
  });
}

export async function runScience(request,{signal}={}) {
  const {operation,requestId,revision,precision,inputs}=request ?? {};
  const header={
    requestId:typeof requestId==='string' && requestId.length<=128 ? requestId : null,
    revision:Number.isSafeInteger(revision) && revision>=0 ? revision : null,
    operation:typeof operation==='string' && operation.length<=32 ? operation : null,
    precision:['exact','approx'].includes(precision) ? precision : null,
    engine:typeof operation==='string' && Object.hasOwn(ENGINES,operation) ? ENGINES[operation] : null,
    version:null
  };
  if (!header.requestId || header.revision===null || !header.precision || !header.engine ||
      !inputs || typeof inputs!=='object' || Array.isArray(inputs))
    return fail(header,'INVALID_REQUEST','请提供有效的操作、输入类型、精度、请求编号和文档修订号。');
  if (header.engine!=='SymPy' && precision!=='approx')
    return fail(header,'PRECISION','此操作只提供数值解，请明确选择近似模式。');
  let payload;
  try {
    payload=JSON.stringify({operation,requestId,revision,precision,inputs},(_key,value)=>{
      if (typeof value==='number' && !Number.isFinite(value)) throw new Error('nonfinite');
      return value;
    });
  } catch {
    return fail(header,'INVALID_INPUT','只接受可序列化的有限数值或受限表达式。');
  }
  if (Buffer.byteLength(payload)>INPUT_LIMIT)
    return fail(header,'INPUT_LIMIT','计算输入超过 64 KiB，请缩小矩阵或表达式。');
  return dispatch(header,payload,false,signal);
}

export async function scienceStatus() {
  const r=await dispatch({},'',true);
  if(!r.engines)return r;
  const w=torchWorker?.path===pythonPath()?torchWorker:null;
  const last=torchLast?.path===pythonPath()?torchLast:null;
  const state=!r.engines.PyTorch?'not-installed':
    w?.state==='starting'?'loading':w?.state==='closing'?'recycling':
    w?.task?'busy':w?'ready':'cold';
  return {...r,torchWorker:{state,boundMs:{queue:TORCH_QUEUE_MS,startup:TORCH_START_MS,
    compute:TORCH_RUN_MS,idle:TORCH_IDLE_MS},maxJobs:TORCH_MAX_JOBS,
    ...(last?{lastCode:last.code,lastTiming:last.timing}:{}),...(w?{generation:w.generation,jobs:w.jobs}:{})}};
}

export function stopScience(){
  for (const task of pending.splice(0)) task.rejectJob('CANCELLED',STOPPED);
  if(torchWorker)killTorch(torchWorker,'CANCELLED',STOPPED);
  for (const task of active) if(!isTorch(task))task.cancel();
}
