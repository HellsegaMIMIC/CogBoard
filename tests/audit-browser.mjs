// Independent browser QA. Only actual UI and the read-only diagnostics are used.
// No production changes, no user profiles, no external URLs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { platform, arch } from 'node:os';

const root=resolve(process.env.MB_AUDIT_ROOT||resolve(import.meta.dirname,'..'));
const app=join(root,'app');
const out=resolve(process.env.MB_ARCH_EVIDENCE||join(root,'evidence-arch'));
const profile='arch-audit-'+randomUUID();
const requested=new Set(process.argv.slice(2).length?process.argv.slice(2):['V01','V02','V03','V07','V08','V09','V10']);
const {chromium}=createRequire(join(app,'package.json'))('playwright');
await mkdir(out,{recursive:true});
const result={version:JSON.parse(await readFile(join(app,'package.json'),'utf-8')).version,environment:{node:process.version,OS:platform(),architecture:arch(),
  network:'loopback only',Python:'disabled',profiles:'isolated ephemeral browser; no user storage',date:new Date().toISOString()},
  cases:[],browserErrors:[],serverOutput:[],pages:[]};
const server=spawn(process.execPath,['server.mjs'],{cwd:app,
  env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:profile,MB_DISABLE_PYTHON:'1'},
  stdio:['ignore','pipe','pipe']});
server.stderr.on('data',d=>result.serverOutput.push(String(d)));
let browser,base,origin;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const commit=async(label,run)=>{
 const evidence={label};
 try{evidence.result=await run();evidence.status='通过'}
 catch(e){evidence.status='失败';evidence.error=e.message;evidence.trace=e.stack?.split('\n').slice(0,4).join('\n')}
 result.cases.push(evidence);
 console.log(evidence.status,label,evidence.error??'');
 return evidence;
};
const waitForLoad=p=>p.waitForFunction(()=>!!window.mathboard?.read()?.docId,{},{timeout:20000});
const read=p=>p.evaluate(()=>window.mathboard.read());
const saved=p=>p.locator('#status[data-state="ok"]').waitFor({timeout:6500});
const sceneContent=scene=>[scene.nodes,scene.edges,scene.ink,scene.study];
const chooseDownload=async (p,sel)=>{
 const event=p.waitForEvent('download',{timeout:4500});
 await p.locator(sel).first().click({timeout:3500});
 const file=await event;
 return readFile(await file.path());
};
const fixture=await readFile(join(root,'board','01','01C.json'));
const parsed=JSON.parse(fixture);
const upload=async (p,bytes=fixture,name='audit.json')=>
 p.locator('#jsonFile').setInputFiles({name,mimeType:'application/json',buffer:bytes});
const portableError=p=>p.locator('#missingToolDialog');

const computeRequests=x=>x.filter(r=>r.method==='POST'&&/science|compute|calculate/i.test(r.path));
const advanced=r=>r.resource==='script'&&/(?:^|\/)(?:optional-rc|rc-tool(?:-ui)?|atg-(?:math|proof|compute|runtime|ui|courses|combinations|witness)|math-compute|compute-ui|waveform-tool(?:-ui)?)(?:[.\-/]|$)/i.test(r.path);
const rcModule=r=>/(?:^|\/)(?:rc-tool|optional-rc)(?:[.\-/]|$)/.test(r.path);
async function observe(name,{blocked=()=>false,viewport={width:1366,height:768}}={}){
 const context=await browser.newContext({viewport,acceptDownloads:true,locale:'zh-CN',serviceWorkers:'block'});
 const network=[];
 result.pages.push({name,network});
 await context.route('**/*',async route=>{
  const q=route.request(),u=new URL(q.url());
  const r={path:u.pathname,method:q.method(),resource:q.resourceType()};
  if(u.protocol==='blob:'||u.protocol==='data:')return route.continue();
  network.push(r);
  if(u.origin!==origin){r.block='external';return route.abort()}
  if(blocked(r)){r.block='simulated missing tool asset';return route.fulfill({status:404,body:'Missing QA tool'})}
  await route.continue();
 });
 context.on('response',res=>{
  const u=new URL(res.url());
  const r=network.findLast(r=>r.path===u.pathname&&!r.status);
  if(r)r.status=res.status();
 });
 const page=await context.newPage();
 page.setDefaultTimeout(18000);
 page.on('pageerror',e=>result.browserErrors.push({name,error:e.message}));
 return {context,page,network,next:name=>{
   const log={name,network:[]};
   result.pages.push(log);
   return log;
 }};
}
async function cold(){
 const {context,page,network}=await observe('cold');
 try{
  const d=await context.newCDPSession(page);
  await d.send('Network.enable');await d.send('Network.setCacheDisabled',{cacheDisabled:true});
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  assert.equal((await read(page)).nodes.length,0);
  const cold=network.filter(r=>r.resource==='script');
  await writeFile(join(out,'cold-modules.json'),JSON.stringify(cold,null,2)+'\n');
  await page.screenshot({path:join(out,'V03-cold.png')});
  assert.deepEqual(computeRequests(network),[]);
  const actual=cold.filter(advanced).map(r=>r.path);
  assert.equal(actual.length,0,'纯笔记请求专业实现：'+actual.join(', '));
  return {uniqueModules:[...new Set(cold.map(r=>r.path))].sort(),computationPostCount:computeRequests(network).length,cacheDisabled:true};
 }finally{await context.close()}
}

