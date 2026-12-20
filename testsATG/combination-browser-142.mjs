import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {sandbox} from './ready142.mjs'
const out=process.argv[2]||join(import.meta.dirname,'..','evidence142','combinations')
await mkdir(out,{recursive:true})
const {browser,url,close}=await sandbox()
const report={browser:browser.version(),checks:{},errors:[]}
try{
 const page=await browser.newPage({viewport:{width:1366,height:768}})
 page.on('pageerror',e=>report.errors.push(e.message))
 await page.goto(url);await page.waitForFunction(()=>!!window.mathboard?.read)
 const read=()=>page.evaluate(()=>mathboard.read())
 const state=()=>page.evaluate(()=>mathboard.state())
 const named=(name)=>state().then(s=>s.nodes.find(n=>n.name===name))
 const equal=(v,w)=>assert.ok(Math.abs(v-w)<1e-10,`${v} != ${w}`)
 const menu=async name=>{
  await page.locator('#experimentsBtn').click()
  await page.locator('[data-exp-tab="数学与张量组合"]').click()
  await page.locator('[data-combination="'+name+'"]').click()
 }
 await menu('geometry')
 await page.waitForFunction(()=>window.mathboard.read().nodes.length===9)
 equal((await named('全点集边界')).value.area,2)
 equal((await named('A 组成本')).value,6)
 equal((await named('B 组成本')).value,2)
 equal((await named('合计')).value,8)
 assert.equal((await read()).edges.length,9)
 await page.screenshot({path:join(out,'00-template.png')})
 if(await page.locator('#right').isHidden())await page.locator('#rightToggle').click()
 // R3 inserts ordinary independent nodes; no extra ungroup step is needed.
 assert.ok((await read()).nodes.every(n=>!n.group))
 const originalGeometry=await read()
 await page.locator('#undo').click()
 assert.equal((await read()).nodes.length,0);assert.equal((await read()).edges.length,0)
 await page.locator('#redo').click()
 assert.deepEqual((await read()).nodes,originalGeometry.nodes);assert.deepEqual((await read()).edges,originalGeometry.edges)

 const sub=(await named('A 组几何')).id
 const source=(await named('点集')).id
 const e=(await read()).edges.find(e=>e.to===sub+'.points')
 const coords=await page.locator('.edge[data-id="'+e.id+'"] .hit').evaluate(p=>{
   const m=p.getScreenCTM(),total=p.getTotalLength()
   for(const t of [.5,.35,.65,.2,.8]){
    const v=p.getPointAtLength(total*t).matrixTransform(m)
    if(document.elementFromPoint(v.x,v.y)?.closest('.edge')===p.parentNode)return [v.x,v.y]
   }
   return null
 })
 assert.ok(coords,'could not hit painted wire')
 await page.mouse.click(...coords)
 await page.locator('#freezeLink').click()
 await page.waitForFunction(id=>!!mathboard.read().nodes.find(n=>n.id===id)?.inputSnapshots?.points,sub)
 const frozen=(await read()).nodes.find(n=>n.id===sub)
 assert.equal(frozen.inputSnapshots.points.from,source+'.points')
 assert.equal(frozen.config.points.length,4)
 assert.ok(!(await read()).edges.some(e=>e.to===sub+'.points'))
 equal((await named('合计')).value,8)
 await page.locator('#inspector select[data-bind-port="points"]').selectOption(source+'.points')
 assert.ok((await read()).edges.some(e=>e.from===source+'.points'&&e.to===sub+'.points'))
 equal((await named('合计')).value,8)
 assert.equal((await read()).nodes.find(n=>n.id===sub).inputSnapshots,undefined)
 report.checks.geometry={fullArea:2,deltaA:3,deltaB:2,total:8,independentByDefault:true,atomicUndoRedo:true,frozenAndRewired:true,sourcesPreserved:true}
 await page.locator('#docs').click();await page.locator('#new').click()
 await page.waitForFunction(()=>mathboard.read().nodes.length===0)
 await menu('bounds')
 await page.waitForFunction(()=>mathboard.read().nodes.length===5)
 const plain=(await named('分解及残差')).value
 const planar=(await named('独立平面规则')).value
 const rank=(await named('独立切分秩规则')).value
 assert.equal(plain.Z[0][0],'-1021/4')
 assert.equal(planar.rules.planar.state,'satisfied')
 assert.equal(rank.rules.rank.state,'satisfied')
 assert.equal(rank.rules.planar.enabled,false)
 assert.equal(planar.rules.rank.enabled,false)
 await page.screenshot({path:join(out,'01-distinct-bounds.png')})
 report.checks.bounds={decomposition:plain.Z,planar:planar.rules.planar,rank:rank.rules.rank,edges:(await read()).edges.length}
 assert.deepEqual(report.errors,[])
}finally{await writeFile(join(out,'results.json'),JSON.stringify(report,null,2));await close()}
console.log('Inserted as independent native cards, detached to local input with provenance, rewired and verified independent estimate branches.')
