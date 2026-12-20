import {lessons,pages,glossary} from './courses/atg/lessons.js'
import {labs} from './courses/atg/labs.js'
import {showWitness} from './atg-witness.js'
import {boardLessons} from './courses/atg/boardlessons.js'
const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const keyAt=i=>'ATG-'+String(i).padStart(2,'0')
const labels={ports:'端口',basis:'基与坐标',dot:'内积',rank:'秩',log:'对数',limit:'渐近',fro:'范数',number:'数域',proof:'箭头',hull:'凸包'}
const action=(a,text,c='')=>'<button data-action="'+a+'" class="'+c+'">'+text+'</button>'
const go=(key,text,c='')=>'<button data-go="'+key+'" class="'+c+'">'+text+'</button>'
const list=items=>'<ol>'+items.map(item=>'<li>'+esc(item)+'</li>').join('')+'</ol>'
const pdf=(page,label)=>'<a href="/courses/atg/paper.pdf#page='+Number(page)+'" target="_blank" rel="noopener">'+esc(label)+'</a>'
const mapLink='<a href="/courses/atg/paper-map.html" target="_blank" rel="noopener">全文结构图 ↗</a>'
const para=t=>'<p>'+esc(t)+'</p>'
const gloss=l=>'<details><summary>先补一下 · '+l.terms.map(t=>labels[t]).join(' / ')+'</summary>'+l.terms.map(t=>'<b>'+labels[t]+'</b>'+para(glossary[t])).join('')+'</details>'
const ref=(l,i)=>'<div class="st-links">'+pdf(pages[i],'原论文 p.'+pages[i]+' ↗')+'<a href="https://github.com/openai/math/blob/d8a83e95f2784780115951f4e26343f0de305676/preprints/Arithmetic-tensor-geometry-December-11-2026/build/main.tex#L'+l.source[0]+'-L'+l.source[1]+'" target="_blank" rel="noopener noreferrer">TeX L'+l.source.join('–')+' ↗</a>'+mapLink+'</div>'
const record=(s,k,label,placeholder='')=>'<label class="st-record">'+label+'<textarea spellcheck="false" rows="3" maxlength="4096" data-answer="'+k+'" placeholder="'+esc(placeholder)+'">'+esc(s[k])+'</textarea></label>'
const teacher=(s,text)=>action('teacher',s.teacher?'收起参考解答':'查看参考解答 · 教师版','st-small')+(s.teacher?'<div class="st-teacher">'+para(text)+'</div>':'')
const section=(text)=>'<h4>'+text+'</h4>'
const boardKey=n=>'ATG-B'+n
const badge=s=>s?.transfer?.trim()?'已迁移作答':s?.initial?.trim()||s?.variants?.length?'已写预测':s?'已打开':''
const chapters=[
 ['01–05','看懂对象','从一次选择读懂张量怎么拼起来。',1,5],
 ['06–09','看懂限制','区分线性变换、误差和渐近边界。',6,9],
 ['10–12','读懂论证','跟踪假设、结论和定理的适用范围。',10,12]
]
const experiments=()=>Object.entries(labs).map(([k,v])=>go('LAB-'+k,'<small>'+k+'</small><span>'+esc(v[0])+'</span>','st-lab-link')).join('')
function chapter(entry){
 const [span,title,intro,first,end]=entry
 let links=''
 for(let j=first;j<=end;j++)links+=go(keyAt(j),'<em>'+keyAt(j).slice(-2)+'</em><span>'+esc(lessons[j].title)+'</span><small data-status="'+keyAt(j)+'"></small>','st-list')
 return '<div class="st-card-note">'+esc(intro)+'</div>'+links
}
function lesson(l,i,s){
 const step=Math.min(s.step||0,3),h=s.hints||0
 let body='<small>ATG '+keyAt(i).slice(-2)+'　/　'+l.short+'　·　建议 '+l.minutes+' 分钟</small><h2>'+l.title+'</h2><div class="st-question">'+l.question+'</div>'+
 '<div class="st-steps">'+['预测','实验','推导','迁移'].map((t,n)=>'<button data-step="'+n+'" aria-pressed="'+(step===n)+'">'+t+'</button>').join('')+'</div>'
 if(i===10)body+=action('witness','量词练习 · 试着找一列','st-small')
 if(step===0)body+=para(l.setup)+gloss(l)
 if(step===1)body+=list(l.steps)+((i===1||i===5)?'<div class="st-callout">中图的表和右图的分组数据来自左图，移动顶点只影响几何。</div>':'')
 if(step<=1)body+=record(s,'initial','先写预测 · '+l.prompt,'写下自己的判断，也可以在白板落笔。')
 if(step===1)body+=record(s,'observed','只改一个条件，哪些读数变了？','变化前 → 变化后')+record(s,'reason','为什么？','试着用一组坐标或一个反例解释。')
 if(step===2)body+=para(l.idea)+l.derivation.map(para).join('')+gloss(l)+record(s,'reason','合上推导，自己解释一次')+record(s,'next','还缺哪个条件？')
 if(step===3)body+=record(s,'transfer',l.transfer,'先在白板试，再写出可检验的结论。')+go('LAB-'+l.lab,'换个情境 · '+labs[l.lab][3],'st-small')
 body+='<div class="st-row">'+action('hint',h<3?'提示 '+(h+1)+' / 3':'重读提示','st-small')+(step<3?'<button class="primary" data-step="'+(step+1)+'">'+['开始实验','对照推导','试试迁移'][step]+' →</button>':i<12?go(keyAt(i+1),'下一课 →','primary'):go('ATG-00','回到总板','primary'))+'</div>'
 if(h)body+='<div class="st-hints">'+list(l.hints.slice(0,h))+'</div>'
 body+='<details><summary>我的记录 · 同白板自动保存</summary>'+action('archive','留存当前预测','st-small')+(s.variants||[]).map(v=>'<blockquote>'+esc(v)+'</blockquote>').join('')+
 ['initial','observed','reason','next','transfer'].map((k,n)=>s[k]?'<p><b>'+['预测','观察','理由','追问','迁移'][n]+'</b>　'+esc(s[k])+'</p>':'').join('')+'<small>已查看 '+h+' 条提示。答题记录不是成绩。</small></details>'
 if(l.prereq.length)body+='<div class="st-prior">需要回看？'+l.prereq.map(p=>go(keyAt(p),lessons[p].short,'st-small')).join('')+'</div>'
 return body+teacher(s,l.answer)+ref(l,i)
}
function lab(tool,s){
 const [title,q,doIt,other,challenge,solution]=labs[tool]
 return '<small>表达工具实验室　/　'+tool+'</small><h2>'+title+'</h2><div class="st-question">'+q+'</div><details><summary>切换工具实验</summary><div class="st-labs">'+experiments()+'</div></details>'+
 (tool==='T9'?action('witness','量词练习 · 有一个还是全都？','st-small'):'')+section('左 · 最小实验')+para(doIt)+action('create','在本板再建一个 '+tool,'st-small')+
 section('右 · '+other)+para(challenge)+record(s,'initial','写下判断与理由')+teacher(s,solution)+
 '<details><summary>怎样在空白板复用？</summary>'+para('点顶部 ＋ 新建白板，在「表达工具」里选择 '+tool+'。拖动标题栏移动；通过端口连接对象。回到课程菜单可继续上一次实验。')+'</details>'
}

