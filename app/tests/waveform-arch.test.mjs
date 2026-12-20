import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {File} from 'node:buffer';
import {tools,waveformUI,importWaveformCSV,importWaveformFile,WAVEFORM_LIMITS} from '../public/waveform-tool.js';
import {createExternalService,makeAdapterReply,makeAdapterFailure,externalProtocolVersion} from '../external-service.mjs';

const fixture=await readFile(new URL('./fixtures/synthetic-rc-trace.csv',import.meta.url));
const e=(code,f)=>assert.throws(f,{code});
const wf=tools.waveform;
const header='time_s,B_V\n';
test('V09/CSV exact fixture: 5 typed frozen points, distinct source, seconds origin and milliseconds display',async()=>{
 const patch=await importWaveformFile(new File([fixture],'user-renamed.csv'));
 const {snapshot:s}=patch;
 assert.equal(s.source.name,'user-renamed.csv');
 assert.equal(s.source.kind,'synthetic');
 assert.equal(s.source.runId,'synthetic-rc-trace-1');
 assert.equal(s.source.sha256,'7fe9c67fa4e805a1659688fa5107ee4451db5329b19247f25455995db52a789b');
 assert.equal(s.channel,'B');assert.equal(s.samples.length,5);assert.equal(s.timeUnit,'s');assert.equal(s.valueUnit,'V');
 assert.equal(s.samples[0][0],0);assert.equal(s.samples[4][0],.002);
 assert.ok(Math.abs(s.samples[2][1]-.19245008972987523)<1e-12);
 assert.ok(Math.abs(s.samples[2][0]*1000-.5493061443340549)<1e-12);
 assert.equal(patch.displayTimeUnit,'ms');
 assert.deepEqual(wf.ports(patch),{inputs:[],outputs:[{id:'series',type:'series',label:'采样 · 冻结',unit:'V',timeUnit:'s',readOnly:true}]});
 assert.equal(wf.compute(patch).provenance,'snapshot');
 const roundTrip=JSON.parse(JSON.stringify(patch));
 wf.validate(roundTrip);assert.deepEqual(wf.compute(roundTrip),wf.compute(patch));
 const read=wf.compute(patch);read.value.samples[0][1]=123;assert.equal(s.samples[0][1],0);
 assert.match(waveformUI.html(patch),/合成样例（非实测）/);
 assert.match(waveformUI.html(patch),/0 至 2 ms/);
 assert.match(waveformUI.inspector(patch),/0\.549306.*0\.19245/);
 assert.match(waveformUI.html({...patch,displayTimeUnit:'s'}),/0 至 0\.002 s/);
 assert.equal(wf.ports({...patch,displayTimeUnit:'s'}).outputs[0].timeUnit,'s');
 assert.deepEqual(wf.compute({...patch,displayTimeUnit:'s'}),wf.compute(patch));
 const sameName=await importWaveformFile(new File([header+'0,0\n1,2\n'],'trace.csv'));
 assert.equal(sameName.snapshot.source.kind,'imported','filename alone must not label a trace synthetic or measured');
});
test('V09/CSV real data shape with quotes/BOM, value units other than V, negative pretrigger',()=>{
 const p=importWaveformCSV('\uFEFF"time [us]","ADC1 (mV)"\r\n"-1.25E+2","2.3"\r\n".5","-4.7"\r\n');
 assert.deepEqual(p.snapshot.samples,[[-125,2.3],[.5,-4.7]]);
 assert.equal(p.snapshot.channel,'ADC1');assert.equal(p.snapshot.valueUnit,'mV');
 assert.equal(p.displayTimeUnit,'us');assert.equal(p.snapshot.source.kind,'imported');
 const labeled=importWaveformCSV(header+'0,0\n',{kind:'measurement'});
 assert.match(wf.render(labeled),/未经核验/);
 assert.match(wf.render(importWaveformCSV(header+'0,0\n')),/data-waveform-chart/);
});
test('V09/CSV nonfinite/missing units/order/oversize and invalid-cell rejects',async()=>{
 for(const line of ['0,NaN','0,Infinity','0,1e309','0,1e-999','0,','0,1000000000001','0,=2+5','0,0x10'])
  e('BAD_NUMBER',()=>importWaveformCSV(header+line));
 e('MISSING_UNIT',()=>importWaveformCSV('time,B_V\n0,1'));
 e('MISSING_UNIT',()=>importWaveformCSV('time_s,B\n0,1'));
 e('BAD_UNITS',()=>importWaveformCSV('time_km,B_V\n0,1'));
 e('BAD_UNITS',()=>importWaveformCSV('time_s,B_inch\n0,1'));
 e('TIME_ORDER',()=>importWaveformCSV(header+'1,3\n0,4'));
 e('TIME_ORDER',()=>importWaveformCSV(header+'1,3\n1,4'));
 e('BAD_COLUMNS',()=>importWaveformCSV(header+'0,1,2'));
 e('BAD_CSV',()=>importWaveformCSV(header+'0,"1'));
 e('POINT_LIMIT',()=>importWaveformCSV(header+Array.from({length:WAVEFORM_LIMITS.points+1},(_,i)=>i+',0').join('\n')));
 e('BYTE_LIMIT',()=>importWaveformCSV('a'.repeat(WAVEFORM_LIMITS.bytes+1)));
 await assert.rejects(importWaveformFile(new File([new Uint8Array(WAVEFORM_LIMITS.bytes+1)],'a.csv')),{code:'BYTE_LIMIT'});
 await assert.rejects(importWaveformFile(new File([new Uint8Array([255])],'a.csv')),{code:'BAD_CSV'});
 const patch=importWaveformCSV(header+'0,1');
 e('BAD_SNAPSHOT',()=>wf.validate({...patch,snapshot:{...patch.snapshot,script:'untrusted'}}));
 e('BAD_SOURCE',()=>wf.validate({...patch,snapshot:{...patch.snapshot,source:{...patch.snapshot.source,name:'../tmp/unsafe'}}}));
 e('BAD_UNITS',()=>wf.validate({...patch,displayTimeUnit:['ms']}));
});