const pointBox=async page=>{
 const b=await page.locator('#board').boundingBox();assert.ok(b);return b;
};
const mousePath=async (p,points,steps=6)=>{
 await p.mouse.move(...points[0]);await p.mouse.down();
 for(const q of points.slice(1))await p.mouse.move(q[0],q[1],{steps});
 await p.mouse.up();
};
const showMore=async p=>{
 if(!await p.locator('#toolSearch').isVisible())await p.locator('#moreTools').click();
};
async function add(p,type,xy,{source,label}={}){
 const before=await read(p),menu=p.locator('#pop');
 const onBar=p.locator('#tools [data-tool="'+type+'"]:visible').first();
 if(await onBar.isVisible())await onBar.click();
 else{
  await showMore(p);
  if(await p.locator('#toolSearch').isVisible())await p.locator('#toolSearch').fill(label??type);
  await menu.locator('[data-create-id="'+type+'"]:visible,[data-tool="'+type+'"]:visible').first().click();
 }
 const b=await pointBox(p),existing=new Set(before.nodes.map(n=>n.id));
 if((await read(p)).nodes.length===before.nodes.length)
    await p.mouse.click(b.x+xy[0],b.y+xy[1]);
 const edit=p.locator('#editor');
 if(['scalar','text','functionPlot','matrix','vectorPlot'].includes(type)){
  try{await edit.waitFor()}catch(e){throw Error('Opening '+type+' editor: '+await p.locator('#toast').innerText().catch(()=>'-')+'; '+e.message)}
 }
 if(await edit.isVisible()){
  if(source!==undefined)await p.locator(type==='scalar'?'#computeSource':'#source').fill(source);
  await p.locator('#accept').click();await edit.waitFor({state:'hidden'});
 }
 await p.waitForFunction(n=>window.mathboard.read().nodes.length===n,before.nodes.length+1);
 const item=(await read(p)).nodes.find(n=>!existing.has(n.id));
 assert.equal(item.type,type);
 return item.id;
}
const el=(p,id)=>p.locator('.node[data-id="'+id+'"]');
const scalar=p=>p.evaluate(()=>window.mathboard.state()).then(s=>s.nodes.filter(n=>n.type==='double'));
const value=n=>typeof n.value==='number'?n.value:n.value?.value??n.result?.value??n.readout?.value;
async function basic(){
 const {context,page,network}=await observe('V01 without professional modules or AI service',{blocked:r=>advanced(r)||r.path.startsWith('/bridge/')});
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  const board=await pointBox(page);
  const note=await add(page,'text',[440,190],{source:'先写猜想，再去验证。',label:'文字'});
  const x=board.x+192,y=board.y+265;
  await page.getByTestId('ink-pen').click();
  await mousePath(page,[[x,y],[x+45,y+7]]);
  const t=await context.newCDPSession(page);
  const pen=async(type,x,y,buttons,force)=>t.send('Input.dispatchMouseEvent',{type,pointerType:'pen',button:'left',buttons,force,x,y,clickCount:1});
  await pen('mousePressed',x,y+62,1,.23);await pen('mouseMoved',x+15,y+67,1,.52);
  await pen('mouseMoved',x+53,y+67,1,.84);await pen('mouseReleased',x+53,y+67,0,0);
  const pending=await read(page);
  const strokes=pending.ink.strokes;
  assert.equal(strokes.length,2);
  assert.deepEqual(strokes.map(a=>a.input),['mouse','pen']);
  assert.equal(pending.nodes.length,1,'Unconfirmed ink became a calculation node');
  await page.locator('#ink-lasso').click();
  await mousePath(page,[[x-13,y-14],[x+68,y-14],[x+68,y+23],[x-13,y+23],[x-13,y-14]]);
  await page.locator('#ink-attach').click();
  const mark=el(page,note).locator('.note-text');
  const inkTarget=await mark.boundingBox();assert.ok(inkTarget);
  await page.mouse.click(inkTarget.x+inkTarget.width/2,inkTarget.y+inkTarget.height/2);
  const attached=await read(page);
  assert.equal(attached.ink.strokes[0].attachment?.targetId,note);
  await page.keyboard.press('Escape');
  const m=await mark.boundingBox();assert.ok(m);
  await mousePath(page,[[m.x+m.width/2,m.y+m.height/2],[m.x+m.width/2-30,m.y+m.height/2+55]]);
  const moved=await read(page);
  assert.notDeepEqual(moved.ink.strokes[0].transform,attached.ink.strokes[0].transform);
  assert.deepEqual(moved.ink.strokes[0].points,attached.ink.strokes[0].points);
  assert.deepEqual(moved.ink.strokes[1],attached.ink.strokes[1]);
  await page.locator('#undo').click();
  assert.deepEqual((await read(page)).ink.strokes[0],attached.ink.strokes[0]);
  await page.locator('#redo').click();
  assert.deepEqual((await read(page)).ink.strokes[0],moved.ink.strokes[0]);
  await page.getByTestId('ink-pen').click();
  await page.locator('#ink-eraser').click();
  await mousePath(page,[[x+48,y+62],[x+56,y+71]]);
  assert.deepEqual((await read(page)).ink.strokes.map(n=>n.id),[moved.ink.strokes[0].id]);
  await page.keyboard.press('Escape');
  await page.locator('#undo').click();
  assert.deepEqual((await read(page)).ink.strokes,moved.ink.strokes);
  await saved(page);
  await page.locator('#boardMenu').click();
  const png=await chooseDownload(page,'#pngAll, #exportPng, #png, #pop button:has-text("导出 PNG")');
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  await writeFile(join(out,'V01-pen-test.png'),png);
  await page.reload({waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  assert.deepEqual(sceneContent(await read(page)),sceneContent(moved));
  assert.deepEqual(computeRequests(network),[]);
  await page.screenshot({path:join(out,'V01-reopen.png')});
  return {strokes:strokes.map(s=>({input:s.input,points:s.points.length})),target:note,PNG:digest(png),movedUndoRedo:true,stableAfterRefresh:true,physicalPen:'未测',
    eraserUndo:true,notAsserted:'人工转写和选区 MCP 另见原测试，不计为此环节通过'};
 }finally{await context.close()}
}

async function drafts(){
 const {context,page}=await observe('V01 manual draft without AI',{blocked:r=>r.path.startsWith('/bridge/')});
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:25000});await waitForLoad(page);await saved(page);
  if(await page.locator('#blank').isVisible())await page.locator('#blank').click();
  const b=await pointBox(page),x=b.x+300,y=b.y+280;
  await page.getByTestId('ink-pen').click();
  await mousePath(page,[[x,y],[x+50,y+8],[x+79,y+20]]);
  await page.locator('#ink-lasso').click();
  await mousePath(page,[[x-14,y-18],[x+99,y-18],[x+99,y+42],[x-14,y+42],[x-14,y-18]]);
  const baseline=await read(page);assert.equal(baseline.nodes.length,0);
  await page.locator('#ink-transcribe').click();
  await page.locator('#inkDraftType').selectOption('matrix');
  await page.locator('#inkDraftRaw').fill('2,1\n1,2');
  await page.locator('#inkAccept:enabled').waitFor();
  assert.equal((await read(page)).nodes.length,0,'未经人工确认不得产生计算对象');
  await page.screenshot({path:join(out,'V01-pending-transcription.png')});
  await page.locator('#inkAccept').click();
  await page.waitForFunction(()=>window.mathboard.read().nodes.length===1);
  const done=await read(page);
  assert.deepEqual(done.nodes[0].rows,[[2,1],[1,2]]);
  assert.equal(done.ink.sources[0].confirmedBy,'user');
  assert.deepEqual(done.ink.strokes,baseline.ink.strokes);
  return {unconfirmed:baseline.nodes.length,confirmed:done.nodes[0].rows,source:done.ink.sources[0],rawUnchanged:true};
 }finally{await context.close();}
}
async function fullWalk(){
 const {context,page,network}=await observe('00 complete notebook-authoring workflow',{viewport:{width:1920,height:1080}});
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  if(await page.locator('#blank').isVisible())await page.locator('#blank').click();
  const activate=preset=>page.locator('#workspaceSettings').click().then(()=>page.locator('#workspacePreset').selectOption(preset)).then(()=>page.keyboard.press('Escape'));
  const initial=await add(page,'text',[165,125],{source:'猜想：B 节点先升后降。把模型与合成采样放在同一张白板上对照。'});
  await activate('functions');
  const graph=await add(page,'functionPlot',[610,195],{label:'函数图'});
  await activate('circuit');
  const rc=await add(page,'rc',[370,596],{label:'双节点 RC'});
  const matrix=await add(page,'matrix',[1100,193],{label:'矩阵'});
  const plot=await add(page,'vectorPlot',[1070,565],{label:'向量变换'});
  await el(page,rc).locator('[data-compute-output="value"]').click();
  await el(page,plot).locator('[data-compute-input="vector"]').click();
  await el(page,matrix).locator('[data-compute-output="value"]').click();
  await el(page,plot).locator('[data-compute-input="matrix"]').click();
  const connected=await read(page);
  assert.ok(connected.edges.some(e=>e.from===rc+'.value'&&e.to===plot+'.vector'));
  assert.ok(connected.edges.some(e=>e.from===matrix+'.value'&&e.to===plot+'.matrix'));
  const b=await el(page,rc).locator('.node-title').boundingBox();
  assert.ok(b);
  await page.getByTestId('ink-pen').click();
  await mousePath(page,[[b.x+46,b.y+38],[b.x+196,b.y+41],[b.x+236,b.y+38]]);
  await page.keyboard.press('Escape');
  assert.equal((await read(page)).ink.strokes.length,1);
  await saved(page);
  await page.screenshot({path:join(out,'00-linked-rc-and-vector.png')});

  const chosen=page.waitForEvent('filechooser',{timeout:12000});
  await page.locator('#tools [data-create-id=waveform]').click();
  await (await chosen).setFiles(join(app,'tests','fixtures','synthetic-rc-trace.csv'));
  await page.locator('.node[data-type=waveform] [data-waveform-chart]').waitFor();
  const current=await read(page);
  const id=current.nodes.find(n=>n.type==='waveform').id;
  const src=current.nodes.find(n=>n.id===id).snapshot;
  assert.equal(src.source.kind,'synthetic');
  assert.equal(src.samples.length,5);
  assert.ok(Math.abs(src.samples[2][1]-.19245008972987523)<1e-12);
  // Move independent data chart away from its insertion point before capturing.
  const title=await el(page,id).locator('.node-title').boundingBox();
  assert.ok(title);
  await mousePath(page,[[title.x+110,title.y+14],[title.x+480,title.y+400]]);
  await page.locator('#fit').click();
  await activate('notes');
  assert.equal(await page.locator('#pop').isVisible(),false);
  const before=await read(page);
  await saved(page);
  await page.screenshot({path:join(out,'00-saved-synthetic-overlay.png')});
  await writeFile(join(out,'00-before-reopen.json'),JSON.stringify(before,null,2)+'\n');
  const start=performance.now();
  await page.reload({waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>!!window.mathboard?.read()?.docId,{},{timeout:60000});
  await saved(page);
  const restoreMs=Math.round(performance.now()-start);
  const after=await read(page);
  assert.deepEqual(sceneContent(after),sceneContent(before));
  assert.equal(after.nodes.find(n=>n.id===initial).text.includes('B 节点'),true);
  assert.equal(after.nodes.find(n=>n.id===graph).type,'functionPlot');
  assert.equal(after.nodes.find(n=>n.id===id).snapshot.samples.length,5);
  assert.ok(!(await page.locator('#tools [data-create-id=rc]').isVisible()));
  await page.screenshot({path:join(out,'00-reopened-notebook.png')});
  await writeFile(join(out,'00-after-reopen.json'),JSON.stringify(after,null,2)+'\n');
  return {docId:after.docId,objects:[initial,graph,rc,matrix,plot,id],vectorInputs:after.edges.map(e=>[e.from,e.to]),
    inkStrokes:after.ink.strokes.length,trace:{samples:src.samples.length,peak:src.samples[2],kind:src.source.kind},
    noExternalCalls:!network.some(r=>r.block==='external'),restartUnchanged:true,restoreMs};
 }catch(e){await page.screenshot({path:join(out,'00-failure.png')}).catch(()=>{});throw e;}
 finally{await context.close();}
}

