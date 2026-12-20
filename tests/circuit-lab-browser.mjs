// Real Windows & LTspice: candidate browser path; no mocked provider.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

const root=resolve(import.meta.dirname,'..');
const app=join(root,'app');
const out=resolve(process.argv[2]||join(root,'evidence-circuit-lab'));
const ltExe=process.env.MB_EXTERNAL_LTSPICE_EXE;
if(process.platform!=='win32'||!ltExe||!existsSync(ltExe)){
 console.error('未测：此脚本只跑 Windows 原生 LTspice；明确设置 MB_EXTERNAL_LTSPICE_EXE。');
 process.exit(78);
}
const {chromium}=createRequire(join(app,'package.json'))('playwright');
await mkdir(out,{recursive:true});
const proc=spawn(process.execPath,['server.mjs'],{
 cwd:app,
 env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_PYTHON:'1',MB_DISABLE_AI:'1',
  MB_EXTERNAL_LTSPICE_ENABLE:'1',MB_EXTERNAL_LTSPICE_EXE:ltExe,
  MATHBOARD_PROFILE:'mb-circuitlab-'+randomUUID().slice(0,10)},
 stdio:['ignore','pipe','pipe']
});
let browser,page;
const errors=[],requests=[],outbound=[];
try{
 const address=await new Promise((ok,no)=>{
  const timer=setTimeout(()=>no(Error('Server start timeout')),15000);
  let buf='';
  proc.stdout.setEncoding('utf8').on('data',d=>{buf+=d;const m=buf.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);ok(m[0]);}});
  proc.once('exit',c=>{clearTimeout(timer);no(Error('Server exited '+c));});
 });
 const allowed=new URL(address).origin;
 browser=await chromium.launch({
  headless:true,
  ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']
 });
 const ctx=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:1000},deviceScaleFactor:1,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin===allowed||['data:','blob:'].includes(u.protocol))return r.continue();
  outbound.push(u.origin);return r.abort();
 });
 page=await ctx.newPage();
 page.setDefaultTimeout(18000);
 page.on('pageerror',e=>{errors.push(e.message);console.error('PAGEERROR:',e.message);});
 page.on('console',m=>{if(m.type()==='error')console.error('CONSOLE_ERR:',m.text());});
 page.on('request',r=>{
  const u=new URL(r.url());
  if(u.origin===allowed)requests.push(u.pathname);
 });

 // 1. Cold start: zero circuit-*, experiment-catalog-ui, or three.min.js
 await page.goto(address);
 await page.waitForFunction(()=>!!window.mathboard?.read?.()?.docId);
 const coldBad=requests.filter(p=>/(?:circuit-.*\.js|experiment-catalog-ui\.js|three\.min\.js|circuit-catalog\.json)$/i.test(p));
 assert.equal(coldBad.length,0,'Cold start loaded optional modules: '+coldBad.join(','));
 console.log('PASS 1. Cold start: zero circuit/3D/experiment/Three.js modules loaded');

 // 2. Step 1 check: Tool Library has pure atomic tools; no circuit combos mixed in
 await page.locator('#moreTools').click();
 await page.locator('[data-pack-open="circuit"]').click();
 await page.locator('[data-pack-open="circuitLab"]').click();
 assert.equal(await page.locator('#toolLibrary [data-circuit-combo]').count(),0,'Tool library must not mix circuit combo presets');
 const atomicTools=await page.locator('#toolBrowse [data-create-id]').evaluateAll(els=>els.map(e=>e.dataset.createId));
 assert.deepEqual(atomicTools,['circuitBench','circuit3d']);
 console.log('PASS 2. Tool Library strictly holds atomic tools:',atomicTools);

 // 3. Step 1 + Step 2 check: Open dedicated Experiment Catalog -> filter PLC 硬件仿真 -> screenshot
 await page.locator('#experimentsBtn').click();
 await page.locator('#experimentCatalog').waitFor();
 await page.locator('[data-exp-tab="PLC 硬件仿真"]').click();
 await page.locator('[data-exp-tab="PLC 硬件仿真"].active').waitFor();
 const plcCards=await page.locator('[data-exp-card]').count();
 assert.equal(plcCards,3,'Expected 3 declarative PLC hardware experiments');
 await page.screenshot({path:join(out,'00-experiment-catalog.png'),animations:'disabled'});
 console.log('PASS 3. Dedicated Experiment Catalog displays 3 declarative PLC hardware experiments');

 // 4. Insert exactly one native model + three-dimensional view + instrument.
 // Insertion must show the independently recorded reference, never start a job.
 const starts=[];
 page.on('request',r=>{
  if(new URL(r.url()).pathname==='/api/external/start')starts.push(r.postDataJSON());
 });
 await page.locator('[data-circuit-combo="plc-do"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===3&&window.mathboard.read().edges.length===2);
 const bench=page.locator('.cb-bench');
 await bench.locator('[data-cb-result-status="snapshot"]').waitFor();
 const benchId=await page.evaluate(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench').id);
 const inspect=()=>page.evaluate(id=>window.mathboard.read().nodes.find(n=>n.id===id),benchId);
 const basis=(await inspect()).ltResults[0].series;
 assert.equal(basis.state,'snapshot');assert.ok(basis.result.rawHash);
 assert.equal(Number(basis.result.extrema.vd.max.toFixed(2)),24.94);
 assert.equal(starts.length,0);
 await page.locator('.cb-3d[data-circuit-3d="plc-do"][data-linked="1"]').waitFor();
 const gl=page.locator('.cb-3d canvas[data-export-canvas="1"]');
 await gl.waitFor();await page.waitForFunction(()=>{
  const c=document.querySelector('.cb-3d canvas[data-export-canvas="1"]');
  return c?.width>100&&c.toDataURL('image/png').length>4000;
 });
 const glInfo=await gl.evaluate(c=>({w:c.width,h:c.height,pngLen:c.toDataURL('image/png').length}));
 const waitNative=async (sourceId,before)=>{
  await page.waitForFunction(({id,sourceId,before})=>{
   const r=window.mathboard.read().nodes.find(n=>n.id===id)?.ltResults?.[0]?.series;
   return r?.state==='completed'&&r.sourceId===sourceId&&r.jobId!==before;
  },{id:benchId,sourceId,before},{timeout:55000});
  const r=(await inspect()).ltResults[0].series;
  assert.match(r.engine,/^LTspice [0-9]/);
  assert.ok(r.result.complete&&r.result.rawHash&&r.result.netlistHash);
  assert.equal(r.samples.length,r.result.pointCount);assert.equal(r.samples[0].t,r.result.start);assert.equal(r.samples.at(-1).t,r.result.end);
  return {jobId:r.jobId,engine:r.engine,count:r.samples.length,receipt:r.result};
 };
 await bench.locator('[data-cb-ltspice]').hover();
 const hoverBg=await bench.locator('[data-cb-ltspice]').evaluate(el=>getComputedStyle(el).backgroundColor);
 assert.notEqual(hoverBg,'rgb(240, 243, 248)','dark circuit button hover must not fall back to light background');
 await bench.locator('[data-cb-ltspice]').click();
 const on=await waitNative('ltspice-plc-do',basis.jobId);
 assert.ok(Math.abs(on.receipt.extrema.vd.max-24.94)<.18);
 assert.equal(on.receipt.effectiveParams.flyback,1);
 assert.equal(starts.length,1);assert.equal(starts[0].params.flyback,1);
 await page.screenshot({path:join(out,'01-plc-do-enabled.png'),animations:'disabled'});

 // Five actions that must not run: changing conditions, touching the cursor,
 // showing the matching archive (where provided), comparing, and reopening.
 await bench.locator('[data-cb-toggle="flyback"]').click();
 await bench.locator('[data-cb-result-status="stale"]').waitFor();
 assert.equal((await inspect()).ltResults[0].series.jobId,on.jobId);
 assert.equal((await inspect()).params.flyback,0);
 assert.equal(starts.length,1);
 await bench.locator('[data-cb-ltspice]').click();
 const off=await waitNative('ltspice-plc-do',on.jobId);
 assert.notEqual(off.receipt.rawHash,on.receipt.rawHash);
 assert.notEqual(off.receipt.netlistHash,on.receipt.netlistHash);
 assert.equal(off.receipt.effectiveParams.flyback,0);assert.equal(starts[1].params.flyback,0);
 assert.ok(Math.abs(off.receipt.extrema.vd.max-40.08)<.18);
 assert.ok(off.receipt.extrema.vd.max>on.receipt.extrema.vd.max+5);
 assert.equal(starts.length,2);
 assert.equal(await page.evaluate(()=>window.mathboard.read().nodes.length),3,'running twice must not create duplicate sources');

 await bench.locator('[data-cb-compare]').click();
 await page.waitForFunction(()=>window.mathboard.read().edges.length===3&&window.mathboard.read().nodes.length===4);
 await page.locator('[data-external-legend="a"][data-job-id="'+off.jobId+'"]').waitFor();
 await page.locator('[data-external-legend="b"][data-job-id="'+on.jobId+'"]').waitFor();
 const plot=page.locator('.node[data-type="externalPlot"]').first();
 await plot.locator('[data-external-action="cursors"]').click();
 await plot.locator('[data-external-cursors]').waitFor();
 await page.screenshot({path:join(out,'02-plc-do-two-native-jobs-with-cursors.png'),animations:'disabled'});
 await plot.locator('[data-external-action="freeze"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.filter(n=>n.type==='externalPlot').some(n=>n.frozen?.length===2));
 const frozen=await page.evaluate(()=>window.mathboard.read().nodes.find(n=>n.type==='externalPlot'&&n.frozen?.length===2));
 assert.deepEqual(frozen.frozen.map(s=>s.jobId),[off.jobId,on.jobId]);
 assert.deepEqual(frozen.frozen.map(s=>s.result?.rawHash),[off.receipt.rawHash,on.receipt.rawHash]);
 assert.equal(starts.length,2);
 await page.locator('#status[data-state="ok"]').waitFor({timeout:15000});
 await page.reload();
 await page.waitForFunction(id=>window.mathboard?.read?.()?.nodes?.some(n=>n.id===id&&n.frozen?.length===2),frozen.id,{timeout:20000});
 await page.locator('[data-external-plot-mode="frozen"]').waitFor();
 assert.equal(starts.length,2,'reload must never run a local program');

 // Re-fit board after reload (auto-focus on the newly frozen card can pan bench off-screen).
 await page.locator('#fit').click();
 // Same circuit bench selects the independent .asc lesson, not the periodic 200 Hz 06 netlist.
 await bench.locator('[data-cb-circuit]').selectOption('06-asc');
 const asc=page.locator('.cb-bench[data-circuit-bench="06-asc"]');
 await asc.locator('[data-cb-result-status="snapshot"]').waitFor();
 const ascBasis=(await inspect()).ltResults[0].series;
 assert.equal(ascBasis.sourceId,'ltspice-06-asc');
 assert.equal(starts.length,2);
 await asc.locator('[data-cb-ltspice]').click();
 const nativeAsc=await waitNative('ltspice-06-asc',ascBasis.jobId);
 assert.equal(starts.length,3);assert.equal(starts[2].sourceId,'ltspice-06-asc');
 const m=Object.fromEntries(nativeAsc.receipt.meas.map(x=>[x.id,x]));
 for(const [id,expected,unit] of [['shortpeak',.59821254,'V'],['longpeak',2.8533958,'V'],['delay50',.00069314718,'s']]){
  assert.equal(m[id]?.unit,unit);assert.equal(m[id]?.source,'ltspice-log');
  assert.ok(Math.abs(m[id].value-expected)<expected*.003,id);
 }
 assert.ok(nativeAsc.receipt.sourceCount>25000&&nativeAsc.receipt.pointCount===1200);
 assert.equal(nativeAsc.receipt.end,.008);
 assert.notEqual(nativeAsc.receipt.templateHash,nativeAsc.receipt.netlistHash,'from actual .asc to generated deck');
 assert.equal(await asc.locator('[data-cb-measure]').count(),3);
 await page.screenshot({path:join(out,'03-rc-short-long-native-asc-measured.png'),animations:'disabled'});
 await page.locator('#status[data-state="ok"]').waitFor({timeout:15000});

 // The two real native jobs and their frozen values remain attached across a fresh load.
 await page.reload();
 await page.waitForFunction(id=>window.mathboard?.read?.()?.nodes?.find(n=>n.id===id)?.ltResults?.[0]?.series?.state==='completed',benchId);
 const afterReload=await page.evaluate(({bench,id})=>{
  const s=window.mathboard.read();
  return {nodes:s.nodes.map(n=>n.type),jobs:s.nodes.find(n=>n.id===id)?.frozen.map(x=>x.jobId),
   saved:s.nodes.find(n=>n.id===bench)?.ltResults?.[0]?.series?.jobId,hashes:s.nodes.find(n=>n.id===id)?.frozen.map(x=>x.result.rawHash)};
 },{bench:benchId,id:frozen.id});
 assert.deepEqual(afterReload.jobs,[off.jobId,on.jobId]);assert.deepEqual(afterReload.hashes,[off.receipt.rawHash,on.receipt.rawHash]);
 assert.equal(afterReload.saved,nativeAsc.jobId);assert.equal(starts.length,3);
 assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
 await writeFile(join(out,'circuit-lab-report.json'),JSON.stringify({mode:'new native Windows browser jobs, not snapshots or mocks',atomicTools,plcCards,glInfo,basis:{jobId:basis.jobId,result:basis.result},nativeVd:{on,off},nativeAsc,starts,afterReload,errors,outbound},null,2)+'\n');
 console.log('PASS native PLC DO A/B, 06 .asc + LOG, 3D, independent freeze and no reload/start fallback');
}catch(err){
 if(page){
  const diag=await page.evaluate(()=>({toast:document.querySelector('#toast')?.textContent,nodes:window.mathboard?.read?.()?.nodes?.length})).catch(()=>null);
  console.error('FAILURE_DIAG:',diag,'errors:',errors);
 }
 throw err;
}finally{
 await browser?.close().catch(()=>{});
 if(proc.exitCode===null&&proc.signalCode===null){const ex=once(proc,'exit');proc.kill('SIGTERM');await ex.catch(()=>{});}
}
