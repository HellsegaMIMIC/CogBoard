// MathBoard: the diagram is a view of a normal node, never a second source of truth.
// Every committed change goes through the host's validation and undo transaction.
// Only hover, open details, and draft forms live in the DOM.
import { defaultMath, evaluateMath } from './atg-math.js'
import { proofDefaults, computeProof } from './atg-proof.js'

const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt=(v,d=5)=>v==null?'—':typeof v==='number'?(Number.isFinite(v)?String(+v.toPrecision(d)):'未定'):String(v)
const f=(v,d)=>h(fmt(v,d))
const txt=s=>'<span class="au-note">'+h(s)+'</span>'
const row=(...a)=>'<div class="au-row">'+a.join('')+'</div>'
const band=(a,cls='')=>'<div class="au-band '+cls+'">'+a+'</div>'
const key=(k,i)=>' data-key="'+h(k)+'"'+(i!=null?' data-i="'+i+'"':'')
const idx=i=>' data-i="'+i+'"'
const btn=(act,label,attrs='',cls='')=>'<button type="button" data-atg="'+act+'" class="'+cls+'" '+attrs+'>'+h(label)+'</button>'
const toggle=(act,label,pressed,attrs='')=>btn(act,label,attrs+' aria-pressed="'+!!pressed+'"',pressed?'au-active':'')
const disabled=x=>x?' disabled':''
const fld=(act,label,value,attrs='',type='text',width=58)=>'<label class="au-field">'+h(label)+'<input aria-label="'+h(label)+'" type="'+type+'" data-atg="'+act+'" value="'+h(value)+'" style="width:'+width+'px" '+attrs+'></label>'
const num=(act,label,value,min=1,attrs='',width)=>fld(act,label,value,' min="'+min+'" step="1" '+attrs,'number',width)
const opt=(v,label,active)=>'<option value="'+h(v)+'"'+(active?' selected':'')+'>'+h(label)+'</option>'
const pick=(act,label,opts,value,attrs='')=>'<label class="au-field">'+h(label)+'<select data-atg="'+act+'" aria-label="'+h(label)+'" '+attrs+'>'+opts.map(x=>Array.isArray(x)?opt(x[0],x[1],x[0]===value):opt(x,x,x===value)).join('')+'</select></label>'
const more=(label,html,id=label)=>'<details data-detail="'+h(id)+'"><summary data-atg-control>'+h(label)+'</summary>'+html+'</details>'
const tab=(heads,rows,cls='')=>'<div class="au-over" data-atg-control><table class="'+cls+'"><thead><tr>'+heads.map(c=>'<th scope="col">'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((v,i)=>i?'<td>'+v+'</td>':'<th scope="row">'+v+'</th>').join('')+'</tr>').join('')+'</tbody></table></div>'
const item=(title,v)=>'<span class="au-metric"><small>'+h(title)+'</small><b>'+h(v)+'</b></span>'
const meters=(...items)=>'<div class="au-meters">'+items.map(([a,b])=>item(a,b)).join('')+'</div>'
const tname=(a)=>a.map(x=>h(x)).join(' · ')||'∅'
const shape=a=>a?.length?a.join(' × '):'标量'
const dims=shape=>shape.reduce((a,b)=>a*b,1)
const at=(v,index)=>index.reduce((p,i)=>p[i],v)
const coords=(i,s)=>s.map((_,j)=>Math.floor(i/dims(s.slice(j+1)))%s[j])
const flat=(index,s)=>index.reduce((n,x,i)=>n*s[i]+x,0)
const tuple=a=>a.some(x=>x>9)||!a.length?'('+a.join(',')+')':a.join('')
const selectable=(act,label,index,focus,attrs='',cls='')=>toggle(act,label,String(index)===String(focus),'data-index="'+h(index)+'" '+attrs)
const from=(n,ctx,p)=>ctx.scene.edges.find(e=>e.kind==='data'&&e.to===n.id+'.'+p)?.from
const src=(n,ctx,p)=>from(n,ctx,p)?.split('.')[0]
const srcBtn=(n,ctx,p)=>{const id=src(n,ctx,p);return id?btn('goto','↖ '+p+' · '+(ctx.scene.nodes.find(a=>a.id===id)?.name||id),key(id)+' title="'+h(from(n,ctx,p))+'"','au-link'):''}
const realConfig=n=>({...(['T1','T2','T3','T4','T5'].includes(n.tool)?defaultMath(n.tool):proofDefaults(n.tool)),...n.config})
const unique=(used,prefix='p')=>{let i=1;while(used.includes(prefix+i))i++;return prefix+i}
const stringList=v=>v.trim()?v.split(/[，,\s]+/u).filter(Boolean):[]
const readNum=s=>{if(!String(s).trim()||!Number.isFinite(Number(s))) throw Error('请填入有限数值');return Number(s)}
const readJson=(value,title)=>{try{return JSON.parse(value)}catch{throw Error('请检查 '+title+' 的格式，使用英文引号、逗号与方括号。')}}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const swatch=i=>'var(--au-'+(i%5)+')'
const dataEditor=(n,ctx,k,v,label,example='')=>srcBtn(n,ctx,k)||more(label,
  txt(example)+'<textarea data-draft="'+k+'" aria-label="'+h(label)+'" spellcheck="false">'+h(JSON.stringify(v))+'</textarea>'+btn('applyValue','应用修改',key(k),'au-primary'),'edit-'+k)
