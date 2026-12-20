// Ink v1. Raw samples never become math nodes. Only the display transform,
// bindings and reviewed references change when content is moved or revised.
// No dependence on the DOM until renderSelection; Node runs the same schema.
export const inkLimits=Object.freeze({strokes:20000,points:400000,perStroke:40000,
  annotations:2000,sources:1500,references:100000,bytes:30000000})
const uuid=prefix=>prefix+'-'+crypto.randomUUID()
const requireInk=(ok,why)=>{if(!ok)throw Error('手写 · '+why)}
const idOK=k=>typeof k==='string'&&/^[\w-]{1,70}$/.test(k)&&!['__proto__','prototype','constructor'].includes(k)
const number=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max
const list=(items,limit,min=0)=>Array.isArray(items)&&items.length>=min&&items.length<=limit
const keys=(v,allowed,label)=>{
  requireInk(v!=null&&Object.getPrototypeOf(v)===Object.prototype&&
    Object.keys(v).every(k=>allowed.includes(k)),label+' 格式或字段错误')
}
const boxOf=n=>[n.x,n.y,n.w,n.h]
const same=(a,b)=>a===b||a?.length===b?.length&&Array.isArray(a)&&a.every((x,i)=>x===b[i])
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const getNode=(s,key)=>s?.nodes?.find(n=>n.id===key)
export const emptyInk=()=>({version:1,strokes:[],sources:[],annotations:[]})
export function makeStroke(options={}){
 const {input='mouse',tool='pen'}=options, high=tool==='highlighter'
 return {id:uuid('s'),tool,input,author:'user',color:high?'#ffce39':'#20334b',
   width:high?18:2,opacity:high?.34:1,locked:false,transform:[1,1,0,0],points:[],...options}
}
export function transformStroke(st,dx=0,dy=0,scale=1,anchor=[0,0]){
 const [sx,sy,x,y]=st.transform
 return {...st,transform:[sx*scale, sy*scale, anchor[0]+(x-anchor[0])*scale+dx,anchor[1]+(y-anchor[1])*scale+dy]}
}
export function attachStroke(st,n){
 return {...st,attachment:{targetId:n.id,box:boxOf(n),review:false}}
}
export function detachStroke(st){
 const {attachment,...free}=st
 return free
}
export function copyStroke(st,dx=24,dy=24){
 return {...detachStroke(transformStroke(st,dx,dy)),id:uuid('s'),locked:false}
}
export function inkVisible(st,s){
 return !st.attachment||!s||getNode(s,st.attachment.targetId)?.hidden===false
}
// During pointer drag the target can already have its next layout, while
// the stored local frame still describes the old one. Apply it exactly once.
export function effective(st,scene){
 const a=st.attachment,n=a&&getNode(scene,a.targetId)
 if(!n)return st.transform
 const [x,y,w,h]=a.box
 if(n.x===x&&n.y===y&&n.w===w&&n.h===h)return st.transform
 const [sx,sy,tx,ty]=st.transform,rx=n.w/w,ry=n.h/h
 return [sx*rx,sy*ry,n.x+(tx-x)*rx,n.y+(ty-y)*ry]
}
export function strokePoints(st,scene){
 const [sx,sy,tx,ty]=effective(st,scene)
 return st.points.map(([x,y,t,p])=>[x*sx+tx,y*sy+ty,t,p])
}
const radius=(st,p,t)=>.5*st.width*Math.sqrt(t[0]*t[1])*(st.input==='pen'?.35+1.3*p:1)
const checkedPoints=new WeakMap()
const checkedStroke=new WeakMap()
const paths=new WeakMap()
function pointInfo(pts){
 const found=checkedPoints.get(pts)
 if(found)return found
 requireInk(list(pts,inkLimits.perStroke,1),'每笔需有 1–40000 个样本')
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,prev=0,maxP=0
 for(const a of pts){
   requireInk(list(a,4,4)&&number(a[0],-1e7,1e7)&&number(a[1],-1e7,1e7)&&
       number(a[2],prev,1e8)&&number(a[3],0,1),'样本坐标、相对时间顺序或压力无效')
   left=Math.min(left,a[0]);top=Math.min(top,a[1]);right=Math.max(right,a[0]);bottom=Math.max(bottom,a[1])
   prev=a[2];maxP=Math.max(maxP,a[3]); Object.freeze(a)
 }
 // Point rows contain finite numbers only. Their compact JSON is pure ASCII.
 Object.freeze(pts)
 const info={left,top,right,bottom,maxP,bytes:JSON.stringify(pts).length}
 checkedPoints.set(pts,info)
 return info
}
function expand(info,t,r){
 const x=info.left*t[0]+t[2]-r,y=info.top*t[1]+t[3]-r
 return {x,y,w:(info.right-info.left)*t[0]+r*2,h:(info.bottom-info.top)*t[1]+r*2}
}
export function strokeBounds(st,scene){
 const t=effective(st,scene)
 // Preview arrays may still be receiving pointer samples; only reuse boxes
 // for previously validated immutable arrays (no accidental preview freeze).
 let info=checkedPoints.get(st.points)
 if(!info){
   info={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity,maxP:0}
   for(const [x,y,,p] of st.points){
     info.left=Math.min(info.left,x);info.top=Math.min(info.top,y)
     info.right=Math.max(info.right,x);info.bottom=Math.max(info.bottom,y)
     info.maxP=Math.max(info.maxP,p)
   }
 }
 return expand(info,t,radius(st,info.maxP,t))
}
const union=(a,b)=>{
 if(!a)return b
 if(!b)return a
 const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y)
 return {x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y}
}
export function inkBounds(scene,ids){
 const filter=ids==null?null:ids instanceof Set?ids:new Set(ids)
 let b=null
 for(const st of scene.ink?.strokes??[]){
   if((!filter||filter.has(st.id))&&inkVisible(st,scene))b=union(b,strokeBounds(st,scene))
 }
 return b
}
const strokeFields=['id','points','tool','input','color','width','opacity','author','locked','transform','attachment']
function validateStroke(st){
 const cached=checkedStroke.get(st)
 if(cached)return cached
 keys(st,strokeFields,'笔画')
 requireInk(idOK(st.id)&&['pen','highlighter'].includes(st.tool)&&['pen','mouse','touch'].includes(st.input)&&
   st.author==='user'&&typeof st.locked==='boolean','笔画 ID、工具、输入类型、作者或锁定无效')
 requireInk(typeof st.color==='string'&&/^#[\da-f]{6}$/i.test(st.color)&&number(st.width,.1,100)&&
   number(st.opacity,.05,1),'笔画颜色、宽度或不透明度无效')
 const t=st.transform
 requireInk(list(t,4,4)&&number(t[0],1e-6,1e6)&&number(t[1],1e-6,1e6)&&number(t[2],-1e12,1e12)&&
   number(t[3],-1e12,1e12),'笔画变换不可逆或越界')
 if(Object.hasOwn(st,'attachment')){
   const a=st.attachment
   keys(a,['targetId','box','review'],'附着')
   requireInk(idOK(a.targetId)&&list(a.box,4,4)&&typeof a.review==='boolean','附着格式错误')
   Object.freeze(a.box);Object.freeze(a)
 }
 const info=pointInfo(st.points)
 const b=expand(info,t,radius(st,info.maxP,t))
 requireInk(b.x>=-1.01e7&&b.y>=-1.01e7&&b.x+b.w<=1.01e7&&b.y+b.h<=1.01e7,'笔画变换超出画布')
 // Cache only fully immutable, validated entries. Validation still checks IDs
 // and all cross-document references and counts on *every* transaction.
 Object.freeze(t); Object.freeze(st)
 const bytes=JSON.stringify({...st,points:[]}).length+info.bytes-2
 checkedStroke.set(st,bytes)
 return bytes
}
const encoder=new TextEncoder()
export function validateInk(scene){
 const ink=scene.ink
 if(!Object.hasOwn(scene,'ink')){
   requireInk(encoder.encode(JSON.stringify(scene)).byteLength<=inkLimits.bytes,'文档合计超过 30 MB，请减少图片或拆分文档')
   return scene
 }
 requireInk(scene.schemaVersion===2,'不支持在旧版格式中嵌入笔迹')
 keys(ink,['version','strokes','annotations','sources'],'墨水')
 requireInk(ink.version===1&&list(ink.strokes,inkLimits.strokes)&&list(ink.annotations,inkLimits.annotations)&&
   list(ink.sources,inkLimits.sources),'笔迹版本或数量超限（2 万笔、2000 条批注、1500 条转写）')
 const nodes=new Map(scene.nodes.map(n=>[n.id,n])), all=new Set([...nodes.keys(),...scene.edges.map(e=>e.id)])
 const ids=new Set(),targets=new Set()
 let samples=0,refs=0,bytes=Math.max(0,ink.strokes.length-1)
 for(const st of ink.strokes){
   bytes+=validateStroke(st)
   requireInk(!all.has(st.id),'笔画 ID 重复：'+st.id)
   all.add(st.id);ids.add(st.id)
   samples+=st.points.length
   requireInk(samples<=inkLimits.points,'总样本超过 40 万，请拆分白板')
   if(st.attachment){
     const target=nodes.get(st.attachment.targetId)
     requireInk(target&&same(st.attachment.box,boxOf(target)),'附着目标不存在或原始位置不一致')
   }
 }
 function checkRefs(group,empty=false){
   requireInk(list(group,inkLimits.strokes,empty?0:1),'缺少引用笔画')
   refs+=group.length
   requireInk(refs<=inkLimits.references,'笔画关系过多')
   requireInk(new Set(group).size===group.length&&group.every(key=>ids.has(key)),'笔画引用重复或失联')
 }
 for(const link of ink.sources){
   keys(link,['targetId','strokeIds','sourceRevision','confirmedBy','origin','status'],'转写来源')
   const target=nodes.get(link.targetId)
   requireInk(target&&['matrix','vector','formula'].includes(target.type)&&!targets.has(link.targetId),'转写目标不存在、重复或类型错误')
   targets.add(link.targetId)
   requireInk(link.confirmedBy==='user'&&['manual','ai'].includes(link.origin)&&['ok','lost','changed'].includes(link.status)&&
     Number.isSafeInteger(link.sourceRevision)&&number(link.sourceRevision,0,scene.revision),'转写确认记录无效')
   checkRefs(link.strokeIds,link.status==='lost')
   requireInk(link.status!=='lost'||!link.strokeIds.length,'来源丢失不应存在笔画引用')
 }
 for(const a of ink.annotations){
   keys(a,['id','strokeIds','kind','author','text','rect'],'批注')
   requireInk(idOK(a.id)&&!all.has(a.id)&&a.author==='ai'&&['question','highlight','arrow'].includes(a.kind),'批注 ID、来源或类型错误')
   all.add(a.id);checkRefs(a.strokeIds)
   requireInk(typeof a.text==='string'&&a.text.length<=240&&(a.kind!=='question'||a.text.trim().length>0)&&
    !/[\u0000-\u001f\u007f]/.test(a.text)&&!/<\s*(?:[a-z]|!|\?|\/)[^>]*>/i.test(a.text)&&!/(?:java|vb)script\s*:/i.test(a.text),'批注含非法文本或过长')
   if(Object.hasOwn(a,'rect')){
     const r=a.rect
     requireInk(list(r,4,4)&&r.every(x=>number(x,0,1))&&r[2]>0&&r[3]>0&&r[0]+r[2]<=1.00000001&&r[1]+r[3]<=1.00000001,'批注范围须位于被选笔迹之内')
   }
 }
 // Preserve the v1.3 import/export budget in UTF-8, with exact accounting
 // for the cached point rows and separators; never stringify the full tray on pen-up.
 bytes+=encoder.encode(JSON.stringify({...scene,ink:{...ink,strokes:[]}})).byteLength
 requireInk(bytes<=inkLimits.bytes,'文档合计超过 30 MB，请减少图片或拆分文档')
 return scene
}