async function workspacePrefs(){
 const {context,page,network}=await observe('V02 real workspace preferences');
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  const click=sel=>page.locator(sel).click();
  const dock=()=>page.locator('#tools [data-create-id]:visible').evaluateAll(es=>es.map(e=>e.getAttribute('data-create-id')));
  assert.ok(!(await dock()).includes('functionPlot'));
  const note=await add(page,'text',[235,130],{source:'先检查曲线形状，再判断公式。'});
  const box=await pointBox(page);
  await page.getByTestId('ink-pen').click();await mousePath(page,[[box.x+190,box.y+252],[box.x+255,box.y+256]]);
  await page.keyboard.press('Escape');
  const begin=await read(page);
  async function switchTo(preset){
   await page.locator('#workspaceSettings').click();await page.locator('#workspacePreset').selectOption(preset);
   if(await page.locator('#pop').isVisible())await page.keyboard.press('Escape');
  }
  await switchTo('functions');
  assert.ok((await dock()).includes('functionPlot'));
  assert.deepEqual(await read(page),begin);
  assert.ok(!network.some(r=>r.path==='/math-compute.js'),'Changing preset eagerly loaded the function plot');
  const graph=await add(page,'functionPlot',[575,252],{label:'函数图'});
  const graphState=(await read(page)).nodes.find(n=>n.id===graph);
  assert.equal(graphState.expr??graphState.curves?.[0]?.source,'sin(x)');
  const beforePreset=await read(page);
  const diagnostic=async()=>page.evaluate(id=>window.mathboard.state().nodes.find(n=>n.id===id),graph);
  const shown=await diagnostic();
  await switchTo('circuit');
  assert.ok((await dock()).includes('rc'));
  assert.ok(!(await dock()).some(x=>/^T[1-9]$/.test(x)));
  assert.deepEqual(await read(page),beforePreset);
  assert.deepEqual(await diagnostic(),shown);
  assert.ok(!network.some(r=>r.path==='/rc-tool.js'),'Circuit mode alone requested RC implementation');
  await showMore(page);
  await page.locator('#toolSearch').fill('矩阵');
  assert.ok(await page.locator('#pop [data-create-id="matrix"]:visible').isVisible());
  assert.equal(await page.locator('#workspaceOrder').count(),0);
  await click('#workspaceSettings');
  await page.locator('#workspaceAddTool').selectOption('matrix');
  await click('#workspacePin');
  assert.ok((await dock()).includes('matrix'));
  const beforeOrder=await dock();
  const details=page.locator('#workspaceOrder');
  if(!await details.evaluate(e=>e.open))await details.locator('summary').click();
  await click('#pop button[data-workspace="up"][data-ws-id="matrix"]');
  const order=await dock();assert.ok(order.indexOf('matrix')<beforeOrder.indexOf('matrix'));
  await click('#pop button[data-workspace="unpin"][data-ws-id="matrix"]');
  assert.ok(!(await dock()).includes('matrix'));
  assert.deepEqual(await read(page),beforePreset);
  if(await page.locator('#pop').isVisible())await page.keyboard.press('Escape');
  await click('#undo');
  assert.ok((await read(page)).nodes.some(n=>n.id===note));
  assert.ok(!(await read(page)).nodes.some(n=>n.id===graph));
  await click('#redo');
  assert.deepEqual(sceneContent(await read(page)),sceneContent(beforePreset));
  await saved(page);
  await page.reload({waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  assert.ok((await dock()).includes('rc'));
  assert.ok(!(await dock()).includes('matrix'));
  assert.deepEqual(sceneContent(await read(page)),sceneContent(beforePreset));
  await page.screenshot({path:join(out,'V02-circuit-after-reload.png')});
  return {created:'sin(x)',unchangedAfterPreset:true,realGraphContinues:true,firstOrder:beforeOrder,secondOrder:order,matrixRemovedAndPersisted:true,undoAffectedOnlyDocument:true};
 }catch(e){await page.screenshot({path:join(out,'V02-debug.png')}).catch(()=>{});throw e;}finally{await context.close()}
}

async function withMcp(run){
 const mcp=spawn(process.execPath,['mcp.mjs'],{cwd:app,env:{...process.env,MATHBOARD_PROFILE:profile},stdio:['pipe','pipe','pipe']});
 const lines=createInterface({input:mcp.stdout})[Symbol.asyncIterator]();
 let id=0;
 const rpc=async(method,params={})=>{
  const requestId=++id;
  mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id:requestId,method,params})+'\n');
  let timer;
  const row=await Promise.race([lines.next(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out on MCP '+method)),8000)})]).finally(()=>clearTimeout(timer));
  assert.ok(!row.done,'MCP stdout ended');
  const res=JSON.parse(row.value);
  assert.equal(res.id,requestId);
  assert.ok(!res.error,JSON.stringify(res.error));
  return res.result;
 };
 const call=async(name,args={})=>JSON.parse((await rpc('tools/call',{name,arguments:args})).content[0].text);
 try{
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'MathBoard reproducible local audit',version:'1'}});
  const commands=await rpc('tools/list');
  assert.ok(commands.tools.find(x=>x.name==='apply_ops').inputSchema.properties.ops.items.properties.type.enum.includes('double'));
  assert.ok(commands.tools.find(x=>x.name==='list_capabilities'));
  return await run(call,commands.tools);
 }finally{
  mcp.stdin.end();
  if(mcp.exitCode===null){const stopped=once(mcp,'exit');mcp.kill('SIGTERM');await stopped;}
 }
}
async function stdio(p,readRequired){
 return withMcp(async call=>{
  const list=await call('list_capabilities');
  const listed=list.tools.find(x=>x.id==='double');
  assert.equal(listed.installed,true);assert.equal(listed.authorized,false);
  if(!await p.locator('#aiStatus').isVisible())await p.locator('#aiToggle').click();
  if(await p.locator('#aiConnect').isVisible())await p.locator('#aiConnect').click();
  await p.locator('#aiStatus[data-status="connected"]').waitFor();
  const got=await call('get_state',{ids:[readRequired]});
  const object=got.nodes.find(n=>n.id===readRequired);
  assert.equal(value(object),6);
  const visible=got.toolCatalog.find(t=>t.id==='double');
  assert.equal(visible.required,true);assert.equal(visible.loaded,true);assert.equal(visible.authorized,false);
  await p.locator('#aiGrantSelection').click();
  const scoped=await call('get_state',{ids:[readRequired]});
  assert.equal(scoped.editScope?.mode,'selection');assert.ok(scoped.editScope.ids.includes(readRequired));
  return {method:'stdio MCP → signed loopback → browser',registeredByManifest:true,output:value(object),
   disconnectedOrReadOnlyAuthorizationFalse:!listed.authorized&&!visible.authorized,selectionScopeAfterGrant:scoped.editScope.mode};
 });
}

