// Isolated 1.4.2 → 1.5 RC → 1.4.2, real Chromium and exported files.
// Temporary browser data contains synthetic boards only. No daily origin.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {join,resolve} from 'node:path'
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'

const root=resolve(import.meta.dirname,'..')
const legacyRelative=join('MathBoard-1.2.1-Source-and-Evidence','MathBoard-1.2.1','app')
assert.ok(process.argv.length===5,'node tests/rollback.mjs <isolated 1.4.2 root> <handoff samples> <output folder>')
const old=join(resolve(process.argv[2]),legacyRelative), app=join(root,'app'), sample=resolve(process.argv[3]), out=resolve(process.argv[4])
const tmp=await mkdtemp(join(tmpdir(),'mb-arch-synthetic-'))
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const version=async dir=>JSON.parse(await readFile(join(dir,'package.json'),'utf8')).version
assert.equal(await version(old),'1.4.2')
assert.equal(await version(app),'1.5.0-rc.2')
const evidence={started:new Date().toISOString(),platform:process.platform,node:process.version,checks:[],pages:[],pageErrors:[],outsideRequests:[],services:[]}
await mkdir(out,{recursive:true})
let service,ctx,p,origin,port
const sha=bytes=>createHash('sha256').update(ArrayBuffer.isView(bytes)?bytes:JSON.stringify(bytes)).digest('hex')
const sel=s=>p.locator(s).first()
const state=()=>p.evaluate(()=>window.mathboard.state())
const read=()=>p.evaluate(()=>window.mathboard.read())
const saved=()=>sel('#status[data-state="ok"]').waitFor({timeout:16000})
const statusChange=async()=>{
 try{await p.waitForFunction(()=>!!window.mathboard?.read?.()?.docId,null,{timeout:20000})}
 catch(error){
  evidence.startupFailure=await p.evaluate(()=>({
   url:location.origin, title:document.title, toast:document.querySelector('#toast')?.textContent,
   saved:document.querySelector('#status')?.textContent, ready:document.readyState
  })).catch(()=>({}))
  await screenshot('startup-failure.png').catch(()=>{})
  throw error
 }
}
const content=s=>({title:s.title,revision:s.revision,nodes:s.nodes,edges:s.edges,ink:s.ink,study:s.study})
const log=(name,data)=>{evidence.checks.push({name,status:'PASS',...data});console.log('PASS',name)}
async function finish(){
 if(ctx){await ctx.close();ctx=undefined}
 if(service?.exitCode===null&&service.signalCode===null){
  const exited=once(service,'exit');service.kill('SIGTERM');await exited
 }
 service=undefined
}
async function serve(dir){
 await finish()
 const serviceOut={version:await version(dir),lines:[]}
 evidence.services.push(serviceOut)
 service=spawn(process.execPath,['server.mjs'],{cwd:dir,env:{...process.env,PORT:port??'0',MB_MANAGED:'0',
  MB_DISABLE_PYTHON:'1',MB_DISABLE_AI:'1',MATHBOARD_PROFILE:'rc15-rollback-'+randomUUID(),TMPDIR:tmp,TMP:tmp,TEMP:tmp},stdio:['ignore','pipe','pipe']})
 service.stderr.setEncoding('utf8').on('data',v=>serviceOut.lines.push(v.slice(0,500)))
 origin=await new Promise((ok,no)=>{
  const timeout=setTimeout(()=>no(Error('isolated server did not bind')),16000)
  service.once('error',e=>{clearTimeout(timeout);no(e)})
  service.once('exit',code=>{clearTimeout(timeout);no(Error('isolated service exited '+code))})
  createInterface({input:service.stdout}).on('line',line=>{
   serviceOut.lines.push(line)
   const url=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
   if(url){clearTimeout(timeout);ok(url)}
  })
 })
 const actual=new URL(origin).port
 assert.ok(!['4317','4318','4319','4320'].includes(actual))
 if(port)assert.equal(actual,port)
 port=actual
}
async function open(name='same-origin'){
 if(ctx)await ctx.close()
 ctx=await chromium.launchPersistentContext(join(tmp,name),{headless:true,locale:'zh-CN',acceptDownloads:true,
  viewport:{width:1600,height:1000},
  ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 await ctx.route('**/*',route=>{
   const url=new URL(route.request().url())
   if(url.origin===new URL(origin).origin)return route.continue()
   evidence.outsideRequests.push(url.origin);return route.abort()
 })
 p=ctx.pages()[0]??await ctx.newPage()
 p.on('pageerror',e=>evidence.pageErrors.push(e.message.slice(0,350)))
 p.on('response',res=>{if(res.status()>=400) (evidence.failedResponses??=[]).push([new URL(res.url()).pathname,res.status()])})
 p.on('console',line=>{if(line.type()==='error') (evidence.consoleErrors??=[]).push(line.text().slice(0,300))})
 p.setDefaultTimeout(18000)
 await goto()
 evidence.pages.push({origin,browser:await p.evaluate(()=>navigator.userAgent),instance:name})
}
async function goto(){await p.goto(origin);await statusChange();await saved()}
async function setTitle(name){
 const input=sel('#title');await input.fill(name);await input.press('Enter')
 await p.waitForFunction(x=>window.mathboard.read().title===x,name);await saved()
}
async function upload(file,name=file.split(/[\\/]/).at(-1)){
 const raw=await readFile(file), before=await read(), pick=p.waitForEvent('filechooser')
 await sel('#docs').click();await sel('#pop #import').click()
 await (await pick).setFiles({name,mimeType:'application/json',buffer:raw})
 await p.waitForFunction(id=>window.mathboard.read().docId!==id,before.docId,{timeout:24000})
 await saved()
 return {raw,scene:await read()}
}
async function openExisting(id){
 await sel('#docs').click();await sel('#pop #openBoards').click();await sel('[data-doc="'+id+'"]').click()
 await p.waitForFunction(id=>window.mathboard.read().docId===id,id);await saved()
}
async function exportJSON(name){
 await sel('#docs').click()
 const x=p.waitForEvent('download')
 await sel('#pop #export').click()
 const bytes=await readFile(await (await x).path())
 await writeFile(join(out,name),bytes)
 return JSON.parse(bytes.toString('utf8'))
}
async function screenshot(file){
 await p.mouse.move(1,1)
 await p.screenshot({path:join(out,file),animations:'disabled'})
}
async function stroke(){
 await sel('#ink-pen').click()
 const pt=await sel('#board').evaluate(b=>{
  const r=b.getBoundingClientRect()
  for(let y=85;y<r.height-90;y+=24)for(let x=135;x<r.width-210;x+=24)
   if([0,25,60].every(t=>{const node=document.elementFromPoint(r.left+x+t,r.top+y);return b.contains(node)&&!node.closest('.node,button,#starter,#toast')}))return [r.left+x,r.top+y]
 })
 assert.ok(pt,'no blank ink coordinates available')
 await p.mouse.move(...pt);await p.mouse.down()
 await p.mouse.move(pt[0]+51,pt[1]+16,{steps:11});await p.mouse.up()
 await p.keyboard.press('Escape');await saved()
}
const val=(s,id)=>{const n=s.nodes.find(n=>n.id===id);assert.ok(n,id);return n}
function sourceMatches(original,migrated){
 assert.equal(migrated.title,original.title)
 assert.deepEqual(migrated.edges,original.edges)
 assert.deepEqual(migrated.study,original.study)
 if(original.ink)assert.deepEqual(migrated.ink,original.ink)
 assert.equal(migrated.nodes.length,original.nodes.length)
 for(const before of original.nodes){
   const after=val(migrated,before.id)
   for(const [key,v] of Object.entries(before))assert.deepEqual(after[key],v,before.id+'.'+key)
 }
}
const numeric=(n)=>Array.isArray(n.value)?n.value:n.value?.values??n.voltage
const eps=(v,b)=>assert.ok(Array.isArray(v)&&v.length===2&&v.every((x,i)=>typeof x==='number'&&Math.abs(x-b[i])<=1e-9),JSON.stringify({actual:v,wanted:b}))
async function rcValues(f){
 const t=Math.log(3)/2, B=(Math.exp(-t)-Math.exp(-3*t))/2,A=(Math.exp(-t)+Math.exp(-3*t))/2
 eps(numeric(val(await state(),'experiment')),[1,0])
 const card=sel('.node[data-id="experiment"] .node-title')
 await card.click()
 const input=sel('#inspector [data-prop="time"],#inspector [data-rc-property="time"],#inspector input[aria-label="ms"]')
 await input.waitFor()
 await input.fill(String(t));await input.press('Tab');await saved()
 const after=await state(), n=val(after,'experiment'), actual=numeric(n);eps(actual,[A,B])
 if(f==='01C.json'){
  const plot=val(after,'plot');eps(plot.inputVector??plot.value?.inputVector??plot.result?.inputVector,[A,B])
  assert.equal(plot.vectorId??plot.value?.vectorId,'experiment')
 }
 const speed=sel('#inspector [data-prop="speed"],#inspector [data-rc-property="speed"],#inspector input[aria-label="倍速"]')
 await speed.waitFor()
 await speed.fill('2');await speed.press('Tab');await saved()
 eps(numeric(val(await state(),'experiment')),[A,B])
 await screenshot(f.replace('.json','')+'-exact-voltage.png')
 const sameTime=numeric(val(await state(),'experiment'))
 const roundedDisplayed=await p.locator('.node[data-id="experiment"] [data-read="a"],.node[data-id="experiment"] [data-read="b"]').allTextContents()
 const rc=sel('.node[data-id="experiment"] [data-rc="play"]')
 const running=(isOn,id='experiment')=>p.waitForFunction(({isOn,id})=>window.mathboard.state().playing.includes(id)===isOn,{isOn,id})
 await rc.click();await running(true)
 await rc.click();await running(false);await saved()
 const paused=await read(), pausedTime=val(paused,'experiment').time
 await p.reload();await statusChange();await saved()
 assert.equal(val(await read(),'experiment').time,pausedTime)
 assert.deepEqual((await state()).playing,[])
 await card.click();await p.keyboard.press('Control+d');await saved()
 const copied=await read(), others=copied.nodes.filter(n=>n.type==='rc'&&n.id!=='experiment')
 assert.equal(others.length,1)
 assert.equal(others[0].time,pausedTime);assert.deepEqual(others[0].initial,[1,0])
 assert.deepEqual((await state()).playing,[])
 // The copy sits above the original at an offset. Use its visible Play
 // button; attempting to click the hidden original is not a UI operation.
 await sel('.node[data-id="'+others[0].id+'"] [data-rc="play"]').click();await running(true,others[0].id)
 await sel('#docs').click();await sel('#pop #new').click()
 await p.waitForFunction(id=>window.mathboard.read().docId!==id,copied.docId)
 await saved()
 const switchRevision=(await read()).revision
 await p.waitForTimeout(300)
 assert.deepEqual((await state()).playing,[])
 assert.equal((await read()).revision,switchRevision)
 await openExisting(copied.docId)
 assert.deepEqual((await state()).playing,[])
 assert.equal((await read()).nodes.filter(n=>n.type==='rc').length,2)
 await screenshot(f.replace('.json','')+'-clock-stopped.png')
 return {timeMs:t,initialVolts:[1,0],roundedDisplayed,
         expectedVolts:[A,B],actualVolts:actual,afterSpeedChange:sameTime, lifecycle:{pauseTime:pausedTime,cloneId:others[0].id,reopenStopped:true,newDocIdle:true,priorDocStoppedAfterReturn:true}}
}
try {
 if(!process.env.MB_TEST_ONLY_SAMPLE){
 await serve(old);await open()
 const boardPath=join(old,'public','courses','atg','ATG-B4.json'), lesson=JSON.parse(await readFile(boardPath,'utf8'))
 lesson.study.initial='合成笔记：试比较平方成本和指数成本。'
 lesson.study.variants=['合成反例，留待次日继续']
 const synthetic=join(tmp,'original-study-fixture.json')
 await writeFile(synthetic,JSON.stringify(lesson,null,2))
 await upload(synthetic)
 await stroke()
 const original=await read()
 assert.ok(original.ink.strokes.length===1)
 assert.equal(original.study.initial,lesson.study.initial)
 await exportJSON('01-original-142.json')
 await screenshot('01-original-142.png')
 await serve(app);await open()
 if((await read()).docId!==original.docId)await openExisting(original.docId)
 const loaded=await read()
 sourceMatches(original,loaded)
 assert.equal((await state()).nodes.some(n=>n.type==='atg'&&!n.error),true)
 await setTitle('仅候选副本修改 · 合成验收')
 const changed=await read()
 const exported=await exportJSON('02-candidate-edited.json')
 assert.deepEqual(content(exported),content(changed))
 await screenshot('02-candidate-edited.png')
 await finish();await serve(app);await open()
 assert.equal((await read()).docId,changed.docId)
 assert.deepEqual(content(await read()),content(changed))
 await serve(old);await open()
 assert.equal((await read()).docId,original.docId)
 assert.deepEqual(content(await read()),content(original))
 await screenshot('03-original-rollback.png')
 const reverted=await exportJSON('03-original-rollback.json')
 assert.deepEqual(content(reverted),content(original))
 log('V10 rollback', {sameTestOrigin:origin, original:sha(content(original)),rollback:sha(content(reverted)),
  candidate:sha(content(changed)), strokes:original.ink.strokes.length,study:original.study.initial,oldStorePreserved:true, candidateColdReadExact:true})
 }
 await serve(app);await open('independent-imports')
 const cases=['01A.json','01B.json','ATG-010-142.json','01C.json']; const requested=process.env.MB_TEST_ONLY_SAMPLE?.split(',')
 const samples=requested?cases.filter(x=>requested.includes(x)):cases;assert.ok(samples.length,'No sample selected')
 for(const name of samples){
  try{
   const file=name==='01C.json'?join(resolve(process.argv[2]),'board','01',name):join(sample,name)
   const {raw,scene}=await upload(file), original=JSON.parse(raw)
   sourceMatches(original,scene)
   const derived=(await state()).nodes.filter(n=>!['rect','text','formula'].includes(n.type))
   const exp1=await exportJSON(name.replace('.json','')+'-imported.json')
   assert.deepEqual(content(exp1),content(scene))
   await p.reload();await statusChange();await saved()
   assert.equal((await read()).docId,scene.docId)
   assert.deepEqual(content(await read()),content(scene))
   const second=await upload(file)
   assert.notEqual(second.scene.docId,scene.docId)
   sourceMatches(original,second.scene)
   await setTitle(second.scene.title+' · 独立副本')
   await openExisting(scene.docId)
   assert.deepEqual(content(await read()),content(scene))
   log('V07 '+name,{originalBytes:sha(raw),sourceFields:'exact subset preserved',first:scene.docId,second:second.scene.docId,roundtrip:true,
    graphSourceEdges:scene.edges.length,derived:derived.map(x=>({id:x.id,type:x.type,value:x.value,error:x.error}))})
   if(['01A.json','01C.json'].includes(name)){
    try {log('V04 '+name,await rcValues(name))}
    catch(e){evidence.checks.push({name:'V04 '+name,status:'FAIL',error:String(e.stack??e).split('\n').slice(0,7).join('\n')});await screenshot(name.replace('.json','')+'-V04-failure.png').catch(()=>{});process.exitCode=1}
   }
  }catch(e){
   evidence.checks.push({name:'V07 '+name,status:'FAIL',error:String(e.stack??e).split('\n').slice(0,7).join('\n')});await screenshot(name.replace('.json','')+'-V07-failure.png').catch(()=>{});process.exitCode=1
  }
 }
 assert.deepEqual(evidence.pageErrors,[])
 assert.deepEqual(evidence.outsideRequests,[])
} catch(e){
 evidence.error=String(e.stack??e).replaceAll(tmp,'<isolated>')
 throw e
} finally {
 evidence.finished=new Date().toISOString()
 await finish().catch(()=>{})
 await writeFile(join(out,'rollback-results.json'),JSON.stringify(evidence,null,2)+'\n')
 assert.match(tmp.replaceAll('\\','/').split('/').at(-1),/^mb-arch-synthetic-[a-zA-Z0-9]+$/)
 await rm(tmp,{force:true,recursive:true,maxRetries:5,retryDelay:100})
}
