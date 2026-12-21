// Real headless Chromium of a fresh profile, actual stdio and local HTTP.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir,platform} from 'node:os'
import {resolve,join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
const root=resolve(import.meta.dirname,'..'),app=join(root,'app')
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const out=resolve(process.argv[2]||join(root,'evidenceATG','ai-default')),temp=await mkdtemp(join(tmpdir(),'atg-auto-ai-'))
await mkdir(out,{recursive:true})
const env={...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'auto-'+randomUUID(),TMPDIR:temp,TMP:temp,TEMP:temp}
const spawnApp=(file)=>spawn(process.execPath,[file],{cwd:app,env,stdio:['pipe','pipe','inherit']})
const service=spawnApp('server.mjs'),mcp=spawnApp('mcp.mjs')
const lines=proc=>createInterface({input:proc.stdout})[Symbol.asyncIterator]()
const sv=lines(service),client=lines(mcp)
const result={method:'Real localhost stdio and HTTP; fresh Chromium; no external model',platform:platform(),node:process.version,assertions:[],errors:[],outside:[]}
let ctx,seq=0,url
const pass=(name,facts={})=>{result.assertions.push({name,...facts});console.log('PASS',name)}
async function rpc(method,params){
 const id=++seq
 mcp.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
 const msg=JSON.parse((await Promise.race([client.next(),wait(12000,null,{ref:false}).then(()=>{throw Error('stdio timeout')})])).value)
 assert.equal(msg.id,id);return msg.result
}
async function call(name,args={},expected=true){
 const m=await rpc('tools/call',{name,arguments:args}),v=JSON.parse(m.content[0].text)
 assert.equal(v.ok,expected,name+' '+JSON.stringify(v).slice(0,300));return v
}
const read=p=>p.evaluate(()=>window.mathboard.read())
const ready=p=>p.waitForFunction(()=>!!window.mathboard?.read()?.docId)
const active=p=>p.locator('#aiStatus[data-status="connected"]').waitFor({state:'attached'})
const write=(s,ops)=>({docId:s.docId,baseRevision:s.revision,requestId:randomUUID(),ops})
async function fixture(p,key,withInk=false){
 const d=JSON.parse(await readFile(join(app,'public','courses','atg','ATG-05.json'),'utf8'))
 const make=(id,x,y,hidden=false)=>({id,type:'text',x,y,w:360,h:180,name:hidden?'Hidden-name sentinel':'Note '+key,hidden,locked:false,group:null,color:'#123456',text:(hidden?'Hidden-text sentinel ':'Visible note ')+key+' · '+key.repeat(200)})
 d.nodes.push(make('test-note',-400,0),make('hidden-note',-400,220,true))
 d.study={...d.study,initial:'First prediction '+key,reason:'Reasoning '+key,variants:['Saved draft '+key]}
 if(withInk)d.ink={version:1,strokes:[{id:'raw-stroke-secret',points:[[20,90,0,.6],[70,85,8,.7]],tool:'pen',input:'mouse',color:'#123456',width:2,opacity:1,author:'user',locked:false,transform:[1,1,0,0]}],
  annotations:[{id:'review-comment',kind:'question',strokeIds:['raw-stroke-secret'],author:'ai',text:'Committed annotation '+key}],sources:[]}
 if(withInk)d.coRounds=[{number:1,time:Date.now(),items:[{id:'review-comment',kind:'ink',sources:[]}]}]
 const old=(await read(p)).docId
 await p.locator('#jsonFile').setInputFiles({name:'demo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(d))})
 await p.waitForFunction(old=>window.mathboard.read().docId!==old,old)
 await p.locator('#status[data-state="ok"]').waitFor()
 await active(p);return read(p)
}
async function visit(p){
 p.on('pageerror',e=>result.errors.push(e.message));await p.goto(url);await ready(p);await active(p)
}
try{
 const line=await sv.next()
 url=line.value.match(/http:\/\/127\.0\.0\.1:\d+\//)[0]
 assert.notEqual(new URL(url).port,'4319')
 await rpc('initialize',{protocolVersion:'2025-06-18'})
 assert.equal((await call('get_state',{},false)).code,'OFFLINE')
 const request={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tool:'get_state',args:{}})}
 assert.equal((await fetch(url+'bridge/tool',request)).status,403)
 ctx=await chromium.launchPersistentContext(join(temp,'owner'),{headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
  viewport:{width:1450,height:930},locale:'zh-CN',args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===new URL(url).origin||u.protocol==='blob:')return r.continue();result.outside.push(u.origin);return r.abort()})
 result.browser=ctx.browser().version()
 const a=ctx.pages()[0]??await ctx.newPage();await visit(a)
 const af=await fixture(a,'ALPHA',true),full=await call('get_state')
 assert.equal(full.docId,af.docId);assert(full.notes.some(n=>n.text==='First prediction ALPHA'))
 assert(full.notes.some(n=>n.text==='Committed annotation ALPHA'))
 assert.equal(full.notes.find(n=>n.id==='test-note').text,af.nodes.find(n=>n.id==='test-note').text)
 for(const value of ['Hidden-name sentinel','Hidden-text sentinel','raw-stroke-secret','strokeIds','selectionId'])assert(!JSON.stringify(full).includes(value),value)
 assert(!JSON.stringify([full.ink,full.notes]).includes('"points"'))
 const filtered=await call('get_state',{ids:['test-note','hidden-note']})
 assert.deepEqual(filtered.notes.map(n=>n.id),['test-note'])
 const notes=await call('get_notes',{docId:af.docId,offset:1,limit:1})
 assert.deepEqual(notes.notes,[full.notes[1]]);assert.equal(notes.notesPage.nextOffset,2)
 assert.equal((await call('get_ink_selection',{},false)).code,'INK_NOT_SHARED')
 assert.equal((await fetch(url+'bridge/tool',request)).status,403)
 const cookies=(await ctx.cookies()).map(c=>c.name+'='+c.value).join('; ')
 const foreign=await fetch(url+'bridge/bind',{method:'POST',headers:{'Content-Type':'application/json','X-MathBoard-Client':'1','Origin':'https://outside.invalid','Cookie':cookies},body:'{"docId":"fake","follow":true}'})
 assert.equal(foreign.status,403)
 const anonymous=(await fetch(url)).headers.get('set-cookie').split(';')[0]
 const stranger=await fetch(url+'bridge/bind',{method:'POST',headers:{'Content-Type':'application/json','X-MathBoard-Client':'1','Origin':new URL(url).origin,'Cookie':anonymous},body:'{"docId":"other-profile","follow":true}'})
 assert.equal(stranger.status,409)
 pass('Default on: visible full text, study and annotation; no hidden/raw ink or unsigned/cross-origin access')
 const denied=await call('apply_ops',write(full,[{op:'move',id:'test-note',x:4,y:4}]),false)
 assert.equal(denied.code,'SCOPE_DENIED')
 await a.locator('[data-annotation="review-comment"] .round-tag').waitFor({state:'attached',timeout:3000})
 if(!await a.locator('#aiStatus').isVisible())await a.locator('#aiToggle').click()
 if(!await a.locator('#aiGrantDocument').isVisible())await a.locator('#coAdvanced > summary').click()
 a.once('dialog',d=>d.accept())
 await a.locator('#aiGrantDocument').click()
 const edit=write(full,[{op:'update',id:'test-note',changes:{text:'Saved local draft A'}}])
 assert.equal((await call('apply_ops',edit)).revision,full.revision+1)
 assert.equal((await read(a)).nodes.find(n=>n.id==='test-note').text,'Saved local draft A')
 assert.equal((await call('apply_ops',edit)).duplicate,true)
 assert.equal((await call('apply_ops',write(full,[{op:'move',id:'test-note',x:4,y:4}]),false)).code,'CONFLICT')
 const latest=await call('get_state')
 a.once('dialog',d=>d.dismiss())
 const removal=await call('apply_ops',write(latest,[{op:'delete',id:'test-note'}]),false)
 assert.match(removal.error,/取消/);assert.deepEqual(await call('get_state'),latest)
 pass('Only authorized routine edits commit, stale/duplicate and destructive confirmation preserved')
 const b=await ctx.newPage();await b.bringToFront();await visit(b)
 const bf=await fixture(b,'BETA'),stateB=await call('get_state')
 assert.equal(stateB.docId,bf.docId);assert(stateB.notes.some(n=>n.text==='First prediction BETA'))
 assert(!JSON.stringify(stateB).includes('ALPHA'))
 assert.equal((await call('get_notes',{docId:af.docId},false)).code,'WRONG_DOCUMENT')
 assert.equal((await call('apply_ops',write(latest,[{op:'move',id:'test-note',x:1,y:1}]),false)).code,'WRONG_DOCUMENT')
 assert.notEqual(await a.locator('#aiStatus').getAttribute('data-status'),'connected')
 await b.goto('about:blank')
 await wait(220)
 assert.equal((await call('get_state',{},false)).code,'OFFLINE')
 await a.bringToFront()
 // Chromium headless does not always emit a document focus event for
 // Page.bringToFront; use an ordinary click in the tab's title field.
 await a.locator('#title').click();await a.locator('#title').press('Tab')
 await active(a);assert.equal((await call('get_state')).docId,af.docId)
 pass('Two tabs: previous-board notes and writes refused, leaving current page revokes it, focus returns to the corresponding original board')
 await a.locator('#aiToggle').click();await a.locator('#aiDisconnect').click()
 await a.locator('#aiStatus[data-status="offline"]').waitFor({state:'attached'})
 await wait(250);assert.equal((await call('get_state',{},false)).code,'OFFLINE')
 await a.screenshot({path:join(out,'01-paused.png')})
 await b.bringToFront();await b.goto(url);await ready(b)
 assert.equal(await b.locator('#aiStatus').textContent(),'已暂停')
 assert.equal((await call('get_state',{},false)).code,'OFFLINE')
 await b.goto('about:blank')
 await a.bringToFront()
 await a.reload();await ready(a);assert.equal((await call('get_state',{},false)).code,'OFFLINE')
 const reopened=await read(a)
 if(!await a.locator('#aiConnect').isVisible())await a.locator('#aiToggle').click()
 await a.locator('#aiConnect').click();await active(a)
 assert.equal((await call('get_state')).docId,reopened.docId)
 await a.screenshot({path:join(out,'02-resumed.png')})
 await b.close();await a.close();await wait(350)
 assert.equal((await call('get_state',{},false)).code,'OFFLINE')
 pass('Pause persists across tabs and reload, explicit resume reconnects, closed browser cannot be read')
 assert.deepEqual(result.errors,[]);assert.deepEqual(result.outside,[]);result.passed=true
}finally{
 if(ctx)await ctx.close()
 for(const proc of [mcp,service])if(proc.exitCode===null&&proc.signalCode===null){const end=once(proc,'exit');proc.kill();await Promise.race([end,wait(2200,null,{ref:false})]);}
 await writeFile(join(out,'results.json'),JSON.stringify(result,null,2)+'\n')
 await rm(temp,{recursive:true,force:true,maxRetries:8}).catch(()=>{})
}