async function verifyCoauthor(){
 const {context,page}=await observe('V09 coauthor');
 try{
  return await withMcp(async call=>{
   await page.goto(base);await waitForLoad(page);await saved(page);
   const a=await add(page,'text',[195,185],{source:'矩阵变换后，向量一定会转向吗？'});
   const b=await add(page,'text',[240,365],{source:'我试了 (1, 1)，方向没变。'});
   await el(page,a).locator('.note-text').click();
   await el(page,b).locator('.note-text').click({modifiers:['Shift']});
   await page.locator('#aiToggle').click();
   page.once('dialog',d=>d.accept());
   await page.locator('#aiGrantDocument').click();
   const first=await call('get_context');
   assert.equal(first.nodes?.length,2,JSON.stringify(first));
   assert.equal(first.editScope?.mode,'document');
   assert.ok(first.viewport&&first.viewport.w>0&&first.viewport.zoom>0);
   assert.equal(first.boardOutline?.length,2);
   assert.ok(first.suggestedAnchor?.right&&first.suggestedAnchor?.below);
   const write=(ctx,cards)=>call('apply_ops',{docId:ctx.docId,baseRevision:ctx.revision,requestId:randomUUID(),
     ops:cards.map((c,i)=>({op:'create',type:'text',id:randomUUID(),x:550,y:100+i*185,...c}))});
   const cards=[{text:'观察   (1, 1) 的方向保持不变。',sources:[b]},{text:'猜想   向量可能只改变长度。',sources:[a]}];
   const before=await read(page);
   assert.equal((await write(first,[{text:'越界',sources:['missing']}])).ok,false);
   const r1=await write(first,cards);
   assert.equal(r1.round,1,JSON.stringify(r1));
   const accepted=await call('get_context');
   assert.equal(accepted.rounds[0].items.length,2);
   assert.equal((await write(first,cards)).ok,false);
   await saved(page);await page.screenshot({path:join(out,'round-one.png')});
   const k=accepted.rounds[0].items[1].id;
   await el(page,k).dblclick();
   await page.locator('#source').fill('我的猜想   也可能反向，比如乘以 −1。');
   await page.locator('#accept').click();
   assert.equal((await write(accepted,cards)).ok,false);
   const next=await call('get_context');
   assert.equal(next.changes.objects.find(n=>n.id===k).before.text,cards[1].text);
   assert.match(next.nodes.find(n=>n.id===k).text,/反向/);
   assert.equal((await write(next,[{text:'同向与反向都在同一条直线上。',sources:[k]}])).round,2);
   // Verify human creating a new unselected node is still captured by get_context.changes.added
   const extra=await add(page,'sticky',[180,520],{source:'未选中的补充便签'});
   await page.locator('#board').click({position:{x:40,y:80}});
   const afterExtra=await call('get_context');
   assert.ok(afterExtra.changes.added.includes(extra),'Unselected new node should appear in changes.added');
   assert.ok(afterExtra.nodes.some(n=>n.id===extra),'Unselected new node should be pulled into context.nodes');
   await page.locator('#undo').click();
   const afterUndoExtra=await call('get_context');
   assert.ok(afterUndoExtra.changes.removed.includes(extra),'Undone node should appear in changes.removed');
   if(!await page.locator('#coTimeline').isVisible())await page.locator('#aiToggle').click();
   await saved(page);
   assert.equal(await page.locator('#objects .node[data-co-source]').count(),0,'Resting canvas should keep source outlines off');
   await page.screenshot({path:join(out,'rounds.png')});
   await page.locator('#undo').click();
   assert.equal((await read(page)).nodes.length,4);
   await page.locator('#undo').click();await page.locator('#undo').click();
   assert.deepEqual(sceneContent(await read(page)),sceneContent(before));
   for(let i=0;i<3;i++)await page.locator('#redo').click();
   for(const text of ['试试 (1, −1)。','如果变成零向量，还能谈方向吗？']){
     const result=await write(await call('get_context'),[{text,sources:[a]}]);
     assert.ok(result.ok,result.error);
   }
   await saved(page);await page.reload();await waitForLoad(page);
   if(!await page.locator('#aiStatus').isVisible())await page.locator('#aiToggle').click();
   const firstRow=page.locator('[data-round="1"]');
   await firstRow.waitFor({timeout:5000});
   assert.equal(await el(page,k).getAttribute('data-co-age'),null);
   await firstRow.locator('.coLocate').click();
   assert.equal(await el(page,k).getAttribute('data-co-age'),'0');
   assert.ok(await el(page,a).evaluate(n=>n.hasAttribute('data-co-source')));
   page.once('dialog',d=>d.accept());
   await firstRow.locator('.coUndo').click();
   assert.equal((await read(page)).nodes.length,5);
   await page.locator('#undo').click();
   assert.equal((await read(page)).nodes.length,7);
   return {rounds:4,followup:true,withdraw:true,reopen:true,undo:true};
  });
 }finally{await context.close()}
}

