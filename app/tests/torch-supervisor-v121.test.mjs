/*
 * Failure injection ONLY in a disposable copy: real Node process supervisor and
 * real Python process/stdio, fake autograd to force timeouts, crashes and bad frames.
 * This suite is not a performance or mathematical Torch result test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {cp, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const fixture=String.raw`
import json, os, pathlib, sys, time
def emit(event, **bits):
    print(json.dumps({"event":event, **bits}), flush=True)
mode = pathlib.Path("fixture-mode").read_text().strip()
emit("boot")
if mode == "slow_boot": time.sleep(2)
if mode == "missing":
    emit("startupError", code="MISSING_DEPENDENCY")
    sys.exit(0)
if mode == "import_fail":
    emit("startupError", code="IMPORT")
    sys.exit(1)
emit("ready", version="fixture-0.0", preflightMs=0, importMs=0)
for line in sys.stdin:
    r=json.loads(line)
    behavior=r["inputs"]["source"]["value"]
    if behavior=="sleep": time.sleep(3)
    if behavior=="crash": os._exit(17)
    if behavior=="malformed":
        print("not json", flush=True)
        continue
    if behavior=="oversized":
        print("z" * 131073, flush=True)
        continue
    emit("result", computeMs=0, response={"ok": True,
        **{k:r[k] for k in ("requestId","revision","operation","precision")},
        "engine":"PyTorch", "version":"fixture-0.0", "value":[2,7],
        "type":"vector", "shape":[2,1], "orientation":"column"})
`;
const bundled=join(import.meta.dirname,'..','.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const defaultEnv=process.env.MB_PYTHON??(existsSync(bundled)?bundled:null);
const options=defaultEnv?{}:{skip:'Set MB_PYTHON to an absolute real interpreter path.'};
test('private Torch supervisor: startup, cancellation, core independence, recovery and recycling',options,async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mathboard-torch-supervisor-'));
  await cp(join(import.meta.dirname,'..','science-service.mjs'),join(dir,'science-service.mjs'));
  await cp(join(import.meta.dirname,'..','python'),join(dir,'python'),{recursive:true});
  await writeFile(join(dir,'python','torch_worker.py'),fixture);
  const {runScience,scienceStatus,stopScience}=await import(pathToFileURL(join(dir,'science-service.mjs')));
  const mode=v=>writeFile(join(dir,'fixture-mode'),v);
  let n=0;
  const req=(text,operation='gradient')=>({requestId:'fixture-'+(++n),revision:n,operation,
    precision:operation==='gradient'?'approx':'exact',inputs:{source:{type:'expression',value:text}}});
  const call=(text='ok',signal)=>runScience(req(text),{signal});
  const bad=(r,code)=>{assert.equal(r.ok,false);assert.equal(r.error.code,code,JSON.stringify(r));
    assert.ok(!Object.hasOwn(r,'value'));};
  const ok=r=>{assert.equal(r.ok,true,JSON.stringify(r));return r.diagnostics.torchWorker;};
  const env=async (key,value,fn)=>{
    const prior=process.env[key];process.env[key]=value;
    try{return await fn();}finally{
      if(prior===undefined)delete process.env[key];else process.env[key]=prior;
    }
  };
  const oldPython=process.env.MB_PYTHON;
  process.env.MB_PYTHON=defaultEnv;
  try {
    await t.test('absent and import failure are distinct, and never return gradients',async()=>{
      await mode('missing');bad(await call(),'MISSING_DEPENDENCY');
      await mode('import_fail');bad(await call(),'IMPORT');
    });
    await t.test('load timeout independent from run timeout; core survives',async()=>{
      await mode('slow_boot');
      await env('MB_TORCH_STARTUP_TIMEOUT_MS','250',async()=>{
        const g=call();
        const [x,r]=await Promise.all([runScience(req('2+3','exact')),g]);
        assert.equal(x.value,'5');
        bad(r,'STARTUP_TIMEOUT');
      });
      await mode('ok');assert.equal(ok(await call()).job,1);
    });
    await t.test('waiting cancellation removes queue request without killing active job',async()=>{
      const active=call('sleep');
      const ctrl=new AbortController();
      const waiting=call('ok',ctrl.signal);
      ctrl.abort();bad(await waiting,'CANCELLED');
      assert.equal(ok(await active).job,2);
    });
    await t.test('bounded warm job timeout discards worker; subsequent job succeeds',async()=>{
      await env('MB_SCIENCE_TIMEOUT_MS','250',async()=>bad(await call('sleep'),'TIMEOUT'));
      assert.equal(ok(await call()).job,1);
    });
    await t.test('running cancellation stops worker and prevents stale value',async()=>{
      const c=new AbortController();
      const p=call('sleep',c.signal);
      c.abort();bad(await p,'CANCELLED');
      assert.equal(ok(await call()).job,1);
    });
    await t.test('crash, malformed line and overlong line all recycle',async()=>{
      for(const [input,error] of [['crash','WORKER_EXIT'],['malformed','WORKER_PROTOCOL'],
          ['oversized','OUTPUT_LIMIT']]){
        bad(await call(input),error);
        assert.equal(ok(await call()).job,1);
      }
    });
    await t.test('24 jobs per generation then reload; shutdown cancels both active and queued',async()=>{
      let x;
      for(let i=2;i<=24;i++){x=ok(await call());assert.equal(x.job,i);}
      const first=ok(await call());
      assert.ok(first.generation>x.generation);
      const p=call('sleep'),q=call();
      stopScience();
      bad(await p,'CANCELLED');bad(await q,'CANCELLED');
      assert.equal(ok(await call()).job,1);
    });
    await t.test('queue has a hard cap; shutdown resolves every waiting request',async()=>{
      const inflight=call('sleep');
      const waiters=Array.from({length:17},()=>call());
      stopScience();
      bad(await inflight,'CANCELLED');
      const results=await Promise.all(waiters);
      for(const r of results.slice(0,16))bad(r,'CANCELLED');
      bad(results[16],'BUSY');
      assert.equal(ok(await call()).job,1);
    });
    await t.test('cancelled before load detaches preview but next current request reuses preload',async()=>{
      const current=ok(await call());
      stopScience();await mode('slow_boot');
      const ctrl=new AbortController();
      const first=call('ok',ctrl.signal);
      await delay(50);
      ctrl.abort();bad(await first,'CANCELLED');
      const next=ok(await call());
      assert.equal(next.generation,current.generation+1);
      assert.equal(next.job,1);
      assert.ok(next.readyMs>1000);
      const state=await scienceStatus();
      if(state.engines?.PyTorch)assert.equal(state.torchWorker.state,'ready');
    });
  }finally {
    stopScience();
    if (oldPython===undefined) delete process.env.MB_PYTHON;
    else process.env.MB_PYTHON=oldPython;
    // Leave Windows time to close script handles before removing test copy.
    await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
