// Public UI, no app-state mutations via diagnostics. All boards and sources are synthetic.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
const root=resolve(import.meta.dirname,'..'),app=join(root,'app')
const out=resolve(process.argv[2]??await mkdtemp(join(tmpdir(),'cog-experiment-qa-')))
const {chromium}=createRequire(join(app,'package.json'))('playwright');
const storage=await mkdtemp(join(tmpdir(),'cog-experiment-run-'))
const report={node:process.version,platform:process.platform,browser:null,caseList:[],provenance:null,variants:null,pageErrors:[],consoleErrors:[],outside:[],providerStarts:[],providerStop:[],logs:[],shots:[]}
await mkdir(out,{recursive:true})
const child=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',
  MATHBOARD_PROFILE:'cog-experiments-'+randomUUID(),TMPDIR:storage,TMP:storage,TEMP:storage},stdio:['ignore','pipe','pipe']})
child.stderr.on('data',x=>report.logs.push(String(x).slice(0,600)))
const origin=await new Promise((ok,no)=>{
 const timer=setTimeout(()=>no(Error('Only start an isolated localhost app: startup timed out')),18000)
 child.on('exit',code=>{clearTimeout(timer);no(Error('Isolated server exited: '+code))})
 createInterface({input:child.stdout}).on('line',line=>{
  const address=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
  if(address){assert.notEqual(new URL(address).port,'4320');clearTimeout(timer);ok(address)}
 })
})
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
 args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',...(process.env.COG_QA_WEBGL==='0'?['--disable-webgl']:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])]})
