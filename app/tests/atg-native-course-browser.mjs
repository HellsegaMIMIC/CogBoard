import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
const dir=resolve(process.argv[2]||join(tmpdir(),'atg-native-course-browser'))
await mkdir(dir,{recursive:true})
const app=spawn(process.execPath,['server.mjs'],{cwd:join(import.meta.dirname,'..'),env:{...process.env,MB_MANAGED:'0',PORT:'0',MATHBOARD_PROFILE:'native-lessons-'+process.pid},stdio:['ignore','pipe','inherit']})
let browser,p
const checks=[],errors=[]
const size=(process.env.MB_COURSE_VIEW||'1366x768').split('x').map(Number)
assert(size.length===2&&size.every(v=>Number.isInteger(v)&&v>=600&&v<=4000))
try{
 const url=await new Promise((ok,bad)=>{
  const t=setTimeout(()=>bad(Error('Server timeout')),12000)
  app.once('exit',e=>{clearTimeout(t);bad(Error('Server exited '+e))})
  createInterface({input:app.stdout}).on('line',s=>{const v=s.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];if(v){clearTimeout(t);ok(v)}})
 })
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-background-networking']})
 p=await browser.newPage({viewport:{width:size[0],height:size[1]}})
 p.setDefaultTimeout(18000)
 p.on('pageerror',e=>errors.push(e.message))
 await p.goto(url)
 await p.waitForFunction(()=>window.mathboard?.read)
 const q=s=>p.locator(s),click=s=>q(s).first().click(),value=id=>p.evaluate(id=>window.mathboard.state().nodes.find(n=>n.id===id)?.value,id)
 const awaitSave=()=>q('#status[data-state=ok]').waitFor()
 async function open(key){await click('#docs');await click('#pop #examples');await click('#pop [data-atg-course="'+key+'"]');await p.waitForFunction(k=>window.mathboard.read().study?.key===k,key)}
 async function shot(name){await awaitSave();await p.mouse.move(3,3);await p.screenshot({path:join(dir,name+'.png')})}
 await open('ATG-B1')
 const shape='b1s1-plot-points',cost='b1s1-plot',measure=()=>value(shape),costOf=async()=>(await value(cost)).cost
 assert.equal(await costOf(),1.5)
 assert(Math.abs((await measure()).area-Math.sqrt(3)/4)<1e-12)
 await shot('01-independent-measure-and-cost-in-course')
 const d=q('.node[data-id="b1s1-sw"] input[data-atg="domain"]').first()
 await d.fill('4');await d.press('Tab')
 await p.waitForFunction(()=>window.mathboard.state().nodes.find(n=>n.id==='b1s1-plot').value.cost===3)
 await click('#atg-nav [data-action="line"]')
 assert.equal(await costOf(),2)
 assert.equal((await measure()).area,0)
 await shot('02-four-levels-collinear')
 await click('#atg-nav [data-note="teach-guide-1"]')
 const teach=q('.node[data-id="teach-guide-1"]');await teach.waitFor()
 await shot('03-editable-native-course-sheet')
 await teach.locator('.note-text').click()
 await p.waitForFunction(()=>window.mathboard.read().selection.includes('teach-guide-1'))
 await p.keyboard.press('Delete')
 await p.waitForFunction(()=>!window.mathboard.read().nodes.some(n=>n.id==='teach-guide-1'))
 assert.equal(await costOf(),2)
 await awaitSave()
 await p.reload();await p.waitForFunction(()=>window.mathboard?.read?.().study?.key==='ATG-B1')
 assert.equal(await costOf(),2)
 assert.equal(await teach.count(),0)
 checks.push({what:'Four levels; collinear cost 2 and area 0; physical teaching-sheet deletion retained across committed reload',doc:'course-ATG-B1',measure:await measure(),cost:await costOf()})
 await open('ATG-B4')
 const state=()=>value('b4s1-proof'), before=await state()
 const law=q('.node[data-id="b4s1-growth"] select[data-atg="m"]').first()
 const banner=q('.node[data-id="b4s1-proof"] [data-applicability]')
 assert.equal(await banner.getAttribute('data-applicability'),'satisfied')
 assert.match(await banner.innerText(),/通过|满足/)
 await shot('04-subexponential')
 await law.selectOption('2^n')
 await p.waitForFunction(()=>window.mathboard.state().nodes.find(n=>n.id==='b4s1-proof').value.applicabilityMap.max==='violated')
 const after=await state()
 assert.equal(after.applicabilityMap.terms,'violated')
 assert.equal(await banner.getAttribute('data-applicability'),'violated')
 assert.match(await banner.innerText(),/不适用|条件违反/)
 assert.match(await banner.innerText(),/路径未断/)
 assert.equal(after.applicabilityMap.spectrum,before.applicabilityMap.spectrum)
 assert.deepEqual(after.gaps,before.gaps)
 assert.equal((await value('b4s1-growth')).current.per,1)
 await shot('05-exponential-rejects-maximum-route')
 await p.keyboard.press('Escape');await p.locator('body').press('Control+z')
 await p.waitForFunction(()=>window.mathboard.state().nodes.find(n=>n.id==='b4s1-proof').value.applicabilityMap.max==='satisfied')
 checks.push({what:'T7 live law changes proof applicability and preserves structure and independent spectrum; undo restored',doc:'course-ATG-B4',before:before.applicabilityMap,after:after.applicabilityMap})
 assert.equal(errors.length,0,JSON.stringify(errors))
 await writeFile(join(dir,'native-course-browser.json'),JSON.stringify({browser:browser.version(),viewport:size,checks,errors},null,2))
}catch(err){await p?.screenshot({path:join(dir,'failure.png')}).catch(()=>{});throw err}
finally{await browser?.close();app.kill()}