const DOC={docId:'new-board',revision:7}, TARGET='scope-output';
const req=(input,scope=DOC,adapterId='mock')=>({...scope,targetId:TARGET,adapterId,input});
const state=(svc,scope=DOC)=>svc.state({docId:scope.docId,targetId:TARGET});
const tick=()=>new Promise(ok=>setImmediate(ok));
function delayMock({timeoutMs=1800,maxRunning=4}={}){
 const jobs=new Map(),notices=[];
 const adapter={
  id:'mock',protocolVersion:externalProtocolVersion,
  validateInput:x=>typeof x.gain==='number'&&x.gain>=0&&Object.keys(x).every(k=>['gain','note'].includes(k)),
  validateResult:o=>o&&typeof o.sample==='number'&&Object.keys(o).length===1,
  run(request,{signal}){
   return new Promise((done,bad)=>{
    jobs.set(request.requestId,{request,done,bad,signal});
    // Deliberately non-cooperative: replies can arrive after abort.
    signal.addEventListener('abort',()=>notices.push([request.requestId,signal.reason]),{once:true});
   });
  }
 };
 const svc=createExternalService({adapters:[adapter],timeoutMs,maxRunning});svc.activateDocument(DOC);
 const success=(job,value,extra={})=>{const p=jobs.get(job.request.requestId);p?.done({...makeAdapterReply(p.request,{sample:value}),...extra})};
 return {svc,jobs,notices,success};
}
for(const oldFirst of [true,false])test('V09/service latest submission wins even if superseded response is '+(oldFirst?'first':'last'),async()=>{
 const {svc,success,jobs,notices}=delayMock();
 try{
  const initial=svc.submit(req({gain:0}));await tick();success(initial,11);
  assert.equal((await initial.result).snapshot.result.sample,11);
  const a=svc.submit(req({gain:1}));await tick();
  const b=svc.submit(req({gain:2}));await tick();
  assert.notEqual(a.request.requestId,b.request.requestId);
  assert.notEqual(a.request.inputDigest,b.request.inputDigest);
  assert.equal(jobs.get(a.request.requestId).signal.aborted,true);
  assert.deepEqual(notices.at(-1),[a.request.requestId,'SUPERSEDED']);
  assert.equal((await a.result).status,'superseded');
  assert.equal(state(svc).lastSnapshot.result.sample,11);
  if(oldFirst){
   success(a,101);await tick();
   assert.equal(state(svc).status,'pending');
   assert.equal(state(svc).lastSnapshot.result.sample,11);
   success(b,102);assert.equal((await b.result).snapshot.result.sample,102);
  }else{
   success(b,102);assert.equal((await b.result).snapshot.result.sample,102);
   success(a,101);await tick();
  }
  assert.equal(state(svc).lastSnapshot.result.sample,102);
  assert.equal(state(svc).lastSnapshot.inputDigest,b.request.inputDigest);
  assert.equal(state(svc).matchesCurrentRevision,true);
  const copy=state(svc);copy.lastSnapshot.result.sample=99;
  assert.equal(state(svc).lastSnapshot.result.sample,102,'caller cannot mutate saved history');
 }finally{svc.dispose()}
});
test('V09/service stale document and revision, even when returning to identical doc/version',async()=>{
 const {svc,success}=delayMock();
 try{
  const init=svc.submit(req({gain:0}));await tick();success(init,15);await init.result;
  const a=svc.submit(req({gain:1}));await tick();
  svc.activateDocument({docId:'other-board',revision:7});
  assert.equal((await a.result).error.code,'SCOPE_CHANGED');
  assert.equal(state(svc).matchesCurrentRevision,false);
  assert.equal(state(svc,{docId:'other-board'}).lastSnapshot,null);
  e('SCOPE_CHANGED',()=>svc.submit(req({gain:8})));
  svc.activateDocument(DOC);
  const b=svc.submit(req({gain:2}));await tick();success(b,16);await b.result;
  success(a,999);await tick();
  assert.equal(state(svc).lastSnapshot.result.sample,16);
  const c=svc.submit(req({gain:3}));await tick();
  svc.activateDocument({...DOC,revision:8});success(c,999);await tick();
  assert.equal((await c.result).status,'stale');
  assert.equal(state(svc).lastSnapshot.revision,7);
  assert.equal(state(svc).matchesCurrentRevision,false);
 }finally{svc.dispose()}
});
test('V09/service timeout, cancel, declared failure and rejected adapter all keep last snapshot',async()=>{
 const {svc,success,jobs,notices}=delayMock({timeoutMs:50});
 try{
  const init=svc.submit(req({gain:0}));await tick();success(init,42);await init.result;
  const to=svc.submit(req({gain:1}));await tick();
  assert.equal((await to.result).error.code,'TIMEOUT');
  assert.deepEqual(notices.at(-1),[to.request.requestId,'TIMEOUT']);
  success(to,88);await tick();assert.equal(state(svc).lastSnapshot.result.sample,42);
  const ca=svc.submit(req({gain:2}));await tick();
  assert.equal(svc.cancel(ca.request.requestId),true);assert.equal(svc.cancel(ca.request.requestId),false);
  assert.equal((await ca.result).status,'cancelled');
  success(ca,98);await tick();assert.equal(state(svc).lastSnapshot.result.sample,42);
  const ba=svc.submit(req({gain:3}));await tick();
  const failed=jobs.get(ba.request.requestId);
  failed.done(makeAdapterFailure(failed.request,'MOCK_OFFLINE'));
  assert.equal((await ba.result).error.code,'MOCK_OFFLINE');
  assert.equal(state(svc).lastSnapshot.result.sample,42);
  const thrown=svc.submit(req({gain:4}));await tick();
  jobs.get(thrown.request.requestId).bad(Error('a fake error, never expose'));
  assert.equal((await thrown.result).error.code,'ADAPTER_FAILURE');
  assert.equal(state(svc).lastSnapshot.result.sample,42);
 }finally{svc.dispose()}
});
test('V09/service checks all echoed headers, result validation, canonical input digest and registered adapter boundary',async()=>{
 const {svc,success}=delayMock();
 try{
  const before=svc.submit(req({gain:9,note:'stable'}));await tick();success(before,1);await before.result;
  const first=before.request.inputDigest;
  for(const field of ['protocolVersion','requestId','docId','revision','targetId','adapterId','inputDigest','ok']){
   const x=svc.submit(req({note:'stable',gain:9}));await tick();
   assert.equal(x.request.inputDigest,first);
   success(x,500,{[field]:'spoofed'});
   assert.equal((await x.result).error.code,'BAD_REPLY',field);
   assert.equal(state(svc).lastSnapshot.result.sample,1);
  }
  const x=svc.submit(req({gain:5}));await tick();success(x,'not typed');
  assert.equal((await x.result).error.code,'BAD_REPLY');
  e('ADAPTER_NOT_AVAILABLE',()=>svc.submit(req({gain:0},DOC,'not-installed')));
  e('BAD_ENVELOPE',()=>svc.submit({...req({gain:0}),command:'never'}));
  e('BAD_INPUT',()=>svc.submit(req({gain:0,path:'never'})));
  e('BAD_VALUE',()=>svc.submit(req({gain:Infinity})));
  e('VALUE_LIMIT',()=>svc.submit(req({gain:0,note:'a'.repeat(17000)})));
  e('BAD_VALUE',()=>svc.submit(req(JSON.parse('{"gain":0,"__proto__":0}'))));
  e('BAD_SCOPE',()=>svc.activateDocument({docId:'../out',revision:7}));
  const planted={...req({gain:0})};Object.defineProperty(planted,'input',{get(){assert.fail('getter executed')}});
  e('BAD_ENVELOPE',()=>svc.submit(planted));
 }finally{svc.dispose()}
});
test('V09/service cancelled non-cooperative work cannot preempt bounded concurrency',async()=>{
 const {svc,success}=delayMock({maxRunning:1});
 try{
  const x=svc.submit(req({gain:0}));await tick();svc.cancel(x.request.requestId);await x.result;
  e('BUSY',()=>svc.submit(req({gain:2})));
  success(x,0);await tick();
  const y=svc.submit(req({gain:9}));await tick();success(y,9);
  assert.equal((await y.result).snapshot.result.sample,9);
  const z=svc.submit(req({gain:3}));await tick();success(z,3);assert.equal((await z.result).snapshot.result.sample,3);
  svc.dispose();e('DISPOSED',()=>svc.submit(req({gain:4})));
 }finally{svc.dispose()}
});

