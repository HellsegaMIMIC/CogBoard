import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {externalSources,readRun,startRun,stopRun,releaseAll} from '../public/external-stream.js';

const sourceId='ltspice-check-fixture',jobId='mock-job-1',H='a'.repeat(64);
const channels=[{id:'a',label:'I',unit:'A'}],axis={kind:'frequency',unit:'Hz'};
const source={id:sourceId,kind:'circuit',updateMode:'after-complete',timeUnit:'Hz',axis,channels,available:true};
const result={complete:true,sourceId,analysis:'ac',axis,pointCount:300,sourceCount:401,start:0,end:299,rawHash:H,netlistHash:H,templateHash:H,
 extrema:{a:{min:5,max:5,minAt:0,maxAt:0}},meas:[]};
const page=(i,n)=>Array.from({length:n},(_,j)=>({i:i+j,t:i+j,values:{a:5},complex:{a:[3,4]}}));
const reply=x=>new Response(JSON.stringify({ok:true,...x}),{headers:{'Content-Type':'application/json'}});
const waitFor=async (fn,n=1800)=>{
 for(let i=0;i<n;i+=25){if(fn())return;await sleep(25)}
 throw Error('simulated transport condition not reached');
};
test('simulated transport: receiving is not completed, last receipt gates reading, duplicate page fails, stale job cancelled',async()=>{
 const orig=globalThis.fetch,changes=[],stops=[];
 let mode='ok',generation=0;
 try{
 globalThis.fetch=async (path,opt)=>{
  if(path.endsWith('/sources'))return reply({sources:[source]});
  if(path.endsWith('/start'))return reply({sourceId,jobId});
  if(path.endsWith('/stop')){stops.push(JSON.parse(opt.body).jobId);return reply({sourceId,jobId,status:'cancelled'});}
  const after=Number(new URL(path,'http://localhost').searchParams.get('after'));
  if(!after)return reply({sourceId,jobId,status:'completed',samples:page(0,256),next:256,count:300,hasMore:true,result});
  const dup=mode==='duplicate';
  return reply({sourceId,jobId,status:'completed',samples:dup?page(0,44):page(256,44),next:300,count:300,hasMore:false,result});
 };
 await externalSources(true);
 const state=()=>readRun('d','n'),record=()=>changes.push(state()?.state);
 const start=()=>startRun('d','n',sourceId,record,{r:10},{stillCurrent:(()=>{const at=generation;return ()=>generation===at})()});
 await start();
 assert.equal(state().state,'receiving');assert.equal(state().receivedCount,256);assert.equal(state().samples.length,0);assert.equal(state().result,null);
 await waitFor(()=>state()?.state==='completed');
 assert.equal(state().samples.length,300);assert.equal(state().result.sourceCount,401);
 assert.deepEqual(state().samples[299].complex.a,[3,4]);
 assert.ok(changes.indexOf('receiving')<changes.indexOf('completed'));
 mode='duplicate';await start();assert.equal(state().previous.jobId,jobId);assert.equal(state().state,'receiving');
 await waitFor(()=>state()?.state==='disconnected');
 assert.equal(state().samples.length,0);assert.equal(state().result,null);assert.ok(stops.length>=1);
 mode='ok';await start();assert.equal(state().state,'receiving');generation++;
 await waitFor(()=>!state());assert.ok(stops.length>=2);
 await start();assert.equal(state().state,'receiving');await stopRun('d','n');
 assert.equal(state().state,'cancelled');assert.equal(state().result,null);assert.equal(state().samples.length,0);
 assert.ok(stops.length>=3);
 }finally{releaseAll();globalThis.fetch=orig;}
});
