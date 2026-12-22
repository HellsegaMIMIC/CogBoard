import {mountBackups} from './backup-ui.js'
import {setAtgContext,moreToolsHtml,workspaceSettingsHtml,workspace,renderDock,command,filterToolSearch,packTools} from './view.js'
import {toolFor,toolDescriptor,ensureTools,capabilitiesFor,loadCounts} from './tool-catalog.js'
import {ensureToolUI,toolUI} from './tool-ui-host.js'
import {openDocument,showMissingTools} from './open-guard.js'
import {makeToolClock} from './tool-clock.js'
import {makeOrigin,markExperiment} from './experiment-origin.js'
import {atgEntryConfig} from './tool-manifest.js'
import {readStudy} from './docs.js'
import {freshSymbol,kinds,markBroken,clone,id,byId,idsOf,linked,rowsFor,empty,assert,num,stringOK,bounds,point,ports,edge,node,validate,validateNode,remove,copySet,paste,makeRoom,snapshot,prepare} from './core.js'
import {evaluateScene,portSchema,renameScalarReferences} from './compute.js'
import {searchBindings} from './port-ui.js'
import {syncScience,carryScience,retryScience,previewScience,cancelScience} from './science-client.js'
import {database,readLastDoc,readDoc,backupScene,writeDoc,deleteDoc,download,downloadLegacy,serial} from './docs.js'
import {mountBridge} from './bridge.js'
import {boardNotes} from './board-notes.js'
import {$,esc,ic,toolMark,init,drawScene,toolView,camera,renderNode,position,wires,linkLine,element,layers,inspect,cells,keys,BASIC_EDIT_TYPES,CALLOUT_TONES,CODE_LANGS,swatchRow,toneRow} from './view.js'

