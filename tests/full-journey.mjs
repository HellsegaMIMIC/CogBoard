import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
const root=join(import.meta.dirname,'..'),app=join(root,'app');
const out=process.argv[2]||join(root,'evidence-journey');
await mkdir(out,{recursive:true});
const {chromium}=createRequire(join(app,'package.json'))('playwright');
const proc=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1'},stdio:['ignore','pipe','inherit']});
const result={platform:process.platform,node:process.version,checks:[],errors:[],external:[]};
let browser;
try{
 const url=await new Promise((ok,no)=>{
  const clock=setTimeout(()=>no(Error('listener not ready')),12000);let buf='';
  proc.stdout.setEncoding('utf8').on('data',s=>{buf+=s;const match=buf.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(clock);ok(match[0]);}});
 });
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-background-networking']});
 result.chromium=browser.version();
 const ctx=await browser.newContext({viewport:{width:1560,height:960},serviceWorkers:'block'});
 await ctx.route('**/*',r=>{if(r.request().url().startsWith(url)||/^(blob|data):/.test(r.request().url()))return r.continue();result.external.push(r.request().url());return r.abort()});
 const p=await ctx.newPage();p.setDefaultTimeout(17000);p.on('pageerror',e=>result.errors.push(e.message));
 await p.goto(url);await p.waitForFunction(()=>!!window.mathboard?.read);
 const s=()=>p.evaluate(()=>mathboard.read());
 const calc=()=>p.evaluate(()=>mathboard.state());
 const box=()=>p.locator('#board').boundingBox();
 const q=x=>p.locator(x).first();
 const click=async x=>q(x).click();
 const mark=async (label,more={})=>{result.checks.push({label,...more});await p.screenshot({path:join(out,('0'+result.checks.length).slice(-2)+'.png')});};
 const selectSpace=async id=>{
  if(!await q('#workspacePreset').isVisible())await click('#workspaceSettings');
  await q('#workspacePreset').selectOption(id);
  assert.equal(await p.evaluate(()=>mathboard.workspace().id),id);
 };
 const add=async(type,xy,{source,edit=false}={})=>{
  const before=await s();const pinned=q('#tools [data-create-id="'+type+'"]');
  if(await pinned.isVisible())await pinned.click();
  else{
   if(!await q('#toolSearch').isVisible())await click('#moreTools');
   await q('#toolSearch').fill(type);await click('#pop [data-create-id="'+type+'"]:visible');
  }
  await p.waitForFunction(t=>document.querySelector('#board')?.dataset.tool===t,type);
  const b=await box();await p.mouse.click(b.x+Math.min(xy[0],b.width-95),b.y+Math.min(xy[1],b.height-110));
  if(edit){await q('#editor[open]').waitFor();if(source!==undefined)await q('#source').fill(source);await click('#accept');await q('#editor[open]').waitFor({state:'hidden'});}
  await p.waitForFunction(n=>mathboard.read().nodes.length>n,before.nodes.length);
  return (await s()).nodes.find(n=>!before.nodes.some(x=>x.id===n.id));
 };
 const focus=async(id)=>{
  const row=q('[data-layer="'+id+'"] .body');
  if(!await row.isVisible())await click('#leftToggle');
  await row.click();
  if(!await q('#right').isVisible())await click('#rightToggle');
 };
 const note=await add('text',[150,120],{source:'猜想：改变矩阵仅改变投影，不改变 B 节点电压。',edit:true});
 await selectSpace('functions');
 const plot=await add('functionPlot',[566,130],{edit:true});
 const f=(await calc()).nodes.find(n=>n.id===plot.id);
 assert.equal(plot.expr??plot.curves?.[0]?.source,'sin(x)');
 await mark('同板写猜想与插入 sin(x)',{note:note.id,plot:plot.id,samples:f.samples});
 await selectSpace('circuit');
 const rc=await add('rc',[385,430]);
 if(!await q('#workspacePanel').isVisible())await click('#workspaceSettings');
 assert.equal(await q('#tools [data-create-id=T1]').count(),0);
 await q('#workspaceAddTool').selectOption('matrix');
 await click('#workspacePin');
 const matrix=await add('matrix',[876,340],{edit:true});
 const view=await add('vectorPlot',[1210,365],{edit:true});
 await focus(view.id);
 await q('#input-vector').selectOption(rc.id+'.value');
 await q('#input-matrix').selectOption(matrix.id+'.value');
 await p.waitForFunction(id=>mathboard.read().edges.filter(e=>e.to.startsWith(id+'.')).length===2,view.id);
 const state=await calc();assert.deepEqual(state.nodes.find(n=>n.id===rc.id).value,[1,0]);
 assert.deepEqual(state.nodes.find(n=>n.id===view.id).Av,[2,1]);
 await mark('电路空间临时加入矩阵和向量图，接入两个真实端口',{rc:rc.id,matrix:matrix.id,projection:[2,1]});
 const b=await box();
 await click('#ink-pen');await p.mouse.move(b.x+70,b.y+320);await p.mouse.down();await p.mouse.move(b.x+155,b.y+335,{steps:8});await p.mouse.up();
 await p.waitForFunction(()=>mathboard.read().ink?.strokes.length===1);
 const old=await s();
 await click('#fit');
 const beforeWave=(await s()).nodes.length;
 if(!await q('#tools [data-create-id=waveform]').isVisible())await selectSpace('circuit');
 await click('#tools [data-create-id=waveform]');
 // This catalog file action chooses a local file; no medical/device simulated data.
 await p.waitForFunction(()=>document.getElementById('toolFile').accept.includes('.csv'));
 await q('#toolFile').setInputFiles(join(app,'tests','fixtures','synthetic-rc-trace.csv'));
 await p.waitForFunction(n=>mathboard.read().nodes.length>n,beforeWave);
 const wave=(await s()).nodes.find(n=>n.type==='waveform');
 assert.equal(wave.snapshot.source.kind,'synthetic');
 assert.equal(wave.snapshot.samples.length,5);
 assert.equal(wave.snapshot.samples[2][1],.19245008972987523);
 await click('#fit');await selectSpace('notes');await p.keyboard.press('Escape');
 await q('#status[data-state=ok]').waitFor();
 const saved=await s();assert.deepEqual(saved.ink.strokes[0],old.ink.strokes[0]);
 await p.reload();await p.waitForFunction(()=>!!window.mathboard?.read);
 const restored=await s();
 assert.deepEqual(restored.nodes,saved.nodes);assert.deepEqual(restored.edges,saved.edges);assert.deepEqual(restored.ink,saved.ink);
 assert.equal(await p.evaluate(()=>mathboard.workspace().id),'notes');
 const title=q('#title');await title.fill('继续验证 · 白板不依赖工具栏');await title.press('Enter');await q('#status[data-state=ok]').waitFor();
 assert.equal((await s()).title,'继续验证 · 白板不依赖工具栏');
 assert.deepEqual(result.errors,[]);assert.deepEqual(result.external,[]);
 await writeFile(join(out,'before-reopen.json'),JSON.stringify(saved,null,2));
 await writeFile(join(out,'after-reopen.json'),JSON.stringify(restored,null,2));
 await mark('合成测量快照与手写、原函数并存，收起工具，重开并继续编辑',{sameNodes:saved.nodes.length,links:saved.edges.length,strokes:saved.ink.strokes.length});
}finally{
 await writeFile(join(out,'journey.json'),JSON.stringify(result,null,2));
 await browser?.close();const ended=once(proc,'exit');if(proc.exitCode===null){proc.kill();await ended;}
}
