// V09 deterministic browser transaction acceptance. Only the named localhost
// LTspice transport is simulated; no native program, fixtures or hardware run.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {createRequire} from 'node:module'
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {CIRCUIT_LIST} from '../app/public/circuit-catalog-data.js'
const root=resolve(import.meta.dirname,'..'),app=join(root,'app')
const out=resolve(process.argv[2]??await mkdtemp(join(tmpdir(),'cog-contrast-test-')))
const tokenDir=await mkdtemp(join(tmpdir(),'cog-contrast-isolated-'))
const testCase='plc-do',provider=CIRCUIT_LIST.find(x=>x.id===testCase).ltspice
const fake={id:provider,title:'QA 专用模拟对照来源（非 LTspice 实测）',kind:'circuit',available:true,origin:'simulation',engine:'QA simulated transport',channels:[{id:'out',label:'模拟参考值',unit:'V'}],timeUnit:'s'}
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const proc=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',
 MB_EXTERNAL_LTSPICE_ENABLE:'0',TMPDIR:tokenDir,TMP:tokenDir,TEMP:tokenDir},stdio:['ignore','pipe','pipe']})
const report={mode:'Real browser DOM and production candidate; localhost provider metadata/start/job/stop simulated only to control sequencing. Native LTspice NOT executed.',
 system:process.platform,node:process.version,checks:[],requests:[],errors:[],stderr:[],screenshots:[],outside:[]}
proc.stderr.on('data',s=>report.stderr.push(String(s).slice(0,500)))
const url=await new Promise((ok,no)=>{
 const timeout=setTimeout(()=>no(Error('isolated server timeout')),18000)
 createInterface({input:proc.stdout}).on('line',line=>{const addr=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];if(addr){clearTimeout(timeout);ok(addr)}})
 proc.once('exit',code=>{clearTimeout(timeout);no(Error('isolated server exited '+code))})
})
assert.notEqual(new URL(url).port,'4320')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
 args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-webgl']})
