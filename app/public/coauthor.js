// The timeline is a view of ordinary editor transactions. It owns no board objects.
export function mountCoauthor({$,getSummary,getState,getEditScope,element,ic,toolMark,locate,withdraw,canUndo}){
 const timeline=$('coTimeline')
 let focus,previousDoc,previousRevision,previousSelection,limit=10,base
 const range=()=>getSummary().coRounds??[]
 function reset(){base=null;focus=null;limit=10}
 function record(){base=null;try{context()}catch{/* An active editor may defer the baseline. */}}
 const endpoints=e=>[e.from.split('.')[0],e.to.split('.')[0]]
 function digestNode(n){
   const out={}
   for(const k of Object.keys(n)){
     if(k==='src')continue
     const v=n[k]
     const raw=JSON.stringify(v??null)
     out[k]=raw.length<2000?JSON.parse(raw):'[len:'+raw.length+']'
   }
   return out
 }
 function worldViewport(s){
   const vp=s.viewport??{x:0,y:0,zoom:1},vs=s.viewSize??{w:1280,h:720}
   const zoom=Number.isFinite(vp.zoom)&&vp.zoom>0?vp.zoom:1
   return {x:Math.round(-vp.x/zoom),y:Math.round(-vp.y/zoom),w:Math.round((vs.w||1280)/zoom),h:Math.round((vs.h||720)/zoom),zoom:Number(zoom.toFixed(3))}
 }
 function rectOf(nodes){
   if(!nodes.length)return null
   const x=Math.min(...nodes.map(n=>n.x)),y=Math.min(...nodes.map(n=>n.y))
   const r=Math.max(...nodes.map(n=>n.x+n.w)),b=Math.max(...nodes.map(n=>n.y+n.h))
   return {x,y,w:r-x,h:b-y}
 }
 const overlaps=(a,b,pad=24)=>a.x+a.w+pad>b.x&&b.x+b.w+pad>a.x&&a.y+a.h+pad>b.y&&b.y+b.h+pad>a.y
 function findSpot(all,startX,startY,w=300,h=180){
   let x=Math.round(startX),y=Math.round(startY)
   for(let i=0;i<24;i++){
     const hit=all.filter(n=>overlaps({x,y,w,h},n,24))
     if(!hit.length)break
     y=Math.round(Math.max(...hit.map(n=>n.y+n.h))+32)
   }
   return {x,y}
 }
 function shortName(n){
   const first=(n.text||'').split(/\r?\n/).map(t=>t.trim()).find(Boolean)??''
   const label=['text','sticky','frame','divider'].includes(n.type)?(first||n.name):
     n.type==='callout'?(n.name&&n.name!=='备注'?n.name:first||n.name):
     n.type==='link'?(n.name&&n.name!=='链接'&&n.name!=='外部链接'?n.name:n.url):
     n.type==='code'?(n.name&&n.name!=='代码块'?n.name:n.lang+' 代码'):n.name
   return String(label||n.type).slice(0,40)
 }
 function context(){
   const s=getSummary()
   const visibleNodes=s.nodes.filter(n=>!n.hidden)
   const visible=new Set(visibleNodes.map(n=>n.id))
   const byId=new Map(visibleNodes.map(n=>[n.id,n]))
   const viewport=worldViewport(s)
   const currentDigests=new Map(visibleNodes.slice(0,600).map(n=>[n.id,digestNode(n)]))
   const selectedVisible=s.selection.filter(k=>visible.has(k))

   // Detect board-wide additions, removals, and edits even outside the previous focus window.
   const added=[],removed=[],editedOutside=[]
   if(base){
     for(const id of visible){
       if(!base.allVisible.has(id))added.push(id)
     }
     for(const id of base.allVisible.keys()){
       if(!visible.has(id))removed.push(id)
     }
     for(const [id,cur] of currentDigests){
       const prev=base.allVisible.get(id)
       if(!prev)continue
       if(JSON.stringify(prev)!==JSON.stringify(cur))editedOutside.push(id)
     }
   }

   // Direct graph neighbors of selected, added, or recently edited nodes.
   const seeds=new Set([...selectedVisible,...added,...editedOutside])
   const graphNeighbors=[]
   for(const e of s.edges){
     const [a,b]=endpoints(e)
     if(!visible.has(a)||!visible.has(b))continue
     if(seeds.has(a)&&!seeds.has(b))graphNeighbors.push(b)
     else if(seeds.has(b)&&!seeds.has(a))graphNeighbors.push(a)
   }

   // Spatial neighbors near selection (or inside current viewport), sorted by proximity.
   const selNodes=selectedVisible.map(k=>byId.get(k)).filter(Boolean)
   const anchorRect=rectOf(selNodes)??viewport
   const cx=anchorRect.x+anchorRect.w/2,cy=anchorRect.y+anchorRect.h/2
   const spatialBox={x:anchorRect.x-280,y:anchorRect.y-280,w:anchorRect.w+560,h:anchorRect.h+560}
   const spatial=visibleNodes
     .filter(n=>overlaps(n,viewport,0)||overlaps(n,spatialBox,0))
     .sort((a,b)=>Math.hypot(a.x+a.w/2-cx,a.y+a.h/2-cy)-Math.hypot(b.x+b.w/2-cx,b.y+b.h/2-cy))
     .map(n=>n.id)

   const recent=range().slice(-10).reverse().flatMap(r=>r.items.flatMap(i=>[i.id,...i.sources]))
   const ids=[...new Set([
     ...selectedVisible,
     ...added,
     ...editedOutside,
     ...graphNeighbors,
     ...recent,
     ...spatial,
     ...(base?.nodes.map(n=>n.id)??[])
   ])].filter(k=>visible.has(k)).slice(0,80)

   const {nodes,edges,editing}=getState({ids})
   if(editing.length)throw Error('请先结束当前编辑')
   const focusSet=new Set(ids)
   const links=edges.filter(e=>{
     const [a,b]=endpoints(e)
     return visible.has(a)&&visible.has(b)&&(focusSet.has(a)||focusSet.has(b))
   })
   const now={nodes,edges:links,revision:s.revision,selection:selectedVisible,allVisible:currentDigests}
   const changes={
     added,
     removed,
     objects:[],
     linksChanged:!!base&&JSON.stringify(base.edges)!==JSON.stringify(links),
     selectionChanged:!!base&&JSON.stringify(base.selection)!==JSON.stringify(selectedVisible)
   }
   const reported=new Set()
   for(const old of base?.nodes??[]){
     reported.add(old.id)
     const next=nodes.find(n=>n.id===old.id)
     if(!next){changes.objects.push({id:old.id,unavailable:true});continue}
     const fields=[...new Set([...Object.keys(old),...Object.keys(next)])].filter(k=>JSON.stringify(old[k])!==JSON.stringify(next[k]))
     if(fields.length)changes.objects.push({id:old.id,fields,before:Object.fromEntries(fields.filter(k=>JSON.stringify(old[k]??null).length<2000).map(k=>[k,old[k]]))})
   }
   // Also report edits to visible nodes that were previously outside base.nodes.
   if(base){
     for(const id of editedOutside){
       if(reported.has(id))continue
       const old=base.allVisible.get(id),cur=currentDigests.get(id)
       if(!old||!cur)continue
       const fields=[...new Set([...Object.keys(old),...Object.keys(cur)])].filter(k=>JSON.stringify(old[k])!==JSON.stringify(cur[k]))
       if(fields.length)changes.objects.push({id,fields,before:Object.fromEntries(fields.map(k=>[k,old[k]]))})
     }
   }
   const sinceRevision=base?.revision??s.revision
   base=now

   // Compact spatial outline of all visible objects (for collision avoidance and board awareness).
   const boardOutline=visibleNodes.slice(0,200).map(n=>({
     id:n.id,type:n.type,name:shortName(n),
     x:Math.round(n.x),y:Math.round(n.y),w:Math.round(n.w),h:Math.round(n.h),
     ...(n.group?{group:n.group}:{}),
     ...(focusSet.has(n.id)?{inFocus:true}:{})
   }))
   const recentNodes=recent.map(k=>byId.get(k)).filter(Boolean)
   const refRect=rectOf(selNodes)??rectOf(recentNodes)??{x:viewport.x+Math.round(viewport.w*0.18),y:viewport.y+Math.round(viewport.h*0.18),w:0,h:0}
   const suggestedAnchor={
     right:findSpot(visibleNodes,refRect.x+refRect.w+(refRect.w?48:0),refRect.y),
     below:findSpot(visibleNodes,refRect.x,refRect.y+refRect.h+(refRect.h?44:0))
   }

   const annotations=new Set((s.annotations??[]).map(a=>a.id))
   const linkIds=new Set(links.map(e=>e.id))
   const rounds=range().slice(-10).map(r=>({...r,items:r.items.filter(i=>
     i.kind==='edge'?linkIds.has(i.id):i.kind==='ink'?annotations.has(i.id):focusSet.has(i.id)
   ).map(i=>({...i,sources:i.sources.filter(k=>focusSet.has(k))}))})).filter(r=>r.items.length)
   return {
     ok:true,docId:s.docId,revision:s.revision,selection:selectedVisible,
     viewport,editScope:getEditScope?.()??null,
     nodes,edges:links,boardOutline,suggestedAnchor,
     rounds,sinceRevision,changes
   }
 }

 const marks=new Map()
 const svgNS='http://www.w3.org/2000/svg'
 const svg=name=>document.createElementNS(svgNS,name)
 const colors=['#05bfc5','#4672ff','#9651ef']
 const levels=[1,.52,.22]
 // Draw over the existing path, preserving ports, line styles, captions and hit targets.
 function paintPaths(){
   for(const group of document.querySelectorAll('#wire .edge,#ink-annotations [data-annotation]')){
     const age=marks.get(group.dataset.annotation??group.dataset.id)
     const old=group.querySelector('.round-tag')
     if(old&&Number(old.dataset.age)===age)continue
     old?.remove()
     if(age===undefined)continue
     const path=group.querySelector('path.line'),tag=svg('g'),gradient=svg('linearGradient')
     tag.classList.add('round-tag');tag.dataset.age=age
     tag.setAttribute('opacity',levels[age])
     gradient.id='edit-stripe-'+(group.dataset.annotation??group.dataset.id)
     gradient.setAttribute('gradientUnits','userSpaceOnUse')
     const box=(path??group).getBBox()
     const line=svg('path')
     if(path)line.setAttribute('d',path.getAttribute('d'))
     else line.setAttribute('d','M'+box.x+' '+(box.y-5)+'h'+Math.min(100,Math.max(20,box.width)))
     const horizontal=!path||box.width>=box.height
     gradient.setAttribute('x1',box.x);gradient.setAttribute('y1',box.y)
     gradient.setAttribute('x2',box.x+(horizontal?Math.max(20,box.width):0))
     gradient.setAttribute('y2',box.y+(horizontal?0:box.height))
     colors.forEach((color,i)=>{
       const stop=svg('stop')
       stop.setAttribute('offset',i/2);stop.setAttribute('stop-color',color);gradient.append(stop)
     })
     line.setAttribute('fill','none');line.setAttribute('stroke','url(#'+gradient.id+')')
     line.setAttribute('stroke-width','3.5');line.setAttribute('stroke-linecap','round')
     if(path?.hasAttribute('stroke-dasharray'))line.setAttribute('stroke-dasharray',path.getAttribute('stroke-dasharray'))
     tag.append(gradient,line)
     group.insertBefore(tag,path?.nextSibling??null)
   }
 }
 const observer=new MutationObserver(paintPaths)
 for(const id of ['wire','ink-annotations'])observer.observe(document.getElementById(id),{childList:true})

 let hovered=null,hoveredNode=null,related=[],currentRounds=[],latestNodes=new Map()
 // Lazy SVG overlay inside #world for causal source -> target arcs during inspection/hover.
 let arcSvg=document.getElementById('co-arcs')
 if(!arcSvg){
   arcSvg=svg('svg')
   arcSvg.id='co-arcs';arcSvg.setAttribute('data-noexport','');arcSvg.setAttribute('width','1');arcSvg.setAttribute('height','1')
   document.getElementById('world')?.append(arcSvg)
 }
 function syncSpark(node,show){
   let badge=node.querySelector(':scope > .co-spark')
   if(show&&!badge){
     badge=document.createElement('span')
     badge.className='co-spark';badge.setAttribute('aria-hidden','true');badge.setAttribute('data-noexport','')
     badge.textContent='✦'
     node.append(badge)
   }else if(!show&&badge){
     badge.remove()
   }
 }
 function arcAnchor(a,b,pad=9){
   const acx=a.x+a.w/2,acy=a.y+a.h/2,bcx=b.x+b.w/2,bcy=b.y+b.h/2
   const dx=bcx-acx,dy=bcy-acy
   const horiz=Math.abs(dx)/(a.w/2+b.w/2+40)>=Math.abs(dy)/(a.h/2+b.h/2+40)
   if(horiz){
     const dir=dx>=0?1:-1
     return {
       sx:dir>0?a.x+a.w+pad:a.x-pad,sy:acy,n1x:dir,n1y:0,side1:dir>0?'r':'l',
       tx:dir>0?b.x-pad:b.x+b.w+pad,ty:bcy,n2x:-dir,n2y:0,side2:dir>0?'l':'r'
     }
   }
   const dir=dy>=0?1:-1
   return {
     sx:acx,sy:dir>0?a.y+a.h+pad:a.y-pad,n1x:0,n1y:dir,side1:dir>0?'b':'t',
     tx:bcx,ty:dir>0?b.y-pad:b.y+b.h+pad,n2x:0,n2y:-dir,side2:dir>0?'t':'b'
   }
 }
 function drawArcs(pairs){
   if(!arcSvg)return
   if(!pairs.length){arcSvg.replaceChildren();return}
   const defs=svg('defs')
   const marker=svg('marker')
   marker.id='co-arc-tip';marker.setAttribute('viewBox','0 0 12 12');marker.setAttribute('refX','9.5');marker.setAttribute('refY','6')
   marker.setAttribute('markerWidth','8.5');marker.setAttribute('markerHeight','8.5');marker.setAttribute('orient','auto')
   const chev=svg('path')
   chev.setAttribute('d','M2.5,2.2 L9.5,6 L2.5,9.8')
   chev.setAttribute('fill','none');chev.setAttribute('stroke','#6d5ef7');chev.setAttribute('stroke-width','2.1')
   chev.setAttribute('stroke-linecap','round');chev.setAttribute('stroke-linejoin','round')
   marker.append(chev);defs.append(marker)
   const frag=document.createDocumentFragment()
   frag.append(defs)
   const seen=new Set(),resolved=[]
   for(const [srcId,tgtId] of pairs){
     const key=srcId+'>'+tgtId
     if(srcId===tgtId||seen.has(key))continue
     seen.add(key)
     const a=latestNodes.get(srcId),b=latestNodes.get(tgtId)
     if(!a||!b)continue
     resolved.push({srcId,tgtId,a,b,...arcAnchor(a,b)})
   }
   // Gently fan endpoints when multiple arcs share the same side of a card.
   const fan=(list,keyFn,apply)=>{
     const groups=new Map()
     for(const item of list){const k=keyFn(item);(groups.get(k)??groups.set(k,[]).get(k)).push(item)}
     for(const items of groups.values()){
       if(items.length<2)continue
       items.forEach((it,i)=>apply(it,(i-(items.length-1)/2)*16))
     }
   }
   fan(resolved,it=>it.srcId+':'+it.side1,(it,off)=>{if(it.n1x)it.sy+=off;else it.sx+=off})
   fan(resolved,it=>it.tgtId+':'+it.side2,(it,off)=>{if(it.n2x)it.ty+=off;else it.tx+=off})
   resolved.forEach((it,idx)=>{
     const dist=Math.hypot(it.tx-it.sx,it.ty-it.sy)
     const bend=Math.min(185,Math.max(46,dist*0.42))
     let c1x=it.sx+it.n1x*bend,c1y=it.sy+it.n1y*bend
     let c2x=it.tx+it.n2x*bend,c2y=it.ty+it.n2y*bend
     // If another visible card sits directly across the midpoint chord, route gracefully around its nearer flank.
     const mx=(it.sx+it.tx)/2,my=(it.sy+it.ty)/2
     const blocker=[...latestNodes.values()].find(o=>o.id!==it.srcId&&o.id!==it.tgtId&&o.type!=='frame'&&
       mx>o.x-10&&mx<o.x+o.w+10&&my>o.y-10&&my<o.y+o.h+10)
     if(blocker){
       if(it.n1y){
         const goLeft=(mx-blocker.x)<=(blocker.x+blocker.w-mx)
         const detourX=goLeft?Math.min(blocker.x,it.a.x,it.b.x)-34:Math.max(blocker.x+blocker.w,it.a.x+it.a.w,it.b.x+it.b.w)+34
         it.sx=goLeft?it.a.x-9:it.a.x+it.a.w+9;it.sy=it.a.y+it.a.h/2
         it.tx=goLeft?it.b.x-9:it.b.x+it.b.w+9;it.ty=it.b.y+it.b.h/2
         c1x=detourX;c1y=it.sy;c2x=detourX;c2y=it.ty
       }else{
         const goTop=(my-blocker.y)<=(blocker.y+blocker.h-my)
         const detourY=goTop?Math.min(blocker.y,it.a.y,it.b.y)-32:Math.max(blocker.y+blocker.h,it.a.y+it.a.h,it.b.y+it.b.h)+32
         it.sx=it.a.x+it.a.w/2;it.sy=goTop?it.a.y-9:it.a.y+it.a.h+9
         it.tx=it.b.x+it.b.w/2;it.ty=goTop?it.b.y-9:it.b.y+it.b.h+9
         c1x=it.sx;c1y=detourY;c2x=it.tx;c2y=detourY
       }
     }
     const d=`M${Math.round(it.sx)},${Math.round(it.sy)} C${Math.round(c1x)},${Math.round(c1y)} ${Math.round(c2x)},${Math.round(c2y)} ${Math.round(it.tx)},${Math.round(it.ty)}`
     const gid='co-arc-g-'+idx
     const grad=svg('linearGradient')
     grad.id=gid;grad.setAttribute('gradientUnits','userSpaceOnUse')
     grad.setAttribute('x1',it.sx);grad.setAttribute('y1',it.sy);grad.setAttribute('x2',it.tx);grad.setAttribute('y2',it.ty)
     ;[['0%','#0d9488'],['52%','#4672ff'],['100%','#8b5cf6']].forEach(([off,col])=>{
       const st=svg('stop');st.setAttribute('offset',off);st.setAttribute('stop-color',col);grad.append(st)
     })
     defs.append(grad)
     const glow=svg('path');glow.setAttribute('class','co-arc-glow');glow.setAttribute('stroke',`url(#${gid})`);glow.setAttribute('d',d)
     const core=svg('path');core.setAttribute('class','co-arc-core');core.setAttribute('stroke',`url(#${gid})`);core.setAttribute('marker-end','url(#co-arc-tip)');core.setAttribute('d',d)
     const pulse=svg('path');pulse.setAttribute('class','co-arc-pulse');pulse.setAttribute('d',d)
     const halo=svg('circle');halo.setAttribute('cx',it.sx);halo.setAttribute('cy',it.sy);halo.setAttribute('r','7.5');halo.setAttribute('fill','#0d9488');halo.setAttribute('opacity','.18')
     const dot=svg('circle');dot.setAttribute('cx',it.sx);dot.setAttribute('cy',it.sy);dot.setAttribute('r','3.8');dot.setAttribute('fill','#fff');dot.setAttribute('stroke','#0d9488');dot.setAttribute('stroke-width','2')
     frag.append(glow,core,pulse,halo,dot)
   })
   arcSvg.replaceChildren(frag)
 }
 function highlight(s,rounds){
   const pinned=hovered??focus
   const active=rounds.find(r=>r.number===pinned)??rounds.at(-1)
   const recent=pinned&&active?[active]:rounds.slice(-3)
   const ages=new Map()
   marks.clear()
   for(const [index,r] of recent.entries()){
     for(const item of r.items)(item.kind?marks:ages).set(item.id,recent.length-index-1)
   }
   paintPaths()
   const visibleNodes=s.nodes.filter(n=>!n.hidden)
   latestNodes=new Map(visibleNodes.map(n=>[n.id,n]))
   const visible=new Set(latestNodes.keys())
   // When pinned, pair strictly for that round; in resting state, allow canvas hover across all recent 3 rounds.
   related=(pinned&&active?[active]:recent).flatMap(r=>r.items).filter(i=>i.kind||visible.has(i.id))
   document.getElementById('board')?.classList.toggle('co-spotlight',!!(pinned&&active))
   for(const node of document.querySelectorAll('#objects .node')){
     const id=node.dataset.id
     const age=visible.has(id)?ages.get(id):undefined
     if(age===undefined)delete node.dataset.coAge
     else node.dataset.coAge=age
     syncSpark(node,age===0)
     node.toggleAttribute('data-co-pinned',!!(pinned&&age===0))
   }
   paintLayers()
   pair(hoveredNode)
 }
 function paintLayers(){
   for(const row of document.querySelectorAll('#layers [data-layer]')){
     const age=element(row.dataset.layer)?.dataset.coAge
     if(age===undefined)delete row.dataset.coAge
     else row.dataset.coAge=age
   }
 }
 new MutationObserver(paintLayers).observe(document.getElementById('layers'),{childList:true})
 // Only reveal dashed source outlines & causal arcs when inspecting a history entry or hovering a related node on canvas.
 function pair(id){
   const pinned=hovered??focus
   let subset=[]
   if(id){
     // When hovering an edited node in resting state, prefer its latest edit's sources to avoid clutter.
     const asTarget=related.filter(i=>i.id===id)
     const asSource=related.filter(i=>i.sources.includes(id))
     if(asTarget.length)subset=[pinned?asTarget:asTarget.slice(-1)].flat()
     if(asSource.length)subset=[...subset,...asSource]
   }
   const links=subset.length?subset:(pinned?related:[])
   const sources=new Set(links.flatMap(i=>i.sources))
   const targets=new Set(subset.filter(i=>i.sources.length).map(i=>i.id))
   for(const n of document.querySelectorAll('#objects .node')){
     n.toggleAttribute('data-co-source',sources.has(n.dataset.id))
     n.toggleAttribute('data-co-pair',targets.has(n.dataset.id))
   }
   const arcPairs=[]
   for(const item of links){
     if(item.kind)continue
     for(const src of item.sources)arcPairs.push([src,item.id])
   }
   drawArcs(arcPairs.slice(0,12))
 }
 const board=document.getElementById('objects')
 function nodeAt(el){return el?.closest?.('.node')?.dataset.id??null}
 board.addEventListener('pointerover',e=>{
   const next=nodeAt(e.target)
   if(next!==nodeAt(e.relatedTarget)){hoveredNode=next;pair(next)}
 })
 board.addEventListener('pointerout',e=>{
   if(nodeAt(e.target)&&!nodeAt(e.relatedTarget)){hoveredNode=null;pair(null)}
 })
 const verbs={move:'移动',cell:'修改',rename:'重命名',content:'更新',resize:'缩放',color:'改色',edit:'编辑'}
 function formatTime(ts){
   const d=new Date(ts),now=new Date()
   const hm=d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
   if(d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth()&&d.getDate()===now.getDate())return hm
   return (d.getMonth()+1)+'/'+d.getDate()+' '+hm
 }
 function renderTimeline(s,rounds){
   const nodes=new Map(s.nodes.filter(n=>!n.hidden).map(n=>[n.id,n]))
   const edges=new Map(s.edges.map(e=>[e.id,e]))
   const tools=new Map()
   const countEl=$('coCount')
   if(countEl)countEl.textContent=rounds.length?rounds.length+' 条':''
   function describe(id){
     if(!tools.has(id)){
       const n=nodes.get(id)
       tools.set(id,n?toolMark(n,s):{icon:ic('EyeOff'),title:'隐藏对象',detail:'',role:'basic'})
     }
     return tools.get(id)
   }
   function action(item){
     if(item.kind==='ink')return {verb:'添加',title:'手写批注',detail:'',icon:ic('PenLine'),role:'ink'}
     if(item.kind==='edge'){
       const edge=edges.get(item.id)
       const [a,b]=edge?endpoints(edge).map(describe):[{title:'对象',detail:''},{title:'对象',detail:''}]
       const aName=a.detail||a.title,bName=b.detail||b.title
       return {verb:'',title:aName+' → '+bName,detail:'',icon:ic('Spline'),role:'link'}
     }
     return {...describe(item.id),verb:item.edited?verbs[item.action]??'编辑':'新建'}
   }
   function conciseLabel(actions){
     const allEdges=actions.every(a=>a.role==='link')
     if(allEdges)return actions.length===1?actions[0].title:'连接 '+actions.length+' 条线'
     if(actions.length===1){
       const a=actions[0],target=a.detail||a.title
       return a.verb+' '+target
     }
     const sameVerb=actions.every(a=>a.verb===actions[0].verb)
     const verb=sameVerb?(actions[0].verb||'连接'):'编辑'
     const firstTarget=actions[0].detail||actions[0].title
     if(actions.length===2){
       const second=actions[1].detail||actions[1].title
       if(firstTarget===second)return verb+' '+firstTarget+' ×2'
       if((firstTarget+second).length<=12)return verb+' '+firstTarget+'、'+second
     }
     return verb+' '+firstTarget+' 等 '+actions.length+' 项'
   }
   const visibleRounds=rounds.slice(-limit).reverse()
   const els=[]
   let lastGroup=''
   visibleRounds.forEach((r,idx)=>{
     const groupKey=formatTime(r.time)
     if(groupKey!==lastGroup){
       lastGroup=groupKey
       const hdr=document.createElement('div')
       hdr.className='coGroup'+(idx===0?' fresh':'')
       hdr.innerHTML='<span>'+(idx===0?'最新 · '+groupKey:groupKey)+'</span>'
       els.push(hdr)
     }
     const row=document.createElement('div')
     row.className='coRound'+(idx===visibleRounds.length-1&&rounds.length<=limit?' last-item':'')
     row.dataset.round=r.number
     if(idx<3)row.dataset.age=String(idx)
     row.innerHTML='<span class="coDot" aria-hidden="true"></span><button class="coLocate"><span class="coTools" aria-hidden="true"></span><b></b></button><button class="coUndo"></button>'
     const [jump,undo]=row.querySelectorAll('button')
     const actions=r.items.map(action)
     const icons=new Map(actions.map(a=>[a.role==='link'?'__link__':a.title,a]))
     const label=conciseLabel(actions)
     for(const a of [...icons.values()].slice(0,4)){
       const tile=document.createElement('span')
       tile.dataset.role=a.role
       tile.title=a.title
       tile.innerHTML=a.icon
       jump.firstChild.append(tile)
     }
     const time=new Date(r.time)
     jump.querySelector('b').textContent=label
     const fullDetails=actions.map(a=>(a.verb?a.verb+' ':'')+a.title+(a.detail&&a.detail!==a.title?'（'+a.detail+'）':''))
     jump.title=[...new Set(fullDetails)].join('、')+' · '+time.toLocaleString('zh-CN')
     jump.setAttribute('aria-label',jump.title)
     const annotations=r.items.filter(i=>i.kind==='ink').map(i=>i.id)
     const keys=r.items.flatMap(i=>i.kind==='edge'?(edges.has(i.id)?endpoints(edges.get(i.id)):[]):i.kind?[]:[i.id])
     jump.disabled=!annotations.length&&!keys.some(k=>nodes.has(k))
     jump.onclick=()=>{
       focus=focus===r.number?null:r.number
       hovered=null
       highlight(s,rounds);markRow(rounds)
       locate([...new Set([...keys,...r.items.flatMap(i=>i.sources)])],annotations)
     }
     undo.innerHTML=ic('Undo2')
     undo.setAttribute('aria-label','撤回：'+label)
     undo.hidden=!canUndo(r.number)&&r.items.some(i=>i.edited||i.kind==='ink')
     undo.title='撤回 · '+label
     undo.onclick=()=>withdraw(r.number,r.items)
     els.push(row)
   })
   if(rounds.length>limit){
     const more=document.createElement('button')
     more.className='coMore'
     more.textContent='更早的更改'
     more.onclick=()=>{limit+=10;renderTimeline(s,rounds)}
     els.push(more)
   }
   timeline.replaceChildren(...els);markRow(rounds)
 }
 function markRow(rounds){
   for(const row of timeline.querySelectorAll('.coRound')){
     const current=Number(row.dataset.round)===(focus??rounds.at(-1)?.number)
     row.classList.toggle('current',current)
     row.firstChild.setAttribute('aria-pressed',String(current))
   }
 }
 function preview(target){
   const next=Number(target?.closest?.('.coRound')?.dataset.round)||null
   if(next===hovered)return
   hovered=next;highlight(getSummary(),currentRounds)
 }
 timeline.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')preview(e.target)})
 timeline.addEventListener('pointerleave',()=>preview(null))
 timeline.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))preview(e.target)})
 timeline.addEventListener('focusout',e=>{if(!timeline.contains(e.relatedTarget))preview(null)})
 function refresh(s){
   if(previousDoc!==s.docId){
     reset();previousDoc=s.docId;previousRevision=null
   }
   if(!s.coRounds?.length&&!timeline.childElementCount&&!marks.size){previousRevision=s.revision;return}
   const selection=s.selection.join(',')
   const changed=previousRevision!==s.revision
   const paths=new Set([...s.edges,...(s.annotations??[])].map(o=>o.id))
   const rounds=(s.coRounds??[]).map(r=>({...r,items:r.items.filter(i=>!i.kind||paths.has(i.id))})).filter(r=>r.items.length)
   currentRounds=rounds
   if(changed||selection!==previousSelection){focus=null;hovered=null}
   if(changed){
     renderTimeline(s,rounds)
   }
   else if(selection!==previousSelection)markRow(rounds)
   previousRevision=s.revision;previousSelection=selection
   highlight(s,rounds)
 }
 return {refresh,reset,record,context}
}
