import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {copyFile,cp,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {compatible,parseArgs,pickInterpreter} from '../install-env.mjs';

const py=(minor,extra={})=>({
  implementation:'cpython', major:3, minor, machine:'AMD64', bits:64, freeThreaded:false,
  virtual:false, canCreateVenv:true, executable:'C:\\Program Files\\Python '+minor+'\\python.exe', ...extra,
});
test('installer supports pinned 3.13 and 3.12 Windows x64 standard ABI, not unrelated builds',()=>{
  for(const minor of [12,13]) assert.equal(compatible(py(minor),{windows:true}),true);
  for(const wrong of [
    py(11),py(14),py(13,{bits:32}),py(13,{machine:'ARM64'}),py(13,{freeThreaded:true}),
    py(13,{implementation:'pypy'}),py(13,{executable:null}),null
  ]) assert.equal(compatible(wrong,{windows:true}),false);
  assert.equal(compatible(py(13,{virtual:true}),{windows:true,base:true}),false);
  assert.equal(compatible(py(13,{canCreateVenv:false}),{windows:true,base:true}),false);
});
test('selection prioritizes actually probed 3.13, then 3.12 without relying on a launcher',()=>{
  const data={legacy:py(12),valid:py(13),invalid:py(13,{freeThreaded:true})};
  const p=(cmd,args)=>cmd==='py.exe'?args[0]==='-3.12'?data.legacy:null:data[cmd];
  const launcher=[{exe:'py.exe',args:['-3.13']},{exe:'py.exe',args:['-3.12']}];
  assert.deepEqual(pickInterpreter([...launcher,{exe:'valid'}],p,true),data.valid);
  assert.deepEqual(pickInterpreter([...launcher,{exe:'invalid'}],p,true),data.legacy);
  assert.deepEqual(pickInterpreter([{exe:'valid'}],p,true),data.valid);
  assert.equal(pickInterpreter([{exe:'invalid'}],p,true),null);
});
test('an explicit compatible venv can be used as an interpreter hint; PATH venvs are not auto-selected',()=>{
  const p=()=>py(13,{virtual:true});
  assert.equal(pickInterpreter([{exe:'candidate'}],p,true),null);
  assert.equal(pickInterpreter([{exe:'candidate',explicit:true}],p,true).virtual,true);
});
test('installer CLI accepts spaced paths, explicit selection wins and no unrelated global installs are attempted',()=>{
  const custom='C:\\Python versions\\3.13\\python.exe';
  assert.deepEqual(parseArgs([],{MB_INSTALL_PYTHON:'C:\\fallback.exe'}),{mode:'install',python:'C:\\fallback.exe'});
  assert.deepEqual(parseArgs(['--python',custom],{MB_INSTALL_PYTHON:'ignored'}),{mode:'install',python:custom});
  for(const a of ['check','torch','check-torch','browser-only','start-check'])
    assert.deepEqual(parseArgs(['--'+a]),{mode:a,python:null});
  assert.throws(()=>parseArgs(['--python']));
  assert.throws(()=>parseArgs(['--python',custom,'--torch']));
  assert.deepEqual(parseArgs(['--install-training','--python',custom]),{mode:'install-training',python:custom});
});

const testEnv={...process.env,MB_INSTALL_PYTHON:'',MB_DISABLE_PYTHON:'1',MB_MANAGED:'1',PORT:'0',MATHBOARD_PROFILE:'installer-regression-'+process.pid};
async function isolate(t){
  const cwd=await mkdtemp(join(tmpdir(),'mb142-install-'));
  t.after(()=>rm(cwd,{force:true,recursive:true,maxRetries:5,retryDelay:100}));
  for(const f of ['install-env.mjs','package.json','server.mjs','backup-store.mjs','science-service.mjs','local-channel.mjs','stop.mjs','external-live.mjs','external-providers.mjs','external-thermal.mjs','ltspice-workspace.mjs','updater.mjs','release-version.json'])
    await copyFile(join(import.meta.dirname,'..',f),join(cwd,f));
  await cp(join(import.meta.dirname,'..','external-assets'),join(cwd,'external-assets'),{recursive:true});
  await mkdir(join(cwd,'public'));
  // The real server now validates declared tools from this lightweight module.
  // Keep its bytes unchanged in the test's independently isolated project.
  for(const file of ['tool-manifest.js','tool-identity.js','circuit-parameters.js'])
    await copyFile(join(import.meta.dirname,'..','public',file),join(cwd,'public',file));
  await copyFile(join(import.meta.dirname,'..','public','circuit-catalog.json'),join(cwd,'public','circuit-catalog.json'));
  return cwd;
}
function badInterpreter(cwd,expect){
  assert.throws(()=>execFileSync(process.execPath,['install-env.mjs','--python','nonexistent-python.exe'],{
    cwd,env:testEnv,stdio:'pipe',timeout:15000
  }),err=>err.status===1 && expect.test(err.stderr.toString()));
}
test('missing interpreter is rejected in a fresh project with no active instance',async t=>{
  badInterpreter(await isolate(t),/absolute python\.exe/);
});
test('actual managed server in isolated folder refuses installation until stopped',async t=>{
  const cwd=await isolate(t);
  const child=spawn(process.execPath,['server.mjs'],{cwd,env:testEnv,stdio:['ignore','pipe','pipe']});
  const exit=once(child,'exit');
  const stop=()=>{if(child.exitCode===null&&child.signalCode===null) child.kill()};
  try{
    const url=await new Promise((ok,no)=>{
      const timer=setTimeout(()=>no(Error('Isolated server did not start')),10000);
      const output=createInterface({input:child.stdout});
      const reject=c=>{clearTimeout(timer);no(Error('Isolated server exited: '+c))};
      child.once('exit',reject);
      child.once('error',reject);
      output.on('line',line=>{const link=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
        if(link){clearTimeout(timer);child.removeListener('exit',reject);ok(link)}});
    });
    const token=JSON.parse(await readFile(join(cwd,'.runtime','stop.json'),'utf8')).token;
    const ping=()=>fetch(url+'local/managed',{method:'POST',headers:{'X-MB-Stop':token},signal:AbortSignal.timeout(5000)});
    assert.equal((await ping()).status,200);
    badInterpreter(cwd,/Stop this project instance/);
    assert.equal((await ping()).status,200,'installer must neither stop the server nor delete its token');
    const result=await fetch(url+'local/stop',{method:'POST',headers:{'X-MB-Stop':token},signal:AbortSignal.timeout(5000)});
    assert.equal(result.status,200);
    await exit;
    badInterpreter(cwd,/absolute python\.exe/);
  } finally{stop();await exit;}
});
