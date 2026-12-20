import {clickBoard} from './board-menu-test.mjs'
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
const out=process.argv[2]||join(root,'evidenceATG','canvas-layout')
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
const page=await browser.newPage({viewport:{width:1366,height:768}})
page.setDefaultTimeout(5000)
const errors=[];page.on('pageerror',e=>errors.push(e.message))
const box=sel=>page.locator(sel).first().boundingBox()
const read=()=>page.evaluate(()=>window.mathboard.read())
const ready=()=>page.waitForFunction(()=>!!window.mathboard?.read()?.docId)
await page.goto(url);await ready()
const personal=(await read()).docId
assert.equal(await page.locator('#board #atg-world:visible').count(),0)
const personalUi=await page.evaluate(()=>['left','right','leftToggle','rightToggle'].map(id=>[id,getComputedStyle(document.getElementById(id)).display]))
checks.push({step:'个人白板没有课程层',personalUi})
await clickBoard(page,'#courses')
await page.locator('#pop').waitFor()
await page.locator('[data-atg-course=ATG-00]').waitFor({state:'attached'})
if(await page.locator('#legacyAtg:not([open]) summary').count())await page.locator('#legacyAtg summary').click()
await page.locator('[data-atg-course=ATG-00]').first().click()
await page.waitForFunction(()=>window.mathboard.read().docId==='course-ATG-00')
const welcome='[data-study-card=welcome]',chapter='[data-study-card=chapter-1]'
await page.locator('#board #world '+welcome).waitFor()
assert.equal(await page.locator('aside#atg-study:visible, #center > #atg-nav:visible').count(),0)
const b=await box('#board')
assert.ok(b.width>=1336,JSON.stringify(b))
const chapterBefore=await box(chapter)
assert.ok(chapterBefore&&chapterBefore.width>200)
await page.screenshot({path:join(out,'01-canvas-overview.png')})
const report=async()=>({welcome:await box(welcome),chapter:await box(chapter)})
const before=await report()
await page.mouse.move(b.x+12,b.y+Math.floor(b.height/2))
await page.keyboard.down('Space')
await page.mouse.down();await page.mouse.move(b.x+92,b.y+Math.floor(b.height/2)+32,{steps:9});await page.mouse.up()
await page.keyboard.up('Space')
const after=await report()
for(const k of Object.keys(before)){
 assert.ok(Math.abs(after[k].x-before[k].x-80)<1,JSON.stringify({k,before,after}))
 assert.ok(Math.abs(after[k].y-before[k].y-32)<1,JSON.stringify({k,before,after}))
}
await page.mouse.wheel(0,-120)
await page.waitForFunction(({selector,width})=>document.querySelector(selector)?.getBoundingClientRect().width>width*1.15,{selector:chapter,width:after.chapter.width})
const enlarged=await report()
const ratio=k=>enlarged[k].width/after[k].width
assert.ok(Math.abs(ratio('welcome')-ratio('chapter'))<.008)
checks.push({step:'课程卡与世界同平移、缩放，未占据侧栏',boardWidth:b.width,dx:after.chapter.x-before.chapter.x,dy:after.chapter.y-before.chapter.y,zoomFactor:ratio('chapter')})
await page.locator('#fit').click()
await page.locator('[data-study-card=chapter-1] [data-go=ATG-01]').click()
await page.waitForFunction(()=>window.mathboard.read().docId==='course-ATG-01')
const view=()=>page.evaluate(()=>window.mathboard.state().nodes.find(x=>x.tool==='T2')?.value)
const first=await view();assert.equal(first.value,0)
await page.locator('.node[data-atg=T2] [data-atg=unbind][data-i="1"]').click()
const second=await view();assert.equal(second.value,1);assert.equal(second.allowed.length,4)
await page.screenshot({path:join(out,'02-canvas-lesson.png')})
await page.locator('[data-study-card=nav] [data-action=toggle]').click()
await page.locator('[data-study-card=guide] [data-answer=initial]').fill('复验：共享时不能选 010，解除中间端口共享后 010 可以出现。')
const guideBefore=await box('[data-study-card=guide]')
const grip=await box('[data-study-card=guide] [data-course-grip]')
await page.mouse.move(grip.x+80,grip.y+grip.height/2);await page.mouse.down()
await page.mouse.move(grip.x+204,grip.y+grip.height/2+18,{steps:12});await page.mouse.up()
const guideAfter=await box('[data-study-card=guide]')
await page.screenshot({path:join(out,'03-canvas-handout.png')})
assert.ok(Math.abs(guideAfter.x-guideBefore.x-124)<2)
assert.ok(Math.abs(guideAfter.y-guideBefore.y-18)<2)
await page.waitForFunction(()=>document.querySelector('#status')?.dataset.state==='ok')
await page.reload();await ready()
const restored=await box('[data-study-card=guide]')
assert.ok(Math.abs(restored.x-guideAfter.x)<2)
assert.equal(await page.locator('[data-study-card=guide] [data-answer=initial]').inputValue(),'复验：共享时不能选 010，解除中间端口共享后 010 可以出现。')
await page.locator('[data-study-card=guide] [data-action=experiment]').click()
assert.equal((await view()).value,1)
checks.push({step:'实际课程点击，010 真实联动，拖课签、写预测、重开、返回实验',before:first.value,after:second.value,shift:guideAfter.x-guideBefore.x})
assert.deepEqual(errors,[])
console.log(JSON.stringify({checks,errors,personal},null,2))
await writeFile(join(out,'review.json'),JSON.stringify({checks,errors,personal},null,2))
}finally{await browser?.close();proc.kill();await rm(tmp,{recursive:true,force:true})}
