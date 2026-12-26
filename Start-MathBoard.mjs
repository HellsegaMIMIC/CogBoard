import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {join,resolve} from 'node:path'
import {existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {launchSettings,managedState} from './Launch-Environment.mjs'

const {app,url,port,profile,version}=launchSettings()
const checkOnly=process.argv.includes('--check')

async function ready(){
  const state=await managedState()
  if(state==='owned')return true
  if(state==='free')return false
  throw Error('端口 '+port+' 不能确认由本目录拥有，未打开浏览器。请运行 Diagnose-1.5.0-rc.2.cmd --status。')
}
function parseProxy(raw){
  const text=String(raw||'').trim()
  if(!text)return null
  let c=text
  if(text.includes('=')&&!/^https?:\/\//i.test(text)){
    const m={}
    for(const part of text.split(';')){
      const i=part.indexOf('=')
      if(i>0)m[part.slice(0,i).trim().toLowerCase()]=part.slice(i+1).trim()
    }
    c=m.https||m.http||''
    if(!c)return null
  }
  if(/^socks/i.test(c))return null
  try{
    const u=new URL(/^https?:\/\//i.test(c)?c:'http://'+c)
    return (u.protocol==='http:'||u.protocol==='https:')&&u.hostname?u.toString():null
  }catch{return null}
}
function withProxyEnv(baseEnv){
  if(baseEnv.NODE_USE_ENV_PROXY==='0')return baseEnv
  let proxy=parseProxy(baseEnv.HTTPS_PROXY||baseEnv.https_proxy||baseEnv.HTTP_PROXY||baseEnv.http_proxy)
  if(!proxy&&process.platform==='win32'){
    try{
      const r=spawnSync('reg.exe',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],{encoding:'utf8',windowsHide:true,timeout:1500})
      if(r.status===0&&/ProxyEnable\s+REG_DWORD\s+0x0*1\b/i.test(r.stdout||'')){
        const m=r.stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i)
        if(m)proxy=parseProxy(m[1])
      }
    }catch{}
  }
  if(!proxy)return baseEnv
  const existingNoProxy=(baseEnv.NO_PROXY||baseEnv.no_proxy||'').split(',').map(s=>s.trim()).filter(Boolean)
  for(const h of ['127.0.0.1','localhost'])if(!existingNoProxy.includes(h))existingNoProxy.push(h)
  return {
    ...baseEnv,
    NODE_USE_ENV_PROXY:'1',
    ...(baseEnv.HTTPS_PROXY||baseEnv.https_proxy?{}:{HTTPS_PROXY:proxy}),
    NO_PROXY:existingNoProxy.join(',')
  }
}

async function isRunningServerStale(){
  try{
    let diskVersion=null
    try{diskVersion=JSON.parse(readFileSync(join(app,'release-version.json'),'utf8')).version||null}catch{}
    const r=await fetch('http://127.0.0.1:'+port+'/api/update/status',{cache:'no-store',signal:AbortSignal.timeout(1500)})
    if(!r.ok)return false
    const data=await r.json().catch(()=>null)
    if(!data)return false
    if(diskVersion&&data.currentVersion&&data.currentVersion!==diskVersion)return true
    if(data.canApply===false&&existsSync(join(resolve(app,'..','..','..'),'Desktop.mjs')))return true
    return false
  }catch{return false}
}

try{
  let running=await ready()
  if(running&&await isRunningServerStale()){
    console.log('检测到后台服务版本过旧，正在自动重启以加载新版…')
    spawnSync(process.execPath,['stop.mjs'],{cwd:app,windowsHide:true,stdio:'inherit',timeout:8000})
    let freed=false
    for(let i=0;i<30;i++){
      await wait(200)
      if((await managedState())==='free'){freed=true;break}
    }
    if(freed)running=false
    else throw Error('旧版后台服务未能及时退出，请先运行 Stop-1.5.0-rc.2.cmd 后再重新打开。')
  }
  if(!running){
    const child=spawn(process.execPath,['server.mjs'],{
      cwd:app,env:withProxyEnv({...process.env,PORT:String(port),MB_MANAGED:'1',MB_AUTO_UPDATE:process.env.MB_AUTO_UPDATE??'1'}),
      windowsHide:true,detached:true,stdio:'ignore'
    })
    child.unref()
    let started=false
    for(let i=0;i<45;i++){
      await wait(350)
      // The server may listen briefly before its stop token exists.
      const state=await managedState()
      if(state==='owned'){started=true;break}
      if(state==='differentPort'||state==='unknown')break
      if(child.exitCode!==null)break
    }
    if(!started)throw Error('启动失败，请运行根目录中的 Diagnose-1.5.0-rc.2.cmd。')
  }
  if(!checkOnly&&process.platform!=='win32'){
    console.log('服务已启动。请用独立浏览器配置打开 '+url+'；不要复用日常资料。')
  }
  if(!checkOnly&&process.platform==='win32'){
    const chrome=[process.env.ProgramFiles,process.env.LOCALAPPDATA,process.env['ProgramFiles(x86)']]
      .filter(Boolean).map(root=>join(root,'Google','Chrome','Application','chrome.exe')).find(existsSync)
    if(!chrome)throw Error('未找到 Chrome。请在浏览器打开 '+url)
    const marker=join(profile,'.mathboard-rc-profile')
    if(process.env.MB_DESKTOP_PROMOTED==='1'){
      mkdirSync(profile,{recursive:true})
    }else if(!existsSync(marker)){
      mkdirSync(profile,{recursive:true})
      if(readdirSync(profile).length!==0)throw Error('浏览器配置目录已有其他内容。请选择候选目录中的全新目录。')
      writeFileSync(marker,'MathBoard 1.5 candidate profile\n',{flag:'wx',mode:0o600})
    }
    const homeUrl=url.includes('?')?url+'&view=home':url+'?view=home'
    const browser=spawn(chrome,['--app='+homeUrl,'--start-maximized','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check'],{detached:true,stdio:'ignore'})
    await new Promise((resolve,reject)=>{
      browser.once('spawn',resolve)
      browser.once('error',reject)
    })
    browser.unref()
    const iconScript=join(app,'win-taskbar-icon.ps1')
    const iconFile=join(app,'public','favicon.ico')
    if(existsSync(iconScript)&&existsSync(iconFile)){
      const psExe=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
      const launchCmd="Start-Process -FilePath $env:MB_PS_EXE -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',([char]34+$env:MB_ICON_SCRIPT+[char]34),'-IconPath',([char]34+$env:MB_ICON_FILE+[char]34))"
      spawnSync(psExe,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-Command',launchCmd],{
        windowsHide:true,stdio:'ignore',timeout:5000,
        env:{...process.env,MB_PS_EXE:psExe,MB_ICON_SCRIPT:iconScript,MB_ICON_FILE:iconFile}
      })
    }
    console.log('已请求 Chrome 打开 AI白板（CogBoard） '+version+' · '+url)
  }
}catch(error){
  console.error(error.message)
  if(!checkOnly&&process.platform==='win32'&&process.env.MB_NO_PAUSE!=='1')spawn('powershell.exe',['-NoProfile','-Command',"[void](New-Object -ComObject WScript.Shell).Popup($env:MB_LAUNCH_ERROR,0,'CogBoard',16)"],{windowsHide:true,env:{...process.env,MB_LAUNCH_ERROR:error.message}})
  process.exitCode=1
}
