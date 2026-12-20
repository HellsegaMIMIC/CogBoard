import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {app} from './ready142.mjs'
const old=process.env.MB142_LEGACY_APP
assert.ok(old,'Set MB142_LEGACY_APP to the app of an isolated original 1.4.1.')
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const out=process.argv[2]||join(import.meta.dirname,'..','evidence142','rollback')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-background-networking']})
const page=await browser.newPage({viewport:{width:1366,height:768}})
const result={browser:browser.version(),platform:process.platform,checks:{},pageErrors:[]}
page.on('pageerror',e=>result.pageErrors.push(e.message))
let proc,url
async function start(cwd,port){
 proc=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,PORT:String(port),MB_MANAGED:'0',MATHBOARD_PROFILE:'rollback142'},stdio:['ignore','pipe','inherit']})
 return new Promise((ok,no)=>{
  const timer=setTimeout(()=>no(Error('listener timeout')),12000)
  proc.once('exit',code=>{clearTimeout(timer);no(Error('listener exited '+code))})
  proc.stdout.setEncoding('utf8').on('data',s=>{const m=s.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);ok(m[0])}})
 })
}
async function stop(){
 if(proc&&proc.exitCode===null&&proc.signalCode===null){const done=once(proc,'exit');proc.kill();await done}
}
const ready=()=>page.waitForFunction(()=>!!window.mathboard?.read&&document.querySelector('#status').dataset.state==='ok')
const read=()=>page.evaluate(()=>mathboard.read())
const state=()=>page.evaluate(()=>mathboard.state())
async function go(){await page.goto(url,{waitUntil:'domcontentloaded'});await ready()}
try{
 const fixture=JSON.parse(await readFile(join(old,'public','courses','atg','ATG-B4.json'),'utf8'))
 fixture.study.initial='合成验收作答';fixture.study.hints=2;fixture.study.variants=['合成历史预测']
 url=await start(old,0);await go()
 const port=new URL(url).port
 await page.locator('input#jsonFile').setInputFiles({name:'legacy-test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
 await page.waitForFunction(()=>mathboard.read().study?.initial==='合成验收作答')
 await ready()
 // A stroke on the real canvas, with all network access confined to loopback.
 await page.locator('#ink-pen').click()
 const board=await page.locator('#board').boundingBox()
 await page.mouse.move(board.x+95,board.y+80);await page.mouse.down();await page.mouse.move(board.x+144,board.y+92,{steps:8});await page.mouse.up()
 await page.waitForFunction(()=>mathboard.read().ink?.strokes.length===1)
 await ready()
 const original=await read()
 await stop();assert.equal(await start(app,port),url);await go()
 const migrated=await read()
 assert.deepEqual(migrated.ink,original.ink);assert.deepEqual(migrated.study,original.study)
 assert.deepEqual(migrated.nodes.map(n=>n.id),original.nodes.map(n=>n.id))
 assert.equal(migrated.edges.length,original.edges.length+1)
 assert.ok(migrated.edges.some(e=>e.to==='b4s1-proof.conditions'))
 const graph=(await state()).nodes.find(n=>n.id==='b4s1-proof')
 assert.equal(graph.value.applicabilityMap.terms,'satisfied')
 const title=page.locator('#title')
 await title.fill('仅新版副本写入');await title.press('Enter');await ready()
 assert.equal((await read()).title,'仅新版副本写入')
 await page.reload();await ready();assert.equal((await read()).title,'仅新版副本写入')
 await page.screenshot({path:join(out,'migrated.png')})
 // Repeated import yields independent IDs and never mutates the migrated row.
 const importFixture=async previous=>{
  await page.locator('input#jsonFile').setInputFiles({name:'same-fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))})
  await page.waitForFunction(p=>mathboard.read().docId!==p,previous);await ready();return (await read()).docId
 }
 const c1=await importFixture(original.docId),c2=await importFixture(c1)
 assert.equal(new Set([original.docId,c1,c2]).size,3)
 await stop();assert.equal(await start(old,port),url);await go()
 const rolled=await read();assert.deepEqual(rolled,original)
 result.checks={sameOrigin:true,sourceBoard:original.docId,originalStrokes:original.ink.strokes.length,
  originalStudy:original.study,allNodeIdsUnchanged:true,edgesAdded:1,duplicateImports:[c1,c2],oldStoreDeepEqual:true}
 assert.deepEqual(result.pageErrors,[])
}finally{await writeFile(join(out,'results.json'),JSON.stringify(result,null,2));await browser.close();await stop()}
console.log('1.4.1 → 1.4.2 → 1.4.1, original board and ink preserved')
