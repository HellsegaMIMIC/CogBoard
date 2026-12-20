import {defaultAtg} from '../app/public/atg-runtime.js';
// Same browser origin, two real builds, two tab writers, one clean profile.
// Supply the unpacked original app path as the first argument to test 1.3.1.
// Always use temporary profiles and the port chosen by the OS (never 4319).
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {createHash,randomUUID} from 'node:crypto'
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises'
import {tmpdir,platform,release} from 'node:os'
import {resolve,join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
const root=resolve(import.meta.dirname,'..')
const app=join(root,'app')
const candidateVersion=JSON.parse(await readFile(join(app,'package.json'),'utf8')).version
const baseline=process.argv[2]&&resolve(process.argv[2])
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const out=resolve(process.env.MB_ATG_ISOLATION_OUT||join(root,'evidenceATG','integration'))
await mkdir(out,{recursive:true})
const temp=await mkdtemp(join(tmpdir(),'mathboard-atg-'))
const env={...process.env,MB_MANAGED:'0',MATHBOARD_PROFILE:'atg-'+randomUUID(),TMP:temp,TEMP:temp,TMPDIR:temp}
const hash=data=>createHash('sha256').update(Buffer.isBuffer(data)?data:JSON.stringify(data)).digest('hex')
const report={at:new Date().toISOString(),node:process.version,os:platform()+' '+release(),
 scope:'Real two-browser-build same-origin migration, copy-on-write and return; Chromium mouse/keys; local stdio client without model; no real user data or private credentials.',
 checks:[],pageErrors:[],unexpectedRequests:[],mcp:[],screenshots:[]}
let server,url,context,p,mcp,lines,seq=0
function ok(check,observed={}){report.checks.push({check,observed});console.log('PASS',check)}
const command=(cwd,file,extra={})=>spawn(process.execPath,[file],{cwd,env:{...env,...extra},stdio:['pipe','pipe','inherit']})
async function stop(child){
 if(!child||child.exitCode!==null||child.signalCode!==null)return
 const end=once(child,'exit');child.kill()
 await Promise.race([end,sleep(2500,null,{ref:false})])
}
async function start(dir,version){
 const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'))
 assert.equal(pkg.version,version)
 server=command(dir,'server.mjs',{PORT:url?new URL(url).port:'0'})
 const output=createInterface({input:server.stdout})
 const [line]=await Promise.race([once(output,'line'),sleep(12000,null,{ref:false}).then(()=>{throw Error('Server timeout')})])
 const addr=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
 assert(addr);assert.notEqual(new URL(addr).port,'4319')
 if(url)assert.equal(addr,url)
 url=addr
 const launch={headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
  viewport:{width:1366,height:768},locale:'zh-CN',acceptDownloads:true,
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']}
 context=await chromium.launchPersistentContext(join(temp,'same profile'),launch)
 await context.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.origin===new URL(url).origin||u.protocol==='blob:')return r.continue()
  report.unexpectedRequests.push(u.origin);return r.abort()
 })
 p=context.pages()[0]||await context.newPage()
 await visit(p)
 report.browser=await p.evaluate(()=>navigator.userAgent)
 assert.equal(await p.locator('meta[name=mathboard-build]').getAttribute('content'),version)
}
async function visit(page){
 page.setDefaultTimeout(8000)
 page.on('pageerror',e=>report.pageErrors.push(e.message.slice(0,240)))
 page.on('dialog',d=>d.dismiss())
 await page.goto(url)
 await page.waitForFunction(()=>Boolean(window.mathboard?.read()?.docId))
 await saved(page)
}
async function end(){
 if(context)await context.close();context=undefined
 await stop(server);server=undefined
}
async function screenshot(name){
 const file=name+'.png'
 const buf=await p.screenshot({path:join(out,file),animations:'disabled'})
 report.screenshots.push({file,sha256:hash(buf)})
}
const read=(page=p)=>page.evaluate(()=>window.mathboard.read())
const saved=(page=p)=>page.locator('#status[data-state=ok]').waitFor({state:'attached'})
const row=(db,table,key)=>p.evaluate(async({db,table,key})=>new Promise((resolve,reject)=>{
 const open=indexedDB.open(db)
 open.onerror=()=>reject(open.error)
 open.onsuccess=()=>{
  const handle=open.result, req=handle.transaction(table,'readonly').objectStore(table).get(key)
  req.onerror=()=>reject(req.error);req.onsuccess=()=>{handle.close();resolve(req.result)}
 }
}),{db,table,key})
const pointer=key=>p.evaluate(k=>localStorage.getItem(k),key)
const click=sel=>p.locator(sel).first().click()
async function title(page,text){
 const box=page.locator('#title')
 await box.fill(text);await box.press('Enter');await page.waitForFunction(t=>window.mathboard.read().title===t,text)
}
async function draw(){
 await click('#ink-pen')
 const b=await p.locator('#board').boundingBox()
 await p.mouse.move(b.x+90,b.y+145);await p.mouse.down()
 for(const [x,y] of [[108,119],[151,174],[197,119],[217,151]])await p.mouse.move(b.x+x,b.y+y,{steps:5})
 await p.mouse.up();await click('#ink-exit');await saved()
}
async function rpc(method,params){
 mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',method,id:++seq,params})+'\n')
 const line=await Promise.race([lines.next(),sleep(20000,null,{ref:false}).then(()=>{throw Error('MCP timeout')})])
 const reply=JSON.parse(line.value)
 assert.equal(reply.id,seq)
 return reply.result
}
async function call(name,args={},success=true){
 const res=await rpc('tools/call',{name,arguments:args})
 const reply=JSON.parse(res.content[0].text)
 report.mcp.push({name,ok:reply.ok,...(reply.code?{code:reply.code}:{}),...(reply.error?{error:reply.error}:{}),revision:reply.revision})
 assert.equal(reply.ok,success,name+': '+(reply.error||'unexpected success'))
 return reply
}
async function upload(json){
 const old=(await read()).docId
 await p.locator('#jsonFile').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(json))})
 await p.waitForFunction(id=>window.mathboard.read().docId!==id,old)
 await saved()
 return await read()
}
async function bad(content,pattern){
 const old=await read()
 await p.locator('#jsonFile').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(content)})
 await p.locator('#toast').filter({hasText:pattern}).waitFor({state:'visible'})
 assert.deepEqual(await read(),old)
 return await p.locator('#toast').textContent()
}
const oldDB='mathboard-local-ink-v1',newDB='mathboard-local-atg-v1'
const oldKey='mathboard.ink.v1.last',newKey='mathboard.atg.v1.last'
let original,oldRow,edited
try{
 await start(baseline||app,baseline?'1.3.1':candidateVersion)
 const seed=JSON.parse(await readFile(join(root,'docs','atg','commission','sample','ATG-01.json'),'utf8'))
 await upload(seed)
 await title(p,'原稿 · 手写与关系（独立测试）')
 await draw()
 original=await read();assert(original.ink.strokes.length>0);assert(original.nodes.length)
 const id=original.docId
 if(baseline){
  oldRow=await row(oldDB,'boards',id)
  assert.equal(await pointer(oldKey),id);assert.equal(await pointer(newKey),null)
  assert.deepEqual(oldRow.scene,original)
  await screenshot('01-original-131')
  await end();await start(app,candidateVersion)
  assert.deepEqual(await read(),original)
  assert.deepEqual(await row(newDB,'legacy',id),oldRow)
  assert.deepEqual((await row(newDB,'boards',id)).scene,original)
  assert.equal(await pointer(oldKey),id);assert.equal(await pointer(newKey),id)
  ok('1.3.1 original sample + mouse ink → 1.4.0 same URL, browser closed and service restarted, all fields and original backup equal',
    {oldScene:hash(original),loadedScene:hash(await read()),oldRow:hash(oldRow),backup:hash(await row(newDB,'legacy',id)),nodes:original.nodes.length,strokes:original.ink.strokes.length})
 }else report.oldVerification='NOT RUN: pass independently unpacked original app folder to this runner'
 const pdf=await fetch(url+'courses/atg/paper.pdf')
 assert.equal(pdf.status,200);assert.equal(pdf.headers.get('content-type'),'application/pdf')
 const pdfBody=Buffer.from(await pdf.arrayBuffer())
 assert.deepEqual(pdfBody,await readFile(join(root,'paper','paper.pdf')))
 for(const path of ['courses/atg/paper-backup.pdf','paper/paper.pdf','courses/atg/..%2F..%2F..%2Fpaper/paper.pdf','courses/atg/%2e%2e%2fsecret.txt','server.mjs'])
  assert.equal((await fetch(url+path)).status,404)
 ok('Only exact paper path is served; byte-identical distribution PDF',{sha256:hash(pdfBody),bytes:pdfBody.length})
 mcp=command(app,'mcp.mjs')
 lines=createInterface({input:mcp.stdout})[Symbol.asyncIterator]()
 const hi=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'ATG-local-test',version:'1'}})
 assert.equal(hi.serverInfo.version,candidateVersion)
 mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n')
 const schema=(await rpc('tools/list',{})).tools.find(t=>t.name==='apply_ops').inputSchema.properties.ops.items.properties
 assert(schema.type.enum.includes('atg'));assert(schema.tool.enum.includes('T9'))
 await p.locator('#aiStatus[data-status=connected]').waitFor({state:'attached'})
 await click('#aiToggle')
 const startState=await call('get_state')
 assert.equal(startState.docId,id);assert.equal(startState.ink.strokeCount,1)
 assert(!startState.ink.strokes);assert(!startState.study)
 await call('get_ink_selection',{},false)
 const batch=(revision,ops)=>({docId:id,requestId:'m'+randomUUID(),baseRevision:revision,ops})
 const create=batch(startState.revision,[
   {op:'create',id:'hub',type:'atg',tool:'T2',config:defaultAtg('T2'),x:0,y:1100},
   {op:'create',id:'sensor',type:'atg',tool:'T1',config:defaultAtg('T1'),x:540,y:1100},
   {op:'connect',id:'reference',kind:'data',from:'hub.tensor',to:'sensor.tensor'},
   {op:'focus',ids:['hub','sensor']}
 ])
 const first=await call('apply_ops',create)
 const again=await call('apply_ops',create);assert(again.duplicate);assert.equal(again.revision,first.revision)
 let state=await call('get_state',{ids:['hub','sensor']})
 assert.equal(state.nodes[1].value.nonzero,2)
 assert(state.dependencies.some(e=>e.from==='hub.tensor'&&e.to==='sensor.tensor'))
 const config=state.nodes[0].config;config.ports.forEach(x=>x.d=4)
 const modify={op:'update',id:'hub',changes:{config}}
 const next=await call('apply_ops',batch(first.revision,[modify]))
 state=await call('get_state',{ids:['hub','sensor']})
 assert.deepEqual(state.nodes[1].value.shape,[4,4,4]);assert.equal(state.nodes[1].value.nonzero,4)
 await screenshot('02-authorized-graph')
 const beforeBad=await read()
 for(const b of [
   batch(first.revision,[modify]),
   batch(next.revision,[{op:'move',id:'hub',x:1,y:2},{op:'update',id:'sensor',changes:{config:{focus:[990,0,0],fixed:{x:888}}}}]),
   batch(next.revision,[{op:'update',id:'hub',changes:{study:{initial:'must not happen'}}}]),
   batch(next.revision,[{op:'update',id:'hub',changes:{config:{ports:[{id:'x',d:-7,group:'a'}]}}}]),
   batch(next.revision,[{op:'connect',id:'cycle',kind:'data',from:'sensor.rank',to:'hub.d'}])
 ]){
   await call('apply_ops',b,false);assert.deepEqual(await read(),beforeBad)
 }
 await click('#aiDisconnect');await p.locator('#aiStatus[data-status=offline]').waitFor()
 await sleep(200);await call('get_state',{},false)
 await click('#undo')
 assert.equal((await p.evaluate(()=>window.mathboard.state({ids:['sensor']}))).nodes[0].value.nonzero,2)
 await click('#redo');await saved()
 edited=await read()
 assert.deepEqual(edited.ink,original.ink)
 assert.deepEqual(edited.nodes.slice(0,original.nodes.length),original.nodes)
 assert.equal(edited.nodes.at(-2).config.ports[0].d,4)
 ok('Real stdio MCP: authorized tools create/unbind scope, idempotent retry, 2→4→undo→redo, stale/out-of-range/cycle/private answer refused atomically, stroke data withheld',{nonzero:4,cells:64,strokeData:hash(edited.ink)})
 await stop(mcp);mcp=undefined
 if(!await p.locator('#export').isVisible())await click('#docs')
 const [exported]=await Promise.all([p.waitForEvent('download'),click('#export')])
 const json=JSON.parse(await readFile(await exported.path(),'utf8'))
 assert.deepEqual(json,edited)
 const firstCopy=await upload(json),secondCopy=await upload(json)
 assert.equal(new Set([edited.docId,firstCopy.docId,secondCopy.docId]).size,3)
 for(const s of [firstCopy,secondCopy])assert.deepEqual({...s,docId:edited.docId},edited)
 assert.deepEqual((await row(newDB,'boards',id)).scene,edited)
 ok('Actual export JSON and two imports get three IDs; original, ink and edges preserved',{scene:hash(edited),copies:2})
 const badInputs=[]
 badInputs.push(await bad('{broken',/导入失败/))
 const dangling=structuredClone(json)
 dangling.edges.at(-1).to='unknown.tensor'
 badInputs.push(await bad(JSON.stringify(dangling),/连接端点不存在/))
 const huge=structuredClone(json)
 huge.nodes.at(-1).config.tensor={axes:['a','b','c'],shape:[1000000,1000000,1000000],sparse:[]}
 badInputs.push(await bad(JSON.stringify(huge),/nodes\[/))
 ok('Malformed JSON, dangling source, oversized tensor import refuse without changing document',badInputs)
 await screenshot('03-import-rejected')
 const second=await context.newPage();await visit(second)
 assert.deepEqual(await read(second),secondCopy)
 await title(p,'writer A saved');await saved()
 await title(second,'writer B stale')
 await second.locator('#status[data-state=error]').waitFor({state:'attached'})
 assert.equal((await row(newDB,'boards',secondCopy.docId)).scene.title,'writer A saved')
 assert.equal((await read(second)).title,'writer B stale')
 await second.screenshot({path:join(out,'04-tab-conflict.png')})
 await second.close()
 ok('Two tabs on same revision: stale save aborted; first writer persists, second draft exportable')
 if(baseline){
  assert.deepEqual(await row(oldDB,'boards',id),oldRow)
  assert.deepEqual(await row(newDB,'legacy',id),oldRow)
  assert.equal(await pointer(oldKey),id)
  await end();await start(baseline,'1.3.1')
  assert.deepEqual(await read(),original)
  await screenshot('05-rolled-back-131')
  await end();await start(app,candidateVersion)
  assert.equal((await read()).title,'writer A saved')
  assert.deepEqual((await row(newDB,'boards',id)).scene,edited)
  assert.deepEqual(await row(newDB,'legacy',id),oldRow)
  ok('Return to original 1.3.1 binary → exact original; return to 1.4.0 → independent latest copy still current',{original:hash(original),originalBackup:hash(await row(newDB,'legacy',id)),newer:hash((await row(newDB,'boards',id)).scene)})
 }
 assert.deepEqual(report.pageErrors,[]);assert.deepEqual(report.unexpectedRequests,[])
 report.passed=true
}catch(e){
 report.passed=false;report.failure=String(e.message).slice(0,1100)
 if(p&&!p.isClosed())await screenshot('failure').catch(()=>{})
 throw e
}finally{
 await stop(mcp);await end()
 await rm(temp,{force:true,recursive:true,maxRetries:3})
 report.finished=new Date().toISOString()
 await writeFile(join(out,'results.json'),JSON.stringify(report,null,2)+'\n')
}
