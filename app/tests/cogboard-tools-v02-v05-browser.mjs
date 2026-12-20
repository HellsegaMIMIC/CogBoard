// V01/02/03/05 — isolated browser, program entry points only. Read-only
// diagnostics observe state without injecting data or completing transactions.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {entryIdentity} from '../public/tool-identity.js'

const out=resolve(process.argv[2]??await mkdtemp(join(tmpdir(),'cog-tools-evidence-')))
const scope=process.env.MB_COG_TOOL_SCOPE??'all'
assert.ok(['all','library','snapshot'].includes(scope))
const profile=await mkdtemp(join(tmpdir(),'cog-tools-profile-'))
await mkdir(out,{recursive:true})
const app=resolve(import.meta.dirname,'..')
const server=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1'},stdio:['ignore','pipe','pipe']})
const serverLog=[]
server.stderr.on('data',chunk=>serverLog.push(chunk.toString()))
const got=[],errors=[],outside=[],reqs=[],marks=[],notes=[]
let context,page,browserVersion,origin
const persist=(file,data)=>writeFile(join(out,file),JSON.stringify(data,null,2)+'\n')
const stage=(name)=>{marks.push({name,requests:[...new Set(reqs)]});console.log('PASS',name)}
const regular=(file)=>join(app,file)
const controlled=['select','pan','ink','connect']
const simple=['text','sticky','callout','rect','ellipse','diamond','arrow','frame','divider','image','formula']
const math=['scalar','function','vector','matrix','calculation','science','functionPlot','vectorPlot']
const lab=['rc','waveform','circuitBench','circuit3d','externalSource','externalPlot']
const atg=['T1','T2','T3','T4','T4-points','T4-cost','T5','T6','T7','T7-budget','T8','T8-theorem','T9']
const ids=[...controlled,...simple,...math,...lab,...atg,'double']
assert.equal(ids.length,43)
try{
 origin=await new Promise((ok,fail)=>{
  const timer=setTimeout(()=>fail(Error('隔离服务未就绪')),18000)
  server.once('exit',e=>{clearTimeout(timer);fail(Error('server exit '+e))})
  createInterface({input:server.stdout}).on('line',line=>{
   serverLog.push(line)
   const front=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
   if(front){clearTimeout(timer);ok(front)}
  })
 })
 const open=async()=>{
  context=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROMIUM_PATH,headless:true,viewport:{width:1440,height:900},
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  browserVersion=context.browser()?.version()??'persisent context'
  await context.route('**/*',route=>{
   const dest=route.request().url()
   if(/^https?:/.test(dest)&&!dest.startsWith(origin)){outside.push(dest);return route.abort()}
   return route.continue()
  })
  page=context.pages()[0]??await context.newPage()
  page.setDefaultTimeout(11000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>reqs.push(r.url().replace(origin,'/')))
  await page.goto(origin)
  await page.waitForFunction(()=>typeof window.mathboard?.read==='function')
  if(await page.locator('#blank').isVisible())await page.locator('#blank').click()
 }
 const q=s=>page.locator(s),hit=s=>q(s).first().click(),wait=(fn,arg)=>page.waitForFunction(fn,arg,{timeout:12000})
 const board=()=>page.evaluate(()=>window.mathboard.read())
 const computation=id=>page.evaluate(key=>window.mathboard.state({ids:[key]}).nodes[0],id)
 const dock=()=>page.evaluate(()=>window.mathboard.workspace())
 const shot=(name)=>page.screenshot({path:join(out,name+'.png'),timeout:24000}).catch(error=>{
   notes.push({screenshot:name,error:error.message});console.warn('Screenshot did not finish:',name)
 })
 const selector=id=>'[data-create-id="'+id+'"]'
 const legacyButtons=()=>q('#toolBrowse [data-atg-create]').evaluateAll(all=>all.map(d=>d.dataset.atgCreate))
 const tools=(host='#toolBrowse')=>q(host+' [data-create-id]').evaluateAll(all=>all.map(d=>d.dataset.createId))
 const later=()=>page.keyboard.press('Escape')
 const requireVisible=async (s)=>q(s).first().waitFor({state:'visible'})
 const menu=async()=>{await later();await hit('#moreTools');await requireVisible('#toolLibrary')}
 const queryTool=async t=>{await menu();await q('#toolSearch').fill(t);return tools('#toolMatches')}
 const pressTool=async id=>{
  assert.ok((await queryTool(id)).includes(id),id)
  await hit('#toolMatches '+selector(id))
 }
 const add=async(id,{dockOnly=false,position,file}={})=>{
   const z=entryIdentity(id),before=await board()
   const press=async()=>dockOnly?hit('#tools '+selector(id)):pressTool(id)
   if(z.action==='file'||['image','waveform'].includes(id)){
    const chosen=page.waitForEvent('filechooser')
    await press()
    const handle=await chosen
    await handle.setFiles(file??(id==='image'?regular('public/icon-32.png'):regular('tests/fixtures/synthetic-rc-trace.csv')))
   }else{
    await press()
    if(!id.startsWith('T')){
     const b=await q('#board').boundingBox()
     await page.mouse.click(b.x+b.width*(position?.[0]??.45),b.y+b.height*(position?.[1]??.38))
     await wait(n=>window.mathboard.read().nodes.length>n||document.getElementById('editor')?.open,before.nodes.length)
     if(await q('#editor').isVisible()){
      const accept=q('#accept')
      await wait(()=>document.getElementById('accept')?.disabled===false)
      await accept.click()
     }
    }
   }
   await wait(length=>window.mathboard.read().nodes.length===length,before.nodes.length+1)
   const after=await board(),n=after.nodes.find(x=>!before.nodes.some(v=>v.id===x.id))
   assert.equal(n.type,z.type,id);assert.deepEqual(after.edges,before.edges,id)
   if(id.startsWith('T')){
    assert.equal(n.tool,z.variant,id)
    assert.equal(n.config.mode,z.mode,id)
    assert.equal(n.name.includes('独立候选'),false,id)
   }
   await requireVisible('.node[data-id="'+n.id+'"]')
   return {n,before,after}
 }
 async function undo(total){
  await hit('#undo')
  await wait(count=>window.mathboard.read().nodes.length===count,total)
 }
 const roleFromDOM=async id=>q('.node[data-id="'+id+'"] .cg-role').first().getAttribute('data-role').catch(()=>null)
 const layers=async id=>{
  if(await q('#left').isHidden())await hit('#leftToggle')
  await hit('[data-layer="'+id+'"] .body')
  if(await q('#right').isHidden())await hit('#rightToggle')
  if(await q('#inspector').isHidden())await hit('#propsTab')
 }
 const save=async()=>{await hit('#status');await wait(()=>document.getElementById('status').dataset.state==='ok')}
 await open()
 if(scope==='all'||scope==='library'){
 const original=await board()
 await menu()
 assert.equal(await q('#toolLibrary .mb-pack-card').count(),4)
 assert.deepEqual(await q('#toolLibrary .mb-pack-card strong').allTextContents(),['数学与计算','电路与电子','信号与测量','张量与推理'])
 assert.equal(await q('#workspacePanel').count(),0)
 await shot('V03-01-四张主卡')
 for(const [pack,t] of Object.entries({math,external:['waveform','externalSource','externalPlot'],tensor:atg,basics:[...controlled,...simple],example:['double']})){
  await menu();await hit('[data-pack-open="'+pack+'"]')
  assert.deepEqual(await tools(),t,pack)
  if(pack==='tensor'){
   assert.deepEqual(await legacyButtons(),atg.filter(x=>!x.includes('-')))
   assert.equal(await q('#toolLibrary [data-combination],[data-atg-quantifier]').count(),0)
   await shot('V05-01-张量13入口')
  }
  assert.equal(await q('#toolLibrary [data-external-case],#toolLibrary [data-external-new]').count(),0)
 }
 await menu();await hit('[data-pack-open=circuit]');assert.deepEqual(await tools(),['rc','waveform'])
 assert.equal(await q('#toolLibrary [data-pack-open=circuitLab][data-create-id]').count(),0)
 await shot('V03-02-电路与电子')
 await hit('#toolLibrary [data-pack-open=circuitLab]');assert.deepEqual(await tools(),['circuitBench','circuit3d'])
 await shot('V03-03-模型与3D')
 for(const [word,expected] of Object.entries({'电路原理图':'circuitBench','采样曲线':'waveform','外部仿真源':'externalSource','波形示波器':'externalPlot','矩阵':'matrix','公式':'formula'})){
  const found=await queryTool(word);assert.equal(found.filter(id=>id===expected).length,1,word)
 }
 assert.deepEqual((await queryTool('RC')).sort(),['circuitBench','externalSource','rc'])
 assert.match(await q('#toolMatchRows').innerText(),/2×1 电压向量/)
 assert.match(await q('#toolMatchRows').innerText(),/LTspice 原理图与基准曲线/)
 assert.match(await q('#toolMatchRows').innerText(),/本机来源的波形/)
 await shot('V03-04-RC三种职责')
 assert.deepEqual((await queryTool('T4')).sort(),['T4','T4-cost','T4-points'])
 await q('#toolRole').selectOption('source');assert.deepEqual(await tools('#toolMatches'),['T4-points'])
 await menu();await hit('[data-pack-open=circuit]');await q('#toolRole').selectOption('model')
 assert.deepEqual(await tools('#toolMatches'),['rc'])
 await q('#toolSearch').fill('RC');await q('#toolScope').selectOption('current')
 assert.deepEqual((await tools('#toolMatches')).sort(),['circuitBench','rc'])
 await q('#toolRole').selectOption('')
 await q('#toolSearch').fill('波形示波器')
 assert.deepEqual(await tools('#toolMatches'),['externalPlot'])
 await shot('V03-05-电路范围内查示波器')
 await menu();await hit('[data-pack-open=math]');assert.deepEqual(await tools(),math)
 await q('#toolScope').selectOption('current')
 await q('#toolSearch').fill('公式')
 assert.deepEqual(await tools('#toolMatches'),['formula'])
 await shot('V03-06-数学范围内查静态公式')
 await q('#toolSearch').fill('矩阵')
 assert.equal((await tools('#toolMatches')).filter(x=>x==='matrix').length,1)
 await later()
 assert.deepEqual(await board(),original,'scope browsing must not change the board')
 const forbidden=/\/(?:atg-[^/]+\.js|math-compute\.js|rc-tool\.js|circuit-(?:lab|3d)[^/]*\.js|external-(?:ui|stream|tools)\.js|experiment-catalog-ui\.js|vendor\/three|api\/external\/)/i
 assert.deepEqual(reqs.filter(x=>forbidden.test(x)),[],'cold browse did not load implementations/Three/experiments or inspect sources')
 stage('V03 四主页、严格子包内容、去重和当前包×功能筛选；目录没有运行、外部来源请求或实验目录加载')
 }
 if(scope==='all'){
 for(const id of controlled){
  const before=await board();await pressTool(id)
  assert.deepEqual(await board(),before,id)
  if(id==='ink'){
   for(const mode of ['draw','highlight','eraser','lasso']){
    await hit('#ink-'+mode);assert.equal(await q('#ink-'+mode).getAttribute('aria-pressed'),'true')
    assert.deepEqual(await board(),before)
   }
   notes.push({modes:['draw','highlight','eraser','lasso'],nodes:0,edges:0})
  }else assert.equal(await q('#board').getAttribute('data-tool'),id)
  got.push({id,type:id,role:'command',mode:null,delta:{nodes:0,edges:0}})
 }
 for(const id of [...simple,...math,...lab,...atg,'double']){
  if(['image','waveform'].includes(id)){
   const baseline=await board(),choose=page.waitForEvent('filechooser')
   await pressTool(id);await (await choose).setFiles([])
   assert.deepEqual(await board(),baseline,'cancel leaves no placeholder')
   notes.push({id,fileChooser:'cancelled',nodes:0,edges:0})
  }
  const {n,before,after}=await add(id)
  const z=entryIdentity(id),live=await computation(n.id)
  const identity=await q('.node[data-id="'+n.id+'"] [data-role="'+z.role+'"]').count()
  if(!['basic','static'].includes(z.role))assert.ok(identity,id+' rendered correct semantic role')
  got.push({id,type:n.type,variant:n.tool??null,mode:n.config?.mode??null,role:z.role,rendered:!!identity,
   delta:{nodes:after.nodes.length-before.nodes.length,edges:after.edges.length-before.edges.length},
   ports:live.ports??null,value:atg.includes(id)?(id==='T8-theorem'?{summary:live.value?.summary,lower:live.value?.lower,rules:live.value?.rules}:id==='T7-budget'?{conditions:live.value?.conditions}:live.value):undefined,error:live.error??null})
  console.log('  UI',id,n.type,n.config?.mode??'—','1 card / 0 links')
  if(id==='T8-theorem'){
   assert.equal(live.value?.rules.planar.state,'unknown')
   assert.equal(live.value?.lower,null)
   assert.match(live.value?.summary??'',/T2.*T4/)
   const rule=q('.node[data-id="'+n.id+'"] select[data-atg=rule]')
   assert.equal(await rule.inputValue(),'plane')
   assert.match(await q('.node[data-id="'+n.id+'"] [data-atg-required-port]').textContent(),/T2\.tensor.*T4\.geometry/)
   await rule.selectOption('rank')
   await wait(key=>window.mathboard.read().nodes.find(n=>n.id===key)?.config.rule==='rank',n.id)
   const rank=await computation(n.id)
   assert.equal(rank.value.rules.rank.enabled,true)
   assert.equal(rank.value.rankBound,null)
   assert.equal(rank.value.rules.planar.enabled,false)
   notes.push({id,ruleChanged:'plane → rank',rankEnabled:rank.value.rules.rank.enabled,rankBound:rank.value.rankBound})
   await hit('#undo');await wait(key=>window.mathboard.read().nodes.find(n=>n.id===key)?.config.rule==='plane',n.id)
  }
  if(id==='T7-budget')assert.ok(Object.values(live.value?.conditions.facts??{}).every(f=>f.state==='unknown'))
  await undo(before.nodes.length)
 }
 assert.equal(got.length,ids.length)
 stage('V02 遍历 '+ids.length+' 个入口；命令 0 卡，原子项 1/0；手写子模式/文件取消不造卡')
 const emptyBoard=await board(),undoWas=await q('#undo').isEnabled()
 await later();await hit('#workspaceSettings')
 assert.equal(await q('#toolLibrary').count(),0)
 assert.ok(!(await q('#workspacePanel').innerText()).includes('组合'))
 for(const key of ['T4-points','T4-cost','T7-budget','T8-theorem']){
  await q('#workspaceFind').fill(key);await q('#workspaceAddTool').selectOption(key);await hit('#workspacePin')
 }
 await q('#workspaceName').fill('我的张量布局');await hit('[data-workspace=customize]')
 assert.deepEqual(await board(),emptyBoard)
 assert.equal(await q('#undo').isEnabled(),undoWas)
 await shot('V05-03-布局与新模式')
 await save();await context.close()
 await open()
 assert.equal((await dock()).title,'我的张量布局')
 for(const id of ['T4-points','T4-cost','T7-budget','T8-theorem']){
  assert.ok((await dock()).ids.includes(id))
  const {before}=await add(id,{dockOnly:true})
  if(id==='T8-theorem')await shot('V05-02-下界未核验')
  await undo(before.nodes.length)
 }
 await persist('V02-V05-entries.json',got)
 const a=(await add('T2')).n,b=(await add('T1')).n
 await layers(b.id)
 const local=await roleFromDOM(b.id)
 await q('#inspector [data-bind-port=tensor]').selectOption(a.id+'.tensor')
 const bound=await board()
 assert.equal(bound.edges.length,1)
 assert.equal(await roleFromDOM(b.id),'view')
 assert.equal(local,'source')
 await shot('V05-04-T1真实联动')
 await q('#inspector [data-bind-port=tensor]').selectOption('')
 assert.equal(await roleFromDOM(b.id),'source')
 assert.equal((await board()).edges.length,0)
 assert.equal((await board()).nodes.length,2)
 await persist('V05-linked.json',bound)
 stage('V05 新模式固定到布局后退出浏览器再重开并创建；T1 切换数据源、查看器、数据源按真实上游')
 await hit('#docs');const importPick=page.waitForEvent('filechooser');await hit('#import');await (await importPick).setFiles(regular('../samples/ATG-010-142.json'))
 await wait(()=>window.mathboard.read().nodes.length>2)
 const legacy=await board(),baseline=JSON.parse(await readFile(regular('../samples/ATG-010-142.json'),'utf8'))
 if(baseline.nodes){
  for(const old of baseline.nodes){
   const restored=legacy.nodes.find(x=>x.id===old.id)
   assert.ok(restored,'old stable object ID')
   assert.equal(restored.name,old.name)
   if(old.tool)assert.deepEqual(restored.config,old.config,'existing mode and actual inputs untouched')
  }
 }
 await persist('V05-legacy.json',legacy)
 stage('V05 原 010 样例以副本导入，旧对象 ID、实例名及 config 不改写')
 }
 if(scope!=='library'){
 if((await board()).nodes.length){
  await hit('#docs');await hit('#new')
  await wait(()=>window.mathboard.read().nodes.length===0)
 }
 const rc=(await add('rc',{position:[.28,.40]})).n
 const target=(await add('vectorPlot',{position:[.82,.62]})).n
 await layers(target.id)
 const x=rc.x+rc.w+150,y=rc.y+60
 for(const [axis,value] of Object.entries({x,y})){
  const field=q('#inspector [data-prop="'+axis+'"]')
  await field.fill(String(value));await field.press('Tab')
  await wait(({id,axis,value})=>window.mathboard.read().nodes.find(n=>n.id===id)?.[axis]===value,{id:target.id,axis,value})
 }
 await q('#inspector [data-bind-port=vector]').selectOption(rc.id+'.value')
 const e=(await board()).edges[0]
 await hit('#fit')
 const spot=await q('.edge[data-id="'+e.id+'"] .hit').evaluate(path=>{
  for(const f of [.5,.4,.6,.3,.7,.2,.8]){
   const p=path.getPointAtLength(path.getTotalLength()*f).matrixTransform(path.getScreenCTM()),hit=document.elementFromPoint(p.x,p.y)
   if(hit?.closest('.edge')===path.parentElement)return [p.x,p.y]
  }
  return null
 })
 assert.ok(spot,'wire has visible clickable hit area')
 await page.mouse.click(...spot)
 await hit('#inspector #freezeSource')
 await wait(()=>window.mathboard.read().nodes.some(n=>n.type==='snapshot'))
 const frozen=(await board()).nodes.find(n=>n.type==='snapshot')
 assert.equal(frozen.sample.source,rc.id+'.value')
 assert.deepEqual(frozen.sample.value,[1,0])
 assert.equal((await computation(frozen.id)).ports.outputs[0].readOnly,true)
 assert.deepEqual(await queryTool('冻结快照'),[])
 await later();await shot('V02-冻结只由实际连线生成')
 await persist('V02-frozen.json',await board())
 stage('V02 冻结快照从真实 RC 输出产生，目录中无创建项')
 }
 assert.deepEqual(errors,[]);assert.deepEqual(outside,[])
 await persist('result.json',{passed:true,scope,browserVersion,platform:process.platform,marks,entries:got,notes,errors,outside,requests:reqs,serverLog})
}catch(error){
 await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{})
 await persist('result.json',{passed:false,scope,message:error.message,stack:error.stack,browserVersion,platform:process.platform,entries:got,marks,notes,errors,outside,requests:reqs,serverLog})
 throw error
}finally{await context?.close();server.kill()}