test('V09/scene graph: same-board RC and expression plot retain independent waveform snapshot as RC changes',async()=>{
 const {empty,node,validate}=await import('../public/core.js');
 const {evaluateScene,portSchema,checkDataCompatibility}=await import('../public/compute.js');
 const {ensureTools}=await import('../public/tool-catalog.js');
 await ensureTools(['waveform','rc','functionPlot']);
 const s=empty('RC 预测与导入快照的对照');
 const rc=node('rc',0,0,{time:Math.log(3)/2});
 const fn=node('functionPlot',32,500,{expr:'sin(x)'});
 const wave=node('waveform',780,0,await importWaveformFile(new File([fixture],'trace.csv')));
 s.nodes.push(rc,wave,fn);validate(s);
 const before=evaluateScene(s);
 assert.ok(Math.abs(before.values[rc.id][1]-.19245008972987523)<1e-9);
 assert.equal(before.results[wave.id].type,'series');
 assert.equal(before.results[wave.id].readOnly,true);
 assert.ok(before.curves[fn.id].length,'classic expression plot exists independently');
 const port=portSchema(wave,s).outputs[0];
 assert.deepEqual([port.id,port.unit,port.timeUnit],['series','V','s']);
 checkDataCompatibility(port,{accepts:['series'],unit:'V',timeUnit:'s'});
 assert.throws(()=>checkDataCompatibility(port,{accepts:['series'],unit:'mV',timeUnit:'s'}),/单位/);
 assert.throws(()=>checkDataCompatibility(port,{accepts:['series'],unit:'V',timeUnit:'ms'}),/单位/);
 assert.throws(()=>checkDataCompatibility(port,{accepts:['matrix']}),/类型/);
 const reopen=JSON.parse(JSON.stringify(s));validate(reopen);
 reopen.revision++;reopen.nodes[0].initial[0]=0.5;validate(reopen);
 const after=evaluateScene(reopen);
 assert.notDeepEqual(after.values[rc.id],before.values[rc.id]);
 assert.deepEqual(after.values[wave.id],before.values[wave.id]);
 const meaning=curves=>curves.map(({source,sample,tex})=>({source,sample,tex}));
 assert.deepEqual(meaning(after.curves[fn.id]),meaning(before.curves[fn.id]));
});