report.browser=browser.version()
const context=await browser.newContext({viewport:{width:1600,height:1000},locale:'zh-CN'})
const base=new URL(url).origin
let serial=0, holdSource=false, holdStart=false, releaseBlocked, failStart=false;
const jobs=new Map()
await context.route('**/*',async r=>{
 const req=r.request(), u=new URL(req.url())
 if(u.origin!==base&&u.protocol!=='data:'){report.outside.push(u.origin);return r.abort()}
 if(!u.pathname.startsWith('/api/external/'))return r.continue()
 if(u.pathname==='/api/external/sources'){
  if(holdSource){
   holdSource=false;report.requests.push({kind:'sources-held'})
   await new Promise(r=>{releaseBlocked=r})
  }
  const real=await (await r.fetch()).json()
  return r.fulfill({json:{...real,sources:[...real.sources.filter(s=>s.id!==provider),fake]}})
 }
 if(u.pathname==='/api/external/start'){
  const data=req.postDataJSON();
  if(data?.sourceId!==provider)return r.continue()
  const id='qa-sim-'+(++serial), shouldFail=failStart;report.requests.push({kind:'start',id,data})
  if(holdStart){holdStart=false;await new Promise(r=>{releaseBlocked=r})}
  if(shouldFail)return r.fulfill({status:503,json:{ok:false,error:'QA 人为模拟：本机处理失败'}})
  jobs.set(id,'running');return r.fulfill({json:{ok:true,jobId:id,sourceId:provider,status:'running'}})
 }
 if(u.pathname==='/api/external/stop'){
  const {jobId}=req.postDataJSON()??{};
  if(!jobs.has(jobId))return r.continue()
  report.requests.push({kind:'stop',id:jobId});jobs.set(jobId,'cancelled');
  return r.fulfill({json:{ok:true,jobId,status:'cancelled',sourceId:provider,count:0}})
 }
 const id=u.searchParams.get('jobId');if(!jobs.has(id))return r.continue()
 return r.fulfill({json:{ok:true,jobId:id,sourceId:provider,status:jobs.get(id),next:1,hasMore:false,samples:[]}})
})
const p=await context.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>report.errors.push(e.message))
const $=s=>p.locator(s).first()
const by=(id,sel='')=>$('.node[data-id="'+id+'"] '+sel)
const read=()=>p.evaluate(()=>window.mathboard.read())
const saved=()=>$('#status[data-state="ok"]').waitFor()
const contents=b=>({doc: b.docId,n:b.nodes,e:b.edges})
const startPress=async(bench)=>by(bench,'[data-cb-ltspice]').click()
const shot=async name=>{await p.mouse.move(0,0);await p.screenshot({path:join(out,name+'.png'),animations:'disabled'});report.screenshots.push(name+'.png')}
const pass=(name,details)=>{report.checks.push({name,status:'PASS',details});console.log('PASS',name)}
async function until(f){for(let i=0;i<100;i++){if(f())return;await wait(60)}throw Error('No expected synthetic transport event')}
async function menu(live=false){
 await $('#experimentsBtn').click();await $('#experimentCatalog').waitFor()
 if(live)await $('[data-circuit-combo-lt="'+testCase+'"]:enabled').waitFor()
 return $(live?'[data-circuit-combo-lt="'+testCase+'"]':'[data-circuit-combo="'+testCase+'"]')
}
async function openNew(){
 const prior=(await read()).docId;await $('#docs').click();await $('#pop #new').click()
 await p.waitForFunction(id=>window.mathboard.read().docId!==id,prior);await saved();return read()
}
async function importFixture(data){
 const prior=(await read()).docId,pick=p.waitForEvent('filechooser')
 await $('#docs').click();await $('#pop #import').click()
 await (await pick).setFiles({name:'isolated-synthetic-contrast.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
 await p.waitForFunction(id=>window.mathboard.read().docId!==id,prior);await saved();return read()
}
async function cards(count,edges){
 await p.waitForFunction(({count,edges})=>{
  const s=window.mathboard.read();return s.nodes.length===count&&s.edges.length===edges
 },{count,edges});await saved();return read()
}
async function undo(){await $('#undo').click({noWaitAfter:true});await saved();return read()}
async function redo(){await $('#redo').click({noWaitAfter:true});await saved();return read()}
function model(scene){return scene.nodes.find(n=>n.type==='circuitBench')}
function scope(scene){return scene.nodes.find(n=>n.type==='externalPlot')}
function fakeSource(scene){return scene.nodes.find(n=>n.type==='externalSource'&&n.sourceId===provider)}
async function status(id,val){await by(id,'[data-external-status][data-state="'+val+'"]').waitFor()}
try{
 await p.goto(url);await p.waitForFunction(()=>!!window.mathboard?.read()?.docId);await saved()
 const blank=await read()
 holdStart=true
 await (await menu(true)).click()
 const four=await cards(4,3),src=fakeSource(four)
 assert.equal(src.experimentOrigin.owner,model(four).id);await until(()=>!!releaseBlocked)
 assert.deepEqual(contents(await undo()),contents(blank));const release=releaseBlocked;releaseBlocked=undefined;release()
 await until(()=>report.requests.some(x=>x.kind==='stop'&&x.id==='qa-sim-1'))
 await p.waitForTimeout(180)
 assert.deepEqual(contents(await read()),contents(blank))
 const restored=await redo();assert.deepEqual(contents(restored),contents(four))
 await status(src.id,'offline');assert.equal(report.requests.filter(x=>x.kind==='start').length,1)
 pass('完整新建原子性 + 迟到任务清理+Redo 不重启',{cards:4,edges:3,start:1,stoppedLate:true})
 await openNew()
 const availableButton=await menu(true)
 holdSource=true
 await availableButton.click();await until(()=>!!releaseBlocked)
 const nextBlank=await openNew(),release2=releaseBlocked;releaseBlocked=undefined;release2()
 await p.waitForTimeout(350)
 assert.deepEqual(contents(await read()),contents(nextBlank))
 assert.equal(report.requests.filter(x=>x.kind==='start').length,1)
 pass('准备中切板不残留卡或启动',{sameEmpty:true})
 await (await menu()).click()
 const standard=await cards(3,2),bench=model(standard).id
 failStart=true
 await startPress(bench)
 const add=$('dialog.cb-contrast-dialog')
 assert.match(await add.innerText(),/复用 2 张，新增 1 张/)
 await add.getByText('添加并运行',{exact:true}).click()
 const augmented=await cards(4,3),attached=fakeSource(augmented)
 await status(attached.id,'failed');await shot('01-simulated-failure-retry')
 assert.deepEqual(augmented.nodes.slice(0,3),standard.nodes);
 failStart=false
 await startPress(bench)
 await status(attached.id,'running')
 const reconsidered=await read();assert.deepEqual(contents(reconsidered),contents(augmented))
 assert.equal(reconsidered.nodes.length,4);assert.equal(reconsidered.edges.length,3)
 const active=report.requests.filter(x=>x.kind==='start').at(-1).id
 assert.deepEqual(contents(await undo()),contents(standard))
 await until(()=>report.requests.some(x=>x.kind==='stop'&&x.id===active))
 pass('空 B 优先复用；失败可重跑；运行中只撤追加卡',{before:[3,2],after:[4,3],runFailed:true,rerunWithoutDuplicates:true,stopped:active})
 // Controlled cases imported via the public file UI, never populated through app diagnostics.
 const orig=structuredClone(standard),unrelated={...structuredClone(attached),id:'foreign-source',sourceId:'thermal-live'}
 delete unrelated.experimentOrigin
 const inlet=orig.nodes.find(n=>n.type==='externalPlot').id
 orig.nodes.push(unrelated);orig.edges.push({id:'foreign-line',from:'foreign-source.series',to:inlet+'.seriesB',kind:'data',label:'existing',arrow:true})
 const beforeBad=await importFixture(orig);await startPress(model(beforeBad).id)
 const conflict=$('dialog.cb-contrast-dialog');assert.match(await conflict.innerText(),/B 已接其他来源|保留/)
 await conflict.getByText('取消',{exact:true}).click();assert.deepEqual(contents(await read()),contents(beforeBad))
 await startPress(model(beforeBad).id);await conflict.getByText('另建对照',{exact:true}).click()
 const afterBad=await cards(6,5);
 assert.deepEqual(afterBad.nodes.slice(0,4),beforeBad.nodes);assert.deepEqual(afterBad.edges.slice(0,3),beforeBad.edges)
 assert.deepEqual(contents(await undo()),contents(beforeBad))
 pass('B 已接其他来源；取消无改动；另建不覆盖',{existingEdgesPreserved:true,added:[2,2],undoRestored:true})
 const noScope=structuredClone(standard)
 noScope.nodes=noScope.nodes.filter(n=>n.type!=='externalPlot');noScope.edges=noScope.edges.filter(e=>!e.to.endsWith('.seriesA'))
 const bare=await importFixture(noScope)
 await startPress(model(bare).id);assert.match(await $('dialog.cb-contrast-dialog').innerText(),/复用 1 张，新增 2 张/)
 await $('dialog.cb-contrast-dialog').getByText('添加并运行',{exact:true}).click();await cards(4,3)
 assert.deepEqual(contents(await undo()),contents(bare))
 pass('无示波器，只追加源和视图',true)
 const forFreeze=await importFixture(standard)
 const frozenLive=scope(forFreeze);
 await by(frozenLive.id,'[data-external-action=freeze]:enabled').click()
 const frozenBoard=await cards(4,2),savedTrace=frozenBoard.nodes.find(n=>n.type==='externalPlot'&&n.frozen!==undefined)
 assert.ok(savedTrace?.frozen?.some(trace=>trace?.lines?.some(line=>line.points.length>0)))
 await $('[data-layer="'+frozenLive.id+'"] button.body').click()
 await p.keyboard.press('Delete')
 const separated=await cards(3,1)
 assert.deepEqual(separated.nodes.find(n=>n.id===savedTrace.id),savedTrace)
 // Freezing zooms to the scopes. Locate the model through the real layers list.
 await $('[data-layer="'+model(separated).id+'"] .locate').click()
 await startPress(model(separated).id)
 await $('dialog.cb-contrast-dialog').getByText('添加并运行',{exact:true}).click()
 const supplemented=await cards(5,3)
 assert.deepEqual(supplemented.nodes.find(n=>n.id===savedTrace.id),savedTrace)
 assert.ok(!supplemented.edges.some(e=>e.to.startsWith(savedTrace.id+'.')))
 await shot('02-frozen-independent-preserved')
 assert.deepEqual(contents(await undo()),contents(separated))
 pass('真实冻结副本单独保存，不把新来源接回冻结卡',{samples:savedTrace.frozen[0].lines[0].points.length,newCards:2,newLines:2})
 const unknown=structuredClone(orig)
 unknown.nodes.find(n=>n.id==='foreign-source').sourceId=provider
 const unrecorded=await importFixture(unknown)
 await startPress(model(unrecorded).id)
 assert.match(await $('dialog.cb-contrast-dialog').innerText(),/来源归属未记录/)
 await $('dialog.cb-contrast-dialog').getByText('取消',{exact:true}).click()
 assert.deepEqual(contents(await read()),contents(unrecorded))
 pass('同提供方但无归属记录，不覆盖已有来源',true)
 assert.deepEqual(report.outside,[]);assert.deepEqual(report.errors,[])
 report.status='PASS'
}catch(e){report.status='FAIL';report.error=String(e.stack??e);await shot('failure').catch(()=>{});throw e}
finally{
 if(releaseBlocked)releaseBlocked()
 await writeFile(join(out,'results.json'),JSON.stringify(report,null,2)+'\n')
 await browser.close()
 if(proc.exitCode===null){const done=once(proc,'exit');proc.kill('SIGTERM');await done}
}