// Keep relations out of numeric edges. Source links survive erasure as
// tombstones so a later ID reuse cannot silently restore the old assertion.
function prune(ink,nodes,changed=new Set()){
 const kept=new Set(ink.strokes.map(st=>st.id))
 const alive=key=>kept.has(key)
 const updated=l=>{
   const strokeIds=l.strokeIds.filter(alive)
   if(strokeIds.length!==l.strokeIds.length)return {...l,strokeIds,status:strokeIds.length?'changed':'lost'}
   if(l.status==='ok'&&strokeIds.some(id=>changed.has(id)))return {...l,status:'changed'}
   return l
 }
 const sources=ink.sources.filter(l=>nodes.has(l.targetId)).map(updated)
 const annotations=[]
 for(const a of ink.annotations){
   const strokeIds=a.strokeIds.filter(alive)
   if(strokeIds.length)annotations.push(a.strokeIds.length===strokeIds.length?a:{...a,strokeIds})
 }
 return {...ink,sources,annotations}
}
const nodeMap=s=>new Map(s.nodes.map(n=>[n.id,n]))
const lockMsg='笔迹已锁定。请先用套索解锁，再移动、缩放或删除附着对象。'
export function removeStrokes(scene,ids){
 if(!scene.ink)return
 const gone=new Set(ids)
 const strokes=scene.ink.strokes.filter(st=>{
   if(!gone.has(st.id))return true
   requireInk(!st.locked,lockMsg)
   return false
 })
 scene.ink=prune({...scene.ink,strokes},nodeMap(scene))
}
export function removeInkTargets(scene,gone){
 if(!scene.ink)return
 const strokes=scene.ink.strokes.map(st=>{
   if(!st.attachment||!gone.has(st.attachment.targetId))return st
   requireInk(!st.locked,lockMsg)
   return detachStroke({...st,transform:effective(st,scene)})
 })
 scene.ink=prune({...scene.ink,strokes},nodeMap({nodes:scene.nodes.filter(n=>!gone.has(n.id))}))
}
function sameStroke(a,b){
 if(a===b)return true
 return a.tool===b.tool&&a.input===b.input&&a.color===b.color&&a.width===b.width&&a.opacity===b.opacity&&
   same(a.transform,b.transform)&&a.attachment?.targetId===b.attachment?.targetId&&
   (a.points===b.points||a.points.length===b.points.length&&a.points.every((p,i)=>same(p,b.points[i])))
}
function changedLayout(a,b){
 if(!a||!b)return false
 // Reflow may alter the intended referent. Don't pretend that resizing or
 // replacing a matrix recomputes row addresses; these are geometric marks.
 if(a.w!==b.w||a.h!==b.h)return true
 return ['type','rows','values','orientation','text','latex','source','curves','expr','operation','step','initial','src','config','tool']
   .some(k=>a[k]!==b[k]&&JSON.stringify(a[k])!==JSON.stringify(b[k]))
}
export function syncInk(before,after){
 const original=before.ink
 if(!after.ink){
   requireInk(!original?.strokes.length,'无法丢弃整层笔迹，请通过套索删除')
   return after
 }
 const old=nodeMap(before),nodes=nodeMap(after), changed=new Set()
 const previous=new Map((original?.strokes??[]).map(st=>[st.id,st])),reviews=new Map()
 const strokes=after.ink.strokes.map(st=>{
   const prev=previous.get(st.id)
   previous.delete(st.id)
   const a=st.attachment
   if(a){
     const prevNode=old.get(a.targetId),n=nodes.get(a.targetId)
     if(!n){
       requireInk(prevNode,'附着目标不存在')
       st=detachStroke(st)
     }else{
       if(!reviews.has(n.id))reviews.set(n.id,changedLayout(prevNode,n))
       const review=a.review||reviews.get(n.id)
       if(!same(a.box,boxOf(n))||review!==a.review)
         st={...st,transform:effective(st,after),attachment:{...a,box:boxOf(n),review}}
       if(prev?.locked&&prevNode&&!prevNode.hidden&&n.hidden)requireInk(false,lockMsg)
     }
   }
   if(prev&&!sameStroke(prev,st)){
     requireInk(!prev.locked,lockMsg)
     changed.add(st.id)
   }
   return st
 })
 for(const prev of previous.values())requireInk(!prev.locked,lockMsg)
 after.ink=prune({...after.ink,strokes},nodes,changed)
 return after
}
export function inkForCopy(scene,keys){
 if(!scene.ink)return {}
 const targets=new Set(keys)
 const strokes=scene.ink.strokes.filter(st=>st.attachment&&targets.has(st.attachment.targetId))
 if(!strokes.length)return {}
 const refs=new Set(strokes.map(st=>st.id))
 const complete=a=>a.strokeIds.length&&a.strokeIds.every(k=>refs.has(k))
 return {ink:{version:1,strokes,annotations:scene.ink.annotations.filter(complete),
   sources:scene.ink.sources.filter(l=>targets.has(l.targetId)&&complete(l))}}
}
export function pasteInk(scene,objects,map,dx,dy){
 if(!objects.ink)return
 const ink=scene.ink??emptyInk(),ids=new Map()
 const strokes=objects.ink.strokes.map(st=>{
   const target=getNode(scene,map.get(st.attachment.targetId))
   requireInk(target,'复制缺少对应目标')
   const next=attachStroke(copyStroke(st,dx,dy),target)
   next.attachment.review=st.attachment.review
   ids.set(st.id,next.id)
   return next
 })
 const remap=l=>l.strokeIds.map(id=>ids.get(id))
 const annotations=objects.ink.annotations.map(a=>({...a,id:uuid('a'),strokeIds:remap(a)}))
 // A copied object must not acquire a new human-confirmation record for
 // samples in a different document. Keep existing local links only.
 const sources=objects.docId!==scene.docId?[]:objects.ink.sources.map(l=>({...l,targetId:map.get(l.targetId),strokeIds:remap(l)}))
 scene.ink={...ink,strokes:[...ink.strokes,...strokes],sources:[...ink.sources,...sources],annotations:[...ink.annotations,...annotations]}
}
export function inkSummary(scene){
 const ink=scene.ink??emptyInk()
 const attached=new Map()
 for(const s of ink.strokes){
   const k=s.attachment?.targetId
   if(k)attached.set(k,(attached.get(k)??0)+1)
 }
 return {version:1,strokeCount:ink.strokes.length,selectionCount:0,bounds:inkBounds(scene),
   sourceCount:ink.sources.length,annotationCount:ink.annotations.length,
   sources:ink.sources.slice(0,80).map(({strokeIds,...link})=>({...link,strokeCount:strokeIds.length})),
   attached:[...attached.entries()].slice(0,80).map(([targetId,strokeCount])=>({targetId,strokeCount})),
   truncated:ink.sources.length>80||attached.size>80,
   capabilities:['get_ink_selection','render_selection','annotate_ink','propose_transcription']}
}

