import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync as read} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createExternalRuntime} from '../external-live.mjs';
import {externalSources} from '../external-providers.mjs';
import {ltspiceCircuitTemplates} from '../external-assets/ltspice-templates.mjs';
import {parseLtspiceBatch,parseLtspiceLog} from '../external-assets/ltspice-ascii.mjs';

const H='a'.repeat(64);
const id='ltspice-fixture';
const channel={id:'a',label:'A',unit:'V'};
const fake=(analysis='transient',defect=null)=>({
 meta:{id,title:'模拟传输（不是 LTspice 执行）',kind:'circuit',engine:'LTspice test double',channels:[channel],
  updateMode:'after-complete',axis:analysis==='ac'?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:'s'}},
 async run({emit}){
  for(let i=0;i<600;i++)emit({t:i,values:{a:5},...(analysis==='ac'?{complex:{a:[3,defect==='phase'?2:4]}}:{})});
  return {complete:true,sourceId:id,pointCount:defect==='count'?599:600,sourceCount:1107,start:0,end:defect==='end'?598:599,
   analysis,axis:this?.meta?.axis??(analysis==='ac'?{kind:'frequency',unit:'Hz'}:{kind:'time',unit:'s'}),rawHash:H};
 }
});

test('all 27 declared local native cases exist (16 classic/PLC + 8 F01-F08 + 3 external), and disabled host never runs an alternate electrical solver',()=>{
 assert.equal(Object.keys(externalSources).length,27);
 assert.ok(!('rc-live' in externalSources)&&!('rlc-live' in externalSources)&&!('constructor' in externalSources));
 for(const p of Object.values(externalSources)){
  assert.equal(p.meta.updateMode,'after-complete');assert.match(p.meta.engine,/LTspice/);
  assert.ok(p.meta.available||p.meta.availableReason);
  assert.throws(()=>p.prepare({file:'fake'}),{code:'INVALID_PARAMS'});
 }
 assert.equal(externalSources['ltspice-12'].meta.axis.unit,'Hz');
 assert.equal(externalSources['ltspice-06'].prepare({wave:'pulse'}).effectiveParams.wave,'pulse');
 assert.equal(externalSources['ltspice-07'].prepare({vin:0}).effectiveParams.vin,0);
});

test('server batch paginator signs final metadata and keeps both AC complex components',async()=>{
 const e=createExternalRuntime({p:fake('ac')});
 try{
  const a=e.start('A',id);await sleep(0);
  assert.throws(()=>e.poll('B',a.jobId));
  const x=e.poll('A',a.jobId,0),y=e.poll('A',a.jobId,x.next),z=e.poll('A',a.jobId,y.next);
  assert.deepEqual([x,y,z].map(q=>[q.status,q.hasMore,q.samples.length,q.next]),[['completed',true,256,256],['completed',true,256,512],['completed',false,88,600]]);
  assert.deepEqual(z.samples.at(-1).complex.a,[3,4]);
  assert.equal(z.result.sourceCount,1107);assert.equal(z.result.end,599);
  assert.throws(()=>e.poll('A',a.jobId,601));
 }finally{e.shutdown()}
});
test('server refuses inconsistent batch receipt or complex data',async()=>{
 for(const [type,error] of [['count','LTSPICE_INCOMPLETE'],['end','LTSPICE_INCOMPLETE'],['phase',null]]){
  const e=createExternalRuntime({p:fake('ac',type)});
  try{const a=e.start('A',id);await sleep(0);const x=e.poll('A',a.jobId,0);
   assert.equal(x.count,0);assert.equal(x.status,'failed');assert.equal(x.result,undefined);
   assert.equal(x.errorCode,error);
  }finally{e.shutdown()}
 }
});

