import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createExternalRuntime} from '../external-live.mjs';
import {thermalProvider} from '../external-thermal.mjs';
const other={meta:{id:'example-source',title:'Provider B',channels:[{id:'a',label:'A',unit:'V'}]},async run({emit,signal}){for(let i=0;i<4;i++){emit({t:i,values:{a:i*2}});await wait(18,undefined,{signal})}}};
test('separate sources share job and ordered incremental transport',async()=>{
 let release;
 const proceed=new Promise(resolve=>release=resolve);
 const staged={...other,async run({emit}){emit({t:0,values:{a:0}});await proceed;for(let i=1;i<4;i++)emit({t:i,values:{a:2*i}});}};
 const e=createExternalRuntime({staged,thermalProvider});
 try{
 const A=e.start('viewer-a','example-source'),B=e.start('viewer-b','thermal-live');
 assert.notEqual(A.jobId,B.jobId);assert.equal(A.status,'running');
 await wait(25);
 const a=e.poll('viewer-a',A.jobId);
 assert.ok(a.samples.length>=1);
 assert.equal(a.status,'running');
 assert.throws(()=>e.poll('viewer-b',A.jobId),/不存在/);
 release();await wait(0);
 const final=e.poll('viewer-a',A.jobId,a.next);
 assert.equal(final.status,'completed');
 assert.equal(final.next,4);
 assert.deepEqual([...a.samples,...final.samples].map(p=>p.values.a),[0,2,4,6]);
 const b=e.poll('viewer-b',B.jobId);
 assert.equal(b.samples[0].values.temp,22.3);
 assert.equal(b.status,'running');
 assert.equal(e.stop('viewer-b',B.jobId).status,'cancelled');
 }finally{e.shutdown()}
});
test('revokes unmanaged source, backwards time, inactivity and stops retaining data',async()=>{
 const bad={...other,run:async({emit})=>{emit({t:1,values:{a:2}});emit({t:0,values:{a:2}});}};
 const e=createExternalRuntime({bad,thermalProvider},{idleMs:70,sweepEvery:20});
 try{
 assert.throws(()=>e.start('v','../script'),/登记/);
 const A=e.start('v','example-source');
 const B=e.start('v','thermal-live');
 await wait(24);
 const a=e.poll('v',A.jobId);
 assert.equal(a.status,'failed');assert.equal(a.samples.length,1);
 await wait(150);
 const b=e.poll('v',B.jobId);
 assert.equal(b.status,'cancelled');assert.ok(b.count>=1);
 }finally{e.shutdown()}
});
