// End-to-end Chromium + real Windows LTspice 26.1.1 verification for Route B:
// - Interactive .asc SVG topology + zero-rerun probe toggling (V + I dual axis)
// - 3D board parameter parity fixes on 04, 11, 12 + LTspice probe-driven 3D updates
// - 01A / 01C built-in courses loading verified LTspice dual-node RC snapshots
// - Controlled workspace .asc combo (2 cards, no 3D), live native simulation,
//   and Ctrl+S file-watch SVG refresh + stale prompt without auto-running LTspice.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

const root=resolve(import.meta.dirname,'..');
const app=join(root,'app');
const out=resolve(process.argv[2]||join(tmpdir(),'cog-routeb-browser-'+Date.now()));
const ltExe=process.env.MB_EXTERNAL_LTSPICE_EXE;
if(process.platform!=='win32'||!ltExe||!existsSync(ltExe)){
 console.error('未测：此脚本需 Windows 原生 LTspice，请设置 MB_EXTERNAL_LTSPICE_EXE。');
 process.exit(78);
}
const {chromium}=createRequire(join(app,'package.json'))('playwright');
await mkdir(out,{recursive:true});
const wsDir=await mkdtemp(join(tmpdir(),'cog-routeb-ws-'));
const proc=spawn(process.execPath,['server.mjs'],{
 cwd:app,
 env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',
  MB_EXTERNAL_LTSPICE_ENABLE:'1',MB_EXTERNAL_LTSPICE_EXE:ltExe,MB_CIRCUITS_DIR:wsDir,
  MATHBOARD_PROFILE:'mb-routeb-'+randomUUID().slice(0,10)},
 stdio:['ignore','pipe','pipe']
});

