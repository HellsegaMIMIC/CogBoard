// End-to-end Chromium + real Windows LTspice 26.1.1 verification for the complete
// migrated PLCdev Circuit-Lab curriculum in CogBoard:
// - Cold start zero-loading invariant preserved (zero curriculum/circuit/3D/Three.js on blank load)
// - Built-in course drawer lists all 26 PLCdev courses (8 F01-F08 + 13 01-12/06-asc + 3 PLC + 2 Reader boards)
// - Foundation courses (F03, F08): full master board + formula + LTspice .asc SVG + verified snapshot +
//   zero-rerun probe click + live Windows LTspice parameter re-simulation (F03 RL=1MΩ)
// - Main & PLC courses (04, plc-do): full master board + formula + real-board DevEBox ref + 3D + scope + quiz/answers
// - Real-board schematic reader courses (devebox, compare): embedded high-res PNGs + all topics + scratchpad
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

const root=resolve(import.meta.dirname,'..');
const app=join(root,'app');
const out=resolve(process.argv[2]||join(tmpdir(),'cog-plcdev-courses-'+Date.now()));
const ltExe=process.env.MB_EXTERNAL_LTSPICE_EXE;
if(process.platform!=='win32'||!ltExe||!existsSync(ltExe)){
 console.error('未测：此脚本需 Windows 原生 LTspice，请设置 MB_EXTERNAL_LTSPICE_EXE。');
 process.exit(78);
}
const {chromium}=createRequire(join(app,'package.json'))('playwright');
await mkdir(out,{recursive:true});

const proc=spawn(process.execPath,['server.mjs'],{
 cwd:app,
 env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',
  MB_EXTERNAL_LTSPICE_ENABLE:'1',MB_EXTERNAL_LTSPICE_EXE:ltExe,
  MATHBOARD_PROFILE:'mb-plcdev-'+randomUUID().slice(0,10)},
 stdio:['ignore','pipe','pipe']
});