// Geometry in world space. Distances are to segments, not event samples or
// bounding boxes, so a fast stylus may jump over a thin minus sign safely.
function pointDistance(p,a,b){
 const dx=b[0]-a[0],dy=b[1]-a[1],d=dx*dx+dy*dy
 const t=d?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d)):0
 return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)
}
const side=(p,a,b)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
function touches(a,b,c,d,r){
 if(Math.max(a[0],b[0])+r<Math.min(c[0],d[0])||Math.max(a[1],b[1])+r<Math.min(c[1],d[1])||
    Math.max(c[0],d[0])+r<Math.min(a[0],b[0])||Math.max(c[1],d[1])+r<Math.min(a[1],b[1]))return false
 if(side(a,c,d)*side(b,c,d)<0&&side(c,a,b)*side(d,a,b)<0)return true
 return pointDistance(a,c,d)<=r||pointDistance(b,c,d)<=r||pointDistance(c,a,b)<=r||pointDistance(d,a,b)<=r
}
function inside([x,y],poly){
 let result=false
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
   const [a,b]=poly[i],[c,d]=poly[j]
   if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)result=!result
 }
 return result
}
export function eraserHit(st,a,b=a,r=0,scene){
 const box=strokeBounds(st,scene)
 if(Math.max(a[0],b[0])+r<box.x||Math.max(a[1],b[1])+r<box.y||
    Math.min(a[0],b[0])-r>box.x+box.w||Math.min(a[1],b[1])-r>box.y+box.h)return false
 const pts=strokePoints(st,scene),t=effective(st,scene)
 for(let i=0;i<pts.length;i++){
   const p=pts[i],q=pts[i+1]??p
   if(touches(a,b,p,q,r+radius(st,Math.max(p[3],q[3]),t)))return true
 }
 return false
}
export function lassoHit(st,poly,scene,tolerance=0){
 if(!poly.length)return false
 if(poly.length<=2)return eraserHit(st,poly[0],poly.at(-1),tolerance,scene)
 const pts=strokePoints(st,scene),t=effective(st,scene)
 if(inside(pts[0],poly))return true
 for(let i=0;i<pts.length;i++){
   const p=pts[i],q=pts[i+1]??p
   const r=radius(st,Math.max(p[3],q[3]),t)+tolerance
   for(let j=0,k=poly.length-1;j<poly.length;k=j++)
     if(touches(poly[j],poly[k],p,q,r))return true
 }
 return false
}

