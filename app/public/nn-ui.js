/** Native whiteboard cards. All training numbers come from the computed state.
 *  Controls emit commands; this renderer cannot change the document or contact
 *  Python on its own. A single config replacement is one whiteboard edit. */
const escaped=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const esc=escaped
const activations={linear:'线性',relu:'ReLU',tanh:'Tanh',sigmoid:'Sigmoid',softmax:'Softmax'}
const losses={mse:'均方误差 · MSE',bce:'二元交叉熵 · BCE',crossEntropy:'多类交叉熵 · CE'}
const opt=(map,value)=>Object.entries(map).map(([id,name])=>'<option value="'+esc(id)+'"'+(id===value?' selected':'')+'>'+esc(name)+'</option>').join('')
const metric=x=>Number.isFinite(x)?Number(x.toPrecision(6)).toString():'—'
const kindNames={dataset:'数据集','nn-dataset':'数据集','nn-model':'网络结构','nn-network':'网络结构','nn-trace':'计算轨迹','nn-history':'训练记录',scalar:'标量',vector:'向量',matrix:'矩阵',series:'采样序列',points:'点集',conditions:'条件',unknown:'未就绪',tensor:'张量'}
const limits={bytes:65536,rows:96,width:16,layers:6,params:192}
const err=message=>{throw new Error(message)}
const line=message=>'<p class="nn-note">'+esc(message)+'</p>'
const message=(value,kind='')=>value?'<p role="status" class="nn-state '+kind+'">'+esc(value)+'</p>':''
const button=(kind,label,cls='',disabled=false)=>'<button type="button" data-nn-action="'+kind+'" data-cursor-slider="'+kind+'" class="'+cls+'"'+(disabled?' disabled':'')+'>'+esc(label)+'</button>'
const field=(label,control)=>'<label class="nn-field"><span>'+esc(label)+'</span>'+control+'</label>'
const number=(id,val,min,max,step=1)=>'<input type="number" name="'+id+'" data-cursor-slider="'+id+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(val)+'" required>'
const select=(id,map,val)=>'<select name="'+id+'" data-cursor-slider="'+id+'">'+opt(map,val)+'</select>'
const toJSON=value=>{try{return JSON.stringify(value)??''}catch{return ''}}
const arr=x=>Array.isArray(x)?x:[]
const dset=n=>n.config??{}
const bounded=(input,min,max,integer)=>Number.isFinite(input)&&input>=min&&input<=max&&(!integer||Number.isInteger(input))
const dec=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const safeNumeric=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e6
function matrix(x,name,width=limits.width){
 if(!Array.isArray(x)||x.length<1||x.length>limits.rows||!Array.isArray(x[0])||x[0].length<1||x[0].length>width||
 !x.every(row=>Array.isArray(row)&&row.length===x[0].length&&row.every(safeNumeric)))err(name+'须为等宽有限数值表，且行列及数值大小在工具支持范围内')
 return x
}
export function validateDatasetDraft(raw){
 if(!raw||Array.isArray(raw)||typeof raw!=='object')err('请输入带 features、targets 和 split 的数据对象')
 const features=matrix(raw.features,'特征'), targets=matrix(raw.targets,'标签')
 const split=raw.split
 if(!Array.isArray(split)||features.length!==targets.length||features.length!==split.length||split.some(x=>!['train','validation'].includes(x))||!split.includes('train'))
  err('特征、标签与集合的行数须一致；集合填 train 或 validation，至少一行用于训练')
 return {features,targets,split}
}
function csvCells(line,index){
 // Single-line fields only: valid here because values have no multiline form.
 const values=[]
 for(let i=0;;){
  let value='', closed=false
  while(i<line.length&&line[i]===' ')i++
  if(line[i]==='"'){
   for(i++;i<line.length;++i){
    if(line[i]==='"'){
     if(line[i+1]==='"'){value+='"';i++;continue}
     i++;closed=true;break
    }
    value+=line[i]
   }
   if(!closed)err('CSV 第 '+index+' 行引号没有闭合')
   while(i<line.length&&line[i]===' ')i++
   if(i<line.length&&line[i]!==',')err('CSV 第 '+index+' 行分隔符有误')
  }else{
   let e=line.indexOf(',',i);if(e<0)e=line.length
   value=line.slice(i,e);i=e
   if(value.includes('"'))err('CSV 第 '+index+' 行引号位置有误')
  }
  values.push(value.trim())
  if(values.length>2*limits.width+1)err('CSV 列过多')
  if(i>=line.length)return values
  i++
 }
}
export function parseDataset(text){
 if(typeof text!=='string'||text.length>limits.bytes||new TextEncoder().encode(text).length>limits.bytes)
  err('数据须为不超过 64 KiB 的 UTF-8 文本')
 if(/[\u0000\uFFFD]/.test(text))err('请以 UTF-8 编码保存，且不要包含空字节')
 const raw=text.replace(/^\uFEFF/,'').trim()
 if(!raw)err('请输入样本数据')
 if(raw.startsWith('{')){
  let doc;try{doc=JSON.parse(raw)}catch{err('JSON 格式有误，请检查逗号和括号')}
  return validateDatasetDraft(doc)
 }
 const lines=raw.split(/\r\n?|\n/)
 if(lines.length<2||lines.length>limits.rows+1)err('CSV 需要一行表头，后接 1–'+limits.rows+' 行样本')
 const head=csvCells(lines[0],1).map(c=>c.toLowerCase())
 const splitIndex=head.indexOf('split'), x=head.map((c,i)=>/^x\d+$/.test(c)?i:-1).filter(i=>i>=0), y=head.map((c,i)=>/^y\d+$/.test(c)?i:-1).filter(i=>i>=0)
 if(splitIndex<0||!x.length||!y.length||x.length+y.length+1!==head.length||new Set(head).size!==head.length)
  err('CSV 表头请写 x1,x2,y1,split；所有特征列以 x 开头，标签列以 y 开头，集合为 split')
 const data={features:[],targets:[],split:[]}
 for(let i=1;i<lines.length;i++){
  const cells=csvCells(lines[i],i+1)
  if(cells.length!==head.length)err('CSV 第 '+(i+1)+' 行的列数与表头不符')
  const get=index=>{
   const cell=cells[index], n=Number(cell)
   if(cell.length>40||!dec.test(cell)||!safeNumeric(n))err('CSV 第 '+(i+1)+' 行有空白、非数值或超限数据')
   return n
  }
  data.features.push(x.map(get));data.targets.push(y.map(get));data.split.push(cells[splitIndex].toLowerCase())
 }
 return validateDatasetDraft(data)
}
function dataCSV({features=[],targets=[],split=[]}){
 const header=[...(features[0]??[0]).map((_,i)=>'x'+(i+1)),...(targets[0]??[0]).map((_,i)=>'y'+(i+1)),'split']
 return [header.join(','),...features.map((row,i)=>[...row,...(targets[i]??[]),split[i]??'train'].join(','))].join('\n')
}
function subsetDescription(d){
 const split=arr(d.split), train=split.filter(s=>s==='train').length
 return '<div class="nn-kpis"><span>训练<b>'+train+'</b></span><span>验证<b>'+(split.length-train)+'</b></span><span>特征 × 标签<b>'+arr(d.features?.[0]).length+' × '+arr(d.targets?.[0]).length+'</b></span></div>'
}
function tableRows(d){
 if(!d.features?.length)return ''
 return '<div class="nn-table"><table aria-label="样本预览"><thead><tr><th>样本</th><th>输入 x</th><th>目标 y</th><th>集合</th></tr></thead><tbody>'+d.features.slice(0,8).map((values,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(values.map(metric).join(', '))+'</td><td>'+esc(arr(d.targets?.[i]).map(metric).join(', '))+'</td><td><span class="nn-badge '+(d.split[i]==='validation'?'validation':'')+'">'+(d.split[i]==='train'?'训练':'验证')+'</span></td></tr>').join('')+'</tbody></table></div>'+(d.features.length>8?line('预览前 8 行；端口输出完整数据。'):'')
}
function distribution(d){
 const labels=arr(d.targets)
 const columns=arr(d.features?.[0]).slice(0,20).map((_,i)=>{
  const values=arr(d.features).map(v=>v[i]).filter(Number.isFinite)
  if(!values.length)return ''
  const low=Math.min(...values),high=Math.max(...values),avg=values.reduce((a,b)=>a+b,0)/values.length
  return '<span><b>x'+(i+1)+'</b> '+metric(low)+'～'+metric(high)+' · 均值 '+metric(avg)+'</span>'
 }).join('')
 let target=''
 if(labels[0]?.length===1){
  const counts=new Map()
  for(const row of labels){const val=row[0];counts.set(val,(counts.get(val)??0)+1)}
  if(counts.size<=12)target='<div class="nn-labels">'+[...counts].sort(([a],[b])=>a-b).map(([val,count])=>'<span><b>y='+metric(val)+'</b> '+count+' 条</span>').join('')+'</div>'
 }
 return columns?'<details class="nn-details"><summary>数据分布 · 范围和均值</summary><div class="nn-labels">'+columns+'</div>'+target+'</details>':''
}
function dataset(n,c){
 const d=dset(n), state=rawState(n,c), value=Array.isArray(state.features)?state:d, f=arr(d.features)
 const bindings=arr(c.scene?.edges).filter(e=>e.kind==='data'&&[n.id+'.features',n.id+'.targets'].includes(e.to))
 const incoming=bindings.map(e=>e.to.endsWith('.features')?'特征':'标签').join('、')
 const sourceNote=incoming?'已连接 '+incoming+'矩阵。编辑器只保存本地替代值和集合标记；连接优先。':''
 return message(c.computed?.errors?.[n.id],'nn-error')+(incoming?line(sourceNote):'')+subsetDescription(value)+tableRows(value)+distribution(value)+'<details class="nn-details" data-nn-editor'+(f.length?'':' open')+'><summary>编辑样本 / 导入 CSV 或 JSON</summary>'+
 '<p class="nn-note">标签与特征必须是有限数字。验证行不参与参数更新。CSV 用 <code>x1,x2,y1,split</code> 表头，集合填 <code>train</code> 或 <code>validation</code>。</p>'+
 '<textarea spellcheck="false" aria-label="数据集 CSV 或 JSON" data-nn-dataset data-cursor-slider="dataset">'+esc(dataCSV(d))+'</textarea>'+
 '<div class="nn-row">'+button('saveDataset','应用样本','nn-primary')+'<label class="nn-file" tabindex="0">导入文件<input type="file" accept=".csv,.json,.txt,text/csv,application/json" aria-label="选择样本文件" data-nn-file></label></div><p class="nn-note" data-nn-filename></p></details>'
}
function layerColor(l,isInput,isOutput){
 if(isInput)return {fill:'#eff6ff',stroke:'#2563eb',text:'#1d4ed8'}
 if(isOutput)return {fill:'#ecfdf5',stroke:'#059669',text:'#047857'}
 if(l.activation==='relu'||l.activation==='tanh')return {fill:'#f5f3ff',stroke:'#7c3aed',text:'#6d28d9'}
 return {fill:'#f0fdfa',stroke:'#0d9488',text:'#0f766e'}
}
function countParams(d){
 let prev=Number(d.inputSize)||0,total=0
 for(const l of arr(d.layers)){const sz=Number(l.size)||0;total+=(prev+1)*sz;prev=sz}
 return total
}
function networkDiagram(d){
 const layers=arr(d.layers)
 const cols=[{size:Math.max(1,Number(d.inputSize)||1),label:'输入 x',sub:'特征'},...layers.map((l,i)=>({
  size:Math.max(1,Number(l.size)||1),
  label:i===layers.length-1?'输出':'层 '+(i+1),
  sub:activations[l.activation]??l.activation,
  activation:l.activation
 }))]
 const params=countParams(d)
 const flow=cols.map(c=>c.size).join(' → ')
 const W=360,H=168,padX=42,topY=24,botY=128
 const spanX=cols.length>1?(W-padX*2)/(cols.length-1):0
 const coords=cols.map((col,ci)=>{
  const cx=cols.length>1?padX+ci*spanX:W/2
  const capped=col.size>6
  const visible=capped?5:col.size
  const gap=visible>1?Math.min(24,(botY-topY)/(visible-1)):0
  const startY=(topY+botY)/2-(visible-1)*gap/2
  const pts=Array.from({length:visible},(_,i)=>({x:cx,y:startY+i*gap}))
  return {col,ci,cx,pts,capped,isInput:ci===0,isOutput:ci===cols.length-1}
 })
 const lines=[]
 for(let ci=0;ci<coords.length-1;ci++){
  const a=coords[ci].pts,b=coords[ci+1].pts
  const density=a.length*b.length
  const op=density<=8?'0.34':density<=20?'0.22':'0.14'
  for(const p of a)for(const q of b){
   lines.push('<line x1="'+p.x.toFixed(1)+'" y1="'+p.y.toFixed(1)+'" x2="'+q.x.toFixed(1)+'" y2="'+q.y.toFixed(1)+'" stroke="#64748b" stroke-opacity="'+op+'" stroke-width="1.2"/>')
  }
 }
 const nodes=coords.map(({col,cx,pts,capped,isInput,isOutput})=>{
  const c=layerColor(col,isInput,isOutput)
  const r=pts.length>=5?8:pts.length>=3?9.5:11
  const dots=pts.map(p=>'<circle cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="'+r+'" fill="'+c.fill+'" stroke="'+c.stroke+'" stroke-width="2"/>').join('')
  const ell=capped?'<text x="'+cx.toFixed(1)+'" y="'+(botY+4)+'" text-anchor="middle" font-size="12" fill="'+c.text+'">⋯</text>':''
  const count='<text x="'+cx.toFixed(1)+'" y="15" text-anchor="middle" font-size="10.5" font-weight="700" fill="'+c.text+'">'+col.size+'</text>'
  const foot='<text x="'+cx.toFixed(1)+'" y="147" text-anchor="middle" font-size="10.5" font-weight="650" fill="#334155">'+esc(col.label)+'</text>'+
   '<text x="'+cx.toFixed(1)+'" y="160" text-anchor="middle" font-size="9.5" fill="#64748b">'+esc(col.sub)+'</text>'
  return dots+ell+count+foot
 }).join('')
 return '<div class="nn-net-hero" aria-label="网络结构 '+esc(flow)+'"><div class="nn-net-meta"><strong class="nn-net-flow">'+esc(flow)+'</strong><span class="nn-net-pills"><span>'+layers.length+' 层</span><span>'+params+' 参数</span></span></div><svg class="nn-net-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="全连接网络拓扑 '+esc(flow)+'">'+lines.join('')+nodes+'</svg></div>'
}
function layerRow(l,i,total){
 return '<div class="nn-layer" data-nn-layer><b>层 '+(i+1)+'</b>'+field('宽度',number('width-'+i,l.size,1,limits.width))+field('激活',select('act-'+i,activations,l.activation))+
 '<span class="nn-order">'+[['layerUp','↑','上移',i===0],['layerDown','↓','下移',i===total-1],['layerRemove','×','移除此层',total===1]].map(([action,t,word,disable])=>'<button type="button" data-nn-action="'+action+'" data-layer-index="'+i+'" aria-label="第 '+(i+1)+' 层 '+word+'" title="'+word+'"'+(disable?' disabled':'')+'>'+t+'</button>').join('')+'</span></div>'
}
function network(n,c){
 const d=dset(n), layers=arr(d.layers)
 return networkDiagram(d)+
 '<details class="nn-details" data-nn-editor'+(layers.length?'':' open')+'><summary>编辑网络层与激活</summary>'+
 '<div class="nn-row">'+field('输入维数',number('inputSize',d.inputSize??1,1,limits.width))+'<span class="nn-note">每层先算 Wx + b，再应用激活。</span></div>'+
 '<div class="nn-layers" data-nn-layers>'+layers.map((l,i)=>layerRow(l,i,layers.length)).join('')+'</div>'+
 '<div class="nn-row">'+button('layerAdd','＋ 添加 Dense 层','',layers.length>=limits.layers)+button('saveNetwork','应用结构','nn-primary')+'</div></details>'
}
function lossChart(history){
 const rows=arr(history).filter(r=>Number.isFinite(r.step)&&Number.isFinite(r.trainingLoss)), values=rows.flatMap(r=>[r.trainingLoss,r.validationLoss]).filter(Number.isFinite)
 if(values.length===0)return ''
 const xMin=Math.min(...rows.map(r=>r.step)),xMax=Math.max(...rows.map(r=>r.step)),low=Math.min(...values),high=Math.max(...values)
 const x=t=>30+(xMin===xMax?147:(t-xMin)/(xMax-xMin)*294)
 const y=t=>10+(high===low?32:(high-t)/(high-low)*64)
 const paths=['trainingLoss','validationLoss'].map((key,i)=>{
  const s=rows.filter(r=>Number.isFinite(r[key]))
  if(!s.length)return ''
  const coords=s.map(r=>x(r.step).toFixed(1)+','+y(r[key]).toFixed(1)).join(' ')
  return '<g class="nn-line-'+i+'"><polyline fill="none" stroke="currentColor" stroke-width="2" points="'+coords+'"></polyline><circle fill="currentColor" r="3.5" cx="'+x(s.at(-1).step)+'" cy="'+y(s.at(-1)[key])+'"/></g>'
 }).join('')
 return '<div class="nn-loss-chart"><div><span class="nn-line-0">● 训练损失</span> <span class="nn-line-1">● 验证损失</span></div><svg role="img" aria-label="训练与验证损失随步数变化" viewBox="0 0 342 93"><path d="M30 10V74H324 M30 42H324 M30 10H324" fill="none" stroke="#d6e1e8" stroke-width="1"/><text x="26" y="14" text-anchor="end">'+metric(high)+'</text><text x="26" y="76" text-anchor="end">'+metric(low)+'</text><text x="30" y="89">'+xMin+'</text><text x="324" y="89" text-anchor="end">'+xMax+' 步</text>'+paths+'</svg></div>'
}
function seriesPreview(lines){
 const valid=lines.slice(0,10).filter(l=>Array.isArray(l.points)).map(l=>({label:l.label,points:l.points.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))})).filter(l=>l.points.length)
 if(!valid.length)return ''
 return '<div class="nn-labels">'+valid.map(l=>'<span><b>'+esc(l.label)+'</b> '+esc(l.points.map(p=>metric(p[1])).join(' → '))+'</span>').join('')+'</div>'
}
const rawState=(n,c)=>c.computed?.states?.[n.id]??c.computed?.values?.[n.id]??{}
function trainer(n,c){
 const d=dset(n), state=rawState(n,c), s=d.settings??{}, history=arr(state.history), last=history.at(-1), live=c.toolContext?.nnStatus??{}, status=live.status??state.status??'', running=['running','pending','pausing','busy'].includes(status)
 const canPause=['running','pausing'].includes(status)
 const step=Number.isFinite(state.step)?state.step:null
 const preRun=!live.status&&!state.error&&['WAITING','NOT_READY'].includes(c.computed?.results?.[n.id]?.error?.code)
 return '<div class="nn-kpis"><span>训练步<b data-nn-step>'+esc(step??'—')+'</b></span><span>训练损失<b data-nn-training-loss>'+esc(metric(last?.trainingLoss))+'</b></span><span>验证损失<b data-nn-validation-loss>'+esc(metric(last?.validationLoss))+'</b></span></div>'+
 '<div class="nn-row">'+button('inspect','仅计算','',running)+button('step','训练 1 步','nn-primary',running)+button('run','连续训练','',running)+button('pause','暂停','',!canPause)+button('reset','重置','',running)+'</div>'+
 message(live.message??state.message??state.error?.message??c.computed?.errors?.[n.id]??(running?'正在等待 PyTorch…':step===null?'连接数据集与网络结构，再运行。训练在独立服务中执行。':''),!preRun&&(status==='error'||state.error||c.computed?.errors?.[n.id])?'nn-error':'')+
 (state.traceStale?line('观察样本已变化；点「仅计算」刷新，权重不会更新。'):'')+(state.input?.settings?.learningRate!==undefined&&state.input.settings.learningRate!==s.learningRate?line('实际学习率 '+metric(state.input.settings.learningRate)+' · 采用绑定标量'):'')+
 '<details class="nn-details"'+(!history.length?' open':'')+'><summary>训练设置与样本定位</summary><fieldset class="nn-fields"'+(running?' disabled':'')+'>'+
 field('学习率',number('learningRate',s.learningRate??0.1,0.000001,1,'any'))+
 field('优化器',select('optimizer',{sgd:'SGD',adam:'Adam'},s.optimizer??'sgd'))+
 field('损失',select('loss',losses,s.loss??'mse'))+
 field('随机种子',number('seed',s.seed??1,0,2147483647))+
 field('查看样本（从 1 开始）',number('sample',1+(d.sampleIndex??0),1,limits.rows))+
 field('连续训练 · 每批步数',number('runSteps',d.runSteps??10,1,25))+
 '</fieldset><div class="nn-row">'+button('saveTrainer','应用设置','',running)+'<span class="nn-note">连续训练会按批运行，直到暂停。验证损失不参与训练。</span></div></details>'
}
function readingSparkline(readings){
 const pts=arr(readings).map(r=>r.value).filter(v=>typeof v==='number'&&Number.isFinite(v))
 if(pts.length<2)return ''
 const lo=Math.min(...pts),hi=Math.max(...pts),span=hi-lo||1,W=130,H=28,pad=4
 const xy=pts.map((v,i)=>[(pad+(i/(pts.length-1))*(W-pad*2)).toFixed(1),(H-pad-((v-lo)/span)*(H-pad*2)).toFixed(1)])
 return '<svg class="nn-spark" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="已记录读数趋势"><polyline fill="none" stroke="#0d9488" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="'+xy.map(p=>p.join(',')).join(' ')+'"/><circle cx="'+xy.at(-1)[0]+'" cy="'+xy.at(-1)[1]+'" r="2.6" fill="#0d9488"/></svg>'
}
function numericPreview(value){
 if(typeof value==='number')return '<div class="nn-scalar-stage"><output class="nn-scalar">'+esc(metric(value))+'</output></div>'
 if(Array.isArray(value)&&value.length>0&&value.every(row=>Array.isArray(row)&&row.every(v=>typeof v==='number'))){
  const clipped=value.length>12||value.some(r=>r.length>12)
  const slice=value.slice(0,12).map(r=>r.slice(0,12))
  const maxAbs=Math.max(0,...slice.flat().map(Math.abs))||1
  const tint=v=>{
   if(!Number.isFinite(v)||v===0)return ''
   const a=(0.05+Math.min(1,Math.abs(v)/maxAbs)*0.22).toFixed(3)
   return v>0?' style="background:rgba(37,99,235,'+a+');color:#1e3a8a"':' style="background:rgba(220,38,38,'+a+');color:#991b1b"'
  }
  return '<span class="nn-shape">'+value.length+' × '+value[0].length+(clipped?' · 前 12 × 12 项':'')+'</span><div class="nn-table"><table class="nn-heat-table" aria-label="矩阵数值"><tbody>'+
   slice.map(row=>'<tr>'+row.map(v=>'<td'+(v===0?' class="is-zero"':'')+tint(v)+'>'+esc(metric(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
 }
 if(Array.isArray(value)&&value.every(v=>typeof v==='number')){
  const shown=value.slice(0,20),hasNeg=shown.some(v=>v<0),maxAbs=Math.max(0,...shown.map(Math.abs))||1
  const bars=shown.length?'<div class="nn-vec-bars" aria-hidden="true">'+shown.map((v,i)=>{
   const pct=Math.min(100,(Math.abs(v)/maxAbs)*100)
   if(hasNeg){
    const half=(pct/2).toFixed(1)
    return '<div class="nn-vec-row"><span class="nn-vec-idx">'+i+'</span><span class="nn-vec-track is-bi"><i class="'+(v<0?'is-neg':'is-pos')+'" style="'+(v<0?'right:50%;width:'+half+'%':'left:50%;width:'+half+'%')+'"></i><b class="nn-zero-line"></b></span><span class="nn-vec-num">'+esc(metric(v))+'</span></div>'
   }
   return '<div class="nn-vec-row"><span class="nn-vec-idx">'+i+'</span><span class="nn-vec-track"><i class="is-pos" style="left:0;width:'+pct.toFixed(1)+'%"></i></span><span class="nn-vec-num">'+esc(metric(v))+'</span></div>'
  }).join('')+'</div>':''
  return '<span class="nn-shape">'+value.length+' 个分量</span>'+bars+'<code class="nn-vector">['+esc(value.slice(0,24).map(metric).join(', '))+(value.length>24?', …':'')+']</code>'
 }
 if(value===undefined||value===null)return '<span class="nn-note">没有可读值。</span>'
 const json=toJSON(value)
 return '<pre class="nn-json">'+esc(json.slice(0,3500))+(json.length>3500?'…':'')+'</pre>'
}
function stageList(trace,direction){
 const list=arr(trace?.layers)
 if(!trace||!list.length)return []
 const loss={label:'损失 L',note:'当前样本的损失；从损失开始沿实际梯度回溯。',value:trace.loss}
 if(direction==='backward')return [loss,...list.flatMap((layer,i)=>[
  {label:'层 '+(i+1)+' · ∂L/∂W, ∂L/∂b',note:'反向传播给出的参数梯度。不等同于优化器最终更新量。',value:layer.weightGradient,second:layer.biasGradient,firstName:'∂L/∂W',secondName:'∂L/∂b'},
  {label:'层 '+(i+1)+' · ∂L/∂z',note:'损失对激活前数值 z 的梯度。'+(arr(layer.reluKinks).length?' 第 '+layer.reluKinks.map(j=>j+1).join('、')+' 个分量的 ReLU 在 z=0 不可微；这里用 PyTorch 的反向约定。':''),value:layer.preactivationGradient},
  {label:'层 '+(i+1)+' · ∂L/∂a',note:'损失对本层激活输出的梯度。',value:layer.activationGradient}
 ]).reverse(),{label:'输入 · ∂L/∂x',note:'当前样本输入相对于损失的梯度。',value:trace.inputGradient}]
 return [{label:'输入 x',note:'这是训练器当前选择的样本，不是平均梯度。',value:trace.input},
  ...list.flatMap((layer,i)=>[
   {label:'层 '+(i+1)+' · Wx + b',note:'仿射变换，尚未应用激活函数。',value:layer.preactivation},
   {label:'层 '+(i+1)+' · 激活',note:'应用该层激活后的向量；会作为下一层输入。',value:layer.activation}
  ]),
  {label:'输出 ŷ',note:'模型对这个样本的输出；目标值用于计算损失。',value:trace.output,second:trace.target,firstName:'模型输出',secondName:'目标值'},loss]
}
const graphViews=new Map()
const graphKey=(n,c)=>c.scene?.docId+':'+n.id
function graph(n,c){
 const config=graphViews.get(graphKey(n,c))??dset(n), state=rawState(n,c), trace=state.trace??(state.layers?state:null)
 const deps=arr(state.dependencies), direction=config.direction==='backward'?'backward':'forward'
 const stages=stageList(trace,direction)
 const stage=Math.min(stages.length-1,Math.max(0,Number.isInteger(config.stage)?config.stage:0)), active=stages[stage]
 const directions=['forward','backward'].map(k=>'<button type="button" data-nn-direction="'+k+'" data-cursor-slider="direction-'+k+'" aria-pressed="'+(direction===k)+'">'+(k==='forward'?'前向计算':'反向求导')+'</button>').join('')
 const sources=deps.length?'<div class="nn-deps">'+deps.slice(0,12).map(d=>'<div><strong>'+esc(d.fromName??d.from)+'</strong><span aria-hidden="true">→</span><strong>'+esc(d.toName??d.to)+'</strong>'+(typeof d.value==='number'?'<code>'+esc(metric(d.value))+'</code>':'')+'</div>').join('')+'</div>':''
 if(!active)return sources+line(deps.length?'上面是白板真实数据连接。连接训练轨迹端口并运行训练器，可逐步查看实际的前向计算和反向梯度。':'将训练器的计算轨迹接到左侧输入端口。也可查看白板中的现有数据依赖。')+message(state.issue??c.computed?.errors?.[n.id],'nn-error')
 const stateLabel=trace.phase==='after'?'本步更新后的参数':trace.phase==='before'?'本步更新前的参数':'当前记录的参数'
 return '<div class="nn-row nn-graph-head">'+directions+'<span class="nn-badge">步 '+esc(trace.step??'—')+'</span></div>'+line(stateLabel+' · '+(Number.isInteger(trace.sampleIndex)?'样本 '+(trace.sampleIndex+1)+(trace.split==='validation'?'（验证）':trace.split==='train'?'（训练）':''):'单个样本'))+
 '<div class="nn-stages" aria-label="计算步骤">'+stages.map((s,i)=>'<button type="button" data-nn-stage="'+i+'" data-cursor-slider="stage-'+i+'" aria-pressed="'+(i===stage)+'" title="'+esc(s.label)+'">'+esc(s.label)+'</button>').join('<i aria-hidden="true">→</i>')+'</div>'+
 '<div class="nn-readout" data-nn-graph-readout><strong>'+esc(active.label)+'</strong>'+line(active.note)+
 (active.firstName?'<b class="nn-readout-label">'+esc(active.firstName)+'</b>':'')+numericPreview(active.value)+
 (active.second!==undefined?'<b class="nn-readout-label">'+esc(active.secondName)+'</b>'+numericPreview(active.second):'')+'</div>'+
 (sources?'<details class="nn-details"><summary>白板数据连接 · '+deps.length+'</summary>'+sources+'</details>':'')
}
function probe(n,c){
 const d=dset(n), st=rawState(n,c), rec=c.computed?.results?.[n.id]??{}
 const value=Object.hasOwn(st,'value')?st.value:(rec.ok?rec.value:typeof st==='object'?undefined:st)
 const kind=st.type??rec.type, type=kindNames[kind]??kind??'未连接', source=st.source
 const error=st.error?.message??c.computed?.errors?.[n.id]
 const parent=typeof source==='string'?c.scene?.nodes?.find(x=>source===x.id||source.startsWith(x.id+'.')):null
 return '<div class="nn-row"><span class="nn-badge">'+esc(type)+'</span>'+(st.unit?'<span class="nn-badge">'+esc(st.unit)+'</span>':'')+
 (source?'<span class="nn-origin">'+esc(parent?parent.name+' · '+source.slice(parent.id.length+1):typeof source==='object'?source.label??source.from??((source.name??'输入端口')+(source.port?' · '+source.port:'')):source)+'</span>':'')+'</div>'+
 message(error,error?'nn-error':'')+'<div class="nn-readout" data-nn-probe-value>'+numericPreview(value)+readingSparkline(n.readings)+'</div>'+
 lossChart(st.history)+(Array.isArray(st.history)&&st.history.some(h=>h.points)?seriesPreview(st.history):'')+
 '<div class="nn-row">'+button('captureProbe','记一次读数','',!(Number.isFinite(value)||Array.isArray(value)&&value.length>0&&value.length<=20&&value.every(Number.isFinite)))+
 (n.readings?.length?'<small>已记录 '+n.readings.length+' 次</small>':'')+'</div>'+
 (n.readings?.length?'<details class="nn-details"><summary>已记录读数</summary><div class="nn-deps">'+n.readings.slice().reverse().map(row=>
  '<div><span>'+esc(row.source)+(row.path?' · '+esc(row.path):'')+' · r'+esc(row.revision)+'</span><code>'+esc(Array.isArray(row.value)?row.value.map(metric).join(', '):metric(row.value))+'</code></div>').join('')+
  '</div>'+button('clearProbe','清空记录')+'</details>':'')+'<details class="nn-details"'+(value===undefined?' open':'')+'><summary>字段或下标</summary>'+
 '<div class="nn-row">'+field('路径','<input type="text" name="path" maxlength="120" spellcheck="false" data-cursor-slider="path" placeholder="layers.0.biasGradient" value="'+esc(d.path??'')+'">')+
 button('saveProbe','应用路径')+'</div>'+line('留空观察整个值。点号分隔，各下标从 0 开始；探针不改动上游。')+'</details>'
}
const renderers={nnDataset:dataset,nnNetwork:network,nnTrainer:trainer,nnGraph:graph,nnProbe:probe}
function emit(host,n,c,kind,config){
 host.dispatchEvent(new CustomEvent('cogboard:nn-action',{bubbles:true,detail:{nodeId:n.id,docId:c.scene.docId,kind,...(config!==undefined?{config}:{})}}))
}
function readSettings(host,n){
 const r=name=>host.querySelector('[name="'+name+'"]')
 const val=(name,a,b,int)=>{
  const v=r(name).valueAsNumber
  return bounded(v,a,b,int)?v:err(r(name).closest('label').textContent.trim()+'超出范围')
 }
 return {...dset(n),settings:{
  learningRate:val('learningRate',0.000001,1,false),optimizer:r('optimizer').value,loss:r('loss').value,seed:val('seed',0,2147483647,true)
 },sampleIndex:val('sample',1,limits.rows,true)-1,runSteps:val('runSteps',1,25,true)}
}
function readLayers(host){
 const input=host.querySelector('[name="inputSize"]').valueAsNumber
 if(!bounded(input,1,limits.width,true))err('输入维数须为 1–'+limits.width+' 的整数')
 const layers=[...host.querySelectorAll('[data-nn-layer]')].map((row,i)=>{
  const size=row.querySelector('input').valueAsNumber,activation=row.querySelector('select').value
  if(!bounded(size,1,limits.width,true)||!Object.hasOwn(activations,activation))err('第 '+(i+1)+' 层尺寸或激活无效')
  return {size,activation}
 })
 if(!layers.length||layers.length>limits.layers)err('保留 1–'+limits.layers+' 层')
 let inputs=input, count=0
 for(let i=0;i<layers.length;i++){
  const layer=layers[i]
  if(layer.activation==='softmax'&&layer.size<2)err('第 '+(i+1)+' 层 Softmax 至少需要 2 个单元')
  count+=(inputs+1)*layer.size;inputs=layer.size
 }
 if(count>limits.params)err('当前有 '+count+' 个可训练参数，教学上限为 '+limits.params)
 return {inputSize:input,layers}
}
function mount(host,n,c){
 const show=text=>{const status=host.querySelector('[data-nn-local]');status.textContent=text;status.toggleAttribute('hidden',!text)}
 const submit=config=>emit(host,n,c,'edit',config)
 host.addEventListener('click',event=>{
  const btn=event.target.closest('button')
  if(!btn||btn.disabled)return
  const action=btn.dataset.nnAction
  if(!action&&!btn.hasAttribute('data-nn-direction')&&!btn.hasAttribute('data-nn-stage'))return
  // Never also run a whiteboard command for this gesture.
  event.stopPropagation();show('')
  try{
   if(btn.hasAttribute('data-nn-direction')||btn.hasAttribute('data-nn-stage')){
    const key=graphKey(n,c), prior=graphViews.get(key)??dset(n), next=btn.hasAttribute('data-nn-direction')?{...prior,direction:btn.dataset.nnDirection,stage:0}:{...prior,stage:Number(btn.dataset.nnStage)}
    if(graphViews.size>=256)graphViews.delete(graphViews.keys().next().value)
    graphViews.set(key,next)
    const scroll=host.querySelector('.nn-scroll'),top=scroll.scrollTop, strip=scroll.querySelector('.nn-stages'),left=strip?.scrollLeft??0
    const focus=btn.dataset.cursorSlider
    scroll.innerHTML='<p class="nn-local nn-state nn-error" data-nn-local role="alert" hidden></p>'+graph(n,c)
    scroll.scrollTop=top; const nextStrip=scroll.querySelector('.nn-stages');if(nextStrip)nextStrip.scrollLeft=left
    scroll.querySelector('[data-cursor-slider="'+focus+'"]')?.focus({preventScroll:true})
    return
   }
   if(action==='captureProbe'||action==='clearProbe')return emit(host,n,c,action);
   if(action==='saveDataset'){
    const textarea=host.querySelector('[data-nn-dataset]')
    return submit(parseDataset(textarea.value))
   }
   if(action==='saveProbe'){
    const path=host.querySelector('[name="path"]').value.trim()
    if(path&&(path.length>120||path.split('.').length>10||!path.split('.').every(s=>/^[A-Za-z0-9_]+$/.test(s)&&!['__proto__','prototype','constructor'].includes(s))))err('路径须由字段名和非负整数下标组成，以点号分隔')
    return submit({...dset(n),path})
   }
   if(action==='saveTrainer')return submit(readSettings(host,n))
   if(action==='saveNetwork')return submit(readLayers(host))
   if(action.startsWith('layer')){
    // Keep a draft in the DOM while assembling it. No dependency is changed
    // until the structure is explicitly applied to this card.
    const d=readLayers(host), layers=d.layers,i=Number(btn.dataset.layerIndex)
    if(action==='layerAdd'&&layers.length<limits.layers)layers.push({size:1,activation:'linear'})
    if(action==='layerRemove'&&layers.length>1)layers.splice(i,1)
    if(action==='layerUp'&&i>0)[layers[i-1],layers[i]]=[layers[i],layers[i-1]]
    if(action==='layerDown'&&i<layers.length-1)[layers[i],layers[i+1]]=[layers[i+1],layers[i]]
    host.querySelector('[data-nn-layers]').innerHTML=layers.map((l,j)=>layerRow(l,j,layers.length)).join('')
    host.querySelector('[data-nn-action=layerAdd]').disabled=layers.length>=limits.layers
    host.querySelector('[name="width-'+Math.max(0,Math.min(layers.length-1,action==='layerAdd'?layers.length-1:action==='layerDown'?i+1:action==='layerUp'?i-1:i))+'"]')?.focus({preventScroll:true})
    return
   }
   if(['inspect','step','run','pause','reset'].includes(action)){
    if(['inspect','step','run'].includes(action)){
     const saved=dset(n),draft=readSettings(host,n)
     const settings={learningRate:.1,optimizer:'sgd',loss:'mse',seed:1,...saved.settings}
     if(Object.keys(settings).some(key=>draft.settings[key]!==settings[key])||draft.sampleIndex!==(saved.sampleIndex??0)||draft.runSteps!==(saved.runSteps??10))err('请先应用刚修改的训练设置')
    }
    emit(host,n,c,action)
   }
  }catch(e){show(e.message)}
 })
 if(n.type==='nnGraph'){
  const mountScroll=()=>{
   const strip=host.querySelector('.nn-stages'), saved=graphViews.get(graphKey(n,c))
   if(strip&&saved?.stripLeft)strip.scrollLeft=saved.stripLeft
  }
  mountScroll()
  host.addEventListener('scroll',event=>{
   if(!event.target.classList?.contains('nn-stages'))return
   const key=graphKey(n,c), prior=graphViews.get(key)??dset(n)
   if(graphViews.size>=256)graphViews.delete(graphViews.keys().next().value)
   graphViews.set(key,{...prior,stripLeft:event.target.scrollLeft})
  },true)
 }
 const file=host.querySelector('[data-nn-file]')
 if(file){
  file.closest('label').addEventListener('keydown',e=>{if(e.target!==file&&['Enter',' '].includes(e.key)){e.preventDefault();file.click()}})
  file.addEventListener('change',async()=>{
   show('')
   const apply=host.querySelector('[data-nn-action=saveDataset]')
   apply.disabled=true;file.disabled=true
   try{
    const source=file.files?.[0]
    if(!source)return
    if(source.size>limits.bytes)err('文件超过 64 KiB')
    let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await source.arrayBuffer())}catch{err('请把文件另存为 UTF-8')}
    parseDataset(text)
    if(!host.isConnected)return
    const textarea=host.querySelector('[data-nn-dataset]')
    textarea.value=text;textarea.focus()
    host.querySelector('[data-nn-filename]').textContent=source.name+' 已载入待编辑，点“应用样本”保存。'
   }catch(e){show(e.message)}
   finally{file.value='';file.disabled=false;apply.disabled=false}
  })
 }
}
export const nnUI={
 fullBleed:true,bodyClass:'atg-body nn-body',
 signature:(n,c)=>n.type==='nnTrainer'?c.toolContext?.nnStatus:undefined,
 html:(n,c)=>'<div class="atg-scroll nn-scroll"><p class="nn-local nn-state nn-error" data-nn-local role="alert" hidden></p>'+renderers[n.type](n,c)+'</div>',
 mount,release:(doc,id)=>graphViews.delete(doc+':'+id),
 inspector:(n,c)=>c.computePanel?.()??''
}
