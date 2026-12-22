// Tests for Route B: universal .asc + .asy -> SVG renderer, .plt parser,
// controlled workspace .asc security boundaries, SSE file-watch sync (without auto-run),
// and live Windows LTspice workspace .asc simulation + dynamic probe discovery.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm,writeFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {checkAscSafety,parsePltProbes,renderAscSchematic,transformPoint} from '../external-assets/ltspice-schematic-svg.mjs';
import {parseLtspiceGenericBatch,parseLtspiceGenericLog} from '../external-assets/ltspice-ascii.mjs';
import {templateByCircuitId} from '../external-assets/ltspice-templates.mjs';
import {createLtspiceWorkspace} from '../ltspice-workspace.mjs';

test('universal .asc/.asy -> SVG renderer transforms all orientations, wires, nets, parts and parses .plt probes',()=>{
 assert.deepEqual(transformPoint(16,96,'R0'),[16,96]);
 assert.deepEqual(transformPoint(16,96,'R90'),[-96,16]);
 assert.deepEqual(transformPoint(16,96,'R180'),[-16,-96]);
 assert.deepEqual(transformPoint(16,96,'R270'),[96,-16]);
 assert.deepEqual(transformPoint(16,96,'M0'),[-16,96]);
 assert.deepEqual(parsePltProbes('traces: 2 {0,0,"V(out)"} {0,0,"I(R1)"}'),['V(out)','I(R1)']);
 const sample=`Version 4
SHEET 1 800 500
WIRE 128 96 128 160
WIRE 128 240 128 320
WIRE 128 96 240 96
WIRE 320 96 448 96
WIRE 448 96 448 176
WIRE 448 240 448 320
FLAG 128 96 in
FLAG 128 320 0
FLAG 448 96 out
FLAG 448 320 0
SYMBOL voltage 128 144 R0
SYMATTR InstName V1
SYMATTR Value 5
SYMBOL res 224 112 R270
SYMATTR InstName R1
SYMATTR Value 10k
SYMBOL cap 432 176 R0
SYMATTR InstName C1
SYMATTR Value 100n
TEXT 32 368 Left 2 !.tran 0 5m 0 10u
TEXT 32 400 Left 2 !.save V(in) V(out) I(R1)
`;
 const res=renderAscSchematic(sample,{title:'unit-rc'});
 assert.deepEqual(res.nets,['in','out']);
 assert.deepEqual(res.parts.map(p=>p.id),['V1','R1','C1']);
 assert.deepEqual(res.defaultProbes,['V(in)','V(out)','I(R1)']);
 assert.equal(res.analysisHint,'transient');
 assert.ok(res.svg.includes('data-probe="V(out)"'));
 assert.ok(res.svg.includes('data-part="R1"'));
 assert.ok(res.svg.includes('data-probe-current="I(R1)"'));
});

test('controlled workspace blocks path traversal and dangerous SPICE directives in .asc',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cog-ws-sec-'));
 try{
  const ws=createLtspiceWorkspace(dir);
  const created=await ws.createFile('safe-rc','rc');
  assert.equal(created.file,'safe-rc.asc');
  assert.ok(created.schematic.svg.includes('<svg'));
  await assert.rejects(()=>ws.createFile('../escape','rc'),e=>e.code==='INVALID_ASC_FILE');
  await assert.rejects(()=>ws.createFile('sub/dir','rc'),e=>e.code==='INVALID_ASC_FILE');
  assert.throws(()=>checkAscSafety('Version 4\nTEXT 0 0 Left 2 !.shell calc.exe\n'),e=>e.code==='LTSPICE_UNSAFE_ASC');
  assert.throws(()=>checkAscSafety('Version 4\nTEXT 0 0 Left 2 !.include C:\\Windows\\win.ini\n'),e=>e.code==='LTSPICE_UNSAFE_ASC');
  assert.throws(()=>checkAscSafety('Version 4\nTEXT 0 0 Left 2 !.wave out.wav 16 44100 V(out)\n'),e=>e.code==='LTSPICE_UNSAFE_ASC');
  for(const cmd of ['shell','exec','inc','include','lib','wave','write','savebias','loadbias','hdl','osdi']){
   const asc='Version 4\nTEXT 0 0 Left 2 !.tran 1m\\n.'+cmd.toUpperCase()+' forbidden\n';
   assert.throws(()=>checkAscSafety(asc),{code:'LTSPICE_UNSAFE_ASC'});
  }
  // Write unsafe .asc directly to disk to verify readWorkspaceSchematic rejects it
  await writeFile(join(dir,'bad.asc'),'Version 4\nTEXT 0 0 Left 2 !.exec notepad.exe\n');
  assert.throws(()=>ws.readWorkspaceSchematic('bad.asc'),e=>e.code==='LTSPICE_UNSAFE_ASC');
  // Forking a built-in case produces an independent editable .asc in workspace
  const forked=await ws.forkBuiltin('plc-do',{r:600,l:0.5,flyback:0},'plc-do-test');
  assert.equal(forked.file,'plc-do-test.asc');
  assert.ok(forked.schematic.nets.includes('vd'));
  assert.match(await readFile(join(dir,'plc-do-test.asc'),'utf8'),/I=0\.000000e\+0\*max/);
 }finally{
  await rm(dir,{recursive:true,force:true});
 }
});