async function verifyHighlights(){
 const {context,page}=await observe('V10 all tools',{viewport:{width:1600,height:1000}});
 try{
  const {roundFixture}=await import('./round-fixture.mjs');
  const {doc,groups}=await roundFixture();
  await page.goto(base);await waitForLoad(page);
  await upload(page,Buffer.from(JSON.stringify(doc)));
  await page.waitForFunction(n=>window.mathboard.read().nodes.length===n,doc.nodes.length,{timeout:12000})
    .catch(async e=>{throw Error((await page.locator('#toast').textContent())+' '+e.message)});
  if(!await page.locator('#aiStatus').isVisible())await page.locator('#aiToggle').click();
  await page.locator('#aiStatus[data-status="connected"]').waitFor();
  page.once('dialog',d=>d.accept());await page.locator('#aiGrantDocument').click();
  return await withMcp(async call=>{
   const apply=async ops=>{
     const {docId,revision}=await read(page);
     const result=await call('apply_ops',{docId,baseRevision:revision,requestId:randomUUID(),ops});
     assert.ok(result.ok,result.error);
   };
   const checked=[];
   for(const [i,group] of groups.entries()){
    await apply([...group.map(n=>({op:'move',id:n.id,x:n.x+12,y:n.y})),{op:'focus',ids:group.map(n=>n.id)}]);
    await page.locator('[data-round="'+(i+1)+'"]').waitFor({timeout:4000});
    for(const n of group){
     const details=await el(page,n.id).evaluate(e=>[e.dataset.coAge,getComputedStyle(e,'::after').content,getComputedStyle(e,'::after').backgroundImage]);
     assert.equal(details[0],'0',n.id);assert.equal(details[1],'""',n.id);assert.match(details[2],/linear-gradient/,n.id);
     assert.equal(await page.locator('[data-layer="'+n.id+'"]').getAttribute('data-co-age'),'0');
     checked.push(n.id);
    }
    await page.screenshot({path:join(out,'tools-'+(i+1)+'.png')});
   }
   const hiddenCount=Math.max(0,groups.length-10)*4;
   assert.equal(await page.locator('.coLocate .coTools svg').count(),checked.length-hiddenCount);
   assert.doesNotMatch(await page.locator('#coTimeline').innerText(),/第\s*\d+\s*轮/);
   await writeFile(join(out,'tool-rounds.json'),JSON.stringify(await read(page)));
   await apply([{op:'connect',id:'data-path',kind:'data',from:'matrix.value',to:'vectorPlot.matrix'},
     {op:'connect',id:'visual-path',kind:'visual',from:'rect.right',to:'ellipse.left'}]);
   for(const id of ['visual-path','data-path'])await page.locator('#wire [data-id="'+id+'"] .round-tag').waitFor({state:'attached',timeout:3000});
   assert.equal(await page.locator('.coRound').count(),10);
   await page.locator('#coTimeline').getByText('更早的更改').click();
   assert.equal(await page.locator('.coRound').count(),groups.length+1);
   assert.equal(await page.locator('.coLocate .coTools svg').count(),checked.length+1);
   await page.locator('[data-round="1"] .coLocate').hover();
   assert.equal(await el(page,groups[0][0].id).getAttribute('data-co-age'),'0');
   await page.locator('[data-round="1"] .coLocate').click();
   assert.equal(await el(page,groups[0][0].id).getAttribute('data-co-age'),'0');
   await apply([{op:'setCell',id:'matrix',row:0,col:0,value:3}]);
   assert.equal(await el(page,'matrix').getAttribute('data-co-age'),'0');
   await page.locator('.coRound').first().hover();
   await page.locator('.coRound').first().locator('.coUndo').click();
   assert.equal((await read(page)).nodes.find(n=>n.id==='matrix').rows[0][0],2);
   const {directory}=await import('../app/public/tool-manifest.js');
   const allowed=directory.filter(d=>d.ai!==false);
   for(const d of allowed){
    const n=doc.nodes.find(item=>item.id===d.id);
    await apply([{op:'create',id:'new-'+d.id,type:n.type,x:n.x,y:n.y+2000,
      ...(d.variant?{tool:n.tool,config:n.config}:{})}]);
    assert.equal(await el(page,'new-'+d.id).getAttribute('data-co-age'),'0',d.id);
   }
   return {checked,created:allowed.map(d=>d.id),links:['visual','data']};
  });
 }finally{await context.close()}
}

