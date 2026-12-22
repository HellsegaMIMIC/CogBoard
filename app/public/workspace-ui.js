import {toolDescriptors,loadedTools} from './tool-catalog.js'
import {entryIdentity,roles} from './tool-identity.js'
import {makeWorkspace,presets,shortcuts} from './workspace.js'

const builtins=[
 ['select','选择','MousePointer2','V'],['pan','手掌','Hand','H'],['ink','笔','PenLine','B'],['connect','连线','Spline','L']
].map(([id,title,icon,key])=>({id,type:id,title,icon,key,category:'基本',command:true}))
const descriptors=Object.freeze([...builtins,...toolDescriptors()])
const enrich=d=>{
 const entry=entryIdentity(d.id)
 return Object.freeze({...d,...(entry?{title:entry.title}:{})})
}
export const commands=Object.freeze(descriptors.map(enrich))
// Display packs are independent of the runtime loading groups. The shared
// waveform entry is intentionally shown in two packs, but only once in search.
const packList=Object.freeze([
 {id:'math',title:'数学与计算',icon:'ChartSpline',main:true,ids:['scalar','function','vector','matrix','calculation','science','functionPlot','vectorPlot']},
 {id:'circuit',title:'电路与电子',icon:'CircuitBoard',main:true,ids:['rc','waveform']},
 {id:'external',title:'信号与测量',icon:'Activity',main:true,ids:['waveform','externalSource','externalPlot']},
 {id:'tensor',title:'张量与推理',icon:'Boxes',main:true,ids:commands.filter(d=>d.variant).map(d=>d.id)},
 {id:'learning',title:'数据与神经网络',icon:'Network',ids:['nnDataset','nnNetwork','nnTrainer','nnGraph','nnProbe']},
 {id:'circuitLab',title:'模型与 3D 视图',icon:'Cpu',ids:['circuitBench','circuit3d']},
 {id:'basics',title:'白板基础',icon:'PenLine',ids:['select','pan','ink','connect','text','sticky','callout','link','code','rect','ellipse','diamond','arrow','frame','divider','image','formula']},
 {id:'example',title:'开发示例',icon:'FlaskConical',ids:['double']}
].map(p=>Object.freeze({...p,ids:Object.freeze(p.ids)})))
const packOf=id=>packList.find(p=>p.id===id)
const sourceName=id=>packOf(id)?.title
const roleIDs=['source','compute','model','view','instrument','verify','static','basic','command']
export const workspace=makeWorkspace(commands),{keys,conflicts}=shortcuts(commands)
export const command=id=>workspace.known.get(id)
export const packTools=id=>[...new Set((packOf(id)?.ids??[]).map(command).filter(d=>d&&!d.command&&d.group!=='basic').map(d=>d.type))]
const legacyName=new Map(descriptors.map(d=>[d.id,d.title]))
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().trim()
const textParts=x=>Array.isArray(x)?x.join(' '):x??''
export function toolSearchRecord(id){
 const d=command(id),z=entryIdentity(id)
 if(!d||!z)return ''
 const aliases=Array.isArray(z.aliases)?z.aliases:[z.aliases]
 const packNames=[z.pack,...(z.links??[]),...packList.filter(p=>p.ids.includes(id)).map(p=>p.id)].map(sourceName).filter(Boolean)
 return norm([d.id,d.type,d.title,legacyName.get(id),d.variant,z.mode,roles[z.role]?.label,...aliases,
  hint[id],z.purpose,textParts(z.inputs),textParts(z.outputs),textParts(z.dependencies),...packNames].filter(Boolean).join(' '))
}
export function searchTools({text='',role='',pack=''}={}){
 const words=norm(text).split(/\s+/u).filter(Boolean),p=packOf(pack)
 return commands.filter(d=>{
  const definition=entryIdentity(d.id)
  // Search may cross a declared link. An unfiltered pack or a function-only
  // view keeps the exact direct entries and does not spawn a duplicate row.
  if(p&&!p.ids.includes(d.id)&&!(words.length&&definition?.links.includes(p.id)))return false
  if(role&&definition?.role!==role)return false
  return words.every(w=>{
  const terms=toolSearchRecord(d.id)
  // Exact short Latin tokens avoid seeing "RC" in the middle of "circuit3d".
  return /^[a-z]{1,2}$/.test(w)?terms.split(/[^a-z0-9_-]+/u).includes(w):terms.includes(w)
  })
 })
}
const hint={
 select:'选中、移动或缩放',pan:'拖动画布',ink:'在白板上手写',connect:'连接两个对象',
 text:'记下想法',sticky:'彩色便利贴，随手记想法',callout:'悬浮展开的小气泡批注',link:'可一键打开的外部网址卡片',code:'带语法高亮与行号的只读代码卡',rect:'框出重点',ellipse:'起止节点或重点圈选',diamond:'流程图判断或条件框',frame:'划分白板区域的标题画框',divider:'切分章节的水平分割线',arrow:'指向关键位置',image:'放入本机图片',formula:'排版 LaTeX 公式',
 scalar:'定义可复用的数值',function:'输入函数表达式',matrix:'填写矩阵元素',vector:'填写行向量或列向量',
 calculation:'矩阵与向量运算',science:'求导、积分与梯度',functionPlot:'画曲线，查看坐标',vectorPlot:'对比变换前后的向量',
 rc:'调初态，读 2×1 电压向量',waveform:'导入带单位的 CSV',circuitBench:'看 LTspice 原理图与基准曲线',circuit3d:'旋转查看元件布局',
 externalSource:'读取本机来源的波形',externalPlot:'对比两路波形',double:'将输入值乘以 2',
 T1:'编辑张量或查看切片',T2:'生成允许的索引组合',T3:'沿指定轴收缩两个张量',
 T4:'测量点集的凸包','T4-points':'添加或移动坐标点','T4-cost':'计算分组后的加权成本',
 T5:'沿指定轴做线性变换',T6:'比较实数与 p 进度量',T7:'对比两个序列的增长','T7-budget':'计算份数和成本条件',
 T8:'检查张量分解误差','T8-theorem':'核查平面或秩条件',T9:'追踪结论依赖的前提',
 nnDataset:'编辑样本与训练/验证划分',nnNetwork:'配置多层全连接网络结构',nnTrainer:'单步或连续运行本机 PyTorch 训练',nnGraph:'查看数据依赖与前向/反向轨迹',nnProbe:'读取并转发标量、向量或梯度字段'
}
const previews={
 external:'<svg viewBox="0 0 184 60" aria-hidden="true"><path class="grid" d="M9 10H59V47H9ZM103 10H174V47H103ZM108 40H169M108 16V40"/><circle cx="30" cy="28" r="6"/><path class="stroke" d="M61 29H101M93 23L101 29 93 35M112 39Q128 23 139 31T166 20"/><circle cx="169" cy="20" r="2.6"/></svg>',
 math:'<svg viewBox="0 0 184 60" aria-hidden="true"><path class="grid" d="M11 10V51H174M12 31H175M60 8V51M108 8V51M155 8V51"/><path class="stroke" d="M13 31C28 31 39 10 58 10S88 50 107 50 137 10 155 10Q166 10 175 20"/><circle cx="58" cy="10" r="3"/></svg>',
 circuit:'<svg viewBox="0 0 184 60" aria-hidden="true"><path class="stroke" d="M12 22V11H33L36 6 42 16 48 6 54 16 57 11H77V27M63 27H91M63 34H91M77 34V49H12V40M8 31H16M12 27V35"/><circle cx="12" cy="31" r="9" class="stroke"/><circle cx="77" cy="11" r="3"/><path class="grid" d="M107 10V50H178M107 30H178M107 11H178"/><path class="stroke" d="M107 48Q118 12 176 11"/></svg>',
 tensor:'<svg viewBox="0 0 184 60" aria-hidden="true"><path class="grid" d="M23 18 45 6H99V40L77 53H23ZM23 18H77L99 6M77 18V53M40 18V53M58 18V53M23 29H77L99 17M23 41H77L99 29"/><path class="stroke" d="M40 18 62 6H80L58 18V53H40Z"/><path class="sample" d="M111 30H134M128 25L134 30 128 35"/><path class="grid" d="M142 17H171V45H142ZM157 17V45M142 31H171"/></svg>'
}

