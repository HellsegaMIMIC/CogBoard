// User-path, real PyTorch acceptance. No response mocks; only the local server is reachable.
// From the repository root: MB_PYTHON=/absolute/venv/bin/python CHROMIUM_PATH=/absolute/chromium node tests/nn-learning-browser.mjs <evidenceDir>
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync} from 'node:fs'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {createInterface} from 'node:readline'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'

const root=resolve(import.meta.dirname,'..'),app=join(root,'app')
const out=resolve(process.argv[2]??join(root,'evidence-nn-learning'))
const onlyLessons=process.argv.includes('--lessons-only')
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const browserExe=process.env.CHROMIUM_PATH||[
 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].find(p=>existsSync(p))
await mkdir(out,{recursive:true})
const server=spawn(process.execPath,['server.mjs'],{cwd:app,stdio:['ignore','pipe','pipe'],
 env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'0',
  MB_EXTERNAL_LTSPICE_ENABLE:'0',MB_BACKUP_DIR:join(out,'isolated-backups'),MATHBOARD_PROFILE:'nn-qa-'+randomUUID()}})
const exited=once(server,'exit'),errors=[],outbound=[],checks=[],responses=[],responseReads=[]
let browser,page,url,serverErrors='',failure=null
server.stderr.on('data',b=>serverErrors+=b)
const pass=(test,result)=>{checks.push({test,result});console.log('PASS',test,JSON.stringify(result??true))}
const q=s=>page.locator(s),card=id=>q('.node[data-id="'+id+'"]')
const read=()=>page.evaluate(()=>window.mathboard.read())
const save=()=>q('#status[data-state=ok]').waitFor()
const sceneNode=async id=>(await read()).nodes.find(n=>n.id===id)
const action=(id,name)=>card(id).locator('[data-nn-action="'+name+'"]')
const visible=async s=>q(s).isVisible()
const capture=name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'})
const close=(a,b,tol=1e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' ≠ '+b)
async function ready(){
 await page.waitForFunction(()=>typeof window.mathboard?.read==='function');await save()
}
async function layout(on){
 for(const [panel,button] of [['left','leftToggle'],['right','rightToggle']])
  if(await visible('#'+panel)!==on)await q('#'+button).click()
}
async function place(type, title, x,y){
 await q('#moreTools').click()
 await q('#toolSearch').fill(title)
 await q('#toolMatchRows [data-create-id="'+type+'"]').click()
 const box=await q('#board').boundingBox()
 await page.mouse.click(box.x+x,box.y+y)
 const n=q('.node[data-type="'+type+'"]')
 if(type==='matrix'){await q('#editor[open]').waitFor();await q('#accept').click()}
 await n.waitFor()
 return n.getAttribute('data-id')
}
async function select(id){
 if(!await visible('#left'))await q('#leftToggle').click()
 if(!await visible('#right'))await q('#rightToggle').click()
 await q('[data-layer="'+id+'"] .body').click()
}
async function bind(to,port,from){
 await select(to)
 await q('#inspector [data-bind-port="'+port+'"]').selectOption(from)
 const s=await read()
 assert.ok(s.edges.some(e=>e.kind==='data'&&e.from===from&&e.to===to+'.'+port),from+' → '+to+'.'+port)
}
async function use(id, name){
 const waiter=page.waitForResponse(r=>r.url()===url+'science/compute'&&r.request().postDataJSON()?.operation==='nnRun',{timeout:95000})
 await action(id,name).click()
 return realReply(await waiter)
}
async function realReply(reply){
 assert.equal(reply.status(),200)
 const r=await reply.json()
 assert.equal(r.ok,true,JSON.stringify(r))
 assert.equal(r.engine,'PyTorch',JSON.stringify(r))
 assert.ok(r.version&&r.diagnostics?.torchWorker?.generation>=1,JSON.stringify(r.diagnostics))
 assert.ok(r.value&&r.value.trace&&r.value.checkpoint)
 return r.value
}
async function waitStep(id,step){
 await page.waitForFunction(([id,target])=>[...document.querySelectorAll('.node[data-id="'+id+'"] [data-nn-step]')].some(el=>Number(el.dataset.nnStep||el.textContent.match(/\d+/)?.[0])===target),[id,step])
}
async function edit(id,name,v){
 const f=card(id).locator('[name="'+name+'"]')
 if(await f.evaluate(el=>el.tagName==='SELECT'))await f.selectOption(String(v))
 else await f.fill(String(v))
}