test('workspace rejects a link resolving outside its root',async t=>{
 const outside=await mkdtemp(join(tmpdir(),'lt-outside-'));
 const dir=await mkdtemp(join(tmpdir(),'lt-controlled-'));
 try{
  const target=join(outside,'external.asc'),link=join(dir,'escape.asc');
  await writeFile(target,'Version 4\n');
  try{await symlink(target,link,'file')}
  catch(e){
   if(process.platform!=='win32'||e.code!=='EPERM')throw e;
   t.diagnostic('File symlink privilege unavailable. Testing Windows directory junction escape.');
   await symlink(outside,link,'junction');
  }
  assert.throws(()=>createLtspiceWorkspace(dir).readWorkspaceSchematic('escape.asc'),{code:'ASC_ESCAPE'});
 }finally{
  await rm(dir,{recursive:true,force:true});
  await rm(outside,{recursive:true,force:true});
 }
});

test('disabled RC and RLC providers never emit fallback samples',async()=>{
 const old=process.env.MB_EXTERNAL_LTSPICE_ENABLE;
 try{
  process.env.MB_EXTERNAL_LTSPICE_ENABLE='0';
  const {externalSources}=await import('../external-providers.mjs?disabled');
  assert.equal(externalSources['rc-live'],undefined);
  assert.equal(externalSources['rlc-live'],undefined);
  for(const id of ['ltspice-rc','ltspice-rlc-step','ltspice-dual-rc']){
   const provider=externalSources[id];
   assert.equal(provider.meta.available,false);
   await assert.rejects(provider.run({emit:()=>assert.fail('unexpected sample')}),{code:'LTSPICE_NOT_AVAILABLE'});
  }
  const {tools}=await import('../public/rc-tool.js');
  assert.throws(()=>tools.rc.compute({...tools.rc.defaults(),ltspice:true}),/暂无已核验/);
  const {ltState}=await import('../public/lt-circuit-state.js');
  for(const circuitId of ['06','11']){
   const state=ltState({circuitId,time:0,ltspice:true});
   assert.equal(state.status,'missing');
   assert.equal(state.voltage,null);
   assert.equal(state.series,null);
  }
 }finally{
  if(old===undefined)delete process.env.MB_EXTERNAL_LTSPICE_ENABLE;
  else process.env.MB_EXTERNAL_LTSPICE_ENABLE=old;
 }
});

test('F08 only requires threshold measurement when the ASC actually requests it',()=>{
 const tpl=templateByCircuitId('f08');
 const below=tpl.build({uinf:0});
 assert.doesNotMatch(String(below.source.text),/\.meas tran t_th/i);
 assert.deepEqual(Object.keys(below.measurements),['u_1tau']);
 assert.equal(tpl.build().measurements.t_th.unit,'s');
});

test('workspace LOG respects deck names, explicit units and missing measurements',()=>{
 const deck='.meas tran Peak MAX V(out)\n.measure tran Delay TRIG AT=0 TARG V(out)=1\n.meas tran ratio PARAM x/y\n.meas tran missing FIND V(in) AT=1';
 const log='LTspice 26.1.1 for Windows\npeak: MAX(V(out))=2.5 mV FROM 0 TO 1\ndelay=1e-4 FROM 0 TO 0.0001\nratio: V(out)/V(in)=0.42 at 1\nother: V(out)=4\nmissing: FAIL';
 const r=parseLtspiceGenericLog(log,deck);
 assert.deepEqual(r.meas.map(m=>[m.id,m.expression,m.value,m.unit]),[
  ['Peak','MAX(V(out))',2.5,'mV'],['Delay','',.0001,''],['ratio','V(out)/V(in)',.42,'']]);
 assert.ok(r.meas.every(m=>m.source==='ltspice-log'));
 assert.deepEqual(r.missingMeasurements,['missing']);
 assert.throws(()=>parseLtspiceGenericLog(log+'\nPeak=7',deck),{code:'LTSPICE_LOG_MEAS'});
});