// Round only the serialized path, never the model. One filled outline per
// gesture applies highlighter alpha exactly once, even across retraced lines.
const fmt=n=>String(Math.round(n*1000)/1000)
const xy=(x,y)=>fmt(x)+' '+fmt(y)
function dot(x,y,r){
 const a='A'+xy(r,r)+' 0 1 0 '
 return 'M'+xy(x-r,y)+a+xy(x+r,y)+a+xy(x-r,y)+'Z'
}
function outline(curve){
 if(!curve.length)return ''
 if(curve.length===1)return dot(...curve[0])
 const left=[],right=[]
 for(let i=0;i<curve.length;i++){
   const [x,y,r]=curve[i],a=curve[i-1]??curve[i],b=curve[i+1]??curve[i]
   const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy)||1
   const xx=-dy*r/length,yy=dx*r/length
   left.push(xy(x+xx,y+yy));right.push(xy(x-xx,y-yy))
 }
 const cap=r=>'A'+xy(r,r)+' 0 0 0 '
 return 'M'+left.join('L')+cap(curve.at(-1)[2])+right.reverse().join('L')+cap(curve[0][2])+left[0]+'Z'
}
export function strokePath(st,scene,preview=false){
 const t=effective(st,scene)
 const cache=!preview&&paths.get(st)
 if(cache&&cache.points===st.points&&cache.len===st.points.length&&cache.width===st.width&&cache.input===st.input&&same(cache.t,t))
   return cache.d
 const raw=[]
 for(const p of st.points){
   const x=p[0]*t[0]+t[2],y=p[1]*t[1]+t[3],r=radius(st,p[3],t)
   const last=raw.at(-1)
   if(last&&x===last[0]&&y===last[1])last[2]=Math.max(last[2],r)
   else raw.push([x,y,r])
 }
 // Retain isolated dots, exact ends, signs, brackets, cusps and corners.
 // Only soften mild hand jitter; reverse turns get two round joins.
 let curve=[],d=''
 for(let i=0;i<raw.length;i++){
   const a=raw[i-1],p=raw[i],b=raw[i+1]
   if(a&&b){
     const cos=((p[0]-a[0])*(b[0]-p[0])+(p[1]-a[1])*(b[1]-p[1]))/(dist(p,a)*dist(p,b))
     if(cos<.2){curve.push(p);d+=outline(curve);curve=[p];continue}
     if(cos>.6){
       const dx=(a[0]+b[0]-2*p[0])*.14,dy=(a[1]+b[1]-2*p[1])*.14
       const c=Math.min(1,p[2]*.2/(Math.hypot(dx,dy)||1))
       curve.push([p[0]+dx*c,p[1]+dy*c,p[2]]);continue
     }
   }
   curve.push(p)
 }
 d+=outline(curve)
 if(!preview)paths.set(st,{points:st.points,len:st.points.length,width:st.width,input:st.input,t:[...t],d})
 return d
}

