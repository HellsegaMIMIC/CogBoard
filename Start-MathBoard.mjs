import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {join} from 'node:path'
import {existsSync,mkdirSync,readdirSync,writeFileSync} from 'node:fs'
import {launchSettings,managedState} from './Launch-Environment.mjs'

const {app,url,port,profile,version}=launchSettings()
const checkOnly=process.argv.includes('--check')

async function ready(){
  const state=await managedState()
  if(state==='owned')return true
  if(state==='free')return false
  throw Error('端口 '+port+' 不能确认由本目录拥有，未打开浏览器。请运行 Diagnose-1.5.0-rc.2.cmd --status。')
}
try{
  if(!await ready()){
    const child=spawn(process.execPath,['server.mjs'],{
      cwd:app,env:{...process.env,PORT:String(port),MB_MANAGED:'1',MB_AUTO_UPDATE:process.env.MB_AUTO_UPDATE??'1'},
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
