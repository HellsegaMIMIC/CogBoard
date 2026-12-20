// V11 compatibility and resource disposal; adds evidence beyond legacy audit-browser.mjs.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'

const root=resolve(import.meta.dirname,'..'), app=join(root,'app')
const out=resolve(process.argv[2]||join(tmpdir(),'cogboard-compat-'+randomUUID()))
assert.ok(out!==root&&!out.startsWith(root+'/')&&!out.startsWith(root+'\\'),'Evidence must stay outside the candidate checkout')
await mkdir(out,{recursive:true})
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const log={environment:{platform:process.platform,node:process.version,ai:'disabled',nativeLTspice:'disabled'},
 requests:[],consoleErrors:[],pageErrors:[],outbound:[],tests:[]}
const safeEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(MB_|MATHBOARD_|PORT$|NODE_OPTIONS$)/.test(key)))
const server=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...safeEnv,PORT:'0',MB_MANAGED:'0',
 MATHBOARD_PROFILE:'cogboard-compat-'+randomUUID(),MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',
 MB_EXTERNAL_LTSPICE_ENABLE:'0'},stdio:['ignore','pipe','pipe']})
server.stderr.on('data',d=>process.stderr.write(d))
const closed=once(server,'exit')
let browser, page, context, base
const only=new Set(process.argv.slice(3));
const check=async(id,setup,test)=>{
 if(only.size&&!only.has(id))return;
 try{
  if(setup)await fresh()
  const result=await test()
  log.tests.push({id,status:'通过',result})
  console.log('PASS',id)
 }catch(e){
  log.tests.push({id,status:'失败',error:e.message,stack:e.stack})
  console.error('FAIL',id,e.message)
  if(page)await page.screenshot({path:join(out,'fail-'+id+'.png')}).catch(()=>{})
 }
}
const v11NoPro=/^\/(?:atg-(?!ui\.css|integration\.css|courses\.css)|math-compute|math-tool-ui|optional-rc|rc-tool|waveform-tool|external-(?:tools|ui\.js|stream)|circuit-|vendor\/three|experiment-catalog-ui|compute-ui\.js)/i
const state=()=>page.evaluate(()=>window.mathboard.read())
const ready=()=>page.waitForFunction(()=>!!window.mathboard?.read?.()?.docId)
const saved=()=>page.locator('#status[data-state="ok"]').waitFor({timeout:8000})
const disposal=()=>page.evaluate(()=>Number(sessionStorage.getItem('cg-qa-gl-resource-deletions')||'0'))
const screenshot=f=>page.screenshot({path:join(out,f),animations:'disabled'})
async function fresh(){
 await context?.close()
 context=await browser.newContext({locale:'zh-CN',serviceWorkers:'block',viewport:{width:1600,height:1000}})
 await context.addInitScript(()=>{
  const wrapped=new Set()
  for(const type of [window.WebGLRenderingContext,window.WebGL2RenderingContext]){
   if(!type)continue
   for(const key of ['deleteProgram','deleteBuffer','deleteTexture','deleteVertexArray']){
    const target=type.prototype, original=target[key]
    if(typeof original!=='function'||wrapped.has(original))continue
    const hook=function(resource){
     if(resource){try{const k='cg-qa-gl-resource-deletions';sessionStorage.setItem(k,String(Number(sessionStorage.getItem(k)||'0')+1))}catch{}}
     return original.call(this,resource)
    }
    wrapped.add(hook)
    target[key]=hook
   }
  }
 })
 const origin=new URL(base).origin
 await context.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.origin===origin||['data:','blob:'].includes(u.protocol))return r.continue()
  log.outbound.push(u.origin);return r.abort()
 })
 page=await context.newPage();page.setDefaultTimeout(15000)
 page.on('pageerror',e=>log.pageErrors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')log.consoleErrors.push(m.text())})
 page.on('request',r=>{const url=new URL(r.url());if(url.origin===origin)log.requests.push({method:r.method(),path:url.pathname})})
 await page.goto(base,{waitUntil:'domcontentloaded'});await ready();await saved()
}
async function newBoard(){
 const doc=(await state()).docId
 await page.locator('#docs').click()
 await page.locator('#new').click()
 await page.waitForFunction(prev=>window.mathboard.read().docId!==prev,doc)
 await saved()
}
async function insertPlc(){
 await page.locator('#experimentsBtn').click()
 await page.locator('[data-exp-tab="PLC 硬件仿真"]').click()
 await page.locator('[data-circuit-combo="plc-do"]').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===3&&window.mathboard.read().edges.length===2)
 const vb=page.locator('.cb-3d[data-circuit-3d="plc-do"][data-linked="1"] canvas[data-export-canvas="1"]')
 await vb.waitFor()
 await page.waitForFunction(()=>document.querySelector('.cb-3d[data-circuit-3d="plc-do"] canvas[data-export-canvas="1"]')?.toDataURL('image/png')?.length>4000)
 await saved()
 return vb
}
try{
 base=await new Promise((ok,no)=>{
  const timeout=setTimeout(()=>no(Error('server start timed out')),15000)
  server.stdout.setEncoding('utf8').on('data',chunk=>{const m=chunk.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timeout);ok(m[0])}})
  closed.then(([code])=>{clearTimeout(timeout);no(Error('server exited '+code))})
 })
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,
  args:['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 log.environment.browser=browser.version()
 await check('cold-no-ai',true,async()=>{
  const s=await state();assert.equal(s.nodes.length,0)
  assert.deepEqual(log.requests.filter(r=>v11NoPro.test(r.path)&&!r.path.endsWith('.css')),[])
  return {modules:log.requests.filter(r=>r.path.endsWith('.js')).map(r=>r.path),nodeCount:s.nodes.length}
 })
 await check('legacy-import',true,async()=>{
  const cases=[]
  for(const fixture of ['board/01/01A.json','board/01/01B.json','board/01/01C.json','courseTools/original-1.4.1/ATG-B4.json','samples/ATG-010-142.json']){
   const bytes=await readFile(join(root,fixture)), original=JSON.parse(bytes), before=(await state()).docId
   await page.locator('#jsonFile').setInputFiles({name:fixture.split('/').at(-1),mimeType:'application/json',buffer:bytes})
   await page.waitForFunction(id=>window.mathboard.read().docId!==id,before)
   await saved();const opened=await state()
   const signatures=nodes=>nodes.map(n=>[n.id,n.type,n.name??null]).sort((a,b)=>a[0].localeCompare(b[0]))
   assert.deepEqual(signatures(opened.nodes),signatures(original.nodes),fixture)
   const allowedBaselineMigration=fixture.endsWith('/ATG-B4.json')?[['b4s1-growth.conditions','b4s1-proof.conditions']]:[]
   assert.deepEqual(opened.edges.map(e=>[e.from,e.to]).sort(),
    [...original.edges.map(e=>[e.from,e.to]),...allowedBaselineMigration].sort(),fixture)
   assert.deepEqual(opened.ink??[],original.ink??[],fixture)
   assert.notEqual(opened.docId,original.docId)
   if(original.nodes.some(n=>n.type==='formula'))await page.locator('.node[data-type="formula"] .katex').first().waitFor({state:'attached'})
   cases.push({fixture,nodes:opened.nodes.length,edges:opened.edges.length,ink:opened.ink?.length??0})
  }
  return {cases}
 })
 await check('built-in-copy',true,async()=>{
  const previous=(await state()).docId
  await page.locator('#docs').click();await page.locator('#examples').click()
  const item=page.locator('[data-course]').first()
  await item.waitFor()
  await item.click()
  await page.waitForFunction(id=>window.mathboard.read().docId!==id&&window.mathboard.read().nodes.length>0,previous)
  await saved()
  const course=(await state()).docId
  await page.locator('#docs').click()
  await page.locator('[data-doc-card="'+previous+'"]').click()
  await page.waitForFunction(id=>window.mathboard.read().docId===id,previous)
  assert.equal((await state()).nodes.length,0)
  return {courseDistinct:course!==previous,priorBoardIntact:true}
 })
 await check('native-unavailable',true,async()=>{
  await page.locator('#experimentsBtn').click()
  const combos=page.locator('[data-circuit-combo]')
  await combos.first().waitFor()
  assert.equal(await combos.count(),16)
  await screenshot('V08-native-unavailable.png')
  const normal=[]
  for(const id of ['plc-do','plc-di','plc-surge']){
   if(id!=='plc-do'){
    await newBoard();await page.locator('#experimentsBtn').click()
   }
   await page.locator('[data-circuit-combo="'+id+'"]').click()
   await page.waitForFunction(()=>window.mathboard.read().nodes.length===3&&window.mathboard.read().edges.length===2)
   await page.locator('[data-cb-result-status="snapshot"]').waitFor()
   const snap=await state()
   assert.ok(snap.nodes.some(n=>n.type==='circuitBench'&&n.circuitId===id&&n.ltspice===true))
   assert.equal(snap.nodes.filter(n=>n.type==='externalSource').length,0)
   assert.deepEqual(snap.edges.map(e=>[e.from.split('.').at(-1),e.to.split('.').at(-1)]).sort(),
    [['series','seriesA'],['state','state']])
   assert.equal(await page.locator('[data-cb-ltspice]').isDisabled(),true)
   if(id==='plc-do'){
    const original=snap.nodes.find(n=>n.type==='circuitBench')
    await page.locator('[data-cb-toggle="flyback"]').click()
    await page.locator('[data-cb-result-status="stale"]').waitFor()
    await page.waitForFunction(({id,params})=>JSON.stringify(window.mathboard.read().nodes.find(n=>n.id===id)?.params)!==params,
     {id:original.id,params:JSON.stringify(original.params)})
    assert.equal((await state()).nodes.length,3)
   }
   normal.push({id,nodes:snap.nodes.length,links:snap.edges.length})
  }
  assert.equal(log.requests.filter(r=>r.method==='POST'&&r.path==='/api/external/start').length,0)
  return {scope:'无原生 LTspice 时统一展示 16 套已核验快照并禁用运行，不回退自算',unifiedCircuitCombos:16,normal}
 })
 await check('real-webgl-release',true,async()=>{
  await insertPlc()
  const trace=[]
  const count=await disposal()
  const node=page.locator('.node[data-type="circuit3d"]')
  await node.locator('.node-head, .node-label, .head, .node-title').first().click({timeout:2000}).catch(async()=>node.click({position:{x:30,y:14}}))
  await page.keyboard.press('Delete')
  await page.waitForFunction(()=>!window.mathboard.read().nodes.some(n=>n.type==='circuit3d'))
  assert.ok(await disposal()>count,'deletion did not release actual WebGL resources')
  trace.push({operation:'delete',before:count,after:await disposal()})
  await newBoard();await insertPlc()
  let pre=await disposal()
  await newBoard()
  assert.ok(await disposal()>pre,'switch did not release actual WebGL resources')
  trace.push({operation:'switch',before:pre,after:await disposal()})
  await insertPlc()
  pre=await disposal()
  await screenshot('V11-plc-before-reload.png')
  await page.reload();await ready();await saved()
  await page.waitForFunction(min=>Number(sessionStorage.getItem('cg-qa-gl-resource-deletions')||0)>min,pre)
  trace.push({operation:'reload',before:pre,after:await disposal()})
  assert.equal((await state()).nodes.length,3)
  assert.equal((await state()).edges.length,2)
  return {trace,resources:'Actual WebGL buffer, texture, program or vertex-array deletions, counted via forwarding browser hooks; not simulated 3D'}
 })
 await check('replace-independent-scope',true,async()=>{
  await insertPlc()
  const {docId,nodes}=await state()
  const bench=nodes.find(n=>n.type==='circuitBench'),old=nodes.find(n=>n.type==='externalPlot')
  await page.locator('[data-layer="'+old.id+'"] .body').click()
  await page.keyboard.press('Delete')
  await page.waitForFunction(id=>!window.mathboard.read().nodes.some(n=>n.id===id),old.id)
  assert.equal((await state()).edges.length,1)
  await page.locator('#moreTools').click()
  await page.locator('[data-pack-open="external"]').click()
  await page.locator('[data-create-id="externalPlot"]').click()
  let after=await state()
  if(!after.nodes.some(n=>n.type==='externalPlot')){
   const b=await page.locator('#board').boundingBox()
   await page.mouse.click(b.x+b.width*.54,b.y+b.height*.91)
  }
  await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.type==='externalPlot'))
  after=await state()
  const plot=after.nodes.find(n=>n.type==='externalPlot')
  assert.notEqual(plot.id,old.id)
  assert.equal(plot.experimentOrigin,undefined,'a replacement card is not the historical member')
  if(await page.locator('#right').isHidden())await page.locator('#rightToggle').click()
  await page.locator('[data-layer="'+plot.id+'"] .body').click()
  await page.locator('#inspector [data-bind-port=seriesA]').selectOption(bench.id+'.series')
  await page.waitForFunction(id=>!!document.querySelector('.node[data-id="'+id+'"] [data-external-series="a"][data-count]:not([data-count="0"])'),plot.id)
  const result=await state()
  assert.equal(result.docId,docId);assert.equal(result.edges.length,2)
  assert.ok(result.edges.some(e=>e.from===bench.id+'.series'&&e.to===plot.id+'.seriesA'))
  assert.equal(result.nodes.find(n=>n.id===bench.id).experimentOrigin.batch,bench.experimentOrigin.batch)
  await page.locator('#fit').click()
  await screenshot('V06-replacement-reconnect.png')
  return {nodes:result.nodes.length,edges:result.edges.length,sameDocument:true,oldScopeRemoved:true,
   newScopeNotHistorical:true,newScopeActuallyReceivesSamples:true}
 })
 await check('dynamic-pair',true,async()=>{
  await page.locator('#experimentsBtn').click()
  await page.locator('[data-exp-tab="信号与外部仿真"]').click()
  const chooser=page.locator('#expSignalSource')
  await chooser.locator('option[value="thermal-live"]').waitFor({state:'attached'})
  await chooser.selectOption('thermal-live')
  await page.locator('[data-exp-source-pair]').click()
  await page.waitForFunction(()=>window.mathboard.read().nodes.length===2&&window.mathboard.read().edges.length===1)
  const before=await state()
  const sender=before.nodes.find(n=>n.sourceId==='thermal-live'),scope=before.nodes.find(n=>n.type==='externalPlot')
  assert.ok(sender&&scope)
  assert.equal(before.edges[0].from,sender.id+'.series')
  assert.equal(before.edges[0].to,scope.id+'.seriesA')
  assert.equal(log.requests.filter(r=>r.method==='POST'&&r.path==='/api/external/start').length,0,'dynamic insert started automatically')
  await page.locator('[data-external-action="start"]').click()
  await page.waitForFunction(()=>Number(document.querySelector('[data-external-samples]')?.dataset.count||0)>5)
  await page.locator('[data-external-action="stop"]').click()
  await page.waitForFunction(()=>document.querySelector('[data-external-status]')?.dataset.state==='cancelled')
  assert.match(await page.locator('[data-external-legend="a"]').textContent(),/°C/)
  return {source:'thermal-live (synthetic, not hardware)',manualStart:true,manualStop:true,cards:2,dataEdges:1}
 })
 assert.equal(log.tests.length,only.size||7,'requested case IDs must exist')
 assert.deepEqual(log.pageErrors,[])
 assert.deepEqual(log.outbound,[])
}catch(e){log.fatal={message:e.message,stack:e.stack};console.error(e)}
finally{
 await context?.close()
 await browser?.close()
 if(server.exitCode===null)server.kill()
 await closed.catch(()=>{})
 await writeFile(join(out,'compatibility.json'),JSON.stringify(log,null,2)+'\n')
}
if(log.fatal||log.tests.some(t=>t.status==='失败'))process.exitCode=1