import {mountInk} from './ink-workspace.js'
import {mountInkAI} from './ink-ai.js'
import {emptyInk,validateInk,syncInk,inkBounds,annotationBounds} from './ink.js'
let ink,inkAI,courses
const board=$('board'), editor=$('editor'), pop=$('pop'), clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi))
const prev=[],next=[]
let s=empty(), db, receipts=new Map(), gesture=null, editorSession=null, experimenting=null, tool='select',space=false, clipboard=null, pasteCount=0
let pendingOutput=null,lastMigration=null,documentEpoch=0
let nnController,nnControllerReady
let experimentHighlight=null,identityFocus=null
let noticeTimer, saveTimer,switching=false,generation=0,dirty=false,failed=false,starter=true,notify=()=>{},dragPayload=null
const selected=()=>s.nodes.filter(n=>s.selection.includes(n.id))
const selectedEdge=()=>s.edges.find(e=>s.selection.includes(e.id))
const selectedGroup=n=>n.group?s.nodes.filter(x=>x.group===n.group).map(x=>x.id):[n.id]
const activeInput=()=>document.activeElement?.matches('input,textarea,select,[contenteditable]')
const editing=()=>editorSession?[editorSession.node.id]:gesture||experimenting||activeInput()?s.selection:[]
function toast(msg,bad=false){
 clearTimeout(noticeTimer);$('toast').textContent=String(msg).slice(0,360);$('toast').hidden=false
 $('toast').classList.toggle('bad',bad);noticeTimer=setTimeout(()=>$('toast').hidden=true,bad?5200:2100)
}
function guard(fn){return (...args)=>{try{const r=fn(...args);if(r?.catch)r.catch(err=>toast(err.message,true))}catch(err){toast(err.message,true)}}}
function status(label,state){$('status').textContent=label;$('status').dataset.state=state}
function queueSave(delay=90){
 generation++;dirty=true;clearTimeout(saveTimer)
 if(!failed)status('正在保存','saving')
 saveTimer=setTimeout(save,delay)
}
async function save(){
 clearTimeout(saveTimer)
 if(gesture||experimenting||ink?.busy()){queueSave(200);return false}
 const stamp=generation
 try{
  await writeDoc(db,s,receipts)
  if(stamp===generation){
   dirty=false;failed=false;status('已保存','ok')
   window.dispatchEvent(new CustomEvent('mathboard:committed',{detail:{docId:s.docId,revision:s.revision}}))
  }
  return stamp===generation
 }catch(err){
  if(stamp===generation){
   failed=true;dirty=true;status('保存失败 · 重试','error')
   toast(err.name==='BoardConflictError'?err.message:'未写入本机：'+err.message+'。请导出 JSON 备份，腾出空间后点击重试。',true)
  }
  return false
 }
}
function paintInspector(result){
 const box=$('inspector'), top=box.scrollTop
 const active=document.activeElement?.id==='toolIdentityDetails'
 box.innerHTML=inspect(s,result)
 const n=s.selection.length===1?selected()[0]:null
 if(n&&(n.experimentOrigin||toolDescriptor(n.type)?.group!=='basic')){
  const origin=n.experimentOrigin
  const line=document.createElement('section');line.className='cb-experiment-origin'
  if(origin){
   const label=document.createElement('b');label.textContent='来自 '+origin.title;line.append(label)
   const button=document.createElement('button');button.type='button';button.dataset.act='highlightExperiment'
   button.setAttribute('aria-pressed',String(experimentHighlight===origin.batch))
   button.textContent='查看同次插入';line.append(button)
   const msg=document.createElement('small');msg.textContent='历史插入来源；当前信号以实际数据线为准。';line.append(msg)
  }else{line.textContent='来源未记录'}
  const identity=box.querySelector('#toolIdentityDetails')
  if(identity)identity.after(line);else box.append(line)
 }
 ink?.inspector();box.scrollTop=top
 if(active)$('toolIdentityDetails')?.focus({preventScroll:true})
 markPorts()
}
function paint(){
 if(s.nodes.length||s.ink?.strokes.length)starter=false
 $('starter').hidden=!starter
 if(document.activeElement!==$('title'))$('title').value=s.title
 board.toggleAttribute("data-playing",running.size>0)
 const computed=drawScene(s,running);ink?.paint();layers(s);paintBatchOutline();paintInspector(computed);courses?.paint?.()
 $('undo').disabled=!prev.length;$('redo').disabled=!next.length
 $('locate').disabled=!s.selection.length&&!ink?.ids().length
 notify()
 if(!running.size)syncScience(s,scienceRefresh)
}
function scienceRefresh(){
 if(running.size||experimenting)return
 drawScene(s,running)
 if(!activeInput()&&!editorSession)paintInspector()
 notify();syncScience(s,scienceRefresh)
}
function choose(ids){
 s.selection=[...new Set(ids)]
 if(ids.length!==1||byId(s,ids[0])?.experimentOrigin?.batch!==experimentHighlight)experimentHighlight=null
 paintBatchOutline()
 // Keep live experiment targets attached until mathStart has read their CTM.
 for(const n of s.nodes)element(n.id)?.classList.toggle('selected',ids.includes(n.id))
 wires(s);layers(s);paintInspector();notify()
 $('locate').disabled=!s.selection.length&&!ink?.ids().length
 queueSave(120)
}
function setTool(type){
 if(type!=='ink')ink?.leave()
 if(type==='ink'&&tool!=='ink'){
   pendingOutput=null
   if(s.selection.length)choose([])
   markPorts()
 }
 tool=type;toolView(type)
 starter=false;$('starter').hidden=true
}
const {running,stop,stopAll,play}=makeToolClock({
 lookup:key=>byId(s,key),profile:n=>toolUI(n.type)?.clock,
 busy:()=>gesture||experimenting||activeInput()||editorSession,bump:()=>s.revision++,
 beforeStart:cancelScience,paint,refresh:paintMeasurements,save:()=>queueSave(0)
})
function paintMeasurements(changed,playing=true){
 // Re-evaluate the active document once, then redraw just the downstream
 // closure. No async scheduling here. Leave the Play/Pause target attached.
 const result=evaluateScene(s),bySource=new Map()
 for(const d of result.dependencies){
   const key=d.from.split('.')[0]
   if(!bySource.has(key))bySource.set(key,[])
   bySource.get(key).push(d.to.split('.')[0])
 }
 const affected=new Set(changed)
 for(const key of affected)for(const child of bySource.get(key)??[])affected.add(child)
 const selectedId=s.selection.length===1?s.selection[0]:null
 for(const key of affected){
  const n=byId(s,key)
  if(!n||n.hidden)continue
  const ui=toolUI(n.type);
  if(playing&&changed.has(key)&&ui?.advance)ui.advance(element(n.id),n,result.values[key])
  else renderNode(s,n,running.has(key),result)
  if(selectedId!==key||activeInput())continue
  if(ui?.inspectLive)ui.inspectLive($('inspector'),n,result.values[key])
  else paintInspector(result)
 }
}
function historyPush(stack,value){
 stack.push(value)
 // Limit memory use on image-heavy documents. JSON and IndexedDB omit undo states.
 const mb=value.nodes.reduce((total,n)=>total+(n.src?.length||0)+(n.type==='atg'?JSON.stringify(n.config).length*4:n.type==='nnTrainer'&&n.training?JSON.stringify(n.training).length*4:0),0)
 const max=mb?Math.max(3,Math.min(90,Math.floor(64000000/mb))):90
 if(stack.length>max)stack.splice(0,stack.length-max)
}
function commit(before,after,keepRev=false){
 if(!keepRev)after.revision=before.revision+1
 syncInk(before,after)
 validate(after,validateMath)
 const reviewed=new Set(before.ink?.strokes.filter(st=>st.attachment?.review).map(st=>st.id))
 const needReview=after.ink?.strokes.some(st=>st.attachment?.review&&!reviewed.has(st.id))
 if(needReview)toast('所附对象已重排 · 圈线仅跟随外框，请复核原落点',true)
 historyPush(prev,before);next.length=0;s=after;invalidateLt(after)
 for(const key of [...running.keys()])if(!byId(s,key)||byId(s,key).locked||byId(s,key).hidden)stop(key,false)
 paint();queueSave()
}
// Deep-copy math data (which existing pointer handlers mutate in place),
// never the immutable sample arrays. The shallow relation arrays and all
// point data are replaced rather than edited in the previous revision.
function sceneCopy(doc){
 const c=clone({...doc,ink:undefined})
 if(doc.ink)c.ink={...doc.ink,strokes:[...doc.ink.strokes],sources:[...doc.ink.sources],annotations:[...doc.ink.annotations]}
 else delete c.ink
 return c
}
function inkOnlyPaint(appended){
 starter=false;$('starter').hidden=true
 if(appended)ink.append(appended)
 else ink.paint()
 if(s.selection.length)paintInspector()
 $('undo').disabled=!prev.length;$('redo').disabled=!next.length
 $('locate').disabled=!s.selection.length&&!ink.ids().length
 inkAI.refresh()
 // The bridge's normal refresh constructs a full math snapshot. Synchronize
 // its visible panel only, never run the scientific engine for a brush mark.
 if(!$('ai').hidden)notify()
 queueSave(230)
}
function editInk(change,appended=null){
 assert(!gesture&&!experimenting&&!editorSession&&!running.size,'请结束其他操作并暂停播放')
 const copy=sceneCopy(s)
 copy.ink??=emptyInk()
 if(appended)copy.ink.strokes.push(appended)
 else {change(copy.ink,copy);syncInk(s,copy)}
 copy.revision=s.revision+1
 validateInk(copy);carryScience(s,copy)
 historyPush(prev,s);next.length=0
 s=copy;inkOnlyPaint(appended)
}
function update(change){
 if(gesture||experimenting||editorSession||ink?.busy()||inkAI?.busy())return
 const copy=sceneCopy(s);change(copy);commit(s,copy)
}
function history(back){
 if(gesture||experimenting||editorSession||ink?.busy()||inkAI?.busy())return
 nnController?.stop(undefined,false)
 const from=back?prev:next,to=back?next:prev
 if(!from.length)return
 stopAll(false)
 const old=from.pop(),v=s.viewport
 const onlyInk=(old.ink||s.ink)&&old.title===s.title&&JSON.stringify(old.study)===JSON.stringify(s.study)&&
   JSON.stringify([s.nodes,s.edges,s.selection])===JSON.stringify([old.nodes,old.edges,old.selection])
 old.revision=s.revision+1;old.viewport={...v}
 if(onlyInk)carryScience(s,old)
 historyPush(to,s);s=old;invalidateLt(s,true)
 if(onlyInk)inkOnlyPaint()
 else{paint();queueSave()}
}
function fitScene(scene,keys=null,zoomMax=1,round=false){
 const nodes=scene.nodes.filter(n=>!n.hidden&&(!keys||keys.includes(n.id)))
 if(!keys&&scene.ink){
  const b=inkBounds(scene)
  if(b)nodes.push(b)
  for(const a of scene.ink.annotations){
   const extent=annotationBounds(scene,a)
   if(extent)nodes.push(extent)
  }
 }
 const box=bounds(nodes)
 if(box&&round)box.padY=156
 fitBounds(scene,box,zoomMax)
}
function fitBounds(scene,box,zoomMax=1){
 if(!box)return
 const w=board.clientWidth,h=board.clientHeight,zoom=clamp(Math.min(zoomMax,(w-(box.padX??90))/box.w,(h-(box.padY??80))/box.h),.25,4)
 const x=box.alignX==='start'?(box.padX??90)/2-box.x*zoom:w/2-(box.x+box.w/2)*zoom
 scene.viewport={x,y:h/2-(box.y+box.h/2)*zoom,zoom}
}
function focusBounds(box,max=1){
 fitBounds(s,box,max);camera(s.viewport);ink?.box();wires(s);queueSave()
}
function focusInk(keys){
 const b=inkBounds(s,keys)
 if(!b)return
 // Keep original world samples. Only the camera changes.
 const tmp={nodes:[b]}
 fitScene(tmp,null,1.5)
 s.viewport=tmp.viewport;camera(s.viewport);ink.box();wires(s);queueSave()
}
function focusObject(key){
 if(!byId(s,key)||byId(s,key).hidden)return toast('对象已隐藏或不在当前文档')
 setTool('select');choose([key]);toggleTab(false);fit([key],1.25)
}
function fit(keys=null,max=1){
 fitScene(s,keys,max);camera(s.viewport);ink?.box();wires(s);queueSave()
}
function zoomAt(z,x=board.clientWidth/2,y=board.clientHeight/2){
 const o=s.viewport,zoom=clamp(z,.25,4),r=zoom/o.zoom
 s.viewport={x:clamp(x-(x-o.x)*r,-1e7,1e7),y:clamp(y-(y-o.y)*r,-1e7,1e7),zoom}
 camera(s.viewport);ink?.box()
 if(selectedEdge())wires(s)
 queueSave(160)
}
function local(e){const r=board.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
function world([x,y]){const v=s.viewport;return [(x-v.x)/v.zoom,(y-v.y)/v.zoom]}
function center(){return world([board.clientWidth/2,board.clientHeight/2])}
let formulaEditor,mathEditor,courseLoading,experimentDispose,toolFileSession
const validateMath=(...args)=>formulaEditor?.validateMath(...args)
const isCompute=n=>!!n&&typeof toolUI(n.type)?.edit==='function'
async function enableTypes(types){
 await ensureTools(types);await ensureToolUI(types)
 if(types.includes('formula'))formulaEditor=await import('./formula-render.js')
 if(types.some(type=>toolUI(type)?.edit))mathEditor=await import('./math-tool-ui.js')
}
async function readCandidate(raw,{original=null,upgradeConditions=false,retry}={}){
 const result=await openDocument(raw,{original,upgradeConditions,validateMath})
 if(!result.missing){
  try{await enableTypes(result.scene.nodes.map(n=>n.type));validate(result.scene,validateMath)}
  catch(e){
   if(e.name!=='MissingTool')throw e
   result.missing=result.scene.nodes.filter(n=>n.type===e.type).map(n=>({id:n.id,type:n.type,reason:e.message}))
   result.original=original??new Blob([JSON.stringify(raw)],{type:'application/json'})
   result.scene=raw
  }
 }
 if(result.missing){showMissingTools(result,{retry:guard(retry??(()=>{})),download});return null}
 return result
}
const getState=(q={})=>{
 const out=snapshot(s,q,editing());out.ink.selectionCount=ink?.ids().length??0;out.runtime=mathEditor?.engineInfo??{engine:'专业数学引擎按需加载'};out.playing=[...running.keys()]
 out.tools=capabilitiesFor(s,workspace.current().ids,false);return out
}
const engineEvidence=()=>mathEditor?.engineEvidence()??{engine:'专业数学引擎按需加载',calls:{}}
async function applyOps(batch,deadline=0,authorized=()=>false,verify=async()=>false,guardPlan=()=>{}){
 try{
  const current=()=>assert(authorized()&&Date.now()<deadline,'本次授权或工具请求已过期，请重新读取后再操作')
  current()
  assert(batch?.docId===s.docId,'错误文档，请重新读取当前白板')
  const doc=s.docId
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(batch))))).map(x=>x.toString(16).padStart(2,'0')).join('')
  current()
  assert(doc===s.docId,'文档已切换，请重新授权')
  const hit=receipts.get(batch.requestId)
  if(hit){assert(hash===hit.hash,'requestId 已用于不同请求');return {...hit.result,duplicate:true}}
  assert(!running.size,'RC 正在播放，请暂停后重新 get_state 再提交更改')
  assert(!gesture&&!experimenting&&!editorSession&&!activeInput()&&!ink.busy()&&!inkAI.busy()&&!document.querySelector('dialog[open]'),'用户正在编辑，稍后重新读取')
  assert(batch.baseRevision===s.revision,'修订号冲突，请重新 get_state')
  assert(Array.isArray(batch.ops)&&batch.ops.length>0&&batch.ops.length<=256,'每批 1–256 项')
  const requested=batch.ops.filter(op=>op?.op==='create').map(op=>op.type)
  assert(requested.every(type=>toolDescriptor(type)?.ai!==false),'工具未授权创建')
  if(requested.length){assert(await verify(),'本次编辑已过期，请重新读取');await enableTypes(requested);current()}
  assert(doc===s.docId&&batch.baseRevision===s.revision,'加载工具期间白板已改变，请重新读取')
  assert(!running.size&&!gesture&&!experimenting&&!editorSession&&!activeInput()&&!ink.busy()&&!inkAI.busy()&&!document.querySelector('dialog[open]'),'用户正在编辑，稍后重新读取')
  const plan=prepare(s,batch,validateMath,inkAI.authorizeAnnotation)
  guardPlan(s,plan)
  const risky=plan.removed.filter(k=>byId(s,k)||s.edges.some(e=>e.id===k&&e.kind==='data'))
  if((risky.length||plan.truncations.length)&&!confirm('外部智能体请求'+[risky.length?'删除或解除 '+risky.length+' 个已有对象或数据关联':'',plan.truncations.length?'缩小 '+plan.truncations.length+' 个非空矩阵或向量并截断数据':''].filter(Boolean).join('，')+'。确认本批操作？'))throw Error('用户已取消更改')
  // A tab or document may have changed while a dialog was open. Only the
  // server's still-live, dispatched ticket may commit, and check again
  // after the round trip to protect a new edit or focus change.
  assert(await verify(),'本次编辑已过期，请重新读取')
  current()
  assert(doc===s.docId&&batch.baseRevision===s.revision,'确认期间白板已改变，请重新读取')
  assert(!running.size&&!gesture&&!experimenting&&!editorSession&&!activeInput()&&!ink.busy()&&!inkAI.busy()&&!document.querySelector('dialog[open]'),'用户正在编辑，稍后重新读取')
  if(plan.focus?.length){
    const visible=plan.scene.nodes.filter(n=>plan.focus.includes(n.id))
    const oldSel=selected().filter(n=>byId(plan.scene,n.id))
    fitScene(plan.scene,[...visible,...oldSel].map(n=>n.id),1,true)
  }
  for(const key of plan.changedIds)stop(key)
  guardPlan(s,plan)
  const scene=plan.scene,changed=new Set(plan.changedIds)
  const existing=new Set(s.nodes.map(n=>n.id))
  const items=[]
  const surviving=new Set(scene.nodes.map(n=>n.id))
  const sources=id=>(plan.replies.get(id)??[]).filter(k=>surviving.has(k))
  // Keep the action, never a second copy of the edited content.
  const actions=new Map()
  for(const op of batch.ops){
    if(!existing.has(op.id))continue
    const keys=Object.keys(op.changes??{})
    const action=op.op==='move'?'move':op.op==='setCell'?'cell':
      keys.length===1&&keys[0]==='name'?'rename':
      keys.some(k=>['latex','expr','rows','values','v','text','url','lang','highlight','sourceUrl','source','config'].includes(k))?'content':
      keys.some(k=>k==='w'||k==='h')?'resize':keys.includes('color')?'color':'edit'
    actions.set(op.id,actions.has(op.id)&&actions.get(op.id)!==action?'edit':action)
  }
  for(const n of scene.nodes)if(changed.has(n.id))
    items.push({id:n.id,sources:sources(n.id),...(existing.has(n.id)?{edited:true,action:actions.get(n.id)??'edit'}:{})})
  for(const e of scene.edges)if(changed.has(e.id))items.push({id:e.id,kind:'edge',sources:sources(e.id)})
  for(const a of scene.ink?.annotations??[])if(changed.has(a.id))items.push({id:a.id,kind:'ink',sources:[]})
  let round
  if(items.length){
    const rounds=scene.coRounds??=[]
    round=(rounds.at(-1)?.number??0)+1
    if(!rounds.at(-1)?.items.length)rounds.pop()
    rounds.push({number:round,time:Date.now(),items})
    if(rounds.length>1500)rounds.shift()
  }
  const result={ok:true,revision:plan.scene.revision,changedIds:plan.changedIds,round}
  commit(s,plan.scene,true)
  receipts.set(batch.requestId,{hash,result})
  if(receipts.size>500)receipts.delete(receipts.keys().next().value)
  if(!round)toast('AI 编辑 · 已应用 '+batch.ops.length+' 项操作，可一次撤销')
  queueSave(0);return result
 }catch(err){return {ok:false,code:err.code,error:err.message,index:err.index??-1,revision:s.revision}}
}
async function switchTo(scene,history=[],show=false,autoFit=false){
 assert(!switching,'上一张白板正在提交，请稍后再切换')
 assert(!gesture&&!experimenting&&!editorSession,'请先完成当前编辑')
 validate(scene,validateMath)
 switching=true
 try{
  ink?.cancel();stopAll(false);invalidateLt(s,true);nnController?.dispose()
  if(scene.study)await courseUI()
  if(dirty&&!(await save()))throw Error('本次保存未完成或有更新笔迹，已阻止切换。请保存再试，必要时导出 JSON。')
  assert(!dirty&&!ink?.busy()&&!gesture&&!editorSession&&!experimenting,'刚刚又有新操作，请完成后重新切换')
  for(const type of new Set(s.nodes.map(n=>n.type)))toolUI(type)?.dispose?.()
  pendingOutput=null;lastMigration=null;experimentHighlight=null;identityFocus=null;ink?.reset();cancelScience()
  s=scene;receipts=new Map(history);prev.length=next.length=0;starter=show;generation++;documentEpoch++
  tool='select';toolView(tool);$('search').value='';courses?.layout?.(s)
  if(autoFit){const placement=courses?.area?.('initial');if(placement)fitBounds(s,placement);else fitScene(s)}
  // Queue the target's full transaction immediately. The recent pointer
  // and board are one strict commit. A reload sees old OR new, never a
  // pointer to a half-written board.
  dirty=true;status('正在保存','saving')
  const committed=save()
  paint()
  await committed
 }finally{switching=false}
}
async function load(key){
 if(key===s.docId)return
 const row=await readDoc(db,key)
 assert(row,'白板不存在');const result=await readCandidate(row.scene,{upgradeConditions:row.fromPreviousStore===true,retry:()=>load(key)})
 if(result)await switchTo(result.scene,row.receipts)
}
let courseCatalog,openingCourse=false
const routes=async()=>courseCatalog??=await import('./course-catalog.js')
async function courseUI(){
 if(!courseLoading)courseLoading=Promise.all([import('./atg-courses.js'),routes()]).then(([{mountCourses}])=>{
  courses=mountCourses({scene:()=>s,update,openCourse:guard(openCourse),focus:focusObject,fit,focusBounds,toast,panHeld:()=>space,create:guard(createAtg),progress:()=>readStudy(db)})
  return courses
 }).catch(e=>{courseLoading=null;throw e})
 return courseLoading
}
async function showExamples(){
 const catalog=await routes(),saved=new Set((await readDoc(db).catch(()=>[])).map(d=>d.docId))
 openPop($('docs'),await catalog.examplesHtml(s.docId,saved,esc))
}
async function openCourse(index){
 if(openingCourse)return
 openingCourse=true
 try{
  const r=(await routes()).courseRoute(index)
  if(s.docId===r.docId)return r.position&&courses?.area?.(r.position)?courses.show(r.position):fit()
  const row=await readDoc(db,r.docId)
  if(row){
   const result=await readCandidate(row.scene,{upgradeConditions:row.fromPreviousStore===true,retry:()=>openCourse(index)})
   if(!result)return
   await switchTo(result.scene,row.receipts)
   if(r.restorePosition)courses?.show?.(r.restorePosition)
   return
  }
  const response=await fetch(r.template,{cache:'no-store'})
  assert(response.ok,'课程文件缺失，当前白板已保留')
  const rawCourse=await response.json()
  if(r.docId==='course-01A'||r.docId==='course-01C'){
   for(const n of (rawCourse.nodes??[]).filter(x=>x.type==='rc'&&!x.ltspice)){
    const props=await initialLt('ltspice-dual-rc',{a:n.initial?.[0]??1,b:n.initial?.[1]??0});
    n.ltspice=true;n.ltResults=props.ltResults;
   }
  }
  const result=await readCandidate(rawCourse,{retry:()=>openCourse(index)})
  if(!result)return
  const scene=result.scene
  scene.docId=r.docId
  if(r.expectedStudy)assert(scene.study?.key===r.expectedStudy,'学习板与课程编号不符')
  await switchTo(scene,[],false,true)
 }finally{openingCourse=false}
}
async function openExample(name){
 const targetId='course-example-'+name
 if(s.docId===targetId)return fit()
 const row=await readDoc(db,targetId)
 if(row){
  const result=await readCandidate(row.scene,{upgradeConditions:row.fromPreviousStore===true,retry:()=>openExample(name)})
  if(result)await switchTo(result.scene,row.receipts)
  return
 }
 const response=await fetch((await routes()).sampleRoute(name),{cache:'no-store'})
 assert(response.ok,'该示例文件不存在，可以继续使用白板或从本机导入 JSON。')
 const raw=await response.json()
 const result=await readCandidate(raw,{retry:()=>openExample(name)})
 if(!result)return
 result.scene.docId=targetId
 await switchTo(result.scene,[],false,true)
}
async function openLtCourse(circuitId){
 const targetId='course-lt-course-'+circuitId
 if(s.docId===targetId)return fit()
 const existing=await readDoc(db,targetId)
 if(existing){
  const result=await readCandidate(existing.scene,{upgradeConditions:existing.fromPreviousStore===true,retry:()=>openLtCourse(circuitId)})
  if(result)await switchTo(result.scene,existing.receipts)
  return
 }
 const doc=s.docId,epoch=documentEpoch;
 const [{ALL_BENCH_CIRCUITS},{PLCDEV_LESSONS},{buildPlcdevLessonBoard}]=await Promise.all([
  import('./circuit-catalog-data.js'),
  import('./courses/plcdev/curriculum.js'),
  import('./courses/plcdev/board-builder.js')
 ]);
 const meta=ALL_BENCH_CIRCUITS.find(c=>c.id===circuitId),lesson=PLCDEV_LESSONS[circuitId]??null;
 assert(meta?.ltspiceSpec,'该课板不存在');
 const needed=['circuitBench','externalPlot',...(lesson?.latex?['formula']:[]),...(lesson?.has3d?['circuit3d']:[])];
 await enableTypes(needed);
 const props=await initialLt(circuitId);
 assert(s.docId===doc&&documentEpoch===epoch&&!switching&&!gesture&&!editorSession,'白板已切换');
 const scene=buildPlcdevLessonBoard({circuitId,meta,props,lesson,node,edge,empty,kinds});
 scene.docId=targetId;
 await switchTo(scene,[],false,true);
}
async function openReaderCourse(readerId){
 const targetId='course-reader-'+readerId
 if(s.docId===targetId)return fit()
 const existing=await readDoc(db,targetId)
 if(existing){
  const result=await readCandidate(existing.scene,{upgradeConditions:existing.fromPreviousStore===true,retry:()=>openReaderCourse(readerId)})
  if(result)await switchTo(result.scene,existing.receipts)
  return
 }
 const doc=s.docId,epoch=documentEpoch;
 const [{PLCDEV_READER_BOARDS},{buildPlcdevReaderBoard}]=await Promise.all([
  import('./courses/plcdev/curriculum.js'),
  import('./courses/plcdev/board-builder.js')
 ]);
 const readerBoard=PLCDEV_READER_BOARDS[readerId];
 assert(readerBoard,'该真板原理图研读课板不存在');
 const scene=await buildPlcdevReaderBoard({readerBoard,node,edge,empty});
 assert(s.docId===doc&&documentEpoch===epoch&&!switching&&!gesture&&!editorSession,'白板已切换');
 scene.docId=targetId;
 await switchTo(scene,[],false,true);
}
function showCombinations(){return openExperiments('tensor','')}
const experimentModule=()=>expUiMod?Promise.resolve(expUiMod):import('./experiment-catalog-ui.js').then(m=>(expUiMod=m))
const experimentFence=()=>({doc:s.docId,epoch:documentEpoch,revision:s.revision})
const experimentCurrent=t=>t.doc===s.docId&&t.epoch===documentEpoch&&t.revision===s.revision&&!switching
function checkExperiment(t){
 assert(experimentCurrent(t),'白板或参数已变化；未插入，请在当前白板重试')
 assert(!gesture&&!experimenting&&!editorSession&&!ink?.busy()&&!inkAI?.busy()&&!running.size,'请先完成当前编辑并暂停播放；未插入任何卡')
}
function commitExperiment(t,change){
 checkExperiment(t)
 const copy=sceneCopy(s)
 change(copy)
 validate(copy,validateMath)
 setTool('select')
 commit(s,copy)
 return experimentFence()
}
function addExperiment(copy,nodes,edges,origin,selection,owner){
 if(origin)markExperiment(nodes,origin,owner)
 copy.nodes.push(...nodes);copy.edges.push(...edges)
 copy.selection=selection
 fitScene(copy,nodes.map(n=>n.id))
}
async function insertCombination(key){
 const token=experimentFence(), m=await experimentModule()
 const res=await m.getTensorTemplate(key)
 const result=await readCandidate(res,{retry:()=>insertCombination(key)})
 if(!result)return
 checkExperiment(token)
 const source=result.scene
 const area=bounds(source.nodes),[x,y]=center()
 assert(area,'组合没有对象')
 const place=makeRoom(s,{x:x-area.w/2,y:y-area.h/2,w:area.w,h:area.h})
 commitExperiment(token,copy=>{
  const start=copy.nodes.length
  paste(copy,copySet(source,source.nodes.map(n=>n.id)),Math.round(place.x-area.x),Math.round(place.y-area.y))
  const inserted=copy.nodes.slice(start);for(const n of inserted)n.group=null
  markExperiment(inserted,makeOrigin(key,m.experimentTitle(key)))
  fitScene(copy,copy.selection)
 })
 toast('已插入可拆组合，可一次撤销')
}
async function insertNnCourse(key){
 const token=experimentFence()
 const m=await import('./nn-courses.js')
 const info=m.nnCourses.find(d=>d.id===key)
 assert(info,'未知神经网络实验')
 await enableTypes(key==='nn-attention'?['matrix','scalar','calculation','nnProbe']:key==='nn-convolution'?['vector','calculation','nnProbe']:['nnDataset','nnNetwork','nnTrainer','nnGraph','nnProbe','externalPlot'])
 checkExperiment(token)
 const source=m.createNnRecipe(key,{node,edge,empty})
 const area=bounds(source.nodes),[x,y]=center()
 const place=makeRoom(s,{x:x-area.w/2,y:y-area.h/2,w:area.w,h:area.h})
 commitExperiment(token,copy=>{
  const start=copy.nodes.length
  paste(copy,copySet(source,source.nodes.map(n=>n.id)),Math.round(place.x-area.x),Math.round(place.y-area.y))
  const inserted=copy.nodes.slice(start);for(const n of inserted)n.group=null
  markExperiment(inserted,makeOrigin(key,info.title));fitScene(copy,copy.selection)
 })
 toast('已插入；讲解便签可删，运算卡各自独立')
}
async function freezeLink(e){
 const doc=s.docId,{recoverySource}=await import('./atg-combinations.js')
 assert(doc===s.docId&&s.edges.some(link=>link.id===e.id&&link.from===e.from&&link.to===e.to),'连线已改变，请重试')
 const [_,target]=idsOf(e),port=e.to.split('.')[1]
 editableEdge(e)
 const n=byId(s,target),source=byId(s,idsOf(e)[0])
 const value=recoverySource(n,port,evaluateScene(s))
 assert(value!==undefined,'此处不能保留为本地输入。请重新绑定；实时条件不能作为静态证明。')
 update(copy=>{
  const n=byId(copy,target)
  n.config[port]=clone(value)
  remove(copy,[e.id]);toolFor(n.type)?.connect?.(n,port)
  n.inputSnapshots={...n.inputSnapshots,[port]:{from:e.from,label:source.name,revision:s.revision}}
  copy.selection=[target]
 })
 toast('已断开并保留本地输入副本，数据不再随上游更新')
}
const popAnchors=['moreTools','workspaceSettings','experimentsBtn']
let experimentMenuEpoch=0
function closePop(focusAnchor=false){
 const current=popAnchors.map($).find(el=>el?.getAttribute('aria-expanded')==='true')
 experimentMenuEpoch++;pop.hidden=true;for(const id of popAnchors)$(id)?.setAttribute('aria-expanded','false')
 if(current&&focusAnchor)current.focus()
}
function openPop(target,html){
 if(target.id!=='experimentsBtn')experimentMenuEpoch++
 const isMore=target.id==='moreTools',isSettings=target.id==='workspaceSettings'
 for(const id of popAnchors)$(id)?.setAttribute('aria-expanded',String(target.id===id))
 pop.classList.toggle('tool-drawer',isMore);pop.classList.toggle('workspace-settings',isSettings);pop.classList.toggle('experiment-drawer',target?.id==='experimentsBtn');pop.classList.toggle('examples-drawer',html.includes('id="examplesCatalog"'))
 pop.innerHTML=html;pop.hidden=false;pop.scrollTop=0
 positionPop(target)
}
function positionPop(target){
 if(pop.hidden||!target?.isConnected)return
 const dock=target.id==='moreTools'||target.id==='workspaceSettings'||target.id==='experimentsBtn'
 const r=target.getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight
 pop.style.left=Math.max(5,Math.min(innerWidth-w-8,dock?r.right-w:r.left))+'px'
 const below=r.bottom+6,above=r.top-h-6
 const preferred=below+h+8<=innerHeight||r.top<innerHeight-r.bottom?below:above
 pop.style.top=Math.max(6,Math.min(innerHeight-h-8,preferred))+'px'
}
pop.addEventListener('toggle',ev=>{
 if(ev.target.closest('#toolLibrary'))positionPop($('moreTools'))
 if(ev.target.closest('#experimentCatalog'))positionPop($('experimentsBtn'))
},true)
function openLibrary(pack=null,focusSearch=false){
 openPop($('moreTools'),moreToolsHtml(pack))
 if(focusSearch)$('toolSearch')?.focus({preventScroll:true})
}
let expState={tab:'全部',query:''},expUiMod=null,experimentData=null,availability=null,availabilityAt=0
async function openExperiments(tab=expState.tab,query=expState.query,focusSearch=false){
 const request=++experimentMenuEpoch
 if($('experimentsBtn')?.getAttribute('aria-expanded')!=='true')
  openPop($('experimentsBtn'),'<p role="status">正在读取本机实验目录…</p>')
 const m=await experimentModule()
 const cards=await (experimentData??=(m.experimentCards().catch(e=>{experimentData=null;throw e})))
 if(request!==experimentMenuEpoch||pop.hidden)return
 expState={tab:m.normalizeExperimentTab(tab),query:query.slice(0,120)}
 openPop($('experimentsBtn'),m.renderExperimentDrawer(ic,expState.tab,expState.query,cards))
 if(focusSearch){const el=$('expSearch');el?.focus({preventScroll:true});if(el)el.setSelectionRange(el.value.length,el.value.length)}
 const body=$('experimentCatalog')
 if(body?.querySelector('[data-lt-provider],#expSignalSource')){
  if(!availability||Date.now()-availabilityAt>15000){
   availabilityAt=Date.now()
   availability=m.readExperimentAvailability().catch(()=>[])
  }
  const rows=await availability
  if(body.isConnected&&request===experimentMenuEpoch){m.populateExperimentAvailability(body,rows);positionPop($('experimentsBtn'))}
 }
}
function openWorkspace(){
 openPop($('workspaceSettings'),workspaceSettingsHtml())
}
const readImage=file=>new Promise((ok,no)=>{
 const r=new FileReader();r.onerror=()=>no(Error('图片读取失败'));r.onload=()=>ok(r.result);r.readAsDataURL(file)
})
async function imageNode(file,xy=center()){
 const doc=s.docId
 assert(file && ['image/png','image/jpeg'].includes(file.type)&&file.size<=6291456,'请选择 6 MiB 以内 PNG 或 JPEG')
 const src=await readImage(file),image=new Image()
 image.src=src;await image.decode();assert(image.width*image.height<=4e7,'图片像素数过多')
 const scale=Math.min(380/image.width,280/image.height,1),w=Math.max(24,image.width*scale),h=Math.max(24,image.height*scale)
 assert(doc===s.docId,'文档已切换')
 const n=node('image',xy[0]-w/2,xy[1]-h/2,{src,w,h,name:file.name.slice(0,90)})
 const spot=makeRoom(s,n);n.y=spot.y
 insert(n)
}
async function importDoc(file,fitCopy=false,restored=false){
 if(!file)return
 assert(file.size<=30000000,'仅支持不超过 30 MB 的 JSON。原白板未改变。')
 let doc,migration
 try{
  migration=await readCandidate(JSON.parse(await file.text()),{original:file,upgradeConditions:true,retry:()=>importDoc(file,fitCopy,restored)})
  if(!migration)return
  doc=migration.scene
  for(const n of doc.nodes.filter(n=>n.type==='image')){
    const img=new Image();img.src=n.src;await img.decode();assert(img.width*img.height<=4e7,'图片像素过多')
  }
 }catch(err){throw Error('导入失败 · '+err.message.slice(0,160)+'。原白板未改，请检查文件或重新导出。')}
 if(restored)doc.title=doc.title.slice(0,94).replace(/（恢复副本）$/u,'')+'（恢复副本）'
 doc.docId=id('doc');if(fitCopy)fitScene(doc);await switchTo(doc)
 if(failed)return
 lastMigration={summary:migration.summary??[],needsReview:migration.needsReview??[],title:doc.title}
 toast(lastMigration.needsReview.length?'副本有 '+lastMigration.needsReview.length+' 项需复核，请查看迁移报告。':restored?'已恢复为副本，原白板未改变':'已导入独立副本，原白板未改变')
 if(lastMigration.needsReview.length&&!fitCopy)showMigration()
}
function showMigration(){
 const details=lastMigration
 if(!details)return toast('本次会话尚未导入白板。')
 const items=a=>a.map(x=>typeof x==='string'?x:JSON.stringify(x))
 const lines=[details.title,...items(details.summary),...(details.needsReview.length?['','需要人工复核：',...items(details.needsReview)]:['','没有需人工复核的条目。'])]
 $('migrationDetails').textContent=lines.join('\n')
 $('migrationDialog').showModal()
}
function retryCalculations(){
 if(running.size)return toast('请暂停播放，再重试本机科学计算')
 return retryScience(s,scienceRefresh)
}
async function diagnostics(){
 const res=await fetch('/science/status',{method:'POST',headers:{'Content-Type':'application/json','X-MathBoard-Client':'1'},body:'{}',credentials:'same-origin',signal:AbortSignal.timeout(12000)})
 const data=await res.json()
 $('migrationDetails').textContent='AI白板（CogBoard） · 本机科学后端\n'+JSON.stringify(data,null,2)
 $('migrationDialog').showModal()
}
function insert(n){
 update(copy=>{copy.nodes.push(n);copy.selection=[n.id]})
}
async function createAtg(variant,config,{candidate=false,entry=null}={}){
 const doc=s.docId,epoch=documentEpoch
 await enableTypes(['atg'])
 assert(doc===s.docId&&epoch===documentEpoch&&!switching&&!editorSession,'白板已变化，请重试')
 setTool('select')
 const [x,y]=center(),[w,h]=kinds.atg
 if(entry?.mode){
  const {standaloneAtg}=await import('./atg-runtime.js')
  config=atgEntryConfig(entry.id,standaloneAtg(variant))
  assert(doc===s.docId&&epoch===documentEpoch&&!switching,'白板已切换，未创建工具')
 }
 const label=entry?.title??command(variant)?.title??variant
 const props={tool:variant,name:candidate?'独立候选 · '+label:label,...(config===undefined?{}:{config:clone(config)})}
 const n=makeRoom(s,node('atg',Math.round(x-w/2),Math.round(y-h/2),props))
 insert(n)
 if(byId(s,n.id))fit([n.id],1)
}
async function insertExternalCase(sourceId,withPlot,template){
 const token=experimentFence(),{externalSources}=await import('./external-stream.js')
 const meta=(await externalSources(true)).find(x=>x.id===sourceId)
 assert(meta&&(meta.available||sourceId.startsWith('ltspice-')),'这个本机来源不可用；未插入卡片')
 await enableTypes(withPlot?['externalSource','externalPlot']:['externalSource'])
 const m=withPlot?await experimentModule():null
 checkExperiment(token)
 const [x,y]=center(),[sw,sh]=kinds.externalSource,[pw,ph]=kinds.externalPlot
 const gap=94,groupW=sw+(withPlot?gap+pw:0),groupH=withPlot?Math.max(sh,ph):sh
 const place=makeRoom(s,{x:Math.round(x-groupW/2),y:Math.round(y-groupH/2),w:groupW,h:groupH})
 const source=node('externalSource',place.x,place.y,{name:meta.title,sourceId})
 const dest=withPlot?node('externalPlot',place.x+sw+gap,place.y,{name:meta.kind==='sensor'?'温度对照曲线':'输入与响应对照'}):null
 const key=template??({'ltspice-rc':'exp-rc-live','thermal-live':'exp-thermal'}[sourceId]||'source-'+sourceId.toLowerCase())
 const origin=dest?makeOrigin(key,key.startsWith('exp-')?m.experimentTitle(key):'来源与示波器 · '+meta.title.slice(0,82)):null
 commitExperiment(token,copy=>addExperiment(copy,dest?[source,dest]:[source],dest?[edge(source.id+'.series',dest.id+'.seriesA','data')]:[],origin,[dest?.id??source.id]))
 if(dest)toast('已插入 2 张卡与 1 条数据线。由你手动启动来源。')
}
function genericToolContext(n,scene,computed){
 const doc=scene.docId,epoch=documentEpoch
 const current=()=>s.docId===doc&&documentEpoch===epoch&&byId(s,n.id)?.type===n.type&&!byId(s,n.id)?.locked
 if(n.type==='atg')return atgContext(n,scene,computed)
 return {current,computed,toast,nnStatus:nnController?.status(n),
  patchObject:patch=>{if(current()) update(copy=>Object.assign(byId(copy,n.id),clone(patch)))},
  refresh:()=>{if(s.docId===doc&&documentEpoch===epoch)refreshExternal()},
  copyObject:patch=>{
   if(!current())return
   const orig=byId(s,n.id),p=makeRoom(s,{x:orig.x+orig.w+75,y:orig.y,w:orig.w,h:orig.h})
   update(copy=>{const next=node(orig.type,p.x,p.y,{w:orig.w,h:orig.h,...clone(patch)});copy.nodes.push(next);copy.selection=[next.id];fitScene(copy,[orig.id,next.id])})
  }}
}
function refreshExternal(){
 if(!gesture&&!editorSession&&!experimenting){
  const result=drawScene(s,running);if(!activeInput())paintInspector(result)
 }
}
async function insertDualExternal(idA,idB,title){
 const token=experimentFence(),{externalSources}=await import('./external-stream.js')
 const rows=await externalSources(true)
 const mA=rows.find(x=>x.id===idA),mB=rows.find(x=>x.id===idB)
 assert(mA&&mB,'本机仿真源暂不可用')
 await enableTypes(['externalSource','externalPlot'])
 checkExperiment(token)
 const [x,y]=center(),[sw,sh]=kinds.externalSource,[pw,ph]=kinds.externalPlot
 const gap=72,totalW=sw+gap+pw,totalH=Math.max(sh*2+36,ph)
 const place=makeRoom(s,{x:Math.round(x-totalW/2),y:Math.round(y-totalH/2),w:totalW,h:totalH})
 const srcA=node('externalSource',place.x,place.y,{name:mA.title,sourceId:mA.id})
 const srcB=node('externalSource',place.x,place.y+sh+36,{name:mB.title,sourceId:mB.id})
 const plot=node('externalPlot',place.x+sw+gap,place.y+Math.round((totalH-ph)/2),{w:pw,h:Math.max(ph,420),name:title})
 commitExperiment(token,copy=>addExperiment(copy,[srcA,srcB,plot],[edge(srcA.id+'.series',plot.id+'.seriesA','data'),edge(srcB.id+'.series',plot.id+'.seriesB','data')],makeOrigin('exp-rc-rlc',title),[plot.id]))
 toast('已插入双源对照；请分别点击来源「启动」')
}
let ltModule;
const lt=()=>ltModule??=import('./lt-circuit-state.js');
const ltJobs=new Map();
const connectedTo=(scene,id)=>scene.edges.filter(e=>e.kind==='data'&&[e.from,e.to].some(p=>p.startsWith(id+'.'))).map(e=>[e.id,e.from,e.to]).sort().flat().join('|');
const ltParameters=(m,n)=>n.type==='rc'?m.ltParams('ltspice-dual-rc',{a:n.initial[0],b:n.initial[1]}):n.circuitId==='custom'?m.ltParams('custom',{file:n.ascFile}):m.ltParams(n.circuitId,n.params);
const ltCase=n=>n.type==='rc'?'ltspice-dual-rc':n.circuitId;
function invalidateLt(after,all=false){
 for(const [id,t] of ltJobs){
  const n=byId(after,id);
  let current=false;
  try{current=!all&&after.docId===t.doc&&n?.ltspice&&ltCase(n)===t.circuitId&&!n.locked&&!n.hidden&&t.m.equalParams(ltParameters(t.m,n),t.params)&&connectedTo(after,id)===t.wires}catch{}
  if(!current){ltJobs.delete(id);clearTimeout(t.retry);void t.stream.releaseRun(t.doc,id)}
 }
}
function appendLtRecord(n,params,series){
 const prev=n.ltResults?.[0];
 n.ltResults=[{params:clone(params),series},...(prev&&prev.series.jobId!==series.jobId?[prev]:(n.ltResults?.slice(1)??[]))];
}
async function initialLt(circuitId,params){
 if(circuitId==='custom')return {params:{},ltResults:[]};
 const m=await lt(),p=m.ltParams(circuitId,params??{}),ref=m.matchSnapshot(circuitId,p);
 if(!ref)return {params:p,ltResults:[]};
 try{return {params:p,ltResults:[{params:p,series:await m.loadLtSnapshot(circuitId,ref)}]}}
 catch(e){toast('基准快照不可读 · '+e.message,true);return {params:p,ltResults:[]}}
}
async function insertWorkspaceAscCombo(){
 const token=experimentFence(),stream=await import('./external-stream.js');
 const listing=await stream.listWorkspaceCircuits().catch(()=>({files:[]}));
 const firstFile=listing.files?.[0]?.file||'';
 await enableTypes(['circuitBench','externalPlot']);
 const menu=await experimentModule();
 checkExperiment(token);
 const [x,y]=center(),[bw,bh]=kinds.circuitBench,[pw,ph]=kinds.externalPlot;
 const gap=64,plotH=Math.max(ph,420),totalW=bw+gap+pw,totalH=Math.max(bh,plotH);
 const place=makeRoom(s,{x:Math.round(x-totalW/2),y:Math.round(y-totalH/2),w:totalW,h:totalH});
 const bench=node('circuitBench',place.x,place.y,{name:firstFile||'本机 LTspice .asc 工程',circuitId:'custom',ascFile:firstFile,params:{},ltResults:[],ltspice:true,time:0,selectedPart:''});
 const plot=node('externalPlot',place.x+bw+gap,place.y,{w:pw,h:plotH,name:'LTspice 波形 · '+(firstFile||'.asc 工程')});
 commitExperiment(token,copy=>addExperiment(copy,[bench,plot],
  [edge(bench.id+'.series',plot.id+'.seriesA','data')],makeOrigin('exp-ltspice-workspace',menu.experimentTitle('exp-ltspice-workspace')),[bench.id]));
 toast(firstFile?'已插入 .asc 工程卡与示波器（2 张卡、1 条线）；点击「用 LTspice 运行」或「在 LTspice 打开」。':'已插入 .asc 工程卡与示波器；请在卡内新建或选择受控目录 .asc 文件。');
}
async function insertCircuitCombo(circuitId='01'){
 const token=experimentFence(),catalog=await import('./circuit-catalog-data.js');
 const meta=catalog.CIRCUIT_LIST.find(c=>c.id===circuitId);
 assert(meta?.ltspiceSpec,'未知 LTspice 电路组合');
 await enableTypes(['circuitBench','circuit3d','externalPlot']);
 const props=await initialLt(circuitId),menu=await experimentModule();
 checkExperiment(token);
 const [x,y]=center(),[bw,bh]=kinds.circuitBench,[w3,h3]=kinds.circuit3d,[pw,ph]=kinds.externalPlot;
 const gap=64,plotH=Math.max(ph,420),totalW=bw+gap+Math.max(w3,pw),totalH=Math.max(bh,h3+40+plotH);
 const place=makeRoom(s,{x:Math.round(x-totalW/2),y:Math.round(y-totalH/2),w:totalW,h:totalH});
 const bench=node('circuitBench',place.x,place.y,{name:meta.title,circuitId,...props,ltspice:true,time:0,selectedPart:''});
 const view3d=node('circuit3d',place.x+bw+gap,place.y,{name:'3D · '+(meta.short??meta.title),circuitId,params:props.params,ltspice:true,time:0,selectedPart:'',showTags:true});
 const plot=node('externalPlot',place.x+bw+gap,place.y+h3+40,{w:pw,h:plotH,name:'LTspice 波形 · '+(meta.short??meta.title)});
 const template='circuit-'+circuitId;
 commitExperiment(token,copy=>addExperiment(copy,[bench,view3d,plot],
  [edge(bench.id+'.state',view3d.id+'.state','data'),edge(bench.id+'.series',plot.id+'.seriesA','data')],makeOrigin(template,menu.experimentTitle(template)),[bench.id]));
 toast(props.ltResults.length?'插入了 3 张卡和 2 条线，可一次撤销；当前显示存档快照。':'插入了 3 张卡和 2 条线；此条件暂无已核验快照。');
}
async function selectLtCase(nodeId,circuitId){
 const token=experimentFence(),m=await lt(),{ALL_BENCH_CIRCUITS}=await import('./circuit-catalog-data.js');
 if(circuitId==='custom'){
  const stream=await import('./external-stream.js');
  const listing=await stream.listWorkspaceCircuits().catch(()=>({files:[]}));
  const firstFile=listing.files?.[0]?.file||'';
  checkExperiment(token);
  const old=byId(s,nodeId);
  assert(old?.type==='circuitBench'&&!old.locked&&!old.hidden,'电路已更改');
  const prevMeta=ALL_BENCH_CIRCUITS.find(c=>c.id===old.circuitId);
  const name=(!old.name||old.name===prevMeta?.title||old.name===kinds.circuitBench[2])?{name:firstFile||'本机 LTspice .asc 工程'}:{};
  commitExperiment(token,copy=>{
   const target=byId(copy,nodeId);
   Object.assign(target,{ltspice:true,circuitId:'custom',ascFile:firstFile,params:{},ltResults:[],time:0,selectedPart:'',...name});
   delete target.probes;
  });
  return;
 }
 assert(m.specFor(circuitId),'未登记 LTspice 案例');
 const props=await initialLt(circuitId);
 checkExperiment(token);
 const old=byId(s,nodeId);
 assert(old?.type==='circuitBench'&&!old.locked&&!old.hidden,'电路已更改');
 const prevMeta=ALL_BENCH_CIRCUITS.find(c=>c.id===old.circuitId),nextMeta=ALL_BENCH_CIRCUITS.find(c=>c.id===circuitId);
 const previousTitle=prevMeta?.title,nextTitle=nextMeta?.title;
 const name=nextTitle&&(old.name===previousTitle||old.name===kinds.circuitBench[2]||old.circuitId==='custom')?{name:nextTitle}:{};
 commitExperiment(token,copy=>{
  const target=byId(copy,nodeId);
  Object.assign(target,props,{ltspice:true,circuitId,time:0,selectedPart:'',...name});
  delete target.ascFile;delete target.probes;
  // Keep auto-titled linked 3D card title synchronized with the new case
  const old3dTitle='3D · '+(prevMeta?.short??prevMeta?.title??'');
  const new3dTitle='3D · '+(nextMeta?.short??nextMeta?.title??'');
  for(const e of copy.edges){
   if(e.kind==='data'&&e.from===nodeId+'.state'&&e.to.endsWith('.state')){
    const card3d=byId(copy,e.to.split('.')[0]);
    if(card3d?.type==='circuit3d'&&!card3d.locked&&card3d.name===old3dTitle)card3d.name=new3dTitle;
   }
  }
 });
}
async function selectWorkspaceFile(nodeId,file){
 const token=experimentFence();
 checkExperiment(token);
 const old=byId(s,nodeId);
 assert(old?.type==='circuitBench'&&old.circuitId==='custom'&&!old.locked&&!old.hidden,'电路已更改');
 commitExperiment(token,copy=>{
  const target=byId(copy,nodeId);
  const autoName=!target.name||target.name===target.ascFile||target.name==='本机 LTspice .asc 工程';
  target.ascFile=file||'';
  if(autoName&&file)target.name=file;
  target.time=0;target.selectedPart='';delete target.probes;
 });
}
async function createWorkspaceAsc(nodeId,name,template='rc'){
 const token=experimentFence(),stream=await import('./external-stream.js');
 const ltUi=await import('./circuit-ltspice-ui.js');
 const created=await stream.createWorkspaceCircuit(name,template);
 ltUi.clearWorkspaceListCache();
 if(created.schematic)ltUi.setCachedWorkspaceSchematic(created.file,created.schematic);
 checkExperiment(token);
 const old=byId(s,nodeId);
 assert(old?.type==='circuitBench'&&!old.locked&&!old.hidden,'电路已更改');
 commitExperiment(token,copy=>{
  const target=byId(copy,nodeId);
  Object.assign(target,{ltspice:true,circuitId:'custom',ascFile:created.file,name:created.file,params:{},ltResults:[],time:0,selectedPart:''});
  delete target.probes;
 });
 toast('已在受控目录创建 '+created.file+'，可直接点「在 LTspice 打开」编辑或运行仿真。');
}
async function openLtInGui(nodeId){
 const token=experimentFence(),stream=await import('./external-stream.js');
 const ltUi=await import('./circuit-ltspice-ui.js');
 checkExperiment(token);
 const n=byId(s,nodeId);
 assert(n?.ltspice&&n.type==='circuitBench'&&!n.locked&&!n.hidden,'该电路卡不可在 LTspice 中打开');
 const payload=n.circuitId==='custom'?{file:n.ascFile}:{caseId:n.circuitId,params:n.params};
 const res=await stream.openCircuitInLtspice(payload);
 ltUi.clearWorkspaceListCache();
 if(res.schematic)ltUi.setCachedWorkspaceSchematic(res.file,res.schematic);
 if(res.forked&&experimentCurrent(token)){
  commitExperiment(token,copy=>{
   const target=byId(copy,nodeId);
   if(!target)return;
   Object.assign(target,{ltspice:true,circuitId:'custom',ascFile:res.file,name:res.file,params:{},ltResults:[],time:0,selectedPart:''});
   delete target.probes;
  });
  toast('已复制当前案例为 '+res.file+' 并在本机 LTspice 打开；编辑保存（Ctrl+S）后白板会自动刷新拓扑图。');
 }else{
  toast('已在本机 LTspice 打开 '+res.file+'；按 Ctrl+S 保存后白板会自动刷新拓扑图。');
 }
}
async function useLtSnapshot(nodeId){
 const token=experimentFence(),m=await lt();
 const n=byId(s,nodeId);
 assert(n?.ltspice&&!n.locked&&!n.hidden,'电路已更改');
 const caseId=ltCase(n),params=ltParameters(m,n),ref=m.matchSnapshot(caseId,params);
 const series=await m.loadLtSnapshot(caseId,ref);
 checkExperiment(token);
 commitExperiment(token,copy=>appendLtRecord(byId(copy,nodeId),params,series));
}
async function runLtCircuit(nodeId){
 const token=experimentFence(),m=await lt(),stream=await import('./external-stream.js');
 checkExperiment(token);
 const n=byId(s,nodeId);
 assert(n&&!n.locked&&!n.hidden&&['circuitBench','rc'].includes(n.type),'该电路模型不可用');
 if(!n.ltspice){
  const caseId=ltCase(n),props=await initialLt(caseId,n.type==='rc'?{a:n.initial[0],b:n.initial[1]}:undefined);
  checkExperiment(token);
  commitExperiment(token,copy=>{
   const at=makeRoom(copy,{x:n.x+n.w+70,y:n.y,w:n.w,h:n.h});
   const fresh=n.type==='rc'?node('rc',at.x,at.y,{name:n.name+' · LTspice',initial:clone(n.initial),ltspice:true,ltResults:props.ltResults}):
    node('circuitBench',at.x,at.y,{name:n.name+' · LTspice',circuitId:caseId,...props,ltspice:true});
   addExperiment(copy,[fresh],[],null,[fresh.id]);fitScene(copy,[n.id,fresh.id]);
  });
  return toast('已保留原板的旧结果，另外创建 LTspice 卡；请在新卡运行。');
 }
 const circuitId=ltCase(n),params=ltParameters(m,n),id=n.id;
 if(circuitId==='custom')assert(params.file,'请先选择或新建一个 .asc 文件再运行 LTspice');
 const sourceId=circuitId==='custom'?'ltspice-workspace':m.specFor(circuitId).id;
 const old=ltJobs.get(id);
 if(old){const r=stream.readRun(token.doc,id);if(['starting','running','receiving','stopping'].includes(r?.state))return;ltJobs.delete(id);clearTimeout(old.retry)}
 await stream.releaseRun(token.doc,id);
 checkExperiment(token);
 const stamp={id,doc:token.doc,epoch:token.epoch,m,stream,params,circuitId,wires:connectedTo(s,id),retry:0};
 ltJobs.set(id,stamp);
 const refresh=()=>{
  if(ltJobs.get(id)!==stamp||s.docId!==stamp.doc||documentEpoch!==stamp.epoch)return;
  invalidateLt(s);
  if(ltJobs.get(id)!==stamp)return;
  refreshExternal();
  const r=stream.readRun(stamp.doc,id);
  if(r?.state!=='completed'||stamp.done)return;
  if(gesture||editorSession||experimenting||switching||ink?.busy()||inkAI?.busy()||activeInput()){
   clearTimeout(stamp.retry);stamp.retry=setTimeout(refresh,120);return;
  }
  try{
   const series=m.resultBundle(r,sourceId,byId(s,id).name);
   if(!series)return;
   if(circuitId==='custom'&&params.file&&series.result?.templateHash)m.setWorkspaceFileHash(params.file,series.result.templateHash);
   stamp.done=true;
   update(copy=>{
    const nodeRef=byId(copy,id);
    appendLtRecord(nodeRef,params,series);
    if(circuitId==='custom'&&Array.isArray(nodeRef.probes)){
     const valid=new Set(series.channels.map(c=>c.id));
     if(!nodeRef.probes.some(p=>valid.has(p)))delete nodeRef.probes;
    }
   });
  }catch(e){stamp.done=true;toast('结果未保存：'+e.message,true)}
 };
 void stream.startRun(token.doc,id,sourceId,refresh,params);
}
async function stopLtCircuit(nodeId){
 const pending=ltJobs.get(nodeId);
 if(pending){clearTimeout(pending.retry);await pending.stream.stopRun(pending.doc,nodeId)}
}
async function compareLtCircuit(nodeId){
 const token=experimentFence(),m=await lt();
 const n=byId(s,nodeId);
 assert(n?.ltspice&&!n.locked&&!n.hidden&&n.type==='circuitBench','此电路不可比较');
 const [current,previous]=n.ltResults??[];
 assert(current&&previous&&current.series.jobId!==previous.series.jobId,'至少保存两组不同的 LTspice 结果后再比较');
 await enableTypes(['externalSource','externalPlot']);
 const {planArchiveComparison}=await import('./experiment-transactions.js');
 checkExperiment(token);
 const plan=planArchiveComparison(s,nodeId,previous.series.jobId);
 if(plan.kind==='duplicate')return toast('这组历史结果已在示波器 B 中。');
 commitExperiment(token,copy=>{
  const owner=nodeId;
  // Never overwrite B, including CSV, a shared source, or a frozen plot.
  let plot=plan.plot?byId(copy,plan.plot):null;
  const nodes=[],links=[];
  if(!plot){
   const q=makeRoom(copy,{x:n.x+n.w+85,y:n.y,w:kinds.externalPlot[0],h:kinds.externalPlot[1]});
   plot=node('externalPlot',q.x,q.y,{name:'LTspice · 本次与上次'});nodes.push(plot);links.push(edge(n.id+'.series',plot.id+'.seriesA','data'));
  }
  const q=makeRoom({...copy,nodes:[...copy.nodes,...nodes]},{x:n.x,y:n.y+n.h+46,w:kinds.externalSource[0],h:kinds.externalSource[1]});
  const src=node('externalSource',q.x,q.y,{name:'上次结果 · '+previous.series.title.slice(0,85),sourceId:previous.series.sourceId,ltArchive:previous.series});
  nodes.push(src);links.push(edge(src.id+'.series',plot.id+'.seriesB','data'));
  addExperiment(copy,nodes,links,makeOrigin('contrast-'+n.circuitId,'LTspice · 历史结果'),[plot.id],{source:src.id,id:owner});
  fitScene(copy,[n.id,src.id,plot.id]);
 });
}
window.addEventListener('mathboard:circuit-ltspice',guard(ev=>runLtCircuit(ev.detail?.nodeId)));
window.addEventListener('mathboard:circuit-open-ltspice',guard(ev=>openLtInGui(ev.detail?.nodeId)));
window.addEventListener('mathboard:circuit-compare',guard(ev=>compareLtCircuit(ev.detail?.nodeId)));
window.addEventListener('mathboard:circuit-stop',guard(ev=>stopLtCircuit(ev.detail?.nodeId)));
window.addEventListener('mathboard:circuit-use-snapshot',guard(ev=>useLtSnapshot(ev.detail?.nodeId)));
window.addEventListener('mathboard:circuit-select',guard(ev=>selectLtCase(ev.detail?.nodeId,ev.detail?.circuitId)));
window.addEventListener('mathboard:circuit-select-file',guard(ev=>selectWorkspaceFile(ev.detail?.nodeId,ev.detail?.file)));
window.addEventListener('mathboard:circuit-create-asc',guard(ev=>createWorkspaceAsc(ev.detail?.nodeId,ev.detail?.name,ev.detail?.template)));
window.addEventListener('mathboard:external-updated',refreshExternal)
function atgContext(n,scene,computed){
 // Read the live document by ID. A moved-but-unchanged DOM node may outlive
 // several undo states; it must never write back its captured scene.
 const current=copy=>{
  const target=byId(copy,n.id)
  assert(copy.docId===scene.docId&&target?.tool===n.tool&&!target.locked,'对象已更改或锁定')
  return target
 }
 const patch=(diff,sources={})=>update(copy=>{
  const target=current(copy)
  Object.assign(target.config,clone(diff))
  for(const [port,changes] of Object.entries(sources)){
   const to=n.id+'.'+port
   const link=copy.edges.find(e=>e.kind==='data'&&e.to===to)
   assert(link&&scene.edges.some(e=>e.to===to&&e.from===link.from),'来源已改变，请重新选择')
   const source=byId(copy,idsOf(link)[0])
   assert(source?.type==='atg'&&!source.locked,'来源已锁定，或不是表达工具')
   Object.assign(source.config,clone(changes))
  }
 })
 return {get scene(){return s},computed,inputs:computed.atgInputs[n.id]??{},patch,
  replace:config=>update(copy=>{current(copy).config=clone(config)}),
  updateSource:(port,changes)=>patch({},{[port]:changes}),
  focus:focusObject,connect:rebind,disconnect:to=>rebind('',to),toast,
  candidate:(config,tool='T1')=>createAtg(tool,config,{candidate:true}),
  select:()=>{toggleTab(false);choose([n.id])},openCourse:guard(openCourse)}
}
board.addEventListener('cogboard:nn-action',guard(async ev=>{
 const {kind,nodeId,docId,config}=ev.detail??{},n=byId(s,nodeId),epoch=documentEpoch
 assert(docId===s.docId&&n?.id===ev.target.closest('.node')?.dataset.id&&toolDescriptor(n?.type)?.group==='nn'&&!n.locked&&!n.hidden&&!switching,'对象或白板已变化／锁定')
 const busy=()=>gesture||experimenting||editorSession||ink?.busy()||inkAI?.busy()||switching
 assert(!busy(),'请先结束当前白板编辑')
 if(kind==='edit'){
  if(n.type==='nnTrainer')nnController?.clear(n.id)
  update(copy=>{const target=byId(copy,nodeId);target.config=clone(config);validateNode(target,validateMath)})
  return
 }
 if(n.type==='nnProbe'&&['captureProbe','clearProbe'].includes(kind)){
  const state=evaluateScene(s).states?.[n.id],value=state?.value
  if(kind==='captureProbe')assert(Number.isFinite(value)||Array.isArray(value)&&value.length>=1&&value.length<=20&&value.every(Number.isFinite),'只支持留存有限标量或向量；矩阵可在数据线上选择冻结上游')
  update(copy=>{
   const probe=byId(copy,n.id)
   if(kind==='clearProbe'){delete probe.readings;return}
   probe.readings=[...(probe.readings??[]),{revision:s.revision,source:(state.source?.label??'数据端口').slice(0,200),path:probe.config.path,value:clone(value)}].slice(-24)
  })
  return
 }
 assert(n.type==='nnTrainer','只有训练控制器可以运行任务')
 nnController??=await (nnControllerReady??=import('./nn-client.js').then(m=>m.makeNNController({
  scene:()=>s,epoch:()=>documentEpoch,paint,evaluate:evaluateScene,busy,update:change=>update(change)
 })).finally(()=>{nnControllerReady=null}))
 assert(epoch===documentEpoch&&docId===s.docId&&byId(s,nodeId)&&!byId(s,nodeId).locked,'白板已变化，请重试')
 await nnController.action(kind,byId(s,nodeId))
}))
setAtgContext(genericToolContext)
async function createAt(type,[x,y]){
 const doc=s.docId,epoch=documentEpoch
 setTool('select')
 await enableTypes([type])
 assert(doc===s.docId&&epoch===documentEpoch&&!switching&&!editorSession,'白板已变化，请重试')
 if(type==='image'){$('imageFile').click();return}
 const ui=toolUI(type)
 if(ui?.file){
  toolFileSession={doc,epoch,type,xy:[x,y]};$('toolFile').accept=ui.file.accept;$('toolFile').click();return
 }
 const [w,h]=kinds[type]
 let newCircuit={};
 if(type==='circuitBench'){newCircuit={...await initialLt('01'),ltspice:true};}
 if(type==='circuit3d')newCircuit={ltspice:true};
 if(type==='rc')newCircuit={ltspice:true,ltResults:[]};
 assert(doc===s.docId&&epoch===documentEpoch&&!switching&&!editorSession,'白板已变化，请重试');
 const n=node(type,Math.round(x-w/2),Math.round(y-h/2),['scalar','function'].includes(type)?{symbol:freshSymbol(s,type==='function'?'f':'p')}:newCircuit)
 if(['formula',...BASIC_EDIT_TYPES].includes(type)||isCompute(n))openEditor(n,true)
 else insert(n)
}
function openEditor(n,fresh=false){
 if(!n||n.locked||!(['formula',...BASIC_EDIT_TYPES].includes(n.type)||isCompute(n)))return
 const session=editorSession={node:clone(n),fresh}
 $('editTitle').textContent=(fresh?'插入':'编辑')+kinds[n.type][2]
 $('editErr').textContent=''
 const body=$('editBody')
 const saveDraft=draft=>{
  const copy=sceneCopy(s)
  if(fresh){
   if(draft.type==='frame'){
    let idx=0;while(idx<copy.nodes.length&&copy.nodes[idx].type==='frame')idx++
    copy.nodes.splice(idx,0,draft)
   }else copy.nodes.push(draft)
  }
  else{
   const current=byId(copy,n.id)
   if(['scalar','function'].includes(current.type)&&draft.symbol!==current.symbol){
    const lockStates=new Map(copy.nodes.filter(v=>v.locked).map(v=>[v.id,JSON.stringify(v)]))
    renameScalarReferences(copy,n.id,draft.symbol)
    for(const [key,before] of lockStates)assert(JSON.stringify(byId(copy,key))===before,'先解锁受此参数改名影响的对象')
   }
   copy.nodes[copy.nodes.findIndex(k=>k.id===n.id)]=draft
   if(isCompute(draft)){
    const inputs=new Set(portSchema(draft,copy).inputs.map(p=>p.id))
    const obsolete=copy.edges.filter(e=>e.kind==='data'&&e.to.startsWith(draft.id+'.')&&!inputs.has(e.to.split('.')[1]))
    if(obsolete.length){
     obsolete.forEach(editableEdge)
     assert(confirm('这项编辑会移除 '+obsolete.length+' 条不再有输入端口的数据连接。确定继续？'),'已保留原对象和连接')
     remove(copy,obsolete.map(e=>e.id))
    }
   }
  }
  copy.selection=[draft.id]
  commit(s,copy);closeEditor()
 }
 if(isCompute(n)){
  const read=toolUI(n.type).edit({s,n,body,err:$('editErr'),accept:$('accept'),validate:draft=>validateNode(draft,validateMath),onSave:saveDraft,previewScience})
  $('contentForm').onsubmit=ev=>{ev.preventDefault();try{saveDraft(read())}catch(err){$('editErr').textContent=err.message}}
  if(!editor.open)editor.showModal()
  body.querySelector('textarea,input,select')?.focus()
  return
 }
 body.onpaste=null;body.onchange=null;body.classList.remove('compute-editor')
 const formula=n.type==='formula'
 const isLink=n.type==='link',isCode=n.type==='code'
 const placeholder=formula?'输入 LaTeX 源码':
  n.type==='callout'?(CALLOUT_TONES[session.node.tone]?.placeholder??'输入备注说明')+' · Ctrl + Enter 确定':
  isLink?'补充说明（可选） · Ctrl + Enter 确定':
  isCode?'粘贴或输入核心代码片段 · Ctrl + Enter 确定':
  n.type==='frame'?'首行为分区标题，换行可加简短说明 · Ctrl + Enter 确定':
  n.type==='divider'?'输入章节小标题（留空为纯分割线）· Ctrl + Enter 确定':
  '输入内容 · Ctrl + Enter 确定'
 const defaultUrl=fresh&&isLink&&n.url==='https://example.com'?'':(n.url||'')
 const defaultLinkName=isLink&&(n.name==='链接'||n.name==='外部链接')?'':(n.name||'')
 const defaultCodeName=isCode&&n.name==='代码块'?'':(n.name||'')
 const extraTop=formula?
  '<div id="templates" class="cmds" style="margin:0 0 12px">'+['分式','上下标','积分','矩阵对象'].map((v,i)=>'<button type="button" data-template="'+i+'">'+v+'</button>').join('')+'</div>':
  (n.type==='callout'?toneRow(session.node.tone,'data-edit-tone')+'<input id="editName" maxlength="100" aria-label="备注标题" placeholder="备注标题（可选）" value="'+esc(n.name==='备注'?'':n.name)+'">':'')+
  (isLink?'<input id="editUrl" type="text" inputmode="url" maxlength="2048" aria-label="链接地址" placeholder="https://example.com" value="'+esc(defaultUrl)+'"><input id="editName" maxlength="100" aria-label="链接标题" placeholder="链接标题（留空自动使用域名）" value="'+esc(defaultLinkName)+'">':'')+
  (isCode?'<div class="cb-code-edit-row"><select id="editLang" aria-label="编程语言">'+Object.entries(CODE_LANGS).map(([k,v])=>'<option value="'+k+'"'+(session.node.lang===k?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select><input id="editHighlight" maxlength="120" aria-label="重点高亮行号" placeholder="高亮行号（如 2, 4-5）" value="'+esc(n.highlight||'')+'"></div><input id="editName" maxlength="100" aria-label="代码标题" placeholder="代码标题（可选）" value="'+esc(defaultCodeName)+'"><input id="editSourceUrl" type="text" inputmode="url" maxlength="2048" aria-label="源码链接" placeholder="源码链接（可选，如 GitHub 行号地址）" value="'+esc(n.sourceUrl||'')+'">':'')+
  (n.type==='frame'?'<div class="cmds cb-edit-style"><button type="button" data-edit-frame-style="dashed" class="'+(session.node.style==='dashed'?'active':'')+'">虚线边框</button><button type="button" data-edit-frame-style="solid" class="'+(session.node.style==='solid'?'active':'')+'">实线边框</button></div>':'')+
  swatchRow(n.type,session.node.color,'data-edit-color')
 body.innerHTML=extraTop+
  '<textarea id="source" spellcheck="false" placeholder="'+placeholder+'" class="'+(formula||isCode?'code':isLink?'cb-link-source':'')+'"></textarea>'+(formula?'<div id="preview"></div><small>普通公式只排版，不参与计算。需要运算时请插入计算对象。</small>':isCode?'<small>只读展示，不执行代码。Tab 键可插入两个空格。</small>':'')
 $('source').value=formula?n.latex:n.text
 function syncEditButtons(){
  for(const b of body.querySelectorAll('[data-edit-color]')){
   const on=b.dataset.editColor.toLowerCase()===session.node.color.toLowerCase()
   b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))
  }
  for(const b of body.querySelectorAll('[data-edit-tone]')){
   const on=b.dataset.editTone===session.node.tone
   b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on))
  }
  for(const b of body.querySelectorAll('[data-edit-frame-style]')){
   b.classList.toggle('active',b.dataset.editFrameStyle===session.node.style)
  }
 }
 function read(){
  const draft=clone(session.node)
  draft[formula?'latex':'text']=$('source').value
  if(n.type==='callout'&&$('editName'))draft.name=$('editName').value.trim()||'备注'
  if(isLink){
   let rawUrl=$('editUrl').value.trim()
   if(rawUrl&&!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl))rawUrl='https://'+rawUrl
   draft.url=rawUrl
   let fallbackHost='链接'
   try{fallbackHost=new URL(rawUrl).hostname||'链接'}catch{}
   draft.name=$('editName').value.trim()||fallbackHost
  }
  if(isCode){
   draft.lang=$('editLang').value
   draft.highlight=$('editHighlight').value.trim()
   let srcUrl=$('editSourceUrl').value.trim()
   if(srcUrl&&!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(srcUrl))srcUrl='https://'+srcUrl
   draft.sourceUrl=srcUrl
   draft.name=$('editName').value.trim()||'代码块'
  }
  validateNode(draft,validateMath);return draft
 }
 function preview(){
  try{
   const draft=read()
   if(formula)$('preview').innerHTML=formulaEditor.renderLatex(draft.latex)
   $('editErr').textContent='';$('accept').disabled=false
  }catch(err){
   if($('preview'))$('preview').textContent='暂时无法预览'
   $('editErr').textContent=err.message;$('accept').disabled=true
  }
 }
 body.oninput=preview
 $('source').onkeydown=isCode?e=>{
  if(e.key==='Tab'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
   e.preventDefault()
   const el=e.target,a=el.selectionStart,b=el.selectionEnd
   el.value=el.value.slice(0,a)+'  '+el.value.slice(b)
   el.selectionStart=el.selectionEnd=a+2
   preview()
  }
 }:null
 body.onclick=guard(async e=>{
  const colorBtn=e.target.closest('[data-edit-color]')
  if(colorBtn){session.node.color=colorBtn.dataset.editColor;syncEditButtons();preview();return}
  const toneBtn=e.target.closest('[data-edit-tone]')
  if(toneBtn&&CALLOUT_TONES[toneBtn.dataset.editTone]){
   const t=toneBtn.dataset.editTone
   session.node.tone=t;session.node.color=CALLOUT_TONES[t].color
   $('source').placeholder=CALLOUT_TONES[t].placeholder+' · Ctrl + Enter 确定'
   syncEditButtons();preview();return
  }
  const styleBtn=e.target.closest('[data-edit-frame-style]')
  if(styleBtn){session.node.style=styleBtn.dataset.editFrameStyle;syncEditButtons();preview();return}
  const key=e.target.closest('[data-template]')?.dataset.template
  if(key===undefined)return
  if(key==='3'){
   await enableTypes(['matrix']);if(editorSession!==session)return
   const replacement=node('matrix',n.x,n.y,{id:n.id})
   openEditor(replacement,fresh);return
  }
  $('source').value=['\\frac{a}{b}','x_i^{2}','\\int_0^1 x^2\\,dx'][key];preview();$('source').focus()
 })
 $('contentForm').onsubmit=ev=>{
  ev.preventDefault()
  try{saveDraft(read())}catch(err){$('editErr').textContent=err.message}
 }
 if(!editor.open)editor.showModal()
 preview();const first=(isLink?$('editUrl'):null)||$('source')||body.querySelector('textarea,input');first.focus();first.select()
}
function closeEditor(){editorSession=null;editor.close();board.focus({preventScroll:true})}
editor.oncancel=ev=>{ev.preventDefault();closeEditor()}
editor.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!$('accept').disabled)$('contentForm').requestSubmit()}}
function editableEdge(e){assert(!idsOf(e).some(k=>byId(s,k)?.locked),'请先解锁相连对象')}
function markPorts(){
 const request=pendingOutput
 const valid=request&&byId(s,request.split('.')[0])
 if(!valid)pendingOutput=null
 const result=valid?evaluateScene(s):null
 const from=valid?portSchema(valid,s,result).outputs.find(p=>p.id===request.split('.')[1]):null
 for(const n of s.nodes){
  const el=element(n.id);if(!el)continue
  const accepted=from&&!n.locked&&!n.hidden&&n.id!==valid.id?portSchema(n,s,result).inputs.filter(p=>from.type==='unknown'||p.accepts.includes(from.type)):[]
  el.classList.toggle('bind-compatible',!!accepted.length)
  el.classList.toggle('bind-sending',n.id===valid?.id)
  for(const port of el.querySelectorAll('[data-compute-input]'))port.classList.toggle('bind-match',accepted.some(p=>p.id===port.dataset.computeInput))
 }
 if(from)for(const el of $('inspector').querySelectorAll('[data-bind-port]')){
  el.classList.toggle('bind-match',Array.from(el.options).some(o=>o.value===request))
 }
}
function rebind(source,target,idToKeep=null){
  update(copy=>{
   const dest=byId(copy,target.split('.')[0])
   const upstream=source&&byId(copy,source.split('.')[0])
   assert(dest&&!dest.locked&&(!source||upstream&&!upstream.locked),'请先解锁相连对象')
   const old=copy.edges.find(e=>e.to===target&&e.kind==='data')
   if(old&&old.from===source)return
   if(old){editableEdge(old);remove(copy,[old.id]);if(!source&&!toolDescriptor(dest.type)?.allowLocalUnbind)markBroken(dest,target.split('.')[1])}
   if(source){
    const link=edge(source,target,'data',old?{id:old.id,label:old.label}:{})
    toolFor(dest.type)?.connect?.(dest,target.split('.')[1]);if(dest.broken){dest.broken=dest.broken.filter(p=>p!==target.split('.')[1]);if(!dest.broken.length)delete dest.broken}
    if(dest.inputSnapshots){delete dest.inputSnapshots[target.split('.')[1]];if(!Object.keys(dest.inputSnapshots).length)delete dest.inputSnapshots}
    copy.edges.push(link)
    if(toolFor(dest.type)?.strictBinding?.(dest)&&!dest.broken?.length){
     validate(copy,validateMath)
     const c=evaluateScene(copy)
     assert(!c.errors[dest.id],'未连接 · '+c.errors[dest.id])
    }
    if(idToKeep)copy.selection=[link.id]
   }else if(idToKeep)copy.selection=[dest.id]
  })
  pendingOutput=null;markPorts()
}
function changeProperty(el){
 if(el.id==='atgConfig'||el.hasAttribute('data-bind-search'))return
 const n=selected()[0],key=el.dataset.prop,cell=el.dataset.iCell,e=selectedEdge()
 try{
  if(el.hasAttribute('data-rebind')&&e)return rebind(el.value,e.to,e.id)
  if(el.hasAttribute('data-bind-port')&&n)return rebind(el.value,n.id+'.'+el.dataset.bindPort)
  if(e){
   editableEdge(e)
   update(copy=>{
    const edge=copy.edges.find(k=>k.id===e.id)
    if(el.id==='label')edge.label=el.value
    if(el.id==='arrow')edge.arrow=el.checked
   })
  }else if(n&&!n.locked){
   if(!toolUI(n.type)?.keepRunning?.(key))stop(n.id)
   update(copy=>{
    const obj=byId(copy,n.id),v=el.valueAsNumber
    if(cell)obj.rows[cell[0]][cell[1]]=v
    else if(toolUI(obj.type)?.change?.(obj,key,v)){}
    else if(key)obj[key]=el.type==='number'?v:el.value
    else if(el.id==='matrixSource'){
      const old=linked(copy,obj)
      if(old){editableEdge(old);copy.edges=copy.edges.filter(e=>e.id!==old.id)}
      if(el.value){
        assert(!byId(s,el.value)?.locked,'来源矩阵已锁定')
        copy.edges.push(edge(el.value+'.value',obj.id+'.matrix','data'))
      }
    }
   })
  }
 }catch(err){paintInspector();toast(err.message,true)}
}
$('inspector').onchange=e=>changeProperty(e.target)
$('inspector').oninput=searchBindings
$('inspector').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.target.matches('input'))e.target.blur()}
function erase(){
 const chosen=selected(),e=selectedEdge(),keys=s.selection
 if(!keys.length)return
 if(e)editableEdge(e)
 assert(!chosen.some(n=>n.locked),'请先解锁所选对象')
 const affected=evaluateScene(s).dependencies.filter(t=>keys.includes(t.from.split('.')[0])&&!keys.includes(t.to.split('.')[0]))
 if((chosen.length>1||affected.length) && !confirm(affected.length?'所选对象是 '+affected.length+' 处计算的来源。删除会移除连接或显示引用缺失，可撤销。确定继续？':'要删除所选 '+chosen.length+' 个对象吗？可撤销。'))return
 for(const n of chosen)toolUI(n.type)?.release?.(s.docId,n.id)
 update(copy=>remove(copy,keys))
}
function copyObjects(){if(selected().length){clipboard=copySet(s,s.selection);pasteCount=0;toast('已复制 '+clipboard.nodes.length+' 个对象')}}
function pasteObjects(){
 if(!clipboard)return
 const d=++pasteCount*28
 update(copy=>paste(copy,clipboard,d,d))
}
function toggleCallout(nodeId){
 const n=byId(s,nodeId)
 if(!n||n.type!=='callout'||n.locked)return
 update(copy=>{
  const t=byId(copy,nodeId)
  if(t.collapsed){
   t.collapsed=false
   t.w=Math.max(220,t.expandedW||292)
   t.h=Math.max(104,t.expandedH||152)
   delete t.expandedW
   delete t.expandedH
  }else{
   t.expandedW=Math.max(220,Math.min(6000,Math.round(t.w)))
   t.expandedH=Math.max(104,Math.min(6000,Math.round(t.h)))
   t.collapsed=true
   t.w=40
   t.h=40
  }
 })
}
async function action(key){
 const chosen=selected(),first=chosen[0],e=selectedEdge()
 if(key==='remove')return erase()
 if(key==='toggleCallout'&&first)return toggleCallout(first.id)
 if(key==='freezeLink'&&e)return freezeLink(e)
 if(key==='freezeSource'&&e){
  const doc=s.docId,{freezeSource}=await import('./source-snapshot.js')
  await enableTypes(['snapshot'])
  assert(doc===s.docId&&s.edges.some(link=>link.id===e.id&&link.from===e.from&&link.to===e.to),'连线已改变，请重试')
  update(copy=>freezeSource(copy,e))
  toast('已冻结当前读数，后续源对象变化不会更新此值')
  return
 }
 if(key==='unbindData'&&e)return rebind('',e.to,e.id)
 if(key==='copy')return copyObjects()
 if(key==='duplicate'){copyObjects();return pasteObjects()}
 if(key==='edit')return openEditor(first)
 if(key==='quickMatrix')return createAt('matrix',center())
 if(key==='moreHelp')return $('manual').showModal()
 if(key==='bind'&&e){
   editableEdge(e)
   return update(copy=>{
    const t=copy.edges.find(x=>x.id===e.id),[a,b]=idsOf(t)
    t.kind=t.kind==='data'?'visual':'data';t.arrow=true
    t.from=a+(t.kind==='data'?'.value':'.right');t.to=b+(t.kind==='data'?'.matrix':'.left')
   })
 }
 if(!first)return
 if(key!=='lock'&&key!=='hide')assert(!chosen.some(n=>n.locked),'请先解锁所选对象')
 if(key==='linkedPlot'){
  await enableTypes(['vectorPlot']);if(!byId(s,first.id))return
  const dims=first.rows?.[0]?.length||2
  const n=makeRoom(s,node('vectorPlot',first.x+first.w+120,first.y-52,{v:Array.from({length:dims},(_,i)=>i===0?1:i===1?2:0)}))
  update(copy=>{
   copy.nodes.push(n);copy.edges.push(edge(first.id+'.value',n.id+'.matrix','data'))
   copy.selection=[n.id]
   const box=bounds([first,n]),{x,y,zoom}=s.viewport
   if(box.x*zoom+x<0||box.y*zoom+y<0||(box.x+box.w)*zoom+x>board.clientWidth||(box.y+box.h)*zoom+y>board.clientHeight)fitScene(copy,[first.id,n.id])
  })
  return
 }
 const group=id('g'),box=bounds(chosen)
 update(copy=>{
  const nodes=copy.nodes.filter(n=>s.selection.includes(n.id))
  if(key==='front'||key==='back'){
   const rest=copy.nodes.filter(n=>!s.selection.includes(n.id))
   copy.nodes=key==='front'?[...rest,...nodes]:[...nodes,...rest]
  }else for(const n of nodes){
   if(key==='lock')n.locked=!chosen.some(n=>n.locked)
   if(key==='hide')n.hidden=!first.hidden
   if(key==='group')n.group=group
   if(key==='ungroup')n.group=null
   if(key==='alignLeft')n.x=box.x
   if(key==='alignTop')n.y=box.y
  }
 })
}
$('inspector').onclick=guard(async e=>{
 const btn=e.target.closest('button')
 if(!btn)return
 if(btn.id==='applyAtgConfig'||btn.id==='restoreAtg')return
 if(btn.id==='retryScience'||btn.hasAttribute('data-retry-science'))return retryCalculations()
 if(btn.dataset.linkCopy){
  const u=btn.dataset.linkCopy
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(u).then(()=>toast('已复制链接'),()=>toast('复制失败，请手动复制',true))
  else toast('复制失败，请手动复制',true)
  return
 }
 if(btn.dataset.codeCopy){
  const c=byId(s,btn.dataset.codeCopy)?.text??''
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(c).then(()=>toast('已复制代码'),()=>toast('复制失败，请手动复制',true))
  else toast('复制失败，请手动复制',true)
  return
 }
 if(btn.dataset.basicColor){
  const n=selected()[0];if(!n||n.locked)return
  return update(copy=>{const obj=byId(copy,n.id);if(obj&&!obj.locked)obj.color=btn.dataset.basicColor})
 }
 if(btn.dataset.basicTone){
  const n=selected()[0];if(!n||n.locked||n.type!=='callout')return
  const tone=btn.dataset.basicTone
  return update(copy=>{const obj=byId(copy,n.id);if(obj&&!obj.locked&&CALLOUT_TONES[tone]){obj.tone=tone;obj.color=CALLOUT_TONES[tone].color}})
 }
 if(btn.dataset.quickMath){
  const n=selected()[0];if(!n)return
  const doc=s.docId
  const m=await import('./math-tool-ui.js');await enableTypes(['matrix'])
  if(doc!==s.docId||selected()[0]?.id!==n.id)return
  const result=m.makeQuickMath(s,n,btn.dataset.quickMath);if(!result)return
  await enableTypes([result.node.type]);if(doc!==s.docId||selected()[0]?.id!==n.id)return
  const {node:made,edges=[]}=result
  update(copy=>{copy.nodes.push(made);copy.edges.push(...edges);copy.selection=[made.id];fitScene(copy,[n.id,made.id])})
  return
 }
 return action(btn.id)
})
$('search').oninput=()=>layers(s)
$('layers').onclick=guard(e=>{
 const row=e.target.closest('[data-layer]');if(!row)return
 const key=row.dataset.layer,n=byId(s,key)
 if(e.target.closest('.hide,.lock')){
  const field=e.target.closest('.hide')?'hidden':'locked'
  return update(copy=>byId(copy,key)[field]=!n[field])
 }
 const ids=selectedGroup(n)
 choose(e.shiftKey?[...s.selection,...ids]:ids)
 if(e.target.closest('.locate'))fit(ids)
})