async function verifyMcp(){
 const {context,page,network}=await observe('V08 scoped local MCP');
 try {
  return await withMcp(async call=>{
   const checks=[];
   const discovery=await call('list_capabilities');
   assert.ok(discovery.ok);
   assert.equal(discovery.tools.some(t=>t.authorized),false);
   assert.equal(discovery.tools.some(t=>t.required),false);
   assert.equal((await call('get_state')).ok,false,'Discovery enabled document reads');
   checks.push('打开白板前：列受信工具成功，不授予能力；文档读取拒绝。');
   await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
   const a=await add(page,'text',[160,158],{source:'授权范围左上锚点'});
   const b=await add(page,'text',[650,360],{source:'授权范围右下锚点'});
   const secret=await add(page,'text',[563,72],{source:'选区外：保持不改'});
   // Explicitly bring the actual workspace into focus. A trusted local client
   // can read the bound board before any edit permission is granted.
   if(!await page.locator('#aiStatus').isVisible())await page.locator('#aiToggle').click();
   if(await page.locator('#aiConnect').isVisible())await page.locator('#aiConnect').click();
   await page.locator('#aiStatus[data-status="connected"]').waitFor();
   const first=await call('get_state',{ids:[a,b,secret]});
   assert.ok(first.ok);
   assert.equal(first.nodes.length,3);
   assert.equal(first.editScope,null);
   assert.equal(first.toolCatalog.some(x=>x.authorized),false);
   const baseOp=first.nodes.find(n=>n.id===a),right=first.nodes.find(n=>n.id===b),target=first.nodes.find(n=>n.id===secret);
   const insert={op:'create',id:'check-note-in-selection',type:'text',x:baseOp.x+baseOp.w+22,y:baseOp.y+50,w:150,h:66,text:'由选区授权添加的本地解释'};
   const batch=(from,ops)=>({docId:from.docId,baseRevision:from.revision,requestId:'audit-v08-'+randomUUID(),ops});
   const reject=async(ops,from=undefined,pattern=/.*/)=>{
    const pre=await read(page);const response=await call('apply_ops',batch(from??pre,ops));
    assert.equal(response.ok,false);
    assert.match(String(response.code??'')+' '+String(response.error??''),pattern);
    assert.deepEqual(await read(page),pre,'拒绝后白板不应改变');
    return response.code;
   };
   const denied=await reject([insert],first,/SCOPE_DENIED|没有编辑授权/);
   checks.push({scope:'仅可读',denied});
   await el(page,a).locator('.note-text').click();
   await el(page,b).locator('.note-text').click({modifiers:['Shift']});
   assert.deepEqual(new Set((await read(page)).selection),new Set([a,b]));
   if(!await page.locator('#aiGrantSelection').isVisible())await page.locator('#aiTab').click();
   await page.locator('#aiGrantSelection').click();
   const grant=await call('get_state');
   assert.equal(grant.editScope.mode,'selection');
   assert.deepEqual(new Set(grant.editScope.ids),new Set([a,b]));
   assert.equal(grant.toolCatalog.find(x=>x.id==='text').authorized,true);
   assert.ok(grant.editScope.bounds[2]>insert.x+insert.w&&grant.editScope.bounds[3]>insert.y+insert.h);
   const pre=(await read(page));
   const placed=await call('apply_ops',batch(grant,[insert]));
   assert.ok(placed.ok,placed.error);assert.deepEqual(placed.changedIds,[insert.id]);
   const current=await read(page);
   assert.equal(current.nodes.find(n=>n.id===insert.id).text,insert.text);
   await saved(page);
   await page.screenshot({path:join(out,'V08-stdio-selection.png')});
   const outside=await reject([{...insert,id:'check-too-far',x:grant.editScope.bounds[2]+90}],undefined,/SCOPE_DENIED/);
   const outObj=await reject([{op:'update',id:target.id,changes:{text:'不应写入'}}],undefined,/SCOPE_DENIED/);
   const stale=await reject([{op:'update',id:a,changes:{text:'旧修订不应写入'}}],grant,/修订|STALE|REVISION/);
   // Second edit is within scope, but violates model constraints.
   const transaction=[{op:'update',id:a,changes:{text:'不能部分提交'}},{op:'update',id:b,changes:{text:'<script>alert(1)</script>'}}];
   const atomic=await reject(transaction,undefined,/字段|文字|value|INVALID|非法|标记|VALIDATION|REJECTED/);
   await page.locator('#undo').click();assert.deepEqual(sceneContent(await read(page)),sceneContent(pre));
   checks.push({addedOne:true,outside,outObj,stale,atomic,undo:true});
   await page.locator('#aiDisconnect').click();
   assert.equal((await call('get_state')).ok,false);
   assert.equal((await call('list_capabilities')).ok,true);
   await page.locator('#aiConnect').click();
   await page.locator('#aiStatus[data-status="connected"]').waitFor();
   assert.equal((await call('get_state')).editScope,null);
   if(!(await read(page)).selection.length)await el(page,a).locator('.note-text').click();
   await page.locator('#aiGrantSelection').click();
   const beforeDoc=(await read(page)).docId;
   await page.locator('#docs').click();await page.locator('#new').click();
   await page.waitForFunction(id=>window.mathboard.read().docId!==id,beforeDoc);
   await saved(page);
   const old=await call('get_state',{docId:beforeDoc});
   assert.equal(old.ok,false);
   await page.reload({waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);
   await page.locator('#aiStatus[data-status="connected"]').waitFor({state:'attached'});
   const now=await call('get_state');
   assert.ok(now.ok);assert.notEqual(now.docId,beforeDoc);assert.equal(now.editScope,null);
   await reject([{...insert,id:'stale-auth'}],undefined,/SCOPE_DENIED/);
   checks.push({pausedReadDenied:true,reconnectScopeReset:true,oldDocumentDenied:true,refreshScopeReset:true});
   assert.equal(network.some(r=>r.block==='external'),false);
   await writeFile(join(out,'V08-stdio-checks.json'),JSON.stringify(checks,null,2)+'\n');
   return checks;
  });
 }finally{await context.close()}
}

async function verifyDouble(){
 const {context,page,network}=await observe('V03 real double tool');
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  assert.equal(network.filter(r=>r.path==='/double-tool.js').length,0);
  const scalarId=await add(page,'scalar',[150,150],{source:'3',label:'数值与参数'});
  const doubleId=await add(page,'double',[420,165],{label:'加倍'});
  assert.equal(network.filter(r=>r.path==='/double-tool.js'&&r.status===200).length,1);
  let d=el(page,doubleId),s=el(page,scalarId);
  await s.locator('[data-compute-output="value"]').click();
  await d.locator('[data-compute-input="value"]').click();
  const connected=await read(page);
  assert.ok(connected.edges.some(e=>e.kind==='data'&&e.from===scalarId+'.value'&&e.to===doubleId+'.value'));
  assert.equal(value((await scalar(page)).find(n=>n.id===doubleId)),6);
  const second=await add(page,'double',[460,330],{label:'加倍'});
  assert.notEqual(second,doubleId);
  assert.equal(network.filter(r=>r.path==='/double-tool.js').length,1,'Repeated tool caused a second implementation fetch');
  await page.locator('#undo').click();assert.equal((await read(page)).nodes.length,2);
  const selectOnTitle=id=>el(page,id).locator('.node-title');
  await selectOnTitle(scalarId).click();
  await selectOnTitle(doubleId).click({modifiers:['Shift']});
  assert.deepEqual(new Set((await read(page)).selection),new Set([scalarId,doubleId]));
  await page.keyboard.press('Control+d');
  const copied=await read(page);
  assert.equal(copied.selection.length,2);assert.equal(copied.nodes.length,4);
  const newScalar=copied.nodes.find(n=>n.type==='scalar'&&n.id!==scalarId),newDouble=copied.nodes.find(n=>n.type==='double'&&n.id!==doubleId);
  assert.ok(copied.edges.some(e=>e.from===newScalar.id+'.value'&&e.to===newDouble.id+'.value'));
  assert.equal(value((await scalar(page)).find(n=>n.id===newDouble.id)),6);
  await saved(page);
  await page.screenshot({path:join(out,'V03-double-copy.png')});
  await page.reload({waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  assert.deepEqual(sceneContent(await read(page)),sceneContent(copied));
  assert.deepEqual((await scalar(page)).map(value),[6,6]);
  await selectOnTitle(doubleId).click();
  const bridge=await stdio(page,doubleId);
  return {firstInput:3,firstOutput:6,cloneOutput:6,moduleRequestsPerDocument:1,restored:true,bridge};
 }finally{await context.close()}
}

async function absence(){
 // Same candidate and same actual UI. Browser receives a selective 404 on the
 // actual RC implementation path. No production file is moved, no fake op success.
 const {context,page,network}=await observe('RC unavailable',{blocked:rcModule});
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);const before=await read(page);
  const invalid=structuredClone(parsed);invalid.nodes.find(x=>x.type==='rc').initial=['not-a-voltage',0];
  await upload(page,Buffer.from(JSON.stringify(invalid)),'01C-invalid-before-missing.json');
  await page.getByText(/字段 initial 格式或范围无效|初态/).first().waitFor();
  assert.equal(await portableError(page).isVisible(),false,'Known RC malformed fields masqueraded as missing tool');
  assert.equal(network.filter(r=>rcModule(r)&&r.block).length,0,'Invalid file caused professional module loading before validation');
  await upload(page,fixture,'01C-missing-rc.json');
  await portableError(page).waitFor();
  assert.ok(network.some(r=>rcModule(r)&&r.block&&r.status===404),'No real module load failure observed');
  assert.equal(await page.locator('#missingToolDialog svg line').count(),parsed.edges.length);
  await page.screenshot({path:join(out,'V07-RC-missing.png')});
  const select='#exportMissingOriginal';
  const frozen=current=>current.nodes.filter(x=>x.type==='rc').length===0;
  assert.ok(frozen(await read(page)),'Active board unexpectedly switched onto unavailable RC');
  const original=await chooseDownload(page,select);
  assert.ok(fixture.equals(original),'Missing-tool export changed original file bytes');
  // Missing tool may be a separate preview rather than replacing the active
  // document. Either way it must not become a successfully evaluated live RC.
  const current=await read(page);
  if(current.docId!==before.docId){
   const state=await page.evaluate(()=>window.mathboard.state());
   const projected=state.nodes?.find(n=>n.id==='plot');
   assert.ok(!projected?.value || projected?.error,'Missing RC left a valid downstream value');
  } else assert.deepEqual(sceneContent(current),sceneContent(before));
  const preserved={fixture:sha256(fixture),export:sha256(original),bytes:original.byteLength,
    invalidBeforeLoadRejected:true,blocked:network.filter(r=>r.block),placeholderText:(await page.locator('#missingToolNodes').innerText()).slice(0,500)};
  await page.locator('#closeMissingTools').click();
  await portableError(page).waitFor({state:'hidden'});
  assert.deepEqual(await read(page),before);
  return preserved;
 }finally{await context.close()}
}
const sha256=digest;

