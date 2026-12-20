// Real browser/loopback and trusted MCP. Only reads the documented state API;
// changes move through UI controls and uploaded synthetic/legacy JSON copies.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../',import.meta.url))
const out=resolve(process.env.MB_RC_EVIDENCE||join(cwd,'..','evidence','architecture-rc-browser'))
await mkdir(out,{recursive:true})
const env={...process.env,MATHBOARD_PROFILE:'arch-rc-v03-v04-'+process.pid,PORT:'0',MB_DISABLE_AI:'0',MB_MANAGED:'0'}
const launch=name=>spawn(process.execPath,[name],{env,cwd,stdio:['pipe','pipe','pipe']})
const processes=[],start=name=>{const p=launch(name);processes.push(p);return p}
const log=[],requests=[],errors=[],responses=[]
let browser,server,page
const record=async (name,detail,shot=true)=>{
  log.push({name,detail});console.log('PASS',name,JSON.stringify(detail))
  if(shot)await page.screenshot({path:join(out,name+'.png')})
}
const near=(a,b,t=1e-9)=>assert.ok(Math.abs(a-b)<=t,a+' != '+b)
const files=Object.fromEntries(['01A','01B','01C'].map(name=>[name,process.env.MB_ARCH_INPUT?
  join(process.env.MB_ARCH_INPUT,name==='01C'?'baseline/board/01':'samples',name+'.json'):
  join(cwd,'public','courses',name+'.json')]))