function experiment(ev,n){
 const action=ev.target.closest('[data-math]').dataset.math
 if(action!=='play')stop(n.id)
 const before=sceneCopy(s)
 experimenting=n.id
 const preview=patch=>{
  if(!experimenting)return
  Object.assign(n,patch||{})
  if(toolUI(n.type)?.advance)paintMeasurements(new Set([n.id]),false)
  else renderNode(s,n,running.has(n.id))
 }
 const cancel=()=>{s=before;experimenting=null;experimentDispose=null;paint()}
 const finish=patch=>{
  preview(patch);experimenting=null;experimentDispose=null
  if(JSON.stringify(n)!==JSON.stringify(byId(before,n.id)))commit(before,s)
  else paint()
 }
 try{
  const run=toolUI(n.type)?.start
  if(!run)return cancel()
  const off=run(ev,n,{scene:s,element:element(n.id),preview,commit:finish,cancel,play(){experimenting=null;experimentDispose=null;play(n)}})
  if(experimenting&&typeof off==='function')experimentDispose=()=>{off();if(experimenting)cancel()}
 }catch(err){cancel();throw err}
}
function nearest(n,[x,y]){
 return ports.map(p=>{const [u,v]=point(n,p);return [p,Math.hypot(x-u,y-v)]}).sort((a,b)=>a[1]-b[1])[0][0]
}
function targetAt(pt,excluded){
 const pad=14/s.viewport.zoom
 const [x,y]=pt
 return s.nodes.findLast(n=>!n.hidden&&!n.locked&&n.id!==excluded&&x>=n.x-pad&&x<=n.x+n.w+pad&&y>=n.y-pad&&y<=n.y+n.h+pad)
}
function begin(ev,mode,opts={}){
 const xy=local(ev)
 gesture={mode,xy,world:world(xy),pointer:ev.pointerId,before:sceneCopy(s),...opts}
 board.setPointerCapture(ev.pointerId)
 if(mode==='pan')board.classList.add('dragging')
}
function startPointer(ev){
 if(ev.target.closest('[data-tool-details]'))return
 if(tool==="ink"||ev.button!==0&&ev.button!==1||gesture||experimenting||ev.target.closest('#starter button'))return
 const p=world(local(ev)),key=ev.target.closest('.node')?.dataset.id
 const n=byId(s,key),port=ev.target.closest('.port')?.dataset.port
 if(n&&toolUI(n.type)?.fullBleed&&!n.locked&&tool==='select'&&ev.button===0&&!space&&ev.target.closest('.atg-body,.mb-external-body,.mb-circuit-body')&&
    (ev.target.closest('button,select,textarea,input,label,a,summary,canvas,.sch-part,.lt-part,.lt-net,.lt-wire-net,[data-probe],[data-part],.componentTag,[data-atg-control],[data-atg]:not(.node)')||ev.target.classList.contains('atg-scroll'))){
   if(s.selection.length!==1||s.selection[0]!==key)choose([key])
   return
 }
 if(tool==='select'&&!space&&ev.button===0&&ev.target.closest('a.cb-ext-link'))return
 if(tool==='select'&&!space&&ev.button===0){
  const codeCopyBtn=ev.target.closest('[data-code-copy]')
  if(codeCopyBtn){
   ev.preventDefault()
   const c=byId(s,codeCopyBtn.dataset.codeCopy)?.text??''
   if(navigator.clipboard?.writeText)navigator.clipboard.writeText(c).then(()=>toast('已复制代码'),()=>toast('复制失败，请手动复制',true))
   else toast('复制失败，请手动复制',true)
   return
  }
  const copyBtn=ev.target.closest('[data-link-copy]')
  if(copyBtn){
   ev.preventDefault()
   const u=copyBtn.dataset.linkCopy
   if(navigator.clipboard?.writeText)navigator.clipboard.writeText(u).then(()=>toast('已复制链接'),()=>toast('复制失败，请手动复制',true))
   else toast('复制失败，请手动复制',true)
   return
  }
 }
 ev.preventDefault()
 board.focus({preventScroll:true})
 starter=false;$('starter').hidden=true
 if(space||ev.button===1||tool==='pan')return begin(ev,'pan')
 if(Object.hasOwn(kinds,tool))return createAt(tool,p)
 if(n&&!n.locked){
  const collapseBtn=ev.target.closest('[data-basic-collapse]')
  if(collapseBtn&&tool==='select'&&!space){
   if(s.selection.length!==1||s.selection[0]!==n.id)choose([n.id])
   toggleCallout(n.id);return
  }
  const editBasicBtn=ev.target.closest('[data-basic-edit]')
  if(editBasicBtn&&tool==='select'&&!space){
   if(s.selection.length!==1||s.selection[0]!==n.id)choose([n.id])
   openEditor(n);return
  }
  if(ev.target.closest('.cb-callout-pop')&&tool==='select'&&!space){
   if(s.selection.length!==1||s.selection[0]!==n.id)choose([n.id])
   return
  }
  const out=ev.target.closest('[data-compute-output]'),input=ev.target.closest('[data-compute-input]')
  if(out){
   const value=n.id+'.'+out.dataset.computeOutput
   pendingOutput=pendingOutput===value?null:value
   $('right').hidden=false;toggleTab(false);choose([n.id])
   toast(pendingOutput?'已选择输出。点高亮输入端连接，Esc 取消。':'已退出数据连接')
   return
  }
  if(input){
   if(pendingOutput)return rebind(pendingOutput,n.id+'.'+input.dataset.computeInput)
   toggleTab(false);choose([n.id]);document.getElementById('input-'+input.dataset.computeInput)?.focus();return
  }
  if(ev.target.closest('[data-compute-edit]')){choose([n.id]);return openEditor(n)}
  if(pendingOutput&&element(n.id)?.classList.contains('bind-compatible')){
   const from=byId(s,pendingOutput.split('.')[0]),sp=portSchema(from,s,evaluateScene(s)).outputs.find(z=>z.id===pendingOutput.split('.')[1])
   const possible=portSchema(n,s).inputs.filter(i=>sp&&(sp.type==='unknown'||i.accepts.includes(sp.type)))
   choose([n.id]);if(possible.length===1)return rebind(pendingOutput,n.id+'.'+possible[0].id)
   toast('有多个兼容端口，请点具体输入，或在属性中选择来源。');return
  }
 }
 const relink=ev.target.closest('.relink')
 if(relink&&selectedEdge()?.kind==='visual'){
  const e=selectedEdge(),end=relink.dataset.end,k=idsOf(e)[end==='to'?0:1]
  const side=(end==='to'?e.from:e.to).split('.')[1]
  return begin(ev,'wire',{key:k,side,edge:e.id,end})
 }
 const e=ev.target.closest('.edge')
 if(e)return choose([e.dataset.id])
 if(!n){
  if(!ev.shiftKey){
   pendingOutput=null;choose([])
   if(tool==='select'&&courseCatalog?.usesBlankPan(s))return begin(ev,'pan')
  }
  return begin(ev,'box',{append:ev.shiftKey})
 }
 if(tool==='connect'||port){
  assert(!n.locked,'请先解锁对象')
  return begin(ev,'wire',{key,side:port||nearest(n,p)})
 }
 if(ev.target.closest('[data-math]')&&!n.locked){
  if(!s.selection.includes(key)||s.selection.length!==1)choose([key])
  return experiment(ev,n)
 }
 const ids=selectedGroup(n),has=s.selection.includes(key)
 if(ev.shiftKey){
  choose(has?s.selection.filter(k=>!ids.includes(k)):[...s.selection,...ids]);return
 }
 if(!has)choose(ids)
 if(n.locked)return
 const corner=ev.target.closest('.resize')?.dataset.corner
 if(corner)return begin(ev,'resize',{key,corner})
 if(selected().some(n=>n.locked))return
 begin(ev,'move',{key,ids:[...s.selection],narrow:has&&ids.length<s.selection.length?ids:null})
}
function guideLines(g,dx,dy){
 const box=bounds(g.before.nodes.filter(n=>g.ids.includes(n.id))),matches=[]
 for(const n of s.nodes){
  if(n.hidden||g.ids.includes(n.id))continue
  for(const [dir,size,delta] of [['x','w',dx],['y','h',dy]]){
   for(const f of [0,.5,1]){
    const u=n[dir]+n[size]*f,start=box[dir]+box[size]*f+delta
    if(Math.abs(u-start)*s.viewport.zoom<4){
     const x=dir==='x'
     const a=x?Math.min(n.y,box.y+dy):Math.min(n.x,box.x+dx)
     const b=x?Math.max(n.y+n.h,box.y+box.h+dy):Math.max(n.x+n.w,box.x+box.w+dx)
     matches.push('<path d="M'+(x?[u,a]:[a,u])+'L'+(x?[u,b]:[b,u])+'" stroke="#e4568d" vector-effect="non-scaling-stroke" stroke-dasharray="4 3"/>')
    }
   }
  }
  if(matches.length>=6)break
 }
 $('overlay').innerHTML=matches.join('')
}
function moving(ev){
 const g=gesture
 if(!g||g.pointer!==ev.pointerId)return
 let [x,y]=local(ev),px=x-g.xy[0],py=y-g.xy[1]
 if(!g.moved&&Math.hypot(px,py)<1.5)return
 g.moved=true
 const v=s.viewport,dx=px/v.zoom,dy=py/v.zoom
 if(g.mode==='pan'){
  v.x=clamp(g.before.viewport.x+px,-1e7,1e7)
  v.y=clamp(g.before.viewport.y+py,-1e7,1e7)
  camera(v)
 }else if(g.mode==='move'){
  for(const key of g.ids){
   const n=byId(s,key),before=byId(g.before,key)
   n.x=clamp(before.x+dx,-1e6,1e6);n.y=clamp(before.y+dy,-1e6,1e6)
   position(n)
  }
  if(s.edges.length)wires(s)
  ink.paint(s,true)
  guideLines(g,dx,dy)
 }else if(g.mode==='resize'){
  const n=byId(s,g.key),before=byId(g.before,g.key)
  const west=g.corner.includes('w'),north=g.corner.includes('n')
  n.w=clamp(before.w+(west?-dx:dx),24,6000);n.h=clamp(before.h+(north?-dy:dy),24,6000)
  if(ev.shiftKey)n.h=clamp(n.w*before.h/before.w,24,6000)
  if(west)n.x=before.x+before.w-n.w
  if(north)n.y=before.y+before.h-n.h
  if(n.type==='callout'&&n.collapsed&&n.h>=68){n.collapsed=false;delete n.expandedW;delete n.expandedH}
  renderNode(s,n,running.has(g.key));wires(s);ink.paint(s,true)
 }else if(g.mode==='box'){
  const r=$('rubber');r.hidden=false
  Object.assign(r.style,{left:Math.min(x,g.xy[0])+'px',top:Math.min(y,g.xy[1])+'px',width:Math.abs(px)+'px',height:Math.abs(py)+'px'})
 }else if(g.mode==='wire'){
  const p=world([x,y]),n=targetAt(p,g.key),a=byId(s,g.key)
  document.querySelector('.drop-target')?.classList.remove('drop-target')
  g.target=n?.id
  g.port=n?nearest(n,p):'left'
  if(n)element(n.id).classList.add('drop-target')
  const path=linkLine(point(a,g.side),n?point(n,g.port):p,g.side,g.port)
  $('overlay').innerHTML='<path d="'+path+'" stroke="'+(n?'#00847a':'#315cec')+'" stroke-width="2" fill="none" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>'
 }
}
function release(){
 const g=gesture
 if(!g)return
 gesture=null
 if(board.hasPointerCapture(g.pointer))board.releasePointerCapture(g.pointer)
 $('rubber').hidden=true;board.classList.remove('dragging')
 document.querySelector('.drop-target')?.classList.remove('drop-target')
 return g
}
function cancelGesture(){
 const g=release();if(g){s=g.before;paint()}
}
function finish(ev){
 if(!gesture||ev.pointerId!==gesture.pointer)return
 const g=release()
 try{
  if(g.mode==='box'&&g.moved){
   const [x,y]=world(local(ev)),[a,b]=g.world
   const nodes=s.nodes.filter(n=>!n.hidden&&n.x+n.w>Math.min(x,a)&&n.x<Math.max(x,a)&&n.y+n.h>Math.min(y,b)&&n.y<Math.max(y,b))
   choose([...(g.append?g.before.selection:[]),...nodes.flatMap(selectedGroup)])
  }else if(g.mode==='pan'){queueSave()}
  else if(g.mode==='wire'){
   setTool('select')
   if(g.target){
    update(copy=>{
     const old=copy.edges.find(e=>e.id===g.edge)
     if(old){
      old[g.end]=g.target+'.'+(old.kind==='data'?(g.end==='from'?'value':'matrix'):g.port)
      copy.selection=[old.id]
     }else{
      const link=edge(g.key+'.'+g.side,g.target+'.'+g.port)
      copy.edges.push(link);copy.selection=[link.id]
     }
    })
   }else{wires(s);toast('请把端点拖到另一个未锁定对象上')}
  }else if(['move','resize'].includes(g.mode)&&g.moved){
   commit(g.before,s)
  }else if(g.narrow)choose(g.narrow)
 }catch(err){s=g.before;paint();throw err}
}
board.onpointerdown=guard(startPointer)
board.onpointermove=guard(moving)
board.onpointerup=guard(finish)
board.onpointercancel=cancelGesture
board.onlostpointercapture=ev=>{if(gesture?.pointer===ev.pointerId)cancelGesture()}
board.ondblclick=guard(e=>{
 if(tool!=='select'||e.target.closest('[data-math],.atg-body,[data-basic-collapse],[data-basic-edit],a.cb-ext-link,[data-link-copy],[data-code-copy]'))return
 const target=e.target.closest('.node')||document.elementFromPoint(e.clientX,e.clientY)?.closest('.node')
 const n=byId(s,target?.dataset.id)
 if(n)openEditor(n)
})
const placeCalloutPop=ev=>{
 const el=ev.target?.closest?.('.node[data-type=callout].cb-collapsed')
 if(!el)return
 const br=board.getBoundingClientRect(),pr=el.getBoundingClientRect()
 const need=320*Math.min(1.65,Math.max(.9,1/s.viewport.zoom))*s.viewport.zoom
 el.classList.toggle('cb-pop-left',pr.right+need>br.right-12&&pr.left-need>br.left+12)
}
board.addEventListener('pointerover',placeCalloutPop)
board.addEventListener('focusin',placeCalloutPop)
board.addEventListener('wheel',e=>{
 const scroll=e.target.closest('.note-text,.cb-callout-pop-body,.cb-code-body,.mb-formula,.compute-scroll,.atg-scroll,.au-over,.mb-external-body,.cb-lt-bench')
 if(scroll&&!e.ctrlKey&&(scroll.scrollHeight>scroll.clientHeight||scroll.scrollWidth>scroll.clientWidth))return
 e.preventDefault();if(gesture||experimenting||ink?.busy())return
 zoomAt(s.viewport.zoom*Math.exp(-e.deltaY*(e.deltaMode?0.04:.0018)),...local(e))
},{passive:false})
function hotkey(ev){
 if(homeUI?.isOpen())return
 if(ev.altKey&&!ev.ctrlKey&&!ev.metaKey&&ev.key.toLowerCase()==='h'&&!ev.isComposing&&!document.querySelector('dialog[open]')&&!activeInput()){ev.preventDefault();openHome();return}
 if(ev.target.closest?.('[data-tool-details]')&&['Enter',' '].includes(ev.key))return
 if(ev.key==='Escape'&&identityFocus){ev.preventDefault();closeIdentityDetails();return}
 if(ev.key==='Escape'&&experimentHighlight){ev.preventDefault();experimentHighlight=null;paintBatchOutline();paintInspector();return}
 if(ev.target.closest?.('.atg-body,.mb-external-body')&&['Enter',' ','Home','End','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(ev.key))return
 if(ev.key==='Escape'&&!pop.hidden&&(pop.classList.contains('tool-drawer')||pop.classList.contains('workspace-settings')||pop.classList.contains('experiment-drawer'))){ev.preventDefault();closePop(true);return}
 if(ev.isComposing||document.querySelector('dialog[open]')||activeInput()||ev.altKey)return
 if(ev.key==='Escape'&&pendingOutput){pendingOutput=null;markPorts();toast('已退出数据连接');ev.preventDefault();return}
 const k=ev.key.toLowerCase(),mod=ev.ctrlKey||ev.metaKey
 if(!gesture&&!experimenting&&ink?.hotkey(k,mod,ev.shiftKey)){ev.preventDefault();return}
 if(k==='escape'){if(!pop.hidden&&pop.classList.contains('tool-drawer')){closePop(true);ev.preventDefault();return}closePop();cancelGesture();setTool('select');return}
 if(gesture||experimenting)return
 const key=ev.target.closest?.('[data-math]')
 if(key&&['enter',' ','home','end','arrowup','arrowleft','arrowright','arrowdown'].includes(k)&&tool!=='pan'){
  const n=byId(s,key.closest('.node').dataset.id)
  if(n&&!n.locked)return experiment(ev,n)
 }
 if(k===' '){
  ev.preventDefault();space=true;board.classList.add('panning');return
 }
 if(mod){
  const actionMap={
   'z':()=>history(!ev.shiftKey),'y':()=>history(false),'c':copyObjects,'v':pasteObjects,
   'a':()=>choose(s.nodes.filter(n=>!n.hidden).map(n=>n.id)),
   'd':()=>action('duplicate'),'g':()=>action(ev.shiftKey?'ungroup':'group'),'s':save}
  if(Object.hasOwn(actionMap,k)){ev.preventDefault();actionMap[k]()}
  return
 }
 if(k==='delete'||k==='backspace'){ev.preventDefault();erase();return}
 if(k.startsWith('arrow')){
  ev.preventDefault()
  const d=ev.shiftKey?10:1
  if(!selected().length||selected().some(n=>n.locked))return
  return update(copy=>{
   for(const n of copy.nodes.filter(n=>s.selection.includes(n.id))){
    n.x+=k==='arrowright'?d:k==='arrowleft'?-d:0;n.y+=k==='arrowdown'?d:k==='arrowup'?-d:0
   }
  })
 }
 if(ev.shiftKey&&['Digit0','Digit1','Digit2'].includes(ev.code)){ev.preventDefault();$( ['actual','fit','locate'][Number(ev.code.slice(-1))]).click();return}
 if(Object.hasOwn(keys,k)){ev.preventDefault();return useTool(keys[k])}
}
async function useTool(key){
 const d=command(key)
 if(d?.variant)return createAtg(d.variant,undefined,{entry:d})
 if(key==='image'){setTool('select');$('imageFile').click();return}
 if(d?.fileAction)return createAt(d.type,center())
 if(key==='ink')return $('ink-pen').click()
 setTool(key)
}
window.addEventListener('keydown',guard(hotkey))
window.addEventListener('keyup',ev=>{if(ev.code==='Space'){space=false;board.classList.remove('panning')}})
window.addEventListener('blur',()=>{space=false;board.classList.remove('panning');ink?.cancel();cancelGesture()})
document.addEventListener('dragstart',ev=>{
 const el=ev.target.closest('button[draggable=true][data-tool]');if(!el)return
 dragPayload={tool:el.dataset.tool}
 ev.dataTransfer.setData('text/plain',el.textContent);ev.dataTransfer.effectAllowed='copy'
})
document.addEventListener('dragend',()=>dragPayload=null)
board.ondragover=ev=>{ev.preventDefault();ev.dataTransfer.dropEffect='copy'}
board.ondrop=guard(ev=>{
 ev.preventDefault()
 const xy=world(local(ev))
 if(ev.dataTransfer.files?.length)return imageNode(ev.dataTransfer.files[0],xy)
 if(dragPayload?.tool)return createAt(dragPayload.tool,xy)
})
const toggleTab=ai=>{
 $('right').hidden=false
 $('ai').hidden=!ai;$('inspector').hidden=ai;$('propsTab').classList.toggle('active',!ai);$('aiTab').classList.toggle('active',ai)
}
function paintBatchOutline(){
 for(const el of document.querySelectorAll('.batch-highlight'))el.classList.remove('batch-highlight')
 if(experimentHighlight)for(const n of s.nodes)
  if(n.experimentOrigin?.batch===experimentHighlight&&!n.hidden)element(n.id)?.classList.add('batch-highlight')
}
function revealBatch(){
 const origin=selected().length===1?selected()[0].experimentOrigin:null
 if(!origin)return
 experimentHighlight=experimentHighlight===origin.batch?null:origin.batch
 paintBatchOutline()
 $('inspector').querySelector('[data-act="highlightExperiment"]')?.setAttribute('aria-pressed',String(!!experimentHighlight))
 if(experimentHighlight)toast('同次插入 · '+s.nodes.filter(n=>n.experimentOrigin?.batch===experimentHighlight).length+' 张卡；不是强制分组')
}
function openIdentityDetails(btn){
 const id=btn.closest('.node')?.dataset.id??btn.dataset.toolDetails
 if(!byId(s,id))return
 identityFocus={id,hidden:$('right').hidden,ai:!$('ai').hidden}
 toggleTab(false);choose([id]);$('toolIdentityDetails')?.focus({preventScroll:true})
}
function closeIdentityDetails(){
 const before=identityFocus;identityFocus=null
 if(!before)return
 if(before.hidden)$('right').hidden=true
 else if(before.ai)toggleTab(true)
 const controls=[...(element(before.id)?.querySelectorAll('button[data-tool-details]')??[])].filter(b=>b.getClientRects().length)
 ;(controls[0]??board).focus({preventScroll:true})
}
function exportLegacyBoard(){
 assert(!s.nodes.some(n=>n.ltspice||n.ltArchive||n.frozen?.some(x=>x?.result)),'旧版无法识别 LTspice 记录，请保留本版完整 JSON。');
 const copy=sceneCopy(s)
 for(const n of copy.nodes)delete n.experimentOrigin
 download(new Blob([serial(copy)],{type:'application/json'}),s.title+'-rc.2-兼容副本.json')
}
let backups,homeUI,updaterUI
async function ensureUpdater(){
 if(updaterUI)return updaterUI
 const {createUpdateController}=await import('./update-ui.js')
 updaterUI=createUpdateController({saveCurrent:async()=>{if(dirty)await save()},toast})
 return updaterUI
}
async function ensureHome(){
 if(homeUI)return homeUI
 const {mountHome}=await import('./home-ui.js')
 const safe=fn=>async(...args)=>{try{return await fn(...args)}catch(err){toast(err.message,true)}}
 homeUI=mountHome({
  listDocs:()=>readDoc(db).catch(()=>[]),
  readScene:docId=>backupScene(db,docId),
  currentDoc:()=>({docId:s.docId,title:s.title,count:s.nodes.length,revision:s.revision,study:s.study,scene:s}),
  openDoc:safe(async docId=>{if(docId!==s.docId)await load(docId)}),
  newBoard:safe(()=>switchTo(empty())),
  loadCourses:async()=>(await routes()).listCourses(),
  openCourseItem:safe(async(attr,value)=>{
   if(attr==='course')return openCourse(Number(value))
   if(attr==='atg-course')return openCourse(value)
   if(attr==='example')return openExample(value)
   if(attr==='lt-course')return openLtCourse(value)
   if(attr==='reader-course')return openReaderCourse(value)
  }),
  importFile:()=>$('jsonFile').click(),
  openBackups:()=>backups?.open(),
  checkUpdate:safe(async()=>(await ensureUpdater()).check(true)),
  handleUpdatePill:safe(async()=>(await ensureUpdater()).handlePillClick()),
  syncUpdate:()=>updaterUI?.syncButtons(),
  renameDoc:safe(async(docId,newTitle)=>{
   const clean=String(newTitle||'').trim()||'无标题白板'
   if(docId===s.docId){
    update(copy=>copy.title=clean)
    $('title').value=s.title
    await save()
    toast('已重命名白板')
    return
   }
   const row=await readDoc(db,docId)
   if(!row?.scene)return
   const copy=clone(row.scene)
   copy.title=clean
   copy.revision=(copy.revision||0)+1
   await writeDoc(db,copy,row.receipts||[])
   toast('已重命名白板')
  }),
  duplicateDoc:safe(async docId=>{
   const src=docId===s.docId?s:await backupScene(db,docId)
   if(!src)return
   const copy=clone(src)
   copy.docId=crypto.randomUUID()
   copy.title=(copy.title||'无标题白板')+' 副本'
   copy.revision=1
   delete copy.study
   await writeDoc(db,copy,[])
   toast('已创建副本「'+copy.title+'」')
   return copy.docId
  }),
  exportDoc:safe(async docId=>{
   const src=docId===s.docId?s:await backupScene(db,docId)
   if(!src)return
   download(new Blob([serial(src)],{type:'application/json'}),(src.title||'无标题白板')+'.json')
  }),
  deleteDoc:safe(async docId=>{
   const wasCurrent=docId===s.docId
   if(wasCurrent){dirty=false;clearTimeout(saveTimer)}
   await deleteDoc(db,docId)
   if(wasCurrent){
    const rest=(await readDoc(db).catch(()=>[])).sort((a,b)=>(b.time||0)-(a.time||0))
    if(rest[0]){
     const row=await readDoc(db,rest[0].docId)
     if(row?.scene){
      const res=await readCandidate(row.scene,{upgradeConditions:row.fromPreviousStore===true})
      if(res)await switchTo(res.scene,row.receipts)
      else await switchTo(empty())
     }else await switchTo(empty())
    }else await switchTo(empty())
   }
   toast('已删除白板')
  }),
  toast,
  onClose:()=>{
   if(new URLSearchParams(location.search).get('view')==='home'||location.hash==='#home'){
    window.history.replaceState(null,'',location.pathname)
   }
  }
 })
 return homeUI
}
async function openHome(initialFilter){
 if(dirty)await save()
 const ui=await ensureHome()
 if(new URLSearchParams(location.search).get('view')!=='home'){
  window.history.replaceState(null,'',location.pathname+'?view=home')
 }
 await ui.open(initialFilter)
}
const actions={
 docs:()=>openHome(),openHome:()=>openHome(),
 headerUpdateBtn:async()=>(await ensureUpdater()).handlePillClick(),
 openBackups:()=>backups?.open(),backupWarning:()=>backups?.open(),
 highlightExperiment:revealBatch,exportLegacyBoard,
 drawInk:()=>$('ink-pen').click(),showCombinations,returnMore:()=>openLibrary('tensor'),openWorkspace,openExperiments:()=>openExperiments(),openTools:()=>openLibrary(null),
 examples:showExamples,
 restoreAtg:()=>update(copy=>{
   const n=byId(copy,s.selection[0]);assert(n?.type==='atg'&&!n.locked,'请选中未锁定的表达工具');delete n.broken
 }),
 applyAtgConfig:()=>{
   const text=$('atgConfig').value
   assert(text.length<4e6,'配置内容过大')
   const config=JSON.parse(text)
   update(copy=>{
     const n=byId(copy,s.selection[0]);assert(n?.type==='atg'&&!n.locked,'请选中未锁定的表达工具');n.config=config
   })
 },
 blank:()=>setTool('select'),new:()=>switchTo(empty()),
 undo:()=>history(true),redo:()=>history(false),
 plus:()=>zoomAt(s.viewport.zoom*1.25),minus:()=>zoomAt(s.viewport.zoom/1.25),
 actual:()=>zoomAt(1),fit:()=>courses?.area?.()?courses.show():fit(),locate:()=>ink.ids().length?focusInk(ink.ids()):fit(selectedEdge()?idsOf(selectedEdge()):s.selection),
 zoom:()=>openPop($('zoom'),[.25,.5,.75,1,1.5,2,3,4].map(z=>'<button data-zoom="'+z+'">'+z*100+'%</button>').join('')),
 status:()=>save(),leftToggle:()=>$('left').hidden=!$('left').hidden,rightToggle:()=>$('right').hidden=!$('right').hidden,
 grid:()=>$('grid').classList.toggle('active',!board.classList.toggle('plain')),
 downloadLegacy:async()=>{if(!await downloadLegacy(db,s.docId))toast('这份白板没有旧版原稿')},
 showMigration,diagnostics,closeMigration:()=>$('migrationDialog').close(),retryScience:retryCalculations,
 help:()=>$('manual').showModal(),closeHelp:()=>$('manual').close(),
 closeEditor,cancel:closeEditor,aiToggle:()=>toggleTab(true),aiTab:()=>toggleTab(true),propsTab:()=>toggleTab(false),
 boardMenu:()=>openPop($('boardMenu'),'<div class="section-title">导出当前白板</div><button id="export">'+ic('Download')+'导出 JSON <small>可继续编辑</small></button>'+
  (s.nodes.some(n=>n.experimentOrigin)&&!s.nodes.some(n=>n.ltspice||n.ltArchive||n.frozen?.some(x=>x?.result))?'<button data-act="exportLegacyBoard">导出 rc.2 兼容 JSON <small>不含实验来源</small></button>':'')+
  '<button id="pngAll">'+ic('ImageDown')+'整板 PNG</button><button id="pngSelection" '+(s.selection.length||ink.ids().length?'':'disabled')+'>'+ic('Scan')+'选区 PNG</button>'+
  '<details class="doc-advanced"><summary>迁移与诊断</summary><button data-act="downloadLegacy">导出升级前原稿</button><button data-act="diagnostics">后端诊断</button><button data-act="retryScience">重试科学计算</button>'+
  (lastMigration?'<button data-act="showMigration">迁移报告</button>':'')+'</details>'),
 openBoards:async()=>{
  if(dirty)await save()
  const all=await readDoc(db)
  openPop($('docs'),'<button data-act="docs" class="doc-back">‹ 白板菜单</button><div class="section-title">我的白板 · '+all.length+'</div>'+
   all.sort((a,b)=>b.time-a.time).map(d=>'<button data-doc="'+esc(d.docId)+'" class="'+(d.docId===s.docId?'active':'')+'">'+ic('PanelsTopLeft')+'<span>'+esc(d.title)+'</span> <small>'+d.count+' 项 · '+new Date(d.time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit'})+'</small></button>').join(''))
 },
 import:()=>$('jsonFile').click(),export:()=>download(new Blob([serial(s)],{type:'application/json'}),s.title+'.json'),
 pngAll:()=>png(false),pngSelection:()=>png(true)
}
async function png(selectedOnly){
 const {exportPng}=await import('./png.js')
 await exportPng(s,selectedOnly,ink.ids());toast('已生成 PNG')
}
document.addEventListener('pointerdown',ev=>{if(!pop.contains(ev.target)&&!ev.target.closest?.('#moreTools,#workspaceSettings,#experimentsBtn'))closePop()})
document.addEventListener('click',guard(async ev=>{
 if(ev.target.closest?.('#homeOverlay'))return
 const btn=ev.target.closest('button')
 if(btn?.hasAttribute('data-tool-details'))return openIdentityDetails(btn)
 if(!btn||btn.id==='ink-pen'||btn.closest('.atg-body,.mb-external-body'))return
 const key=btn.dataset.act||btn.id
 if(ev.detail===0&&btn.matches('[data-compute-edit],[data-compute-output],[data-compute-input]')){
  const n=byId(s,btn.closest('.node')?.dataset.id)
  if(!n||n.locked)return
  if(btn.hasAttribute('data-compute-edit')){choose([n.id]);return openEditor(n)}
  if(btn.hasAttribute('data-compute-input')){
   if(pendingOutput)return rebind(pendingOutput,n.id+'.'+btn.dataset.computeInput)
   toggleTab(false);choose([n.id]);document.getElementById('input-'+btn.dataset.computeInput)?.focus();return
  }
  const value=n.id+'.'+btn.dataset.computeOutput
  pendingOutput=pendingOutput===value?null:value
  toggleTab(false);choose([n.id]);toast(pendingOutput?'已选择输出。点高亮输入端连接，Esc 取消。':'已退出数据连接');return
 }
 if(btn.id==='moreTools'||btn.id==='workspaceSettings'||btn.id==='experimentsBtn'){
  if(!pop.hidden&&btn.getAttribute('aria-expanded')==='true')return closePop(true)
  if(btn.id==='workspaceSettings'){openWorkspace();if(ev.detail===0)$('workspacePreset')?.focus();return}
  if(btn.id==='experimentsBtn')return openExperiments(expState.tab,expState.query,ev.detail===0)
  return openLibrary(null,ev.detail===0)
 }
 if(btn.dataset.expTab){return openExperiments(btn.dataset.expTab,btn.closest('#toolLibrary')?(btn.dataset.expQuery??''):expState.query,false)}
 if(btn.dataset.packOpen){
  const pack=btn.dataset.packOpen
  openLibrary(pack==='all'?null:pack)
  if(ev.detail===0)pop.querySelector(pack==='all'?'[data-pack-open=math]':'.mb-panel-back')?.focus()
  return
 }
 if(btn.dataset.packLoad){
  const pack=btn.dataset.packLoad,types=packTools(pack)
  if(!types.length)return
  btn.disabled=true;btn.textContent='正在加载本机模块…'
  try{await enableTypes(types);if(btn.isConnected)openLibrary(pack)}
  catch(err){if(btn.isConnected){btn.disabled=false;btn.textContent='重试加载本机模块'}throw err}
  return
 }
 if(btn.dataset.workspace){changeWorkspace(btn.dataset.workspace,btn.dataset.wsId);return}
 if(btn.hasAttribute('data-exp-source-pair')){
  const value=$('expSignalSource')?.value
  if(value){closePop();return insertExternalCase(value,true)}
  return toast('请先选择一个来源',true)
 }
 if(btn.closest('#pop'))closePop()
 if(btn.dataset.externalCase)return insertExternalCase(btn.dataset.externalCase,true)
 if(btn.dataset.expWorkspaceAsc)return insertWorkspaceAscCombo()
 if(btn.dataset.expDual==='rc-rlc')return insertDualExternal('ltspice-rc','ltspice-rlc-step','RC 与 RLC 阶跃对照')
 if(btn.dataset.circuitCombo)return insertCircuitCombo(btn.dataset.circuitCombo)
 
 if(btn.dataset.doc)return load(btn.dataset.doc)
 if(btn.dataset.atgCourse)return openCourse(btn.dataset.atgCourse)
 if(btn.dataset.nnCourse)return insertNnCourse(btn.dataset.nnCourse)
 if(btn.dataset.combination)return insertCombination(btn.dataset.combination)
 if(btn.dataset.createId)return useTool(btn.dataset.createId)
 if(btn.dataset.atgCreate)return useTool(btn.dataset.atgCreate)
 if(btn.hasAttribute('data-atg-quantifier'))return (await courseUI()).quantifier?.()
 if(btn.dataset.course!==undefined)return openCourse(Number(btn.dataset.course))
 if(btn.dataset.example)return openExample(btn.dataset.example)
 if(btn.dataset.ltCourse)return openLtCourse(btn.dataset.ltCourse)
 if(btn.dataset.readerCourse)return openReaderCourse(btn.dataset.readerCourse)
 if(btn.dataset.zoom)return zoomAt(+btn.dataset.zoom)
 if(btn.dataset.tool)return useTool(btn.dataset.tool)
 if(key&&Object.hasOwn(actions,key))return actions[key]()
}))
$('title').onchange=guard(()=>{
 const value=$('title').value.trim()||'无标题白板'
 try{update(copy=>copy.title=value)}finally{$('title').value=s.title}
})
$('title').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur()}
$('jsonFile').onchange=guard(ev=>{const file=ev.target.files[0];ev.target.value='';return importDoc(file)})
$('imageFile').onchange=guard(ev=>{const file=ev.target.files[0];ev.target.value='';if(file)return imageNode(file)})
$('toolFile').onchange=guard(async ev=>{
 const file=ev.target.files[0],req=toolFileSession;ev.target.value='';toolFileSession=null
 if(!file||!req)return
 const ui=toolUI(req.type);assert(ui?.importFile&&req.doc===s.docId&&req.epoch===documentEpoch,'白板已切换，未导入文件')
 assert(file.size<=ui.file.maxBytes,'文件大小超限')
 const data=await ui.importFile(file)
 assert(req.doc===s.docId&&req.epoch===documentEpoch&&!switching&&!gesture&&!editorSession&&!experimenting,'白板正在编辑，未导入文件')
 const [w,h]=kinds[req.type]
 insert(node(req.type,Math.round(req.xy[0]-w/2),Math.round(req.xy[1]-h/2),data))
 toast('已导入采样曲线；源采样为只读')
})
pop.addEventListener('input',ev=>{
 if(ev.target.id==='toolSearch'){filterToolSearch(pop,ev.target.value);positionPop($('moreTools'))}
 if(ev.target.id==='expSearch'){openExperiments(expState.tab,ev.target.value,true)}
 if(ev.target.id==='workspaceFind'){
  const words=ev.target.value.normalize('NFKC').toLowerCase().trim().split(/\s+/u)
  const select=$('workspaceAddTool')
  for(const el of select.options){
   const terms=(el.dataset.search??(el.textContent+' '+el.value)).normalize('NFKC').toLowerCase()
   el.hidden=!!el.value&&!words.every(w=>terms.includes(w))
  }
  for(const group of select.querySelectorAll('optgroup'))group.hidden=!group.querySelector('option:not([hidden])')
  if(select.selectedOptions[0]?.hidden)select.value=''
  $('workspacePin').disabled=!select.value
 }
})
pop.addEventListener('change',guard(ev=>{
 if(['toolRole','toolScope'].includes(ev.target.id)){filterToolSearch(pop,$('toolSearch')?.value??'');positionPop($('moreTools'))}
 if(ev.target.id==='workspacePreset')changeWorkspace('select',ev.target.value)
 if(ev.target.id==='workspaceAddTool')$('workspacePin').disabled=!ev.target.value
}))
function changeWorkspace(action,id){
 if(!pop.querySelector('#workspacePanel'))return
 const was=pop.querySelector('#workspaceOrder')?.open
 let ok
 if(action==='pin'){
  id=$('workspaceAddTool').value;if(!id)return
  ok=workspace.pin(id,true)
 }
 if(action==='unpin')ok=workspace.pin(id,false)
 if(action==='up'||action==='down')ok=workspace.move(id,action==='up'?-1:1)
 if(action==='select')ok=workspace.select(id)
 if(action==='reset')ok=workspace.reset()
 if(action==='remove')ok=workspace.removeCurrent()
 if(action==='customize')ok=workspace.customize(pop.querySelector('#workspaceName')?.value??'')
 if(ok===false)toast('当前工作空间已调整，但本机偏好无法保存。',true)
 renderDock(tool);toolView(tool);openWorkspace()
 pop.querySelector('#workspaceOrder').open=!!was
 if(action==='select')$('workspacePreset')?.focus({preventScroll:true})
 else if(action==='pin')$('workspaceAddTool')?.focus({preventScroll:true})
 else pop.querySelector('button[data-ws-id="'+CSS.escape(id??'')+'"]')?.focus({preventScroll:true})
}
window.addEventListener('pagehide',()=>{nnController?.dispose();invalidateLt(s,true);experimentDispose?.();for(const type of new Set(s.nodes.map(n=>n.type)))toolUI(type)?.dispose?.();ink?.cancel();cancelGesture();stopAll(false);cancelScience();if(dirty)save()})
document.addEventListener('visibilitychange',()=>{if(document.hidden){ink?.cancel();stopAll();if(dirty)save()}})
window.addEventListener('beforeunload',ev=>{if(failed||editorSession||ink?.busy()||inkAI?.busy()||dirty){ev.preventDefault();ev.returnValue=true}})
async function start(){
 init();toolView('select')
 if(innerWidth<=1040)$('left').hidden=$('right').hidden=true
 let blockedRestore=false
 try{
  db=await database()
  const key=await readLastDoc(db)
  if(key){
   const row=await readDoc(db,key)
   if(row){const restored=await readCandidate(row.scene,{upgradeConditions:row.fromPreviousStore===true,retry:()=>load(key)})
    if(restored){s=restored.scene;receipts=new Map(row.receipts);starter=false}else blockedRestore=true
   }
  }
 }catch(err){blockedRestore=true;toast('恢复失败，已保护原记录。'+err.message,true)}
 const deviceBusy=()=>!!(gesture||experimenting||editorSession||document.querySelector('dialog[open]'))
 ink=mountInk({scene:()=>s,deviceBusy,playing:()=>running.size>0,world,local,camera,queueSave,toast,guard,edit:editInk,
   selectTool:setTool,panHeld:()=>space,
   changed:()=>{inkAI?.refresh();$('locate').disabled=!s.selection.length&&!ink.ids().length},
   focusObject,focusStrokes:focusInk,share:()=>inkAI.share(),transcribe:()=>inkAI.transcribe()})
 inkAI=mountInkAI({scene:()=>s,ids:ink.ids,commit:copy=>commit(s,copy),busy:()=>!!(deviceBusy()||activeInput()||ink.busy()),
   playing:()=>running.size>0,toast,showAI:()=>toggleTab(true),focus:focusObject,prepareTools:enableTypes})
 if(s.study)try{await courseUI();courses?.layout(s)}catch(err){toast('课程提示未载入；原板内容仍保留。'+err.message,true)}
 notify=mountBridge($('ai'),{getState,getNotes:q=>boardNotes(s,q),getSummary:()=>({docId:s.docId,selection:s.selection,nodes:s.nodes,edges:s.edges,revision:s.revision,viewport:s.viewport,viewSize:{w:board.clientWidth,h:board.clientHeight},coRounds:s.coRounds,annotations:s.ink?.annotations}),
   coEditor:{element,ic,toolMark,locate:(keys,annotations)=>{
     const boxes=s.nodes.filter(n=>!n.hidden&&keys.includes(n.id))
     for(const a of s.ink?.annotations??[])if(annotations.includes(a.id)){
       const box=annotationBounds(s,a)
       if(box)boxes.push(box)
     }
     if(boxes.length)focusBounds({...bounds(boxes),padY:156},1)
   },canUndo:number=>prev.length>0&&s.coRounds?.at(-1)?.number===number&&prev.at(-1).coRounds?.at(-1)?.number!==number,
   withdraw:guard((number,items)=>{
     assert(!gesture&&!experimenting&&!editorSession&&!ink.busy()&&!inkAI.busy()&&!running.size,'请先结束编辑或播放')
     if(prev.length&&s.coRounds?.at(-1)?.number===number&&prev.at(-1).coRounds?.at(-1)?.number!==number){
       history(true);return
     }
     assert(!items.some(i=>i.edited||i.kind==='ink'),'请用白板撤销恢复编辑前的内容')
     const keys=items.map(i=>i.id)
     const nodes=s.nodes.filter(n=>keys.includes(n.id))
     assert(nodes.every(n=>!n.locked&&!n.hidden),'请先显示并解锁本轮对象')
     for(const e of s.edges)if(keys.includes(e.id)||idsOf(e).some(k=>keys.includes(k)))editableEdge(e)
     assert(!s.ink?.strokes.some(st=>keys.includes(st.attachment?.targetId)),'本轮有手写附注，请先解除附着')
     if(!confirm('撤回这次新增的对象和连线？对它们的修改和相关连线也会移除。可用撤销恢复。'))return
     for(const n of nodes)toolUI(n.type)?.release?.(s.docId,n.id)
     update(copy=>remove(copy,keys))
   })},visibleTools:()=>workspace.current().ids,applyOps,inkAI})
 backups=mountBackups({db,current:()=>s,saveCurrent:()=>!dirty||save(),restore:guard(async file=>{await importDoc(file,false,true);homeUI?.close()}),download:actions.export})
 paint();if(!blockedRestore)queueSave(0)
 // Diagnostics is read-only and returns copies. The verified local channel is the only external write path.
 Object.defineProperty(window,'mathboard',{value:Object.freeze({read:()=>clone(s),state:getState,engineEvidence,toolLoads:loadCounts,workspace:()=>workspace.current()})})
 if(new URLSearchParams(location.search).get('view')==='home'||location.hash==='#home'){
  await openHome()
 }
 if(globalThis.mathboardRuntimeSettings?.autoUpdate){
  ensureUpdater().then(u=>u.check(false)).catch(()=>{})
 }
}
start().catch(err=>toast('启动失败：'+err.message,true))

