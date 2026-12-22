import {kinds,ports,byId,point,idsOf} from './core.js'
import {evaluateScene,portSchema,participates} from './compute.js'
import {computeEdgePanel,computePorts,portPanel} from './port-ui.js'
import {toolUI} from './tool-ui-host.js'
import {toolDescriptor,toolFor} from './tool-catalog.js'
import {entryIdentity,nodeIdentity} from './tool-identity.js'
import {identityView} from './identity-view.js'
import {freezeSupported} from './source-snapshot.js'
import {workspaceUI,workspace,command,keys,packTools} from './workspace-ui.js'
let nodeContext=()=>({})
export const setAtgContext=fn=>{nodeContext=fn}
export {workspace,command,keys,packTools}
export const $=key=>document.getElementById(key)
export const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export const BASIC_EDIT_TYPES=Object.freeze(['text','rect','sticky','callout','link','code','frame','ellipse','diamond','divider'])
export const BASIC_COLOR_TYPES=Object.freeze(['text','rect','arrow','sticky','callout','link','code','frame','ellipse','diamond','divider'])
export const CODE_LANGS=Object.freeze({python:'Python',javascript:'JavaScript',c:'C / C++',bash:'Bash',spice:'SPICE',text:'纯文本'})
export const CALLOUT_TONES=Object.freeze({
 note:Object.freeze({label:'备注',icon:'MessageSquareText',color:'#315cec',placeholder:'写下原理解释、参考出处或补充说明'}),
 warn:Object.freeze({label:'注意',icon:'AlertTriangle',color:'#d97706',placeholder:'标出易错点、边界条件或安全提醒'}),
 ok:Object.freeze({label:'结论',icon:'Lightbulb',color:'#059669',placeholder:'归纳关键结论、测量要点或验证结果'}),
 question:Object.freeze({label:'疑问',icon:'HelpCircle',color:'#7c3aed',placeholder:'记下待查问题、反例或下一步追问'})
})
const SWATCH_SETS=Object.freeze({
 sticky:[['#fff3b0','暖黄'],['#dcfce7','薄荷'],['#dbeafe','浅蓝'],['#fce7f3','樱粉'],['#ede9fe','淡紫'],['#ffedd5','杏橙']],
 shape:[['#e8efff','浅蓝'],['#e0f2fe','天青'],['#dcfce7','浅绿'],['#fef3c7','浅黄'],['#fce7f3','浅粉'],['#f1f5f9','浅灰']],
 callout:[['#315cec','提示蓝'],['#d97706','警示橙'],['#059669','结论绿'],['#7c3aed','疑问紫'],['#dc2626','重点红'],['#475569','石板灰']],
 ink:[['#24344e','墨蓝'],['#315cec','海蓝'],['#00847a','青绿'],['#d97706','琥珀'],['#be3647','胭红'],['#64748b','灰蓝']]
})
const swatchesFor=type=>type==='sticky'?SWATCH_SETS.sticky:type==='callout'||type==='link'||type==='code'?SWATCH_SETS.callout:['rect','ellipse','diamond'].includes(type)?SWATCH_SETS.shape:SWATCH_SETS.ink
const CODE_KW={
 python:'def|class|return|import|from|as|if|elif|else|for|while|in|not|and|or|is|None|True|False|with|try|except|finally|pass|break|continue|lambda|yield|assert|raise|async|await',
 javascript:'function|const|let|var|return|import|export|from|default|if|else|for|while|of|in|class|new|async|await|try|catch|finally|throw|true|false|null|undefined|typeof|this',
 c:'int|long|short|float|double|char|void|bool|struct|typedef|const|static|extern|return|if|else|for|while|do|switch|case|break|continue|sizeof|NULL|true|false|include|define',
 bash:'if|then|elif|else|fi|for|do|done|while|in|case|esac|function|export|local|return|exit|echo|cd|set|source|python3?|torchrun|bash|sh',
 spice:'\\.tran|\\.ac|\\.dc|\\.op|\\.step|\\.param|\\.meas|\\.model|\\.end|\\.subckt|\\.ends|\\.ic|PULSE|SIN|PWL|V|I|R|C|L|D|Q|M'
}
const CODE_RE_CACHE=new Map()
function codeTokenRegex(lang){
 if(!CODE_RE_CACHE.has(lang)){
  const com=lang==='python'||lang==='bash'?'#[^\\n]*':lang==='spice'?'(?:^\\s*\\*[^\\n]*|;[^\\n]*)':'\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'
  const str='"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`'
  const kw=CODE_KW[lang]?'\\b(?:'+CODE_KW[lang]+')\\b':null
  const parts=['(?<com>'+com+')','(?<str>'+str+')']
  if(kw)parts.push('(?<kw>'+kw+')')
  if(lang!=='spice')parts.push('(?<fn>\\b[A-Za-z_][A-Za-z0-9_]*(?=\\s*\\())')
  parts.push('(?<num>\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[a-zA-Zµ]*\\b)')
  CODE_RE_CACHE.set(lang,new RegExp(parts.join('|'),'g'))
 }
 return CODE_RE_CACHE.get(lang)
}
function highlightCodeLine(line,lang){
 if(!line)return ' '
 if(lang==='text'||!Object.hasOwn(CODE_LANGS,lang))return esc(line)
 const re=codeTokenRegex(lang)
 re.lastIndex=0
 let out='',last=0,m
 while((m=re.exec(line))!==null){
  if(m.index>last)out+=esc(line.slice(last,m.index))
  const g=m.groups
  const cls=g.com?'tok-com':g.str?'tok-str':g.kw?'tok-kw':g.fn?'tok-fn':'tok-num'
  out+='<span class="'+cls+'">'+esc(m[0])+'</span>'
  last=m.index+m[0].length
  if(m[0].length===0)re.lastIndex++
 }
 if(last<line.length)out+=esc(line.slice(last))
 return out
}
function parseHighlightLines(spec){
 const set=new Set()
 for(const part of String(spec||'').split(',')){
  const s=part.trim()
  if(!s)continue
  const range=s.match(/^(\d{1,4})\s*-\s*(\d{1,4})$/)
  if(range){
   const a=Math.max(1,Math.min(500,+range[1])),b=Math.max(1,Math.min(500,+range[2]))
   for(let i=Math.min(a,b);i<=Math.max(a,b);i++)set.add(i)
  }else if(/^\d{1,4}$/.test(s)){
   const v=+s;if(v>=1&&v<=500)set.add(v)
  }
 }
 return set
}
function linkMeta(url){
 try{
  const parsed=new URL(url)
  if(parsed.protocol!=='https:'&&parsed.protocol!=='http:')return {host:'',displayUrl:String(url||'')}
  const displayUrl=String(url).replace(/^https?:\/\//i,'').replace(/\/$/,'')
  return {host:parsed.hostname,displayUrl}
 }catch{
  return {host:'',displayUrl:String(url||'')}
 }
}
const URL_RE=/https?:\/\/[^\s<>"'`]+/g
const URL_TRIM_RE=/[.,;:!?)\]}>，。；：！？）】》」』、]+$/
function richTextHtml(raw){
 const s=String(raw??'')
 let out='',last=0
 URL_RE.lastIndex=0
 let m
 while((m=URL_RE.exec(s))!==null){
  const full=m[0],start=m.index
  const trimmed=full.replace(URL_TRIM_RE,'')
  let valid=false
  try{
   const u=new URL(trimmed)
   valid=(u.protocol==='https:'||u.protocol==='http:')&&!!u.hostname
  }catch{}
  if(valid){
   if(start>last)out+=esc(s.slice(last,start))
   out+='<a class="cb-ext-link" href="'+esc(trimmed)+'" target="_blank" rel="noopener noreferrer">'+esc(trimmed)+'</a>'
   last=start+trimmed.length
   URL_RE.lastIndex=last
  }
 }
 if(last<s.length)out+=esc(s.slice(last))
 return out
}
function mixHex(hex,target,ratio){
 const p=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16))
 const a=p(/^#[0-9a-f]{6}$/i.test(hex)?hex:'#315cec'),b=p(target)
 return '#'+a.map((v,i)=>Math.round(v*(1-ratio)+b[i]*ratio).toString(16).padStart(2,'0')).join('')
}
function hexRgba(hex,alpha){
 const h=/^#[0-9a-f]{6}$/i.test(hex)?hex:'#315cec'
 return 'rgba('+parseInt(h.slice(1,3),16)+','+parseInt(h.slice(3,5),16)+','+parseInt(h.slice(5,7),16)+','+alpha+')'
}
export function swatchRow(type,active,attr='data-basic-color'){
 const cur=String(active||'').toLowerCase()
 return '<div class="cb-swatches" role="group" aria-label="快捷配色">'+swatchesFor(type).map(([hex,label])=>
  '<button type="button" class="cb-swatch'+(cur===hex.toLowerCase()?' active':'')+'" '+attr+'="'+hex+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" aria-pressed="'+String(cur===hex.toLowerCase())+'" style="background:'+hex+'"></button>'
 ).join('')+'</div>'
}
export function toneRow(active,attr='data-basic-tone'){
 return '<div class="cb-tone-row" role="group" aria-label="备注类型">'+Object.entries(CALLOUT_TONES).map(([k,t])=>
  '<button type="button" class="cb-tone-btn'+(active===k?' active':'')+'" '+attr+'="'+k+'" aria-pressed="'+String(active===k)+'" style="--tone:'+t.color+'">'+ic(t.icon)+'<span>'+t.label+'</span></button>'
 ).join('')+'</div>'
}
const icons=new Map()
export function ic(key){
 if(!icons.has(key)){
  const el=lucide.createElement(lucide.icons[key]||lucide.icons.Box)
  el.setAttribute('class','lucide');icons.set(key,el.outerHTML)
 }
 return icons.get(key)
}
const spaceUI=workspaceUI(ic,esc),toolIdentity=identityView({ic,esc,byId,portSchema,toolFor})
const icon=t=>ic(command(t)?.icon??toolDescriptor(t)?.icon??'Box')
export function toolMark(n,scene){
 const info=nodeIdentity(n,{scene})
 const entry=command(info?.id??n.type)??toolDescriptor(n.type)
 const title=info?.title??entry?.title??n.name
 const firstLine=(n.text||'').split(/\r?\n/).map(x=>x.trim()).find(Boolean)??''
 const rawDetail=['text','sticky','frame','divider'].includes(n.type)?(firstLine||n.name):
  n.type==='callout'?(n.name&&n.name!=='备注'?n.name:firstLine):
  n.type==='link'?(n.name&&n.name!=='链接'&&n.name!=='外部链接'?n.name:(linkMeta(n.url).host||n.url)):
  n.type==='code'?(n.name&&n.name!=='代码块'?n.name:((CODE_LANGS[n.lang]||'代码')+' 片段')):
  info?.displayInstance||(n.name&&n.name!==title?n.name:'')
 const detail=rawDetail&&rawDetail!==title?rawDetail.slice(0,28):''
 return {icon:ic(entry?.icon??'Box'),title,detail,role:info?.role??'basic'}
}
const mathName=n=>toolUI(n.type)?.title?.(n)??n.name
export const renderDock=tool=>spaceUI.dock(tool)
export const moreToolsHtml=spaceUI.drawer
export const workspaceSettingsHtml=spaceUI.settings
export const filterToolSearch=spaceUI.filter
export function init(){
 lucide.createIcons()
 renderDock('select')
 const help=$('workspaceHelp');if(help)help.innerHTML=spaceUI.help()
 $('choices').innerHTML='<button id="blank"><b>开始绘制</b><small>也可直接拖入下方任意工具</small></button>'
}
export function toolView(tool){
 for(const el of $('tools').querySelectorAll('button[data-tool]'))el.classList.toggle('active',el.dataset.tool===tool)
 $('moreTools').classList.toggle('contains-active',!!command(tool)&&!workspace.current().ids.includes(tool))
 $('board').dataset.tool=tool
 $('board').classList.toggle('creating',Object.hasOwn(kinds,tool))
 $('tip').textContent=Object.hasOwn(kinds,tool)?'单击任意位置插入'+(entryIdentity(tool)?.title??kinds[tool][2])+' · Esc 取消':tool==='connect'?'从一个对象拖到另一个对象':tool==='pan'?'拖动画布 · V 返回选择':''
}
export function camera(v){
 const root=$('world'),b=$('board')
 root.style.transform='translate('+v.x+'px,'+v.y+'px) scale('+v.zoom+')'
 root.style.setProperty('--iz',1/v.zoom)
 root.dataset.identityZoom=v.zoom<=.42?'overview':v.zoom<=.71?'compact':'full'
 for(const el of map.values())sizeClasses(el,parseFloat(el.style.width),parseFloat(el.style.height),v.zoom)
 const gap=20*v.zoom*(v.zoom<=.5?2:1)
 b.style.backgroundSize=gap+'px '+gap+'px'
 b.style.backgroundPosition=v.x%gap+'px '+v.y%gap+'px'
 $('zoom').textContent=Math.round(v.zoom*100)+'%'
}
const handles=ports.map((p,i)=>'<span title="拖出连线" class="port" data-port="'+p+'" style="left:'+([50,0,50,100][i])+'%;top:'+([0,50,100,50][i])+'%"></span>').join('')+
 ['nw','ne','se','sw'].map((k,i)=>'<span class="resize" data-corner="'+k+'" style="left:'+([0,100,100,0][i])+'%;top:'+([0,0,100,100][i])+'%;cursor:'+(i%2===0?'nwse':'nesw')+'-resize"></span>').join('')
