import {toolFor,toolDescriptor,MissingTool} from './tool-catalog.js'
const ready=new Map(),pending=new Map()
export const toolUI=type=>ready.get(type)
export function ensureToolUI(types){
 return Promise.all([...new Set(types)].map(type=>{
  if(toolDescriptor(type)?.group==='basic'||ready.has(type))return ready.get(type)
  if(!toolFor(type)?.loadUI)return undefined
  if(!pending.has(type))pending.set(type,Promise.resolve().then(()=>toolFor(type).loadUI()).then(ui=>{
   if(!ui||typeof ui.html!=='function')throw Error('缺少显示接口')
   ready.set(type,ui);return ui
  }).catch(e=>{throw new MissingTool(type,'界面模块：'+e.message)}).finally(()=>pending.delete(type)))
  return pending.get(type)
 }))
}
