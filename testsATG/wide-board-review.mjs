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
const out=process.argv[2]||join(root,'evidenceATG','wide-boards')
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
const id=()=>page.evaluate(()=>window.mathboard.read().docId)
const pick=async(selector)=>{await clickBoard(page,'#courses');await page.locator(selector).first().click()}
const until=d=>page.waitForFunction(d=>window.mathboard.read().docId===d,d)
const oldDoc='course-ATG-01'
assert.equal(await page.locator('#board #atg-world:visible').count(),0)
await clickBoard(page,'#courses')
await page.locator('#legacyAtg summary').click()
await page.locator('[data-atg-course=ATG-00]').first().click()
await until('course-ATG-00')
await page.locator('#atg-world [data-go=ATG-01]').first().click()
await until(oldDoc)
await page.locator('[data-study-card=nav] [data-action=toggle]').click()
const oldAnswer='原 01 课记录，不迁移覆盖。'
await page.locator('[data-study-card=guide] [data-answer=initial]').fill(oldAnswer)
await page.waitForFunction(()=>document.querySelector('#status')?.dataset.state==='ok')
checks.push({what:'旧课程有独立记录',doc:oldDoc})
const opens=async key=>{await pick('[data-atg-course='+key+']');await until('course-'+key)}
for(let k=1;k<=4;k++){
 await opens('ATG-B'+k)
 const view=await read(),sets=[]
 for(let j=1;j<=3;j++){
  const nodes=view.nodes.filter(n=>n.id.startsWith('b'+k+'s'+j+'-')&&n.type==='atg')
  assert.ok(nodes.length,'第 '+k+' 板第 '+j+' 段缺原生工具')
  sets.push({section:j,nodes:nodes.length,minX:Math.min(...nodes.map(n=>n.x))})
 }
 assert.ok(sets[0].minX<sets[1].minX&&sets[1].minX<sets[2].minX,JSON.stringify(sets))
 const names=new Set(view.nodes.map(n=>n.id));assert.equal(names.size,view.nodes.length)
 assert.equal(await page.locator('aside#atg-study:visible, #center > #atg-nav:visible').count(),0)
 assert.ok((await box('#board')).width>=1336)
 checks.push({what:'板书有三个世界坐标分区、非独立页面',doc:view.docId,sets})
}
await opens('ATG-B1')
const b1='course-ATG-B1',native1='.node[data-id=b1s1-sw] [data-atg=unbind][data-i="1"]'
const value=()=>page.evaluate(()=>window.mathboard.state().nodes.find(n=>n.id==='b1s1-sw')?.value?.value)
const counts=()=>page.evaluate(()=>window.mathboard.state().nodes.filter(n=>n.id==='b1s2-table'||n.id==='b1s2-full').map(n=>[n.id,n.value?.nonzero]))
const onCanvas=async selector=>{
 const all=await page.locator(selector).all(),b=await box('#board')
 for(const n of all){
  const c=await n.boundingBox()
  if(c&&c.x+c.width/2>b.x&&c.x+c.width/2<b.x+b.width&&c.y+c.height/2>b.y&&c.y+c.height/2<b.y+b.height)return n
 }
 throw Error('当前视野没看到 '+selector)
}
const afterBookmark=async part=>{
 await (await onCanvas('[data-part="'+part+'"]')).click()
 await page.waitForTimeout(150)
 assert.equal(await id(),b1)
 return (await read()).viewport
}
await afterBookmark(1)
assert.equal(await value(),0)
const matrixBefore=await counts();assert.deepEqual(matrixBefore,[['b1s2-table',2],['b1s2-full',2]])
await page.locator(native1).click()
assert.equal(await value(),1)
const matrixAfter=await counts();assert.deepEqual(matrixAfter,[['b1s2-table',4],['b1s2-full',4]])
checks.push({what:'首段更改实时传播到下一段两张表',matrixBefore,matrixAfter})
await page.screenshot({path:join(out,'01-board-1.png')})
// Verify a real bare-canvas drag, without requiring a special mode or modifier.
const panel=await box('#board'),start=(await read()).viewport
await page.mouse.move(panel.x+panel.width-22,panel.y+13)
await page.mouse.down();await page.mouse.move(panel.x+panel.width-113,panel.y+13,{steps:12});await page.mouse.up()
const moved=(await read()).viewport
assert.ok(Math.abs(start.x-moved.x-91)<1,JSON.stringify({start,moved}))
assert.equal(await id(),b1)
checks.push({what:'不按其他键直接拖动空白，跨水平板书',deltaX:moved.x-start.x})
const focus2=await afterBookmark(2)
const focus3=await afterBookmark(3)
assert.notEqual(focus2.x,focus3.x)
assert.equal(await value(),1)
await page.screenshot({path:join(out,'02-board-1-next-section.png')})
await page.locator('[data-action=review]').first().click()
const answer='同一白板内的迁移作答，不覆盖旧板。'
const field=page.locator('[data-study-card=guide] [data-answer=initial]')
await field.fill(answer)
await page.waitForFunction(()=>document.querySelector('#status')?.dataset.state==='ok')
await page.reload();await ready()
await until(b1)
assert.equal(await field.inputValue(),answer)
assert.equal(await value(),1)
checks.push({what:'分区定位没有切换文档；实际联动与作答重开保留',doc:await id(),value:await value()})
await page.locator('#fit').click()
await page.screenshot({path:join(out,'03-board-1-whole.png')})
await clickBoard(page,'#courses')
await page.locator('#legacyAtg summary').click()
await page.locator('[data-atg-course=ATG-00]').first().click()
await until('course-ATG-00')
await page.locator('#atg-world [data-go=ATG-01]').first().click()
await until(oldDoc)
assert.equal(await page.locator('[data-study-card=guide] [data-answer=initial]').inputValue(),oldAnswer)
checks.push({what:'旧课程的作答不被合板覆盖',doc:await id()})
assert.deepEqual(errors,[])
console.log(JSON.stringify({checks,errors},null,2))
await writeFile(join(out,'review.json'),JSON.stringify({checks,errors},null,2))
}finally{await browser?.close();proc.kill();await rm(tmp,{recursive:true,force:true})}
