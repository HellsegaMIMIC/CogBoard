// Cross-platform clean-folder smoke. On Windows this exercises the shipped
// .cmd wrappers via cmd.exe. It never opens the daily Chrome profile or 4319.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {spawnSync} from 'node:child_process'
import {copyFile,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'

const root=resolve(import.meta.dirname,'..')
const relative=['app']
const source=join(root,...relative)
const target=await mkdtemp(join(tmpdir(),'MathBoard 独立 启动 1.4.2-'))
const app=join(target,...relative)
const out=resolve(process.argv[2]||join(tmpdir(),'mathboard-142-launcher-results.json'))
const windows=process.platform==='win32'
const entries=[]
const protect='<meta name="mathboard-build" content="1.4.2">protected-foreign-application'
let port,foreign,started=false
const hostname='127.0.0.1'
try{
 await mkdir(app,{recursive:true})
 for(const file of ['ATG-Launch.mjs','Start-MathBoard.mjs','Launch-Environment.mjs','Start-1.4.2.cmd','Stop-1.4.2.cmd','Diagnose-1.4.2.cmd','Install-1.4.2.cmd'])
  await copyFile(join(root,file),join(target,file))
 for(const file of ['server.mjs','package.json','install-env.mjs','stop.mjs','local-channel.mjs','science-service.mjs'])
  await copyFile(join(source,file),join(app,file))
 for(const dir of ['node_modules','public'])await symlink(join(source,dir),join(app,dir),windows?'junction':'dir')
 foreign=createServer((_,res)=>{res.setHeader('Connection','close');res.end(protect)})
 foreign.listen(0,hostname);await once(foreign,'listening');port=foreign.address().port
 const url='http://'+hostname+':'+port+'/'
 const request=(path='',options={})=>fetch(url+path,{...options,headers:{...options.headers,Connection:'close'}})
 const env={...process.env,MB_NO_PAUSE:'1',MB_DISABLE_PYTHON:'1',MB_TRIAL_PORT:String(port),MATHBOARD_PROFILE:'launcher-test-'+process.pid,MB_TRIAL_PROFILE:join(target,'Chrome 测试 配置')}
 function run(step,action,args=[],override={}){
  const commands=windows?[process.env.ComSpec||'cmd.exe',['/d','/s','/c',action+'-1.4.2.cmd',...args]]:
   action==='Stop'?[process.execPath,[join(app,'stop.mjs')]]:[process.execPath,['ATG-Launch.mjs',...args]]
  const r=spawnSync(...commands,{cwd:target,env:{...env,...override},encoding:'utf8',timeout:35000})
  if(r.error)throw r.error
  entries.push({step,status:r.status,stdout:r.stdout.trim(),stderr:r.stderr.trim()})
  return r
 }
 assert.equal(run('diagnose-port-conflict','Diagnose',['--status']).status,0)
 assert.match(entries.at(-1).stdout,/被另一目录|占用/)
 assert.equal(run('reject-foreign-port','Start',['--check']).status,1)
 assert.equal(await (await request()).text(),protect)
 assert.equal(run('stop-without-ownership','Stop').status,0)
 assert.equal(await (await request()).text(),protect)
 foreign.close();await once(foreign,'close')
 assert.equal(run('diagnose-free-port','Diagnose',['--status']).status,0)
 assert.match(entries.at(-1).stdout,/空闲/)
 const start=run('cold-start-chinese-space-folder','Start',['--check'])
 started=start.status===0
 assert.equal(start.status,0,start.stderr)
 assert.match(await (await request()).text(),/name="mathboard-build" content="1\.4\.2"/)
 assert.equal(run('same-project-check','Start',['--check']).status,0)
 const health=await request('local/managed',{method:'POST'})
 assert.equal(health.status,403)
 const token=JSON.parse(await readFile(join(app,'.runtime','stop.json'))).token
 const own=await request('local/managed',{method:'POST',headers:{'X-MB-Stop':token}})
 assert.deepEqual(await own.json(),{ok:true,version:'1.4.2'})
 assert.equal(run('stop-exact-folder-service','Stop').status,0)
 for(let i=0;i<40;i++){
   if(!await request('',{signal:AbortSignal.timeout(500)}).catch(()=>null)){started=false;break}
   await sleep(50)
 }
 assert.equal(started,false,'managed listener must return to cold')
 assert.equal(run('cold-restart','Start',['--check']).status,0)
 started=true
 assert.match(await (await request()).text(),/name="mathboard-build" content="1\.4\.2"/)
 assert.equal(run('stop-after-restart','Stop').status,0)
 for(let i=0;i<40;i++){
   if(!await request('',{signal:AbortSignal.timeout(500)}).catch(()=>null)){started=false;break}
   await sleep(50)
 }
 assert.equal(started,false)
 const report={version:'1.4.2',platform:process.platform,node:process.version,port,source:'shipped launcher and exact source browser entry; duplicated minimal bundle in Chinese/space temporary path',foreignProbe:'unowned listener advertises the same HTML version; neither start nor stop may treat it as owned',profileIsolation:'named independent directory, browser not launched by --check',windowsCommandWrappers:windows,entries}
 await mkdir(resolve(out,'..'),{recursive:true})
 await writeFile(out,JSON.stringify(report,null,2)+'\n')
 console.log('PASS launcher QA · '+entries.length+' commands · '+out)
}catch(err){console.error(JSON.stringify(entries,null,2));throw err}finally{
 if(foreign?.listening)foreign.close()
 if(started&&port)spawnSync(process.execPath,[join(app,'stop.mjs')],{cwd:app,stdio:'ignore',timeout:5000})
 await rm(target,{force:true,recursive:true,maxRetries:5,retryDelay:100})
}
