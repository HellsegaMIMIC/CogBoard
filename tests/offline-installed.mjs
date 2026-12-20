// Use a just-installed isolated candidate with its actual launcher, not a
// synthetic server. Reopen the same fresh Chromium profile with egress blocked.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'

assert.equal(process.argv.length,4,'node tests/offline-installed.mjs <new isolated installed root> <evidence dir>')
const root=resolve(process.argv[2]),out=resolve(process.argv[3])
const app=join(root,'app')
const {chromium}=createRequire(join(app,'package.json'))('playwright')
const version=JSON.parse(await readFile(join(app,'package.json'))).version
assert.equal(version,'1.5.0-rc.2')
const profile=await mkdtemp(join(root,'qa-synthetic-actual-'))
const port=process.env.MB_TEST_PORT||'4387',url=new URL('http://127.0.0.1:'+port+'/')
const win=process.platform==='win32'
const result={version,node:process.version,platform:process.platform,port:Number(port),profile:'independent synthetic Chromium, only within the new installation',
 outsideRequests:[],pythonOrAiRequests:[],commands:[],errors:[]}
const env={...process.env,MB_TRIAL_PORT:port,MB_TRIAL_PROFILE:profile,MB_DISABLE_AI:'1',MB_DISABLE_PYTHON:'1',MB_NO_PAUSE:'1'}
await mkdir(out,{recursive:true})
let context,p,started=false
const run=(mode,opts=[])=>{
  const args=win?['/d','/s','/c',mode+'-'+version+'.cmd',...opts]:
   ['ATG-Launch.mjs',...mode==='Stop'?['--stop']:mode==='Diagnose'?['--status']:opts]
  const r=spawnSync(win?(process.env.ComSpec||'cmd.exe'):process.execPath,args,{cwd:root,env,encoding:'utf8',timeout:35000})
  if(r.error)throw r.error
  result.commands.push({mode,args:opts,code:r.status,stdout:r.stdout.trim().replaceAll(root,'<candidate>'),stderr:r.stderr.trim().replaceAll(root,'<candidate>')})
  assert.equal(r.status,0,r.stderr)
  return r.stdout
}
const ping=()=>fetch(url,{headers:{Connection:'close'},signal:AbortSignal.timeout(600)}).catch(()=>null)
const ready=()=>p.locator('#status[data-state="ok"]').waitFor({timeout:15000})
const read=()=>p.evaluate(()=>window.mathboard.read())
const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex')
async function open(){
 context=await chromium.launchPersistentContext(profile,{
  headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),
  viewport:{width:1250,height:790},locale:'zh-CN',args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
 })
 await context.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.origin!==url.origin){result.outsideRequests.push(u.origin);return r.abort()}
  if(u.pathname.startsWith('/bridge/')||u.pathname.startsWith('/science/'))result.pythonOrAiRequests.push(u.pathname)
  return r.continue()
 })
 p=context.pages()[0]??await context.newPage()
 p.on('pageerror',err=>result.errors.push(err.message.slice(0,350)))
 await p.goto(url.href);await p.waitForFunction(()=>!!window.mathboard?.read?.()?.docId);await ready()
 assert.equal(await p.locator('meta[name="mathboard-build"]').getAttribute('content'),version)
 result.browser=await p.evaluate(()=>navigator.userAgent)
}
async function stop(){
 if(context){await context.close();context=undefined}
 if(!started)return
 run('Stop')
 for(let i=0;i<45;i++){if(!await ping()){started=false;return}await sleep(50)}
 throw Error('Candidate did not close after Stop')
}
try{
 assert.match(run('Diagnose',['--status']),/空闲/)
 assert.equal(await ping(),null,'Test requires an unused candidate port; never stop other listeners')
 run('Start',['--check']);started=true;await open()
 const title='离线启动与重开 · 合成测试'
 const input=p.locator('#title')
 await input.fill(title);await input.press('Enter');await p.waitForFunction(t=>window.mathboard.read().title===t,title)
 await p.locator('#ink-pen').click()
 const rect=await p.locator('#board').boundingBox()
 assert.ok(rect)
 const x=rect.x+105,y=rect.y+110
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+56,y+19,{steps:11});await p.mouse.up()
 await p.keyboard.press('Escape')
 await p.waitForFunction(()=>window.mathboard.read().ink?.strokes?.length===1)
 await ready()
 const before=await read()
 await stop()
 await openMustFail()
 run('Start',['--check']);started=true;await open()
 const after=await read()
 assert.deepEqual(after,before)
 result.sourceBefore=hash(before);result.sourceAfter=hash(after)
 await p.screenshot({path:join(out,'offline-installed-reopen.png'),animations:'disabled'})
 assert.deepEqual(result.errors,[]);assert.deepEqual(result.outsideRequests,[]);assert.deepEqual(result.pythonOrAiRequests,[])
 await stop()
 result.status='PASS'
}catch(e){result.status='FAIL';result.failure=String(e.stack??e).replaceAll(root,'<candidate>');throw e}
finally{if(context||started)await stop().catch(()=>{});await writeFile(join(out,'offline-installed.json'),JSON.stringify(result,null,2)+'\n')}
async function openMustFail(){assert.equal(await ping(),null,'Cold server must not be reachable before restart')}
console.log('PASS cold offline browser reopen on '+url.href+' with '+result.commands.length+' launcher commands')
