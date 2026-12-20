// Tests for Route B: universal .asc + .asy -> SVG renderer, .plt parser,
// controlled workspace .asc security boundaries, SSE file-watch sync (without auto-run),
// and live Windows LTspice workspace .asc simulation + dynamic probe discovery.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {checkAscSafety,parsePltProbes,renderAscSchematic,transformPoint} from '../external-assets/ltspice-schematic-svg.mjs';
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

const exe=process.env.MB_EXTERNAL_LTSPICE_EXE;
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
  // Run native LTspice on this brand-new workspace .asc!
  const started=await req('/api/external/start',{sourceId:'ltspice-workspace',params:{file:'probe-demo.asc'}});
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