export function workspaceUI(ic,esc){
 const compat=(d,more)=>{
  if(d.variant)return d.id===d.variant?' data-atg-create="'+esc(d.variant)+'"':''
  if(d.id==='ink')return more?' data-act="drawInk"':' id="ink-pen" data-testid="ink-pen" aria-pressed="false"'
  return ' data-tool="'+esc(d.type)+'"'
 }
 const labelFor=d=>d.command?'切换':'插入 1 张'
 const tool=(d,more=false)=>{
  const shortcut=d.key&&keys[d.key.toLowerCase()]===d.id?d.key:''
  return '<button data-create-id="'+esc(d.id)+'"'+compat(d,more)+(d.command||d.variant?'':' draggable="true"')+
   ' title="'+esc(d.title+(shortcut?' · '+shortcut:''))+'" aria-label="'+esc(d.title+(more?' · '+labelFor(d):''))+'">'+
   (more?'<i class="cg-role" data-role="'+esc(entryIdentity(d.id).role)+'">'+ic(d.icon)+'</i>'+
   '<span class="mb-choice"><strong>'+esc(d.title)+'</strong><small>'+esc(hint[d.id]??entryIdentity(d.id).purpose)+'</small></span>':
   ic(d.icon)+'<span class="tool-caption">'+esc(d.title)+'</span>')+'</button>'
 }
 const dockButtons='<button id="moreTools" title="查找独立工具" aria-label="工具库" aria-controls="pop" aria-expanded="false">'+ic('LibraryBig')+'<span class="tool-caption">工具库</span></button>'+
 '<button id="experimentsBtn" title="插入多张卡和已有连线" aria-label="实验组合" aria-controls="pop" aria-expanded="false">'+ic('FlaskConical')+'<span class="tool-caption">实验组合</span></button>'+
 '<button id="workspaceSettings" title="调整常用栏布局" aria-label="工作空间设置" aria-controls="pop" aria-expanded="false">'+ic('SlidersHorizontal')+'<span class="tool-caption">布局</span></button>'
 const dock=toolMode=>{
  const host=document.getElementById('tools'),pen=host.querySelector('#ink-pen'),ids=['moreTools','experimentsBtn','workspaceSettings']
  const expanded=ids.map(id=>host.querySelector('#'+id)?.getAttribute('aria-expanded'))
  const p=workspace.current()
  host.innerHTML='<div class="common-tools" role="group" aria-label="当前常用工具 · '+esc(p.title)+'">'+
   p.ids.map(id=>tool(command(id))).join('')+
   '<span class="tool-divider" aria-hidden="true"></span>'+dockButtons+'</div>'+
   (p.ids.includes('ink')?'':'<span hidden>'+tool(command('ink'))+'</span>')
  if(pen)host.querySelector('#ink-pen').replaceWith(pen)
  ids.forEach((id,i)=>host.querySelector('#'+id).setAttribute('aria-expanded',expanded[i]??'false'))
  for(const el of host.querySelectorAll('[data-tool]'))el.classList.toggle('active',el.dataset.tool===toolMode)
 }
 const status=p=>{
  const types=packTools(p.id),ready=loadedTools(),n=types.filter(type=>ready.includes(type)).length
  return {n,total:types.length,text:!types.length?'立即可用':!n?'按需加载':n===types.length?'本会话已加载':'已加载 '+n+'/'+types.length}
 }
 function roleBadge(k){
  const r=roles[k]
  return r?'<span class="cg-role" data-role="'+esc(k)+'">'+(r.icon?ic(r.icon):'')+'<span>'+esc(r.label)+'</span></span>':''
 }
 const consequences={
   image:'需要本地图片；取消文件选择不插入。',
   waveform:'需要带单位的本地 CSV；取消文件选择不插入。',
   externalSource:'只插入一个来源节点；选择和启动来源在卡内完成。'
 }
 const row=(d,search=false)=>{
  const z=entryIdentity(d.id)
  if(!z)return ''
  const p=sourceName(z.pack)
  const inputs=textParts(z.inputs),outputs=textParts(z.outputs)
  const dep=textParts(z.dependencies)
  return '<article class="mb-tool-result"'+(search?' data-tool-query="'+esc(d.id)+'"':'')+' data-tool-role="'+esc(z.role)+'">'+
   tool(d,true)+'<details><summary title="查看详情" aria-label="'+esc(d.title)+'详情">'+ic('Info')+'</summary>'+
   '<div class="mb-tool-result-heading">'+roleBadge(z.role)+(p?'<small>'+esc(p)+'</small>':'')+
   (d.variant||d.key?'<kbd>'+esc(d.variant||d.key)+'</kbd>':'')+'</div>'+
   '<p>'+esc(z.purpose)+'</p>'+
   (inputs||outputs?'<p>输入　'+esc(inputs||'无')+'<br>输出　'+esc(outputs||'无')+'</p>':'')+
   (dep?'<p>依赖　'+esc(dep)+'</p>':'')+
   (consequences[d.id]?'<p>'+esc(consequences[d.id])+'</p>':'')+'</details></article>'
 }
 const header=(title,sub)=>'<div class="mb-panel-heading"><h2>'+title+'</h2><p>'+sub+'</p></div>'
 const toPack=(id,label,icon)=>'<button type="button" class="mb-pack-link" data-pack-open="'+esc(id)+'">'+ic(icon)+esc(label)+' →</button>'
 const toExperiments=(id,label)=>'<button type="button" class="mb-pack-link" data-exp-tab="'+esc(id)+'">'+ic('FlaskConical')+esc(label)+' →</button>'
 function drawer(active=null){
  const pack=packOf(active),s=pack&&status(pack)
  const card=p=>'<button class="mb-pack-card mb-pack-'+p.id+'" data-pack-open="'+p.id+'" aria-label="'+esc(p.title)+'">'+
   '<span class="mb-pack-visual">'+previews[p.id]+'</span><span class="mb-pack-body"><strong>'+esc(p.title)+'</strong>'+ic('ChevronRight')+'</span></button>'
  const links=pack?.id==='circuit'?
   '<nav class="mb-pack-links" aria-label="电路工具的相关入口">'+toPack('circuitLab','模型与 3D 视图','Cpu')+toPack('external','信号与测量','Activity')+toExperiments('circuit','查看电路实验（含 PLC 续流）')+'</nav>':
   pack?.id==='circuitLab'?'<nav class="mb-pack-links" aria-label="模型与视图的相关入口">'+toPack('circuit','电路与电子','CircuitBoard')+toExperiments('circuit','查看电路实验（含 PLC 续流）')+'</nav>':
   pack?.id==='math'?'<nav class="mb-pack-links" aria-label="数学工具的相关入口">'+toPack('learning','数据与神经网络','Network')+'</nav>':
   pack?.id==='learning'?'<nav class="mb-pack-links" aria-label="神经网络工具的相关入口">'+toPack('math','数学与计算','ChartSpline')+toExperiments('神经网络与数据','查看神经网络实验')+'</nav>':
   pack?.id==='tensor'?'<nav class="mb-pack-links" aria-label="张量工具的相关入口">'+toExperiments('tensor','查看张量实验')+'</nav>':
   pack?.id==='external'?'<nav class="mb-pack-links" aria-label="信号工具的相关入口">'+toExperiments('信号与外部仿真','查看信号实验')+'</nav>':''
  const toolRows=ids=>'<div class="mb-tool-result-grid">'+ids.map(command).filter(Boolean).map(d=>row(d)).join('')+'</div>'
  const packContents=pack?.id==='basics'?
    '<h4 class="mb-tool-division">操作命令</h4>'+toolRows(pack.ids.filter(id=>command(id)?.command))+
    '<h4 class="mb-tool-division">基础对象</h4>'+toolRows(pack.ids.filter(id=>!command(id)?.command)):
    pack?toolRows(pack.ids):''
  return '<section id="toolLibrary" data-pack-view="'+esc(pack?.id??'')+'" aria-label="工具库">'+
   '<div class="mb-library-title">'+(pack?'<button class="mb-panel-back" data-pack-open="all">'+ic('ArrowLeft')+'工具库</button>':'')+
   '<h2>'+esc(pack?.title??'工具库')+'</h2>'+
   (pack?'<span data-pack-state="'+pack.id+'">'+esc(s.text)+'</span>'+
     (s.total>s.n?'<button class="mb-subtle-button" data-pack-load="'+pack.id+'" title="预先加载工具，不创建对象">预载</button>':''):
     '<button data-act="openWorkspace">'+ic('SlidersHorizontal')+'常用栏</button>')+'</div>'+
   '<div class="mb-tool-filters"><label class="mb-tool-search">'+ic('Search')+'<input id="toolSearch" aria-label="搜索工具" type="search" placeholder="搜索工具，如 RC、矩阵"></label>'+
   '<label class="mb-function-filter"><select id="toolRole" aria-label="按功能筛选工具"><option value="">全部功能</option>'+
   roleIDs.filter(k=>roles[k]).map(k=>'<option value="'+esc(k)+'">'+esc(roles[k].label)+'</option>').join('')+'</select></label>'+
   (pack?'<label class="mb-function-filter"><select id="toolScope" aria-label="搜索范围"><option value="all">全部工具</option><option value="current">当前工具包</option></select></label>':'')+'</div>'+
   '<section id="toolBrowse">'+(pack?
    packContents+links:
    '<div class="mb-pack-grid mb-pack-external-grid">'+packList.filter(p=>p.main).map(card).join('')+'</div><div class="mb-minor-packs">'+
      ['learning','basics','example'].map(id=>packOf(id)).filter(Boolean).map(p=>'<button data-pack-open="'+p.id+'">'+ic(p.icon)+'<span>'+esc(p.title)+'</span></button>').join('')+'</div>')+
   '</section><section id="toolMatches" hidden><h3>搜索结果 <span id="toolMatchCount" aria-live="polite"></span></h3><div class="mb-tool-result-grid" id="toolMatchRows"></div><p id="toolSearchEmpty" hidden>没有匹配的工具。</p></section>'+
   '</section>'
 }
 function settings(){
  const p=workspace.current()
  const move=(id,action,label,off)=>'<button data-workspace="'+action+'" data-ws-id="'+esc(id)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'"'+(off?' disabled':'')+'>'+label.split(' ')[0]+'</button>'
  const pinned=p.ids.map((id,i)=>'<li><b>'+esc(command(id).title)+'</b><span>'+move(id,'up','上移 '+command(id).title,i===0)+move(id,'down','下移 '+command(id).title,i===p.ids.length-1)+move(id,'unpin','移除 '+command(id).title)+'</span></li>').join('')
  const assigned=new Set(p.ids)
  const groups=packList.map(pack=>{
   const rest=pack.ids.filter(id=>entryIdentity(id)?.pack===pack.id&&!assigned.has(id)&&command(id))
   rest.forEach(id=>assigned.add(id))
   return rest.length?'<optgroup label="'+esc(pack.title)+'">'+rest.map(id=>'<option value="'+esc(id)+'" data-search="'+esc(toolSearchRecord(id))+'">'+esc(command(id).title)+'</option>').join('')+'</optgroup>':''
  }).join('')
  return '<section id="workspacePanel" aria-label="常用栏布局">'+header('常用栏布局','只改变下方有哪些快捷工具，不改动白板。')+
   '<div class="mb-space-top"><label>布局 <select id="workspacePreset" aria-label="工作空间">'+
   workspace.all().map(w=>'<option value="'+esc(w.id)+'"'+(p.id===w.id?' selected':'')+'>'+esc(w.title)+'</option>').join('')+
   '</select></label><button data-workspace="'+(Object.hasOwn(presets,p.id)?'reset':'remove')+'">'+(Object.hasOwn(presets,p.id)?'恢复预设':'移除布局')+'</button></div>'+
   '<label class="mb-add-caption" for="workspaceFind">添加到常用栏</label><div class="mb-add-row"><input id="workspaceFind" type="search" aria-label="筛选可添加工具" placeholder="搜索名称"><select id="workspaceAddTool" aria-label="选择添加的工具"><option value="">选择工具</option>'+
   groups+'</select><button id="workspacePin" data-workspace="pin" disabled>'+ic('Plus')+'添加</button></div>'+
   '<details id="workspaceOrder" open><summary>调整顺序 · '+p.ids.length+' 项</summary><ol>'+pinned+'</ol></details>'+
   '<div class="mb-custom-layout"><label>布局名称 <input id="workspaceName" maxlength="36" placeholder="例如 电路 + 向量"></label><button data-workspace="customize">另存为新布局</button></div>'+
   (Object.keys(conflicts).length?'<p class="mb-key-conflict" role="status">键位冲突：'+Object.entries(conflicts).map(([k,a])=>esc(k.toUpperCase()+'：'+a.join(' / '))).join('；')+'。基础操作键优先。</p>':'')+'</section>'
 }
 const suspended=new WeakMap()
 function filter(pop,text){
  const browse=pop.querySelector('#toolBrowse'),matches=pop.querySelector('#toolMatches')
  if(!browse||!matches)return
  const q=norm(text),role=pop.querySelector('#toolRole')?.value??'',onlyCurrent=pop.querySelector('#toolScope')?.value==='current'
  const pack=pop.querySelector('#toolLibrary')?.dataset.packView??''
  const active=!!(q||role)
  if(active&&!suspended.has(browse)){
   const saved=document.createDocumentFragment()
   while(browse.firstChild)saved.append(browse.firstChild)
   suspended.set(browse,saved)
  }else if(!active&&suspended.has(browse)){browse.append(suspended.get(browse));suspended.delete(browse)}
  browse.hidden=active;matches.hidden=!active
  const found=active?searchTools({text:q,role,pack:onlyCurrent||(!q&&role)?pack:''}):[]
  matches.querySelector('#toolMatchRows').innerHTML=found.map(d=>row(d,true)).join('')
  pop.querySelector('#toolMatchCount').textContent=' · '+found.length+' 项'
  pop.querySelector('#toolSearchEmpty').hidden=!!found.length
  matches.querySelector('.mb-circuit-experiment-jump')?.remove()
  if(q&&/续流|plc/i.test(q)&&(!onlyCurrent||['circuit','circuitLab'].includes(pack))){
   const target=document.createElement('button');target.className='mb-pack-link mb-circuit-experiment-jump';target.type='button';
   target.dataset.expTab='PLC 硬件仿真';target.dataset.expQuery=q.includes('续流')?'续流':'';
   target.textContent='到实验组合查看 PLC 续流 ›';matches.append(target);
  }
 }
 const help=()=>'<h3>工具目录键位</h3><div class="shortcuts">'+commands.filter(d=>d.key).map(d=>esc(d.title)+'<kbd>'+esc(keys[d.key.toLowerCase()]===d.id?d.key:'冲突')+'</kbd>').join('')+'</div>'
 return {dock,drawer,settings,filter,help}
}