async function restore(){
 const {context,page,network}=await observe('RC restored');
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);const before=await read(page);
  await upload(page,fixture,'01C-restored.json');
  await page.waitForFunction(id=>window.mathboard.read().docId!==id,before.docId);
  await saved(page);
  const loaded=await read(page);
  assert.equal(loaded.title,parsed.title);
  for(const id of ['experiment','plot','M']) {
    const node=loaded.nodes.find(n=>n.id===id);
    assert.equal(node?.type,parsed.nodes.find(n=>n.id===id)?.type);
  }
  assert.deepEqual(loaded.edges,parsed.edges);
  assert.ok(network.some(rcModule),'RC did not demand-load on restore');
  const data=await page.evaluate(()=>window.mathboard.state());
  assert.ok(data.nodes.some(n=>n.id==='experiment'));
  await writeFile(join(out,'V07-restored.json'),JSON.stringify(loaded,null,2)+'\n');
  await page.reload({waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  assert.deepEqual(sceneContent(await read(page)),sceneContent(loaded));
  await page.screenshot({path:join(out,'V07-RC-restored.png')});
  return {sourceHash:digest(fixture),documentId:loaded.docId,edgeCount:loaded.edges.length,nodeCount:loaded.nodes.length,retainedAfterReload:true};
 }finally{await context.close()}
}