const map=new Map()
function sizeClasses(el,w,h,zoom){
 el.classList.toggle('tiny',Math.min(w,h)*zoom<30)
 el.classList.toggle('cg-narrow',w<208||w*zoom<185)
 // The overview cancels camera scale. Bound it to the card's projected width.
 const available=Math.floor(w*zoom)-2
 el.classList.toggle('cg-short-label',zoom<=.42&&available<104)
 if(zoom<=.42)el.style.setProperty('--cg-overview-width',Math.max(1,available)+'px')
}
export const element=key=>map.get(key)
export function renderNode(s,n,playing,computed=participates(n)?evaluateScene(s):null){
 let el=map.get(n.id)
 if(!el) {
  el=document.createElement('div');el.className='node';el.dataset.id=n.id
  el.innerHTML='<div class="sheet"></div>'+handles+'<span class="pinlock">'+ic('LockKeyhole')+'</span>'
  map.set(n.id,el)
  $('objects').append(el)
 }
 el.dataset.type=n.type;el.hidden=n.hidden
 if(n.type==='atg')el.dataset.atg=n.tool;else delete el.dataset.atg
 sizeClasses(el,n.w,n.h,s.viewport.zoom)
 el.classList.toggle('selected',s.selection.includes(n.id));el.classList.toggle('locked',n.locked)
 el.querySelector('.pinlock').hidden=!n.locked
 position(n)
 const ui=toolUI(n.type),{x,y,src,...nodeSig}=n,record=computed?.results?.[n.id]
 const context={scene:s,computed,playing,esc,ic};if(ui?.fullBleed)context.toolContext=nodeContext(n,s,computed)
 const identity=nodeIdentity(n,{scene:s,computed})
 const deps=computed?.dependencies.filter(d=>d.to.startsWith(n.id+'.')).map(d=>[d,computed.values[d.from.split('.')[0]],byId(s,d.from.split('.')[0])?.name])
 const sig=JSON.stringify([nodeSig,s.docId,playing,computed?.errors[n.id],computed?.values[n.id],record,identity?.state,identity?.modeStatus,identity?.title,computed?.diagnostics[n.id],computed?.curves[n.id],computed?.vectors?.[n.id],deps,context.toolContext?.nnStatus,ui?.signature?.(n,context)])
 if(sig===el._sig && el._src===n.src)return
 el._sig=sig;el._src=n.src
 el.querySelectorAll('.compute-port').forEach(p=>p.remove())
 if(computed)el.insertAdjacentHTML('beforeend',computePorts(s,n,computed))
 // Formulas always use their actual envelope so resizing never stretches KaTeX glyphs.
 const displayOnly=toolDescriptor(n.type)?.displayOnly
 const [w,h]=displayOnly?[n.w,n.h]:kinds[n.type],box=el.firstElementChild
 const styled=!!ui&&!displayOnly
 const heading=styled?toolIdentity.heading(n,identity,ui.titleBadge?.(record)??'',ui.badge?.(n)):''
 el.querySelector('.cg-overview')?.remove()
 if(styled)el.insertAdjacentHTML('beforeend',toolIdentity.overview(n,identity))
 el.classList.toggle('cb-collapsed',n.type==='callout'&&!!n.collapsed)
 box.style.background='';box.style.color='';box.style.borderColor='';box.style.borderStyle='';box.style.borderLeftColor=''
 if(ui?.fullBleed){
  const scroll=box.querySelector('.atg-scroll')??box.lastElementChild,oldTop=scroll?.scrollTop||0,oldLeft=scroll?.scrollLeft||0
  const active=document.activeElement,focusKey=box.contains(active)?active?.dataset?.cursorSlider:undefined
  box.innerHTML=heading+'<div class="'+ui.bodyClass+'"'+(n.locked?' inert':'')+'></div>'
  const body=box.lastElementChild;body.innerHTML=ui.html(n,context)
  if(!n.locked)ui.mount?.(body,n,context)
  const next=body.querySelector('.atg-scroll')??body;next.scrollTop=oldTop;next.scrollLeft=oldLeft
  if(focusKey!==undefined&&!active.isConnected)
    body.querySelector('[data-cursor-slider="'+CSS.escape(focusKey)+'"]')?.focus({preventScroll:true})
 }else if(n.type==='text'||n.type==='rect'){
  if(n.type==='rect'){
   box.style.background=n.color
   box.innerHTML='<div class="note-text">'+esc(n.text)+'</div>'
  }else{
   box.style.color=n.color
   box.innerHTML='<div class="note-text">'+richTextHtml(n.text)+'</div>'
  }
 }else if(n.type==='sticky'){
  box.style.background=n.color
  box.style.borderColor=mixHex(n.color,'#1e293b',0.15)
  box.innerHTML='<div class="cb-sticky-top" style="background:'+mixHex(n.color,'#0f172a',0.07)+'"></div>'+
   '<div class="note-text cb-sticky-text">'+richTextHtml(n.text)+'</div>'+
   '<span class="cb-sticky-fold" aria-hidden="true" style="background:linear-gradient(135deg,'+mixHex(n.color,'#0f172a',0.2)+' 50%,rgba(255,255,255,0.78) 50%)"></span>'
 }else if(n.type==='callout'){
  const tone=CALLOUT_TONES[n.tone]??CALLOUT_TONES.note
  const accent=n.color||tone.color
  const customTitle=n.name&&n.name!=='备注'&&n.name!==tone.label?n.name:''
  if(n.collapsed){
   box.innerHTML='<div class="cb-pin" tabindex="0" style="background:'+accent+'" aria-label="'+esc((customTitle||tone.label)+' · 悬浮查看备注')+'">'+ic(tone.icon)+'</div>'+
    '<div class="cb-callout-pop" data-noexport style="border-top-color:'+accent+'">'+
     '<div class="cb-callout-head">'+
      '<span class="cb-callout-badge" style="color:'+mixHex(accent,'#0f172a',0.18)+';background:'+hexRgba(accent,0.13)+'">'+ic(tone.icon)+'<span>'+esc(tone.label)+'</span></span>'+
      (customTitle?'<span class="cb-callout-title">'+esc(customTitle)+'</span>':'<span class="cb-callout-title cb-callout-spacer"></span>')+
      '<button type="button" class="cb-callout-toggle" data-basic-edit="'+esc(n.id)+'" title="编辑备注" aria-label="编辑备注">'+ic('Pencil')+'</button>'+
      '<button type="button" class="cb-callout-toggle" data-basic-collapse="'+esc(n.id)+'" title="固定展开为卡片" aria-label="固定展开为卡片" aria-expanded="false">'+ic('Pin')+'</button>'+
     '</div>'+
     '<div class="cb-callout-pop-body">'+richTextHtml(n.text)+'</div>'+
    '</div>'
  }else{
   box.style.background=mixHex(accent,'#ffffff',0.93)
   box.style.borderColor=mixHex(accent,'#ffffff',0.66)
   box.style.borderLeftColor=accent
   box.innerHTML='<div class="cb-callout-head">'+
    '<span class="cb-pin-mini" style="background:'+accent+'">'+ic(tone.icon)+'</span>'+
    '<span class="cb-callout-badge" style="color:'+mixHex(accent,'#0f172a',0.18)+';background:'+hexRgba(accent,0.13)+'">'+esc(tone.label)+'</span>'+
    (customTitle?'<span class="cb-callout-title">'+esc(customTitle)+'</span>':'<span class="cb-callout-title cb-callout-spacer"></span>')+
    '<button type="button" class="cb-callout-toggle" data-basic-collapse="'+esc(n.id)+'" data-noexport title="收起为气泡" aria-label="收起为气泡" aria-expanded="true">'+ic('Minimize2')+'</button>'+
    '</div><div class="note-text cb-callout-body">'+richTextHtml(n.text)+'</div>'
  }
 }else if(n.type==='link'){
  const accent=n.color||'#315cec'
  const {host,displayUrl}=linkMeta(n.url)
  const displayTitle=n.name&&n.name!=='链接'&&n.name!=='外部链接'?n.name:(host||n.url)
  const desc=(n.text||'').trim()
  box.style.borderLeftColor=accent
  box.innerHTML='<div class="cb-link-card">'+
   '<div class="cb-link-icon" style="color:'+accent+';background:'+hexRgba(accent,0.12)+'">'+ic('Link2')+'</div>'+
   '<div class="cb-link-main">'+
    '<a class="cb-ext-link cb-link-title" href="'+esc(n.url)+'" target="_blank" rel="noopener noreferrer" title="'+esc(n.url)+'">'+esc(displayTitle)+'</a>'+
    '<div class="cb-link-url" title="'+esc(n.url)+'">'+esc(displayUrl)+'</div>'+
    (desc?'<div class="cb-link-desc">'+esc(desc)+'</div>':'')+
   '</div>'+
   '<div class="cb-link-actions" data-noexport>'+
    '<a class="cb-ext-link cb-link-btn" href="'+esc(n.url)+'" target="_blank" rel="noopener noreferrer" title="在新标签页打开" aria-label="在新标签页打开">'+ic('ExternalLink')+'</a>'+
    '<button type="button" class="cb-link-btn" data-link-copy="'+esc(n.url)+'" title="复制链接" aria-label="复制链接">'+ic('Copy')+'</button>'+
   '</div>'+
  '</div>'
 }else if(n.type==='code'){
  const accent=n.color||'#315cec'
  const langLabel=CODE_LANGS[n.lang]??'纯文本'
  const title=n.name&&n.name!=='代码块'?n.name:(langLabel+' 代码片段')
  const hl=parseHighlightLines(n.highlight)
  const raw=String(n.text??'').replace(/\r\n/g,'\n')
  const lines=raw.endsWith('\n')?raw.slice(0,-1).split('\n'):raw.split('\n')
  box.style.borderTopColor=accent
  box.innerHTML='<div class="cb-code-card">'+
   '<div class="cb-code-head">'+
    '<span class="cb-code-lang" style="color:'+mixHex(accent,'#0f172a',0.16)+';background:'+hexRgba(accent,0.12)+'">'+esc(langLabel)+'</span>'+
    '<span class="cb-code-title" title="'+esc(title)+'">'+esc(title)+'</span>'+
    '<div class="cb-code-actions" data-noexport>'+
     (n.sourceUrl?'<a class="cb-ext-link cb-code-btn" href="'+esc(n.sourceUrl)+'" target="_blank" rel="noopener noreferrer" title="打开源码出处" aria-label="打开源码出处">'+ic('ExternalLink')+'</a>':'')+
     '<button type="button" class="cb-code-btn" data-code-copy="'+esc(n.id)+'" title="复制代码" aria-label="复制代码">'+ic('Copy')+'</button>'+
    '</div>'+
   '</div>'+
   '<div class="cb-code-body">'+lines.map((line,i)=>{
    const ln=i+1
    return '<div class="cb-code-line'+(hl.has(ln)?' is-hl':'')+'"><span class="cb-code-ln" aria-hidden="true">'+ln+'</span><code class="cb-code-src">'+highlightCodeLine(line,n.lang)+'</code></div>'
   }).join('')+'</div>'+
  '</div>'
 }else if(n.type==='frame'){
  const lines=n.text.split('\n')
  const title=lines[0]?.trim()||n.name||'分区标题'
  const caption=lines.slice(1).join('\n').trim()
  box.style.background=hexRgba(n.color,0.055)
  box.style.borderColor=hexRgba(n.color,0.48)
  box.style.borderStyle=n.style==='solid'?'solid':'dashed'
  box.innerHTML='<div class="cb-frame-head"><span class="cb-frame-tag" style="background:'+mixHex(n.color,'#ffffff',0.88)+';color:'+mixHex(n.color,'#0f172a',0.22)+';border-color:'+hexRgba(n.color,0.28)+'">'+esc(title)+'</span>'+
   (caption?'<div class="cb-frame-sub">'+esc(caption)+'</div>':'')+'</div>'
 }else if(n.type==='ellipse'){
  box.style.background=n.color
  box.style.borderColor=mixHex(n.color,'#1e293b',0.22)
  box.innerHTML='<div class="note-text">'+esc(n.text)+'</div>'
 }else if(n.type==='diamond'){
  box.innerHTML='<svg class="cb-diamond-svg" width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">'+
   '<polygon points="50,2 98,50 50,98 2,50" fill="'+n.color+'" stroke="'+mixHex(n.color,'#1e293b',0.24)+'" stroke-width="1.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'+
   '</svg><div class="note-text cb-diamond-text">'+esc(n.text)+'</div>'
 }else if(n.type==='divider'){
  const label=n.text.trim()
  const line='<span class="cb-divider-line" style="background:'+hexRgba(n.color,0.58)+'"></span>'
  box.innerHTML='<div class="cb-divider">'+line+(label?'<span class="cb-divider-label" style="color:'+mixHex(n.color,'#0f172a',0.32)+'">'+esc(label)+'</span>'+line:'')+'</div>'
 }else if(n.type==='image'){
  const img=document.createElement('img');img.alt=n.name;img.src=n.src;box.replaceChildren(img)
 }else if(n.type==='arrow'){
  box.innerHTML='<svg width="100%" height="100%" viewBox="0 0 190 42" preserveAspectRatio="none"><path d="M3 21H185 M168 5L185 21L168 37" fill="none" stroke="'+n.color+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="3"/></svg>'
 }else{
  const title=styled,top=heading
  box.innerHTML='<div class="native">'+top+'<div class="math-content">'+(ui?.html(n,context)??'<small>工具界面不可用</small>')+'</div></div>'
  // This is view metadata, never a mutation of the learner's formula / LaTeX.
  // Keep the badge out of KaTeX's scaled, potentially scrollable viewport.
  if(displayOnly){
   box.style.setProperty('--formula-label-cap',Math.min(n.w/68,n.h/51))
   box.style.setProperty('--formula-inverse-y',1)
   box.insertAdjacentHTML('afterbegin','<div class="mb-static-label" data-tool-static>'+toolIdentity.mark(identity,'静态排版 · 不参与计算')+'</div>')
   const f=box.querySelector('.mb-formula')
   if(f)requestAnimationFrame(()=>{
    const k=f.querySelector('.katex-display')
    if(!k||!f.clientWidth||!f.clientHeight)return
    const aw=Math.max(24,f.clientWidth-12),ah=Math.max(20,f.clientHeight-8)
    const cw=k.scrollWidth,ch=k.scrollHeight
    if(cw>aw||ch>ah){
     const s=Math.min(aw/cw,ah/ch)
     const base=parseFloat(getComputedStyle(f).fontSize)||18
     f.style.fontSize=Math.max(10,Math.floor(base*s*10)/10)+'px'
    }
   })
  }
 }
}
export function position(n){
 const style=map.get(n.id).style
 style.left=n.x+'px';style.top=n.y+'px';style.width=n.w+'px';style.height=n.h+'px'
}
export function drawScene(s,running){
 camera(s.viewport)
 const live=new Set(s.nodes.map(n=>n.id))
 for(const [key,el] of map)if(!live.has(key)){toolUI(el.dataset.type)?.release?.(s.docId,key);el.remove();map.delete(key)}
 const computed=evaluateScene(s)
 s.nodes.forEach((n,i)=>{renderNode(s,n,running.has(n.id),participates(n)?computed:null);map.get(n.id).style.zIndex=i+1})
 wires(s)
 return computed
}
export function linkLine(a,b,port1='right',port2='left'){
 const len=Math.min(195,Math.max(30,Math.hypot(a[0]-b[0],a[1]-b[1])*.4))
 const c=(p,side)=>[p[0]+(side==='right'||side==='value'?len:side==='left'||!ports.includes(side)?-len:0),p[1]+(side==='bottom'?len:side==='top'?-len:0)]
 return 'M'+a+'C'+c(a,port1)+' '+c(b,port2)+' '+b
}
const marker=(id,color)=>'<marker id="'+id+'" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="'+color+'"/></marker>'
// Route badges independently from the curve. In a typical matrix + vector
// fan-out, two connections cross at their midpoints.
function wireBadge(start,end,width,used){
 const x=(start[0]+end[0])/2, y=(start[1]+end[1])/2
 let left=x,top=y-15
 if(used.length<240){
   for(const offset of [-15,15,-43,43,-71,71]){
     top=y+offset
     if(used.every(p=>Math.abs(p.y-top)>=25||Math.abs(p.x-left)>=(p.w+width)/2+2))break
   }
   used.push({x:left,y:top,w:width})
 }
 return [left,top]
}
// A long data edge must not appear to originate at an intermediate card.
// For a lane of non-overlapping cards, route around the blockers using
// the gaps on both sides; don't guess a path through overlapping nodes.
function laneRoute(s,a,b,start,end){
 const [x1,y1]=start,[x2,y2]=end
 if(x2-x1<80||Math.abs(y2-y1)>Math.max(a.h,b.h)*.55)return
 const between=s.nodes.filter(n=>n!==a&&n!==b&&!n.hidden&&n.x+n.w>x1&&n.x<x2)
 const blocks=between.filter(n=>n.y<Math.max(y1,y2)+2&&n.y+n.h>Math.min(y1,y2)-2)
 if(!blocks.length)return
 const leftGap=Math.min(...blocks.map(n=>n.x))-x1,rightGap=x2-Math.max(...blocks.map(n=>n.x+n.w))
 if(Math.min(leftGap,rightGap)<16)return
 const l=x1+Math.min(leftGap/2,30),r=x2-Math.min(rightGap/2,30)
 const lanes=[Math.max(...blocks.map(n=>n.y+n.h),y1,y2)+8,Math.min(...blocks.map(n=>n.y),y1,y2)-8]
 for(const via of lanes.sort((x,y)=>Math.abs(x-y1)+Math.abs(x-y2)-Math.abs(y-y1)-Math.abs(y-y2))){
   if(between.some(n=>n.y<via+3&&n.y+n.h>via-3&&n.x+n.w>l-3&&n.x<r+3))continue
   const sign=Math.sign(via-y1),d=5*sign
   return 'M'+start+' H'+(l-5)+' Q'+l+' '+y1+' '+l+' '+(y1+d)+' V'+(via-d)+' Q'+l+' '+via+' '+(l+5)+' '+via+
     ' H'+(r-5)+' Q'+r+' '+via+' '+r+' '+(via-d)+' V'+(y2+d)+' Q'+r+' '+y2+' '+(r+5)+' '+y2+' H'+x2
 }
}
export function wires(s){
 let relink=''
 const badges=[]
 $('wire').innerHTML='<defs>'+marker('visual','#6b7e98')+marker('data','#315cec')+'</defs>'+s.edges.map(e=>{
  const [k1,k2]=idsOf(e),a=byId(s,k1),b=byId(s,k2)
  if(!a||!b||a.hidden||b.hidden)return ''
  const sel=s.selection.includes(e.id), [pa,pb]=[e.from,e.to].map(p=>p.split('.')[1])
  const start=point(a,pa,e.kind==='data'?'out':undefined,s),end=point(b,pb,e.kind==='data'?'in':undefined,s)
  const detour=e.kind==='data'&&(a.type==='atg'||b.type==='atg')&&laneRoute(s,a,b,start,end)
  const path=detour||linkLine(start,end,e.kind==='data'?'right':pa,e.kind==='data'?'left':pb)
  if(e.kind==='visual'&&sel&&!a.locked&&!b.locked)relink=[start,end].map(([x,y],i)=>'<circle r="'+(6/s.viewport.zoom)+'" cx="'+x+'" cy="'+y+'" fill="white" stroke="#315cec" stroke-width="2" vector-effect="non-scaling-stroke" class="relink" data-end="'+(i?'to':'from')+'" data-id="'+e.id+'"/>').join('')
  const data=e.kind==='data',color=data?'#315cec':'#6b7e98'
  const input=data?(portSchema(b,s).inputs.find(p=>p.id===pb)?.label??pb):''
  const origin=data&&(a.type==='atg'||toolDescriptor(a.type)?.group==='nn')?(portSchema(a,s).outputs.find(o=>o.id===pa)?.label??pa):'数据'
  const description=(data?origin+' → '+input:'')+(data&&e.label?' · ':'')+e.label
  // Narrow gaps on saved boards: shorten only autogenerated wire captions.
  const gap=end[0]-start[0]
  const label=detour&&!e.label?'':data&&!e.label&&gap>0&&gap<60+12*Array.from(input).length?input:description
  const lw=Array.from(label).reduce((w,c)=>w+(c===' '?3.5:/[\x00-\x7f]/.test(c)?7:12),14)
  const [x,y]=label?wireBadge(start,end,lw,badges):[0,0]
  return '<g class="edge '+(sel?'selected':'')+'" data-id="'+e.id+'"><title>'+esc(description)+'</title><path class="line" d="'+path+'" fill="none" stroke="'+color+'" stroke-width="2" '+(data?'':'stroke-dasharray="6 4"')+(e.arrow?' marker-end="url(#'+e.kind+')"':'')+'/><path class="hit" d="'+path+'"/>'+
   (label?'<g><title>'+esc(description)+'</title><g transform="translate('+x+' '+y+')"><rect rx="6" x="'+(-lw/2)+'" y="-11" width="'+lw+'" height="22" fill="'+(data?'#eaf0ff':'#fff')+'"/><text text-anchor="middle" y="4" fill="'+color+'" font-size="12">'+esc(label)+'</text></g></g>':'')+'</g>'
 }).join('')
 $('overlay').innerHTML=relink
}
export function layers(s){
 $('count').textContent=s.nodes.length
 const query=$('search').value.trim().toLowerCase()
 const list=Array.from(s.nodes).reverse().filter(n=>[n.name,nodeIdentity(n,{scene:s})?.title,n.text,n.url,n.lang,n.sourceUrl,n.id,n.latex,n.expr,n.symbol,n.source].join(' ').toLowerCase().includes(query))
 $('layers').innerHTML=list.map(n=>{
  const info=nodeIdentity(n,{scene:s}),firstLine=n.text?.split('\n')[0]?.trim()
  const title=['text','sticky','frame','divider'].includes(n.type)?firstLine||n.name:
   n.type==='callout'?(n.name&&n.name!=='备注'?n.name:firstLine||n.name):
   n.type==='link'?(n.name&&n.name!=='链接'&&n.name!=='外部链接'?n.name:(linkMeta(n.url).host||n.url)):
   n.type==='code'?(n.name&&n.name!=='代码块'?n.name:((CODE_LANGS[n.lang]||'代码')+' 代码片段')):
   info?.displayInstance?info.title+' · '+info.displayInstance:info?.title??n.name
  return '<div class="layer'+(s.selection.includes(n.id)?' selected':'')+(n.hidden?' invisible':'')+(n.group?' grouped':'')+'" data-layer="'+n.id+'"><button class="body" title="'+esc(title.slice(0,110))+'">'+icon(info?.id??n.type)+'<span>'+esc(title.slice(0,36))+'</span></button><button class="icon locate" title="定位">'+ic('Scan')+'</button><button class="icon lock '+(n.locked?'on':'')+'" title="'+(n.locked?'解锁':'锁定')+'">'+ic(n.locked?'Lock':'LockOpen')+'</button><button class="icon hide '+(n.hidden?'on':'')+'" title="'+(n.hidden?'显示':'隐藏')+'">'+ic(n.hidden?'EyeOff':'Eye')+'</button></div>'
 }).join('')||'<div class="muted" style="padding:9px 10px">'+(query?'没有匹配的对象':'新建的对象会出现在这里。')+'</div>'
}
const cmd=(key,title,ico,cls='')=>'<button id="'+key+'" class="'+cls+'" title="'+title+'">'+(ico?ic(ico):'')+title+'</button>'
const cmds=(...arr)=>'<div class="cmds">'+arr.join('')+'</div>'
const section=(title,body)=>'<section class="section"><h3>'+title+'</h3>'+body+'</section>'
const field=(k,v,label=k,step='any')=>'<label>'+label+'<input aria-label="'+label+'" data-prop="'+k+'" type="number" value="'+(['time','a','b'].includes(k)||Number.isInteger(v)?v:+v.toFixed(6))+'" step="'+step+'"></label>'
export const cells=(rows,attr)=>rows.flatMap((r,i)=>r.map((v,j)=>'<input type="number" required step="any" min="-1000" max="1000" aria-label="第 '+(i+1)+' 行 '+(j+1)+' 列" '+attr+'="'+i+j+'" value="'+v+'">')).join('')
export function inspect(s,computed=evaluateScene(s)){
 const e=s.edges.find(e=>s.selection.includes(e.id)),chosen=s.nodes.filter(n=>s.selection.includes(n.id)),n=chosen[0]
 const remove=cmd('remove','删除','Trash2','danger')
 if(e){
  const [a,b]=idsOf(e).map(k=>byId(s,k))
  return section('连接 · '+(e.kind==='data'?'数据绑定':'视觉关系'),'<small>'+esc(a.name)+' → '+esc(b.name)+'</small><br><input id="label" maxlength="90" placeholder="添加连线标签" value="'+esc(e.label)+'"><br><br>'+
   (e.kind==='data'?computeEdgePanel(s,e,computed)+cmds(cmd('remove','解除绑定','Unlink','danger'),...(b.type==='atg'?[cmd('freezeLink','保留输入副本并拆线','Copy')]:[]),...(freezeSupported(s,e,computed)?[cmd('freezeSource','冻结上游当前值','Camera')]:[]))+'<small>解除后，可在目标的属性中选择新来源。若有本地备用值，则使用备用值。</small>':'<label><input type="checkbox" id="arrow" '+(e.arrow?'checked ':'')+'> 显示箭头</label>'+cmds(remove)+'<small>拖动连线两端的空心圆改变端点。视觉关系不会改变计算结果。</small>'))
 }
 if(!n)return section('画布','<div class="shortcuts">数学与图文<small>'+s.nodes.length+' 个对象</small>对象连接<small>'+s.edges.length+' 条连线</small></div>')+
  section('快捷操作','<div class="shortcuts">手写 / 套索<kbd>B / Q</kbd>选择 / 平移<kbd>V / H</kbd>多选<kbd>Shift + 点击</kbd>缩放<kbd>滚轮</kbd>文字 / 便签 / 备注<kbd>T / Y / W</kbd>矩形 / 椭圆 / 菱形<kbd>R / O / D</kbd>复制副本<kbd>Ctrl + D</kbd>适应全部<kbd>Shift + 1</kbd></div>'+cmds(cmd('moreHelp','全部快捷键','Keyboard')))
 const single=chosen.length===1,locked=chosen.some(o=>o.locked)
 let html=section(single?toolMark(n,s).icon+' '+(nodeIdentity(n,{scene:s,computed})?.title??kinds[n.type][2]):'已选 '+chosen.length+' 个对象',
  (single?'<input data-prop="name" maxlength="100" aria-label="名称" value="'+esc(n.name)+'" '+(locked?'disabled':'')+'>':'')+
  (locked?'<small>已锁定，解锁后可以编辑。</small>':'')+
  cmds(cmd('lock',locked?'解锁':'锁定',locked?'LockOpen':'Lock'),cmd('hide',n.hidden?'显示':'隐藏',n.hidden?'Eye':'EyeOff')))
 if(single)html+=toolIdentity.panel(s,n,computed)
 if(locked)return html
 if(single){
  const ui=toolUI(n.type),context={scene:s,computed,esc,ic,field,cmd,cmds,computePanel:()=>portPanel(s,n,computed)}
  let sub=ui?.inspector?.(n,context)??portPanel(s,n,computed)
  if(n.type==='formula')sub='<small>LaTeX 排版 · 不参与计算</small>'
  if(n.type==='link')sub+='<div class="cb-link-inspector-url">'+esc(n.url)+'</div><div class="cmds"><a class="cb-inspector-open" href="'+esc(n.url)+'" target="_blank" rel="noopener noreferrer">'+ic('ExternalLink')+'<span>打开外部链接</span></a><button type="button" data-link-copy="'+esc(n.url)+'">'+ic('Copy')+'复制</button></div>'
  if(n.type==='code')sub+='<label class="cb-inline-field"><span>语言</span><select data-prop="lang" aria-label="编程语言">'+Object.entries(CODE_LANGS).map(([k,v])=>'<option value="'+k+'"'+(n.lang===k?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>'+
   '<label class="cb-inline-field"><span>重点行</span><input data-prop="highlight" maxlength="120" aria-label="重点高亮行号" placeholder="如 2, 4-5" value="'+esc(n.highlight)+'"></label>'+
   '<div class="cmds"><button type="button" data-code-copy="'+esc(n.id)+'">'+ic('Copy')+'复制代码</button>'+(n.sourceUrl?'<a class="cb-inspector-open" href="'+esc(n.sourceUrl)+'" target="_blank" rel="noopener noreferrer">'+ic('ExternalLink')+'<span>查看源码</span></a>':'')+'</div>'+
   '<small>只读展示，不执行代码。可配合旁边数学卡与手写批注对照理解。</small>'
  if(['formula',...BASIC_EDIT_TYPES].includes(n.type))sub+=cmds(cmd('edit','编辑内容','Pencil'))
  if(n.type==='callout')sub+=toneRow(n.tone)+cmds(cmd('toggleCallout',n.collapsed?'固定展开为卡片':'收起为气泡',n.collapsed?'Pin':'Minimize2'))+'<small>气泡状态下鼠标悬浮即可展开预览，点图钉可常驻展开。</small>'
  if(n.type==='frame')sub+='<label class="cb-inline-field"><span>边框样式</span><select data-prop="style" aria-label="边框样式"><option value="dashed"'+(n.style==='dashed'?' selected':'')+'>虚线</option><option value="solid"'+(n.style==='solid'?' selected':'')+'>实线</option></select></label>'
  if(BASIC_COLOR_TYPES.includes(n.type))sub+=swatchRow(n.type,n.color)+cmds('<input data-prop="color" aria-label="颜色" type="color" value="'+n.color+'">')
  if(sub)html+=section('内容',sub)
  html+=section('位置与尺寸','<div class="fields">'+['x','y','w','h'].map(k=>field(k,n[k],k.toUpperCase())).join('')+'</div>')
 }else html+=section('排列',cmds(cmd('alignLeft','左对齐','AlignStartVertical'),cmd('alignTop','顶对齐','AlignStartHorizontal'))+cmds(cmd('group','编组','Group'),cmd('ungroup','解组','Ungroup')))
 html+=section('对象',cmds(cmd('front','置顶','BringToFront'),cmd('back','置底','SendToBack'))+cmds(cmd('copy','复制','Copy'),cmd('duplicate','副本','CopyPlus'),remove))
 return html
}