test('12.asc first two native ASCII rows preserve Hz, signed complex current and magnitude',()=>{
 const raw='Plotname: AC Analysis\nFlags: complex forward linear\nNo. Variables: 2\nNo. Points: 2\nVariables:\n0 frequency frequency\n1 I(Vtest) device_current\nValues:\n0 7990000,0 -6.458632332935458e-06,-1.205013552985106e-03\n1 7990005,0 -6.465098229732604e-06,-1.205215064862909e-03';
 const {channels,points,result}=parseLtspiceGenericBatch(raw);
 assert.deepEqual(result.axis,{kind:'frequency',unit:'Hz'});
 assert.equal(channels[0].unit,'A');
 assert.deepEqual(points.map(p=>p.t),[7990000,7990005]);
 const z=points[0].complex.i_vtest;
 assert.deepEqual(z,[-6.458632332935458e-06,-1.205013552985106e-03]);
 assert.equal(points[0].values.i_vtest,Math.hypot(...z));
 for(const bad of ['complex real','stepped complex','real'])assert.throws(()=>parseLtspiceGenericBatch(raw.replace('complex',bad)));
 for(const bad of [raw.replace('7990000,0','7990000,1'),raw.replace('frequency frequency','frequency time'),raw.replace('7990005','7990000'),raw.replace('Points: 2','Points: 3')])
  assert.throws(()=>parseLtspiceGenericBatch(bad));
});

const exe=process.env.MB_EXTERNAL_LTSPICE_EXE;
test('RC and RLC reject damaged ASC hashes without emitting fallback data',{skip:process.platform!=='win32'||!exe||!existsSync(exe)},async()=>{
 const prior=process.env.MB_EXTERNAL_LTSPICE_ENABLE;
 try{
  process.env.MB_EXTERNAL_LTSPICE_ENABLE='1';
  const {externalSources}=await import('../external-providers.mjs?integrity');
  for(const id of ['ltspice-rc','ltspice-rlc-step','ltspice-dual-rc']){
   const provider=externalSources[id],prepared=provider.prepare({});
   prepared.source.sha256='0'.repeat(64);
   let emitted=0;
   await assert.rejects(provider.run({prepared,emit(){emitted++}}),{code:'LTSPICE_TEMPLATE'});
   assert.equal(emitted,0);
  }
 }finally{
  if(prior===undefined)delete process.env.MB_EXTERNAL_LTSPICE_ENABLE;
  else process.env.MB_EXTERNAL_LTSPICE_ENABLE=prior;
 }
});

