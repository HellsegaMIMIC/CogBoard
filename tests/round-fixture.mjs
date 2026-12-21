import {node,empty,validate} from '../app/public/core.js'
import {manifest,directory,atgEntryConfig} from '../app/public/tool-manifest.js'
import {standaloneAtg} from '../app/public/atg-runtime.js'
import {ensureTools} from '../app/public/tool-catalog.js'

export async function roundFixture(){
 const entries=[...directory,...manifest.filter(d=>d.hiddenInCatalog)]
 await ensureTools([...new Set(entries.map(d=>d.type))])
 const doc=empty('工具显示检查')
 const fields={
  image:{src:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='},
  waveform:{snapshot:{channel:'x',timeUnit:'ms',valueUnit:'V',samples:[[0,0],[1,1],[2,0]],source:{kind:'synthetic',name:'布局测试',runId:'layout',importedAt:new Date().toISOString()}}},
  snapshot:{sample:{type:'scalar',value:2,shape:[1,1],revision:0,source:'scalar.value'}},
  rc:{ltspice:true,ltResults:[]},circuitBench:{ltspice:true,ltResults:[]},circuit3d:{ltspice:true}
 }
 const groups=[]
 for(let i=0;i<entries.length;i++){
  const d=entries[i],g=Math.floor(i/4)
  const extra=d.variant?{tool:d.variant,config:atgEntryConfig(d.id,standaloneAtg(d.variant))}:fields[d.type]
  const n=node(d.type,g*1900+(i%2)*810,(Math.floor(i/2)%2)*565,{id:d.id,...extra})
  doc.nodes.push(n);(groups[g]??=[]).push(n)
 }
 validate(doc)
 return {doc,groups}
}
