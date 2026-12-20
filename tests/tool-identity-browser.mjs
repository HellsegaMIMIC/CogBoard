import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {createInterface} from 'node:readline'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {empty,node,edge,validate} from '../app/public/core.js'
import {standaloneAtg} from '../app/public/atg-runtime.js'
const root=resolve(import.meta.dirname,'..'),app=join(root,'app'),out=resolve(process.argv[2]??'/tmp/CogBoard-QA-identity')
const {chromium}=createRequire(join(app,'package.json'))('playwright')
await mkdir(out,{recursive:true})
const fixture=empty('身份研究 · 实际白板'), expected=new Map()
const add=(id,type,x,y,w,h,opts={},role,title)=>{
 const n=node(type,x,y,{id,w,h,...opts});fixture.nodes.push(n);if(role)expected.set(id,{role,title});return n
}
add('source','matrix',28,78,245,180,{rows:[[2,1],[1,2]],unit:'V'},'source','矩阵')
add('calculate','calculation',292,78,269,185,{operation:'transpose'},'compute','线性代数运算')
add('model','circuitBench',587,76,355,318,{circuitId:'plc-do',time:.014},'model','电路模型')
add('view','circuit3d',966,76,360,319,{circuitId:'plc-do'},'view','3D 元件视图')
add('instrument','externalPlot',29,333,525,279,{},'instrument','双通道示波器')
add('verify','atg',578,423,364,197,{tool:'T9',config:standaloneAtg('T9')},'verify','推理依赖图')
add('formula','formula',966,413,259,112,{latex:'V(t)=V_0 e^{-t/(RC)}'})
add('frozen','snapshot',968,535,277,95,{sample:{type:'scalar',value:2,shape:[1,1],unit:'V',source:'source.value',revision:0}},'readonly','冻结快照')
add('note','text',30,5,462,64,{text:'类型不随实例名改变　·　角色、数据与连接相互独立'})
add('local-tensor','atg',38,700,178,320,{tool:'T1',config:standaloneAtg('T1')},'source','张量数据')
add('future','atg',235,700,330,220,{tool:'T7',config:{...standaloneAtg('T7'),mode:'future-2030',newField:{kept:true}}},'verify','渐近比较')
add('broken','vectorPlot',582,705,280,225,{broken:['vector']},'view','向量变换图')
add('locked','matrix',870,710,199,175,{locked:true},'source','矩阵')
fixture.edges.push(edge('source.value','calculate.left','data'),edge('model.state','view.state','data'),edge('model.series','instrument.seriesA','data'))
validate(fixture)
await writeFile(join(out,'fixture.json'),JSON.stringify(fixture,null,2))
const server=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',MATHBOARD_PROFILE:'qa-cogboard-identity-'+randomUUID()},stdio:['ignore','pipe','pipe']})
let browser,p,serverErrors='',errors=[],outbound=[],requests=[],checks=[]
server.stderr.on('data',c=>serverErrors+=c)
const seen=(label,value)=>{checks.push({label,value});console.log('PASS',label)}
try{
 const url=await new Promise((yes,no)=>{
  const t=setTimeout(()=>no(Error('Local server startup timeout: '+serverErrors)),20000)
  server.once('exit',n=>{clearTimeout(t);no(Error('Server exited '+n+' '+serverErrors))})
  createInterface({input:server.stdout}).on('line',l=>{const match=l.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];if(match){clearTimeout(t);yes(match)}})
 })
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH??'/tmp/chromium',args:['--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']})
 const ctx=await browser.newContext({viewport:{width:1366,height:768},deviceScaleFactor:1,acceptDownloads:true})
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===new URL(url).origin||u.protocol==='data:'||u.protocol==='blob:')return r.continue();outbound.push(u.origin);return r.abort()})
 p=await ctx.newPage();p.setDefaultTimeout(19000)
 p.on('pageerror',e=>errors.push(e.stack??e.message))
 p.on('request',r=>requests.push(new URL(r.url()).pathname))
 const q=s=>p.locator(s),card=id=>q('.node[data-id="'+id+'"]'),head=id=>card(id).locator('.node-title')
 const snap=()=>p.evaluate(()=>window.mathboard.read())
 const open=async id=>{if(await q('#left').isHidden())await q('#leftToggle').click();await q('[data-layer="'+id+'"] .body').click()}
 const zoom=async target=>{
  const current=(await snap()).viewport.zoom,b=await q('#board').boundingBox()
  await p.mouse.move(b.x+Math.min(600,b.width*.60),b.y+62)
  await p.mouse.wheel(0,Math.round(Math.log(current/target)/.0018))
  await p.waitForFunction(z=>Math.abs(window.mathboard.read().viewport.zoom-z)<.006,target)
  await p.waitForTimeout(190)
 }
 await p.goto(url);await p.waitForFunction(()=>!!window.mathboard?.read)
 const cold=requests.slice()
 assert.equal(cold.some(x=>x.endsWith('.js')&&/(?:three|atg-ui|external-ui|math-compute|circuit-bench|experiment-catalog-ui)/.test(x)),false)
 await q('#docs').click()
 const choose=p.waitForEvent('filechooser')
 await q('#pop #import').click()
 await (await choose).setFiles(join(out,'fixture.json'))
 await p.waitForFunction(()=>window.mathboard.read().title.startsWith('身份研究'))
 await q('#status[data-state=ok]').waitFor()
 for(const [id,{role,title}] of expected){
  assert.equal(await head(id).getAttribute('data-tool-role'),role)
  assert.equal(await head(id).locator('[data-tool-fixed-title]').textContent(),title)
 }
 assert.equal(await card('formula').locator('.node-title').count(),0)
 await card('formula').locator('[data-tool-static]').waitFor()
 assert.equal(await card('note').locator('.node-title').count(),0)
 for(const [id] of expected){
  const icon=head(id).locator('[data-tool-role-icon]')
  assert.equal(await icon.locator('svg').count(),1)
  assert.equal(await icon.textContent(),'','a dense role label is visible at rest')
  await head(id).locator('[data-tool-role-hint]').waitFor({state:'hidden'})
 }
 assert.equal(await head('source').locator('.cg-title-line [data-tool-fixed-title]').textContent(),'矩阵')
 assert.equal(await head('source').locator('.cg-title-sub [data-tool-fixed-title]').count(),0)
 // Renaming through the real inspector cannot change membership, fixed type or roles.
 for(const id of ['source','calculate','model','view','instrument','verify']){
  await open(id)
  await q('#inspector [data-prop=name]').fill('A')
  await q('#inspector [data-prop=name]').press('Tab')
  assert.equal(await head(id).locator('[data-tool-instance]').textContent(),'A')
  assert.equal(await head(id).locator('[data-tool-fixed-title]').textContent(),expected.get(id).title)
 }
 if(await q('#left').isVisible())await q('#leftToggle').click()
 if(await q('#right').isVisible())await q('#rightToggle').click()
 await p.screenshot({path:join(out,'six-identical-instance-names.png')})
 for(const id of ['source','calculate','model','view','instrument','verify']){
  const title=head(id), name=title.locator('.cg-title-line [data-tool-instance]'), kind=title.locator('.cg-title-sub [data-tool-fixed-title]')
  assert.equal(await name.textContent(),'A')
  assert.equal(await kind.textContent(),expected.get(id).title)
  const [a,b]=await Promise.all([name.boundingBox(),kind.boundingBox()])
  assert.ok(Math.abs(a.x-b.x)<.51,'primary/title not horizontally aligned: '+id)
  assert.ok(a.y<b.y,'instance name not above fixed title: '+id)
  assert.ok(await title.evaluate(el=>parseFloat(getComputedStyle(el.querySelector('.cg-instance')).fontSize)>parseFloat(getComputedStyle(el.querySelector('.cg-system-title')).fontSize)))
 }
 const modelIcon=head('model').locator('[data-tool-role-icon]'),hint=head('model').locator('[data-tool-role-hint]')
 await modelIcon.hover()
 assert.equal(await modelIcon.getAttribute('aria-label'),'模型')
 assert.equal(await hint.innerText(),'模型');await hint.waitFor({state:'visible'})
 const geometry=await card('model').evaluate(el=>{
  const h=el.querySelector('[data-tool-role-hint]').getBoundingClientRect()
  const s=el.querySelector('.sheet').getBoundingClientRect()
  return h.left>=s.left&&h.right<=s.right&&h.top>=s.top&&h.bottom<=s.bottom
 })
 assert.equal(geometry,true,'role hint is clipped by the card')
 await p.screenshot({path:join(out,'card-header-role-hint.png'),animations:'disabled'})
 const zone=await q('#board').boundingBox()
 await p.mouse.move(zone.x+zone.width-30,zone.y+55)
 await hint.waitFor({state:'hidden'})
 await modelIcon.focus()
 await p.keyboard.press('Shift+Tab')
 await p.keyboard.press('Tab')
 assert.equal(await modelIcon.evaluate(el=>el===document.activeElement),true)
 await hint.waitFor({state:'visible'})
 await p.keyboard.press('Tab');await hint.waitFor({state:'hidden'})
 const formulaMark=card('formula').locator('[data-tool-static] [data-tool-role-icon]')
 assert.equal(await formulaMark.textContent(),'')
 await formulaMark.hover()
 const formulaHint=card('formula').locator('[data-tool-static] [data-tool-role-hint]')
 await formulaHint.waitFor({state:'visible'})
 assert.match(await formulaHint.innerText(),/静态排版.*不参与计算/)
 await p.mouse.move(zone.x+zone.width-30,zone.y+55)
 seen('主名>A/固定类型在下，与角色图标横向对齐；悬停、Tab 提示和静态公式角标',true)
 await open('verify')
 if(await q('#right').isHidden())await q('#rightToggle').click()
 const strange='全部卡片的超长中文实例名，用来验证视图中的省略与完整详情；比较 2 < 3 > 1、单引号 \'、双引号 " 以及 & 符号。'
 await q('#inspector [data-prop=name]').fill(strange);await q('#inspector [data-prop=name]').press('Tab')
 assert.equal(await head('verify').locator('[data-tool-instance]').textContent(),strange)
 assert.equal(await q('#toolIdentityDetails').locator('dd').first().textContent(),strange)
 await p.screenshot({path:join(out,'identity-escaped-label.png')})
 await q('#inspector [data-prop=name]').fill('<img src=x onerror="window.cogInjected=1">')
 await q('#inspector [data-prop=name]').press('Tab')
 assert.equal(await head('verify').locator('[data-tool-instance]').textContent(),strange)
 assert.match(await q('#toast').innerText(),/非法标记/)
 assert.equal(await head('verify').locator('img').count(),0)
 assert.equal(await p.evaluate(()=>window.cogInjected),undefined)
 seen('固定标题与转义实例名',[...expected.entries()])
 // T1 follows real binding, not a course label; a deliberate unbind restores actual local data.
 await open('local-tensor')
 await q('#inspector [data-bind-port=tensor]').selectOption('source.value')
 assert.equal(await head('local-tensor').locator('[data-tool-fixed-title]').textContent(),'张量查看器')
 assert.equal(await head('local-tensor').getAttribute('data-tool-role'),'view')
 assert.match(await q('#toolIdentityDetails').innerText(),/当前输入来源[\s\S]*value[\s\S]*V/)
 await q('#inspector [data-bind-port=tensor]').selectOption('')
 assert.equal(await head('local-tensor').locator('[data-tool-fixed-title]').textContent(),'张量数据')
 assert.equal(await head('local-tensor').getAttribute('data-tool-role'),'source')
 assert.match(await card('future').innerText(),/模式未识别/)
 assert.equal((await snap()).nodes.find(n=>n.id==='future').config.newField.kept,true)
 assert.match(await head('broken').innerText(),/失效/)
 assert.match(await head('frozen').innerText(),/冻结/)
 assert.equal(await card('locked').getAttribute('class').then(c=>c.includes('locked')),true)
 await open('instrument')
 assert.match(await q('#toolIdentityDetails').innerText(),/解析波形/)
 assert.match(await q('#toolIdentityDetails').innerText(),/seriesA/)
 assert.match(await q('#toolIdentityDetails').innerText(),/未连接/)
 await q('#rightToggle').click()
 const details=head('model').locator('[data-tool-details]')
 await details.focus();await p.keyboard.press('Enter')
 await q('#toolIdentityDetails').waitFor({state:'visible'})
 assert.equal(await q('#toolIdentityDetails').evaluate(el=>document.activeElement===el),true)
 assert.match(await q('#toolIdentityDetails').innerText(),/当前输出去向[\s\S]*双通道示波器/)
 await p.screenshot({path:join(out,'identity-inspector.png')})
 await p.keyboard.press('Escape')
 assert.equal(await details.evaluate(el=>document.activeElement===el),true)
 assert.equal(await q('#right').isHidden(),true)
 seen('详情键盘开关、单位、实际流向、T1、冻结、失效与模式保留',true)
 if(await q('#left').isVisible())await q('#leftToggle').click()
 const modelBefore=(await snap()).nodes.find(n=>n.id==='model'),drag=await head('model').boundingBox()
 await p.mouse.move(drag.x+Math.round(drag.width*.56),drag.y+12);await p.mouse.down();await p.mouse.move(drag.x+Math.round(drag.width*.56)+9,drag.y+22,{steps:9});await p.mouse.up()
 const moved=(await snap()).nodes.find(n=>n.id==='model');assert.notEqual(moved.x,modelBefore.x)
 const liveCanvas=card('view').locator('canvas.cb-3d-canvas')
 await liveCanvas.waitFor()
 // Compare drawn content around a real pointer rotation; no state injection.
 const png=()=>liveCanvas.evaluate(el=>el.toDataURL('image/png'))
 const before3d=await png(),rot=await liveCanvas.boundingBox()
 assert.equal(await p.evaluate(({x,y})=>document.elementFromPoint(x,y)?.matches('canvas.cb-3d-canvas'),{x:rot.x+rot.width*.55,y:rot.y+rot.height*.49}),true)
 await p.mouse.move(rot.x+rot.width*.55,rot.y+rot.height*.49);await p.mouse.down();await p.mouse.move(rot.x+rot.width*.66,rot.y+rot.height*.56,{steps:9});await p.mouse.up()
 await p.waitForTimeout(420)
 const after3d=await png()
 assert.notEqual(createHash('sha256').update(before3d).digest('hex'),createHash('sha256').update(after3d).digest('hex'))
 assert.ok(await liveCanvas.evaluate(el=>el.width>32&&el.height>32))
 await card('instrument').locator('[data-external-action=cursors]').click()
 const cursor=card('instrument').locator('[data-cursor-slider=a]')
 await cursor.waitFor();await cursor.focus()
 const beforeCursor=await cursor.inputValue();await cursor.press('ArrowRight')
 assert.notEqual(await cursor.inputValue(),beforeCursor)
 const preserved=await cursor.elementHandle()
 const prevMount=await liveCanvas.elementHandle()
 assert.equal(await cursor.evaluate(el=>document.activeElement===el),true,'cursor redraw lost keyboard focus')
 await zoom(.6)
 assert.equal(await preserved.evaluate(el=>document.activeElement===el&&el.isConnected),true,'zoom lost input focus')
 assert.equal(await prevMount.evaluate(el=>el.isConnected),true,'zoom reloaded 3D')
 await zoom(1);if(await q('#left').isVisible())await q('#leftToggle').click()
 await q('#ink-pen').click()
 const b=await q('#board').boundingBox()
 await p.mouse.move(b.x+713,b.y+45);await p.mouse.down()
 await p.mouse.move(b.x+820,b.y+63,{steps:10});await p.mouse.up()
 await p.waitForFunction(()=>window.mathboard.read().ink?.strokes?.length===1)
 await p.keyboard.press('Escape')
 seen('标题拖动、实际 WebGL 旋转、A/B 游标、缩放保留焦点与 3D、手写',true)
 await p.waitForFunction(()=>!document.querySelector('#toast').getClientRects().length||getComputedStyle(document.querySelector('#toast')).opacity==='0')
 const shots=[]
 for(const [w,h] of [[1366,768],[1920,1080]]){
  await p.setViewportSize({width:w,height:h})
  for(const z of [1,.6,.3]){
   await zoom(z)
   const variant=await q('#world').getAttribute('data-identity-zoom')
   assert.equal(variant,z===1?'full':z===.6?'compact':'overview')
   const area=await p.evaluate(()=>{
    const nodes=[...document.querySelectorAll('.node')].slice(0,8)
    return nodes.map(n=>({id:n.dataset.id,width:n.clientWidth,title:n.querySelector('[data-tool-fixed-title]')?.textContent,
      headerOverflow:n.querySelector('.cg-title')?n.querySelector('.cg-title').scrollWidth>n.querySelector('.cg-title').clientWidth:false,
      badge:!!n.querySelector('.cg-overview')&&getComputedStyle(n.querySelector('.cg-overview')).display!=='none'}))
   })
   assert.ok(area.every(a=>!a.headerOverflow))
   if(z===.3)assert.ok(area.filter(a=>a.title).every(a=>a.badge))
   if(z===.3){
    const labels=await p.locator('.cg-overview').evaluateAll(tags=>tags.map(tag=>{
     const rect=tag.getBoundingClientRect(),title=tag.querySelector('[data-tool-fixed-title]')
     const owner=tag.closest('.node'),bounds=owner.getBoundingClientRect()
     return {id:owner.dataset.id,inside:rect.left>=bounds.left-1&&rect.top>=bounds.top-1&&rect.right<=bounds.right+1&&rect.bottom<=bounds.bottom+1,rect:rect.toJSON(),size:[title.clientWidth,title.scrollWidth,title.clientHeight,title.scrollHeight],
      readable:title.clientWidth>0&&title.scrollWidth<=title.clientWidth&&title.scrollHeight<=title.clientHeight}
    }))
    await writeFile(join(out,'labels-'+w+'.json'),JSON.stringify(labels,null,2))
    await p.screenshot({path:join(out,'overview-'+w+'.png')})
    for(const [index,a] of labels.entries()){
     assert.ok(a.readable,'clipped type: '+a.id)
     assert.ok(a.inside,'label outside card: '+a.id)
     for(const b of labels.slice(index+1)){
      const x=a.rect,y=b.rect
      assert.ok(x.right<=y.left||y.right<=x.left||x.bottom<=y.top||y.bottom<=x.top,'overlap: '+a.id+' / '+b.id)
     }
    }
    const tag=card('model').locator('.cg-overview')
    assert.equal(await tag.locator('.cg-title-line [data-tool-instance]').textContent(),'A')
    assert.equal(await tag.locator('.cg-title-sub [data-tool-fixed-title]').textContent(),'电路模型')
    assert.equal(await tag.locator('[data-tool-role-icon]').textContent(),'')
   }else{
    assert.equal(await head('model').locator('.cg-title-line [data-tool-instance]').textContent(),'A')
    assert.equal(await head('model').locator('.cg-title-sub [data-tool-fixed-title]').textContent(),'电路模型')
   }
   const name='identity-'+w+'x'+h+'-'+Math.round(z*100)+'.png'
   await p.screenshot({path:join(out,name),animations:'disabled'})
   shots.push({name,zoom:(await snap()).viewport.zoom,area})
  }
 }
 const down=p.waitForEvent('download')
 await q('#docs').click();await q('#pop #pngAll').click()
 const downloaded=await down
 const bytes=await readFile(await downloaded.path())
 assert.equal(bytes.toString('hex',0,8),'89504e470d0a1a0a');assert.ok(bytes.length>20000)
 await downloaded.saveAs(join(out,'exported-full-board.png'))
 await q('#status[data-state=ok]').waitFor()
 const original=await snap()
 await p.reload();await p.waitForFunction(expectedDoc=>window.mathboard?.read().docId===expectedDoc,original.docId)
 const reopened=await snap();assert.deepEqual(reopened.nodes,original.nodes);assert.deepEqual(reopened.edges,original.edges);assert.deepEqual(reopened.ink,original.ink)
 assert.ok(reopened.nodes.find(n=>n.id==='future').config.newField.kept)
 assert.deepEqual(errors,[]);assert.deepEqual(outbound,[])
 seen('全屏六档截图、PNG 导出和旧/未知模式重开',true)
 await writeFile(join(out,'identity-browser.json'),JSON.stringify({browser:browser.version(),platform:process.platform,checks,shots,cold,errors,outbound,serverErrors},null,2))
}catch(e){
 await p?.screenshot({path:join(out,'identity-failure.png')}).catch(()=>{})
 await writeFile(join(out,'identity-failure.json'),JSON.stringify({error:e.stack,errors,outbound,checks,requests,serverErrors,toast:await p?.locator('#toast').innerText().catch(()=>null)},null,2))
 throw e
}finally{await browser?.close();server.kill('SIGTERM')}
