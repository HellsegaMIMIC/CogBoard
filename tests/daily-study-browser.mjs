// End-to-end study and disaster recovery on an ephemeral local server.
// All input goes through the ordinary editor, menus or browser pointer events.
import {strict as assert} from 'node:assert'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises'

const root=resolve(import.meta.dirname,'..'),app=join(root,'app')
const out=resolve(process.argv[2]||join(root,'evidence-daily-study'))
const storage=join(out,'backups-'+randomUUID())
await mkdir(out,{recursive:true})
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const proc=spawn(process.execPath,['server.mjs'],{cwd:app,stdio:['ignore','pipe','inherit'],
 env:{...process.env,PORT:'0',MB_MANAGED:'0',MB_DISABLE_AI:'1',MB_EXTERNAL_LTSPICE_ENABLE:'0',
  MB_DISABLE_PYTHON:'1',MB_BACKUP_DIR:storage,MATHBOARD_PROFILE:'study-'+randomUUID()}})
const exited=once(proc,'exit'),errors=[],checks=[]
let browser,page,base
const pass=(check,data)=>{checks.push({check,data});console.log('PASS',check,data??'')}
const $=s=>page.locator(s)
const shot=name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'})
const read=()=>page.evaluate(()=>window.mathboard.read())
const saved=()=>$('#status[data-state=ok]').waitFor()
const ready=async()=>{await page.waitForFunction(()=>!!window.mathboard);await saved()}
const vdPeak=()=>page.evaluate(()=>window.mathboard.read().nodes.find(n=>n.type==='circuitBench')?.ltResults?.[0]?.series?.result?.extrema?.vd?.max)
const title=async text=>{await $('#title').fill(text);await $('#title').press('Enter');await saved()}
const backups=async()=>{await $('#docs').click();await $('#openBackups').click();await $('#backups[open]').waitFor()}
async function fresh(width=1600,height=920){
 const ctx=await browser.newContext({viewport:{width,height}})
 await ctx.route('**/*',r=>{
  const url=r.request().url()
  if(/^https?:/.test(url)&&!url.startsWith(base)){errors.push(url);return r.abort()}
  return r.continue()
 })
 page=await ctx.newPage();page.setDefaultTimeout(12000)
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto(base);await ready()
}
async function autoAfter(fn,title){
 const done=page.waitForResponse(r=>r.url()===base+'backups/save'&&r.request().postDataJSON().title===title)
 await fn()
 const r=await done
 assert.equal(r.status(),200,await r.text())
 return r.json()
}
async function note(text,x,y){
 const box=await $('#board').boundingBox()
 const size=(await read()).nodes.length
 await $('#tools [data-tool=text]').click()
 await page.mouse.click(box.x+x,box.y+y)
 await $('#source').fill(text);await $('#accept').click()
 await page.waitForFunction(size=>window.mathboard.read().nodes.length===size+1,size);await saved()
}
try{
 base=await new Promise((yes,no)=>{
  const timer=setTimeout(()=>no(Error('server start timeout')),15000)
  proc.stdout.setEncoding('utf8').on('data',s=>{
   const url=s.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
   if(url){clearTimeout(timer);yes(url)}
  })
  proc.once('exit',()=>{clearTimeout(timer);no(Error('server exited'))})
 })
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--disable-background-networking']})
 await fresh()
 assert.equal(await page.title(),'AI白板（CogBoard）')
 assert.equal(await $('#docs img').evaluate(e=>e.naturalWidth),96)
 assert.ok(await $('#docs').evaluate(e=>e.getBoundingClientRect().right<document.querySelector('#title').getBoundingClientRect().left))
 assert.equal(await page.evaluate(()=>fetch('/backups/list',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.status)),403)
 await $('#moreTools').click()
 assert.equal(await $('.mb-pack-card').count(),4)
 assert.ok(await $('.mb-pack-visual').evaluateAll(els=>els.length===4&&els.every(el=>{
  const lines=Array.from(el.querySelectorAll('.stroke'))
  return lines.length>0&&lines.every(line=>getComputedStyle(line).fill==='none'&&getComputedStyle(line).stroke!=='none')
 })))
 await shot('01-tools')
 await $('#pop').screenshot({path:join(out,'tool-packs.png')})
 await $('[data-pack-open=math]').click();await shot('02-math')
 await $('#pop').screenshot({path:join(out,'tool-cards.png')})
 await $('#toolSearch').fill('RC')
 assert.match(await $('#toolMatchRows').innerText(),/电压向量/)
 assert.doesNotMatch(await $('#toolMatchRows').innerText(),/依赖　/)
 await shot('03-search')
 await $('#toolMatchRows [data-tool-query=rc] summary').click()
 assert.match(await $('#toolMatchRows').innerText(),/输出　/)
 await page.keyboard.press('Escape')
 pass('品牌、四个工具包、按需展开工具用途与端口、拒绝无凭据备份请求')
 const study='PLC 输出 · 断开续流二极管后会怎样'
 await title(study)
 await note('猜想　断开续流二极管后，关断瞬间的漏极电压会升高。',210,160)
 await $('#experimentsBtn').click()
 await $('[data-exp-tab="PLC 硬件仿真"]').click()
 await $('[data-circuit-combo="plc-do"]').waitFor()
 await shot('04-experiments')
 await $('#pop').screenshot({path:join(out,'experiments.png')})
 await $('[data-circuit-combo="plc-do"]').click()
 await $('.cb-3d[data-linked="1"] canvas').waitFor()
 await $('[data-cb-result-status="snapshot"]').waitFor()
 await page.waitForFunction(()=>window.mathboard.read().edges.length===2)
 await saved()
 const withDiode=await vdPeak()
 assert.ok(Math.abs(withDiode-24.94094)<0.01,'expected LTspice snapshot peak ~24.94 V, got '+withDiode)
 await $('[data-cb-toggle="flyback"]').click()
 await $('[data-cb-result-status="stale"]').waitFor()
 assert.equal(await vdPeak(),withDiode,'changing parameter must keep previous result until matching snapshot selected')
 await $('[data-cb-use-snapshot]').click()
 await $('[data-cb-result-status="snapshot"]').waitFor()
 await saved()
 const withoutDiode=await vdPeak()
 assert.ok(Math.abs(withoutDiode-40.08225)<0.01,'expected LTspice snapshot peak ~40.08 V, got '+withoutDiode)
 assert.equal((await read()).nodes.length,4)
 pass('PLC 感性负载离线 LTspice 基准快照对照（24.94 → 过期 → 40.08 V），卡片与连线未增加',{withDiode,withoutDiode})
 await page.keyboard.press('Shift+1')
 await shot('05-circuit')
 await page.getByTestId('ink-pen').click()
 const b=await $('#board').boundingBox()
 const cdp=await page.context().newCDPSession(page)
 const pen=(type,x,y,buttons,force)=>cdp.send('Input.dispatchMouseEvent',{type,pointerType:'pen',button:'left',buttons,force,
  x:Math.round(b.x+x),y:Math.round(b.y+y),clickCount:1})
 const conclusion='PLC 续流实验 · 24.94 V 与 40.08 V'
 await autoAfter(async()=>{
  await pen('mousePressed',98,143,1,.22)
  await pen('mouseMoved',110,154,1,.6)
  await pen('mouseMoved',135,120,1,.86)
  await pen('mouseReleased',135,120,0,0)
  await page.keyboard.press('Escape')
  await title(conclusion)
 },conclusion)
 const original=await read()
 assert.equal(original.ink.strokes[0].input,'pen')
 assert.equal(original.ink.strokes.length,1)
 await backups()
 await $('#backupList li').first().waitFor()
 const folder=await $('#backupFolder').textContent()
 assert.ok(folder.startsWith(storage))
 const pin=page.waitForResponse(r=>r.url().endsWith('/backups/pin'))
 await $('#backupPin').click();assert.ok((await pin).ok())
 await $('#backupList li').filter({hasText:'手动'}).waitFor()
 await shot('06-backups')
 await $('#backups').screenshot({path:join(out,'backups.png')})
 const names=await readdir(folder)
 const file=join(folder,names.find(name=>name.includes('_M_')))
 const raw=JSON.parse(await readFile(file,'utf8'))
 assert.deepEqual(raw,original)
 assert.ok(names.some(name=>name.includes('_A_')&&name.includes(conclusion)))
 await $('#backupClose').click()
 await $('#homeResumeBtn').click()
 pass('自动、手动备份均已实际落盘，JSON 与编辑内容一致')
 await $('[data-cb-toggle="flyback"]').click()
 await $('[data-cb-result-status="stale"]').waitFor()
 await $('[data-cb-use-snapshot]').click()
 await $('[data-cb-result-status="snapshot"]').waitFor()
 await autoAfter(()=>title('PLC 续流实验 · 复核接入状态'),'PLC 续流实验 · 复核接入状态')
 const changed=await read()
 assert.equal(await vdPeak(),withDiode)
 await page.reload();await ready()
 assert.equal((await read()).docId,original.docId)
 await backups()
 await $('#backupList li').filter({hasText:conclusion}).filter({hasText:'自动'}).locator('button').first().click()
 await page.waitForFunction(id=>window.mathboard.read().docId!==id,original.docId)
 await saved()
 const copy=await read()
 assert.equal(copy.title,conclusion+'（恢复副本）')
 assert.deepEqual(copy.nodes,original.nodes)
 assert.deepEqual(copy.edges,original.edges)
 assert.deepEqual(copy.ink,original.ink)
 assert.equal(await vdPeak(),withoutDiode)
 await page.reload();await ready()
 assert.equal((await read()).docId,copy.docId)
 await $('#docs').click()
 await $('[data-doc-card="'+original.docId+'"]').click()
 await page.waitForFunction(id=>window.mathboard.read().docId===id,original.docId)
 assert.deepEqual((await read()).nodes,changed.nodes)
 assert.equal(await vdPeak(),withDiode)
 pass('重开并恢复旧版本为新白板，保留手写、实验状态、数据线，原稿仍为修改后版本')
 await page.context().close()
 await fresh()
 await backups()
 await $('#backupAll').check()
 await page.waitForFunction(()=>document.querySelector('#backupFolder').textContent.length>0)
 assert.equal(await $('#backupList li').count(),0)
 const blank=(await read()).docId
 await $('#backupFile').setInputFiles(file)
 await page.waitForFunction(id=>window.mathboard.read().docId!==id,blank)
 await saved()
 const recovered=await read()
 assert.notEqual(recovered.docId,original.docId)
 assert.deepEqual(recovered.nodes,original.nodes)
 assert.deepEqual(recovered.ink,original.ink)
 assert.deepEqual(recovered.edges,original.edges)
 await shot('07-recovered')
 pass('新浏览器资料库无法枚举旧记录，可从本机文件恢复')
 await page.context().close()
 await fresh(390,844)
 await $('#moreTools').click()
 await shot('08-mobile')
 for(const selector of ['#toolLibrary','#pop']){
  assert.ok(await $(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 }
 await $('[data-pack-open=math]').click()
 await $('#toolSearch').fill('矩阵')
 assert.ok(await $('#pop').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await page.keyboard.press('Escape')
 pass('390 px 视口工具库和筛选无横向溢出')
 await page.context().close()
 await fresh(1366,768)
 await page.route('**/backups/save',r=>r.fulfill({status:503,json:{ok:false,error:'模拟磁盘写入失败'}}))
 await title('磁盘故障期间的课堂草稿')
 await $('#backupWarning:visible').waitFor()
 await saved()
 const draft=(await read()).docId
 await page.unroute('**/backups/save')
 await autoAfter(async()=>{await page.reload();await ready()},'磁盘故障期间的课堂草稿')
 assert.equal((await read()).docId,draft)
 await $('#backupWarning').waitFor({state:'hidden'})
 pass('磁盘异常有提示且浏览器仍保存成功，重启页面自动补备份')
 await page.context().close()
 await fresh(1366,768)
 // Simulate a browser refresh against a still-running server from before this upgrade.
 await page.route('**/runtime-settings.js',r=>r.fulfill({contentType:'text/javascript',
  body:'globalThis.mathboardRuntimeSettings=Object.freeze({aiDisabled:true})'}))
 await page.reload();await ready()
 assert.equal(await $('#backupWarning').innerText(),'备份待重启')
 await $('#backupWarning').click()
 assert.ok(await $('#backupPin').isDisabled())
 assert.match(await $('#backupNote').textContent(),/重启/)
 const exportFile=page.waitForEvent('download')
 await $('#backupExport').click()
 const fileDownload=await exportFile
 assert.equal(await fileDownload.failure(),null)
 await $('#backupClose').click()
 await title('旧资料 · 未打开的笔记')
 await note('请在新服务首次启动时补备份这张旧白板。',260,210)
 const old=await read()
 await $('#docs').click();await $('#new').click()
 await page.waitForFunction(id=>window.mathboard.read().docId!==id,old.docId)
 await title('本次最近打开的笔记')
 await page.unroute('**/runtime-settings.js')
 await autoAfter(async()=>{await page.reload();await ready()},old.title)
 assert.notEqual((await read()).docId,old.docId)
 await backups()
 await $('#backupAll').check()
 await $('#backupList li').filter({hasText:old.title}).waitFor()
 await $('#backupList li').filter({hasText:'本次最近打开'}).waitFor()
 await $('#backupClose').click()
 pass('旧服务明确提示重启、允许导出，更新后补备份未打开的旧白板')
 assert.deepEqual(errors,[])
 await writeFile(join(out,'study.json'),JSON.stringify({checks,errors},null,2))
}catch(e){
 if(page&&!page.isClosed()){
  console.error('UI',await $('#toast').textContent().catch(()=>null),await $('#backupNote').textContent().catch(()=>null))
  await shot('error').catch(()=>{})
 }
 throw e
}finally{
 await browser?.close()
 if(proc.exitCode===null)proc.kill()
 await exited
}
