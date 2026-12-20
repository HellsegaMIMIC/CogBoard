// Optional real acceptance. Does not run on unsupported hosts and does
// not launch any user/browser profile or use the daily port.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {ltspiceCircuitTemplates as templates} from '../external-assets/ltspice-templates.mjs';

const exe=process.env.MB_EXTERNAL_LTSPICE_EXE;
if(process.platform!=='win32'||!exe||!existsSync(exe)){
 console.error('未测：仅执行 Windows 原生测试，先显式设置 MB_EXTERNAL_LTSPICE_EXE。');
 process.exit(78);
}
const evidence={mode:'Windows native LTspice jobs via candidate HTTP, generated during this command',platform:process.platform,node:process.version,cases:[],unverified:[]};
const child=spawn(process.execPath,['server.mjs'],{cwd:new URL('../',import.meta.url),env:{...process.env,PORT:'0',MATHBOARD_PROFILE:'native-http-'+randomUUID(),
 MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',MB_MANAGED:'0',MB_EXTERNAL_LTSPICE_ENABLE:'1',MB_EXTERNAL_LTSPICE_EXE:exe},stdio:['ignore','pipe','ignore']});
try{
 const origin=await new Promise((ok,fail)=>{
  const t=setTimeout(()=>fail(Error('隔离 HTTP 服务未启动')),18000);
  child.once('exit',code=>{clearTimeout(t);fail(Error('隔离 HTTP 退出 '+code))});
  let s='';child.stdout.on('data',b=>{s+=b;const url=s.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];if(url){clearTimeout(t);ok(new URL(url).origin)}});
 });
 const cookie=(await fetch(origin+'/')).headers.getSetCookie()[0].split(';')[0];
 async function call(path,body){
  const headers={'X-MathBoard-Client':'1','Sec-Fetch-Site':'same-origin',cookie};
  if(body)Object.assign(headers,{origin,'Content-Type':'application/json'});
  const res=await fetch(origin+'/api/external/'+path,body?{method:'POST',headers,body:JSON.stringify(body)}:{headers});
  return {status:res.status,value:await res.json()};
 }
 const {value:{sources}}=await call('sources');
 assert.equal(sources.filter(x=>x.available&&x.engine.includes('LTspice')).length,28,'隔离 Windows 服务没有启用所有登记来源（16 经典/PLC + 8 F01-F08 + 3 外部 + 1 工作区 .asc）');
 assert.equal((await call('start',{sourceId:'rc-live'})).status,404);
 assert.equal((await call('start',{sourceId:'rlc-live'})).status,404);
 for(const [sourceId,params] of [['ltspice-06',{path:'unknown'}],['ltspice-10',{lo:2,hi:1}],['ltspice-07',{vin:-1}]]){
  assert.equal((await call('start',{sourceId,params})).status,400);
 }
 async function run(tpl,params={}){
  const expected=tpl.build(params), sourceId=tpl.id;
  const {status,value:v}=await call('start',{sourceId,params});assert.equal(status,200,JSON.stringify(v));
  const rows=[],pages=[],deadline=Date.now()+60000;
  while(Date.now()<deadline){
   const {status,value:r}=await call('job?jobId='+v.jobId+'&after='+rows.length);
   assert.equal(status,200,JSON.stringify(r));assert.equal(r.sourceId,sourceId);
   if(r.status==='failed'||r.status==='cancelled')throw Error(r.errorCode+': '+r.error);
   assert.equal(r.next,rows.length+r.samples.length);assert.equal(r.hasMore,r.next<r.count);
   rows.push(...r.samples);
   if(r.samples.length)pages.push(r.samples.length);
   if(r.status==='completed'&&!r.hasMore){
    const receipt=r.result;assert.ok(receipt?.complete&&receipt.rawHash&&receipt.netlistHash&&receipt.templateHash);
    assert.deepEqual(receipt.effectiveParams,expected.effectiveParams);
    assert.equal(receipt.pointCount,rows.length);assert.equal(receipt.start,rows[0].t);assert.equal(receipt.end,rows.at(-1).t);
    if(sourceId==='ltspice-12'){
     assert.equal(rows.length,4001);assert.equal(receipt.sourceCount,4001);
     assert.equal(receipt.extrema.itest.maxAt,7_999_995);
     assert.ok(rows.every(row=>row.complex.itest.length===2));
     assert.ok(Math.abs(receipt.extrema.itest.max-.0250251950)<1e-5);
    }
    if(sourceId==='ltspice-06-asc'){
     assert.ok(receipt.meas.length===3);
     for(const [id,value] of [['shortpeak',.59821],['longpeak',2.85340],['delay50',.000693147]]){
      assert.ok(Math.abs(receipt.meas.find(m=>m.id===id)?.value-value)<Math.abs(value)*.003);
     }
    }
    if(sourceId==='ltspice-plc-do')assert.ok(Math.abs(receipt.extrema.vd.max-(expected.effectiveParams.flyback?24.94:40.08))<.18);
    if(sourceId==='ltspice-06'&&['square','pulse'].includes(expected.effectiveParams.wave))
     assert.ok(Math.abs(receipt.extrema.out.max-(expected.effectiveParams.wave==='square'?3.050:1.753))<.025);
    if(sourceId==='ltspice-07'&&expected.effectiveParams.vin===0)assert.equal(receipt.extrema.in.max,0);
    if(sourceId==='ltspice-dual-rc'){const early=rows.find(row=>row.t>0);assert.ok(early?.t<1e-6&&Math.abs(early.values.a-expected.effectiveParams.a)<.002&&Math.abs(early.values.b-expected.effectiveParams.b)<.002);}
    if(sourceId==='ltspice-f03'&&expected.effectiveParams.rl===10000){
     assert.ok(Math.abs(receipt.meas.find(m=>m.id==='v_open')?.value-1.65)<.01);
     assert.ok(Math.abs(receipt.meas.find(m=>m.id==='v_load')?.value-1.10)<.01);
    }
    if(sourceId==='ltspice-f08'&&expected.effectiveParams.u0===0.8&&expected.effectiveParams.uinf===3.3){
     assert.ok(Math.abs(receipt.meas.find(m=>m.id==='t_th')?.value-0.00092634)<5e-6);
    }
    evidence.cases.push({sourceId,params,jobId:v.jobId,pages,receipt,label:'current candidate Windows native result'});
    console.log('PASS native',sourceId,JSON.stringify(params),rows.length,receipt.engine);
    return;
   }
   if(!r.hasMore)await sleep(140);
  }
  await call('stop',{jobId:v.jobId}).catch(()=>{});
  throw Error('直到验收超时仍未收到完整结果');
 }
 const jobs=templates.map(t=>[t,{}]).concat([
  ['ltspice-plc-do',{flyback:0}],['ltspice-06',{wave:'pulse'}],['ltspice-07',{vin:0}],
  ['ltspice-05',{mode:'manual',a:1}],['ltspice-05',{mode:'manual',b:1}],
  ['ltspice-05',{mode:'manual',pull:0}],['ltspice-11',{damping:1}],['ltspice-11',{damping:2.5}],
  ['ltspice-dual-rc',{a:.5,b:.25}]
 ].map(([id,p])=>[templates.find(t=>t.id===id),p]));
 for(const [t,params] of jobs)try{await run(t,params)}catch(e){
  evidence.unverified.push({sourceId:t.id,params,error:e.message});
 }
}finally{
 const file=process.argv[2];
 if(file)await writeFile(file,JSON.stringify(evidence,null,2)+'\n');
 else console.log(JSON.stringify(evidence,null,2));
 if(child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done}
}
assert.equal(evidence.unverified.length,0,JSON.stringify(evidence.unverified));
assert.equal(evidence.cases.length,36);