report.browser=browser.version();report.webGL=process.env.COG_QA_WEBGL==='0'?'disabled for isolation of structure; independent V11 exercises actual WebGL':'software WebGL via SwiftShader'
const ctx=await browser.newContext({viewport:{width:1600,height:1000},locale:'zh-CN',serviceWorkers:'block',acceptDownloads:true})
await ctx.route('**/*',route=>{
 const u=new URL(route.request().url())
 if(u.origin===new URL(origin).origin||['data:','blob:'].includes(u.protocol))return route.continue()
 report.outside.push(u.origin);return route.abort()
})
const page=await ctx.newPage();page.setDefaultTimeout(18000)
page.on('pageerror',err=>report.pageErrors.push(err.message));page.on('console',m=>{if(m.type()==='error')report.consoleErrors.push(m.text().slice(0,400))})
page.on('request',r=>{
 const u=new URL(r.url()), data=(['/api/external/start','/api/external/stop'].includes(u.pathname)?r.postDataJSON():null)
 if(u.pathname==='/api/external/start')report.providerStarts.push(data)
 if(u.pathname==='/api/external/stop')report.providerStop.push(data)
})
const $=s=>page.locator(s).first(),read=()=>page.evaluate(()=>window.mathboard.read())
const saved=()=>$('#status[data-state="ok"]').waitFor()
const ready=async()=>{await page.waitForFunction(()=>!!window.mathboard?.read()?.docId);await saved()}
const sceneBody=b=>({docId:b.docId,title:b.title,nodes:b.nodes,edges:b.edges,ink:b.ink,study:b.study})
const item=id=>'.node[data-id="'+id+'"]'
const shot=async name=>{await page.mouse.move(1,1);await page.screenshot({path:join(out,name+'.png'),animations:'disabled'});report.shots.push(name+'.png')}
async function choose(ids){
 if(!(await $('#left').isVisible()))await $('#leftToggle').click()
 for(const [i,id] of ids.entries())await $('[data-layer="'+id+'"] button.body').click(i?{modifiers:['Shift']}:{})
 const actual=(await read()).selection
 assert.deepEqual(new Set(actual),new Set(ids))
}
async function importBoard(raw){
 const old=(await read()).docId,pick=page.waitForEvent('filechooser')
 await $('#docs').click();await $('#pop #import').click()
 await (await pick).setFiles({name:'experiment-evidence.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))})
 await page.waitForFunction(id=>window.mathboard.read().docId!==id,old);await saved()
 return read()
}
async function exportBoard(action,file){
 const download=page.waitForEvent('download')
 await $('#docs').click();await $(action).click()
 const data=await readFile(await (await download).path())
 await writeFile(join(out,file),data)
 return JSON.parse(data)
}
async function openCatalog(){
 await $('#experimentsBtn').click()
 await $('#experimentCatalog').waitFor()
}
async function insert(card,n){
 const before=await read()
 await openCatalog()
 await $('[data-exp-card="'+card+'"] .exp-insert').click()
 await page.waitForFunction(count=>window.mathboard.read().nodes.length===count,before.nodes.length+n)
 await saved()
 return read()
}
async function rename(id,value){
 await choose([id])
 const form=$('#inspector input[data-prop="name"]')
 if(!(await form.isVisible()))await $('#rightToggle').click()
 await form.fill(value);await form.press('Tab')
 await page.waitForFunction(({id,value})=>window.mathboard.read().nodes.find(n=>n.id===id)?.name===value,{id,value});await saved()
}
async function seedExisting(){
 const raw={schemaVersion:2,docId:'static-test-board',title:'真实界面自动化 · 原有笔记',revision:0,viewport:{x:130,y:100,zoom:1},
  nodes:[{id:'existing',type:'text',x:30,y:40,w:280,h:120,name:'已有笔记',text:'这是先放在板上的记录，不该被组合覆盖。',color:'#24344e',hidden:false,locked:false,group:null}],edges:[],selection:[]}
 return importBoard(raw)
}
try{
 await page.goto(origin);await ready()
 const base=await seedExisting()
 await openCatalog()
 const list=await page.locator('[data-exp-card]').evaluateAll(rows=>rows.map(r=>({id:r.dataset.expCard,n:+r.dataset.cardCount,e:+r.dataset.edgeCount,
  hasLt:!!r.querySelector('[data-circuit-combo-lt]'),disabled:!r.querySelector('.exp-insert')||r.querySelector('.exp-insert').disabled})))
 assert.equal(list.length,27);assert.equal(new Set(list.map(c=>c.id)).size,27)
 assert.equal(list.filter(c=>c.hasLt).length,0);assert.ok(list.every(c=>!c.disabled));
 assert.equal(list.filter(c=>c.id.startsWith('exp-circuit-')).length,16);
 assert.ok(list.some(c=>c.id==='exp-ltspice-workspace'&&c.n===2&&c.e===1));
 assert.ok(['03','04','06-asc','12'].every(id=>list.some(c=>c.id==='exp-circuit-'+id)));
 report.variants={counts:list.length,mode:'离线 LTspice 基准 + 显式运行；目录不执行仿真'};
 await shot('01-real-experiment-list')
 await page.keyboard.press('Escape')
 if(process.env.COG_TEST_ONLY!=='origin'){
  for(const query of list){
   const result=await insert(query.id,query.n)
   const added=result.nodes.slice(base.nodes.length),edges=result.edges.slice(base.edges.length)
   assert.deepEqual(result.nodes.slice(0,base.nodes.length),base.nodes);
   assert.equal(result.docId,base.docId);assert.equal(added.length,query.n);assert.equal(edges.length,query.e)
   assert.equal(new Set(added.map(n=>n.experimentOrigin?.batch)).size,1);assert.ok(added.every(n=>!n.group&&n.experimentOrigin))
   assert.ok(edges.every(e=>e.kind==='data'))
   if(query.id.startsWith('exp-circuit-')){
    const bench=added.find(n=>n.type==='circuitBench');
    assert.ok(bench?.ltspice&&bench.ltResults?.[0]?.series.result.complete);
    assert.equal(added.filter(n=>n.type==='externalSource').length,0);
   }
   if(query.id==='exp-rc-live'||query.id==='exp-rc-rlc')
    assert.ok(added.filter(n=>n.type==='externalSource').every(n=>n.sourceId.startsWith('ltspice-')));

   const data={name:query.id,cards:added.map(n=>n.type+(n.tool?'/'+n.tool+'/'+n.config?.mode:'')),connections:edges.map(e=>{
    const [a,out]=e.from.split('.'),[b,inp]=e.to.split('.')
    return added.find(n=>n.id===a)?.type+'.'+out+' → '+added.find(n=>n.id===b)?.type+'.'+inp
   }),count:[added.length,edges.length],receipt:added[0].experimentOrigin.template}
   await $('#undo').click({noWaitAfter:true});await saved();assert.deepEqual(sceneBody(await read()),sceneBody(base))
   await $('#redo').click({noWaitAfter:true});await saved();assert.deepEqual(sceneBody(await read()),sceneBody(result))
   if(query.id==='exp-circuit-plc-do'||query.id==='exp-atg-bounds')await shot(query.id)
   await $('#undo').click({noWaitAfter:true});await saved();assert.deepEqual(sceneBody(await read()),sceneBody(base))
   data.uneventfulUndoRedo=true;report.caseList.push(data)
   console.log('PASS',query.id,...data.count)
  }
 }
 const first=await insert('exp-rc-live',2),main=first.nodes.slice(-2),batchA=main[0].experimentOrigin.batch
 const second=await insert('exp-rc-live',2),other=second.nodes.slice(-2),batchB=other[0].experimentOrigin.batch
 assert.notEqual(batchA,batchB);assert.ok(second.nodes.slice(1).every(n=>n.group===null))
 await rename(main[0].id,'A');await rename(main[1].id,'A')
 assert.match(await $('.cb-experiment-origin').innerText(),/来自 RC 阶跃响应/)
 await $('[data-act="highlightExperiment"]').click()
 assert.deepEqual(new Set(await page.locator('.batch-highlight').evaluateAll(rows=>rows.map(r=>r.dataset.id))),new Set(main.map(n=>n.id)))
 await shot('02-same-name-real-origin')
 await page.keyboard.press('Escape');assert.equal(await page.locator('.batch-highlight').count(),0)
 await choose([main[1].id])
 await $('#inspector select[data-bind-port="seriesA"]').selectOption('')
 await saved()
 assert.ok(!(await read()).edges.some(e=>e.to===main[1].id+'.seriesA'))
 assert.match(await $('.cb-experiment-origin').innerText(),/来自 RC 阶跃响应/)
 await page.keyboard.press('Control+d');await saved()
 const solo=(await read()).nodes.at(-1);assert.equal(solo.experimentOrigin,undefined)
 assert.match(await $('.cb-experiment-origin').innerText(),/来源未记录/)
 await choose(other.map(n=>n.id));await page.keyboard.press('Control+d');await saved()
 const full=await read(),newPart=full.nodes.slice(-2),copyBatch=newPart[0].experimentOrigin.batch
 assert.equal(copyBatch,newPart[1].experimentOrigin.batch)
 assert.ok(![batchA,batchB].includes(copyBatch))
 assert.ok(full.edges.some(e=>e.from===newPart[0].id+'.series'&&e.to===newPart[1].id+'.seriesA'))
 assert.ok(newPart.every(n=>!n.group))
 await $('#undo').click({noWaitAfter:true});await saved();assert.ok(!(await read()).nodes.some(n=>n.experimentOrigin?.batch===copyBatch))
 await $('#redo').click({noWaitAfter:true});await saved();assert.deepEqual(sceneBody(await read()),sceneBody(full))
 await page.reload();await ready();assert.deepEqual(sceneBody(await read()),sceneBody(full))
 const exported=await exportBoard('#pop #export','03-portable-origin.json')
 assert.deepEqual(sceneBody(exported),sceneBody(full))
 const compatible=await exportBoard('#pop [data-act="exportLegacyBoard"]','04-compatible-without-origin.json')
 assert.deepEqual(compatible.nodes,full.nodes.map(({experimentOrigin,...n})=>n));assert.deepEqual(compatible.edges,full.edges)
 const imported=await importBoard(exported)
 assert.notEqual(imported.docId,full.docId);assert.deepEqual(imported.nodes,full.nodes);assert.deepEqual(imported.edges,full.edges)
 report.provenance={originalBatch:batchA,secondBatch:batchB,completeCopy:copyBatch,singleDetached:true,historySeparateFromWiring:true,undo:true,redo:true,saved:true,portableRoundtrip:true,rc2CompatibilityExport:true,noForcedGroup:true}
 assert.deepEqual(report.pageErrors,[]);assert.deepEqual(report.outside,[]);assert.deepEqual(report.providerStarts,[])
 report.status='PASS';console.log('PASS provenance V10',JSON.stringify(report.provenance))
}catch(e){
 report.status='FAIL';report.error=String(e.stack??e)
 await shot('failure').catch(()=>{});throw e
}finally{
 await writeFile(join(out,'results.json'),JSON.stringify(report,null,2)+'\n');await browser.close()
 if(child.exitCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done}
}
