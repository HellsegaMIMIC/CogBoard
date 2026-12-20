import {clickBoard,createExpression} from './board-menu-test.mjs'
// Chromium acceptance runner. Only normal visible controls mutate the documents.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
const root=resolve(import.meta.dirname,'..')
const app=join(root,'app')
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const temp=await mkdtemp(join(tmpdir(),'mb-atg-ui-'))
const out=resolve(process.argv[2]||join(root,'evidenceATG','courses-blackboards',process.env.ATG_PREVIEW?'1920':'1366'))
await mkdir(out,{recursive:true})
const log={timestamp:new Date().toISOString(),node:process.version,platform:process.platform,mode:'Chromium GUI via Playwright; diagnostic snapshots read only; isolated user profile, ephemeral loopback, no model',checks:[],errors:[],outsideRequests:[],screens:[]}
const child=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'atg-tests-'+randomUUID(),TMPDIR:temp,TEMP:temp,TMP:temp},stdio:['ignore','pipe','inherit']})
const url=await new Promise((ok,no)=>{
 const timer=setTimeout(()=>no(Error('Loopback server timed out')),12000)
 child.once('error',no)
 child.once('exit',code=>{clearTimeout(timer);no(Error('Loopback server exited '+code))})
 createInterface({input:child.stdout}).on('line',line=>{const match=line.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);ok(match[0])}})
})
let context,page
const pkg=JSON.parse(await readFile(join(app,'package.json'),'utf8'))
log.appVersion=pkg.version
const visible=s=>page.locator(s).first()
const click=s=>clickBoard(page,s)
const read=()=>page.evaluate(()=>window.mathboard.read())
const state=()=>page.evaluate(()=>window.mathboard.state())
const waitReady=()=>page.waitForFunction(()=>Boolean(window.mathboard?.read()?.docId))
const waitSaved=()=>page.locator('#status[data-state=ok]').waitFor({timeout:10000})
const tool=(id,n=0)=>page.locator('.node[data-type="atg"][data-atg="'+id+'"]').nth(n)
const card=(id,sel,n=0)=>tool(id,n).locator(sel).first()
const cardStudy=s=>page.locator('#atg-study '+s).first()
const val=async(id,n=0)=>(await state()).nodes.filter(x=>x.type==='atg'&&x.tool===id)[n]?.value
const only=process.env.ATG_TESTS?new RegExp(process.env.ATG_TESTS):null
const ask=async(label,fn)=>{
 if(only&&!only.test(label))return
 try {const result=await fn();log.checks.push({label,pass:true,result});console.log('PASS',label)}
 catch(e){log.checks.push({label,pass:false,error:e.message});console.error('FAIL',label,e.message);await capture('failure-'+log.checks.length).catch(()=>{})}
}
async function capture(name){
 await page.mouse.move(8,8)
 const file=name+'.png'
 const data=await page.screenshot({path:join(out,file),animations:'disabled'})
 log.screens.push({name:file,sha256:createHash('sha256').update(data).digest('hex'),width:data.readUInt32BE(16),height:data.readUInt32BE(20)})
}
async function open(width=1366,height=768){
 context=await chromium.launchPersistentContext(join(temp,'profile'),{...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),viewport:{width,height},args:['--disable-background-networking','--no-sandbox']})
 await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===new URL(url).origin||u.protocol==='blob:')return r.continue();log.outsideRequests.push(u.origin);return r.abort()})
 page=context.pages()[0]||await context.newPage()
 page.setDefaultTimeout(5500)
 page.on('pageerror',e=>log.errors.push(e.message))
 page.on('dialog',d=>log.errors.push('unexpected modal: '+d.message())&&d.dismiss())
 await page.goto(url)
 await waitReady()
 log.browser=await page.evaluate(()=>navigator.userAgent)

}
async function course(id){
 if((await read()).docId.endsWith(id))return
 const choices=page.locator('#world [data-go="'+id+'"]:visible')
 let nav=choices.first()
 for(let j=0;j<await choices.count();j++){
  if(await onBoard(choices.nth(j))){nav=choices.nth(j);break}
 }
 if(await nav.count())await nav.click()
 else {
  const home=id.startsWith('LAB-')?'LAB-T1':'ATG-00'
  if(!(await read()).docId.endsWith(home)){
   const item=page.locator('[data-atg-course="'+home+'"]').first()
   if(!await item.isVisible())await click('#courses')
   await item.waitFor({state:'attached'})
   if(!await item.isVisible()&&await page.locator('#legacyAtg summary').isVisible())await click('#legacyAtg summary')
   await item.click()
   await page.waitForFunction(key=>window.mathboard.read().docId.endsWith(key),home)
  }
  if(id!==home)await nav.click()
 }
 await page.waitForFunction(id=>window.mathboard.read().docId.endsWith(id),id)
}
async function textInput(l,v){
 await l.fill(String(v))
 await l.press('Enter')
}
const at=(t,a,n=0)=>card('T'+t,'[data-atg="'+a+'"]',n)
const change=async (t,k,v,n=0)=>textInput(at(t,k,n),v)
const check=(a,b)=>assert.deepEqual(a,b)
const guide='#world #atg-study[data-study-card="guide"]'
const onBoard=async el=>{
 const a=await el.boundingBox({timeout:400}).catch(()=>null),b=await box('#board')
 if(!a||!b)return false
 const x=a.x+a.width/2,y=a.y+a.height/2
 return x>=b.x&&x<=b.x+b.width&&y>=b.y&&y<=b.y+b.height
}
const findGuide=async()=>{
 if(await onBoard(page.locator(grip)))return
 await click('#atg-nav [data-action=toggle]')
 await page.locator(guide).waitFor()
}
const experiment=async()=>{
 const e=page.locator('#atg-nav [data-action=experiment]')
 if(await e.isVisible())await e.click()
 else await click(guide+' [data-action=experiment]')
}
const box=async(s)=>page.locator(s).first().boundingBox()
const grip=guide+' [data-course-grip]'
const ensurePosition=async s=>{
 const a=await box(s),b=await box('#board')
 assert.ok(a&&b&&a.x+a.width/2>=b.x&&a.x+a.width/2<=b.x+b.width&&a.y+a.height/2>=b.y&&a.y+a.height/2<=b.y+b.height,'Outside board: '+s+' '+JSON.stringify({a,b}))
}
const trial=async (id,label,act)=>ask('L'+id+' · '+label,async()=>{
 await course('ATG-'+id)
 check((await read()).study.key,'ATG-'+id)
 await findGuide()
 const left=page.locator(guide)
 assert.ok(!(await left.locator('.st-teacher').count()))
 await click('#atg-study .st-steps [data-step="1"]')
 await experiment()
 const evidence=await act()
 await capture('L'+id)
 await findGuide()
 for(const step of [2,3]){
  await click('#atg-study .st-steps [data-step="'+step+'"]')
  check((await read()).study.step,step)
 }
 await click('#atg-study [data-action="teacher"]')
 assert.ok((await left.locator('.st-teacher').textContent()).length>20)
 await click('#atg-study [data-action="teacher"]')
 await click(guide+' [data-go="ATG-00"]')
 await page.waitForFunction(()=>window.mathboard.read().docId.endsWith('ATG-00'))
 return evidence
})
try{
 await ask('种子核对 · 22 张原生白板、迁移、非 ATG 复用数值（Node）',async()=>{
  const appModule=rel=>import(pathToFileURL(join(app,'public',rel)).href)
  const {lessons,glossary}=await appModule('courses/atg/lessons.js')
  const {labs}=await appModule('courses/atg/labs.js')
  const {validate}=await appModule('core.js')
  const {migrateScene}=await appModule('migration.js')
  const {evaluateScene}=await appModule('compute.js')
  const seeds=[]
  for(const name of [...lessons.map((_,i)=>'ATG-'+String(i).padStart(2,'0')),...Object.keys(labs).map(k=>'LAB-'+k)]){
   const raw=await readFile(join(app,'public','courses','atg',name+'.json'),'utf8')
   const s=validate(JSON.parse(raw)), migrated=migrateScene(JSON.parse(raw)).scene
   check(s.docId,'course-'+name);check(s.study.key,name)
   check(migrated.study,s.study);check(migrated.edges,s.edges)
   const r=evaluateScene(migrated)
   assert.ok(!r.error);check(Object.keys(r.errors),[])
   if(name.startsWith('LAB')){
    const v=r.atg.reuse
    assert.ok(v&&r.atg.lab)
    check(s.nodes.find(n=>n.id==='reuse').tool,name.slice(4))
    switch(name.slice(4)){
     case 'T1':check(v.focus,[1,2,3]);check(v.value,123);break
     case 'T2':check(v.allowed,['000','001','110','111']);break
     case 'T3':check(v.matrix,[[2,3],[2,-3]]);break
     case 'T4':check(v.groups[0].delta,7);assert.ok(Math.abs(v.groups[1].delta-(2+Math.sqrt(5)))<1e-12);break
     case 'T5':check(v.tensor.values,[2,2]);break
     case 'T6':check(v.difference.valuation,3);break
     case 'T7':assert.ok(Math.abs(v.current.per-Math.log2(3))<1e-12);break
     case 'T8':check(v.provenance,false);check(v.lower,null);check(v.cells.map(c=>c.residual),['0','0','0','0']);break
     case 'T9':check(v.gaps,[]);assert.ok(v.nodes.some(n=>n.id==='inverse'));break
    }
   }else{
    const l=lessons[Number(name.slice(4))]
    assert.ok(l.setup&&l.prompt&&l.answer&&l.transfer&&l.derivation.length>=3)
    assert.ok(l.terms.every(t=>glossary[t]))
    assert.ok(l.prereq.every(p=>p>0&&p<Number(name.slice(4))))
    check(l.hints.length,3)
    assert.ok(labs[l.lab])
   }
   seeds.push({name,sha256:createHash('sha256').update(raw).digest('hex'),objects:Object.keys(r.atg),reuse:r.atg.reuse?.summary})
  }
  check(seeds.length,22)
  return seeds
 })
 await open(process.env.ATG_PREVIEW?1920:1366,process.env.ATG_PREVIEW?1080:768)
 await course('ATG-00')
 await ask('总板 · 画布上直接打开各章，非左边目录',async()=>{
  const targets=await page.locator('#world [data-go^="ATG-"]').evaluateAll(els=>[...new Set(els.map(e=>e.dataset.go))].sort())
  for(let i=1;i<=12;i++)assert.ok(targets.includes('ATG-'+String(i).padStart(2,'0')),'总板上未找到第 '+i+' 课')
  await capture('overview-canvas')
  await experiment()
  await ensurePosition('.node[data-id=sw]')
  await capture('overview-experiment')
  await click('#atg-experiment [data-go=ATG-00]')
  return {targets}
 })
 await trial('01','中端改为独立，撤销，再改末端',async()=>{
  const release=async i=>{await card('T2','[data-atg="unbind"][data-i="'+i+'"]').click();return(await val('T2')).allowed}
  const before=(await val('T2')).allowed
  const mid=await release(1);check(mid,['000','010','101','111'])
  await click('#undo');check((await val('T2')).allowed,before)
  const end=await release(2);check(end,['000','001','110','111'])
  return {before,mid,end}
 })
 await trial('02','切片 x=1、释放、四档',async()=>{
  const pin=()=>card('T1','[data-atg="pin"][data-i="0"]').click()
  await pin();await change(1,'sliceLayer',1);const slice=(await val('T1')).matrix;check(slice,[[0,0],[0,1]])
  await pin();const full=await val('T1');check(full.rank,2);check(full.matrix,[[1,0,0,0],[0,0,0,1]])
  await change(2,'domain',4)
  const four=await val('T1');check([four.count,four.nonzero],[64,4]);return{slice,rank:full.rank,full:full.matrix,four:four.summary}
 })
 await trial('03','配对积改成分块直和，追踪混合块',async()=>{
  await page.locator('.node[data-id="B"] .node-title').dblclick()
  await page.locator('#editor[open]').waitFor()
  await page.getByText('批量粘贴表格',{exact:true}).click()
  await page.locator('#computePaste').fill('1 0 0\n0 1 0\n0 0 1')
  await click('#computeApplyPaste')
  await click('#accept')
  await page.locator('#editor[open]').waitFor({state:'hidden'})
  const before=await val('T3')
  check(before.shape,[6,6])
  await card('T3','[data-atg=op][data-key=sum]').click()
  const after=await val('T3')
  check((await read()).nodes.find(n=>n.tool==='T3').config.op,'sum')
  check(after.shape,[5,5]);check(after.matrix[1][2],0);check(after.matrix[3][3],1)
  return {before:before.summary,after:after.summary,mixed:after.matrix[1][2]}
 })
 await trial('04','拆收缩腿，检查四个自由指标',async()=>{
  const before=await val('T3')
  check(before.matrix,[[2,1],[4,3]])
  await at(3,'unwire').click();const after=await val('T3')
  check(after.shape,[2,2,2,2])
  return {before:before.matrix,terms:before.terms,after:after.shape}
 })
 await trial('05','只改档数到四；再压平；改回等边',async()=>{
  const get=async()=>[(await val('T1')).nonzero,(await val('T4')).cost]
  await change(2,'domain',4);const four=await get();check(four,[4,3])
  await click('#atg-nav [data-action="line"]');const flat=await get();check(flat,[4,2])
  await click('#atg-nav [data-action="triangle"]');const restored=await get();check(restored,four)
  return {four,flat,restored}
 })
 await trial('06','交换改投影，读取连线后的秩',async()=>{
  const before=await val('T1');check(before.rank,2);check(before.nonzero,2)
  await at(5,'project').click();const after=await val('T1');check([after.rank,after.nonzero],[1,1])
  return {before:before.matrix,after:after.matrix,beforeRank:before.rank,afterRank:after.rank}
 })
 await trial('07','两组增长改到 n=1024',async()=>{
  const get=async()=>[(await val('T7')).current.per,(await val('T7',1)).current.per]
  const before=await get();check(before,[.5,1])
  await change(7,'n',1024);await change(7,'n',1024,1)
  const after=await get();check(after,[20/1024,1]);return{before,after}
 })
 await trial('08','8/3 在 p=2 与 p=3 的两种读数',async()=>{
  await change(6,'a','8/3');const a=(await val('T6')).a
  await change(6,'p',3);const b=(await val('T6')).a
  check([a.valuation,a.member,b.valuation],[3,false,-1]);return{p2:a,p3:b}
 })
 await trial('09','两种误差分别越界',async()=>{
  const before=await val('T8');assert.ok(before.ok);check(before.Z[0][0],'-1021/4')
  await change(6,'a',255);const div=await val('T8');check(div.ok,false);check(div.Z[0][0],'-1017/4')
  await click('#undo')
  await textInput(card('T8','[data-atg=errorCell][data-key=L][data-i="0"]'),'1/2')
  const norm=await val('T8');check(norm.gate,false);check(norm.Z[0][0],'-511/2')
  return {before:before.Z,div:div.Z,divIssues:div.issues,norm:norm.Z,t:norm.t}
 })
 await trial('10','把 m 改成指数增长，移除项数假设',async()=>{
  await at(7,'m').selectOption('2^n');const a=await val('T7');check(a.current.per,1)
  await card('T9','[data-atg=toggle][data-key=terms]').click();const g=await val('T9')
  assert.ok(g.gaps.includes('max')&&!g.gaps.includes('spectrum'))
  return {per:a.current.per,gaps:g.gaps}
 })
 await trial('11','切分秩、整除假设与平面估计',async()=>{
  const rank=(await val('T1')).rank,bound=(await val('T8')).rankBound
  check([rank,bound],[2,2])
  await card('T9','[data-atg=toggle][data-key=div]').click()
  const gaps=(await val('T9')).gaps;assert.ok(gaps.includes('rank')&&!gaps.includes('planar'))
  return {rank,bound,gaps}
 })
 await trial('12','迹与转移前提分开检查',async()=>{
  const before=(await val('T6')).trace;check(before.sum,'2')
  await change(6,'a','1/3');await change(6,'b','0')
  const after=(await val('T6')).trace;check([after.sum,after.integral],['2/3',false])
  await card('T9','[data-atg=toggle][data-key=certificate]').click()
  const gaps=(await val('T9')).gaps;assert.ok(gaps.includes('transfer'))
  return {before,after,gaps}
 })
 await ask('导读 · 页锚与关闭回位',async()=>{
  await click('#atg-nav [data-action=source]')
  const links=page.locator('#world .st-source-panel a[href*="paper.pdf#page="]')
  await links.first().waitFor();const count=await links.count();assert.ok(count>10)
  await click('#world .st-source-panel summary')
  assert.ok((await page.locator('#world .st-paper-notes').textContent()).length>3000)
  await capture('paper-inside-world')
  await click('#world .st-source-panel [data-action=close-source]')
  await page.locator('.st-source-panel').waitFor({state:'detached'})
  return {count}
 })
 await ask('课签 · 拖移、缩放、答题和原位切换',async()=>{
  await course('ATG-01')
  await findGuide()
  await ensurePosition(grip)
  await click(guide+' [data-step="0"]')
  const first='我认为 010 不行，因为三端同源。'
  await cardStudy('[data-answer=initial]').fill(first)
  await cardStudy('[data-answer=initial]').blur()
  await cardStudy('[data-action=hint]').click()
  const a=await box(grip)
  const x=a.x+a.width*.25, y=a.y+a.height/2
  await page.mouse.move(x,y)
  await page.mouse.down();await page.mouse.move(x+62,y+29,{steps:10});await page.mouse.up()
  const b=await box(grip)
  assert.ok(b.x-a.x>40&&b.y-a.y>15,'未观察到课签移动: '+JSON.stringify({a,b}))
  const z0=(await read()).viewport.zoom
  await click('#minus')
  const c=await box(grip),z1=(await read()).viewport.zoom
  assert.ok(z1<z0)
  assert.ok(Math.abs(c.width/b.width-z1/z0)<.02,'缩放不匹配')
  await capture('guide-after-drag-and-zoom')
  await experiment()
  await ensurePosition('.node[data-id=sw]')
  await waitSaved()
  const st=(await read()).study
  check(st.initial,first);assert.ok(st.hints>=1)
  await course('ATG-00');await course('ATG-01');await findGuide()
  check(await cardStudy('[data-answer=initial]').inputValue(),first)
  return {before:a,after:b,zoomed:c,z0,z1,hints:st.hints}
 })
 await ask('9 个实验室 · 课签、另题实例以及下一次独立打开',async()=>{
  await course('ATG-00')
  const details=[]
  for(let i=1;i<=9;i++){
   const tool='T'+i
   await course('LAB-'+tool)
   const s=await read()
   const min=await val(tool),other=await val(tool,1)
   assert.ok(min.summary&&other.summary)
   assert.ok(s.nodes.some(n=>n.id==='reuse'&&n.tool===tool))
   await findGuide()
   const name=await page.locator(guide+' h2').textContent()
   assert.ok(name)
   if(i===1||i===9)await capture('LAB-'+tool)
   details.push({name,tool,example:other.summary})
   await click(guide+' [data-go=ATG-00]')
   await page.waitForFunction(()=>window.mathboard.read().docId.endsWith('ATG-00'))
  }
  return details
 })
 await ask('量词实验 · 反例、坏表拒绝、独立快照与跨场景复用',async()=>{
  await course('ATG-10')
  await findGuide()
  await click('#atg-study [data-action=witness]')
  const yes=()=>page.locator('#atg-witness .yes').count()
  const matrix=page.locator('#atg-witness [data-matrix]')
  check(await yes(),1)
  await capture('witness-1')
  await matrix.fill('5 2\n1')
  assert.ok(await page.locator('#atg-witness [data-save]').isDisabled())
  await matrix.fill('5 2\n4 7')
  check(await yes(),2);await capture('witness-2')
  await click('#atg-witness [data-save]')
  const a=await read();check(a.selection.length,2)
  await click('#atgTools');await click('[data-atg-quantifier]')
  check(await matrix.inputValue(),'5 2\n4 7')
  await page.locator('#atg-witness [data-cutoff]').fill('2')
  check(await yes(),3);await click('#atg-witness [data-close]')
  check((await read()).nodes,a.nodes)
  await click('#new')
  await page.waitForFunction(()=>!window.mathboard.read().nodes.length)
  await click('#atgTools');await click('[data-atg-quantifier]')
  await matrix.fill('2 3 4\n9 5 3')
  await click('#atg-witness [data-save]')
  const b=await read();check(b.nodes.length,2);check(b.nodes[0].rows,[[2,3,4],[9,5,3]])
  return {first:[true,false,false],second:[true,true,false],third:[true,true,true],newSheet:b.nodes}
 })
 const chalkTrial=async(i,title,f)=>ask('板书 B'+i+' · '+title,async()=>{
  await click('#courses')
  await click('[data-atg-course=ATG-B'+i+']')
  await page.waitForFunction(k=>window.mathboard.read().study?.key===k,'ATG-B'+i)
  const docId=(await read()).docId
  const v=async id=>(await state()).nodes.find(n=>n.id==='b'+i+'s'+id)?.value
  const el=(id,selector)=>page.locator('.node[data-id="b'+i+'s'+id+'"] '+selector).first()
  const jump=async (from,to)=>{
   const bar='[data-study-card="'+(from===1?'nav':'section-'+from)+'"]'
   await click(bar+' [data-part="'+to+'"]')
   check((await read()).docId,docId)
   await ensurePosition('.node[data-id="b'+i+'s'+to+'-heading"]')
  }
  const steps=[]
  const shot=async part=>{
   const key='B'+i+'-'+part
   await capture(key)
   const box=await page.locator('.node[data-id="b'+i+'s'+part+'-formula"]').first().boundingBox()
   assert.ok(box?.width>0&&box?.height>0)
   steps.push({part,shot:key+'.png',viewport:(await read()).viewport})
  }
  const checks=await f({jump,v,el,shot})
  await click('[data-study-card="section-3"] [data-action=review]')
  await ensurePosition(grip)
  assert.ok((await cardStudy('[data-answer=transfer]').count())>0)
  assert.ok(!(await cardStudy('.st-teacher').count()))
  await cardStudy('[data-action=teacher]').click()
  assert.ok((await cardStudy('.st-teacher').textContent()).length>25)
  await cardStudy('[data-action=teacher]').click()
  return {docId,steps,checks}
 })
 await chalkTrial(1,'一次解绑贯通三个读数；独立矩阵不被改写',async({jump,v,el,shot})=>{
  const read010=async()=>[(await v('1-sw')).value,(await v('1-table')).value,(await v('2-table')).matrix[1][0],(await v('2-full')).matrix[0][2]]
  const before=await read010();check(before,[0,0,0,0])
  await el('1-sw','[data-atg=unbind][data-i="1"]').click()
  const after=await read010();check(after,[1,1,1,1])
  await shot(1);await jump(1,2);await shot(2)
  await jump(2,3);check((await v('3-table')).shape,[6,6])
  await el('3-combine','[data-atg=op][data-key=sum]').click()
  check((await v('3-table')).shape,[5,5])
  check(await read010(),after)
  await shot(3)
  return {before,after,independentPair:[6,5]}
 })
 await chalkTrial(2,'收缩、改档、投影三次单变量改变',async({jump,v,el,shot})=>{
  const original=(await v('1-network')).matrix;check(original,[[2,1],[4,3]])
  await el('1-network','[data-atg=unwire]').click();check((await v('1-network')).shape,[2,2,2,2])
  await shot(1);await jump(1,2)
  await textInput(el('2-sw','[data-atg=domain]'),4)
  const cost=(await v('2-plot')).cost;check(cost,3)
  await shot(2);await jump(2,3)
  await el('3-map','[data-atg=project]').click();check((await v('3-table')).rank,1)
  check((await v('2-table')).nonzero,4)
  await shot(3);return {original,cost,rank:1}
 })
 await chalkTrial(3,'改变增长与赋值不串改独立 256 算例',async({jump,v,el,shot})=>{
  await textInput(el('1-growth','[data-atg=n]'),1024)
  check((await v('1-growth')).current.per,20/1024)
  await shot(1);await jump(1,2)
  await textInput(el('2-metric','[data-atg=a]'),'8/3')
  check((await v('2-metric')).a.valuation,3)
  await shot(2);await jump(2,3)
  const baseline=await v('3-error')
  assert.ok(baseline.ok);check([baseline.b,baseline.q],[2,8])
  await textInput(el('3-metric','[data-atg=a]'),255)
  const failed=await v('3-error');check(failed.lower,null)
  await shot(3)
  return {per:20/1024,valuation:3,t:baseline.t,problem:failed.issues}
 })
 await chalkTrial(4,'撤下求和项数、整除条件、再看非整数迹',async({jump,v,el,shot})=>{
  await el('1-proof','[data-atg=toggle][data-key=terms]').click()
  const first=(await v('1-proof')).gaps
  assert.ok(first.includes('max')&&!first.includes('spectrum'))
  await shot(1);await jump(1,2)
  check((await v('2-proof')).gaps,[])
  await el('2-proof','[data-atg=toggle][data-key=div]').click()
  const second=(await v('2-proof')).gaps
  assert.ok(second.includes('rank')&&!second.includes('planar'))
  await shot(2);await jump(2,3)
  await textInput(el('3-metric','[data-atg=a]'),'1/3')
  await textInput(el('3-metric','[data-atg=b]'),'0')
  const trace=(await v('3-metric')).trace
  check(trace.sum,'2/3');check((await v('3-proof')).gaps,[])
  await shot(3)
  return {first,second,trace}
 })
}finally{
 await context?.close();child.kill()
 await rm(temp,{recursive:true,force:true,maxRetries:2})
 await writeFile(join(out,'result.json'),JSON.stringify(log,null,2))
 if(log.errors.length||log.checks.some(c=>!c.pass))process.exitCode=1
}
