// Authorize by a user action, never by document content or discovery metadata.
export function editableScope(current,mode='selection'){
 const selected=new Set(current.selection||[]),ns=current.nodes.filter(n=>selected.has(n.id)&&!n.locked&&!n.hidden);
 if(mode==='selection'&&!ns.length)throw Error('请先选中至少一个未锁定对象');
 return {docId:current.docId,mode,ids:new Set(ns.map(n=>n.id)),bbox:ns.length?[
    Math.min(...ns.map(n=>n.x)),Math.min(...ns.map(n=>n.y)),
    Math.max(...ns.map(n=>n.x+n.w)),Math.max(...ns.map(n=>n.y+n.h))
 ]:null};
}
const deny=(msg)=>{throw Object.assign(Error(msg),{code:'SCOPE_DENIED'})};
const endpoint=v=>typeof v==='string'?v.split('.')[0]:null;
const inside=(scope,x,y,w=0,h=0)=>scope.bbox&&[x,y,w,h].every(Number.isFinite)&&w>=0&&h>=0&&x>=scope.bbox[0]&&x+w<=scope.bbox[2]&&y>=scope.bbox[1]&&y+h<=scope.bbox[3];
export function guardScope(scope,state,batch,plan=null){
 if(!scope||scope.docId!==state.docId)deny('当前白板没有编辑授权。请由用户先授权当前选区。');
 if(scope.mode==='document')return true
 const allowed=new Set(scope.ids),edges=new Map((state.edges||[]).map(e=>[e.id,e]));
 function check(id){if(!allowed.has(id))deny('操作超出已授权选区：'+String(id))}
 for(const op of batch.ops||[]){
  if(op.op==='annotate_ink')continue; // separate ink selection grant is still mandatory
  if(op.op==='create'){
   if(!inside(scope,op.x,op.y,op.w??0,op.h??0))deny('新对象不在已授权选区范围内');
   allowed.add(op.id);continue
  }
  if(op.op==='connect'){check(endpoint(op.from));check(endpoint(op.to));continue}
  if(op.op==='disconnect'){
   const e=edges.get(op.id);
   if(!e)deny('未找到授权范围内的连线');
   check(endpoint(e.from));check(endpoint(e.to));continue
  }
  if(op.op==='select'||op.op==='focus'){for(const id of op.ids||[])check(id);continue}
  check(op.id);
  if(op.op==='move'){const n=state.nodes.find(n=>n.id===op.id);if(!inside(scope,op.x,op.y,n?.w??0,n?.h??0))deny('目标位置超出已授权选区');}
  if(op.op==='update'&&['x','y','w','h'].some(k=>k in (op.changes??{}))){
   const n=state.nodes.find(n=>n.id===op.id);
   if(!inside(scope,op.changes.x??n?.x,op.changes.y??n?.y,op.changes.w??n?.w,op.changes.h??n?.h))deny('目标位置超出已授权选区');
  }
  if(op.op==='delete')for(const e of edges.values()){
   if(endpoint(e.from)===op.id)check(endpoint(e.to));
   if(endpoint(e.to)===op.id)check(endpoint(e.from));
  }
 }
 if(plan){
  const previously=new Set(state.nodes.map(n=>n.id));
  for(const id of plan.changedIds??[])if(previously.has(id))check(id);
  for(const n of plan.scene.nodes)if(!previously.has(n.id)&&!inside(scope,n.x,n.y,n.w,n.h))deny('排版后的新对象超出已授权选区');
 }
 return true
}