let browser,page;
const errors=[],outbound=[],starts=[];
try{
 const address=await new Promise((ok,no)=>{
  const t=setTimeout(()=>no(Error('Server start timeout')),18000);
  let buf='';
  proc.stdout.setEncoding('utf8').on('data',d=>{buf+=d;const m=buf.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(t);ok(m[0]);}});
  proc.once('exit',c=>{clearTimeout(t);no(Error('Server exited '+c));});
 });
 const allowed=new URL(address).origin;
 browser=await chromium.launch({
  headless:true,
  ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']
 });
 const ctx=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:1000},serviceWorkers:'block'});
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin===allowed||['data:','blob:'].includes(u.protocol))return r.continue();
  outbound.push(u.origin);return r.abort();
 });
 page=await ctx.newPage();
 page.setDefaultTimeout(18000);
 page.on('pageerror',e=>{errors.push(e.message);console.error('PAGEERROR:',e.message);});
 page.on('request',r=>{
  const u=new URL(r.url());
  if(u.pathname==='/api/external/start')starts.push(r.postDataJSON());
 });
 const $=s=>page.locator(s).first();
 const saved=()=>$('#status[data-state="ok"]').waitFor();
 const read=()=>page.evaluate(()=>window.mathboard.read());

 await page.goto(address);
 await page.waitForFunction(()=>!!window.mathboard?.read?.()?.docId);

 // 1. Insert PLC DO -> real interactive .asc SVG + click L1 probe toggles I(L1) with ZERO re-run!
 await $('#experimentsBtn').click();
 await $('[data-circuit-combo="plc-do"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===3);
 const bench=$('.node[data-type="circuitBench"]');
 const plot=$('.node[data-type="externalPlot"]');
 await bench.locator('[data-cb-schematic] .lt-asc-svg').waitFor();
 await plot.locator('[data-external-series="a"]').first().waitFor();
 assert.equal(starts.length,0,'opening snapshot must not run LTspice');
 assert.equal(await plot.locator('.ex-grid text').filter({hasText:'A'}).count(),0,'initially only V probes shown');
 await bench.locator('[data-cb-schematic] .lt-asc-svg [data-part="L1"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench')?.probes?.includes('i_l1'));
 assert.equal(starts.length,0,'toggling probe must not re-run LTspice');
 await page.waitForFunction(()=>document.querySelector('.node[data-type="externalPlot"]')?.innerText.includes('I(L1)'));
 await page.screenshot({path:join(out,'01-plc-do-interactive-probe.png'),animations:'disabled'});
 console.log('PASS 1. PLC DO interactive .asc SVG + click L1 toggles I(L1) with zero re-run');

 // 2. Verify 3D parameter parity fixes on 12, 11, 04 (no NaNNaN, no R1 —, dual branches on 04)
 const check3dTags=async(caseId,mustHave,mustNotHave)=>{
  await bench.locator('[data-cb-circuit]').selectOption(caseId);
  await page.locator(`.cb-3d[data-circuit-3d="${caseId}"]`).waitFor();
  await bench.locator('[data-cb-schematic] .lt-asc-svg').waitFor();
  await page.waitForTimeout(300);
  const tagText=await page.locator('.cb-3d .cb-3d-tags').innerText();
  for(const s of mustHave)assert.ok(tagText.includes(s),`3D ${caseId} missing "${s}" in "${tagText}"`);
  for(const s of mustNotHave)assert.ok(!tagText.includes(s),`3D ${caseId} unexpectedly has "${s}" in "${tagText}"`);
 };
 await check3dTags('12',['Y1','8 MHz','C10','22 pF','Vtest'],['NaN','RTC','32768','—']);
 await check3dTags('11',['R1','50.596 Ω','C1','L1'],['NaN','—']);
 await check3dTags('04',['R7','510 Ω','Bsink','Rsource','Bsource'],['NaN','—']);
 await page.screenshot({path:join(out,'02-case04-dual-branch-3d-and-asc.png'),animations:'disabled'});
 console.log('PASS 2. 3D boards on 12, 11, 04 fixed (exact values, zero NaN, synchronized titles)');

 // 3. Verify 01A and 01C open in LTspice mode with verified snapshot & .asc schematic
 for(const idx of [0,2]){
  await $('#docs').click();await $('#examples').click();
  await page.locator(`[data-course="${idx}"]`).click();
  await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.type==='rc'&&n.ltspice===true&&n.ltResults?.length===1));
  await saved();
  const rcText=await $('.mb-rc').innerText();
  assert.match(rcText,/已取得完整 LTspice 结果/);
  assert.ok(await $('.mb-rc img[src*="ltspice-dual-rc-schematic.svg"]').count()===1);
 }
 assert.equal(starts.length,0,'opening 01A/01C must use verified snapshot without running LTspice');
 console.log('PASS 3. Courses 01A and 01C open with verified LTspice dual-node snapshot & .asc diagram');

 // 4. Insert Workspace .asc combo (2 cards, 1 wire, no 3D) -> native run -> external Ctrl+S triggers live SVG refresh + stale prompt without auto-run!
 await $('#docs').click();await $('#new').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===0);
 await $('#experimentsBtn').click();
 await $('[data-exp-workspace-asc]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===2&&window.mathboard.read().edges.length===1);
 const wsNodes=(await read()).nodes;
 assert.equal(wsNodes.filter(n=>n.type==='circuit3d').length,0,'custom .asc combo defaults to 2 cards without 3D');
 const wsBench=$('.node[data-type="circuitBench"]');
 await wsBench.locator('[data-cb-schematic] .lt-asc-svg').waitFor();
 assert.ok((await wsBench.locator('[data-cb-schematic]').innerText()).includes('10k'));
 assert.equal(starts.length,0);
 // Explicit click to run real Windows LTspice on rc-starter.asc
 await wsBench.locator('[data-cb-ltspice]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench')?.ltResults?.[0]?.series?.state==='completed',{timeout:45000});
 assert.equal(starts.length,1);assert.equal(starts[0].sourceId,'ltspice-workspace');
 await $('.node[data-type="externalPlot"] [data-external-series="a"]').first().waitFor();
 await page.screenshot({path:join(out,'03-workspace-asc-live-run.png'),animations:'disabled'});
 // Simulate user editing rc-starter.asc in LTspice and pressing Ctrl+S (10k -> 33k)
 const ascPath=join(wsDir,'rc-starter.asc');
 const origAsc=await readFile(ascPath,'utf8');
 await writeFile(ascPath,origAsc.replace('SYMATTR Value 10k','SYMATTR Value 33k'));
 await page.waitForFunction(()=>document.querySelector('[data-cb-schematic]')?.innerText.includes('33k'),{timeout:8000});
 await wsBench.locator('.lt-dirty-banner').waitFor({timeout:8000});
 assert.equal(starts.length,1,'Ctrl+S save must refresh SVG and prompt, NEVER auto-run LTspice');
 await page.screenshot({path:join(out,'04-workspace-asc-saved-stale.png'),animations:'disabled'});
 console.log('PASS 4. Workspace .asc 2-card combo: live LTspice run + Ctrl+S SSE SVG refresh + explicit re-run prompt');

 assert.deepEqual(errors,[]);
 assert.deepEqual(outbound,[]);
}catch(err){
 if(page){
  const dbg=await page.evaluate(()=>({docId:window.mathboard?.read?.()?.docId,nodes:window.mathboard?.read?.()?.nodes?.map(n=>({type:n.type,circuitId:n.circuitId,ascFile:n.ascFile})),edges:window.mathboard?.read?.()?.edges?.length,toast:document.querySelector('#toast')?.textContent,popHidden:document.querySelector('#pop')?.hidden})).catch(()=>null);
  console.error('DEBUG STATE:',JSON.stringify(dbg));
 }
 throw err;
}finally{
 await browser?.close().catch(()=>{});
 if(proc.exitCode===null&&proc.signalCode===null){const done=once(proc,'exit');proc.kill('SIGTERM');await done.catch(()=>{});}
 await rm(wsDir,{recursive:true,force:true}).catch(()=>{});
}
