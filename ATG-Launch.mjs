// Candidate launch, installation and diagnostics for a single isolated project.
import {spawnSync} from 'node:child_process'
import {launchSettings,managedState} from './Launch-Environment.mjs'

try {
 const [mode, option, value, ...rest]=process.argv.slice(2)
 const {app,url,version,port}=launchSettings()
 const installOptions=option==='--browser-only'&&!value?['--browser-only']:option==='--python'&&value?[option,value]:!option?[]:null
 const call=(file,args=[],env=process.env)=>{
  const result=spawnSync(process.execPath,[file,...args],{cwd:app,env,windowsHide:true,stdio:'inherit'})
  if(result.error)throw result.error
  if(result.status!==0)throw Error('操作未完成（'+file+'）。请阅读上方的错误。')
 }
 if(!rest.length&&mode==='--install'&&installOptions){
  call('install-env.mjs',installOptions)
 }else if(mode==='--stop'&&!option){
  call('stop.mjs')
 }else if(!option&&[undefined,'--status','--check','--diagnose','--diagnose-browser'].includes(mode)){
  const state=await managedState()
  const status=({
    free:'空闲',owned:'本目录正在运行',foreign:'被另一目录、旧版或其他程序占用',unknown:'状态不明，无法安全启动',differentPort:'本目录已在其他端口运行'
  })[state]
  console.log('AI白板（CogBoard） '+version+' · '+url+' · '+status)
  if(mode==='--diagnose')call('install-env.mjs',['--check'])
  else if(mode==='--diagnose-browser')call('install-env.mjs',['--start-check'],{...process.env,MB_DISABLE_PYTHON:'1'})
  else if(mode!=='--status'){
   if(!['free','owned'].includes(state))throw Error('无法在 '+port+' 安全启动；候选版不会占用日用端口或停止未知实例。可在原程序正常停止，或在本目录为候选另选空闲端口。')
   call('install-env.mjs',['--start-check'])
   await import('./Start-MathBoard.mjs')
  }
 }else{
  throw Error('用法：Start-1.5.0-rc.2.cmd [--check]；Install-1.5.0-rc.2.cmd [--browser-only]；Diagnose-1.5.0-rc.2.cmd [--status|--browser-only]；Stop-1.5.0-rc.2.cmd。')
 }
} catch(error) {
 console.error(error.message)
 process.exitCode=1
}
