// Real port/ownership and launcher smoke. Starts only a synthesized fixture
// on an ephemeral loopback port and never opens an ordinary Chrome profile.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {spawnSync} from 'node:child_process'
import {mkdir, mkdtemp, readFile, copyFile, cp, symlink, writeFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {launchSettings} from '../Launch-Environment.mjs'
const root=resolve(import.meta.dirname,'..')
const path=['app']
const source=join(root,...path)
const tempBase=await mkdtemp(join(tmpdir(),'MathBoard-rc15-launch-'))
const target=join(tempBase,'中文 路径')
const app=join(target,...path)
const out=resolve(process.argv[2]||join(tmpdir(),'mathboard-rc15-launcher.json'))
const win=process.platform==='win32', version=launchSettings({}).version
const evidence={version,system:process.platform,node:process.version,freshLocalPath:'中文 路径',nativeCmd:win,externalNetwork:false,ordinaryBrowserProfile:false,checks:[],commands:[]}
let foreign,port,started
function command(mode,args=[],override={}){
 const mapping={Start:[],Diagnose:['--status'],Stop:['--stop']}
 const mapped=mode==='Diagnose'&&args[0]==='--browser-only'?['--diagnose-browser']:mode==='Diagnose'?mapping[mode]:mode==='Stop'?mapping[mode]:args
 const exe=win?(process.env.ComSpec||'cmd.exe'):process.execPath
 const argv=win?['/d','/s','/c',mode+'-'+version+'.cmd',...args]:['ATG-Launch.mjs',...mapped]
 const env={...process.env,MB_NO_PAUSE:'1',MB_DISABLE_PYTHON:'1',MB_DISABLE_AI:'1',
   MB_TRIAL_PORT:String(port),MB_TRIAL_PROFILE:join(target,'专用 浏览器'),
   TMPDIR:tempBase,TMP:tempBase,TEMP:tempBase,...override}
 const r=spawnSync(exe,argv,{env,cwd:target,encoding:'utf8',timeout:32000})
 if(r.error)throw r.error
 evidence.commands.push({mode,args,code:r.status,stdout:r.stdout.trim().replaceAll(tempBase,'<isolated>'),stderr:r.stderr.trim().replaceAll(tempBase,'<isolated>')})
 return evidence.commands.at(-1)
}
const origin=()=>new URL('http://127.0.0.1:'+port+'/')
const contact=(path='',opts={})=>fetch(new URL(path,origin()),{
 ...opts,headers:{...opts.headers,Connection:'close'},signal:AbortSignal.timeout(1000)
})
async function cold(mode='last'){
 for(let i=0;i<45;i++){
  if(!await contact().catch(()=>null)){started=false;return}
  await sleep(50)
 }
 throw Error('Isolated server still reached after '+mode)
}
try{
 assert.equal(launchSettings({}).port,4387)
 for(const p of ['4317','4318','4319','4320','4386','0','NaN','65536'])assert.throws(()=>launchSettings({MB_TRIAL_PORT:p}))
 for(const p of ['relative',tempBase])assert.throws(()=>launchSettings({MB_TRIAL_PROFILE:p}))
 evidence.checks.push('default 4387, reserved ports 4317–4320 and 4386, invalid and outside profile rejected')
 await mkdir(app,{recursive:true})
 for(const file of ['ATG-Launch.mjs','Start-MathBoard.mjs','Launch-Environment.mjs',...['Start','Diagnose','Stop','Install'].map(m=>m+'-'+version+'.cmd')])
  await copyFile(join(root,file),join(target,file))
 for(const file of ['server.mjs','backup-store.mjs','package.json','release-version.json','updater.mjs','install-env.mjs','stop.mjs','local-channel.mjs','science-service.mjs','external-live.mjs','external-providers.mjs','external-thermal.mjs','ltspice-workspace.mjs'])
  await copyFile(join(source,file),join(app,file))
 await cp(join(source,'external-assets'),join(app,'external-assets'),{recursive:true});
 for(const dir of ['node_modules','public'])await symlink(join(source,dir),join(app,dir),win?'junction':'dir')
 const foreignBody='<meta name="mathboard-build" content="'+version+'">independent-test-process'
 // Advertise the matching version, but do not authenticate as this work directory.
 foreign=createServer((_,res)=>{res.setHeader('Connection','close');res.end(foreignBody)})
 foreign.listen(0,'127.0.0.1');await once(foreign,'listening');port=foreign.address().port
 assert.ok(![4317,4318,4319,4320,4386].includes(port))
 assert.match(command('Diagnose',['--status']).stdout,/占用/)
 assert.equal(command('Start',['--check']).code,1)
 assert.equal(command('Stop').code,0)
 assert.equal(await (await contact()).text(),foreignBody)
 evidence.checks.push('same-version unowned process is neither adopted nor stopped')
 const foreignDone=once(foreign,'close');foreign.close();await foreignDone
 assert.match(command('Diagnose',['--status']).stdout,/空闲/)
 assert.equal(command('Diagnose',['--browser-only']).code,0)
 const s=command('Start',['--check'])
 started=s.code===0
 assert.equal(s.code,0,s.stderr)
 assert.match(await (await contact()).text(),new RegExp('name="mathboard-build" content="'+version.replaceAll('.','\\.')+'"'))
 assert.equal((await contact('local/managed',{method:'POST'})).status,403)
 assert.match(command('Diagnose',['--status']).stdout,/本目录正在运行/)
 assert.equal(command('Start',['--check']).code,0)
 evidence.checks.push('candidate boots from Chinese/space path, page identifies exact build, ownership requires stop token; same entry resumes')
 assert.equal(command('Stop').code,0);await cold('first stop')
 assert.equal(command('Start',['--check']).code,0);started=true
 assert.equal((await contact()).status,200)
 assert.equal(command('Stop').code,0);await cold('restart')
 evidence.checks.push('cold stop → restart → stop; isolated Chromium profile never launched by --check')
 evidence.result='PASS'
}catch(error){
 evidence.result='FAIL';evidence.error=String(error.stack||error).replaceAll(tempBase,'<isolated>')
 throw error
}finally{
 if(foreign?.listening)foreign.close()
 if(started)command('Stop')
 await mkdir(resolve(out,'..'),{recursive:true});await writeFile(out,JSON.stringify(evidence,null,2)+'\n')
 // On both platforms remove only the independently allocated known test folder.
 assert.match(tempBase.replaceAll('\\','/').split('/').at(-1),/^MathBoard-rc15-launch-[a-zA-Z0-9]+$/)
 await rm(tempBase,{force:true,recursive:true,maxRetries:5,retryDelay:100})
}
console.log('PASS '+version+' launcher: '+evidence.commands.length+' commands')
