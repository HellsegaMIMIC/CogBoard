// Real Chromium UI against this candidate; optional transport-only fixture.
// Launches only an ephemeral, isolated loopback application and never LTspice.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {CIRCUIT_LIST} from '../app/public/circuit-catalog-data.js';
const app=resolve(import.meta.dirname,'../app'),out=resolve(process.argv[2]);
const {chromium}=createRequire(join(app,'package.json'))('playwright');
await mkdir(out,{recursive:true});
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(MB_|MATHBOARD_|PORT$)/.test(k)));
const server=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'lt-review-'+randomUUID(),MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',MB_EXTERNAL_LTSPICE_ENABLE:'0'},stdio:['ignore','pipe','pipe']});
let browser,application;
const close=once(server,'exit'),tests=[],errors=[],outbound=[],nativeRequests=[],requests=[];
const trace=(id,value)=>{tests.push({id,value});console.log('PASS',id)};
let serverError='';
server.stderr.on('data',d=>serverError+=d);
try{
 const url=await new Promise((ok,no)=>{
  const t=setTimeout(()=>no(Error('应用启动超时')),20000);
  server.stdout.on('data',d=>{const r=String(d).match(/http:\/\/127\.0\.0\.1:\d+\//);if(r){clearTimeout(t);ok(r[0])}});
  close.then(([c])=>{clearTimeout(t);no(Error('应用已退出 '+c+' '+serverError))});
 });
 const base=new URL(url).origin;
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH??'/tmp/chromium',args:['--no-sandbox','--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await browser.newContext({viewport:{width:1366,height:768},locale:'zh-CN',acceptDownloads:true,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===base||['blob:','data:'].includes(u.protocol))return r.continue();outbound.push(r.request().url());return r.abort();});
 const page=await ctx.newPage();page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{const u=new URL(r.url());requests.push(u.pathname);if(u.pathname==='/api/external/start')nativeRequests.push({body:r.postDataJSON(),mode:application??'offline'});});
 const q=s=>page.locator(s),state=()=>page.evaluate(()=>window.mathboard.read());
 const wait=()=>q('#status[data-state=ok]').waitFor();
 const shot=f=>page.screenshot({path:join(out,f),animations:'disabled'});
 const bench=()=>q('.node[data-type=circuitBench]').first();
 const plot=()=>q('.node[data-type=externalPlot]').first();
 await page.goto(url);await page.waitForFunction(()=>window.mathboard?.read);await wait();
 assert.equal(requests.some(x=>/(?:lt-circuit-state\.js|circuit-catalog\.json|ltspice-ascii|three\.min)/.test(x)),false);
 await page.reload();await page.waitForFunction(()=>window.mathboard?.read);await wait();
 await q('#moreTools').click();assert.equal(await q('#toolLibrary .mb-pack-card').count(),4);
 await q('[data-pack-open="circuit"]').click();
 const two=await q('#toolBrowse .mb-tool-result [data-tool]').evaluateAll(els=>els.map(x=>x.dataset.tool));
 assert.deepEqual(two,['rc','waveform']);
 await q('#toolScope').selectOption('current');
 await q('#toolSearch').fill('续流');
 assert.equal(await q('[data-tool-query="circuitBench"]').count(),1);
 await page.keyboard.press('Escape');
 trace('V01-cold/tool-library',two);
 const openCourse=async id=>{
  await q('#docs').click();await q('#examples').click();
  await q('#examplesCatalog [data-lt-course="'+id+'"]').click();
  await page.waitForFunction(k=>window.mathboard.read().nodes.some(n=>n.type==='circuitBench'&&n.circuitId===k&&n.ltResults?.length),id);
  await wait();await plot().locator('[data-external-series="a"]').first().waitFor();
 };
 for(const m of CIRCUIT_LIST){
  await openCourse(m.id);
  const scene=await state(),n=scene.nodes.find(x=>x.type==='circuitBench'),x=n.ltResults[0].series;
  assert.equal(x.sourceId,m.ltspiceSpec.id); assert.equal(x.state,'snapshot');
  assert.ok(x.result.complete&&x.result.pointCount===x.samples.length);
  assert.match(await bench().innerText(),/LTspice/);
  trace('V02-snapshot-'+m.id,{source:x.sourceId,points:x.samples.length,sourceCount:x.result.sourceCount,axis:x.axis,measurements:x.result.meas});
  if(m.id==='06-asc'){
   assert.deepEqual(x.result.meas.map(r=>r.id),['shortpeak','longpeak','delay50']);
   assert.ok(Math.abs(x.result.meas[2].value-.000693147180658)<1e-12);
   await shot('06-asc-真实存档与日志测量.png');
  }
  if(m.id==='12'){
   assert.equal(x.samples.length,4001); assert.equal(x.samples[0].t,7990000); assert.equal(x.samples.at(-1).t,8010000);
   assert.ok(x.samples.every(v=>Array.isArray(v.complex.itest)&&v.complex.itest.length===2));
   assert.ok(Math.abs(x.result.extrema.itest.max-.025025195038697275)<1e-12);assert.equal(x.result.extrema.itest.maxAt,7999995);
   await plot().locator('[data-external-action=phase]').click();await shot('12-交流相位-4001原点.png');
   await plot().locator('[data-external-action=freeze]').click();
   await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.frozen?.[0]?.lines?.[0]?.complexPoints?.length===4001));
  }
 }
 assert.equal(nativeRequests.length,0);
 await openCourse('plc-do');
 const n=()=>page.evaluate(()=>window.mathboard.read().nodes.find(x=>x.type==='circuitBench'));
 const on=(await n()).ltResults[0].series;
 assert.ok(Math.abs(on.result.extrema.vd.max-24.94094340734975)<1e-7);
 const fly=bench().locator('[data-cb-toggle=flyback],[data-cb-param=flyback]');
 if(await fly.evaluate(el=>el.tagName)==='SELECT')await fly.selectOption('0');else await fly.click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.find(x=>x.type==='circuitBench').params.flyback===0);
 assert.equal((await n()).ltResults[0].series.jobId,on.jobId);
 assert.match(await bench().innerText(),/上次结果|参数已变化|参数已变/);
 await shot('PLC-参数变化仍展示接入.png');
 await bench().locator('[data-cb-use-snapshot]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.find(x=>x.type==='circuitBench').ltResults[0]?.params.flyback===0);
 const off=(await n()).ltResults[0].series;
 assert.ok(Math.abs(off.result.extrema.vd.max-40.08225379336417)<1e-7);
 assert.notEqual(on.jobId,off.jobId);assert.equal((await n()).ltResults.length,2);
 await bench().locator('[data-cb-compare]').click();
 await page.waitForFunction(()=>window.mathboard.read().edges.some(x=>x.to.endsWith('.seriesB')));
 await q('#fit').click();
 await plot().locator('[data-external-series="b"]').first().waitFor();
 await shot('PLC-两份原生档案同屏.png');
 await plot().locator('[data-external-action=freeze]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.frozen?.length===2&&n.frozen.every(t=>t?.result?.complete)));
 await wait();const saved=(await state()).nodes.find(x=>x.frozen?.length===2);
 await page.reload();await page.waitForFunction(()=>window.mathboard?.read);await wait();
 const restored=(await state()).nodes.find(x=>x.id===saved.id);
 assert.deepEqual(restored.frozen,saved.frozen);assert.equal(nativeRequests.length,0);
 trace('V03-offline-PLC-reference-compare/freeze/reopen',{on:on.result.extrema.vd.max,off:off.result.extrema.vd.max,mode:'archived Windows LTspice, fresh Chromium UI only'});
 const chooser=()=>{throw Error('not used')};
 await q('#experimentsBtn').click();
 await q('[data-exp-tab="PLC 硬件仿真"]').click();
 const before=await state();
 await q('[data-circuit-combo=plc-do]').click();
 await page.waitForFunction(previous=>window.mathboard.read().nodes.length===previous+3,before.nodes.length);
 const after=await state();assert.equal(after.edges.length,before.edges.length+2);
 await q('#undo').click();
 assert.equal((await state()).nodes.length,before.nodes.length);
 await q('#redo').click();
 assert.equal((await state()).nodes.length,after.nodes.length);
 assert.equal(nativeRequests.length,0);
 trace('V11-combination-one-undo/redo',true);
 const initial=await state();
 await q('#docs').click();await q('#examples').click();
 await q('#examplesCatalog [data-course="0"]').click();
 await page.waitForFunction(d=>window.mathboard.read().docId!==d,initial.docId);
 const modern=(await state()).nodes.find(x=>x.type==='rc');assert.equal(modern.ltspice,true);
 assert.equal(modern.ltResults?.length,1);
 assert.match(await q('.node[data-type=rc]').first().innerText(),/已取得完整 LTspice 结果/);
 const prev=await state();
 await page.locator('#jsonFile').setInputFiles(resolve(app,'..','examples','rc.json'));
 await page.waitForFunction(d=>window.mathboard.read().docId!==d,prev.docId);
 const old=(await state()).nodes.find(x=>x.type==='rc');
 assert.equal(old.ltspice,undefined);
 assert.match(await q('.node[data-type=rc]').first().innerText(),/旧板 · 解析结果/);
 assert.equal(nativeRequests.length,0);
 trace('V12-dualRC-old-vs-new',true);
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
}catch(e){console.error(e);process.exitCode=1}
finally{
 await writeFile(join(out,'result.json'),JSON.stringify({platform:process.platform,node:process.version,browser:browser?.version(),native:'disabled',tests,errors,outbound,nativeRequests,serverError},null,2)+'\n');
 await browser?.close();server.kill();await close;
}