try{
 url=await new Promise((yes,no)=>{
  const timeout=setTimeout(()=>no(Error('local server start timed out '+serverErrors)),20000)
  server.once('exit',n=>{clearTimeout(timeout);no(Error('local server exited '+n+' '+serverErrors))})
  createInterface({input:server.stdout}).on('line',l=>{const m=l.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];if(m){clearTimeout(timeout);yes(m)}})
 })
 browser=await chromium.launch({headless:true,executablePath:browserExe,args:[
  '--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'
 ]})
 const ctx=await browser.newContext({viewport:{width:1920,height:1160},deviceScaleFactor:1,acceptDownloads:true})
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===new URL(url).origin||['blob:','data:'].includes(u.protocol))return r.continue()
  outbound.push(u.origin);return r.abort()})
 page=await ctx.newPage();page.setDefaultTimeout(25000)
 page.on('pageerror',e=>errors.push(e.stack??e.message))
 let trainingRequests=0
 page.on('request',r=>{if(r.url()===url+'science/compute'&&r.postDataJSON()?.operation==='nnRun')trainingRequests++})
 page.on('response',r=>{if(r.url()===url+'science/compute'&&r.request().postDataJSON()?.operation==='nnRun')
  responseReads.push(r.json().then(x=>responses.push(x),()=>{}))})
 await page.goto(url);await ready()
 if(await visible('#blank'))await q('#blank').click()
 if(!onlyLessons){
 const board=await read();assert.equal(board.nodes.length,0)
 await layout(false)
 const data=await place('nnDataset','数据集',274,226)
 const model=await place('nnNetwork','网络',735,226)
 const train=await place('nnTrainer','训练控制器',1185,240)
 const graph=await place('nnGraph','计算图',274,680)
 const probe=await place('nnProbe','数据探针',735,680)
 const curve=await place('externalPlot','波形示波器',1300,730)
 assert.equal((await read()).nodes.length,6)
 assert.deepEqual((await read()).edges,[])
 await save();await capture('01-独立工具空白板')
 pass('N01 · 从空白板逐个找到并创建五件工具和既有曲线',true)

 // Probe and graph are useful without a model connection: read one entry from
 // a normal 2×2 whiteboard matrix and inspect the actual board dependency.
 const matrix=await place('matrix','矩阵',1690,215)
 await bind(probe,'signal',matrix+'.value')
 await layout(false)
 const probeEdit=card(probe).locator('summary').filter({hasText:'字段或下标'})
 if(!await card(probe).locator('[name=path]').isVisible())await probeEdit.click()
 await edit(probe,'path','0.1');await action(probe,'saveProbe').click()
 assert.equal(await card(probe).locator('[data-nn-probe-value]').innerText(),'1')
 assert.match(await card(graph).innerText(),/矩阵[\s\S]*数据探针/)
 await action(probe,'captureProbe').click()
 const retained=(await sceneNode(probe)).readings
 assert.equal(retained.length,1)
 assert.equal(retained[0].value,1)
 assert.equal(retained[0].path,'0.1')
 pass('N01b · 未连接模型也能探查矩阵、留存读数并检查白板依赖',true)

 // Accept changed data from an actual text file, not injected project state.
 const csv=Buffer.from('x1,y1,split\n-1,-1,train\n1,1,train\n2,2,validation\n')
 const source=card(data), editData=source.locator('[data-nn-editor] summary')
 if(await editData.count()&&!await source.locator('[data-nn-file]').isVisible())await editData.click()
 await source.locator('[data-nn-file]').setInputFiles({name:'learn-linear.csv',mimeType:'text/csv',buffer:csv})
 await action(data,'saveDataset').click()
 const spec=card(model), networkEdit=spec.locator('[data-nn-editor] summary')
 if(await networkEdit.count()&&!await spec.locator('[name=inputSize]').isVisible())await networkEdit.click()
 await edit(model,'inputSize',1);await edit(model,'width-0',1);await edit(model,'act-0','linear')
 await action(model,'saveNetwork').click()
 await save()
 await bind(train,'dataset',data+'.dataset');await bind(train,'network',model+'.network')
 await bind(graph,'trace',train+'.trace');await bind(probe,'signal',train+'.trace')
 await bind(curve,'seriesA',train+'.series')
 await layout(false)
 pass('N02 · 本地 CSV、真实端口连线和闸门', (await read()).edges.map(e=>[e.from,e.to]))

 const controls=card(train).locator('summary').filter({hasText:'训练设置与样本定位'})
 if(await controls.count()&&!await card(train).locator('[name=learningRate]').isVisible())await controls.click()
 await edit(train,'learningRate',.1);await edit(train,'optimizer','sgd');await edit(train,'loss','mse');await edit(train,'seed',17);await edit(train,'sample',3)
 await action(train,'saveTrainer').click()
 assert.equal(trainingRequests,0,'training before explicit request')
 const initial=await use(train,'inspect')
 assert.equal(initial.step,0)
 const request0=responses.find(r=>r.ok)?.value
 if(request0)assert.equal(request0.step,0)
 const initW=initial.trace.layers[0].weights[0][0], initB=initial.trace.layers[0].bias[0]
 const stepped=await use(train,'step')
 assert.equal(stepped.step,1);await waitStep(train,1)
 const t=stepped.trace,layer=t.layers[0]
 // For train rows (-1,-1) and (1,1), MSE SGD gives dW=2(W-1), dB=2B.
 // The held-out (2,2) row must not influence either update.
 close(layer.weights[0][0],initW-.1*2*(initW-1))
 close(layer.bias[0],initB-.1*2*initB)
 close(t.output[0],layer.weights[0][0]*t.input[0]+layer.bias[0])
 close(layer.weightGradient[0][0],2*(t.output[0]-t.target[0])*t.input[0])
 close(layer.biasGradient[0],2*(t.output[0]-t.target[0]))
 assert.ok(stepped.history.some(h=>h.step===1&&Number.isFinite(h.validationLoss)))
 pass('N03 · 实际 CPU PyTorch 前向、自动微分、SGD 与手算一致，验证行不参与更新', {initialW:initW,newW:layer.weights[0][0],gradient:layer.weightGradient[0][0]})

 await card(graph).locator('[data-nn-direction=backward]').click()
 await card(graph).locator('[data-nn-stage]').first().click()
 assert.ok((await card(graph).locator('[data-nn-graph-readout]').innerText()).trim())
 if(await probeEdit.count()&&!await card(probe).locator('[name=path]').isVisible())await probeEdit.click()
 await edit(probe,'path','output.0');await action(probe,'saveProbe').click()
 const pv=await card(probe).locator('[data-nn-probe-value]').innerText()
 assert.match(pv,/\d/)
 const parsed=Number(pv.match(/[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/i)?.[0])
 close(parsed,t.output[0],.001)
 await card(curve).locator('[data-external-series=a]').last().waitFor()
 assert.equal(await card(curve).locator('[data-external-series=a]').count(),2)
 assert.equal(await card(curve).locator('[data-external-chart]').getAttribute('data-axis'),'step')
 assert.equal(await card(curve).locator('[data-external-series=a] polyline[stroke-dasharray="2 4"]').count(),1)
 pass('N04 · 反传节点真实读数、通用探针与既有曲线消费同一结果', {probe:parsed})
 await capture('02-PyTorch结果和曲线')

 // Pause is a user action; the job may complete its committed chunk, then it must stop.
 if(await controls.count()&&!await card(train).locator('[name=runSteps]').isVisible())await controls.click()
 await edit(train,'runSteps',3)
 await action(train,'saveTrainer').click()
 const batch=await use(train,'run')
 assert.equal(batch.step,4)
 await page.waitForFunction(id=>Number(document.querySelector('.node[data-id="'+id+'"] [data-nn-step]')?.textContent)>=4,train)
 await action(train,'pause').click()
 const stepEl=card(train).locator('[data-nn-step]')
 const pausedAt=Number(await stepEl.innerText())
 assert.ok(pausedAt>=4&&(pausedAt-1)%3===0, '应当停留在最后已保存的整批步数')
 await page.waitForTimeout(550);assert.equal(Number(await stepEl.innerText()),pausedAt)
 const afterPause=await use(train,'step')
 assert.equal(afterPause.step,pausedAt+1)
 await waitStep(train,afterPause.step);await save()
 const preReload=await sceneNode(train)
 const beforeReload=trainingRequests
 await page.reload();await ready()
 assert.deepEqual(await sceneNode(train),preReload)
 assert.deepEqual((await sceneNode(probe)).readings,retained)
 await card(probe).locator('summary').filter({hasText:'已记录读数'}).click()
 await action(probe,'clearProbe').click()
 assert.equal((await sceneNode(probe)).readings,undefined)
 await waitStep(train,afterPause.step)
 assert.equal(trainingRequests,beforeReload,'reopening must not start training')
 const resumed=await use(train,'step')
 assert.equal(resumed.step,afterPause.step+1);await waitStep(train,resumed.step)
 await card(curve).locator('[data-external-action=freeze]').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.some(n=>n.type==='externalPlot'&&n.frozen))
 const frozen=(await read()).nodes.find(n=>n.type==='externalPlot'&&n.frozen)
 assert.deepEqual(frozen.frozen[0].axis,{kind:'step',unit:'step'})
 assert.equal(frozen.frozen[0].lines[0].points.at(-1)[0],resumed.step)
 await q('#fit').click();await action(train,'reset').click()
 await waitStep(train,0)
 await card(curve).locator('[data-external-chart][data-count="0"]').waitFor()
 assert.deepEqual((await sceneNode(frozen.id)).frozen,frozen.frozen)
 await save()
 pass('N05 · 连续运行、暂停停止递推、跨重启续训、重置清掉实时曲线但保留冻结结果', {pausedAt,resumed:resumed.step})

 // Load the original file through the real input/file-reader pipeline.
 const fixture='board/01/01C.json'
 const old=JSON.parse(await readFile(join(root,fixture),'utf8'))
 const previous=(await read()).docId
 await q('#jsonFile').setInputFiles(join(root,fixture))
 await page.waitForFunction(prior=>window.mathboard.read().docId!==prior,previous)
 await save()
 const opened=await read()
 assert.deepEqual(opened.nodes.map(n=>[n.id,n.type,n.name??null]).sort(),old.nodes.map(n=>[n.id,n.type,n.name??null]).sort())
 assert.deepEqual(opened.edges.map(e=>[e.from,e.to]).sort(),old.edges.map(e=>[e.from,e.to]).sort())
 assert.deepEqual(opened.ink??[],old.ink??[])
 pass('N06 · 原版带数据连线样板仍能打开，未产生神经网络对象', {nodes:old.nodes.length,edges:old.edges.length})
 await capture('03-保留旧版白板')
 }

 const newRecipe=async(key,count,linkCount)=>{
  const before=(await read()).docId
  await q('#docs').click();await q('#new').click()
  await page.waitForFunction(id=>window.mathboard.read().docId!==id,before)
  await save();await layout(false)
  await q('#experimentsBtn').click()
  await q('[data-exp-tab="神经网络与数据"]').click()
  await q('[data-nn-course="'+key+'"]').click()
  await page.waitForFunction(n=>window.mathboard.read().nodes.length===n,count)
  const b=await read()
  assert.equal(b.edges.length,linkCount);assert.ok(b.nodes.every(n=>!n.group),'课程工具不应绑死成组')
  return b
 }
 const lesson=await newRecipe('nn-holdout',7,5)
 const teaching=lesson.nodes.find(n=>n.type==='sticky'&&n.name==='可删除的讲解')
 assert.ok(teaching)
 await select(teaching.id)
 await page.keyboard.press('Delete')
 await page.waitForFunction(id=>!window.mathboard.read().nodes.some(n=>n.id===id),teaching.id)
 await save()
 assert.deepEqual((await read()).edges,lesson.edges)
 await layout(false)
 const trainer=lesson.nodes.find(n=>n.type==='nnTrainer').id
 const taught=await use(trainer,'step');assert.equal(taught.step,1)
 await waitStep(trainer,1)
 assert.deepEqual(taught.trace.input,[1,1]);assert.equal(taught.trace.split,'validation')
 pass('N07 · 组合可拆：删除讲解后同一套独立工具仍可运行且真实端口未变',true)
 await capture('04-去掉讲解仍可训练')
 const xor=await newRecipe('nn-xor',7,5)
 const xorTrain=xor.nodes.find(n=>n.type==='nnTrainer').id
 const xorReply=await use(xorTrain,'step')
 assert.equal(xorReply.trace.layers.length,2)
 assert.equal(xorReply.trace.layers[0].weights.length,4)
 assert.equal(xorReply.trace.split,'validation');await waitStep(xorTrain,1)
 pass('N08 · 两层感知机真实 Adam 更新和分层梯度',true)
 await capture('05-异或两层感知机')

 const attention=await newRecipe('nn-attention',11,9)
 const attentionProbe=attention.nodes.find(n=>n.type==='nnProbe').id
 const attentionVal=card(attentionProbe).locator('[data-nn-probe-value] code.nn-vector')
 await attentionVal.waitFor()
 const attentionNumbers=JSON.parse(await attentionVal.innerText())
 const z=Math.exp(1/Math.sqrt(2)), d=2*z+1
 close(attentionNumbers[0],(z+.5*z)/d,2e-6);close(attentionNumbers[1],(1+.5*z)/d,2e-6)
 pass('N09 · 单头注意力分解为矩阵乘法与逐行 Softmax，对照独立手算', attentionNumbers)
 await capture('06-单头注意力')

 const windowed=await newRecipe('nn-convolution',5,3)
 const windowProbe=windowed.nodes.find(n=>n.type==='nnProbe').id
 const windowVal=card(windowProbe).locator('[data-nn-probe-value] code.nn-vector')
 await windowVal.waitFor()
 assert.deepEqual(JSON.parse(await windowVal.innerText()),[0,1,2,-1,-2])
 pass('N10 · 一维滑窗点积输出与逐项手算一致',true)
 await capture('07-一维滑窗点积')
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[])
 pass('N11 · 仅经本机服务运行，无外网请求和脚本异常',true)
}catch(e){
 failure=e.stack??e.message
 if(page)await capture('failed-state').catch(()=>{})
 console.error(failure)
}finally{
 const version=browser?.version()
 await browser?.close().catch(()=>{})
 await Promise.allSettled(responseReads)
 server.kill()
 await Promise.race([exited,new Promise(r=>setTimeout(r,2500))])
 await writeFile(join(out,'report.json'),JSON.stringify({
  testedAt:new Date().toISOString(),runtime:{node:process.version,platform:process.platform,arch:process.arch,browser:version},
  scope:onlyLessons?'lessons-only':'full',result:failure?'fail':'pass',checks,failure,errors,outbound,
  compute:responses.map(r=>({operation:r.operation,engine:r.engine,version:r.version,ok:r.ok,error:r.error,
   step:r.value?.step,diagnostics:r.diagnostics})),serverErrors
 },null,2)+'\n')
}
if(failure)process.exitCode=1
