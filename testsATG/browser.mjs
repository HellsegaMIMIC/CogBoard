import {clickBoard,createExpression} from './board-menu-test.mjs'
// Chromium acceptance runner. Only normal visible controls mutate the documents.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
const root=resolve(import.meta.dirname,'..')
const app=join(root,'app')
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const temp=await mkdtemp(join(tmpdir(),'mb-atg-ui-'))
const out=resolve(process.argv[2]||join(root,'evidenceATG','browser'))
await mkdir(out,{recursive:true})
const log={timestamp:new Date().toISOString(),node:process.version,platform:process.platform,mode:'Chromium GUI via Playwright; diagnostic snapshots read only; isolated user profile, ephemeral loopback, no model',checks:[],errors:[],outsideRequests:[],screens:[]}
const child=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'atg-tests-'+randomUUID(),TMPDIR:temp,TEMP:temp,TMP:temp},stdio:['ignore','pipe','inherit']})
const url=await new Promise((ok,no)=>{
 const timer=setTimeout(()=>no(Error('Loopback server timed out')),12000)
 child.once('error',no)
 child.once('exit',code=>{clearTimeout(timer);no(Error('Loopback server exited '+code))})
 createInterface({input:child.stdout}).on('line',line=>{const match=line.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);ok(match[0])}})
})
let context,page
let recorder
const pkg=JSON.parse(await readFile(join(app,'package.json'),'utf8'))
log.appVersion=pkg.version
const pause=()=>process.env.ATG_RECORD_PAUSE?page.waitForTimeout(1300):Promise.resolve()
const visible=s=>page.locator(s).first()
const click=s=>clickBoard(page,s)
const read=()=>page.evaluate(()=>window.mathboard.read())
const state=()=>page.evaluate(()=>window.mathboard.state())
const waitReady=()=>page.waitForFunction(()=>Boolean(window.mathboard?.read()?.docId))
const waitSaved=()=>page.locator('#status[data-state=ok]').waitFor({timeout:10000})
const tool=(id,n=0)=>page.locator('.node[data-type="atg"][data-atg="'+id+'"]').nth(n)
const card=(id,sel,n=0)=>tool(id,n).locator(sel).first()
const cardStudy=s=>page.locator('#atg-study '+s).first()
const val=async(id,n=0)=>(await state()).nodes.filter(x=>x.type==='atg'&&x.tool===id)[n]?.value
const only=process.env.ATG_TESTS?new RegExp(process.env.ATG_TESTS):null
const ask=async(label,fn)=>{
 if(only&&!only.test(label))return
 try {const result=await fn();log.checks.push({label,pass:true,result});console.log('PASS',label)}
 catch(e){log.checks.push({label,pass:false,error:e.message});console.error('FAIL',label,e.message);await capture('failure-'+log.checks.length).catch(()=>{})}
}
async function capture(name){
 await page.mouse.move(8,8)
 const file=name+'.png'
 const data=await page.screenshot({path:join(out,file),animations:'disabled'})
 log.screens.push({name:file,sha256:createHash('sha256').update(data).digest('hex'),width:data.readUInt32BE(16),height:data.readUInt32BE(20)})
}
async function open(width=1366,height=768){
 context=await chromium.launchPersistentContext(join(temp,'profile'),{...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),viewport:{width,height},args:['--disable-background-networking','--no-sandbox']})
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===new URL(url).origin||u.protocol==='blob:')return r.continue();log.outsideRequests.push(u.origin);return r.abort()})
 page=context.pages()[0]||await context.newPage()
 page.setDefaultTimeout(5500)
 page.on('pageerror',e=>log.errors.push(e.message))
 page.on('dialog',d=>log.errors.push('unexpected modal: '+d.message())&&d.dismiss())
 await page.goto(url)
 await waitReady()
 log.browser=await page.evaluate(()=>navigator.userAgent)

}
async function menuHome(id){
 await click('#courses')
 await page.locator('#pop').waitFor()
 await page.locator('[data-atg-course="'+id+'"]').first().waitFor({state:'attached'})
 const disclosure=page.locator('#legacyAtg:not([open]) summary')
 if(await disclosure.count())await disclosure.click()
 await click('[data-atg-course="'+id+'"]')
 await page.waitForFunction(k=>window.mathboard.read().docId==='course-'+k,id)
}
async function course(id){
 if((await read()).docId.endsWith(id))return
 const isLab=id.startsWith('LAB-')
 const home=isLab?'LAB-T1':'ATG-00'
 if(!(await read()).docId.endsWith(home))await menuHome(home)
 if(id!==home){
  if(isLab){
   await click('#fit')
   await click('[data-study-card=nav] [data-action=toggle]')
   await click('[data-study-card=guide] details summary')
  }else await click('#fit')
  await click('#atg-world [data-go="'+id+'"]')
 }
 await page.waitForFunction(id=>window.mathboard.read().docId.endsWith(id),id)
}
async function openGuide(){await click('[data-study-card=nav] [data-action=toggle]')}
async function overviewExperiment(){
 await course('ATG-00')
 await click('#fit')
 await click('[data-study-card=welcome] [data-action=experiment]')
}
async function textInput(l,v){
 await l.fill(String(v))
 await l.press('Enter')
}
async function create(t){await createExpression(page,t);await tool(t).waitFor()}
async function config(t,obj,n=0){
 await tool(t,n).locator('.node-title').click()
 const body=page.locator('#atgAdvanced')
 if(await body.count()&&!(await body.getAttribute('open')!==null)) await body.locator('summary').click()
 const input=page.locator('#atgConfig')
 await input.fill(JSON.stringify(obj,null,2))
 if(process.env.ATG_DEBUG)console.log('before config',await input.inputValue(),await visible('#applyAtgConfig').count(),(await read()).selection)
 await click('#applyAtgConfig')
 if(process.env.ATG_DEBUG)console.log('after config',(await read()).nodes.filter(x=>x.tool===t)[n],await page.locator('#toast').allTextContents())
 await page.waitForFunction(({t,n,obj})=>JSON.stringify(window.mathboard.read().nodes.filter(x=>x.tool===t)[n]?.config)===JSON.stringify(obj),{t,n,obj},{timeout:2000}).catch(async()=>{throw Error('工具配置未持久化 '+t+' · 提示: '+await page.locator('#toast').textContent().catch(()=>''))})
}
async function beginRecording(){
 const cdp=await context.newCDPSession(page),frames=[]
 cdp.on('Page.screencastFrame',async e=>{
  // Capture actual Chrome composited frames and source timestamps; no fabricated pointer.
  if(frames.length<350)frames.push({bytes:Buffer.from(e.data,'base64'),time:e.metadata.timestamp})
  await cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{})
 })
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:76,maxWidth:1280,maxHeight:720,everyNthFrame:1})
 recorder={cdp,frames}
}
async function endRecording(){
 if(!recorder)return
 const {cdp,frames}=recorder;recorder=undefined
 await cdp.send('Page.stopScreencast').catch(()=>{})
 await cdp.detach().catch(()=>{})
 if(frames.length<2)return
 const folder=join(out,'capture-'+String(log.checks.length))
 await mkdir(folder,{recursive:true})
 const commands=['ffconcat version 1.0']
 for(let i=0;i<frames.length;i++){
  const name=String(i).padStart(4,'0')+'.jpg'
  await writeFile(join(folder,name),frames[i].bytes)
  commands.push("file '"+name+"'")
  const dt=frames[i+1]?.time-frames[i].time
  if(Number.isFinite(dt)&&dt>0)commands.push('duration '+String(dt))
 }
 await writeFile(join(folder,'timing.ffconcat'),commands.join('\n')+'\n')
 ;(log.rawRecordings??=[]).push({folder:folder.split('/').pop(),count:frames.length,seconds:frames.at(-1).time-frames[0].time,source:'Chrome DevTools Page.screencastFrame'})
}
const close=async()=>{if(context){await endRecording();await context.close();context=undefined}}
try {
 await open(process.env.ATG_PREVIEW?1920:1366,process.env.ATG_PREVIEW?1080:768)
 await ask('总板：真实课程入口，1366×768',async()=>{await course('ATG-00');await capture('01-overview-1366');return{docId:(await read()).docId}})
 await ask('先看总板联动：解绑、档数和几何三个互不混淆的操作',async()=>{
  await overviewExperiment()
  const row=async()=>{const t=await val('T2'),g=await val('T4');return {value:t.value,count:t.count,allowed:t.nonzero,cost:g.cost}}
  const before=await row()
  assert.deepEqual(before,{value:0,count:8,allowed:2,cost:1.5})
  await capture('A-共享时010不成立')
  await card('T2','[data-atg="unbind"][data-i="1"]').click()
  const after=await row();assert.equal(after.value,1);assert.equal(after.allowed,4)
  await capture('B-解绑后010可出现')
  await click('#undo')
  await textInput(card('T2','[data-atg="domain"]'),4)
  const four=await row();assert.equal(four.count,64);assert.equal(four.allowed,4);assert.ok(Math.abs(four.cost-3)<1e-9)
  await capture('C-四档与三角形')
  const svg=card('T4','svg[data-hull]')
  const center=async i=>{const b=await svg.locator('circle[data-point="'+i+'"]').boundingBox();assert.ok(b);return {x:b.x+b.width/2,y:b.y+b.height/2}}
  const [a,b,c]=await Promise.all([center(0),center(1),center(2)])
  await page.mouse.move(c.x,c.y);await page.mouse.down();await page.mouse.move((a.x+b.x)/2,(a.y+b.y)/2,{steps:10});await page.mouse.up()
  const flat=await row();assert.deepEqual([flat.count,flat.allowed],[64,4]);assert.ok(Math.abs(flat.cost-2)<.015,JSON.stringify(flat))
  await capture('D-拖成线段只改成本')
  await click('#undo');await click('#undo')
  assert.deepEqual(await row(),before)
  return {before,after,four,flat}
 })
 await ask('预览：010 从不合法到合法，保留书面预测',async()=>{
  await course('ATG-01')
  const first=await val('T2')
  assert.equal(first.value,0)
  if(await cardStudy('[data-answer="initial"]').count()){
   await openGuide()
   await cardStudy('[data-answer="initial"]').fill('我猜 010 不会出现：共用同一只开关，三个读数应该相同。')
   await cardStudy('[data-answer="initial"]').blur()
  }
  await click('[data-study-card=guide] [data-action=experiment]')
  await capture('preview-02-010-before')
  await card('T2','[data-atg="unbind"][data-i="1"]').click()
  const next=await val('T2')
  assert.equal(next.value,1)
  assert.deepEqual(next.allowed,['000','010','101','111'])
  await capture('preview-03-010-after')
  return {before:first.allowed,after:next.allowed}
 })
 for(let i=1;i<=12;i++){
  const id='ATG-'+String(i).padStart(2,'0')
  await ask('课板 '+id+'：可进入，包含原生工具，再回总板',async()=>{
   await course(id)
   const s=await read()
   assert.ok(s.nodes.some(x=>x.type==='atg'),'required native tool not found')
   if([1,5,9,10,11,12].includes(i))await capture('lesson-'+i)
   if(await page.locator('#atg-study [data-step="1"]').count()){
    await openGuide()
    await click('#atg-study [data-step="1"]')
    await click('[data-study-card=guide] [data-action=experiment]')
   }
   const ret=page.locator('[data-go="ATG-00"]:visible').first()
   if(await ret.count()){
    await ret.click()
    await page.waitForFunction(()=>window.mathboard.read().docId.endsWith('ATG-00'))
   }else await course('ATG-00')
   return s.nodes.filter(x=>x.type==='atg').map(x=>x.tool)
  })
 }
 await ask('实验室入口：九个板和空白工具',async()=>{
  const keys=[]
  for(let i=1;i<=9;i++){await course('LAB-T'+i);assert.ok((await read()).nodes.some(x=>x.tool==='T'+i));keys.push('T'+i)}
  await click('#new');await page.waitForFunction(()=>window.mathboard.read().nodes.length===0)
  await create('T2');await capture('02-blank-tool')
  return keys
 })
 await ask('从空白板改变有限约束并撤销',async()=>{
  await click('#new')
  await page.waitForFunction(()=>window.mathboard.read().nodes.length===0)
  await create('T2')
  await beginRecording()
  const trace=[]
  const counts=async()=>{const v=await val('T2');return v?.nonzero??v?.allowedCount??v?.tensor?.nnz??v?.allowed?.length}
  trace.push(await counts())
  await card('T2','[data-atg="unbind"][data-i="1"]').click()
  trace.push(await counts())
  await capture('03-blank-constraint-release')
  await click('#undo')
  trace.push(await counts())
  await endRecording()
  assert.deepEqual(trace,[2,4,2])
  return trace
 })
 await ask('B02：记录原答及一层提示，保存并退出浏览器后恢复',async()=>{
  await course('ATG-01')
  await openGuide()
  const answer='我先猜 010 不能出现，因为外边两端被我当成同一个变量。'
  await cardStudy('[data-answer="initial"]').fill(answer)
  await cardStudy('[data-answer="initial"]').blur()
  await cardStudy('[data-action="hint"]').click()
  await waitSaved()
  const s=await read();assert.equal(s.study.initial,answer);assert.ok(s.study.hints>=1)
  await close();await open()
  const t=await read();assert.equal(t.docId,s.docId);assert.deepEqual(t.study,s.study)
  assert.equal(await cardStudy('[data-answer="initial"]').inputValue(),answer)
  return {answer,tips:t.study.hints}
 })
 await ask('B04：同一数据实际联动，四档/共线/撤销',async()=>{
  await course('ATG-05')
  await beginRecording()
  const row=async()=>{const t=await val('T2'),g=await val('T4');return [t?.tensor?.shape,t?.nonzero,g?.cost]}
  const before=await row()
  await capture('preview-04-triangle-two-choices');await pause()
  assert.deepEqual(before.slice(0,2),[[2,2,2],2]);assert.ok(Math.abs(before[2]-1.5)<1e-9)
  await textInput(card('T2','[data-atg="domain"]'),4)
  const four=await row()
  assert.deepEqual(four.slice(0,2),[[4,4,4],4]);assert.ok(Math.abs(four[2]-3)<1e-9)
  await capture('05-four-choices-linked');await pause()
  const svg=card('T4','svg[data-hull]')
  const center=async i=>{const b=await svg.locator('circle[data-point="'+i+'"]').boundingBox();assert.ok(b);return {x:b.x+b.width/2,y:b.y+b.height/2}}
  const [a,b,c]=await Promise.all([center(0),center(1),center(2)])
  await page.mouse.move(c.x,c.y);await page.mouse.down();await page.mouse.move((a.x+b.x)/2,(a.y+b.y)/2,{steps:7});await page.mouse.up()
  const flat=await row()
  assert.deepEqual(flat.slice(0,2),four.slice(0,2));assert.ok(Math.abs(flat[2]-2)<.015,JSON.stringify(flat))
  await capture('06-collinear-indices-stay');await pause()
  await click('#undo');const first=await row();assert.ok(Math.abs(first[2]-3)<1e-9);await pause()
  await click('#undo');assert.deepEqual(await row(),before)
  await endRecording()
  return{before,four,flat}
 })
 await ask('B05：改整除与范数分别失败，不篡改数学陈述',async()=>{
  await course('ATG-09')
  const valid=await val('T8')
  assert.ok(valid.ok,JSON.stringify(valid.issues))
  await textInput(card('T6','[data-atg="a"]'),255)
  const bad=await val('T8')
  assert.equal(bad.ok,false);assert.equal(bad.lower,null)
  await capture('07-divisibility-fails')
  await click('#undo')
  await textInput(card('T8','[data-atg="errorCell"][data-key="L"][data-i="0"]'),'1/2')
  const miss=await val('T8')
  assert.equal(miss.gate,false);assert.equal(miss.lower,null)
  await capture('08-analytic-threshold-fails')
  await click('#undo')
  assert.equal((await val('T8')).ok,true)
  await course('ATG-10')
  await card('T9','[data-atg="toggle"][data-key="terms"]').click()
  const graph=await val('T9')
  assert.ok(graph.gaps.includes('max'));assert.ok(!graph.gaps.includes('spectrum'))
  await capture('09-dependency-only')
  await click('#undo')
  assert.ok(!(await val('T9')).gaps.includes('max'))
  return{valid:[valid.epsilon,valid.lower],divisibility:bad.issues,threshold:[miss.t,miss.gate],remainingGap:graph.gaps}
 })
 await ask('B06：导入原始样板与坏文件原子拒绝',async()=>{
  const file=join(root,'docs','atg','commission','sample','ATG-01.json')
  const old=await read()
  await page.locator('#jsonFile').setInputFiles(file)
  await page.waitForFunction(id=>window.mathboard.read().docId!==id,old.docId)
  await waitSaved()
  const first=await read()
  const original=JSON.parse(await readFile(file,'utf8'))
  assert.equal(first.nodes.length,original.nodes.length)
  assert.equal(first.edges.length,original.edges.length)
  assert.notEqual(first.docId,original.docId)
  await capture('10-original-ATG-01-immutable')
  for(const [name,contents] of [
   ['bad-json','{not json'],
   ['broken-link',JSON.stringify({...first,edges:[...first.edges,{id:'broken-edge',kind:'visual',from:'not-here',to:first.nodes[0].id,label:'',arrow:true}]})]
  ]){
   await page.locator('#jsonFile').setInputFiles({name:name+'.json',mimeType:'application/json',buffer:Buffer.from(contents)})
   await page.waitForTimeout(400)
   assert.deepEqual(await read(),first)
  }
  await page.locator('#jsonFile').setInputFiles(file)
  await page.waitForFunction(id=>window.mathboard.read().docId!==id,first.docId)
  const again=await read();assert.equal(again.nodes.length,first.nodes.length)
  return{sourceCount:first.nodes.length,newId:again.docId}
 })
 await ask('B07：从空白板构建三轴设备读数、矩阵连接和两组测点',async()=>{
  if(process.env.ATG_RECORD_PAUSE)await beginRecording()
  await click('#new')
  await page.waitForFunction(()=>window.mathboard.read().nodes.length===0)
  await create('T1');await pause()
  await config('T1',{tensor:{axes:['设备','时刻','通道'],shape:[2,3,4],values:Array.from({length:24},(_,i)=>100*Math.floor(i/12)+10*(Math.floor(i/4)%3)+i%4)},order:[],rows:['设备'],fixed:{通道:3},focus:[1,2,3]})
  const t=await val('T1');assert.equal(t.value,123);assert.deepEqual(t.matrix,[[3,13,23],[103,113,123]])
  await create('T3');await pause()
  await config('T3',{left:[[0,0,0]],right:[[1,0],[0,1],[-1,0]],op:'contract',pairs:[[1,0]],order:[],focus:[]})
  const bid=(await read()).nodes.find(n=>n.tool==='T1').id
  const input=page.locator('#inspector select[data-bind-port="left"]')
  await input.selectOption(bid+'.matrix')
  const op=await val('T3');assert.deepEqual(op.matrix,[[-20,13],[-20,113]])
  await create('T4');await pause()
  const points=[{id:'A',x:0,y:0},{id:'B',x:2,y:0},{id:'C',x:2,y:3},{id:'D',x:0,y:3},{id:'E',x:1,y:1}]
  const groups=[{id:'外部测点',ports:['A','B','C','D','E'],d:2},{id:'同边测点',ports:['A','B'],d:2}]
  await config('T4',{points,groups,extra:[]})
  const g=await val('T4');assert.deepEqual(g.groups.map(x=>x.delta),[5,2])
  await capture('11-unrelated-instrument-board');await pause()
  const [dl]=await Promise.all([page.waitForEvent('download'),click('#export')])
  const file=join(out,'instrument-board.json')
  await dl.saveAs(file)
  const bytes=JSON.parse(await readFile(file,'utf8'))
  assert.ok(bytes.edges.some(e=>e.from===bid+'.matrix'))
  await page.locator('#jsonFile').setInputFiles(file)
  await page.waitForFunction(id=>window.mathboard.read().docId!==id,bytes.docId)
  await waitSaved()
  assert.deepEqual((await val('T3')).matrix,op.matrix)
  await pause();await endRecording()
  return {matrix:op.matrix,original:t.value,deltas:g.groups.map(x=>x.delta)}
 })
 await ask('保持板 ID 和内容，关闭并重开；1920×1080',async()=>{
  await waitSaved()
  const before=await read()
  await close()
  await open(1920,1080)
  const after=await read()
  assert.equal(after.docId,before.docId)
  assert.deepEqual(after.nodes,before.nodes)
  assert.deepEqual(after.edges,before.edges)
  await capture('04-close-reopen-1920')
  return{version:log.appVersion,nodes:after.nodes.length}
 })
 await ask('页面错误与外部请求',async()=>{assert.deepEqual(log.errors,[]);assert.deepEqual(log.outsideRequests,[]);return'none'})
} finally {
 await close()
 child.kill()
 await writeFile(join(out,'result.json'),JSON.stringify(log,null,2))
 await rm(temp,{recursive:true,force:true})
}
if(log.checks.some(x=>!x.pass))process.exitCode=1
