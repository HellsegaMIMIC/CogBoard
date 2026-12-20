import {atgHtml,bindAtg} from './atg-ui.js'
import {portPanel} from './port-ui.js'
import {atgMode} from './tool-identity.js'
const result=(n,c)=>c.atg[n.id]??{error:c.errors[n.id]??c.error}
export const atgToolUI={
 fullBleed:true,bodyClass:'atg-body',badge:n=>n.tool,
 html:(n,{computed,toolContext})=>atgMode(n).modeStatus==='unknown'
  ?'<div class="atg-scroll"><p class="cg-identity-error" role="status">模式未识别。已保留原始配置和可识别连线，计算停用。</p></div>'
  :atgHtml(n,result(n,computed),toolContext),
 mount:(host,n,{computed,toolContext})=>{if(atgMode(n).modeStatus!=='unknown')bindAtg(host,n,result(n,computed),toolContext)},
 inspector:(n,{scene,computed,esc,cmd,cmds})=>portPanel(scene,n,computed)+
  Object.entries(n.inputSnapshots??{}).map(([port,v])=>'<small>本地副本 · '+esc(port)+' 来自 '+esc(v.label)+' / '+esc(v.from)+'，修订 '+v.revision+'</small>').join('')+
  (n.broken?.length?cmds(cmd('restoreAtg','确认改用本地参数','RefreshCcw')):'')+
  '<details id="atgAdvanced"><summary>高级 · 编辑完整配置</summary><small>仅编辑本地配置，不会改写连线源。应用后可撤销。</small><textarea id="atgConfig" spellcheck="false" aria-label="表达工具 JSON">'+esc(JSON.stringify(n.config,null,2))+'</textarea>'+cmds(cmd('applyAtgConfig','应用配置','Check'))+'</details>'
}
