import {portSchema,evaluateScene,participates} from './compute.js'
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const opt=(v,t,c)=>'<option value="'+esc(v)+'"'+(v===c?' selected':'')+'>'+esc(t)+'</option>'
const kind=o=>o.shape?.join(' × ')||({scalar:'标量',matrix:'矩阵',vector:'向量',function:'函数',points:'坐标点',conditions:'条件',series:'采样序列','nn-dataset':'数据集','nn-network':'网络规格','nn-trace':'运算追踪'})[o.type]||o.type
function choices(s,n,p,r,current){
 const out=[]
 for(const o of s.nodes){
  if(o.id===n.id||o.locked)continue
  for(const q of portSchema(o,s,r).outputs.filter(x=>!x.legacy))if(p.accepts.includes(q.type)||q.type==='unknown')
   out.push([o.id+'.'+q.id,o.name+' · '+q.label+' · '+kind(q)+(q.unit?' '+q.unit:'')])
 }
 if(current&&!out.some(o=>o[0]===current))out.unshift([current,current+'（当前）'])
 return out.map(([v,t])=>opt(v,t,current)).join('')
}
export function portPanel(s,n,r=evaluateScene(s)){
 if(!participates(n))return ''
 const schema=portSchema(n,s,r)
 return (schema.scope?'<small>'+esc(schema.scope)+'</small>':'')+
 schema.inputs.map(p=>{
  const edge=s.edges.find(e=>e.kind==='data'&&e.to===n.id+'.'+p.id),current=edge?.from??''
  return '<div class="compute-bind"><label for="input-'+esc(p.id)+'">'+esc(p.label)+'</label><input data-bind-search="'+esc(p.id)+'" type="search" placeholder="搜索来源…" aria-label="搜索 '+esc(p.label)+' 来源"><select id="input-'+esc(p.id)+'" data-bind-port="'+esc(p.id)+'" aria-label="'+esc(p.label)+' 来源">'+opt('',n.broken?.includes(p.id)?'来源已丢失':'未连接 · 使用可用的本地值',current)+choices(s,n,p,r,current)+'</select></div>'
 }).join('')+
 (r.errors[n.id]?'<small class="compute-error" data-compute-error>'+esc(r.errors[n.id])+'</small>':'')+
 '<div class="atg-outputs">'+schema.outputs.filter(o=>!o.legacy).map(o=>'<small>输出：'+esc(o.label)+' · '+esc(o.available===false?'当前不可用':kind(o))+'</small>').join('')+'</div>'
}
export function computeEdgePanel(s,e,r=evaluateScene(s)){
 const [id,port]=e.to.split('.'),n=s.nodes.find(o=>o.id===id),p=n&&portSchema(n,s,r).inputs.find(x=>x.id===port)
 if(!p)return ''
 return '<small>已连接至「'+esc(p.label)+'」。数据线更新数值，视觉箭头不会。</small><label class="compute-field">更换来源<input type="search" data-bind-search="_rebind" aria-label="搜索替换来源" placeholder="搜索来源…"><select data-rebind="'+esc(e.id)+'" data-bind-port="_rebind" aria-label="更换来源">'+choices(s,n,p,r,e.from)+'</select></label>'
}
export function searchBindings(ev){
 if(ev.target.dataset.bindSearch===undefined)return
 const select=ev.target.parentElement.querySelector('select')??ev.target.nextElementSibling
 if(select?.tagName!=='SELECT')return
 const q=ev.target.value.toLowerCase().trim()
 for(const o of select.options)o.hidden=!!o.value&&!o.selected&&!o.textContent.toLowerCase().includes(q)
}
export function computePorts(s,n,r){
 if(!participates(n)||n.locked)return ''
 const {inputs,outputs}=portSchema(n,s,r)
 function item(o,i,a,role,word){
  return '<button class="port compute-port compute-'+role+'" '+(role==='input'||a.length>1?'style="top:'+((i+1)*100/(a.length+1))+'%" ':'')+'type="button" data-compute-'+role+'="'+esc(o.id)+'" title="'+word+esc(o.label)+'" aria-label="'+word+esc(o.label)+'" data-noexport></button>'
 }
 return outputs.filter(o=>!o.legacy).map((o,i,a)=>item(o,i,a,'output','使用输出：')).join('')+
 inputs.slice(0,20).map((o,i,a)=>item(o,i,a,'input','绑定输入：')).join('')
}