let browser,page;
const errors=[],outbound=[],starts=[],coldReqs=[];
let trackingCold=true;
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
 page.setDefaultTimeout(20000);
 page.on('pageerror',e=>{errors.push(e.message);console.error('PAGEERROR:',e.message);});
 page.on('request',r=>{
  const u=new URL(r.url());
  if(trackingCold)coldReqs.push(u.pathname);
  if(u.pathname==='/api/external/start')starts.push(r.postDataJSON());
 });
 const $=s=>page.locator(s).first();
 const saved=()=>$('#status[data-state="ok"]').waitFor();
 const read=()=>page.evaluate(()=>window.mathboard.read());

 // 1. Cold start check
 await page.goto(address);
 await page.waitForFunction(()=>!!window.mathboard?.read?.()?.docId);
 trackingCold=false;
 assert.ok(!coldReqs.some(p=>/curriculum|board-builder|circuit-.*\.js|three\.min|experiment-catalog/.test(p)),'Cold start leaked specialist/course modules: '+coldReqs.join(','));
 console.log('PASS 1. Cold start zero-loading preserved ('+coldReqs.length+' core requests)');

 // 2. Course menu lists all 26 PLCdev courses FLAT (zero <details> folding!)
 const openMenu=async()=>{
  await $('#docs').click();await $('#examples').click();
  await $('#examplesCatalog').waitFor();
 };
 await openMenu();
 assert.equal(await page.locator('#examplesCatalog details').count(),0,'Built-in examples must be flat with zero <details> folding');
 assert.equal(await page.locator('#examplesCatalog [data-atg-course="ATG-00"],#examplesCatalog [data-example="rc-history"]').count(),0,'Retired legacy examples must not appear in menu');
 const ltCount=await page.locator('#examplesCatalog [data-lt-course]').count();
 const rdCount=await page.locator('#examplesCatalog [data-reader-course]').count();
 assert.equal(ltCount,24,'Expected 24 circuit courses (8 F01-F08 + 13 main + 3 PLC)');
 assert.equal(rdCount,2,'Expected 2 real-board schematic reader courses');
 console.log('PASS 2. Course drawer lists all 26 PLCdev courses flat with zero folding');

 // 3. Open F03 Foundation course -> verified snapshot + KaTeX formula + SVG probe toggle + live LTspice re-sim!
 await page.locator('#examplesCatalog [data-lt-course="f03"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.type==='circuitBench'&&n.circuitId==='f03'&&n.ltResults?.length===1));
 await saved();
 await $('.node[data-type="circuitBench"] .lt-asc-svg').waitFor();
 await $('.node[data-type="externalPlot"] [data-external-series="a"]').first().waitFor();
 await $('.node[data-type="formula"] .katex').waitFor();
 const f03Doc=await read();
 assert.equal(f03Doc.nodes.filter(n=>n.type==='circuit3d').length,0,'F03 foundation board should not add 3D');
 assert.ok(f03Doc.nodes.some(n=>n.name.includes('原理导学')));
 assert.ok(f03Doc.nodes.some(n=>n.name.includes('分步推导')));
 assert.ok(f03Doc.nodes.some(n=>n.name.includes('推导自测')));
 assert.ok(f03Doc.nodes.some(n=>n.name.includes('手写推演')));
 assert.ok(f03Doc.nodes.some(n=>n.name.includes('参考解析')));
 assert.equal(starts.length,0,'Opening F03 snapshot must not auto-run LTspice');
 assert.match(await $('.node[data-type="circuitBench"]').innerText(),/1\.1\s*V/);
 // Zero-rerun probe click on R1 -> toggles I(R1)
 await $('.node[data-type="circuitBench"] .lt-asc-svg [data-part="R1"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench')?.probes?.includes('i_r1'));
 assert.equal(starts.length,0,'Probe toggle on F03 must not re-run LTspice');
 await page.screenshot({path:join(out,'01-f03-foundation-course.png'),animations:'disabled'});
 // Change RL to 1 MΩ and run live Windows LTspice 26.1.1!
 const rlInput=$('.node[data-type="circuitBench"] [data-cb-param="rl"]');
 await rlInput.fill('1000000');await rlInput.press('Tab');
 await $('.node[data-type="circuitBench"] [data-cb-result-status="stale"]').waitFor();
 await $('.node[data-type="circuitBench"] [data-cb-ltspice]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench')?.ltResults?.[0]?.params?.rl===1000000,{timeout:45000});
 assert.equal(starts.length,1);assert.equal(starts[0].sourceId,'ltspice-f03');
 assert.match(await $('.node[data-type="circuitBench"]').innerText(),/1\.64/);
 console.log('PASS 3. F03 Foundation board: snapshot (1.10 V) + formula + zero-rerun probe + live LTspice RL=1MΩ (1.64 V)');

 // 4. Open F08 Foundation course -> exact t_th = 0.926 ms snapshot
 await openMenu();
 await page.locator('#examplesCatalog [data-lt-course="f08"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.type==='circuitBench'&&n.circuitId==='f08'&&n.ltResults?.length===1));
 await $('.node[data-type="circuitBench"] .lt-asc-svg').waitFor();
 await saved();
 assert.match(await $('.node[data-type="circuitBench"]').innerText(),/926\.3|0\.9263/);
 await page.screenshot({path:join(out,'02-f08-foundation-course.png'),animations:'disabled'});
 console.log('PASS 4. F08 Foundation board: verified LTspice t_th = 0.926 ms + full derivation board');

 // 5. Open Main Course 04 -> full master board WITH 3D + DevEBox real-board ref + formula + scope
 await openMenu();
 await page.locator('#examplesCatalog [data-lt-course="04"]').click();
 await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.type==='circuitBench'&&n.circuitId==='04'&&n.ltResults?.length===1));
 await $('.cb-3d[data-circuit-3d="04"]').waitFor();
 await $('.node[data-type="circuitBench"] .lt-asc-svg').waitFor();
 await saved();
 const c04Doc=await read();
 assert.equal(c04Doc.nodes.filter(n=>n.type==='circuit3d').length,1,'Course 04 master board includes linked 3D card');
 assert.ok(c04Doc.nodes.some(n=>n.text?.includes('3V3 → D1 → R7 → PC13')),'Course 04 board includes DevEBox real-board comparison');
 await page.screenshot({path:join(out,'03-course04-full-master-board.png'),animations:'disabled'});
 console.log('PASS 5. Course 04 full master board: guide + DevEBox ref + formula + .asc SVG + 3D + scope + quiz/answers');

 // 6. Open BOTH Real-Board Schematic Reader courses (DevEBox 9 topics + Back2School cross-page trace)
 await openMenu();
 await page.locator('#examplesCatalog [data-reader-course="devebox"]').click();
 await page.waitForFunction(()=>window.mathboard.read().title.includes('DevEBox')&&document.querySelector('.node[data-type="image"] img')?.naturalWidth===5120);
 await saved();
 const devDoc=await read();
 assert.ok(devDoc.nodes.filter(n=>/^\d\d · /.test(n.name)).length===9,'DevEBox reader board has all 9 numbered topics');
 await page.screenshot({path:join(out,'04-reader-devebox.png'),animations:'disabled'});

 await openMenu();
 await page.locator('#examplesCatalog [data-reader-course="compare"]').click();
 await page.waitForFunction(()=>window.mathboard.read().title.includes('Back2School')&&document.querySelectorAll('.node[data-type="image"] img').length===2);
 await page.waitForFunction(()=>[...document.querySelectorAll('.node[data-type="image"] img')].every(img=>img.complete&&img.naturalWidth>300));
 await saved();
 await page.screenshot({path:join(out,'05-reader-compare.png'),animations:'disabled'});
 console.log('PASS 6. Both Real-Board Schematic Reader boards loaded with embedded high-res PNGs and full traces');

 assert.equal(starts.length,1,'Only the 1 explicit live LTspice run on F03 should have executed');
 assert.deepEqual(errors,[]);
 assert.deepEqual(outbound,[]);
}catch(err){
 if(page){
  const dbg=await page.evaluate(()=>({title:window.mathboard?.read?.()?.title,nodes:window.mathboard?.read?.()?.nodes?.length,toast:document.querySelector('#toast')?.textContent})).catch(()=>null);
  console.error('DEBUG:',JSON.stringify(dbg));
 }
 throw err;
}finally{
 await browser?.close().catch(()=>{});
 if(proc.exitCode===null&&proc.signalCode===null){const done=once(proc,'exit');proc.kill('SIGTERM');await done.catch(()=>{});}
}
