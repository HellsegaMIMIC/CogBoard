import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const root=join(import.meta.dirname,'..')
const app=join(root,'app')
const chrome=process.env.CHROMIUM_PATH
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const tmp=await mkdtemp(join(tmpdir(),'mb-layout-'))
const out=process.argv[2]||join(root,'evidenceATG','shell-review')
await mkdir(out,{recursive:true})
const proc=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'review-layout',TMPDIR:tmp},stdio:['ignore','pipe','inherit']})
const checks=[]
let browser
try{
const url=await new Promise((resolve,reject)=>{
 const timer=setTimeout(()=>reject(new Error('server did not start')),12000)
 proc.once('exit',reject)
 createInterface({input:proc.stdout}).on('line',line=>{const m=line.match(/http:\/\/127\.0\.0\.1:\d+\//);if(m){clearTimeout(timer);resolve(m[0])}})
})
browser=await chromium.launch({...(chrome?{executablePath:chrome}:{}),args:['--no-sandbox','--disable-background-networking']})
const page=await browser.newPage({viewport:{width:Number(process.env.MB_TEST_WIDTH||1366),height:Number(process.env.MB_TEST_HEIGHT||768)}})
page.setDefaultTimeout(5000)
const errors=[];page.on('pageerror',e=>errors.push(e.message))
const box=sel=>page.locator(sel).first().boundingBox()
const read=()=>page.evaluate(()=>window.mathboard.read())
const ready=()=>page.waitForFunction(()=>!!window.mathboard?.read()?.docId)
await page.goto(url);await ready()
const expectId=id=>page.waitForFunction(id=>window.mathboard.read().docId===id,id)
const waitReady=()=>page.waitForFunction(()=>!!window.mathboard?.read()?.docId)
const count=()=>page.evaluate(()=>window.mathboard.read().nodes.length)
const closeButton=async()=>{await page.keyboard.press('Escape');await page.locator('#pop').waitFor({state:'hidden'})}
const menu=async id=>{
 await page.locator('#docs').click()
 await page.locator('#pop').waitFor()
 await page.locator('#pop '+id).click()
}
const shots=[]
async function image(name){const path=join(out,name+'.png');await page.screenshot({path});shots.push(path)}
assert.equal(await page.locator('#header #courses:visible, #header #import:visible, #header #export:visible, #header #png:visible').count(),0)
const logo=page.getByRole('button',{name:'白板菜单',exact:true})
assert.equal((await logo.innerText()).trim(),'')
assert.equal(await logo.locator('svg').count(),1)
await logo.focus();await logo.press('Enter');await page.locator('#pop #examples').waitFor()
await closeButton()
assert.equal(await page.locator('#tools #ink-pen').count(),1)
assert.equal(await page.locator('#header #atgTools:visible, #viewbar #atgTools:visible').count(),0)
assert.equal(await page.locator('#viewbar #ink-pen').count(),0)
await image('01-clean-header')
await menu('#examples')
await page.locator('#pop [data-atg-course="ATG-B1"]').waitFor()
await image('02-example-boards')
await page.locator('#pop [data-atg-course="ATG-B1"]').click()
await expectId('course-ATG-B1')
await image('04-course-canvas');await page.locator('#docs').click();await page.locator('#pop #examples').waitFor();await image('05-one-board-menu');await closeButton();
const build=await read();assert.ok(build.nodes.some(n=>n.tool==='T2'))
await menu('#new')
await page.waitForFunction(()=>window.mathboard.read().docId!=='course-ATG-B1')
assert.equal(await count(),0)
const oldDoc=(await read()).docId
await page.locator('#tools #ink-pen').click()
const b=await box('#board')
await page.mouse.move(b.x+b.width*.51,b.y+b.height*.51)
await page.mouse.down()
await page.mouse.move(b.x+b.width*.53,b.y+b.height*.53,{steps:10})
await page.mouse.move(b.x+b.width*.57,b.y+b.height*.49,{steps:10})
await page.mouse.up()
assert.equal((await read()).ink.strokes.length,1)
await page.keyboard.press('v')
const items=[['数学对象','objects','T2'],['运算','compute','T5'],['可视化','visual','T1'],['实验','experiment','T8']]
const more=page.locator('#moreTools')
assert.equal(await page.locator('#tools button:visible').count(),9)
assert.equal(await more.getAttribute('aria-expanded'),'false')
await more.focus();await page.keyboard.press('Enter')
assert.equal(await more.getAttribute('aria-expanded'),'true')
assert.equal(await page.locator('#pop .tool-drawer-section').count(),5)
await page.keyboard.press('Escape')
assert.equal(await more.getAttribute('aria-expanded'),'false')
assert.equal(await page.locator('#moreTools:focus').count(),1)
for(const [label,,tool] of items){
 await more.click()
 const g=page.locator('#pop .tool-drawer-section[aria-label="'+label+'"]')
 await g.locator('[data-atg-create="'+tool+'"]').click()
 await page.waitForFunction(t=>window.mathboard.read().nodes.some(n=>n.tool===t),tool)
 assert.equal(await more.getAttribute('aria-expanded'),'false')
}
assert.equal(await page.locator('#aiToggle').evaluate(el=>getComputedStyle(el).boxShadow),'none')
await image('03-collapsed-toolbar')
await more.click();await image('06-grouped-tools-drawer');await page.keyboard.press('Escape')
const exporting=page.waitForEvent('download')
await menu('#export')
const json=await exporting
assert.match(json.suggestedFilename(),/\.json$/i)
const pngDownloading=page.waitForEvent('download')
await menu('#pngAll')
const png=await pngDownloading
assert.match(png.suggestedFilename(),/\.png$/i)
checks.push({what:'工具归组、底栏手写、JSON 和 PNG 确有下载',doc:oldDoc,tools:items.map(v=>v[2]),strokes:1})
await menu('#openBoards')
await page.locator('#pop [data-doc="course-ATG-B1"]').click()
await expectId('course-ATG-B1')
// This saved-reopen case waits for a real IDB commit. Rapid refresh before
// commit is a separate adversarial test, not a fixed waiting period here.
await page.locator('#status[data-state=ok]').waitFor()
await page.reload();await waitReady();await expectId('course-ATG-B1')
checks.push({what:'内置示例已保存，可从我的白板打开并冷重载',doc:'course-ATG-B1'})
assert.deepEqual(errors,[])
console.log(JSON.stringify({checks,shots,errors},null,2))
await writeFile(join(out,'review.json'),JSON.stringify({checks,shots,errors},null,2))
}finally{await browser?.close();proc.kill();await rm(tmp,{recursive:true,force:true})}
