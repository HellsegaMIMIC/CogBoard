// Chromium transport-only fixture: proves the integrated UI never saves a
// partial/late reply. Does not execute LTspice or claim a new simulation.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
const app=resolve(import.meta.dirname,'../app'),out=resolve(process.argv[2]);
await mkdir(out,{recursive:true});
const {chromium}=createRequire(join(app,'package.json'))('playwright');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(MB_|MATHBOARD_|PORT$)/.test(k)));
const server=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'lt-ui-transport-'+randomUUID(),MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',MB_EXTERNAL_LTSPICE_ENABLE:'0'},stdio:['ignore','pipe','pipe']});
const closed=once(server,'exit'),notes=[],issues=[],jobs=new Map(),stops=[],starts=[],ext=[];
let browser,behavior='ok',serial=0;
const fixture=Object.fromEntries(await Promise.all(['plc-do','plc-do-off'].map(async (k,i)=>[1-i,JSON.parse(await readFile(join(app,'public','circuit-results',k+'.json'),'utf8'))])));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
try{
 const url=await new Promise((ok,no)=>{
  const t=setTimeout(()=>no(Error('启动超时')),20000);
  server.stdout.on('data',b=>{const u=String(b).match(/http:\/\/127\.0\.0\.1:\d+\//);if(u){clearTimeout(t);ok(u[0]);}});
  closed.then(([c])=>{clearTimeout(t);no(Error('服务退出 '+c))});
 });
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH??'/tmp/chromium',args:['--no-sandbox','--disable-background-networking']});
 const ctx=await browser.newContext({viewport:{width:1366,height:768},locale:'zh-CN'});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),who=u.pathname;
  if(u.origin!==new URL(url).origin&&!['blob:','data:'].includes(u.protocol)){ext.push(r.request().url());return r.abort();}
  if(who==='/api/external/sources'){
   const back=await r.fetch(),j=await back.json();
   return r.fulfill({json:{...j,sources:j.sources.map(x=>x.id==='ltspice-plc-do'?{...x,available:true}:x)}});
  }
  if(who==='/api/external/start'){
   const p=r.request().postDataJSON();assert.equal(p.sourceId,'ltspice-plc-do');assert.deepEqual(Object.keys(p.params).sort(),['flyback','l','r']);
   const x=fixture[p.params.flyback],jobId='transport-fixture-'+(++serial);
   assert.ok(x);starts.push({jobId,params:p.params,mode:behavior});
   jobs.set(jobId,{x,behavior,cancelled:false});
   return r.fulfill({json:{ok:true,jobId,sourceId:p.sourceId}});
  }
  if(who==='/api/external/stop'){const {jobId}=r.request().postDataJSON();stops.push(jobId);if(jobs.has(jobId))jobs.get(jobId).cancelled=true;return r.fulfill({json:{ok:true}})}
  if(who==='/api/external/job'){
   const jobId=u.searchParams.get('jobId'),after=Number(u.searchParams.get('after')),j=jobs.get(jobId),x=j.x;
   const count=x.samples.length,upper=Math.min(count,after+230),hasMore=upper<count;
   if(after>0&&j.behavior==='late')await wait(1150);
   const result={complete:true,sourceId:x.sourceId,analysis:'transient',axis:{kind:'time',unit:'s'},
    sourceCount:x.sourcePoints,pointCount:count,start:x.samples[0].t,end:x.samples.at(-1).t,
    rawHash:x.provenance.rawHash,templateHash:x.provenance.sourceHash,netlistHash:x.provenance.netlistHash,
    effectiveParams:x.effectiveParams,meas:[],recordedAt:x.provenance.recordedAt,engine:'测试传输 · 使用原历史采样，并非本轮求解',
    extrema:Object.fromEntries(Object.entries(x.statistics).map(([k,v])=>[k,{min:v.min.value,minAt:v.min.t,max:v.max.value,maxAt:v.max.t}]))};
   if(after>0&&j.behavior==='duplicate')return r.fulfill({json:{ok:true,status:'completed',jobId,sourceId:x.sourceId,samples:x.samples.slice(0,upper-after).map((row,i)=>({...row,i})),next:upper,count,hasMore,result}});
   return r.fulfill({json:{ok:true,status:'completed',jobId,sourceId:x.sourceId,samples:x.samples.slice(after,upper).map((row,i)=>({...row,i:after+i})),next:upper,count,hasMore,result}});
  }
  return r.continue();
 });
 const p=await ctx.newPage();p.setDefaultTimeout(15000);
 p.on('pageerror',e=>issues.push(e.message));
 await p.goto(url);await p.waitForFunction(()=>!!window.mathboard?.read);
 const q=s=>p.locator(s),card=q('.node[data-type=circuitBench]').first(),plot=q('.node[data-type=externalPlot]').first();
 const info=()=>p.evaluate(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench'));
 const open=async id=>{await q('#docs').click();await q('#examples').click();await q('#examplesCatalog [data-lt-course="'+id+'"]').click();await p.waitForFunction(k=>window.mathboard.read().nodes.some(n=>n.type==='circuitBench'&&n.circuitId===k&&n.ltResults?.length),id);};
 const toggle=async v=>{
  const b=card.locator('[data-cb-toggle=flyback]');await b.click();
  await p.waitForFunction(k=>window.mathboard.read().nodes.find(x=>x.type==='circuitBench')?.params.flyback===k,v);
 };
 const run=()=>card.locator('[data-cb-ltspice]').click();
 const receiving=()=>card.locator('[data-cb-result-status=receiving]').waitFor();
 const note=(name,value)=>{notes.push({name,value});console.log('PASS',name)};
 await open('plc-do');await toggle(0);await run();await receiving();
 assert.ok(!((await info()).ltResults[0].series.jobId.startsWith('transport-')));
 assert.equal(await plot.locator('[data-external-action=freeze]').isDisabled(),true);
 await p.screenshot({path:join(out,'transport-fixture-receiving.png')});
 await p.waitForFunction(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench').ltResults[0].series.jobId==='transport-fixture-1');
 const result=(await info()).ltResults[0].series;
 assert.equal(result.samples.length,fixture[0].samples.length);assert.equal(result.result.pointCount,fixture[0].samples.length);
 assert.equal(await plot.locator('[data-external-action=freeze]').isEnabled(),true);
 assert.equal(starts[0].params.flyback,0);
 note('wire-completion-and-persist',result.samples.length);
 behavior='late';await run();await receiving();await toggle(1);
 await p.waitForFunction(()=>document.querySelector('[data-cb-result-status=stale]'));
 await wait(1450);
 assert.ok(stops.includes('transport-fixture-2'));assert.equal((await info()).ltResults[0].series.jobId,result.jobId);
 note('late-reply-after-parameter-edit-ignored',true);
 behavior='duplicate';await run();await receiving();
 await card.locator('[data-cb-result-status=disconnected]').waitFor();
 assert.equal((await info()).ltResults[0].series.jobId,result.jobId);
 note('duplicate-page-rejected',true);
 behavior='late';await run();await receiving();await open('06-asc');
 await wait(1450);assert.ok(stops.includes('transport-fixture-4'));assert.equal((await info()).circuitId,'06-asc');
 assert.equal((await info()).ltResults[0].series.sourceId,'ltspice-06-asc');
 await p.reload();await p.waitForFunction(()=>!!window.mathboard?.read);
 assert.equal(starts.length,4);assert.deepEqual(issues,[]);assert.deepEqual(ext,[]);
 note('switch-cancel-and-reopen-start-nothing',true);
}catch(e){console.error(e);process.exitCode=1}
finally{
 await writeFile(join(out,'result.json'),JSON.stringify({mode:'模拟传输；复用随包历史样点，不是本次 LTspice 求解',notes,issues,ext,starts,stops},null,2)+'\n');
 await browser?.close();server.kill();await closed;
}