const original=process.env.MB_ORIGINAL_LTSPICE_REFERENCE;
test('historical Windows 26.1.1 RAW+LOG: digest, whole axis, raw extrema, measured log, complex (not a new native run)',{skip:!original},()=>{
 const options=id=>ltspiceCircuitTemplates.find(x=>x.id==='ltspice-'+id.replace(/-off$/,''));
 const sha=b=>createHash('sha256').update(b).digest('hex');
 const deckEnd=token=>{
  const m=/^(\d+(?:\.\d+)?(?:e[+-]?\d+)?)([a-z]+)?$/i.exec(token);
  assert.ok(m);return Number(m[1])*({'m':1e-3,'u':1e-6,'n':1e-9,'p':1e-12,'':1}[m[2]??'']);
 };
 const report={mode:'offline verification of hash-checked supplied native files; no new LTspice run',cases:[]};
 for(const r of JSON.parse(read(join(original,'records.json')))){
  const t=options(r.id);assert.ok(t,r.id);
  const b=t.build(r.params&&r.id!=='11'?r.params:undefined);
  const raw=read(join(original,r.id+'.raw')),log=read(join(original,r.id+'.log'));
  assert.equal(sha(raw),r.rawHash);
  const deck=read(join(original,r.id+(r.id==='06-asc'?'.net':'.cir')));
  assert.equal(sha(deck),r.netlistHash);
  // Reference 11 historically recorded pre-rounding JS duration. The true
  // waveform endpoint is the literal native .tran argument, not that float.
  const analysis=r.analysis==='ac'?b.analysis:{...b.analysis,end:deckEnd(/^\.tran\s+\S+\s+(\S+)/im.exec(deck.toString())[1])};
  const {points,result}=parseLtspiceBatch(raw,{channels:t.channels,channelMap:t.channelMap,analysis,maxPoints:analysis.kind==='ac'?4096:1200});
  const m=parseLtspiceLog(log,b.measurements);
  assert.equal(m.engine,'LTspice 26.1.1 for Windows');assert.equal(result.complete,true);
  assert.ok(points.length<=(analysis.kind==='ac'?4096:1200)&&points.every((p,i)=>i===0||p.t>points[i-1].t));
  for(const c of t.channels){
   assert.equal(Math.max(...points.map(p=>p.values[c.id])),result.extrema[c.id].max);
   assert.equal(Math.min(...points.map(p=>p.values[c.id])),result.extrema[c.id].min);
  }
  report.cases.push({id:r.id,digest:r.rawHash,deckDigest:r.netlistHash,...result,meas:m.meas,engine:m.engine});
  if(r.id==='12'){
   assert.equal(result.sourceCount,4001);assert.equal(points.length,4001);assert.equal(result.extrema.itest.maxAt,7_999_995);
   assert.ok(Math.abs(result.extrema.itest.max-.025025195038697275)<1e-14);
   assert.ok(points.every(p=>Math.abs(Math.hypot(...p.complex.itest)-p.values.itest)<1e-14));
  }
  if(r.id==='06-asc')assert.deepEqual(m.meas.map(x=>x.value),[0.598212543559,2.85339580132,0.000693147180658]);
 }
 assert.equal(report.cases.length,17);
 const pl=report.cases.filter(x=>x.id==='plc-do'||x.id==='plc-do-off');
 assert.deepEqual(pl.map(x=>Number(x.extrema.vd.max.toFixed(2))),[24.94,40.08]);
 console.log(JSON.stringify(report));
});

test('registered RAW and log reject truncated endpoints, bad measured names and corrupted complex ordering',()=>{
 const r=['Title: route fixture','Plotname: AC Analysis','Flags: complex forward','No. Variables: 2','No. Points: 3','Variables:','0 frequency frequency','1 V(out) voltage','Values:','0 100,0','3,4','1 200,0','0,1','2 300,0','4,3'].join('\n');
 const o={channels:[channel],channelMap:{'v(out)':'a'},analysis:{kind:'ac',start:100,end:300,points:3}};
 assert.equal(parseLtspiceBatch(r,o).points.length,3);
 for(const change of [r.replace('300,0','290,0'),r.replace('200,0','200,1'),r.replace('200,0','100,0'),r.replace('4,3','4'),r.replace('voltage','current'),r.replace('0,1','NaN,1')])
  assert.throws(()=>parseLtspiceBatch(change,o),e=>e.code?.startsWith('LTSPICE_'));
 const log='LTspice 26.1.1 for Windows\nmax: max(v(a))=2.0 FROM 0 TO 1\n';
 const m={max:{label:'peak',unit:'V'}};
 assert.equal(parseLtspiceLog(log,m).meas[0].value,2);
 for(const change of [log.replace('max:','unknown:'),log+'max=2',log.replace('LTspice','unverified')])
  assert.throws(()=>parseLtspiceLog(change,m),e=>e.code?.startsWith('LTSPICE_'));
});