function review(l,st){
 const h=st.hints||0
 return '<div class="st-question">'+esc(l.takeaway??l.question)+'</div>'+
  record(st,'initial','用一句话写下你的判断 · '+(l.prompt??l.question))+
  record(st,'transfer',l.transfer??'换一个例子，看看结论还成立吗？')+
  (l.reason?'<details><summary>再解释一步</summary>'+record(st,'reason',l.reason)+'</details>':'')+
  '<div class="st-row">'+action('hint',h<3?'提示 '+(h+1)+' / 3':'重读提示','st-small')+action('archive','保留这份判断','st-small')+'</div>'+
  (h?'<div class="st-hints">'+list((l.hints??[]).slice(0,h))+'</div>':'')+
  (st.variants?.length?'<details><summary>本板保存的判断</summary>'+st.variants.map(v=>'<blockquote>'+esc(v)+'</blockquote>').join('')+'</details>':'')+
  teacher(st,l.answer??'请比较各条件改变以前和以后的计算。')+
  '<details><summary>对应的原题与论文位置</summary>'+l.sections.map(s=>'<h4>'+esc(s.title)+'</h4>'+para(s.spoken)+para(s.guide)+ref(lessons[s.lesson],s.lesson)+go(s.anchor??keyAt(s.lesson),'打开旧版第 '+s.lesson+' 课 ↗','st-small')).join('')+'</details>'
}
export function mountCourses(ctx){
 const $=id=>document.getElementById(id),board=$('board'),root=document.createElement('section')
 root.id='atg-world';root.setAttribute('aria-label','画布上的学习空间');root.hidden=true
 $('world').append(root)
 let prior,stamp='',active,writing=false,states=new Map(),cards=new Map(),rail=null,bar=null,drag=null
 const scene=()=>ctx.scene()
 const native=()=>scene().study?.presentation==='native-v2'
 function placeNotes(which){
  const id=which==='teacher'?'teach-answer':which==='hint'?'teach-hints':which==='review'?'teach-prompt':which
  const box=bounds(scene().nodes.filter(n=>n.id===id&&!n.hidden))
  if(!box){ctx.toast('这张可编辑课签已移除，白板计算未受影响。');return}
  return ctx.focusBounds(box,1.1)
 }
 function notebookRecords(st) {
  const fields=[['initial','预测'],['observed','观察'],['reason','理由'],['next','追问'],['transfer','变式']]
  return '<h2>我的研习记录</h2>'+fields.map(([k,t])=>record(st,k,t)).join('')+
    action('archive','保留这份预测','st-small')+action('hint','定位提示','st-small')+action('teacher','定位教师参考','st-small')+
    (st.variants?.length?'<details><summary>已保存的预测</summary>'+st.variants.map(v=>'<blockquote>'+esc(v)+'</blockquote>').join('')+'</details>':'')+
    '<p>这些记录只属于这张白板。移除解释或参考课签不会改动计算或记录。</p>'
 }
 const updateXY=(el,x,y)=>{el.style.left=x+'px';el.style.top=y+'px'}
 const rect=el=>({x:parseFloat(el.style.left),y:parseFloat(el.style.top),w:el.offsetWidth,h:el.offsetHeight})
 const place=(state,id,x,y,w,title,kicker,body,domId,parent)=>{
  const el=document.createElement('article'),pos=state.cardPositions?.[id]||{x,y}
  el.dataset.studyCard=id
  if(domId)el.id=domId
  el.className='st-card';el.style.width=w+'px';el.setAttribute('aria-label',title)
  el.innerHTML='<header tabindex="0" data-course-grip title="拖动移动学习卡；方向键微调"><span>'+esc(kicker)+'</span><b>'+esc(title)+'</b><span class="st-grip" aria-hidden="true">⠿</span></header>'+body
  cards.set(id,{el,x,y})
  updateXY(el,pos.x,pos.y);parent.append(el);return el
 }
 function defaultY(id,y){
  const card=cards.get(id)
  card.y=y
  const p=scene().study.cardPositions?.[id]||card
  updateXY(card.el,p.x,p.y)
 }
 function bounds(selected){
  const v=selected.filter(Boolean)
  if(!v.length)return null
  const x=Math.min(...v.map(n=>n.x)),y=Math.min(...v.map(n=>n.y))
  return {x,y,w:Math.max(...v.map(n=>n.x+n.w))-x,h:Math.max(...v.map(n=>n.y+n.h))-y}
 }
 function isMain(){return Object.hasOwn(boardLessons,active)}
 function zone(i){
  const listing=boardLessons[active]
  if(!listing)return []
  const s=listing.sections[i-1],num=Number(active.slice(-1))
  if(!s)return []
  const a='b'+num+'s'+i+'-',b='s'+String(s.lesson).padStart(2,'0')+'-'
  return scene().nodes.filter(n=>!n.hidden&&(n.id.startsWith(a)||n.id.startsWith(b)||s.nodes?.includes(n.id)))
 }
 function area(kind){
  if(!active)return null
  const visible=scene().nodes.filter(n=>!n.hidden)
  const box=id=>cards.has(id)?rect(cards.get(id).el):null
  if(kind==='guide')return box('guide')
  if(isMain()){
   const part=Number(kind?.split('-').at(-1))
   if(kind==='initial'||Number.isInteger(part)&&part>=1&&part<=3){
    const i=kind==='initial'?1:part
    const section=bounds([...zone(i),box(i===1?'nav':'section-'+i)])??bounds([...visible,box('nav')])
    return section?{...section,padY:84,alignX:'start'}:null
   }
   return bounds([...visible,...[box('nav'),box('section-2'),box('section-3')]])
  }
  if(kind==='courses'||((!kind||kind==='initial')&&active==='ATG-00'))return bounds(['welcome','chapter-1','chapter-2','chapter-3','labs'].map(box))
  const relevant=native()&&kind!=='all'?visible.filter(n=>!n.id.startsWith('teach-')):visible
  return bounds([...relevant,box('nav')])
 }
 function show(kind,max=1){
  const b=area(kind);if(b)return ctx.focusBounds(b,max)
 }
 function statuses(){
  if(active!=='ATG-00')return
  const entries=Array.from({length:12},(_,i)=>states.get(keyAt(i+1)))
  const p=root.querySelector('.st-progress'),resume=root.querySelector('[data-resume]')
  if(!p||!resume)return
  p.textContent='已打开 '+entries.filter(Boolean).length+' / 12　·　已写预测 '+entries.filter(v=>v?.initial?.trim()||v?.variants?.length).length+'　·　迁移作答 '+entries.filter(v=>v?.transfer?.trim()).length
  for(const el of root.querySelectorAll('[data-status]'))el.textContent=badge(states.get(el.dataset.status))
  const recent=[...states.values()].find(v=>/^ATG-(?:0[1-9]|1[0-2])$/.test(v.key))
  resume.hidden=!recent
  if(recent){resume.dataset.go=recent.key;resume.textContent='继续 '+recent.key.slice(-2)+' · '+lessons[Number(recent.key.slice(4))].short+' →'}
 }
 function mainTemplate(st,group,l){
  const i=Number(st.key.slice(-1)),narrow=1140
  const boxes=l.sections.map((_,j)=>bounds(zone(j+1)))
  let maxEdge=0
  l.sections.forEach((s,j)=>{
   const k=j+1,b=boxes[j]??{x:j*1387,y:-150,w:1297,h:660}
   maxEdge=Math.max(maxEdge,b.x+b.w)
   const prefix=(k===1?'板书 '+i+' / 4　·　':'')+'第 '+k+' 段 / '+l.sections.length
   const jump=l.sections.map((part,z)=>'<button class="st-step-jump" data-part="'+(z+1)+'" aria-current="'+(z===j?'step':'false')+'">'+(z+1)+' · '+esc(part.title)+'</button>').join('')
   const previous=k>1?'<button class="st-small" data-part="'+j+'">← 上一段</button>':''
   const next=k<l.sections.length?'<button class="primary" data-part="'+(k+1)+'">下一段 →</button>':action('review','收笔与自检 →','primary')
   const moreNext=k===l.sections.length&&i<4?go(boardKey(i+1),'下一张板书 ↗','st-small'):
    i===4&&k===1?action('witness','量词练习 ↗','st-small'):''
   const geometry=zone(k).some(n=>n.tool==='T4'&&n.config.mode==='measure')
   const contents='<div class="st-world-nav st-chalk-nav">'+jump+
     (native()?'<button class="st-small" data-action="native-note" data-note="teach-guide-'+k+'">本段推导 ↗</button>':'')+
     '<span class="st-nav-rest"></span>'+
     (k===1?'<small class="st-motion-note">拖白板空处 · 滚轮缩放</small>':'')+previous+next+moreNext+
     (geometry?'<button data-action="line" data-section="'+k+'" class="st-small">压成线段</button><button data-action="triangle" data-section="'+k+'" class="st-small">还原三角形</button>':'')+'</div>'
   const cardId=k===1?'nav':'section-'+k
   const p=place(st,cardId,b.x,b.y-84,Math.max(Math.min(b.w,1480),narrow),k===1?l.title:s.title,prefix,contents,k===1?'atg-nav':null,group)
   defaultY(cardId,b.y-15-p.offsetHeight)
   if(k===1)bar=p
  })
  const last=boxes.at(-1)
  rail=place(st,'guide',(last?.x??maxEdge)+Math.max(0,((last?.w??0)-450)/(native()?1:2)),(last?last.y+last.h:610)+500,450,'收笔与自检','板书 '+i+' / 4',
   '<div class="st-guide-links"><button class="st-small" data-part="'+l.sections.length+'">← 回到末段</button>'+
   go('LAB-'+l.lab,'相关工具 ↗','st-small')+action('source','论文导读','st-small')+
   (i<4?go(boardKey(i+1),'下一张板书 ↗','st-small'):'')+'</div><div class="st-notebook"><div class="st-page"></div></div>','atg-study',group)
 }
 function template(st){
  const key=st.key,i=Number(key.slice(4)),l=lessons[i]
  const group=document.createElement('div')
  if(i===0)group.id='atg-study'
  root.append(group)
  if(isMain())return mainTemplate(st,group,boardLessons[st.key])
  const home=go('ATG-00',i===0?'↑ 课程目录':'← 课程总览','st-small')
  if(i===0){
   const title='<div class="st-page st-intro"><div><h2>算术张量几何</h2><p>从同一个档位出发，读到几何成本、误差限制和证明。</p><div class="st-progress" role="status"></div></div>'+
    '<div class="st-start">'+go(keyAt(1),'开始第 01 课 →','primary')+'<button class="st-small" data-resume hidden></button>'+
    action('experiment','↓ 看总板实验','st-small')+action('source','论文导读','st-small')+'</div></div>'
   place(st,'welcome',0,-620,1320,'学习总板','课程地图',title,'atg-nav',group)
   chapters.forEach((c,n)=>place(st,'chapter-'+(n+1),n*448,-460,424,c[1],c[0],'<div class="st-page st-chapter">'+chapter(c)+'</div>',null,group))
   place(st,'labs',0,-198,1320,'表达工具实验室','九个独立工具','<div class="st-labs st-labs-wide">'+experiments()+'</div>',null,group)
   const contents='<div class="st-world-nav">'+home+action('line','压成线段','st-small')+action('triangle','还原等边三角形','st-small')+action('source','论文导读','st-small')+
    (native()?'':'<span>左侧索引同时供数给表与几何。先点 w 拆开共享，再比较读数和成本。</span>')+'</div>'
   const tail=native()?'<div class="st-guide-links">'+action('native-note','定位可编辑的总板说明','st-small')+'</div>':'<details class="st-experiment-notes"><summary>从实验回到论文</summary><div class="st-notebook">'+para(l.setup)+list(l.steps)+para(l.idea)+l.derivation.map(para).join('')+gloss(l)+
    para('端口连线传递真实数据。T9 的逻辑箭头表示证明依赖，阅读箭头只建议顺序。黄色留白用来写自己的猜想。')+ref(l,0)+'</div></details>'
   bar=place(st,'nav',0,-96,1320,'总板实验','对照实验',contents+tail,'atg-experiment',group)
   const navY=-18-bar.offsetHeight, labsY=navY-16-cards.get('labs').el.offsetHeight
   const chapterY=labsY-15-Math.max(...[1,2,3].map(n=>cards.get('chapter-'+n).el.offsetHeight))
   defaultY('nav',navY);defaultY('labs',labsY)
   for(const n of [1,2,3])defaultY('chapter-'+n,chapterY)
   defaultY('welcome',chapterY-15-cards.get('welcome').el.offsetHeight)
   return
  }
  const isLesson=!!l,parts=(i>0?go(keyAt(i-1),'← 上一课','st-small'):'')+(i>0&&i<12?go(keyAt(i+1),'下一课 →','st-small'):'')
  const phases=isLesson&&!native()?'<div class="st-world-phases">'+['预测','实验','推导','迁移'].map((label,j)=>'<button data-action="guide-step" data-phase="'+j+'">'+label+'</button>').join('')+'</div>':''
  const op=[1,5].includes(i)?action('line','压成线段','st-small')+action('triangle','还原三角形','st-small'):''
  const width=[1,3,4,5,6,10,11].includes(i)?1297:972
  const tools=isLesson?go('LAB-'+l.lab,'相关实验室 ↗','st-small'):''
  const contents='<div class="st-world-nav">'+home+action('toggle',native()?'查看记录 ↗':isLesson?'展开完整课签 ↗':'打开实验说明 ↗','primary')+phases+op+tools+parts+'</div>'
  bar=place(st,'nav',0,-84,width,isLesson?l.short:'实验室','学习航标',contents,'atg-nav',group)
  defaultY('nav',-12-bar.offsetHeight)
  // Below the experiment, never ghosting a second sidebar in the initial frame.
  // The explicit compass controls jump the camera without changing board data.
  rail=place(st,'guide',native()?1340:Math.round((width-430)/2),824,430,isLesson?'阅读与作答':'操作与观察',isLesson?key:'实验室',
   '<div class="st-guide-links">'+action('experiment','← 回到实验','st-small')+(native()&&isLesson?action('native-note','定位课文 ↗','st-small'):native()?'<button data-action="native-note" data-note="teach-experiment" class="st-small">定位实验说明 ↗</button>':'')+go('ATG-00','课程总览','st-small')+action('source','论文导读','st-small')+'</div><div class="st-notebook"><div class="st-page"></div></div>','atg-study',group)
 }
 function layout(doc){
  active=doc.study?.key;stamp='';root.replaceChildren();cards=new Map();rail=bar=null;root.hidden=!active
  board.toggleAttribute('data-chalk-board',isMain())
  if(!active){
   if(prior){$('left').hidden=prior.left;$('right').hidden=prior.right;prior=null}
   return
  }
  prior??={left:$('left').hidden,right:$('right').hidden}
  $('left').hidden=$('right').hidden=true
  const current=active
  template(doc.study);paint()
  if(current==='ATG-00')ctx.progress().then(items=>{
   if(scene().study?.key!==current)return
   states=new Map(items.map(v=>[v.key,v]));statuses()
  }).catch(()=>ctx.toast('未读到课程记录，当前白板仍可使用。',true))
 }
 function paint(){
  const st=scene().study
  if(!st||!active)return
  for(const [k,v] of cards){
   const {x,y}=st.cardPositions?.[k]||v
   if(v.el!==drag?.el)updateXY(v.el,x,y)
  }
  if(!rail)return statuses()
  const key=st.key,i=Number(key.slice(4)),l=lessons[i],tool=key.slice(4)
  const {cardPositions:unused,...study}=st,signature=JSON.stringify(study)
  if(signature===stamp)return
  stamp=signature
  if(writing)return
  const notebook=rail.querySelector('.st-notebook'),top=notebook.scrollTop
  notebook.firstElementChild.innerHTML=native()?notebookRecords(st):isMain()?review(boardLessons[key],st):l?lesson(l,i,st):lab(tool,st)
  for(const b of bar.querySelectorAll('[data-phase]'))b.setAttribute('aria-pressed',String(+b.dataset.phase===(st.step||0)))
  notebook.scrollTop=top
 }
 function edit(fn){ctx.update(doc=>fn(doc.study,doc))}
 function savePosition(el,x,y){
  const clamp=v=>Math.max(-1e6,Math.min(1e6,Math.round(v)))
  edit(st=>(st.cardPositions??={})[el.dataset.studyCard]={x:clamp(x),y:clamp(y)})
 }
 root.addEventListener('keydown',e=>{
  if(e.target.matches('[data-course-grip]')&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
   e.preventDefault();e.stopPropagation()
   const el=e.target.parentElement,p=rect(el),d=e.shiftKey?36:6
   savePosition(el,p.x+(e.key==='ArrowRight'?d:e.key==='ArrowLeft'?-d:0),p.y+(e.key==='ArrowDown'?d:e.key==='ArrowUp'?-d:0))
  }else if(e.target.closest('input,textarea,select')||e.key===' '&&!e.target.matches('[data-course-grip]')||['Enter','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))e.stopPropagation()
 })
 root.addEventListener('pointerdown',e=>{
  if(e.button!==0||ctx.panHeld()||board.dataset.tool!=='select')return
  const el=e.target.closest('[data-study-card]')
  if(!el)return
  e.stopPropagation()
  const handle=e.target.closest('[data-course-grip]')
  if(!handle)return
  e.preventDefault();handle.focus({preventScroll:true})
  const start=rect(el),zoom=scene().viewport.zoom
  const initial=[e.clientX,e.clientY]
  el.setPointerCapture(e.pointerId);el.classList.add('st-dragging')
  drag={el,pointer:e.pointerId}
  const move=v=>{
   if(v.pointerId!==e.pointerId)return
   v.stopPropagation()
   updateXY(el,start.x+(v.clientX-initial[0])/zoom,start.y+(v.clientY-initial[1])/zoom)
  }
  const done=v=>{
   if(v.pointerId!==e.pointerId)return
   v.stopPropagation()
   if(v.type==='pointerup')move(v)
   const pos=rect(el)
   el.classList.remove('st-dragging');el.onpointermove=el.onpointerup=el.onpointercancel=el.onlostpointercapture=null
   drag=null
   if(v.type==='pointerup'&&(Math.abs(pos.x-start.x)>2||Math.abs(pos.y-start.y)>2))savePosition(el,pos.x,pos.y)
   else updateXY(el,start.x,start.y)
  }
  el.onpointermove=move;el.onpointerup=el.onpointercancel=el.onlostpointercapture=done
 })
 root.addEventListener('dblclick',e=>{if(e.target.closest('[data-study-card]'))e.stopPropagation()})
 root.addEventListener('wheel',e=>{
  const scroll=e.target.closest('.st-notebook,textarea')
  if(scroll&&scroll.scrollHeight>scroll.clientHeight&&!e.ctrlKey&&!e.metaKey)e.stopPropagation()
 },{passive:true})
 root.addEventListener('input',e=>{
  if(!e.target.dataset.answer)return
  writing=true
  try{edit(st=>st[e.target.dataset.answer]=e.target.value)}finally{writing=false}
 })
 function onClick(e){
  const b=e.target.closest('button');if(!b)return
  e.stopPropagation()
  if(board.classList.contains('dragging')||board.dataset.tool!=='select')return
  const {go:key,action:a,step}=b.dataset
  if(key)return ctx.openCourse(key)
  const notebook=rail?.querySelector('.st-notebook')
  if(step!=null||a==='guide-step'){
   edit(st=>st.step=Number(step??b.dataset.phase))
   if(notebook)notebook.scrollTop=0
   if(a==='guide-step')show('guide',1.1)
   return
  }
  if(b.dataset.part)return show('part-'+b.dataset.part)
  if(a==='review'||a==='toggle')return show('guide',1.1)
  if(a==='native-note')return placeNotes(b.dataset.note||'teach-setup')
  if(native()&&a==='teacher')return placeNotes('teacher')
  if(native()&&a==='hint'){edit(st=>st.hints=Math.min(3,(st.hints||0)+1));return placeNotes('hint')}
  if(a==='experiment')return show('experiment')
  if(a==='hint'){edit(st=>st.hints=Math.min(3,(st.hints||0)+1));scrollToElement(notebook,'.st-hints');return}
  if(a==='teacher'){edit(st=>st.teacher=!st.teacher);scrollToElement(notebook,'.st-teacher');return}
  if(a==='archive'){
   const st=scene().study
   if(!st.initial?.trim()||(st.variants?.length||0)>=20)return ctx.toast('请先写下预测，最多保留 20 份。')
   edit(d=>(d.variants??=[]).push(d.initial));ctx.toast('已保留一份预测。');return
  }
  if(a==='create')return ctx.create(active.slice(4))
  if(a==='source')return paper(b)
  if(a==='witness')return showWitness(ctx)
  if(a==='line'||a==='triangle'){
   const source=(b.dataset.section?zone(+b.dataset.section):scene().nodes).find(n=>n.tool==='T4'&&!n.locked&&n.config.mode==='measure')??
     scene().nodes.find(n=>n.id==='plot'&&n.tool==='T4'&&!n.locked)
   const pts=source?.config?.points
   if(!pts||pts.length!==3||!['x','w','y'].every(id=>pts.some(p=>p.id===id&&!p.locked)))return ctx.toast('需要三个未锁定的 x、w、y 顶点。')
   edit((st,doc)=>{for(const p of doc.nodes.find(n=>n.id===source.id).config.points){p.x=({x:0,w:1,y:.5})[p.id];p.y=p.id==='y'&&a==='triangle'?Math.sqrt(3)/2:0}});return
  }
 }
 function scrollToElement(notebook,selector){
  const el=notebook?.querySelector(selector)
  if(el)notebook.scrollTop+= (el.getBoundingClientRect().top-notebook.getBoundingClientRect().top)/scene().viewport.zoom-6
 }
 async function paper(b){
  const anchor=b.closest('.st-card')
  let existing=anchor.querySelector('.st-source-panel')
  if(existing){existing.remove();return}
  // A disclosure inside the world card. The absolute section opens next
  // to it, never against the application viewport.
  const panel=document.createElement('section');panel.className='st-source-panel'
  panel.setAttribute('aria-label','论文导读')
  const close=action('close-source','收起 ×','st-small')
  panel.innerHTML='<header><b>论文导读</b>'+close+'</header><div class="st-notebook">正在读取本地导读…</div>'
  anchor.append(panel);panel.querySelector('[data-action=close-source]').onclick=()=>panel.remove()
  const body=panel.lastElementChild
  try{
   const response=await fetch('/courses/atg/paper-notes.json')
   if(!response.ok)throw Error('缺少导读')
   const v=await response.json()
   body.innerHTML='<div class="st-links">'+mapLink+v.pages.map(p=>pdf(p.page,p.label+' · p.'+p.page)).join('')+'</div><details><summary>阅读完整导读</summary><div class="st-paper-notes">'+esc(v.text)+'</div></details>'
  }catch{body.textContent='没有读到导读，请检查本地课程文件。'}
 }
 root.addEventListener('click',e=>{try{Promise.resolve(onClick(e)).catch(err=>ctx.toast(err.message,true))}catch(err){ctx.toast(err.message,true)}})
 return {layout,paint,area,show,index:()=>Object.entries(boardLessons).map(([k,v])=>[k,v.title]),quantifier:()=>showWitness(ctx)}
}

