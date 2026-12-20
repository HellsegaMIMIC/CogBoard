// Historical receipt only. This never creates edges, groups, or tool capabilities.
const templateId=/^[a-z0-9][a-z0-9-]{0,69}$/
const batchId=/^exp-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const nodeId=/^[A-Za-z0-9_-]{1,70}$/
const blockedId=new Set(['__proto__','prototype','constructor'])
export function validateOrigin(node,assert,text){
 const r=node.experimentOrigin
 if(r===undefined)return
 assert(r&&Object.getPrototypeOf(r)===Object.prototype,'实验来源必须为普通对象')
 assert(Object.keys(r).every(k=>['template','batch','title','owner'].includes(k)),'实验来源含未知字段')
 assert(typeof r.template==='string'&&templateId.test(r.template)&&!blockedId.has(r.template),'实验模板标识无效')
 assert(typeof r.batch==='string'&&batchId.test(r.batch),'实验批次标识无效')
 text(r.title,100,'实验来源标题');assert(r.title.trim(),'实验来源缺标题')
 if(r.owner!==undefined)assert(node.type==='externalSource'&&typeof r.owner==='string'&&nodeId.test(r.owner)&&!blockedId.has(r.owner),'实验来源模型标识无效')
}
export function validateBatches(nodes,assert){
 const seen=new Map()
 for(const n of nodes){
  const r=n.experimentOrigin;if(!r)continue
  const key=r.template+'\n'+r.title, old=seen.get(r.batch)
  assert(!old||old===key,'同一实验批次的模板或标题不一致')
  seen.set(r.batch,key)
 }
}
export const newExperimentBatch=()=> 'exp-'+crypto.randomUUID()
export const makeOrigin=(template,title)=>({template,batch:newExperimentBatch(),title})
export function markExperiment(nodes,origin,ownerForSource){
 for(const n of nodes)n.experimentOrigin={
  template:origin.template,batch:origin.batch,title:origin.title,
  ...(n.id===ownerForSource?.source?{owner:ownerForSource.id}:{})
 }
 return nodes
}
export function retainCompleteOrigins(from,subset){
 const full=new Map(), chosen=new Map()
 for(const n of from){const r=n.experimentOrigin;if(r)full.set(r.batch,(full.get(r.batch)||0)+1)}
 for(const n of subset){const r=n.experimentOrigin;if(r)chosen.set(r.batch,(chosen.get(r.batch)||0)+1)}
 for(const n of subset){const r=n.experimentOrigin;if(r&&(chosen.get(r.batch)<2||chosen.get(r.batch)!==full.get(r.batch)))delete n.experimentOrigin}
}
export function remapOrigin(node,ids,batches){
 const r=node.experimentOrigin;if(!r)return
 if(!batches.has(r.batch))batches.set(r.batch,newExperimentBatch())
 r.batch=batches.get(r.batch)
 if(r.owner!==undefined){
  if(ids.has(r.owner))r.owner=ids.get(r.owner)
  else delete r.owner
 }
}
