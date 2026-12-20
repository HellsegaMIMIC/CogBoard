import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createRequire} from 'node:module'

const root=resolve(import.meta.dirname,'..')
const app=join(root,'app')
const out=resolve(process.argv[2]??join(root,'..','outputs','.tmp-basic-tools'))
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const browserExe=process.env.CHROMIUM_PATH||['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(p=>existsSync(p))
await mkdir(out,{recursive:true})

const server=spawn(process.execPath,['server.mjs'],{
 cwd:app,
 env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1'},
 stdio:['ignore','pipe','pipe']
})
const errors=[],requests=[]
let browser,page,origin

try{
 origin=await new Promise((ok,fail)=>{
  const timer=setTimeout(()=>fail(Error('isolated server timeout')),15000)
  server.once('exit',code=>{clearTimeout(timer);fail(Error('server exit '+code))})
  createInterface({input:server.stdout}).on('line',line=>{
   const m=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
   if(m){clearTimeout(timer);ok(m)}
  })
 })

 browser=await chromium.launch({headless:true,executablePath:browserExe,args:['--no-sandbox','--disable-background-networking']})
 const ctx=await browser.newContext({viewport:{width:1440,height:900}})
 await ctx.route('**/*',r=>{
  const u=r.request().url()
  if(/^https?:/.test(u)&&!u.startsWith(origin)){errors.push('external:'+u);return r.abort()}
  return r.continue()
 })
 page=await ctx.newPage()
 page.setDefaultTimeout(12000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('request',r=>requests.push(new URL(r.url()).pathname))

 await page.goto(origin)
 await page.waitForFunction(()=>typeof window.mathboard?.read==='function')
 if(await page.locator('#blank').isVisible())await page.locator('#blank').click()

 const read=()=>page.evaluate(()=>window.mathboard.read())
 const saved=()=>page.locator('#status[data-state=ok]').waitFor()
 const clickBoard=async(rx,ry)=>{
  const b=await page.locator('#board').boundingBox()
  await page.mouse.click(b.x+b.width*rx,b.y+b.height*ry)
 }

 // 1. Cold start check + default notes dock has sticky & callout
 const forbidden=/\/(atg-[^/]+\.js|rc-tool\.js|math-compute\.js|circuit-lab\.js|circuit-3d\.js|vendor\/three|vendor\/mathjs)/i
 assert.equal(requests.some(p=>forbidden.test(p)),false,'cold start loaded specialist module')
 const ws=await page.evaluate(()=>window.mathboard.workspace())
 assert.equal(ws.id,'notes')
 assert.ok(ws.ids.includes('sticky')&&ws.ids.includes('callout'))
 console.log('PASS 1: cold start zero specialist loads & default notes dock includes sticky + callout')

 // 2. Create sticky note from dock + pick mint swatch in editor
 await page.locator('#tools [data-create-id=sticky]').click()
 await clickBoard(0.24,0.28)
 await page.locator('#editor[open]').waitFor()
 await page.locator('#editBody [data-edit-color="#dcfce7"]').click()
 await page.locator('#source').fill('猜想：续流二极管能把关断尖峰钳位在 25V 附近。')
 await page.locator('#accept').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===1)
 let sticky=(await read()).nodes[0]
 assert.equal(sticky.type,'sticky')
 assert.equal(sticky.color,'#dcfce7')

 // Switch sticky color via inspector swatch
 await page.locator('#inspector [data-basic-color="#fff3b0"]').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes[0].color==='#fff3b0')
 console.log('PASS 2: sticky created with swatch in editor and recolored in inspector')

 // 3. Create callout from dock -> defaults to 40x40 Figma bubble pin; hover reveals popover; pin opens card; undo restores pin
 await page.locator('#tools [data-create-id=callout]').click()
 await clickBoard(0.54,0.26)
 await page.locator('#editor[open]').waitFor()
 await page.locator('#editBody [data-edit-tone="warn"]').click()
 await page.locator('#editName').fill('安全提醒')
 await page.locator('#source').fill('断开续流二极管后，感性负载关断尖峰会超过 40V，需确认 MOSFET 耐压。')
 await page.locator('#accept').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===2)
 let callout=(await read()).nodes.find(n=>n.type==='callout')
 assert.equal(callout.tone,'warn')
 assert.equal(callout.name,'安全提醒')
 assert.equal(callout.color,'#d97706')
 assert.equal(callout.collapsed,true)
 assert.equal(callout.w,40)
 assert.equal(callout.h,40)

 // Hover pin -> popover becomes visible without clicking
 const pinNode=page.locator('.node[data-id="'+callout.id+'"]')
 const popCard=pinNode.locator('.cb-callout-pop')
 assert.equal(await popCard.evaluate(el=>getComputedStyle(el).visibility),'hidden')
 await pinNode.locator('.cb-pin').hover()
 await page.waitForFunction(id=>getComputedStyle(document.querySelector('.node[data-id="'+id+'"] .cb-callout-pop')).visibility==='visible',callout.id)

 // Click Pin button inside hover popover -> expands into pinned card (292x152)
 await pinNode.locator('[data-basic-collapse]').click()
 await page.waitForFunction(id=>window.mathboard.read().nodes.find(n=>n.id===id)?.collapsed===false,callout.id)
 callout=(await read()).nodes.find(n=>n.id===callout.id)
 assert.equal(callout.w,292)
 assert.equal(callout.h,152)

 // Undo restores compact 40x40 Figma pin
 await page.locator('#undo').click()
 await page.waitForFunction(id=>window.mathboard.read().nodes.find(n=>n.id===id)?.collapsed===true,callout.id)
 callout=(await read()).nodes.find(n=>n.id===callout.id)
 assert.equal(callout.w,40)
 assert.equal(callout.h,40)

 // Pin open via inspector button so screenshot shows both a pinned card and a hovered Figma bubble!
 await page.locator('#inspector #toggleCallout').click()
 await page.waitForFunction(id=>window.mathboard.read().nodes.find(n=>n.id===id)?.collapsed===false,callout.id)
 console.log('PASS 3: Figma callout pin hover popover, pin-open, undo, and inspector toggle work')

 // 4. Create ellipse (O) & diamond (D) via keyboard shortcuts + check Tool Library basics pack
 await page.keyboard.press('o')
 await clickBoard(0.28,0.68)
 await page.locator('#editor[open]').waitFor()
 await page.locator('#source').fill('输入 24V 阶跃')
 await page.locator('#accept').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===3)

 await page.keyboard.press('d')
 await clickBoard(0.55,0.68)
 await page.locator('#editor[open]').waitFor()
 await page.locator('#source').fill('尖峰 > 30V ?')
 await page.locator('#accept').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===4)

 // 5. Create divider & frame from Tool Library -> 白板基础
 await page.locator('#moreTools').click()
 assert.equal(await page.locator('#toolLibrary .mb-pack-card').count(),4)
 await page.locator('[data-pack-open=basics]').click()
 await page.locator('#toolBrowse [data-create-id=divider]').click()
 await clickBoard(0.45,0.48)
 await page.locator('#editor[open]').waitFor()
 await page.locator('#source').fill('流程图与判断')
 await page.locator('#accept').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===5)

 await page.locator('#moreTools').click()
 await page.locator('[data-pack-open=basics]').click()
 await page.locator('#toolBrowse [data-create-id=frame]').click()
 await clickBoard(0.40,0.30)
 await page.locator('#editor[open]').waitFor()
 await page.locator('#editBody [data-edit-color="#315cec"]').click()
 await page.locator('#source').fill('阶段一 · 观察与记录\n先贴猜想，再补结论')
 await page.locator('#accept').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===6)

 // Verify frame was inserted behind non-frame nodes (index 0)
 const sceneNow=await read()
 assert.equal(sceneNow.nodes[0].type,'frame','new frame should be inserted behind non-frame cards')
 console.log('PASS 4: shortcuts O/D + Tool Library basics pack + divider + background frame placement work')

 // 6. Add another callout (stays compact Figma pin) and hover it for screenshot!
 await page.keyboard.press('w')
 await clickBoard(0.76,0.22)
 await page.locator('#editor[open]').waitFor()
 await page.locator('#editBody [data-edit-tone="ok"]').click()
 await page.locator('#editName').fill('实验结论 · 悬浮展开')
 await page.locator('#source').fill('并联续流二极管后，实测仿真尖峰由 40.08V 降至 24.94V。\n点右上角图钉可固定展开。')
 await page.locator('#accept').click()
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===7)
 const okCallout=(await read()).nodes.find(n=>n.type==='callout'&&n.tone==='ok')
 assert.equal(okCallout.collapsed,true)

 // Verify still zero specialist module loads!
 assert.equal(requests.some(p=>forbidden.test(p)),false,'basic tools unexpectedly loaded specialist module')

 // Fit view, hover green Figma pin so screenshot captures crisp full-opacity auto-flipped hover popover!
 await page.locator('#fit').click()
 await saved()
 await page.locator('.node[data-id="'+okCallout.id+'"] .cb-pin').hover()
 await page.waitForFunction(id=>Number(getComputedStyle(document.querySelector('.node[data-id="'+id+'"] .cb-callout-pop')).opacity)>=0.99,okCallout.id)
 await page.screenshot({path:join(out,'basic-tools-board.png'),animations:'disabled'})

 // 7. Export PNG succeeds cleanly
 await page.locator('#boardMenu').click()
 const dlPromise=page.waitForEvent('download')
 await page.locator('#pngAll').click()
 const dl=await dlPromise
 assert.equal(await dl.failure(),null)
 assert.match(dl.suggestedFilename(),/\.png$/i)
 console.log('PASS 5: PNG export succeeded ('+dl.suggestedFilename()+')')

 // 8. Reload persistence check
 const beforeReload=await read()
 await page.reload()
 await page.waitForFunction(n=>window.mathboard?.read().nodes.length===n,beforeReload.nodes.length,{timeout:12000})
 const afterReload=await read()
 assert.deepEqual(afterReload.nodes,beforeReload.nodes)
 console.log('PASS 6: reload persistence exact match (7 nodes)')

 assert.deepEqual(errors,[])
 console.log('ALL BASIC TOOLS BROWSER CHECKS PASSED')
}finally{
 await browser?.close()
 if(server.exitCode===null)server.kill()
}