function annotationGeometry(scene,a){
 const base=inkBounds(scene,a.strokeIds)
 if(!base)return null
 const [x,y,w,h]=a.rect??[0,0,1,1]
 return {x:base.x+x*base.w,y:base.y+y*base.h,w:w*base.w,h:h*base.h}
}
function labelLines(text){
 const lines=[]
 let row='',size=0
 for(const ch of text){
   const width=ch.charCodeAt(0)<128?8.5:15
   if(size+width>240){lines.push(row);row='';size=0}
   row+=ch;size+=width
 }
 if(row)lines.push(row)
 return lines
}
// The callout is not a replacement for underlying work. Try a small, fixed
// set of nearby slots in world coordinates (first around the mark, then
// around any card it points into). Nothing in the document moves. The
// connector always starts on the original rectangle, including after drag.
function placeQuestion(scene,b,lines){
 const w=Math.min(272,Math.max(150,26+Math.max(0,...lines.map(row=>[...row].reduce((n,c)=>n+(c.charCodeAt(0)<128?8.5:15),0)))))
 const h=33+20*lines.length
 const obstacles=scene.nodes.filter(n=>!n.hidden)
 const area=(p,r)=>Math.max(0,Math.min(p.x+p.w,r.x+r.w+7)-Math.max(p.x,r.x-7))*
                      Math.max(0,Math.min(p.y+p.h,r.y+r.h+7)-Math.max(p.y,r.y-7))
 let host=b
 for(const n of obstacles)if(area(b,n)>0)host=union(host,n)
 for(const st of scene.ink.strokes)if(inkVisible(st,scene))obstacles.push(strokeBounds(st,scene))
 const candidates=box=>[
   {x:box.x+box.w+18,y:b.y-7,w,h},
   {x:box.x-w-18,y:b.y-7,w,h},
   {x:b.x,y:box.y+box.h+18,w,h},
   {x:b.x,y:box.y-h-18,w,h}]
 const closest=(p,lo,k)=>Math.max(p[lo],Math.min(p[lo]+p[k],b[lo]+b[k]/2))
 const score=r=>obstacles.reduce((sum,n)=>sum+area(r,n),0)
 let best,weight=Infinity
 for(const label of [...candidates(b),...(b===host?[]:candidates(host))]){
   const x=closest(label,'x','w'),y=closest(label,'y','h')
   const x0=Math.max(b.x,Math.min(b.x+b.w,x)),y0=Math.max(b.y,Math.min(b.y+b.h,y))
   const length=Math.hypot(x0-x,y0-y)
   const inheritedClip=(b.x>=0&&label.x<0?60:0)+(b.y>=0&&label.y<0?60:0)
   const cost=score(label)+.1*length+inheritedClip
   if(cost<weight){best={...label,leader:'M'+xy(x0,y0)+'L'+xy(x,y)};weight=cost}
   if(weight<=1.80001)break
 }
 return best
}
function annotationLayout(scene,a){
 const b=annotationGeometry(scene,a)
 if(!b)return null
 const question=a.kind==='question'
 const lines=question?labelLines(a.text):[]
 const label=question?placeQuestion(scene,b,lines):null
 return {b,lines,label}
}
export function annotationBounds(scene,a){
 const data=annotationLayout(scene,a)
 if(!data)return null
 const {b,label}=data
 return union({x:b.x-12,y:b.y-12,w:b.w+24,h:b.h+24},label)
}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;')
export function annotationSvg(scene,a){
 const data=annotationLayout(scene,a)
 if(!data)return ''
 const {b,lines,label}=data
 const box='x="'+(b.x-4)+'" y="'+(b.y-4)+'" width="'+(b.w+8)+'" height="'+(b.h+8)+'" rx="4"'
 if(a.kind==='highlight')return '<rect '+box+' fill="#f9c348" fill-opacity=".28" stroke="#ba7900" stroke-width="1.3"/>'
 if(a.kind==='arrow'){
   const x=b.x,y=b.y+b.h
   return '<path d="M'+xy(b.x+b.w,b.y)+'L'+xy(x,y)+'m2 -10l-2 10 10 -2" stroke="#a75213" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
 }
 const {x,y,w,h}=label
 return '<rect '+box+' fill="none" stroke="#6756b4" stroke-width="1.5" stroke-dasharray="4 3"/>'+
   '<path d="'+label.leader+'" stroke="#6756b4" fill="none"/>'+
   '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="8" fill="#f5f2ff" stroke="#8c7bd7"/>'+
   '<text x="'+(x+12)+'" y="'+(y+18)+'" font-size="11" font-weight="700" fill="#574397">AI · 追问</text>'+
   lines.map((l,i)=>'<text x="'+(x+12)+'" y="'+(y+39+i*20)+'" font-size="14" fill="#342763">'+esc(l)+'</text>').join('')
}