let sequence=0,nextResponse=null
const remote=async (method,params={})=>{
  const id=++sequence
  mcp.stdin.write(JSON.stringify({id,jsonrpc:'2.0',method,params})+'\n')
  const row=await nextResponse.next()
  assert.ok(!row.done,'MCP 未回包')
  const r=JSON.parse(row.value);assert.equal(r.id,id);assert.ok(!r.error,JSON.stringify(r));return r.result
}
let mcp
try{
  server=start('server.mjs')
  const first=await once(createInterface({input:server.stdout}),'line')
  const url=first[0].match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
  assert.ok(url,first[0]);console.log(url)
  browser=await chromium.launch({headless:true,
    ...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:process.platform==='win32'?{channel:'msedge'}:{}),
    args:['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']})
  page=await browser.newPage({viewport:{width:1600,height:960},locale:'zh-CN'})
  page.setDefaultTimeout(15000)
  page.on('request',r=>requests.push({method:r.method(),path:new URL(r.url()).pathname}))
  page.on('response',r=>{if(r.status()>=400)responses.push({status:r.status(),url:r.url()})})
  page.on('pageerror',e=>errors.push(e.stack||e.message))
  const $=s=>page.locator(s).first()
  const node=id=>$('.node[data-id="'+id+'"]')
  const state=()=>page.evaluate(()=>window.mathboard.state())
  const raw=()=>page.evaluate(()=>window.mathboard.read())
  const entry=async id=>(await state()).nodes.find(n=>n.id===id)
  const wait=async(fn,arg)=>page.waitForFunction(fn,arg)
  const saved=async()=>await $('[data-state=ok]#status').waitFor()
  const importBoard=async name=>{
    const before=(await raw()).docId
    await $('#jsonFile').setInputFiles(files[name]);
    await wait(id=>window.mathboard.read().docId!==id,before)
    await saved()
    return (await raw()).docId
  }
  const choose=async id=>await $('[data-layer="'+id+'"] .body').click()
  const set=async(key,x)=>{const f=$('[data-prop="'+key+'"]');await f.fill(String(x));await f.press('Tab')}
  const add=async(type,label,x,y,value)=>{
    const count=(await raw()).nodes.filter(n=>n.type===type).length
    await $('#moreTools').click();await $('#toolSearch').fill(label);
    await $('#pop [data-create-id="'+type+'"]').click()
    const box=await $('#board').boundingBox()
    await page.mouse.click(box.x+x,box.y+y)
    if(value!==undefined){
      await $('#computeSource').fill(String(value));await $('#accept').click()
    }
    await wait(({type,count})=>window.mathboard.read().nodes.filter(n=>n.type===type).length===count+1,{type,count})
    const items=(await state()).nodes.filter(n=>n.type===type)
    return items.at(-1).id
  }
  const display=async name=>{
    const doc=(await raw()).docId
    await writeFile(join(out,name+'.json'),JSON.stringify({doc,raw:await raw(),state:await state()},null,2))
  }
  await page.goto(url);await wait(()=>!!window.mathboard?.state?.().docId)
  if(await $('#blank').isVisible())await $('#blank').click()
  assert.equal((await raw()).nodes.length,0)
  const cold=requests.filter(r=>r.path.endsWith('.js')||r.path.startsWith('/science'))
  assert.equal(cold.some(r=>/\/(?:optional-rc|rc-tool|atg-math|atg-proof|math-compute|math-ui-adapter|double-tool|formula-adapter|formula-render|math)\.js$|^\/science\/(?:run|compute)$/.test(r.path)),false,JSON.stringify(cold))
  assert.deepEqual(await page.evaluate(()=>window.mathboard.toolLoads()),{})
  await record('v03-cold-requests',{requests:cold,initializations:{}},false)
  const p=await add('scalar','标量',175,165,3)
  assert.equal((await entry(p)).value,3)
  const two=await add('double','加倍',535,165);
  await choose(two)
  await $('[data-bind-port="value"]').selectOption(p+'.value')
  await wait(id=>window.mathboard.state().nodes.find(n=>n.id===id)?.value===6,two)
  assert.equal(await node(two).locator('[data-raw-value]').textContent(),'6')
  for(const f of ['/double-tool.js','/double-ui.js'])assert.equal(requests.filter(r=>r.path===f).length,1);
  const initCounts=await page.evaluate(()=>window.mathboard.toolLoads());assert.equal(initCounts['test-double'],1)
  await display('v03-before-copy')
  await record('v03-double-on-board',{from:p+'.value',to:two+'.value',result:6,initCounts})
  await choose(two);await page.keyboard.press('Control+d')
  await wait(()=>window.mathboard.read().nodes.filter(n=>n.type==='double').length===2)
  const another=await add('double','加倍',760,390)
  assert.notEqual(another,two)
  assert.equal((await page.evaluate(()=>window.mathboard.toolLoads()))['test-double'],1)
  for(const f of ['/double-tool.js','/double-ui.js'])assert.equal(requests.filter(r=>r.path===f).length,1)
  await saved();await page.reload();await wait(()=>window.mathboard?.state?.().nodes.filter(n=>n.type==='double').length===3)
  assert.equal((await entry(two)).value,6)
  const requestedBeforeReload=requests.findIndex((r,i)=>i>0&&r.path==='/'&&r.method==='GET')
  assert.equal(requests.slice(0,requestedBeforeReload<0?undefined:requestedBeforeReload).filter(r=>r.path==='/double-tool.js').length,1)
  mcp=start('mcp.mjs');nextResponse=createInterface({input:mcp.stdout})[Symbol.asyncIterator]()
  const init=await remote('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'V03-isolated',version:'1'}})
  mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n')
  assert.ok(init.capabilities.tools)
  if(!await $('#aiStatus').isVisible())await $('#aiToggle').click()
  if(await $('#aiStatus').getAttribute('data-status')!=='connected'&&await $('#aiConnect').isVisible()&&await $('#aiConnect').isEnabled())await $('#aiConnect').click()
  await $('#aiStatus[data-status="connected"]').waitFor()
  const receipt=await remote('tools/call',{name:'get_state',arguments:{ids:[two]}})
  assert.ok(!receipt.isError,JSON.stringify(receipt))
  const shared=JSON.parse(receipt.content[0].text),known=shared.nodes.find(n=>n.id===two)
  assert.equal(known.value,6)
  await writeFile(join(out,'v03-authorized-receipt.json'),JSON.stringify(shared,null,2))
  await record('v03-copy-reopen-authorized',{copies:(await state()).nodes.filter(n=>n.type==='double').length,sharedValue:known.value})
  if(await $('#propsTab').isVisible())await $('#propsTab').click()
  const aid=await importBoard('01A')
  await node('experiment').locator('.mb-rc').waitFor()
  assert.deepEqual((await entry('experiment')).value,[1,0])
  assert.equal(requests.filter(r=>r.path==='/rc-tool.js').length,1)
  assert.equal(requests.filter(r=>r.path==='/optional-rc.js').length,1)
  await choose('experiment')
  const target=Math.log(3)/2
  await set('time',target)
  let a=await entry('experiment')
  near(a.time,target,1e-12);near(a.value[0],.3849001794597505);near(a.value[1],.19245008972987526)
  assert.equal(await node(a.id).locator('[data-read="b"]').textContent(),'0.19245')
  const exactBefore=a.value
  await set('speed',4);assert.deepEqual((await entry(a.id)).value,exactBefore)
  await $('#fit').click()
  await display('v04-01a-peak')
  await record('v04-01a-peak',{time:target,precision:exactBefore})
  const toggle=node(a.id).locator('[data-rc="play"]')
  await toggle.click()
  await wait(id=>window.mathboard.state().playing?.includes(id),a.id)
  await toggle.click()
  await wait(()=>window.mathboard.state().playing?.length===0)
  const stopped=(await entry(a.id)).time
  await page.waitForTimeout(180);assert.equal((await entry(a.id)).time,stopped)
  await choose(a.id);await page.keyboard.press('Control+d')
  const dup=(await state()).nodes.filter(n=>n.type==='rc').at(-1)
  assert.notEqual(dup.id,a.id);assert.deepEqual(dup.value,(await entry(a.id)).value)
  await saved();await page.reload();await wait(id=>window.mathboard?.state?.().docId===id,aid)
  assert.equal((await entry(a.id)).time,stopped);assert.equal((await state()).playing.length,0)
  await page.waitForTimeout(150);assert.equal((await entry(a.id)).time,stopped)
  await $('#fit').click();await node(dup.id).locator('[data-rc="play"]').click();
  await wait(()=>window.mathboard.state().playing?.length===1)
  const bid=await importBoard('01B')
  assert.equal((await state()).playing.length,0)
  assert.ok((await entry('plot')).vectorId)
  await display('v04-01b-linked')
  await record('v04-01b-linked',{docId:bid,plot:(await entry('plot')).value})
  await importBoard('01C')
  await choose('experiment')
  assert.deepEqual((await entry('experiment')).value,[1,0])
  assert.equal((await entry('plot')).vectorId,'experiment')
  await set('time',target)
  a=await entry('experiment')
  near(a.value[0],.3849001794597505);near(a.value[1],.19245008972987526)
  assert.deepEqual((await entry('plot')).inputVector,a.value)
  await $('#fit').click()
  await display('v04-01c-experiment')
  await record('v04-01c-linked',{source:a.value,plot:(await entry('plot')).value})
  assert.deepEqual(errors,[])
}catch(error){
  console.error(error.stack)
  if(page)await page.screenshot({path:join(out,'failure.png')}).catch(()=>{})
  process.exitCode=1
}finally{
  await writeFile(join(out,'trace.json'),JSON.stringify({browser:browser?.version(),node:process.version,fixtures:files,log,requests,responses,errors},null,2))
  await browser?.close()
  for(const p of processes)p.kill()
}