function nodeSources(n,ctx){
 return ctx.scene.edges.filter(e=>e.kind==='data'&&e.to.startsWith(n.id+'.')).map(e=>srcBtn(n,ctx,e.to.split('.')[1])).join('')
}
function explainShared(t,focus){
 const byId=new Map(t.axes.map((v,i)=>[v,i])),pieces=[]
 for(const group of t.shared??[]){
  if(!Array.isArray(group.ports))continue
  const a=group.ports.map(p=>byId.get(p))
  if(a.some(i=>i==null))continue
  const clauses=a.map(i=>t.axes[i]+'='+focus[i])
  if(new Set(a.map(i=>focus[i])).size>1)return '冲突：'+clauses.join('，')+'，同一选择不能同时取不同值。'
  pieces.push(clauses.join('，'))
 }
 return pieces.length?'每组内部相等：'+pieces.join('；各自独立：'):''
}
// A no-JSON route from an empty board to a rectangular measurements tensor.
function numericEditor(t){
 const values=t.values&&t.values.length<=1024?t.values.join(', '):''
 return more('用表格数据新建或替换',
   row(fld('arrayNames','轴名',t.axes.join(', '),'','text',136),fld('arraySize','长度',t.shape.join(', '),'','text',100))+
   txt('每个轴填一个名字和长度，最后一轴变化最快。可从表格粘贴数值，用空格、制表符、逗号或换行分隔。')+
   '<textarea data-numeric aria-label="按原轴序输入数值" placeholder="例如 2 × 3 表：1 2 3 换行 4 5 6" spellcheck="false">'+h(values)+'</textarea>'+
   row(btn('applyArray','替换为新张量','','au-primary'),txt('会重置原基序、方向和切片，可撤销。')))
}
function tensorLayers(r,angle){
 const t=r.tensor,axes=r.order.map(a=>t.axes.indexOf(a)).filter(i=>r.rows.includes(t.axes[i])||r.cols.includes(t.axes[i]))
 if(axes.length>3)return txt('层图最多显示三个自由轴；请固定其它轴。')
 const lookup=t.values?null:new Map(t.sparse.map(({index,value})=>[flat(index,t.shape),value]))
 const read=index=>t.values?.[flat(index,t.shape)]??lookup?.get(flat(index,t.shape))??0
 const windows=axes.map(i=>{const size=t.shape[i],from=Math.max(0,Math.min(r.focus[i]-2,size-5));return Array.from({length:Math.min(size,5)},(_,u)=>u+from)})
 const a=angle*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a)
 const proj=p=>{const [x,y,z]=p.concat([0,0,0]);return [180+28*(cos*x-sin*z),68-16*y+9*(sin*x+cos*z),x*sin+z*cos]}
 const v=windows.map(w=>(w.length-1)/2),pts=[]
 function build(pick=[]){
  if(pick.length<axes.length){windows[pick.length].forEach((_,j)=>build([...pick,j]));return}
  const index=[...r.focus];axes.forEach((i,j)=>index[i]=windows[j][pick[j]])
  const [x,y,z]=proj(pick.map((k,j)=>k-v[j])),value=read(index),on=same(index,r.focus)
  pts.push({x,y,z,index,value,on})
 }
 build()
 const point=p=>'<g role="button" tabindex="0" data-atg="tensorCell" data-index="'+p.index+'" aria-label="'+h('原坐标 ('+p.index+') = '+p.value)+'" aria-pressed="'+p.on+'"><title>'+h('('+p.index+') = '+p.value)+'</title><circle cx="'+p.x+'" cy="'+p.y+'" r="'+(p.on?7:p.value!==0?5:3)+'" fill="'+(p.on?'#2b60d6':p.value!==0?'#008979':'#c5d2e3')+'" stroke="'+(p.on?'#1246a9':'white')+'" stroke-width="1.2"/></g>'
 let plane=''
 if(axes.length>=2){
  const z=axes.length===3?windows[2].indexOf(r.focus[axes[2]])-v[2]:0
  const [u,w]=v.map(x=>x+.35), corners=[[-u,-w,z],[u,-w,z],[u,w,z],[-u,w,z]].map(p=>proj(p).slice(0,2))
  plane='<polygon points="'+corners.map(p=>p.join(',')).join(' ')+'" fill="#8ec7f4" fill-opacity=".24" stroke="#467db4" stroke-width="1.3"/>'
 }
 return '<svg viewBox="0 0 360 136" class="au-layers" aria-label="三轴分层投影，与表格共用原坐标">'+plane+
   pts.filter(p=>!p.on).sort((a,b)=>a.z-b.z).map(point).join('')+pts.filter(p=>p.on).map(point).join('')+'</svg>'+
   txt(axes.map((i,j)=>t.axes[i]+' '+windows[j][0]+'–'+windows[j].at(-1)).join(' · ')||(r.focus.length?'全部固定':'标量'))
}
function tensorCard(n,c,r,ctx){
 const t=r.tensor,order=r.order,source=srcBtn(n,ctx,'tensor'),fixed=c.fixed||{}
 const axes=order.map((x,i)=>{
  const j=t.axes.indexOf(x),s=Object.hasOwn(fixed,x),length=t.shape[j]
  return '<div class="au-axis">'+toggle('pin',x+' · '+length,s,idx(j)+' data-drag-axis="'+i+'" title="点按固定或释放，拖动换序"')+
    (s?num('sliceLayer','层',fixed[x],0,idx(j)+' max="'+(length-1)+'"',48):toggle('axisRow',r.rows.includes(x)?'行':'列',r.rows.includes(x),idx(j)+' title="在行/列之间切换"'))+'</div>'
 }).join('')
 const rank=fmt(r.rank),w=r.window||r.matrix||[],labels=r.colLabels||[]
 const table=tab([tname(r.rows)+' ╲ '+tname(r.cols),...labels.slice(0,64).map(h)],w.slice(0,48).map((line,i)=>[h(r.rowLabels[i]),...line.slice(0,64).map((v,j)=>{
  const index=r.indices[i][j],attrs='data-index="'+index+'" title="原坐标 ('+index+') = '+h(v)+'" aria-pressed="'+same(index,r.focus)+'"'
  return btn('tensorCell',fmt(v,6),attrs,v===0?'':'au-nz')
 })]),'au-matrix')
 const basis=r.focus.map((v,i)=>t.axes[i]+'='+(t.basis?.[i]?.[v]!=null?v+'·'+t.basis[i][v]:v))
 const edit=source||row(fld('cellEdit','新值',r.value,'', 'text',100),txt('直接编辑此源格'))
 const reason=explainShared(t,r.focus)
 return row(axes,btn('rotate','轮换轴','title="首轴移到末尾"'))+
   row(txt('从 0 起 · 点轴切片，拖动换序'),txt('非零 '+r.nonzero+' / '+r.count),Object.keys(fixed).length?txt('该层 '+r.sliceNonzero+' / '+r.sliceCount):'')+
   row(toggle('tensorView','表格',c.view!=='layers',key('table')),toggle('tensorView','层图',c.view==='layers',key('layers')))+
   (c.view==='layers'?'<div data-layer-view data-atg-control>'+tensorLayers(r,32)+'</div>'+row(fld('tensorAngle','旋转',32,' min="0" max="360" step="2"','range',120)):table)+band('<b>('+h(basis.join(', '))+') = '+f(r.value,8)+'</b>'+(reason?'<br>'+h(reason):''))+
   row(c.measureRank===false?'':'<b>该展开的矩阵秩 '+rank+'</b>',btn('candidate','另建独立候选'),source)+
   (r.note?txt(r.note):'')+
   more('定位、改值与秩的算法',row(fld('index','源坐标',r.focus.join(','),'','text',124),txt('原序 '+t.axes.join(',')))+
    edit+row(toggle('measureRank','计算展开秩',c.measureRank!==false),c.measureRank===false?'':txt(r.algorithm+' · 阈值 '+fmt(r.threshold,6)))+
    row(btn('clearSlices','清除切片'),btn('resetOrder','原始轴序')))+
   (!source?numericEditor(t)+dataEditor(n,ctx,'tensor',c.tensor,'输入张量 · 轴序、基序与值','axes 对应 shape；values 最后一轴最快，或用 sparse:[{index:[…],value:…}]。'):'')
}
function constraintCard(n,c,r,ctx){
 const ports=c.ports,g=r.groups,groupNo=p=>g.findIndex(x=>x.id===p.group)
 const ids=ports.map(p=>p.id),dim=r.tensor.shape
 const symbols=ports.map((p,i)=>{
  const z=groupNo(p),single=g[z]?.ports.length===1
  return '<div class="au-lead" style="--wire:'+swatch(z)+'">'+
    '<span>'+h(g[z]?.id)+' · '+dim[i]+'档</span>'+
    btn('unbind',p.name??p.id,' data-drag-port="'+i+'" '+idx(i)+' title="'+h(p.id)+' · '+(single?'独立，拖到另一端合并':'单击解除此端与同组端的等式，拖动可重新绑定')+'"')+
    '<small>'+h(single?'独立':('共用 '+g[z]?.ports.map(id=>ports[ids.indexOf(id)]?.name).join(' = ')))+'</small></div>'
 }).join('')
 const fields=srcBtn(n,ctx,'d')||num('domain','档数',new Set(dim).size===1?dim[0]:'',1,'title="同时改变所有端的档数"')
 const sparse=r.tensor.sparse?new Set(r.tensor.sparse.map(s=>flat(s.index,dim))):null
 const values=Array.from({length:Math.min(r.count,64)},(_,i)=>{const a=coords(i,dim),v=sparse?sparse.has(i):r.tensor.values[i]

  return btn('tuple',tuple(a),'data-index="'+a+'" aria-pressed="'+same(a,r.focus)+'" title="'+h('读数 '+tuple(a)+' · '+(v?'允许':'禁止'))+'"',v?'au-nz':'')}).join('')
 return row(fields,btn('shareAll','全共享'),btn('unbindAll','全独立'),'<b class="au-push">允许 '+r.nonzero+' / '+r.count+'</b>')+
  '<div class="au-rack">'+symbols+'</div>'+
  row('<b>'+h(r.equations)+'</b>',txt('点端口解绑 · 拖到另一端重绑'))+
  row('<span class="au-allowed">允许 '+h(r.tuples.slice(0,8).map(tuple).join('  '))+(r.nonzero>8?' …':'')+'</span>',
   txt((r.count>64?'前 64 格':r.count+' 格')+' · 可滚动'))+
  '<div class="au-tuples" role="group" aria-label="逐格读数；绿色表示允许" data-atg-control>'+values+'</div>'+
  band('<b>'+h(tuple(r.focus))+' → '+r.value+'</b>　'+h(r.reason)+
    (r.tensor.basis?'<br>'+h(r.focus.map((v,i)=>r.tensor.basis[i][v]).join(' · ')):''),r.value?'':'au-warn')+
  more('端口、变量与绑定',row(fld('index','检验读数',r.focus.join(','),'','text',140),txt('用逗号分隔各端'))+
    ports.map((p,i)=>row(fld('rename',p.id,p.name,idx(i),'text',82),pick('group','共用',g.map(x=>[x.id,x.id]),p.group,idx(i)),
    num('portD','域',r.tensor.shape[i],1,idx(i)+disabled(src(n,ctx,'d')),54),btn('removePort','删除',idx(i)+disabled(ports.length===1)))).join('')+
    row(btn('addPort','＋ 新端口'),txt('按组调域；ID 不因改名而变。'))+
    txt('允许：'+(r.allowed||[]).slice(0,64).join('，')+(r.nonzero>64?' …':'')))+
  more('命名取值域',txt('同一组共用有序标签。用逗号分隔；留空恢复数字。档数变化前先清空标签。')+
    g.map((group,i)=>{
     const domain=c.ports.find(p=>p.group===group.id).domain
     return row(fld('domainNames',group.id+' · '+group.d+' 档',domain?.join(', ')||'',idx(i)+' placeholder="例如 断开, 闭合"','text',225))
    }).join(''))+
   (r.count>64?txt('按钮只预览前 64 格；可用“检验读数”查其它格。'):'')
}
function products(r){
 const list=(r.terms||[]).slice(0,64)
 return '<div class="au-over" data-atg-control>'+list.map((term,i)=>'<div class="au-term"><span>'+h(term.label)+'</span> <b>'+f(term.product)+'</b><span>累计 '+f(term.sum)+'</span></div>').join('')+'</div>'+
  (r.terms?.length>64?txt('只列前 64 项。'):'')
}
function outputGrid(r){
 if(!r.tensor||!Array.isArray(r.tensor.values))return txt('请连接 T1 查看窗口')
 const values=r.tensor.values,labels=values.slice(0,64).map((v,i)=>{
  const index=coords(i,r.tensor.shape)
  return btn('output',tuple(index)+' : '+fmt(v),'data-index="'+index+'" aria-pressed="'+same(index,r.focus)+'"',v?'au-nz':'')
 })
 return '<div class="au-output" data-atg-control>'+labels.join('')+'</div>'
}
// The picture and selectors use the same leg indices. A selected loose end
// is merely UI state until a second, compatible end commits a contraction.
function legPicture(legs,pairs){
 const {left,right}=legs,rows=Math.max(left.length,right.length)
 if(!rows)return txt('标量无自由腿。')
 const height=8+rows*25, y=(i,n)=>16.5+25*(i+(rows-n)/2)
 const wires=pairs.map(([a,b],i)=>{
  const u=y(a,left.length),v=y(b,right.length)
  const path='M97 '+u+' C133 '+u+' 125 '+v+' 161 '+v
  return '<g role="button" tabindex="0" aria-label="断开 '+h(left[a]+' 与 '+right[b])+'" data-atg="cutWire" '+idx(i)+'><path d="'+path+'" fill="none" stroke="transparent" stroke-width="14"/>'+
   '<path d="'+path+'" fill="none" stroke="'+swatch(i)+'" stroke-width="2.4"/></g>'
 }).join('')
 const tips=[left,right].map((names,side)=>names.map((name,i)=>{
  const j=pairs.findIndex(p=>p[side]===i),color=j<0?'#5d7093':swatch(j)
  const title=name+' · '+legs[side?'rightShape':'leftShape'][i]+' 维 · '+legs[side?'rightDirections':'leftDirections'][i]
  const short=name.length>8?name.slice(0,7)+'…':name
  const attrs=j<0?'data-atg="leg" '+key(side,i)+' aria-pressed="false"':'data-atg="cutWire" '+idx(j)
  return '<g transform="translate('+(side?161:97)+','+y(i,names.length)+')" '+attrs+' role="button" tabindex="0" aria-label="'+(j<0?'选择 ':'断开 ')+h(title)+'">'+
    '<title>'+h(title)+' · '+(j<0?'选此自由腿，再点对侧自由腿':'点击断开')+'</title><rect x="'+(side?-7:-94)+'" y="-10" width="101" height="20" rx="4" fill="transparent"/>'+
    '<text x="'+(side?12:-12)+'" y="4.5" text-anchor="'+(side?'start':'end')+'" fill="'+color+'" font-size="13">'+h(short)+'</text>'+
    '<circle r="4.3" stroke="'+color+'" stroke-width="2" fill="'+(j<0?'white':color)+'"/></g>'
 }).join('')).join('')
 return '<div class="au-wirebox" data-atg-control><svg class="au-wires" viewBox="0 0 258 '+height+'" aria-label="选两侧空心端连接；点线断开">'+wires+tips+'</svg></div>'
}
function networkCard(n,c,r,ctx){
 const left=r.legs.left,right=r.legs.right,op=c.op
 const ops=[['contract','收缩 / 外积'],['product','按点张量积'],['sum','分块直和']].map(([k,t])=>toggle('op',t,k===op,key(k))).join('')
 const wires=(c.pairs||[]).map(([a,b],i)=>btn('unwire',left[a]+' ↔ '+right[b]+' ×',idx(i)+' title="断开此对求和腿"','au-active')).join('')
 const legLabel=(side,i)=>[side[i],r.legs[side===left?'leftShape':'rightShape'][i]+' 维',r.legs[side===left?'leftDirections':'rightDirections'][i]].join(' · ')
 const available=(side,legs)=>legs.map((x,i)=>[i,x+' · '+r.legs[side?'rightShape':'leftShape'][i]]).filter(([i])=>!c.pairs?.some(p=>p[side]===i))
 const connect=op==='contract'?'<div class="au-network">'+legPicture(r.legs,c.pairs)+
  '<div>'+row(wires||txt('未连腿 · 全部自由'),wires?btn('unwireAll','全断开'):txt('点两侧端口连线'))+'</div></div>'+
  row(pick('legA','A',available(0,left)),pick('legB','B',available(1,right)),btn('wire','＋ 连接',disabled(!available(0,left).length||!available(1,right).length))):''
 return row(ops)+connect+row('<b>'+h(r.formula)+'</b>',txt('输出 '+shape(r.shape)))+outputGrid(r)+
  band('<b>输出 ('+h(r.focus)+') = '+f(r.value)+'</b>　估算 '+f(r.cost)+' 次运算')+products(r)+
  more('腿序、方向和输出',txt('接线的腿求和，数字是维数。方向仅作标签，请自行确认基和对偶。')+
    tab(['左侧 A','右侧 B'],Array.from({length:Math.max(left.length,right.length)},(_,i)=>[left,right].map(side=>i<side.length?h(legLabel(side,i)):'—')))+row(txt('自由腿 '+r.free.join('，')),fld('order','输出序',c.order?.join(',')||'','placeholder="0,1,…"','text',100))+
    row(fld('index','查输出坐标',r.focus.join(','),'','text',116),btn('candidate','另建独立候选')))+
  dataEditor(n,ctx,'left',c.left,'输入 A','矩阵、向量或命名张量。')+dataEditor(n,ctx,'right',c.right,'输入 B','要一起改维数，可用属性里的完整参数。')
}
function geomFrame(points){
 if(!points.length)return {x:0,y:0,scale:70}
 const xx=points.map(p=>p.x), yy=points.map(p=>p.y)
 const x=(Math.min(...xx)+Math.max(...xx))/2,y=(Math.min(...yy)+Math.max(...yy))/2
 const scale=Math.min(295/Math.max(.01,Math.max(...xx)-Math.min(...xx)),112/Math.max(.01,Math.max(...yy)-Math.min(...yy)),180)
 return {x,y,scale}
}
function geomDrawing(c,r,frame,highlight=-1){
 const xy=p=>[180+(p.x-frame.x)*frame.scale,78-(p.y-frame.y)*frame.scale]
 const pos=new Map(r.points.map(p=>[p.id,xy(p)]))
 const px=v=>+v.toFixed(3)
 let g=''
 for(let i=-5;i<=5;i++) g+='<path d="M'+(180+i*32)+' 3 V153" stroke="#e7edf7"/>'
 for(let i=-2;i<=2;i++)g+='<path d="M8 '+(78+i*32)+' H352" stroke="#e7edf7"/>'
 ;(c.mode==='points'?[]:(r.groups??[r])).forEach((grp,i)=>{
  const points=grp.hull.map(k=>pos.get(k)).filter(Boolean),color=swatch(i)
  if(points.length<2)return
  g+='<g opacity="'+(highlight<0||highlight===i?1:.22)+'"><polygon points="'+points.map(p=>p.join(',')).join(' ')+'" fill="'+color+'" fill-opacity=".06" stroke="'+color+'" stroke-width="'+(i===highlight?3.5:2.3)+'" stroke-linejoin="round"/>'
  points.slice(0,points.length===2?1:points.length).forEach(([x,y],j)=>{
   const [u,v]=points[(j+1)%points.length]
   const mx=(x+u)/2,my=(y+v)/2
   g+='<text x="'+px(mx+Math.sign(mx-180)*11)+'" y="'+px(my+(my<78?-5:13))+'" font-size="12" fill="'+color+'" stroke="#f7faff" stroke-width="4" paint-order="stroke" text-anchor="middle">'+f(grp.lengths?.[j]??Math.hypot(x-u,y-v)/frame.scale,4)+'</text>'
  })
  g+='</g>'
 })
 r.points.forEach((p,i)=>{
  const [x,y]=xy(p),lock=p.locked||!!c.pointsReadOnly
  g+='<circle cx="'+px(x)+'" cy="'+px(y)+'" r="7" data-atg-control data-point="'+i+'" tabindex="0" role="button" aria-label="'+h(p.id+' · '+p.x+', '+p.y+(lock?' 已锁定':' 方向键微调'))+'" fill="'+(lock?'#6e7587':'#164eb5')+'" stroke="white" stroke-width="2"><title>'+h(p.id)+' ('+f(p.x)+', '+f(p.y)+')</title></circle>'+
  '<text x="'+px(x+(x>280?-12:12))+'" y="'+px(y-4)+'" text-anchor="'+(x>280?'end':'start')+'" fill="#172640" font-size="13" font-weight="650" style="pointer-events:none">'+h(p.id)+(lock?' ▣':'')+'</text>'
 })
 return g
}
const geomMetrics=[['perimeter','周长'],['area','面积'],['diameter','直径']]
function measurement(r){
 return '<div class="au-meters">'+geomMetrics.map(([k,name])=>'<span class="au-metric"><small>'+name+'</small><b data-measure="'+k+'">'+f(r[k],7)+'</b></span>').join('')+'</div>'
}
function pointEditor(n,c,r,ctx){
 const linked=srcBtn(n,ctx,'points')
 const coords=r.points.map((p,i)=>row('<b>'+h(p.name||p.id)+'</b>',...['x','y'].map(a=>fld('coord',a,linked?p[a]:c.points[i][a],key(a,i)+disabled(linked||p.locked),'text',78)),
  linked?'':toggle('lock',p.locked?'已锁':'锁点',p.locked,idx(i)),linked?'':btn('deletePoint','移除',idx(i)+disabled(p.locked||r.points.length===1)))).join('')
 return more('点集 · 坐标与锁定',coords+(linked?linked:dataEditor(n,ctx,'points',c.points,'批量输入坐标')),'points')
}
function geomCard(n,c,r,ctx){
 const linked=srcBtn(n,ctx,'points'),measure=c.mode==='measure',legacy=c.mode==null
 const drawing='<div class="au-hull"><svg data-hull data-atg-control viewBox="0 0 360 156" aria-label="凸包与坐标点">'+geomDrawing({...c,pointsReadOnly:!!linked},r,geomFrame(r.points))+'</svg>'
 if(c.mode==='points')return drawing+'</div>'+row(linked||btn('addPoint','＋ 坐标点'),txt(r.points.length+' 点 · 坐标单位 u'))+pointEditor(n,c,r,ctx)
 if(measure)return drawing+'</div>'+measurement(r)+
  row(linked||btn('addPoint','＋ 坐标点'),txt('坐标单位 u · 面积 u² · 7 位有效数字'))+
  (r.hull.length===2?txt('共线：周长按线段往返计算。'):r.hull.length<2?txt('退化凸包：周长、面积、直径为 0。'):'')+
  more('边长、坐标与参与点',more('凸包边长',r.lengths.map((v,i)=>row(txt(r.hull[i]+' → '+r.hull[(i+1)%r.hull.length]),'<b>'+f(v,7)+'</b>')).join('')||txt('无边'))+
  more('参与测量的点',row(...r.points.map(p=>toggle('measurePoint',p.name||p.id,!c.selection?.length||c.selection.includes(p.id),key(p.id))))+
    row(btn('measureAll','使用全部点')),'measure-participants')+pointEditor(n,c,r,ctx),'measure-settings')
 const groupSource=srcBtn(n,ctx,'groups')
 const table=tab(['共享组','Δ','log₂ d','成本'],r.groups.map((g,i)=>[
  btn('highlight',g.id+' · '+g.ports.join(' '),idx(i)+' style="color:'+swatch(i)+'" title="高亮该组凸包与边长"'),f(g.delta),f(g.log),'<b>'+f(g.cost)+'</b>']))
 return (c.mode==='cost'&&linked?row('<b>总成本 <span data-total>'+f(r.cost,7)+'</span></b>',linked):drawing+'<div class="au-price">总成本 <strong data-total>'+f(r.cost,7)+'</strong></div></div>')+
  table+(legacy?row(btn('flatten','压到边中点',disabled(linked||r.points.length<3||c.points[2]?.locked)),btn('internal','＋ 内点',disabled(linked)),groupSource||btn('addGroup','＋ 底边四档',disabled(c.points.length<2))):row(linked||btn('addPoint','＋ 坐标点'),groupSource))+
  '<span class="au-note">直径 <span data-diameter>'+f(r.diameter)+'</span> · 周长 '+f(r.perimeter)+'</span>'+pointEditor(n,c,r,ctx)+
  more('分组与边长',r.groups.map((g,i)=>row('<b>'+h(g.id)+'</b>',txt('边长 '+(g.lengths||[]).map(x=>fmt(x)).join('、')),
   num('groupD','档数',g.d,1,idx(i)+disabled(groupSource&&i<r.groups.length-(c.extra||[]).length)))).join('')+
   txt('所有独立指标分别计价；附加组不改上游。'))+
  (!groupSource?dataEditor(n,ctx,'groups',c.groups,'定义参与点与档数'):'')+dataEditor(n,ctx,'extra',c.extra||[],'附加独立组')
}
function tensorMini(t,label){
 const vals=t?.values??[],entries=[]
 for(let i=0;i<Math.min(vals.length,1024)&&entries.length<8;i++)if(vals[i]!==0)entries.push('['+tuple(coords(i,t.shape))+'] '+fmt(vals[i]))
 return '<div class="au-mini"><small>'+h(label)+' · '+h(shape(t.shape))+'</small><b>'+h(entries.join('，')||'无可见非零格')+(entries.length===8||vals.length>1024?'…':'')+'</b></div>'
}
const squareMaps=maps=>!!maps?.length&&maps.every(m=>m.targetMatrix.length===m.targetMatrix[0]?.length)
function basisImages(m){
 if(m?.length!==2||m.some(a=>a.length!==2))return ''
 const s=51/Math.max(1,...m.flat().map(Math.abs)),x=t=>170+s*t,y=t=>63-s*t
 const columns=[0,1].map(i=>[m[0][i],m[1][i]])
 return '<svg class="au-basis" viewBox="0 0 340 126" aria-label="矩阵两列是两个基向量的像">'+
  '<path d="M14 63H326 M170 5V121" stroke="#cbd6e4"/>'+columns.map(([u,v],i)=>{
   const color=swatch(i),len=Math.hypot(u,v),cx=x(u),cy=y(v),dx=len?u/len:0,dy=len?-v/len:0
   return '<path d="M170 63L'+cx+' '+cy+' M'+(cx-7*dx+4*dy)+' '+(cy-7*dy-4*dx)+' L'+cx+' '+cy+' L'+(cx-7*dx-4*dy)+' '+(cy-7*dy+4*dx)+'" stroke="'+color+'" stroke-width="2.5" fill="none"/><circle cx="'+cx+'" cy="'+cy+'" r="3.5" fill="'+color+'"/>'
  }).join('')+'</svg>'+row(...columns.map((v,i)=>txt('M(t)e'+(i+1)+' = ('+v.map(a=>fmt(a)).join(', ')+')')))
}
function localCard(n,c,r,ctx){
 const linked=srcBtn(n,ctx,'matrix'),axes=r.before.axes.map((a,i)=>toggle('localAxis',a,c.axes.includes(i),idx(i))).join('')
 const dim=dims(c.axes.map(i=>r.before.shape[i]))
 const interpolation=squareMaps(r.maps),legacy=c.progress===undefined,mt=r.maps?.[0]?.matrix
 const controls=linked||row(legacy?btn('swap','交换',disabled(dim!==2)):'',legacy?btn('project','投影',disabled(dim>16)):'',btn('identity','恒等',disabled(dim>16)))
 const slider=interpolation?row(fld('progress','t',r.progress??1,' min="0" max="1" step="0.05"','range',110),'<span data-progress-preview>'+f(r.progress??1,3)+'</span>',txt('M(t) = (1−t)I + tM · 松开提交')):''
 return row(txt('作用轴'),axes,controls)+
   '<div class="au-transform">'+tensorMini(r.before,'输入')+'<strong>→</strong>'+tensorMini(r.tensor,'映射后')+'</div>'+
   (c.measureRank!==false?band('首轴展开秩　<b>'+f(r.beforeRank)+' → '+f(r.rank)+'</b>'):'')+row(txt('行是输出，列是输入'))+slider+
   (linked?'':row(txt('行：输出，列：输入 · 需 '+dim+' 列'),btn('candidate','另建独立候选')))+
   (linked?btn('candidate','另建独立候选'):row(txt('目标矩阵 M'))+matrixEditor(c.matrix))+
   (mt&&(r.progress??1)!==1&&mt.length<=4&&mt[0].length<=4?row(txt('当前应用 M(t) = ['+mt.map(a=>'['+a.map(v=>fmt(v,5)).join(', ')+']').join(', ')+']')):'')+
   outputGrid(r)+more('输出格 · 乘加',products(r),'products')+
   more('映射矩阵与步骤',row(toggle('measureRank','计算展开秩',c.measureRank!==false))+txt(r.formula)+
    (mt&&mt.length<=6&&mt[0].length<=6?tab(['M(t)',...mt[0].map((_,i)=>i)],mt.map((a,i)=>[i,...a.map(v=>f(v,7))])):'')+basisImages(mt)+
    row(pick('singleAxis','只作用于',[...(c.axes.length===1?[]:[[-1,'当前为联合']]),...r.before.axes.map((a,i)=>[i,a])],c.axes.length===1?c.axes[0]:-1),
        fld('index','输出坐标',r.focus.join(','),'','text',110))+
    txt('点上方轴名可联合多轴；按点选次序合并为复合下标。未参与映射的轴保持恒等。')+
    tab(['作用点','组合输入','作用后'],r.intermediates.map(m=>[h(m.point),h(shape(m.input)),h(shape(m.output))]))+
    txt('之前：'+r.beforeAlgorithm+'，阈值 '+fmt(r.beforeThreshold)+'。之后：'+r.algorithm+'，阈值 '+fmt(r.threshold)+'。'))+
   dataEditor(n,ctx,'tensor',c.tensor,'输入张量')+(!linked?dataEditor(n,ctx,'matrix',c.matrix,'调整映射矩阵大小'):'')+
   dataEditor(n,ctx,'maps',c.maps||[],'其他点的映射','使用不重叠的轴组。')
}
function matrixEditor(m){
 if(!Array.isArray(m)||!m.length||m.length>5||m.some(a=>!Array.isArray(a)||a.length>6))return txt('请在下方参数中编辑矩阵。')
 return '<div class="au-mx-edit">'+m.map((line,i)=>row(...line.map((v,j)=>'<input aria-label="映射矩阵第'+(i+1)+'行第'+(j+1)+'列" data-atg="matrixCell" data-i="'+i+'" data-j="'+j+'" value="'+h(v)+'">'))).join('')+'</div>'
}
function metricCard(n,c,r,ctx){
 const all=[r.a,r.b,r.difference],colors=all.map((_,i)=>swatch(i)),names=['a','b','a − b'],p=r.p,q=r.q
 const extent=Math.max(...all.map(v=>Math.abs(v.real)).filter(Number.isFinite),1e-15),x=v=>Number.isFinite(v)?174+146*(v/extent):174
 const axis='<svg class="au-numberline" viewBox="0 0 350 70" aria-label="实数轴，点选标记高亮同余层"><path d="M9 31H341 M336 27l5 4-5 4 M174 27V35" fill="none" stroke="#8fa1b7" stroke-width="1.5"/><text x="174" y="47" text-anchor="middle" font-size="11">0</text>'+
  all.map((m,i)=>{
   const px=x(m.real),py=i===1?61:12,side=r.a.real<=r.difference.real?-1:1
   const tx=Math.max(15,Math.min(335,px+(i===0?19:i===2?-19:0)*side))
   return '<g data-atg="metricFocus" data-i="'+i+'" role="button" tabindex="0" data-atg-control aria-label="'+h(names[i]+' = '+m.value)+'">'+
     '<path d="M'+px+' 31 L'+tx+' '+(i===1?50:16)+'" fill="none" stroke="'+colors[i]+'" opacity=".65"/>'+
     '<circle cx="'+px+'" cy="31" r="4" fill="'+colors[i]+'"/><text x="'+tx+'" y="'+py+'" font-size="13" text-anchor="middle" fill="'+colors[i]+'">'+h(names[i])+'</text></g>'
  }).join('')+'</svg>'
 const rows=all.map((v,i)=>[btn('metricFocus',names[i],idx(i)+' style="color:'+colors[i]+'"'),h(v.value),f(v.absReal),f(v.valuation),h(v.absolute),v.member?'✓ 是':(v.integer?'否':'非整数')])
 const trace=r.trace?band('两个嵌入　a ± b√2 ≈ '+f(r.trace.plus)+'，'+f(r.trace.minus)+'<br><b>迹 = 2a = '+h(r.trace.sum)+'</b> · '+(r.trace.integral?'这是代数整数':'不是代数整数')):''
 return row(srcBtn(n,ctx,'a')||fld('a','a',c.a),fld('b','b',c.b),num('p','素数 p',p,2,'',46),num('q','q',q,1,'',46))+
  tab(['对象','精确值','|·|','vₚ','|·|ₚ','∈ '+p+'^'+q+'ℤ'],rows,'au-metric-table')+
  band('<span data-rational></span>')+more('实数轴',axis,'real-axis')+
  more('余数分层',tab(['模数',...names],r.layers.map(l=>[h(l.modulus),...l.residues.map(v=>v==null?'不可逆':h(v))]),'au-residue')+
    (q>12?txt('同余表限前 12 层；整除仍按 q 计算。'):''),'residues')+
  more('扩展运算',row(toggle('trace','Q(√2) 的迹',!!c.trace))+trace+(r.trace?txt('迹本身为整数，不足以反推代数整数。'):''),'other-metric')
}
const condLabel={satisfied:'✓ 满足',violated:'× 违反',unknown:'? 未知',unconditioned:'不要求条件'}
function factPanel(facts){
 return Object.entries(facts??{}).map(([id,v])=>band('<b>'+h(condLabel[v.state]||'未知')+'</b> · '+h(v.expression||id)+
  (v.reason?'<br>'+h(v.reason):''),v.state==='satisfied'?'':'au-warn')).join('')
}
function chartScale(c,r,values){
 const xval=v=>c.scale==='log'?Math.log2(v):v
 const xs=r.rows.map(z=>xval(z.n)),ys=values.filter(Number.isFinite)
 const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(0,...ys),y1=Math.max(0,...ys),max=Math.max(Math.abs(y0),Math.abs(y1),1e-300)
 const x=n=>45+(xval(n)-x0)*289/(x1-x0||1),y=v=>94-(v/max-y0/max)*76/(y1/max-y0/max||1)
 return {x,y,y0,y1}
}
function curve(rows,k,x,y){
 let drawing='',pen=false
 for(const z of rows){
  if(!Number.isFinite(z[k])){pen=false;continue}
  drawing+=(pen?'L':'M')+x(z.n)+' '+y(z[k])+' ';pen=true
 }
 return drawing
}
function compareCard(n,c,r,ctx){
 const z=r.current,labels=[r.series.left.label,r.series.right.label],{x,y,y0,y1}=chartScale(c,r,[...r.rows.flatMap(t=>[t.left,t.right]),r.reference])
 const hasRight=r.series.right.expression!==null||r.series.right.fromInput
 const dimensions=hasRight?['left','right']:['left']
 const ys=[...new Set([y0,y0/2+y1/2,y1])],inside=z.n>=c.start&&z.n<=c.end
 const chart='<svg data-atg-control data-chart viewBox="0 0 350 118" class="au-chart" aria-label="序列采样曲线">'+
  ys.map(v=>'<path d="M44 '+y(v)+'H336" stroke="#d2dcec"/><text x="40" y="'+(y(v)+4)+'" text-anchor="end" font-size="10">'+f(v,3)+'</text>').join('')+
  (r.reference==null?'':'<path d="M45 '+y(r.reference)+'H334" stroke="#9b5320" stroke-dasharray="4 3"/>')+
  dimensions.map((k,i)=>'<path fill="none" stroke="'+swatch(i)+'" stroke-width="2.4" d="'+curve(r.rows,k,x,y)+'"/>'+
   (inside&&Number.isFinite(z[k])?'<circle cx="'+x(z.n)+'" cy="'+y(z[k])+'" r="4.5" fill="'+swatch(i)+'"/>':'')).join('')+
  '<text x="45" y="111" font-size="11">'+f(c.start)+'</text><text x="185" y="111" font-size="11" text-anchor="middle">'+(c.scale==='log'?'log₂ n 轴':'n 轴')+'</text><text x="334" y="111" font-size="11" text-anchor="end">'+f(c.end)+'</text></svg>'
 return row(srcBtn(n,ctx,'left')||fld('series',labels[0],c.left,key('left'),'text',105),srcBtn(n,ctx,'right')||fld('series',labels[1],c.right,key('right')+' placeholder="可不比较第二项"','text',105))+
  row(num('n','n',z.n,1,'',58),pick('seriesView','纵轴',[['value','序列值'],['log2-over-n','log₂ 值 / n']],c.seriesView),toggle('scale','对数横轴',c.scale==='log'))+chart+
  meters(...dimensions.map((k,i)=>[labels[i],fmt(z[k])]))+(!inside?txt('所选 n 在图示范围之外。'):'')+
  band('极限：'+dimensions.map((k,i)=>h(labels[i])+': '+f(r.limits[k])).join(' · ')+txt('未定 = 无解析依据；有限采样不是证明。'))+
  more('采样范围、标签与参考线',row(num('start','起点',c.start),num('end','终点',c.end),fld('reference','参考线',c.reference??'','placeholder="可留空"'))+
   row(fld('series','A 标签',c.leftLabel,key('leftLabel'),'text',100),fld('series','B 标签',c.rightLabel,key('rightLabel'),'text',100)))+
  more('采样表',tab(['n',...dimensions.map((k,i)=>h(labels[i]))],r.rows.slice(0,160).map(t=>[toggle('sample',t.n,t.n===z.n,key(t.n)),...dimensions.map(k=>f(t[k]))])))+
  more('当前实例的条件',row(toggle('seriesCheck','比较所选 n 的值',!!c.check))+(c.check?row(pick('seriesCheckField','比较量',[['left',labels[0]],['right',labels[1]],['difference','A−B']],c.check.field,key('field')),pick('seriesCheckField','关系',comparisons,c.check.relation,key('relation')),fld('seriesCheckField','阈值',c.check.target,key('target'))):'')+factPanel(r.conditions.facts),'series-condition')
}
const chartFrame=(c,r)=>chartScale(c,r,r.rows.map(z=>z[c.view]))
function growthCard(n,c,r,ctx){
 if(c.mode==='compare')return compareCard(n,c,r,ctx)
 const z=r.current,{x,y,y0,y1}=chartFrame(c,r),v=c.view
 const dots=curve(r.rows,v,x,y)
 const chart='<svg data-atg-control data-chart viewBox="0 0 350 118" class="au-chart" aria-label="采样曲线，点选 n；可在下方用数字框精确输入">'+
 [y0,(y0+y1)/2,y1].map(u=>'<path d="M44 '+y(u)+'H336" stroke="#d2dcec"/><text x="40" y="'+(y(u)+4)+'" text-anchor="end" font-size="11">'+f(u,3)+'</text>').join('')+
 '<path fill="none" stroke="#315cec" stroke-width="2.5" d="'+dots+'"/>'+
 (z.n>=c.start&&z.n<=c.end&&Number.isFinite(z[v])?'<path d="M'+x(z.n)+' 11V96" stroke="#c56725" stroke-dasharray="3 3"/><circle cx="'+x(z.n)+'" cy="'+y(z[v])+'" r="4.5" fill="#ba4b12"/>':'')+
 '<text x="45" y="111" font-size="11">'+h(c.start)+'</text><text x="185" y="111" font-size="11" text-anchor="middle">'+(c.scale==='log'?'log₂ n 轴':'n 轴')+'</text><text x="334" y="111" font-size="11" text-anchor="end">'+h(c.end)+'</text></svg>'
 return row(pick('m','项数 m',[...new Set(['n','n^2','n^3','2^n','3^n','1',String(c.m)])],String(c.m)),num('n','n',z.n,1,'',76),btn('double','×2'),toggle('scale','对数轴',c.scale==='log'))+
  row(...[['per','每份'],['total','总量'],['gap','基准差']].map(([k,label])=>toggle('view',label,k===v,key(k))),'<b class="au-push">'+h(z.mText)+' → '+f(z[v])+'</b>')+
  chart+(z.n<c.start||z.n>c.end?txt('n = '+z.n+' 在图示范围之外；指标仍按所选 n 计算。'):'')+meters(['log₂ m',fmt(z.logM)],['log₂ m / n',fmt(z.per)],['b / q',fmt(z.ratio)],['ε',fmt(z.epsilon)])+
  band('<b>有限采样 ≠ 证明</b> · '+h(r.limit??r.summary))+
  (r.conditions?.facts?more('解析条件与依据',factPanel(r.conditions.facts),'facts'):'')+
  more('范围、误差与预算',row(num('start','起点',c.start,1,'',76),num('end','终点',c.end,1,'',76),srcBtn(n,ctx,'cost')||fld('cost','每份成本',c.cost))+
   row(fld('m','项数',c.m),fld('b','b',c.b),fld('q','q',c.q),fld('epsilon','误差',c.epsilon,'','text',82))+
   txt('m 可用 n、n^2、n^3、2^n、3^n 或正整数；b、q 用 n、n^2 或整数；误差用 1/n、1/sqrt(n)、1/n^2 或非负常量。'))+
  more('联动数据表 · 点 n 定位',tab(['n','log₂ m','每份','基准差','b / q','ε'],r.rows.slice(0,160).map(t=>[toggle('sample',t.n,t.n===z.n,key(t.n)),...['logM','per','gap','ratio','epsilon'].map(p=>f(t[p],4))])))
}
const roles=['Y','Z','G','L']
function residualCard(n,c,r,ctx){
 const ops=r.operation==='difference'?roles.slice(0,2):roles
 const calc=r.operation==='decomposition'&&c.solve!=='check'?c.solve:null
 const table=tab(['坐标',...ops,'残差'],r.cells.slice(0,128).map((e,i)=>[
  btn('inspectCell','('+e.index.join(',')+')',idx(i),e.issues.length?'au-fail':''),...ops.map(k=>{
   const value=h(e[k]);return k===calc||src(n,ctx,k)?'<b>'+value+'</b>':'<input value="'+value+'" aria-label="'+k+' ['+e.index+']" data-atg="errorCell" '+key(k,i)+'>'
  }),btn('inspectCell',e.residual,idx(i),e.issues.length?'au-fail':'')]),'au-check')
 const pref=row(pick('operation','运算',[['difference','Y − Z'],['decomposition','Y − Z − G − L']],c.operation),txt('数组形状 '+shape(r.shape)))+
  (r.operation==='decomposition'?row(pick('solve','结果',[...ops.filter(k=>!src(n,ctx,k)).map(k=>[k,'求 '+k]),['check','核对四项']],c.solve)):'')
 const input=more('同时编辑同形数组',ops.map(k=>srcBtn(n,ctx,k)||(k===calc?'':'<label class="au-field">'+k+'</label><textarea aria-label="数组 '+k+'" data-batch="'+k+'" spellcheck="false">'+h(JSON.stringify(r[k]))+'</textarea>')).join('')+
  row(btn('batchArrays','应用输入')), 'arrays')
 const check=more('逐格检查与阈值',row(pick('elementChecks','逐格',[['none','不检查'],['integer','整数'],['dyadic','二进格点']],c.elementChecks),
  fld('threshold','范数阈值',c.threshold??'','placeholder="可留空"'))+(c.elementChecks==='dyadic'?row(num('b','b',c.b,0),num('q','q',c.q)):''),'checks')
 return pref+table+'<div data-cell-reason aria-live="polite"></div>'+
  meters(['‖残差‖F',fmt(r.residualNorm,7)],['‖Y‖F',fmt(r.normY,7)],['相对范数',fmt(r.epsilon,7)])+
  (r.thresholdOK==null?'':band(r.thresholdOK?'✓ 范数未超过阈值':'× 范数超过阈值',r.thresholdOK?'':'au-warn'))+
  (r.epsilon==null?txt('Y 为零，相对范数未定义。'):'')+(r.cells.length>128?row(txt('表内预览前 128 格。'),num('locateCell','定位格号',0,0,'max="'+(r.D-1)+'"')):'')+
  input+check
}
function boundCard(n,c,r,ctx){
 if(c.mode==='residual')return residualCard(n,c,r,ctx)
 const budget=srcBtn(n,ctx,'budget'),plane=r.rules?.planar?.enabled!==false,rank=r.rules?.rank?.enabled!==false
 const rule=c.mode==='theorem'?row(pick('rule','核验规则',[
   ['plane','平面下界'],['rank','切分秩下界'],...(c.rule==='both'?[['both','两规则 · 兼容']]:[])
  ],c.rule==='planar'?'plane':c.rule)):''
 const needsGeometry=plane||c.cutBasis==='sites'
 const prerequisites=c.mode==='theorem'&&c.source!=='unit'&&!r.provenance?
   '<p class="au-note" data-atg-required-port>核验共享来源：将共享张量（如 T2.tensor）接到 Y'+
   (needsGeometry?'，并将同一点集的几何条件（T4.geometry）接到 geometry':'；按具名端口检查切分')+
   '。普通数组只做数值检查，不确认下界。</p>':''
 const options=roles.filter(k=>!src(n,ctx,k)&&!(k==='G'&&src(n,ctx,'metric'))).map(k=>[k,'求 '+k])
 const params=row(pick('solve','模式',[...options,['check','核对四项']],c.solve),budget||num('b','b',r.b,0),budget?'':num('q','q',r.q),txt('D = '+r.D))
 const table=tab(['坐标',...roles,'核对'],r.cells.slice(0,128).map((cell,i)=>{
  const classes=cell.issues.length?'au-fail':''
  return [btn('inspectCell','('+cell.index.join(',')+')',idx(i),classes),...roles.map(k=>{
   if(k===c.solve||src(n,ctx,k)||(i===0&&k==='G'&&src(n,ctx,'metric')))return '<b title="由条件求出或读取上游">'+h(cell[k])+'</b>'
   return '<input data-atg="errorCell" aria-label="'+k+' ['+cell.index+']" value="'+h(cell[k])+'" title="'+h(k+' ['+cell.index+'] = '+cell[k])+'" '+key(k,i)+'>'
  }),btn('inspectCell',cell.issues.length?'×':'✓',idx(i)+' title="'+h(cell.issues.join('；')||'通过逐格检查')+'"',classes)]
 }),'au-check')
 const rankInfo=plane&&rank&&r.rules?.rank?(r.rules.rank.state==='satisfied'?'切分秩：条件通过':'切分秩：'+r.rules.rank.reason):''
 const validity=band('<b>'+h(r.summary)+'</b>'+(r.issues.length>1?'<br>'+h(r.issues.slice(1).join('；')):'')+
  (rankInfo?'<br>'+h(rankInfo):''),r.ok?'':'au-warn')
 const plan=more('来源、切分秩与公式',txt(((plane?r.source:r.rankSource)??'')+' · '+(r.algorithm??''))+
  row(pick('source','Y 来源',[['unit','单位线段 I_d'],['linked',plane?'共享张量和几何':'共享张量'],['array','普通数组']],c.source),
   rank?fld('cut','切分左侧',c.cut?.join(',')||'','placeholder="默认首轴"','text',94):'',
   rank&&c.mode==='theorem'?pick('cutBasis','切分对象',[['sites','几何点'],['ports','具名端口']],c.cutBasis):'')+
  row(txt((r.residualOK?'等式逐格成立':'等式不成立')+' · 残差 F 范数 ≈ '+fmt(r.residualNorm)))+
  '<p>ε = ‖L‖F / ‖Y‖F ≈ '+f(r.normL)+' / '+f(r.normY)+(plane?'；α = log₂(1 + 3ε)，β = b / (b + q)。':'。')+'</p>'+
  (plane?'<p>令 t = α + β；t &lt; 1 且条件成立时：<br>𝒫(Z) ≥ w(Y) − [t · diam(S) · log₂ D + Δ(S) · log₂ 3] / (1 − t)。</p>'+
  row(txt('w(Y) = '+fmt(r.w)+'，直径 '+fmt(r.diameter)+'，Δ = '+fmt(r.delta))):'')+
  (rank&&r.cut?band('展开 '+tname(r.cut.left)+' | '+tname(r.cut.right)+'，rank Y = '+f(r.cut.rank)+'<br>'+h('横跨组：'+(r.cut.crossing.join('、')||'无'))+(r.rankBound==null?'；不满足秩估计条件。':'<br><b>rank Z ≥ '+f(r.rankBound)+'</b> · 与平面下界不同。')):'')+
  (rank?txt(r.rankTheorem||'只在可验证切分上给出秩下界。'):'')+(plane?txt(r.note||''):''))
 return rule+params+table+'<div data-cell-reason aria-live="polite"></div>'+
   meters(['ε',fmt(r.epsilon)],...(plane?[['α',fmt(r.alpha)],['β',fmt(r.beta)],['α + β',fmt(r.t)]]:[]))+
   (c.source==='array'?row('<b>残差'+(r.residualOK?' = 0':'非零')+'</b>',txt('‖Y − Z − G − L‖F ≈ '+fmt(r.residualNorm))):'')+validity+
   (r.cells.length>128?row(txt('首 128 格预览；以下可查全部 '+r.D+' 格。'),num('locateCell','序号',0,0,'max="'+(r.D-1)+'"')):'')+
   (r.rankBound!=null?row('<b>§2 切分秩下界 '+f(r.rankBound)+'</b>',txt('不是谱值')):'')+
   prerequisites+plan+more('成组输入与残差核查',roles.map(k=>srcBtn(n,ctx,k)||dataEditor(n,ctx,k,r[k],'输入 '+k,'有理数用带引号的分数；同形数组。')).join('')+txt('若需改变全组形状，请在属性中同时换四项。'))
}
const kindMap={definition:'定义',assumption:'假设',lemma:'引理',theorem:'定理',corollary:'推论',example:'例证',conjecture:'未证猜想',proposition:'命题',condition:'条件',citation:'引用',argument:'论证'}
const edgeMap={logic:'逻辑',example:'示例',read:'先读'}
const comparisons=['=','≠','<','≤','>','≥']
const fields=[['title','标题'],['quantifier','量词'],['conditions','条件'],['conclusion','结论'],['source','来源标签'],['explain','解释'],['object','实验对象 ID 或课号'],['status','核查状态']]
function proofCard(n,c,r,ctx){
 const index=new Map(r.nodes.map(item=>[item.id,item])),target=index.get(r.focus)||r.nodes[0]
 if(!target)return row(btn('addStep','＋ 添加节点','','au-primary'),txt('没有节点。'))
 const out=target.id,removed=c.removed||[],collapse=c.collapsed||[]
 const kind=t=>Object.hasOwn(kindMap,t)?kindMap[t]:t
 const nodeBtn=(id,prefix='')=>{
  const d=index.get(id);return !d?'':btn('proofNode',prefix+(removed.includes(id)?'○ ':d.gap?'△ ':d.applicability==='violated'?'× ':d.applicability==='unknown'?'? ':'')+d.title,key(id)+' title="'+h(kind(d.kind)+' · '+id)+'" aria-pressed="'+(out===id)+'"',d.gap||d.applicability==='violated'?'au-fail':'')
 }
 const off=id=>btn('toggle',(removed.includes(id)?'恢复 ':'移除 ')+index.get(id).title,key(id),'au-condition')
 const route=(edges,field)=>edges.map(e=>nodeBtn(e[field],e.kind==='logic'?'':(edgeMap[e.kind]||'关联')+' · ')).join('')
 const parents=r.edges.filter(e=>e.to===out),children=r.edges.filter(e=>e.from===out)
 const optional=r.nodes.filter(x=>['assumption','假设','condition','条件'].includes(x.kind)||removed.includes(x.id))
 const nav=row(pick('proofPick','查节点',r.nodes.map(x=>[x.id,x.title]),out),toggle('fold','折叠',collapse.includes(out)),btn('addStep','＋ 节点'))
 const graph='<div class="au-graph">'+
   (parents.length?row(route(parents,'from'))+'<span>↓ 采用前提</span>':'')+
   '<div class="au-focus">'+nodeBtn(out)+'</div>'+
   (children.length?'<span>↓ 推向结论</span>'+row(route(children,'to')):'')+'</div>'
 const structural=target.gap?(removed.includes(out)?'已停用':('有缺口 · '+(target.blockedBy?.map(x=>index.get(x)?.title||x).join('、')||'上游缺少依据'))):'路径未断'
 const applicable={satisfied:'✓ 所接条件通过',violated:'× 当前实例不适用',unknown:'? 当前条件未知',unconditioned:'无条件信号'}[target.applicability]||'未知'
 const states='<div class="au-proof-state" aria-live="polite" data-applicability="'+h(target.applicability)+'">'+
  meters(['图结构',structural],['实例适用性',applicable],['证明核验','未核验'])+'</div>'
 const brief=band('<b>'+h(kind(target.kind))+'</b> '+h(target.quantifier)+' '+h(target.conclusion||target.title)+
  (target.status?'<br>'+h('作者记录：'+target.status):''),target.gap?'au-warn':'')
 const why=target.applicabilityBy?.map(id=>nodeBtn(id))??[]
 const body=states+(why.length?row(txt('条件受影响于'),...why):'')+(collapse.includes(out)?'':graph+brief)
 const controls=optional.length?row(...optional.map(a=>off(a.id))):row(off(out))
 const desc=more('条件、来源与核查状态',fields.slice(1).filter(([k])=>target[k]).map(([k,v])=>'<p><b>'+v+'</b>　'+h(target[k])+'</p>').join('')+
  txt('△ 为推理缺口，○ 为移除的前提。示例和先读关系不传递证明状态。')+
  (!optional.some(v=>v.id===out)?off(out):''))
 const trace=more('全部上游与下游',txt('逻辑上游')+row(...r.upstream.map(x=>nodeBtn(x)))+
  txt('逻辑下游')+row(...r.downstream.map(x=>nodeBtn(x)))+txt('全图缺口')+row(...r.gaps.map(x=>nodeBtn(x))))
 const edit=more('编辑论证与依赖',row(fld('proofTitle','标题',target.title,'','text',220),pick('proofKind','类型',Object.entries(kindMap),Object.keys(kindMap).find(k=>kindMap[k]===target.kind)||target.kind))+
  fields.slice(1).map(([k,v])=>row(fld('proofField',v,target[k]||'',key(k),'text',257))).join('')+
  row(btn('removeStep','删除此节点'))+
  row(pick('premise','前提',r.nodes.filter(x=>x.id!==out).map(x=>[x.id,x.title])),pick('relation','关系',Object.entries(edgeMap),'logic'),btn('addEdge','连入当前项',disabled(r.nodes.length<2)))+
  parents.map(e=>row(txt(index.get(e.from)?.title+' → '+target.title),btn('delEdge','断开 '+(edgeMap[e.kind]||'关系'),idx(r.edges.indexOf(e))))).join(''),'proof-edit')
 const check=target.check??{actual:null,relation:'=',target:'0'}
 const proofConditions=more('实例条件与证据',row(srcBtn(n,ctx,'conditions'),toggle('proofCheck','数值比较',!!target.check))+
   (target.check?row(fld('proofCheckField','当前值',check.actual??'',key('actual'),'text',80),pick('proofCheckField','关系',comparisons,check.relation,key('relation')),fld('proofCheckField','阈值',check.target,key('target'),'text',80)):'')+
   factPanel(Object.fromEntries((target.conditionEvidence??[]).map(v=>[v.id,v])))+
   more('声明上游条件键',txt('可填条件键或声明证据类型 analytic / instance；未接信号会标为未知。')+
    '<textarea data-required-facts aria-label="依赖的条件 JSON">'+h(JSON.stringify(target.requires??[]))+'</textarea>'+btn('proofRequires','应用声明'),'required-facts'),'proof-condition')
 return nav+body+controls+
   row(target.object?btn('experiment','↗ 关联实验 · '+target.object,key(target.object)):'',srcBtn(n,ctx,'experiment'))+
   (r.experiment?band('例证，不代替证明：'+h(r.experiment.summary)): '')+
   proofConditions+desc+trace+edit+dataEditor(n,ctx,'edges',c.edges,'成组编辑连线')
}
const cards={T1:tensorCard,T2:constraintCard,T3:networkCard,T4:geomCard,T5:localCard,T6:metricCard,T7:growthCard,T8:boundCard,T9:proofCard}
export function atgHtml(n,r,ctx){
 const sources=nodeSources(n,ctx)
 let body=''
 try{
  if(!r||r.error)throw Error(r?.error?.message||r?.error||'上游没有可用结果。请检查连线或恢复输入。')
  body=cards[n.tool](n,realConfig(n),r,ctx)
 }catch(e){
  body=band('<b>未计算</b>　'+h(e.message),'au-warn')+
   row(btn('inspect','检查参数与数据连接'),n.tool==='T1'?btn('resetOrder','重置轴序和切片'):'')+
   txt('修正后将重新计算，或使用白板撤销。此处不会显示旧结果。')
 }
 return '<div class="atg-scroll" data-tool-id="'+h(n.tool)+'">'+body+
  (sources?row(txt('数据来源'),sources):'')+
  '<a class="au-help" href="/tools/help.html#'+h(n.tool)+'" target="_blank" rel="noopener">工具用法 ↗</a>'+
  '<div class="au-foot">'+h(n.id)+' · '+h(n.tool)+' · '+(sources?'实时引用':'本地输入')+'</div></div>'
}
// Commit only after a real release. Reordering axes and re-binding ports also
// have keyboard equivalents: rotate, choose row arms, and the group selector.
function handleDrag(box,sel,move){
 for(const b of box.querySelectorAll(sel))b.addEventListener('pointerdown',e=>{
  if(e.button!==0)return
  e.stopPropagation()
  const from=b.getAttribute(sel.slice(1,-1)),pid=e.pointerId
  b.setPointerCapture(pid)
  let to,drag=false
  const reset=()=>{
   b.classList.remove('au-grabbing');to?.classList.remove('au-target')
   b.onpointermove=b.onpointerup=b.onpointercancel=b.onlostpointercapture=null
  }
  b.onpointermove=t=>{
   if(t.pointerId!==pid||Math.hypot(t.clientX-e.clientX,t.clientY-e.clientY)<5)return
   drag=true;b.classList.add('au-grabbing')
   to?.classList.remove('au-target')
   to=document.elementFromPoint(t.clientX,t.clientY)?.closest(sel)
   if(!to||!box.contains(to)||to===b)to=null
   to?.classList.add('au-target')
  }
  b.onpointerup=()=>{
   reset()
   if(!drag)return
   b.dataset.suppress='1';setTimeout(()=>delete b.dataset.suppress,80)
   if(to)move(+from,+to.getAttribute(sel.slice(1,-1)))
  }
  b.onpointercancel=b.onlostpointercapture=reset
 })
}
function svgCoords(svg,e){
 const m=svg.getScreenCTM()
 if(!m)throw Error('无法定位图形，请重新选择')
 return new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse())
}
function bindHull(box,c,r,ctx,run){
 const svg=box.querySelector('svg[data-hull]')
 if(!svg||ctx.inputs?.points!==undefined)return
 const frame=geomFrame(r.points)
 function head(next){
  const result=evaluateMath('T4',next,ctx.inputs||{})
  svg.innerHTML=geomDrawing(next,result,frame)
  const price=box.querySelector('[data-total]'),diameter=box.querySelector('[data-diameter]')
  if(price)price.textContent=fmt(result.cost,7)
  if(diameter)diameter.textContent=fmt(result.diameter)
  for(const [k] of geomMetrics){const v=box.querySelector('[data-measure="'+k+'"]');if(v)v.textContent=fmt(result[k],7)}
  box.querySelectorAll('button[data-atg=highlight]').forEach((b,i)=>{
   const g=result.groups[i],cells=b.closest('tr').cells
   cells[1].textContent=fmt(g.delta)
   cells[3].firstChild.textContent=fmt(g.cost)
  })
 }
 svg.onpointerdown=e=>{
  const target=e.target.closest('[data-point]')
  if(!target||e.button!==0)return
  e.stopPropagation();e.preventDefault()
  const i=+target.dataset.point
  if(c.points[i].locked){ctx.toast('此点已锁定，在「改坐标与锁点」中解锁。');return}
  const base=svgCoords(svg,e),p=r.points[i],next=structuredClone(c),pointer=e.pointerId
  svg.setPointerCapture(pointer)
  const snap=(x,axis)=>{
   const choices=[0,...r.points.filter((_,j)=>j!==i).map(u=>u[axis])]
   if(r.points.length>=3&&i>1)choices.push((r.points[0][axis]+r.points[1][axis])/2)
   const closest=choices.sort((a,b)=>Math.abs(x-a)-Math.abs(x-b))[0]
   return Math.abs(x-closest)*frame.scale<=5?closest:+x.toFixed(5)
  }
  let moved=false
  const drag=t=>{
   if(t.pointerId!==pointer||(!moved&&Math.hypot(t.clientX-e.clientX,t.clientY-e.clientY)<2))return
   moved=true
   const pos=svgCoords(svg,t)
   next.points[i].x=snap(p.x+(pos.x-base.x)/frame.scale,'x')
   next.points[i].y=snap(p.y-(pos.y-base.y)/frame.scale,'y')
   head(next)
  }
  const done=()=>{
   svg.onpointermove=svg.onpointerup=svg.onpointercancel=svg.onlostpointercapture=null
   head(c)
  }
  svg.onpointermove=t=>run(()=>drag(t))
  svg.onpointerup=t=>run(()=>{
   drag(t);done()
   if(moved)ctx.patch({points:next.points})
  })
  svg.onpointercancel=svg.onlostpointercapture=done
 }
 svg.onkeydown=e=>{
  const target=e.target.closest('[data-point]')
  if(!target||!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault();e.stopPropagation()
  const i=+target.dataset.point,points=structuredClone(c.points)
  if(points[i].locked)return
  const axis=['ArrowLeft','ArrowRight'].includes(e.key)?'x':'y'
  points[i][axis]=+(r.points[i][axis]+(e.shiftKey?.1:.01)*(['ArrowRight','ArrowUp'].includes(e.key)?1:-1)).toFixed(8)
  run(()=>ctx.patch({points}))
 }
}
function inspectMetric(box,r,i){
 const a=[r.a,r.b,r.difference][i]
 box.querySelector('[data-rational]').textContent=(a.value==='0'?'vₚ(0) = +∞':('vₚ('+a.value+') = '+a.numPower+' − '+a.denPower+' = '+a.valuation))+'；'+a.reason+'。'
 box.querySelectorAll('.au-numberline g').forEach((pt,j)=>{pt.setAttribute('aria-pressed',String(i===j))})
 box.querySelectorAll('.au-metric-table tbody tr').forEach((tr,j)=>tr.classList.toggle('au-lit',j===i))
 box.querySelectorAll('.au-residue tbody tr').forEach((tr,j)=>{
  const v=r.layers[j]?.residues[i]
  tr.querySelectorAll('td').forEach((td,k)=>td.classList.toggle('au-lit',v!=null&&r.layers[j].residues[k]===v))
 })
}
function inspectError(box,r,i){
 const e=r.cells[i]
 if(!e)throw Error('超出数组范围')
 box.querySelectorAll('.au-check tbody tr').forEach((tr,j)=>tr.classList.toggle('au-lit',i===j))
 if(r.mode==='residual'){
  box.querySelector('[data-cell-reason]').innerHTML=band('<b>('+h(e.index)+')</b> · 残差 '+h(e.residual)+(e.issues.length?'<br>'+h(e.issues.join('；')):''),e.issues.length?'au-warn':'');return
 }
 box.querySelector('[data-cell-reason]').innerHTML=band('<b>('+h(e.index)+')</b>　'+h(e.Y)+' =? '+h(e.Z)+' + '+h(e.G)+' + '+h(e.L)+'　残差 '+h(e.residual)+'<br>'+
    h(e.issues.join('；')||'逐格通过：分母需要 '+e.denPower+' 位，G 的 2 进赋值为 '+e.gPower),e.issues.length?'au-warn':'')
}
const previews=new WeakMap()
export function bindAtg(root,n,r,ctx){
 const box=root.querySelector('.atg-scroll')
 if(!box)return
 if(n.locked){box.inert=true;return}
 const c=realConfig(n)
 // Retain only local UI chrome on the host element; never persist a stale
 // result. A document replacement always gets a fresh host or identity.
 const host=box.closest('.node')||root, stamp=String(ctx.scene.docId)+'/'+n.id+'/'+n.tool
 let state=previews.get(host)
 if(!state||state.stamp!==stamp){state={stamp,details:new Set()};previews.set(host,state)}
 for(const d of box.querySelectorAll('details')){
  d.open=state.details.has(d.dataset.detail)
  d.addEventListener('toggle',()=>{if(host.contains(d))state.details[d.open?'add':'delete'](d.dataset.detail)})
 }
 const active=()=>!n.locked&&(!box.closest('#board')||box.closest('#board').dataset.tool==='select')&&!box.closest('.panning')
 const run=(fn,control)=>{
  if(!active())return
  try{
   // Keep keyboard users on the same handle across an undoable rerender.
   // Native <details> dispatches toggle asynchronously. A fast edit can
   // otherwise replace it before the event has recorded its expanded state.
   state.details=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.detail))
   const active=document.activeElement
   const old=box.contains(active)&&active.matches('button:focus-visible,select:focus-visible,[data-point]')?active:null
   const ans=fn()
   if(old&&!old.isConnected){
    const attrs=['data-point','data-atg','data-index','data-key','data-i']
    const replacement=[...host.querySelectorAll(old.tagName)].find(item=>attrs.every(k=>item.getAttribute(k)===old.getAttribute(k)))
    replacement?.focus({preventScroll:true})
   }
   return ans
  }catch(e){
   if(control?.tagName==='INPUT')control.value=control.defaultValue
   if(control?.tagName==='SELECT')control.selectedIndex=[...control.options].findIndex(o=>o.defaultSelected)
   ctx.toast(e?.message||String(e),true)
  }
 }
 const q=a=>box.querySelector('[data-atg="'+a+'"]')
 // Reject malformed direct edits before the native transaction. An invalid
 // upstream connection still surfaces as a blocked node, not a stale preview.
 const patch=diff=>{
  const evaluate=['T1','T2','T3','T4','T5'].includes(n.tool)?evaluateMath:computeProof
  const liveFocus=n.tool==='T1'&&r?.focus&&ctx.scene.nodes.find(a=>a.id===src(n,ctx,'tensor'))?.tool==='T2'?{focus:r.focus}:{}
  if(r&&!r.error)evaluate(n.tool,{...c,...liveFocus,...diff},ctx.inputs||{})
  return ctx.patch(diff)
 }
 const update=(list,i,diff)=>patch({[list]:c[list].map((x,j)=>j===i?{...x,...diff}:x)})
 const updateFocus=focus=>{
  if(n.tool==='T1'&&ctx.scene.nodes.find(a=>a.id===src(n,ctx,'tensor'))?.tool==='T2'){
   const fixed=Object.fromEntries(Object.keys(c.fixed).map(x=>[x,focus[r.tensor.axes.indexOf(x)]]))
   evaluateMath('T1',{...c,focus,fixed},ctx.inputs||{})
   return ctx.patch({focus,fixed},{tensor:{focus}})
  }
  if(n.tool==='T1')return patch({focus,fixed:Object.fromEntries(Object.keys(c.fixed).map(x=>[x,focus[r.tensor.axes.indexOf(x)]]))})
  patch({focus})
 }
 const merge=(i,group)=>{
  const source=c.ports[i],dest=c.ports.find(p=>p.group===group)
  if(!dest||source.group===group)return
  if((!src(n,ctx,'d')&&source.d!==dest.d)||!same(source.domain,dest.domain))
    throw Error(source.id+' 与 '+dest.id+' 的取值域不同；请先统一档数和标签。')
  update('ports',i,{group})
 }
 const moveAxis=(i,j)=>{
  const order=[...r.order]
  order.splice(j,0,...order.splice(i,1))
  patch({order,rows:[]})
 }
 const changeAxes=axes=>{
  const columns=dims(axes.map(a=>r.before.shape[a]))
  if(!axes.length)throw Error('至少选择一个作用轴。')
  if(src(n,ctx,'matrix')||c.matrix?.[0]?.length===columns)return patch({axes,focus:[]})
  if(columns>16)throw Error('维数变大，请在参数中同时提供映射矩阵和轴序。')
  const matrix=Array.from({length:columns},(_,i)=>Array.from({length:columns},(_,j)=>+(i===j)))
  patch({axes,focus:[],matrix});ctx.toast('联合维数改变，先用同阶恒等矩阵；可撤销。')
 }
 let chosenLeg=null
 function wireLegs(left,right){
  if(r.legs.leftShape[left]!==r.legs.rightShape[right])throw Error('连接两腿时维数必须相同：当前 '+r.legs.leftShape[left]+' 与 '+r.legs.rightShape[right]+'。')
  if(c.pairs.some(([a,b])=>a===left||b===right))throw Error('请先断开已连接的腿。')
  return patch({pairs:[...c.pairs,[left,right]],order:[],focus:[]})
 }
 function action(el){
  const {atg:a,key:k,index}=el.dataset,i=Number(el.dataset.i),v=el.value
  if(el.hasAttribute('disabled')||el.dataset.suppress)return
  switch(a){
   case 'inspect':return ctx.select()
   case 'goto':return ctx.focus(k)
   case 'experiment':
    if(ctx.scene.nodes.some(x=>x.id===k))return ctx.focus(k)
    if(/^(ATG-(?:\d{2}|B[1-4])|LAB-T[1-9])$/.test(k))return ctx.openCourse(k)
    throw Error('未在本板找到 '+k+'，请核对实验 ID。')
   case 'candidate':{
    const tensor=structuredClone(r.tensor)
    delete tensor.shared
    return ctx.candidate({...defaultMath('T1'),tensor,focus:r.focus||[]},'T1')
   }
   case 'applyArray':{
    const tensor={axes:stringList(q('arrayNames').value),shape:stringList(q('arraySize').value).map(readNum),values:stringList(box.querySelector('[data-numeric]').value).map(readNum)}
    return patch({tensor,focus:[],order:[],rows:[],fixed:{}})
   }
   case 'applyValue':{
    const value=readJson(box.querySelector('[data-draft="'+k+'"]').value,k)
    if(k==='tensor'&&n.tool==='T1')return patch({tensor:value,focus:[],order:[],rows:[],fixed:{}})
    if(k==='left'||k==='right')return patch({[k]:value,focus:[],order:[],pairs:[]})
    if(k==='points'&&n.tool==='T4'&&c.mode==='measure')return patch({points:value,selection:[]})
    if(k==='tensor'||k==='matrix')return patch({[k]:value,focus:[]})
    if(k===c.solve)throw Error('此项由其它三项算出，请先改为核对四项。')
    return patch({[k]:value})
   }
   case 'tensorView':return patch({view:k})
   case 'tensorAngle':return
   case 'index':return updateFocus(stringList(v).map(readNum))
   case 'tensorCell':case 'tuple':case 'output':return updateFocus(index?index.split(',').map(Number):[])
   case 'axisRow':{
    const axis=r.tensor.axes[i],rows=r.rows.includes(axis)?r.rows.filter(k=>k!==axis):[...r.rows,axis]
    if(!rows.length){
     const replacement=r.cols[0]
     if(!replacement)throw Error('此切片只有一个自由轴。')
     rows.push(replacement)
    }
    return patch({rows})
   }
   case 'pin':{
    const fixed={...c.fixed},axis=r.tensor.axes[i]
    if(Object.hasOwn(fixed,axis))delete fixed[axis];else fixed[axis]=r.focus[i]
    return patch({fixed,rows:[]})
   }
   case 'rotate':return moveAxis(0,r.order.length-1)
   case 'sliceLayer':{
    const focus=[...r.focus];focus[i]=readNum(v)
    return updateFocus(focus)
   }
   case 'resetOrder':return patch({order:[],rows:[],fixed:{},focus:[]})
   case 'clearSlices':return patch({fixed:{},rows:[]})
   case 'cellEdit':{
    const tensor=structuredClone(r.tensor),v1=readNum(v)
    delete tensor.shared
    if(tensor.values)tensor.values[flat(r.focus,tensor.shape)]=v1
    else{
     tensor.sparse=tensor.sparse.filter(s=>!same(s.index,r.focus))
     if(v1!==0)tensor.sparse.push({index:[...r.focus],value:v1})
    }
    return patch({tensor})
   }
   case 'unbind':{
    const group=c.ports[i].group
    if(c.ports.filter(p=>p.group===group).length===1){ctx.toast('此端已经独立。拖到另一标签重绑，或在端口设置中选组。');return}
    return update('ports',i,{group:unique(c.ports.map(p=>p.group),'g')})
   }
   case 'shareAll':return patch({ports:c.ports.map(a=>({...a,group:c.ports[0].group}))})
   case 'unbindAll':return patch({ports:c.ports.map((a,i)=>({...a,group:'g'+(i+1)}))})
   case 'rename':return update('ports',i,{name:v})
   case 'domain':case 'portD':{
    const d=readNum(v)
    const ports=c.ports.map(p=>a==='domain'||p.group===c.ports[i].group?{...p,d}:p)
    return patch({ports,focus:r.focus.map((val,j)=>val<ports[j].d?val:0)})
   }
   case 'domainNames':{
    const group=r.groups[i],domain=v.trim()?v.split(/[,，]/).map(x=>x.trim()):[]
    if(domain.length&&domain.length!==group.d)throw Error(group.id+' 需要 '+group.d+' 个不同标签。')
    return patch({ports:c.ports.map(p=>{
     if(p.group!==group.id)return p
     const copy={...p}
     if(domain.length)copy.domain=domain;else delete copy.domain
     return copy
    })})
   }
   case 'group':return merge(i,v)
   case 'addPort':{
    const id=unique(c.ports.map(p=>p.id))
    return patch({ports:[...c.ports,{id,name:id,d:c.ports[0].d,group:unique(c.ports.map(p=>p.group),'g')}],focus:[...r.focus,0]})
   }
   case 'removePort':return patch({ports:c.ports.filter((_,j)=>i!==j),focus:r.focus.filter((_,j)=>i!==j)})
   case 'leg':{
    const side=Number(k),select=q(side?'legB':'legA')
    select.value=String(i)
    if(chosenLeg!==null&&chosenLeg!==side){
     chosenLeg=null
     box.querySelectorAll('[data-atg=leg]').forEach(g=>g.setAttribute('aria-pressed','false'))
     return action(q('wire'))
    }
    chosenLeg=side
    box.querySelectorAll('[data-atg=leg]').forEach(g=>g.setAttribute('aria-pressed',String(g===el)))
    return
   }
   case 'wire':return wireLegs(+q('legA').value,+q('legB').value)
   case 'cutWire':case 'unwire':return patch({pairs:c.pairs.filter((_,j)=>i!==j),focus:[],order:[]})
   case 'unwireAll':return patch({pairs:[],focus:[],order:[]})
   case 'op':return patch({op:k,order:[],focus:[]})
   case 'order':return patch({order:stringList(v).map(readNum),focus:[]})
   case 'measurePoint':{
    const ids=new Set(c.selection?.length?c.selection:r.points.map(p=>p.id))
    if(ids.has(k)){if(ids.size===1)throw Error('至少需选一个参与点。');ids.delete(k)}else ids.add(k)
    return patch({selection:[...ids]})
   }
   case 'measureAll':return patch({selection:[]})
   case 'addPoint':{
    const point={id:unique(c.points.map(p=>p.id)),x:0,y:0}
    if(r.points.some(p=>p.x===0&&p.y===0))point.x=+(r.points.reduce((m,p)=>Math.max(m,p.x),0)+Math.max(1,(r.diameter??0)/10)).toFixed(6)
    state.details.add('points');if(c.mode==='measure')state.details.add('measure-settings')
    return patch({points:[...c.points,point]})
   }
   case 'coord':return update('points',i,{[k]:v.trim()!==''&&Number.isFinite(Number(v))?Number(v):v.trim()})
   case 'lock':return update('points',i,{locked:!c.points[i].locked})
   case 'deletePoint':{
    const id=c.points[i].id
    if(r.groups?.some(g=>g.ports.includes(id)))throw Error('该点仍被共享组引用，请先调整组。')
    return patch({points:c.points.filter((_,j)=>j!==i),...(c.selection?.includes(id)?{selection:c.selection.filter(p=>p!==id)}:{})})
   }
   case 'flatten':{
    const [p,q]=r.points
    return update('points',2,{x:(p.x+q.x)/2,y:(p.y+q.y)/2})
   }
   case 'internal':{
    const id=unique(c.points.map(p=>p.id)),mean=k=>r.points.reduce((a,p)=>a+p[k],0)/r.points.length
    const points=[...c.points,{id,x:mean('x'),y:mean('y')}]
    if(src(n,ctx,'groups')){
     patch({points});ctx.toast(id+' 是独立观察点；不自动改动上游分组。可用附加组纳入测量。');return
    }
    return patch({points,groups:c.groups.map((g,i)=>i===0?{...g,ports:[...g.ports,id]}:g)})
   }
   case 'addGroup':return patch({extra:[...(c.extra||[]),{id:unique(r.groups.map(g=>g.id),'h'),ports:r.points.slice(0,2).map(p=>p.id),d:4}]})
   case 'groupD':{
    const size=r.groups.length-c.extra.length
    return update(i<size?'groups':'extra',i<size?i:i-size,{d:readNum(v)})
   }
   case 'highlight':{
    state.hull=state.hull===i?-1:i
    box.querySelector('svg[data-hull]').innerHTML=geomDrawing(c,r,geomFrame(r.points),state.hull)
    box.querySelectorAll('[data-atg=highlight]').forEach((b,j)=>b.setAttribute('aria-pressed',j===state.hull))
    return
   }
   case 'singleAxis':return changeAxes([readNum(v)])
   case 'localAxis':return changeAxes(c.axes.includes(i)?c.axes.filter(x=>x!==i):[...c.axes,i])
   case 'matrixCell':{
    const matrix=structuredClone(c.matrix);matrix[i][Number(el.dataset.j)]=readNum(v)
    return patch({matrix})
   }
   case 'swap':return patch({matrix:[[0,1],[1,0]],focus:[]})
   case 'identity':case 'project':{
    const d=dims(c.axes.map(u=>r.before.shape[u]))
    if(d>16)throw Error('矩阵过大，请手动填写映射。')
    return patch({matrix:Array.from({length:d},(_,i)=>Array.from({length:d},(_,j)=>+(i===j&&(a!=='project'||j<d-1)))),focus:[]})
   }
   case 'metricFocus':state.metric=i;return inspectMetric(box,r,i)
   case 'measureRank':return patch({measureRank:c.measureRank===false})
   case 'progress':return patch({progress:readNum(v)})
   case 'trace':return patch({trace:!c.trace})
   case 'a':case 'b':case 'p':case 'q':case 'n':case 'start':case 'end':case 'cost':case 'm':case 'epsilon':case 'source':
    return patch({[a]:['a','m','epsilon','source'].includes(a)||(['b','q'].includes(a)&&n.tool!=='T8'&&(a==='b'||n.tool==='T7'))?v.trim():readNum(v)})
   case 'series':return patch({[k]:k==='right'&&!v.trim()?null:v.trim()})
   case 'seriesCheck':return patch({check:c.check?null:{field:'left',relation:'≤',target:'0'}})
   case 'seriesCheckField':return patch({check:{...c.check,[k]:v.trim()}})
   case 'seriesView':case 'elementChecks':case 'cutBasis':return patch({[a]:v})
   case 'rule':return c.mode==='theorem'&&['plane','rank','both'].includes(v)?patch({rule:v}):undefined
   case 'operation':{
    if(v==='difference')return patch({operation:v})
    const zero=x=>Array.isArray(x)?x.map(zero):'0'
    const shapeMatch=(x,y)=>Array.isArray(y)?Array.isArray(x)&&x.length===y.length&&y.every((v,i)=>shapeMatch(x[i],v)):!Array.isArray(x)
    const input=k=>{
     const x=c[k]
     if(shapeMatch(x,r.Y))return x
     if(x==null||x.flat(Infinity).every(t=>Number(t)===0))return zero(r.Y)
     throw Error(k+' 的已有非零值与 Y 不同形；请先在完整配置中调整数组，原值已保留。')
    }
    return patch({operation:v,solve:'check',G:input('G'),L:input('L')})
   }
   case 'batchArrays':return patch(Object.fromEntries([...box.querySelectorAll('[data-batch]')].map(el=>[el.dataset.batch,readJson(el.value,el.dataset.batch)])))
   case 'reference':case 'threshold':return patch({[a]:v.trim()===''?null:readNum(v)})
   case 'double':return patch({n:r.current.n*2})
   case 'sample':return patch({n:Number(k)})
   case 'view':return patch({view:k})
   case 'scale':return patch({scale:c.scale==='linear'?'log':'linear'})
   case 'solve':{
    const changes={solve:v}
    if(c.solve!=='check')changes[c.solve]=structuredClone(r[c.solve])
    return patch(changes)
   }
   case 'cut':return patch({cut:stringList(v).map(x=>/^\d+$/.test(x)?Number(x):x)})
   case 'errorCell':{
    const data=structuredClone(r[k])
    const index=r.cells[i].index
    if(!index.length)return patch({[k]:v.trim()})
    at(data,index.slice(0,-1))[index.at(-1)]=v.trim()
    state.cell=i;return patch({[k]:data})
   }
   case 'locateCell':case 'inspectCell':{
    state.cell=a==='locateCell'?readNum(v):i
    return inspectError(box,r,state.cell)
   }
   case 'proofPick':case 'proofNode':return patch({focus:a==='proofPick'?v:k})
   case 'toggle':case 'fold':{
    const list=a==='toggle'?'removed':'collapsed',id=a==='toggle'?k:r.focus
    const prev=c[list]||[]
    return patch({[list]:prev.includes(id)?prev.filter(x=>x!==id):[...prev,id]})
   }
   case 'proofKind':case 'proofField':case 'proofTitle':{
    const prop=a==='proofKind'?'kind':a==='proofTitle'?'title':k
    return update('nodes',c.nodes.findIndex(x=>x.id===r.focus),{[prop]:v})
   }
   case 'proofCheck':case 'proofCheckField':case 'proofRequires':{
    const target=c.nodes.find(x=>x.id===r.focus),at=c.nodes.indexOf(target),next={...target}
    if(a==='proofRequires')next.requires=readJson(box.querySelector('[data-required-facts]').value,'条件键')
    else if(a==='proofCheck'&&target.check)delete next.check
    else {
     next.check={actual:null,relation:'=',target:'0',...target.check}
     if(a==='proofCheckField')next.check[k]=k==='actual'&&!v.trim()?null:v.trim()
    }
    return patch({nodes:c.nodes.map((x,j)=>j===at?next:x)})
   }
   case 'addStep':{
    const id=unique(c.nodes.map(x=>x.id),'s')
    state.details.add('proof-edit')
    return patch({nodes:[...c.nodes,{id,title:'新节点 '+id,kind:'proposition'}],focus:id})
   }
   case 'removeStep':{
    const id=r.focus,nodes=c.nodes.filter(x=>x.id!==id)
    return patch({nodes,edges:c.edges.filter(e=>e.from!==id&&e.to!==id),focus:nodes[0]?.id??'',removed:c.removed.filter(x=>x!==id),collapsed:c.collapsed.filter(x=>x!==id)})
   }
   case 'addEdge':return patch({edges:[...c.edges,{from:q('premise').value,to:r.focus,kind:q('relation').value}]})
   case 'delEdge':return patch({edges:c.edges.filter((_,j)=>i!==j)})
  }
 }
 box.addEventListener('click',e=>{
  if(!active())return
  const el=e.target.closest('button[data-atg],g[data-atg]')
  if(el){e.stopPropagation();run(()=>action(el),el)}
 })
 box.addEventListener('change',e=>{
  const el=e.target.closest('input[data-atg],select[data-atg]')
  if(el&&el.isConnected){e.stopPropagation();run(()=>action(el),el)}
 })
 box.addEventListener('dblclick',e=>e.stopPropagation())
 box.addEventListener('keydown',e=>{
  if(!active())return
  const t=e.target
  if(t.matches('input,select,textarea')||(!e.ctrlKey&&!e.metaKey&&['Enter',' ','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)))e.stopPropagation()
  if(e.key==='Enter'&&!e.isComposing&&t.matches('input')){e.preventDefault();t.blur()}
  if(e.key==='Escape'&&t.matches('input,textarea')){t.value=t.defaultValue;t.blur()}
  if((e.key==='Enter'||e.key===' ')&&t.matches('g[data-atg]')){e.preventDefault();run(()=>action(t))}
 })
 box.addEventListener('wheel',e=>{
  if(!active()||e.ctrlKey||e.metaKey)return
  const area=e.target.closest('.au-over,.au-output,.au-tuples,textarea')
  if(box.scrollHeight>box.clientHeight||area&&(area.scrollHeight>area.clientHeight||area.scrollWidth>area.clientWidth))e.stopPropagation()
 },{passive:true})
 if(!r||r.error)return
 if(n.tool==='T1'){
  handleDrag(box,'[data-drag-axis]',(i,j)=>run(()=>moveAxis(i,j)))
  const angle=q('tensorAngle'),layer=box.querySelector('[data-layer-view]')
  if(angle&&layer){
   if(state.layerAngle!=null){angle.value=state.layerAngle;layer.innerHTML=tensorLayers(r,state.layerAngle)}
   angle.addEventListener('input',()=>{state.layerAngle=Number(angle.value);layer.innerHTML=tensorLayers(r,state.layerAngle)})
  }
  const active=box.querySelector('.au-matrix button[aria-pressed=true]'),port=active?.closest('.au-over')
  if(port){
   const cell=active.getBoundingClientRect(),pane=port.getBoundingClientRect()
   const scale=port.offsetWidth?pane.width/port.offsetWidth:0
   if(scale&&cell.right>pane.right)port.scrollLeft=(cell.right-pane.right)/scale+4
   if(scale&&cell.bottom>pane.bottom)port.scrollTop=(cell.bottom-pane.bottom)/scale+4
  }
 }
 if(n.tool==='T2')handleDrag(box,'[data-drag-port]',(i,j)=>run(()=>merge(i,c.ports[j].group)))
 if(n.tool==='T3'){
  const svg=box.querySelector('.au-wires')
  if(svg)svg.addEventListener('pointerdown',e=>{
   const start=e.target.closest('g[data-atg=leg]')
   if(!active()||!start||e.button!==0)return
   const center=start.querySelector('circle').getBoundingClientRect()
   const a=svgCoords(svg,{clientX:(center.left+center.right)/2,clientY:(center.top+center.bottom)/2})
   let draft=null,target=null,dragging=false
   const move=ev=>{
    if(ev.pointerId!==e.pointerId)return
    if(!dragging&&Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<5)return
    dragging=true
    if(!draft){draft=document.createElementNS('http://www.w3.org/2000/svg','path');draft.setAttribute('class','au-draft-wire');svg.insertBefore(draft,svg.firstChild)}
    const b=svgCoords(svg,ev)
    draft.setAttribute('d','M'+a.x+' '+a.y+' C'+((a.x+b.x)/2)+' '+a.y+' '+((a.x+b.x)/2)+' '+b.y+' '+b.x+' '+b.y)
    target?.classList.remove('au-leg-target')
    const end=document.elementFromPoint(ev.clientX,ev.clientY)?.closest('g[data-atg=leg]')
    target=end&&svg.contains(end)&&end.dataset.key!==start.dataset.key?end:null
    target?.classList.add('au-leg-target')
   }
   const stop=ev=>{
    if(ev.pointerId!==e.pointerId)return
    start.onpointermove=start.onpointerup=start.onpointercancel=start.onlostpointercapture=null
    draft?.remove();target?.classList.remove('au-leg-target')
    if(dragging){
     start.dataset.suppress='1';setTimeout(()=>delete start.dataset.suppress,160)
     if(ev.type==='pointerup'&&target){
      const [left,right]=start.dataset.key==='0'?[start,target]:[target,start]
      run(()=>wireLegs(+left.dataset.i,+right.dataset.i))
     }
    }
   }
   start.setPointerCapture(e.pointerId);start.onpointermove=move
   start.onpointerup=start.onpointercancel=start.onlostpointercapture=stop
  })
 }
 if(n.tool==='T4')bindHull(box,c,r,ctx,run)
 if(n.tool==='T5')q('progress')?.addEventListener('input',e=>{box.querySelector('[data-progress-preview]').textContent=fmt(Number(e.target.value),3)})
 if(n.tool==='T6'&&box.querySelector('[data-rational]'))inspectMetric(box,r,state.metric??0)
 if(n.tool==='T7'){
  const chart=box.querySelector('[data-chart]')
  if(chart)chart.onclick=e=>run(()=>{
   const x=Math.max(0,Math.min(1,(svgCoords(chart,e).x-45)/289))
   const n=c.scale==='log'?Math.pow(2,Math.log2(c.start)+x*(Math.log2(c.end)-Math.log2(c.start))):c.start+x*(c.end-c.start)
   patch({n:Math.round(n)})
  })
 }
 if(n.tool==='T8'&&box.querySelector('[data-cell-reason]')){
  const first=r.cells.findIndex(x=>x.issues.length)
  if(first>=0||r.cells[state.cell])inspectError(box,r,first>=0?first:state.cell)
 }
}