// Only selected paths ever reach this new canvas. No board thumbnail, page
// capture, annotations or object cards can be revealed by rectangle overlap.
export function renderSelection(scene,ids,{maxSize=1536,pad=20}={}){
 const selected=new Set(ids)
 requireInk(selected.size>0&&number(maxSize,64,2048)&&Number.isInteger(maxSize)&&number(pad,2,maxSize/3),'选区图像尺寸无效')
 const group=(scene.ink?.strokes??[]).filter(st=>selected.has(st.id)&&inkVisible(st,scene))
 requireInk(group.length===selected.size,'选区已失效，请重新选择可见笔画')
 const bounds=inkBounds(scene,selected)
 const scale=Math.min(8,(maxSize-2*pad)/Math.max(bounds.w,bounds.h))
 const width=Math.min(maxSize,Math.ceil(bounds.w*scale+pad*2)),height=Math.min(maxSize,Math.ceil(bounds.h*scale+pad*2))
 const origin=[bounds.x-pad/scale,bounds.y-pad/scale]
 const canvas=document.createElement('canvas')
 canvas.width=width;canvas.height=height
 const g=canvas.getContext('2d')
 requireInk(g,'无法创建选区预览')
 g.fillStyle='#ffffff';g.fillRect(0,0,width,height)
 g.setTransform(scale,0,0,scale,-origin[0]*scale,-origin[1]*scale)
 for(const st of group){
   g.fillStyle=st.color;g.globalAlpha=st.opacity;g.fill(new Path2D(strokePath(st,scene)))
 }
 return {dataUrl:canvas.toDataURL('image/png'),width,height,bounds,scale,origin}
}
