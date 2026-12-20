// A finite witness explorer, not an ATG-specific solver. Entries are compared as
// the displayed Number values (no epsilon, no extrapolation over infinite rows).
import {evaluateScene} from './compute.js'
import {node,makeRoom} from './core.js'
import {matrixShape,matrixLimit} from './numeric.js'

const supported=v=>Number.isFinite(v)&&Math.abs(v)<=1e9
export function witness(rows,threshold){
 if(!supported(threshold))throw Error('请输入有限阈值，绝对值不大于 10⁹。')
 matrixShape(rows)
 if(!rows.every(r=>r.every(supported)))throw Error('每格都须是有限实数，绝对值不大于 10⁹。')
 const hits=rows.map(r=>r.map(x=>x>=threshold))
 const rowsWithout=[],failures=[],common=[]
 hits.forEach((r,i)=>{
  if(!r.some(Boolean))rowsWithout.push(i)
  r.forEach((v,j)=>{if(!v)failures.push([i,j])})
 })
 hits[0].forEach((_,j)=>{if(hits.every(r=>r[j]))common.push(j)})
 return {hits,rowsWithout,failures,common}
}

const render=(data,r)=>{
 const verdict=(condition,ok,msg)=>'<p><b>'+condition+'</b><span class="'+(ok?'yes':'no')+'">'+(ok?'成立':'不成立')+'</span><br>'+msg+'</p>'
 return '<div class="st-wrap"><table><thead><tr><th>行 / 列</th>'+data[0].map((x,j)=>'<th>'+j+'</th>').join('')+'</tr></thead><tbody>'+
 data.map((row,i)=>'<tr><th>'+i+'</th>'+row.map((x,j)=>'<td class="'+(r.hits[i][j]?'hit':'miss')+'">'+(r.hits[i][j]?'✓ ':'· ')+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
 verdict('∀ 行 ∃ 列　每行都有一项达标',!r.rowsWithout.length,r.rowsWithout.length?'第 '+r.rowsWithout.join('、')+' 行没有达标项。':'各行的一个见证列依次是 '+r.hits.map(a=>a.indexOf(true)).join('、')+'。')+
 verdict('∃ 列 ∀ 行　同一列始终达标',!!r.common.length,r.common.length?'通用列：'+r.common.join('、')+'。':'每列至少有一个未达标值。')+
 verdict('∀ 行 ∀ 列　每个值都达标',!r.failures.length,r.failures.length?'反例：第 '+r.failures[0][0]+' 行第 '+r.failures[0][1]+' 列。':'没有反例。')
}
const fromSource=(s)=>{
 const selected=s.nodes.filter(n=>s.selection.includes(n.id))
 const m=selected.find(n=>n.type==='matrix'),b=selected.find(n=>n.type==='scalar')
 const {values,errors}=evaluateScene(s)
 if((m&&errors[m.id])||(b&&errors[b.id]))throw Error('选中对象有计算错误，请先修正。')
 const rows=m?values[m.id]:[[5,2],[1,7]]
 const threshold=b?values[b.id]:4
 witness(rows,threshold)
 return {rows,threshold,origin:(m?'矩阵 '+m.id:'示例矩阵')+' / '+(b?'阈值 '+b.id:'示例阈值')}
}
function parse(el){
 const text=el.value.trim()
 const rows=text.split(/\r?\n/).map(row=>row.trim().split(/[\s,，]+/).map(v=>v===''?NaN:Number(v)))
 if(rows.length>matrixLimit||rows.some(row=>row.length>matrixLimit))throw Error('最多 '+matrixLimit+'×'+matrixLimit+' 格。')
 return rows
}
export function showWitness(ctx){
 const source=ctx.scene()
 let seed
 try{seed=fromSource(source)}catch(err){return ctx.toast(err.message,true)}
 const dialog=document.createElement('dialog')
 dialog.id='atg-witness'
 dialog.innerHTML='<header><b>量词实验 · 谁能一直达标？</b><button data-close>关闭 ×</button></header>'+
 '<article><p>一行代表一次试验，一列代表一种方案。先试着让每行都有方案达标，但没有一种方案次次达标。只改一个格子，再试试能不能让第二句话也成立。</p>'+
 '<small class="st-origin"></small><div class="st-edit-witness"><label>每行一组，用空格分隔<textarea data-matrix rows="3" spellcheck="false" maxlength="12000"></textarea></label>'+
 '<label>达标下限 ≥<input data-cutoff type="number" step="any" min="-1000000000" max="1000000000"></label></div>'+
 '<output aria-live="polite"></output><small>行列编号从 0 起。✓ 达标。只比较这张表的有限数值，不证明任何极限。最多 '+matrixLimit+'×'+matrixLimit+' 格。</small>'+
 '<p><button class="primary" data-save>作为新矩阵和阈值放回白板</button></p>'+
 '<small>只读打开时的快照，不覆盖来源。下次框选矩阵和数值，再从「表达工具」重开。也可比较不同批次的质量指标、不同规模的耗时或分组成绩。</small></article>'
 const rows=dialog.querySelector('[data-matrix]'),cutoff=dialog.querySelector('[data-cutoff]'),save=dialog.querySelector('[data-save]'),out=dialog.querySelector('output')
 dialog.querySelector('.st-origin').textContent=seed.origin+' · 独立试算'
 rows.value=seed.rows.map(r=>r.join(' ')).join('\n');cutoff.value=seed.threshold
 function refresh(){
  try{
   const matrix=parse(rows),threshold=cutoff.valueAsNumber
   const result=witness(matrix,threshold)
   out.innerHTML=render(matrix,result);save.disabled=false
   return {matrix,threshold}
  }catch(err){out.textContent=err.message;save.disabled=true}
 }
 dialog.addEventListener('input',refresh)
 dialog.querySelector('[data-close]').onclick=()=>dialog.close()
 save.onclick=()=>{
  const data=refresh();if(!data)return
  if(ctx.scene().docId!==source.docId)return ctx.toast('白板已切换，请重新打开量词实验。',true)
  try{
   const pair=[]
   ctx.update(s=>{
    const box=makeRoom(s,{x:0,y:0,w:600,h:230})
    const a=node('matrix',box.x,box.y,{name:'候选读数 · 独立快照',rows:data.matrix})
    let i=1
    while(s.nodes.some(n=>n.symbol==='cutoff'+i))i++
    const b=node('scalar',box.x+310,box.y,{name:'达标下限 · 独立快照',symbol:'cutoff'+i,source:String(data.threshold)})
    pair.push(a.id,b.id);s.nodes.push(a,b);s.selection=[...pair]
   })
   if(!pair.length)return ctx.toast('白板正忙，请结束编辑后再保存。',true)
   dialog.close();ctx.fit(pair,1);ctx.toast('已放入两个独立对象，框选后可重新试算。')
  }catch(err){ctx.toast(err.message,true)}
 }
 dialog.onclose=()=>dialog.remove()
 document.body.appendChild(dialog);dialog.showModal();refresh()
}
