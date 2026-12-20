import {computeCard,computePanel,mountComputeEditor,mathName,engineBadge,makeQuickMath} from './compute-ui.js'
import {mathStart} from './math.js'
import {engineInfo,engineEvidence} from './engine.js'
import {byId,rowsFor} from './core.js'
function signature(n,{scene,computed}){
 if(n.type!=='functionPlot')return
 const pending=[n.id],seen=new Set(),parts=[]
 while(pending.length){
  const id=pending.pop();if(seen.has(id))continue
  seen.add(id);const current=byId(scene,id)
  parts.push([id,current?.source,current?.symbol,current?.parameter,computed.values[id]])
  for(const dep of computed.dependencies)if(dep.to.startsWith(id+'.')){
   parts.push([dep.to,dep.from]);pending.push(dep.from.split('.')[0])
  }
 }
 return parts
}
const make=type=>({
 html:(n,{computed,scene})=>computeCard(n,computed,scene)??'',
 inspector:(n,{computed,scene,cmds,cmd,field})=>computePanel(scene,n,computed)+cmds(cmd('edit','编辑内容','Pencil'))+
   (n.type==='vectorPlot'&&n.v?.length===2&&n.v.every(Number.isFinite)&&!scene.edges.some(e=>e.kind==='data'&&e.to===n.id+'.vector')?
   '<div class="fields">'+field('vx',n.v[0],'x')+field('vy',n.v[1],'y')+'</div><small>拖动圆点可改变二维输入向量。</small>':''),
 title:mathName,titleBadge:r=>engineBadge(r,true),signature,edit:mountComputeEditor,quick:makeQuickMath,
 start:(ev,n,api)=>mathStart(ev,n,rowsFor(api.scene,n),api.element,api),
 change(n,key,v){if(key==='vx'||key==='vy'){n.v[key==='vx'?0:1]=v;return true}}
})
export {engineInfo,engineEvidence,makeQuickMath}
export const mathToolUI=Object.fromEntries(['matrix','vector','scalar','function','calculation','vectorPlot','functionPlot','science'].map(k=>[k,make(k)]))