async function recoverSaved(){
 let missing=false;
 const {context,page,network}=await observe('RC module removed after saving a working document',{blocked:r=>missing&&rcModule(r)});
 try {
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);const before=await read(page);
  await upload(page,fixture,'01C-saved-before-outage.json');
  await page.waitForFunction(id=>window.mathboard.read().docId!==id,before.docId);
  await saved(page);
  const existing=await read(page);
  missing=true;
  await page.reload({waitUntil:'domcontentloaded',timeout:20000});
  await portableError(page).waitFor();
  const original=await chooseDownload(page,'#exportMissingOriginal');
  const preview=JSON.parse(original);
  assert.deepEqual(sceneContent(preview),sceneContent(existing));
  assert.equal(preview.docId,existing.docId);
  await page.locator('#closeMissingTools').click();await portableError(page).waitFor({state:'hidden'});
  await writeFile(join(out,'V07-existing-missing-recovery.json'),original);
  missing=false;
  await page.reload({waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);
  const restored=await read(page);
  assert.equal(restored.docId,existing.docId,'Last-document pointer was lost while module was missing');
  assert.deepEqual(sceneContent(restored),sceneContent(existing),'Reload after reinstall did not preserve original board');
  return {docId:existing.docId,exportHash:digest(original),restoredWithSameProfile:true,networkExercised:network.some(e=>e.block)};
 }finally{await context.close();}
}

async function invalid(){
 const {context,page}=await observe('V07 structurally invalid documents');
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});await waitForLoad(page);await saved(page);
  const before=await read(page),breakScene=fn=>Buffer.from(JSON.stringify(fn(structuredClone(parsed))));
  const cases=[
    ['broken-json',Buffer.from('{"nodes":[')],
    ['oversized-object-count',breakScene(s=>{s.nodes=Array.from({length:1501},(_,i)=>({...s.nodes[0],id:'synthetic-'+i}));s.edges=[];return s;})],
    ['bad-reference',breakScene(s=>{s.edges.at(-1).from='absent.value';return s;})],
    ['rc-illegal-field',breakScene(s=>{s.nodes.find(n=>n.type==='rc').initial=['not a voltage',0];return s;})],
    ['absolute-module-url',breakScene(s=>{s.nodes.find(n=>n.type==='rc').module='https://bad.invalid/a.js';return s;})],
    ['version-in-future',breakScene(s=>{s.schemaVersion=999;return s;})]
  ];
  const messages=[];
  for(const [name,bytes] of cases){
   await upload(page,bytes,name+'.json');
   const toast=page.locator('#toast');
   await toast.waitFor({state:'visible',timeout:4000});
   const t=await toast.innerText();messages.push({name,text:t});
   assert.match(t,/失败|不支持|过大|仅支持|不超过|拒绝|无效|格式|非法|损坏|错误/);
   assert.deepEqual(await read(page),before);
   await toast.waitFor({state:'hidden',timeout:9000});
  }
  return {backToOriginal:true,cases:messages};
 }finally{await context.close()}
}

try{
 const iface=createInterface({input:server.stdout});
 iface.on('line',s=>result.serverOutput.push(s));
 const timer=new Promise((_,no)=>setTimeout(()=>no(Error('Loopback server startup timed out')),10000).unref());
 const [line]=await Promise.race([once(iface,'line'),once(server,'exit').then(([code])=>{throw Error('Server exit '+code)}),timer]);
 base=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
 assert.ok(base,line);
 origin=new URL(base).origin;
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:process.platform==='win32'?{channel:process.env.MB_BROWSER||'msedge'}:{}),
   args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
 result.environment.chromium=browser.version();
 if(requested.has('draft'))await commit('V01 · 离线手工转写候选与人工确认',drafts);
 if(requested.has('00'))await commit('00 · 空白笔记到电路、矩阵向量、导入曲线、关闭重开',fullWalk);
 if(requested.has('V01'))await commit('V01-basic · 断网、禁 Python 和专业包时手写、附着与导出',basic);
 if(requested.has('V02'))await commit('V02-workspace · 切换预设、增加排序移除工具、重开',workspacePrefs);
 if(requested.has('V03')){
   await commit('V03-cold · 清缓存的纯笔记只请求核心资源',cold);
   if(process.env.MB_AUDIT_LABEL!=='baseline')await commit('V03-double · 空白板按需创建、接线、复制及恢复',verifyDouble);
 }
 if(requested.has('V09'))await commit('V09 编辑轮次',verifyCoauthor);
 if(requested.has('V10'))await commit('V10 全工具高亮',verifyHighlights);
 if(requested.has('V08'))await commit('V08-scope · 真实 MCP 选区权限、撤销与失败原子性',verifyMcp);
 if(requested.has('V07')){
  await commit('V07-missing · RC 缺失时导出原稿与数据边',absence);
  await commit('V07-restored · 恢复后重开含依赖的样例',restore);
  await commit('V07-saved · 已保存样例缺工具后同配置恢复',recoverSaved);
  await commit('V07-invalid · 六类文件不改当前白板',invalid);
 }
}catch(e){result.fatal=e.message;console.error(e)}finally{
 if(browser)await browser.close();
 if(server.exitCode===null){const stop=once(server,'exit');server.kill('SIGTERM');await stop;}
 await writeFile(join(out,'independent-audit-'+(process.env.MB_AUDIT_LABEL||'candidate')+'.json'),JSON.stringify(result,null,2)+'\n');
 if(result.fatal||result.cases.some(x=>x.status==='失败'))process.exitCode=1;
}