test('isolated HTTP controlled .asc workspace: create, live SVG, SSE file-change without auto-run, and native LTspice dynamic probes',{skip:process.platform!=='win32'||!exe||!existsSync(exe)},async()=>{
 const wsDir=await mkdtemp(join(tmpdir(),'cog-ws-http-'));
 const child=spawn(process.execPath,['server.mjs'],{
  cwd:new URL('../',import.meta.url),
  env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',
   MB_EXTERNAL_LTSPICE_ENABLE:'1',MB_EXTERNAL_LTSPICE_EXE:exe,MB_CIRCUITS_DIR:wsDir,
   MATHBOARD_PROFILE:'ws-http-'+randomUUID()},
  stdio:['ignore','pipe','ignore']
 });
 try{
  const origin=await new Promise((ok,fail)=>{
   const t=setTimeout(()=>fail(Error('server start timeout')),18000);
   child.once('exit',c=>{clearTimeout(t);fail(Error('server exit '+c))});
   let s='';child.stdout.on('data',b=>{s+=b;const m=s.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(t);ok(new URL(m[0]).origin)}});
  });
  const cookie=(await fetch(origin+'/')).headers.getSetCookie()[0].split(';')[0];
  const req=async(path,body)=>{
   const headers={'X-MathBoard-Client':'1','Sec-Fetch-Site':'same-origin',cookie};
   if(body)Object.assign(headers,{origin,'Content-Type':'application/json'});
   const res=await fetch(origin+path,body?{method:'POST',headers,body:JSON.stringify(body)}:{headers});
   return {status:res.status,value:await res.json()};
  };
  const created=await req('/api/circuits/create',{name:'probe-demo',template:'rc'});
  assert.equal(created.status,200);assert.equal(created.value.file,'probe-demo.asc');
  assert.ok(created.value.schematic.svg.includes('data-probe="V(out)"'));
  await writeFile(join(wsDir,'probe-demo.asc'),(await readFile(join(wsDir,'probe-demo.asc'),'utf8'))+
   'TEXT 32 432 Left 2 !.meas tran Peak MAX V(out)\r\n');
  async function runNative(file){
   const started=await req('/api/external/start',{sourceId:'ltspice-workspace',params:{file}});
   assert.equal(started.status,200,JSON.stringify(started.value));
   let rows=[],final=null;
   for(let k=0;k<120;k++){
    const poll=await req('/api/external/job?jobId='+started.value.jobId+'&after='+rows.length);
    assert.equal(poll.status,200);
    rows.push(...poll.value.samples);
    if(poll.value.status==='completed'&&!poll.value.hasMore){final=poll.value;break;}
    if(poll.value.status==='failed')throw Error(poll.value.error);
    await sleep(150);
   }
   assert.ok(final?.result?.complete);
   assert.equal(rows.length,final.result.pointCount);
   return {rows,final};
  }
  const {final}=await runNative('probe-demo.asc');
  assert.equal(final.result.meas[0].id,'Peak');
  assert.equal(final.result.meas[0].source,'ltspice-log');
  assert.equal(final.result.meas[0].unit,'');
  await writeFile(join(wsDir,'12.asc'),templateByCircuitId('12').build().source.text);
  const ac=await runNative('12.asc');
  assert.deepEqual(ac.final.result.axis,{kind:'frequency',unit:'Hz'});
  assert.deepEqual([ac.rows.length,ac.rows[0].t,ac.rows.at(-1).t],[4001,7990000,8010000]);
  assert.equal(ac.rows[0].complex.i_vtest.length,2);
  assert.equal(ac.rows[0].values.i_vtest,Math.hypot(...ac.rows[0].complex.i_vtest));
  assert.ok(final.channels.some(c=>c.spice?.toLowerCase()==='v(out)'&&c.unit==='V'));
  assert.ok(final.channels.some(c=>c.spice?.toLowerCase()==='i(r1)'&&c.unit==='A'));
  assert.equal(final.result.effectiveParams.file,'probe-demo.asc');
  // Verify SSE notifies when .asc is saved externally (simulating Ctrl+S in LTspice)
  const sseCtrl=new AbortController();
  const sseRes=await fetch(origin+'/api/circuits/events?file=probe-demo.asc',{
   headers:{'Sec-Fetch-Site':'same-origin',cookie},signal:sseCtrl.signal
  });
  assert.equal(sseRes.status,200);
  const reader=sseRes.body.getReader();
  const decoder=new TextDecoder();
  let buf='',changedData=null;
  const readLoop=(async()=>{
   try{
    while(true){
     const {done,value}=await reader.read();
     if(done)break;
     buf+=decoder.decode(value,{stream:true});
     if(buf.includes('event: changed')){
      const m=/event: changed\ndata: ([^\n]+)/.exec(buf);
      if(m){changedData=JSON.parse(m[1]);sseCtrl.abort();break;}
     }
    }
   }catch{}
  })();
  await sleep(300);
  const oldAsc=await readFile(join(wsDir,'probe-demo.asc'),'utf8');
  await writeFile(join(wsDir,'probe-demo.asc'),oldAsc.replace('SYMATTR Value 10k','SYMATTR Value 22k'));
  await Promise.race([readLoop,sleep(4000)]);
  sseCtrl.abort();
  assert.ok(changedData,'SSE should emit changed event after .asc edit');
  assert.notEqual(changedData.sha256,created.value.schematic.sha256);
  assert.ok(changedData.svg.includes('22k'));
  // Reject traversal over HTTP
  const bad=await req('/api/circuits/schematic?file=../server.mjs');
  assert.equal(bad.status,400);
 }finally{
  if(child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}
  await rm(wsDir,{recursive:true,force:true});
 }
});
