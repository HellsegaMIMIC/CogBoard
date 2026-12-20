// Combinations are plain portable board files. No widget or global study state.
export const combinations=Object.freeze({
 geometry:'点集 → 凸包测量与分组成本',
 tensor:'约束 → 张量切片与展开秩',
 network:'张量网络与独立结果视图',
 transform:'局部变换与结果视图',
 inference:'序列条件 → 独立推理图',
 metric:'同一数值 → 两种度量',
 bounds:'同一分解 → 两条独立下界',
})
export function recoverySource(n,port,result){
 const src=result.atgInputs[n.id]?.[port]
 if(src===undefined)return
 const writable={
  T1:['tensor'],T2:[],T3:['left','right'],T4:['points','groups'],T5:['tensor','matrix'],
  T6:['a'],T7:['cost'],T8:['Y','Z','G','L'],T9:[],
 }
 if(!writable[n.tool]?.includes(port))return
 if(n.tool==='T8'&&src&&typeof src==='object'&&!Array.isArray(src)&&Array.isArray(src.values)){
  if(!src.shape?.length||src.values.length!==src.shape.reduce((a,b)=>a*b,1))return
  let i=0
  const at=d=>d===src.shape.length?src.values[i++]:Array.from({length:src.shape[d]},()=>at(d+1))
  return at(0)
 }
 if(port==='tensor'&&src&&typeof src==='object'&&!Array.isArray(src)){
  // A disconnected local copy is no longer a live certified construction.
  const {shared,...data}=src
  return data
 }
 return src
}
