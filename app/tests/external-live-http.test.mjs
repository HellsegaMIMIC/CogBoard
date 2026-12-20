import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';

test('real loopback host, provider samples arrive before job completes, session isolation', {timeout:35000},async()=>{
 const p=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',MB_EXTERNAL_LTSPICE_ENABLE:'0'},stdio:['ignore','pipe','pipe']});
 let stderr='';p.stderr.on('data',b=>{stderr+=b});
 try{
  const endpoint=await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('listen timeout: '+stderr)),18000);
   p.once('exit',()=>{clearTimeout(t);reject(Error('server exited: '+stderr))});
   const rl=createInterface({input:p.stdout});
   rl.on('line',s=>{const m=s.match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(t);resolve(m[0])}});
  });
  const cookie=async()=>{const r=await fetch(endpoint+'/');return r.headers.get('set-cookie').split(';')[0]};
  const A=await cookie(),B=await cookie();
  const req=async (path,owner=A,body,over={})=>{
   const post=body!==undefined,headers={'X-MathBoard-Client':'1',cookie:owner,
    'Sec-Fetch-Site':'same-origin',...(post?{'Content-Type':'application/json',origin:endpoint}:{}),...over};
   const r=await fetch(endpoint+'/api/external/'+path,{method:post?'POST':'GET',headers,body:post?JSON.stringify(body):undefined});
   return {code:r.status,value:await r.json()};
  };
  assert.equal((await req('sources','')).code,403);
  assert.equal((await req('start',A,{sourceId:'thermal-live'},{origin:'https://other.invalid'})).code,403);
  assert.equal((await req('start',A,{sourceId:'thermal-live',path:'C:/Temp/example.exe'})).code,400);
  const offered=(await req('sources')).value.sources;
  assert.ok(!offered.some(s=>s.id==='rc-live'||s.id==='rlc-live'));
  assert.ok(offered.some(s=>s.id==='ltspice-06'&&s.available===false&&s.availableReason));
  assert.equal((await req('start',A,{sourceId:'rc-live'})).code,404);
  assert.equal((await req('start',A,{sourceId:'rlc-live'})).code,404);
  assert.equal((await req('start',A,{sourceId:'ltspice-06'})).code,409);
  assert.equal((await req('start',A,{sourceId:'ltspice-06',params:{r:[0]}})).code,400);
  assert.equal((await req('start',A,{sourceId:'ltspice-06',netlist:'arbitrary'})).code,400);
  assert.ok(offered.some(s=>s.id==='thermal-live'));
  for(const sourceId of ['thermal-live']){
    const start=(await req('start',A,{sourceId})).value;
    assert.equal(start.status,'running');
    const url='job?jobId='+start.jobId;
    assert.equal((await req(url,B)).code,404);
    let cursor=0,mid=[];
    const at=Date.now();
    while(mid.length<2 && Date.now()-at<7000){
     const result=(await req(url+'&after='+cursor)).value;
     assert.equal(result.ok,true);
     if(result.status==='running'&&result.samples.length)mid.push(result);
     cursor=result.next;
     await sleep(260);
    }
    assert.ok(mid.length===2 && mid[1].next>mid[0].next,JSON.stringify({sourceId,mid:mid.map(x=>[x.count,x.status])}));
    assert.ok(mid.every(r=>r.samples.every(s=>Number.isFinite(s.t)&&Object.values(s.values).every(Number.isFinite))));
    const stopped=(await req('stop',A,{jobId:start.jobId})).value;
    assert.equal(stopped.status,'cancelled');
    await sleep(180);
    assert.equal((await req(url)).value.count,stopped.count,'a cancelled source must stop extending samples');
    console.log(sourceId,'running counts',mid.map(x=>x.next).join(' → '),'cancelled at',stopped.count);
  }
 }finally{const out=p.exitCode===null?once(p,'exit'):Promise.resolve();p.kill();await out;}
});
