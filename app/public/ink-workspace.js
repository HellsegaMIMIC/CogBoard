// Transient input and selection belong to the active browser, not to the
// document or the MCP grant. Committed paths share the ordinary scene and
// history. All coordinates below are world coordinates except explicit CSS px.
import {$,esc,ic,element} from './view.js'
import {byId,assert} from './core.js'
import {makeStroke,inkBounds,strokePath,inkVisible,strokeBounds,eraserHit,lassoHit,transformStroke,attachStroke,detachStroke,copyStroke,removeStrokes,annotationSvg} from './ink.js'
const palette=['#172d4e','#be3647','#2362bb','#107c67','#ffca28']
const shadeNames=['墨蓝','胭红','群青','松绿','明黄']
const modes={draw:'普通笔',highlight:'荧光笔',eraser:'整笔橡皮',lasso:'套索',attach:'附着'}
const thickness={pen:[2,3.75,6],highlighter:[10,18,30]}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const touchRadius=9
const ns='http://www.w3.org/2000/svg'
function shape(tag,attrs){
 const n=document.createElementNS(ns,tag)
 for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v)
 return n
}
const intersects=(a,b)=>a.x+a.w>=b.x&&a.x<=b.x+b.w&&a.y+a.h>=b.y&&a.y<=b.y+b.h
const groupBox=(a,b,r)=>({x:Math.min(a[0],b[0])-r,y:Math.min(a[1],b[1])-r,w:Math.abs(a[0]-b[0])+2*r,h:Math.abs(a[1]-b[1])+2*r})
const bands=pts=>{
 let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity
 for(const p of pts){x=Math.min(p[0],x);y=Math.min(p[1],y);r=Math.max(r,p[0]);b=Math.max(b,p[1])}
 return {x,y,w:r-x,h:b-y}
}
const svgPath=(st,s)=>shape('path',{'data-stroke-id':st.id,fill:st.color,opacity:st.opacity,d:strokePath(st,s)})
function savedPens(){
 const pen={color:palette[0],level:1},highlighter={color:palette[4],level:2}
 try{
  const v=JSON.parse(localStorage.getItem('mathboard.ink.v1.pens'))
  if([v.pen,v.highlighter].every(p=>palette.includes(p.color)&&[1,2,3].includes(p.level)))return v
 }catch{}
 return {pen,highlighter}
}
export function mountInk({scene,deviceBusy,playing,world,local,camera,queueSave,toast,guard,edit,selectTool,panHeld,changed,focusObject,focusStrokes,share,transcribe}){
 const board=$('board'),shield=$('ink-shield'),tray=$('ink-tray'),preview=$('ink-preview'),cursor=$('ink-cursor')
 const pens=savedPens(),views=new Map(),contacts=new Map()
 let mode=null,selected=new Set(),clip=[],finger=false,pinching=null,active=null,raf=0,hot=null
 const strokes=()=>scene().ink?.strokes??[]
 const visible=()=>strokes().filter(st=>inkVisible(st,scene()))
 const selection=()=>strokes().filter(st=>selected.has(st.id))
 const notes=()=>scene().ink?.annotations.filter(a=>a.strokeIds.some(k=>selected.has(k)))??[]
 const links=()=>scene().ink?.sources.filter(a=>a.strokeIds.some(k=>selected.has(k)))??[]
 const ids=()=>[...selected]
 const busy=()=>!!(active||contacts.size)
 const canWrite=()=>assert(!playing(),'RC 正在播放，请先暂停，再操作笔迹')
 const locked=()=>selection().some(st=>st.locked)
 const unlocked=()=>assert(!locked(),'所选笔迹包含锁定项，请先解锁')
 const penKind=()=>mode==='highlight'?'highlighter':'pen'
 const styles=()=>pens[penKind()]
 const at=ev=>world(local(ev))
 const styleNames=['细','中','粗']
 $('ink-palette').innerHTML=palette.map((color,i)=>'<button data-ink-color="'+color+'" title="'+shadeNames[i]+'" aria-label="'+shadeNames[i]+'"><span style="background:'+color+'"></span></button>').join('')
 $('ink-widths').innerHTML=styleNames.map((n,i)=>'<button data-ink-width="'+(i+1)+'" title="'+n+'笔" aria-label="'+n+'笔"><span style="height:'+(i*2+1.5)+'px"></span></button>').join('')
 function box(s=scene()){
  const el=$('ink-box')
  if(!selected.size||!['lasso','attach'].includes(mode)){el.hidden=true;return}
  const b=inkBounds(s,selected)
  if(!b){el.hidden=true;return}
  const {x,y,zoom:z}=s.viewport
  Object.assign(el.style,{left:(x+b.x*z-5)+'px',top:(y+b.y*z-5)+'px',width:(b.w*z+10)+'px',height:(b.h*z+10)+'px'})
  el.toggleAttribute('data-locked',locked());el.hidden=false
 }
 function bar(){
  tray.hidden=shield.hidden=!mode
  $('ink-pen').setAttribute('aria-pressed',String(!!mode))
  cursor.hidden=true
  if(!mode){box();return}
  shield.dataset.mode=mode
  $('tip').textContent=mode==='attach'?'点击要附着的卡片 · Esc 取消':mode==='lasso'?(selected.size?'拖动选区 · 拖右下角缩放 · Esc 返回选择':'圈住要操作的几笔 · Shift 追加'):mode==='eraser'?'整笔擦除 · 拖过多笔一次撤销':'手写 · 空格平移 · Q 套索 · Esc 退出'
  for(const k of ['draw','highlight','eraser','lasso'])$('ink-'+k).setAttribute('aria-pressed',String(mode===k))
  $('ink-touch').setAttribute('aria-pressed',String(finger))
  $('ink-touch').querySelector('span').textContent=finger?'手指书写':'手指导航'
  const chosen=selection(),first=chosen[0],lockedSome=locked(),source=links()
  const attached=chosen.filter(st=>st.attachment),target=byId(scene(),attached[0]?.attachment.targetId)
  $('ink-selection').hidden=!chosen.length
  $('ink-count').textContent=chosen.length+' 笔'+(lockedSome?' · 已锁':'')
  $('ink-lock').textContent=lockedSome?'解锁':'锁定'
  $('ink-locate').hidden=$('ink-detach').hidden=!target
  if(target){
    const review=attached.some(st=>st.attachment.review),more=attached.some(st=>st.attachment.targetId!==target.id)
    $('ink-locate').textContent=(review?'复核 · ':'定位 · ')+target.name.slice(0,9)+(more?' 等':'')
    $('ink-locate').title=attached.length+' 笔附着到 '+target.name+(review?'；对象已重排，请复核原落点':'')
  }
  $('ink-attach').textContent=mode==='attach'?'取消附着':'附着到对象'
  $('ink-link-target').hidden=!source.length
  $('ink-link-target').textContent=source.some(v=>v.status==='changed')?'原迹已改 · 转写对象':'转写对象'
  $('ink-notes').hidden=!notes().length
  $('ink-notes').textContent='AI 批注 '+notes().length
  for(const k of ['attach','detach','delete'])$('ink-'+k).disabled=lockedSome
  const config=styles()
  for(const b of $('ink-palette').children){
    const activeColor=first?chosen.every(st=>st.color===b.dataset.inkColor):config.color===b.dataset.inkColor
    b.setAttribute('aria-pressed',String(activeColor));b.disabled=lockedSome
  }
  for(const b of $('ink-widths').children){
    const i=+b.dataset.inkWidth
    b.setAttribute('aria-pressed',String(first?chosen.every(st=>st.width===thickness[st.tool][i-1]):config.level===i))
    b.disabled=lockedSome
  }
  box()
 }
 function styleChange(color,level){
  if(selected.size){
   mutate(st=>({...st,...(color?{color}:{width:thickness[st.tool][level-1]})}))
  }else{
   if(!['draw','highlight'].includes(mode))activate('draw')
   if(color)styles().color=color
   else styles().level=level
   try{localStorage.setItem('mathboard.ink.v1.pens',JSON.stringify(pens))}catch{}
   bar()
  }
 }
 function markChosen(){
  for(const [key,entry] of views)if(entry.path.hasAttribute('data-selected')!==selected.has(key))entry.path.toggleAttribute('data-selected',selected.has(key))
 }
 function select(arr,quiet=false){
  selected=new Set(arr)
  markChosen();bar()
  if(!quiet)changed()
 }
 function activate(k){
  if(deviceBusy())return
  cancel()
  if(k!=='attach'&&k!=='lasso')select([],true)
  if(k==='attach')unlocked()
  mode=k
  selectTool(k?'ink':'select')
  bar();changed()
  board.focus({preventScroll:true})
 }
 function leave(){
  if(!mode)return
  cancel();mode=null;select([],true);bar();changed()
 }
 function reset(){
  cancel();mode=null;clip=[];select([],true);bar()
 }
 // Single-stroke commit: the world layer already contains all earlier
 // paths in order. No full SVG rebuild or index scan for a newly written dot.
 const summary=document.createElement('button')
 summary.id='ink-summary'
 summary.title='定位并套索选择所有可见笔迹'
 summary.hidden=true
 $('left').append(summary)
 summary.onclick=guard(()=>{
  if(!deviceBusy()&&!busy()){
    const all=visible().map(st=>st.id)
    if(!all.length)return toast('笔迹随对象隐藏，请先从图层显示目标')
    activate('lasso');select(all);focusStrokes(all)
  }
 })
 function updateSummary(){
  const ink=scene().ink
  summary.hidden=!ink?.strokes.length
  if(summary.hidden)return
  summary.textContent='手稿  ·  '+ink.strokes.length+' 笔'+(ink.annotations.length?'    /    '+ink.annotations.length+' 条批注':'')
 }
 function append(st){
  const path=svgPath(st,scene())
  $('ink-strokes').append(path)
  views.set(st.id,{st,path,frame:''})
  updateSummary()
 }
 function annotations(s){
  const arr=s.ink?.annotations??[]
  const layer=$('ink-annotations')
  if(!arr.length&&!layer.childElementCount)return
  layer.innerHTML=arr.map(a=>'<g data-annotation="'+a.id+'">'+annotationSvg(s,a)+'</g>').join('')
 }
 // Reuse all unchanged paths. Reprojection of a card needs only its own
 // attachments. One stroke never reconstructs the rest of the drawing.
 function paint(s=scene(),drag=false){
  const all=s.ink?.strokes??[],alive=new Set()
  const parent=$('ink-strokes')
  let tip=parent.firstElementChild
  for(const st of all){
   const key=st.id,entry=views.get(key)
   alive.add(key)
   if(drag&&!st.attachment&&!selected.has(key))continue
   if(!inkVisible(st,s)){
    if(entry){if(entry.path===tip)tip=tip.nextElementSibling;entry.path.remove();views.delete(key)}
    continue
   }
   const host=st.attachment&&byId(s,st.attachment.targetId)
   const frame=host?[host.x,host.y,host.w,host.h].join(','):''
   let path=entry?.path
   if(!entry||entry.st!==st||entry.frame!==frame){
    path=svgPath(st,s);path.toggleAttribute('data-selected',selected.has(key))
    if(entry){entry.path.replaceWith(path);if(entry.path===tip)tip=path}
    else parent.insertBefore(path,drag?null:tip)
    views.set(key,{st,path,frame})
   }
   if(!drag){
    if(path!==tip)parent.insertBefore(path,tip)
    else tip=path.nextElementSibling
   }
  }
  if(!drag){
   for(const [key,entry] of views)if(!alive.has(key)){entry.path.remove();views.delete(key)}
   for(const key of selected)if(!views.has(key))selected.delete(key)
  }
  annotations(s)
  if(!drag){if(selected.size)markChosen();updateSummary();bar()}
  else box(s)
 }
 function mutate(fn){
  canWrite();unlocked()
  edit(i=>{i.strokes=i.strokes.map(st=>selected.has(st.id)?fn(st):st)})
 }
 function removeSelected(){
  if(!selected.size)return
  canWrite();unlocked()
  edit((i,s)=>removeStrokes(s,ids()))
 }
 function duplicate(items=selection()){
  if(!items.length)return
  canWrite()
  const d=24/scene().viewport.zoom,newItems=items.map(st=>copyStroke(st,d,d))
  edit(i=>i.strokes.push(...newItems));select(newItems.map(st=>st.id))
 }
 function toggleLock(){
  canWrite()
  const value=!locked()
  edit(i=>{i.strokes=i.strokes.map(st=>selected.has(st.id)?{...st,locked:value}:st)})
 }
 function readNotes(){
  const doc=scene(),dialog=document.createElement('dialog')
  dialog.id='ink-help-dialog'
  const list=notes()
  dialog.innerHTML='<div class="panel-title"><b>已保存的 AI 批注</b><button id="ink-notes-close">关闭</button></div><div>'+
    list.map(a=>'<p><b>AI · '+({question:'追问',arrow:'指向',highlight:'高亮'})[a.kind]+' · '+a.strokeIds.length+' 笔</b></p><p>'+esc(a.text)+'</p>'+
     '<button data-ink-point="'+a.id+'">定位</button> <button class="danger" data-ink-remove="'+a.id+'">删除批注</button><hr>').join('')+'</div>'
  document.body.append(dialog)
  dialog.onclose=()=>dialog.remove()
  dialog.onclick=guard(e=>{
   const el=e.target.closest('button')
   if(!el)return
   const a=list.find(a=>a.id===(el.dataset.inkRemove||el.dataset.inkPoint))
   if(a){
    assert(scene()===doc&&scene().ink.annotations.includes(a),'批注已改变，请重新查看')
    if(el.dataset.inkRemove){canWrite();edit(i=>i.annotations=i.annotations.filter(x=>x.id!==a.id))}
    else {select(a.strokeIds);focusStrokes(ids())}
   }
   dialog.close()
  })
  dialog.showModal()
 }
 function locateDest(arr){
  const candidates=[...new Set(arr)]
  if(candidates.length===1)return focusObject(candidates[0])
  const dialog=document.createElement('dialog')
  dialog.id='ink-help-dialog'
  dialog.innerHTML='<div class="panel-title"><b>相关对象</b><button>关闭</button></div><div>'+
   candidates.map(id=>'<p><button data-ink-dest="'+id+'">'+esc(byId(scene(),id)?.name??'')+' · '+esc(id)+'</button></p>').join('')+'</div>'
  dialog.onclose=()=>dialog.remove()
  dialog.onclick=e=>{const b=e.target.closest('button');if(b){dialog.close();if(b.dataset.inkDest)focusObject(b.dataset.inkDest)}}
  document.body.append(dialog);dialog.showModal()
 }
 const act={
  draw:()=>activate('draw'),highlight:()=>activate('highlight'),eraser:()=>activate('eraser'),lasso:()=>activate('lasso'),exit:()=>activate(null),
  copy:()=>duplicate(),delete:removeSelected,lock:toggleLock,clear:()=>{mode='lasso';select([])},
  attach:()=>activate(mode==='attach'?'lasso':'attach'),detach:()=>mutate(detachStroke),
  locate:()=>locateDest(selection().map(st=>st.attachment?.targetId).filter(Boolean)),
  'link-target':()=>locateDest(links().map(a=>a.targetId)),notes:readNotes,transcribe,share,
  touch:()=>{finger=!finger;bar();toast(finger?'已允许手指书写 · 两指仍可缩放':'手指仅平移与缩放')}
 }
 $('ink-pen').onclick=guard(()=>activate('draw'))
 tray.onclick=guard(e=>{
  const b=e.target.closest('button')
  if(!b||busy()||deviceBusy())return
  if(b.dataset.inkWidth||b.dataset.inkColor)return styleChange(b.dataset.inkColor,+b.dataset.inkWidth)
  const fn=act[b.id.slice(4)]
  if(fn)fn()
 })
 function inspector(){
  const obj=scene().selection.length===1&&byId(scene(),scene().selection[0])
  if(!obj||!scene().ink)return
  const source=scene().ink.sources.find(x=>x.targetId===obj.id)
  const attached=strokes().filter(st=>st.attachment?.targetId===obj.id),review=attached.some(st=>st.attachment.review)
  if(!source&&!attached.length)return
  const root=document.createElement('section')
  root.className='ink-source'
  root.toggleAttribute('data-warn',review||!!source&&source.status!=='ok')
  const status={ok:'原迹可查',changed:'原迹已改变 · 请复核',lost:'原迹已失联 · 数值未改'}
  root.innerHTML=(source?'<div><b>'+(source.origin==='ai'?'AI 候选 · 人工确认':'手工转写 · 已确认')+'</b><br>'+status[source.status]+'</div>'+
    (source.strokeIds.length?'<button id="ink-show-source">定位原迹</button>':''):'')+
    (attached.length?'<div>'+attached.length+' 笔附着'+(review?' · 内容已变，请复核原落点':'')+'</div><button id="ink-show-attached">定位附注</button>':'')
  root.onclick=ev=>{
   const b=ev.target.closest('button')
   if(!b)return
   const keys=b.id==='ink-show-source'?source.strokeIds:attached.map(st=>st.id)
   const shown=keys.filter(k=>views.has(k))
   if(!shown.length)return toast('相关笔迹随对象隐藏，请先从图层显示目标')
   activate('lasso');select(shown);focusStrokes(shown)
  }
  $('inspector').prepend(root)
 }
 function clearHot(){
  if(hot)element(hot.id)?.classList.remove('ink-target')
  hot=null
 }
 function hover(ev){
  if(mode==='attach'){
   const [x,y]=at(ev)
   clearHot()
   hot=scene().nodes.findLast(n=>!n.hidden&&x>=n.x&&y>=n.y&&x<=n.x+n.w&&y<=n.y+n.h)
   if(hot)element(hot.id)?.classList.add('ink-target')
  }else if(mode==='eraser'){
    const [x,y]=local(ev)
    cursor.hidden=false;cursor.style.left=x+'px';cursor.style.top=y+'px'
  }
 }
 function capture(id){
  // Mouse and pen in hardware have active IDs. Browser accessibility tools
  // can dispatch synthetic events without active capture; accept local input.
  try{board.setPointerCapture(id)}catch{}
 }
 function release(id){if(board.hasPointerCapture(id))board.releasePointerCapture(id)}
 function stop(ev){ev.preventDefault();ev.stopImmediatePropagation()}
 function cancel(){
  clearHot()
  for(const id of contacts.keys())release(id)
  contacts.clear();pinching=null
  const g=active;active=null
  if(g)release(g.id)
  cancelAnimationFrame(raf);raf=0;preview.replaceChildren()
  cursor.hidden=true;board.classList.remove('dragging')
  if(g?.kind==='erase')for(const id of g.remove)views.get(id)?.path.removeAttribute('data-staged')
  if(g?.kind==='move'||g?.kind==='scale')paint()
  if(g?.kind==='pan')queueSave()
 }
 function readSamples(ev){
  const events=ev.getCoalescedEvents?.()||[]
  return events.length?[...events,ev]:[ev]
 }
 function push(g,ev){
  const [x,y]=at(ev),arr=g.stroke.points,last=arr.at(-1)
  if(last&&last[0]===x&&last[1]===y)return
  assert(arr.length<40000,'单笔过长，已取消这一笔。请分笔书写。')
  const dt=last?Math.max(last[2],ev.timeStamp-g.t):0
  const p=g.stroke.input==='pen'?(Number.isFinite(ev.pressure)&&ev.pressure>0&&ev.pressure<=1?ev.pressure:last?.[3]??.5):.5
  arr.push([x,y,dt,p])
 }
 function redraw(g){
  if(g!==active)return
  if(g.kind==='write'){
   g.path.setAttribute('d',strokePath(g.stroke,scene(),true))
  }else if(g.kind==='lasso'){
   g.path.setAttribute('points',g.points.join(' '))
  }else if(g.kind==='move'||g.kind==='scale'){
   const s=scene(),ink={...s.ink,strokes:s.ink.strokes.map(st=>selected.has(st.id)?g.transform(st):st)}
   paint({...s,ink},true)
  }
 }
 function schedule(g){
  if(!raf)raf=requestAnimationFrame(()=>{raf=0;redraw(g)})
 }
 function erase(g,p){
  const r=touchRadius/scene().viewport.zoom,a=g.prev??p,b=groupBox(a,p,r)
  for(const pair of g.candidates){
   const {st,bb}=pair
   if(g.remove.has(st.id)||!intersects(b,bb)||!eraserHit(st,a,p,r,scene()))continue
   if(st.locked){g.blocked=true;continue}
   g.remove.add(st.id);views.get(st.id)?.path.setAttribute('data-staged','')
  }
  g.prev=p
 }
 function setTouchOrigin(){
  if(!contacts.size){pinching=null;queueSave();return}
  const [a,b=a]=contacts.values()
  const center=[(a[0]+b[0])/2,(a[1]+b[1])/2]
  pinching={zoom:scene().viewport.zoom,d:Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1])),anchor:world(center)}
 }
 function adjustTouch(){
  if(!pinching||!contacts.size)return
  const [a,b=a]=contacts.values(),v=scene().viewport
  v.zoom=clamp(pinching.zoom*(contacts.size>1?Math.hypot(a[0]-b[0],a[1]-b[1])/pinching.d:1),.25,4)
  v.x=clamp((a[0]+b[0])/2-pinching.anchor[0]*v.zoom,-1e7,1e7)
  v.y=clamp((a[1]+b[1])/2-pinching.anchor[1]*v.zoom,-1e7,1e7)
  camera(v);box()
 }
 function down(ev){
  const touch=ev.pointerType==='touch'
  if(!mode&&!touch&&!busy())return
  if(!mode&&ev.target.closest('#starter button'))return
  stop(ev)
  if(deviceBusy())return
  if(ev.button!==0&&ev.button!==1&&!(ev.pointerType==='pen'&&ev.button===5))return
  board.focus({preventScroll:true})
  if(touch&&active?.input==='pen')return
  if(ev.pointerType==='pen'&&contacts.size)cancel()
  if(touch&&(active?.input==='touch'||contacts.size||!finger||!mode||panHeld())){
   if(active?.input==='touch'){
    // A second finger changes navigation, never joins a drawn stroke.
    const {id,last}=active
    cancel();contacts.set(id,last);capture(id)
   }else if(active)return
   if(contacts.size<2){contacts.set(ev.pointerId,local(ev));capture(ev.pointerId);setTouchOrigin()}
   return
  }
  if(busy()||!mode)return
  const xy=local(ev),p=world(xy),s=scene(),input=['pen','touch'].includes(ev.pointerType)?ev.pointerType:'mouse'
  const g={id:ev.pointerId,xy,last:xy,p,input,t:ev.timeStamp}
  if(panHeld()||ev.button===1){g.kind='pan';g.start={...s.viewport};board.classList.add('dragging')}
  else{
   canWrite()
   if(mode==='attach'){
    hover(ev)
    const n=hot
    if(!n)return toast('请点要附着的白板对象，或按 Esc 取消')
    clearHot()
    mutate(st=>attachStroke(st,n));mode='lasso';bar()
    toast('已附着到「'+n.name+'」 · 仅跟随几何位置');return
   }
   if(mode==='eraser'||ev.button===5){
    Object.assign(g,{kind:'erase',remove:new Set(),candidates:visible().map(st=>({st,bb:strokeBounds(st,s)}))});erase(g,p);hover(ev)
   }else if(mode==='lasso'){
    if(selected.size&&ev.target.closest('#ink-box')&&!ev.shiftKey){
     unlocked()
     const b=inkBounds(s,selected)
     Object.assign(g,{kind:ev.target.closest('#ink-scale')?'scale':'move',transform:st=>st,box:b})
    }else{
     const path=shape('polygon',{fill:'#315cec12',stroke:'#315cec','stroke-width':1.5,'stroke-dasharray':'5 3','vector-effect':'non-scaling-stroke'})
     preview.replaceChildren(path);Object.assign(g,{kind:'lasso',points:[p],path,append:ev.shiftKey})
    }
   }else{
    const pen=styles(),tool=penKind()
    const stroke=makeStroke({tool,input,color:pen.color,width:thickness[tool][pen.level-1]})
    const path=shape('path',{fill:stroke.color,opacity:stroke.opacity})
    preview.replaceChildren(path);Object.assign(g,{kind:'write',stroke,path})
    push(g,ev)
   }
  }
  active=g;capture(g.id);redraw(g)
 }
 function advance(ev){
  const g=active
  if(!g||g.id!==ev.pointerId)return
  g.last=local(ev)
  if(g.kind==='pan'){
   const v=scene().viewport
   v.x=clamp(g.start.x+g.last[0]-g.xy[0],-1e7,1e7)
   v.y=clamp(g.start.y+g.last[1]-g.xy[1],-1e7,1e7)
   camera(v);box()
  }else if(g.kind==='move'||g.kind==='scale'){
   const b=g.box,[x,y]=world(g.last),dx=x-g.p[0],dy=y-g.p[1]
   const a=[b.x,b.y]
   const d0=Math.hypot(g.p[0]-a[0],g.p[1]-a[1])||1
   const ratio=clamp(Math.hypot(x-a[0],y-a[1])/d0,.05,25)
   g.moved=!!dx||!!dy
   g.transform=st=>g.kind==='scale'?transformStroke(st,0,0,ratio,a):transformStroke(st,dx,dy)
   if(g.moved)schedule(g)
  }else{
   for(const e of readSamples(ev)){
    if(g.kind==='write')push(g,e)
    else if(g.kind==='erase')erase(g,at(e))
    else if(g.kind==='lasso'){
     const p=at(e),a=g.points.at(-1)
     if(Math.hypot(p[0]-a[0],p[1]-a[1])*scene().viewport.zoom>.65)g.points.push(p)
    }
   }
   if(g.kind==='erase')hover(ev);else schedule(g)
  }
 }
 function move(ev){
  if(contacts.has(ev.pointerId)){stop(ev);contacts.set(ev.pointerId,local(ev));adjustTouch();return}
  if(!active){if(mode&&ev.pointerType!=='touch')hover(ev);return}
  if(active.id===ev.pointerId){stop(ev);advance(ev)}
 }
 function end(ev){
  if(contacts.has(ev.pointerId)){
   stop(ev);contacts.delete(ev.pointerId);release(ev.pointerId);setTouchOrigin();return
  }
  if(!active||ev.pointerId!==active.id)return
  stop(ev)
  advance(ev)
  const g=active
  active=null
  cancelAnimationFrame(raf);raf=0;preview.replaceChildren();release(g.id);board.classList.remove('dragging')
  if(g.kind==='pan')return queueSave()
  if(g.kind==='write'){
   edit(null,g.stroke)
   return
  }
  if(g.kind==='erase'){
   for(const k of g.remove)views.get(k)?.path.removeAttribute('data-staged')
   if(g.remove.size)edit((ink,s)=>removeStrokes(s,[...g.remove]))
   if(g.blocked)toast('锁定的笔迹已保留')
   return
  }
  if(g.kind==='lasso'){
   const poly=g.points,b=bands(poly),s=scene(),r=5/s.viewport.zoom
   const chosen=poly.length<3||Math.max(b.w,b.h)<r?
    visible().filter(st=>eraserHit(st,g.p,g.p,r,s)):
    visible().filter(st=>intersects(b,strokeBounds(st,s))&&lassoHit(st,poly,s))
   select([...(g.append?selected:[]),...chosen.map(st=>st.id)])
   return
  }
  if(g.moved)mutate(g.transform);else paint()
 }
 function wire(name,fn){
  board.addEventListener(name,e=>{
   try{fn(e)}catch(err){cancel();paint();toast(err.message,true)}
  },{capture:true,passive:false})
 }
 wire('pointerdown',down);wire('pointermove',move);wire('pointerup',end)
 const interruption=e=>{
  if(e.type==='lostpointercapture'&&e.target!==board)return
  if(active?.id===e.pointerId||contacts.has(e.pointerId)){stop(e);cancel()}
 }
 wire('pointercancel',interruption);wire('lostpointercapture',interruption)
 wire('click',e=>{if(mode)stop(e)})
 wire('contextmenu',e=>{if(mode)stop(e)})
 wire('dblclick',e=>{if(mode)stop(e)})
 board.addEventListener('pointerleave',()=>{cursor.hidden=true;clearHot()})
 function hotkey(k,mod,shift){
  if(k==='escape'&&mode){
   if(mode==='attach')activate('lasso')
   else activate(null)
   return true
  }
  if(busy())return true
  if(mod&&mode==='lasso'){
   if(k==='a'){select(visible().map(st=>st.id));return true}
   if(k==='c'){clip=selection();toast('已复制 '+clip.length+' 笔');return true}
   if(k==='v'&&clip.length){duplicate(clip);return true}
   if(k==='d'){duplicate();return true}
  }
  if(mod)return false
  const code=({b:'draw',q:'lasso',x:'eraser',...(mode?{p:'draw',e:'eraser',l:'lasso'}:{})})[k]
  if(code||(shift&&k==='h')){activate(code||'highlight');return true}
  if(!mode)return false
  if(k==='delete'||k==='backspace'){removeSelected();return true}
  if(k.startsWith('arrow')){
   const d=shift?10:1
   if(selected.size)mutate(st=>transformStroke(st,k==='arrowright'?d:k==='arrowleft'?-d:0,k==='arrowdown'?d:k==='arrowup'?-d:0))
   return true
  }
  return false
 }
 return {paint,append,box,ids,busy,reset,cancel,leave,hotkey,inspector}
}
