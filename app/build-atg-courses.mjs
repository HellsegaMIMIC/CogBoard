// Rebuild only editable ATG seeds. Never reads user documents or stored answers.
import {writeFile} from 'node:fs/promises'
import {lessons,pages,glossary} from './public/courses/atg/lessons.js'
import {labs} from './public/courses/atg/labs.js'
import {node,edge,empty,validate} from './public/core.js'
import {evaluateScene} from './public/compute.js'
import {defaultAtg,toolTitles} from './public/atg-runtime.js'
const dir=new URL('./public/courses/atg/',import.meta.url)
const out=(name,text)=>writeFile(new URL(name,dir),text)
const graph=(focus='max')=>{
 const g=defaultAtg('T9'); g.focus=focus
 const add=(id,title,kind,conditions,conclusion,source,object='',explain='')=>g.nodes.push({id,title,kind,conditions,conclusion,source,object,explain,quantifier:'在所列假设下',status:'预印本导读 · 逻辑索引，不是独立复证'})
 const link=(from,to,kind='logic')=>g.edges.push({from,to,kind})
 add('norm','范数控制','assumption','Y 为非零共享指标乘积，逐格 Y=Z+G+E，0≤ε<1','在一个单位块上控制扰动及奇异值','L458–550','error','按 Frobenius 范数分摊；与平面估计的 t 门槛不同。')
 add('div','逐格整除与分母','assumption','G∈2ᑫℤ，2ᵇZ 逐格整数','展开非零子式时控制可整除次数','L458–550','error')
 link('norm','rank');link('div','rank')
 add('flat','几何平坦族存在','theorem','第三部分的维数归纳与压缩论证','对所需维数，模谱平坦族存在','第 5.8 定理 · L1279；第三部分 L2526–5555','ATG-11','此处折叠了存在性证明。参阅论文地图中的第 9–15 节。')
 add('diag','共享指标的定价法则','theorem','欧氏区域与兼容泛函','一个共享指标的值为半周长乘档数对数','第 4.2 定理 · L819','ATG-05')
 add('dual','条件性的两种误差估计','theorem','给定所需的平坦族及分解条件','分别控制两种误差的贡献','第 8.1 定理 · L2030；L2461–2484','ATG-09','先证明条件性估计，再用存在性定理消除前提。')
 link('diag','planar');link('flat','planar');link('dual','planar')
 return g
}
function rankGraph(){
 return {nodes:[
  {id:'change',kind:'assumption',title:'切分两侧分别线性变换',conditions:'方向与尺寸匹配',object:'map'},
  {id:'word',kind:'lemma',title:'展开矩阵变为 PAQᵀ',explain:'同一侧多个点的局部矩阵按顺序配对相乘。',object:'map'},
  {id:'rank',kind:'corollary',title:'在这个切分下秩不增加',explain:'组合列后再作线性映射，两步都不能增加列空间维数。',object:'table'},
  {id:'guess',kind:'conjecture',title:'全部切分秩决定几何谱值？',source:'预印本引言 L303–334',explain:'反例方向：Y 与 U 的切分秩相同，几何谱值可相差很大。',status:'待反驳 · 不是定理'}
 ],edges:[{from:'change',to:'word',kind:'logic'},{from:'word',to:'rank',kind:'logic'},{from:'rank',to:'guess',kind:'read'}],focus:'rank',removed:[],collapsed:[]}
}
function transferGraph(){
 const make=(id,title,kind,conditions,conclusion,source,object='')=>({id,title,kind,conditions,conclusion,source,object,quantifier:id==='trace'?'一个二次数域的教学例':'沿参数 J 的无界序列',status:'论文索引 · 未独立复证'})
 return {nodes:[
 make('target','目标与规模','assumption','X 共享乘积，支撑之并 S。K 的次数、判别式及 P、H、g 满足 §16。','1≤Δ(S)≤3，w=𝒫(X)，T 与 X 同型且 size(T)≤H','L5595–5705，L5827–5849'),
 make('certificate','全部嵌入的证书','assumption','每个数域嵌入 σ:K→ℂ 下的张量 σ(T)','具有界 w+1 的多项式证书，要求对全部复赋值有效','L5931–5947 (i)'),
 make('distinguished','特殊嵌入','assumption','一个特殊嵌入 ι；取第一种情形','‖ι(T)−X‖F≤2^(−P^(1/5))','L5931–5947 (ii)'),
 make('others','其他地方同时改善','assumption','排除特殊地方的总权重 ρ>0 的阿基米德地方；ρQ≥H/g⁴，Q≤2^poly','达到 Q 比特近似，并且近似项有界 w−g 的证书','L5931–5947 (iii)'),
 make('bound','模障碍引理','lemma','前面双误差估计及引理的增长、精度条件','排除满足全部界的一族分解','L5720–5826','ATG-09'),
 make('trace','两个嵌入的小例','example','K=ℚ(√2)','迹 2a 帮助理解整数约束，并不验证增长和精度假设。','教学例，不是原文论证','metric'),
 make('transfer','定理 16.4 · 阿基米德转移','theorem','假定这样的序列存在，经张量幂、迹乘子和截断构造被排除的分解。','不存在同时满足条件的序列。另有同余目标版本，见原文。','L5931–6072')
 ],edges:['target','certificate','distinguished','others','bound','trace'].map(from=>({from,to:'transfer',kind:from==='trace'?'example':'logic'})),focus:'transfer',removed:[],collapsed:[]}
}
const board=(key,title)=>({...empty(title),docId:'course-'+key,viewport:{x:32,y:28,zoom:.75},study:{key,version:1,initial:'',observed:'',reason:'',next:'',transfer:'',hints:0,step:0,teacher:false,variants:[]}})
const rect=(id,name,x,y,w,h,text,color)=>node('rect',x,y,{id,name,w,h,text,color})
const comp=(tool,id,extra={},name=toolTitles[tool])=>node('atg',0,0,{id,name,tool,atgVersion:1,config:{...defaultAtg(tool),...extra},w:430,h:410})
const matrix=(id,rows,name)=>node('matrix',0,0,{id,rows,name,w:305,h:199})
const link=(a,b)=>edge(a,b,'data',{id:'e-'+a.replace('.','-')+'-'+b.replace('.','-')})
const tw=()=>comp('T2','sw'),tb=()=>comp('T1','table',{focus:[0,1,0]}),pl=()=>comp('T4','plot')
const unit=[[1,0],[0,1]]
const studyNodes=i=>{
 if([0,1,5].includes(i))return [[tw(),tb(),pl()],[link('sw.tensor','table.tensor'),link('sw.groups','plot.groups')]]
 if(i===2)return [[tw(),tb()],[link('sw.tensor','table.tensor')]]
 if(i===3)return [[[matrix('A',unit,'红 · A'),matrix('B',unit,'蓝 · B')],comp('T3','combine',{op:'product',pairs:[]}),comp('T1','table')],[link('A.value','combine.left'),link('B.value','combine.right'),link('combine.tensor','table.tensor')]]
 if(i===4)return [[[matrix('A',[[1,2],[3,4]],'A · 行 i，列 k'),matrix('B',[[0,1],[1,0]],'B · 行 l，列 j')],comp('T3','network'),tw()],[link('A.value','network.left'),link('B.value','network.right')]]
 if(i===6)return [[comp('T5','map'),comp('T1','table'),comp('T9','proof',rankGraph())],[link('map.tensor','table.tensor')]]
 if(i===7)return [[comp('T7','growth',{},'多项式 · 甲'),comp('T7','exponential',{m:'2^n'},'指数 · 乙')],[]]
 if(i===8)return [[comp('T6','metric'),comp('T6','third',{a:'8/3',b:'8',p:3,q:1},'另一把尺 · p=3')],[]]
 if(i===9)return [[comp('T6','metric',{a:'256',b:'255',p:2,q:8},'给 G 首格供数 · 改 a'),comp('T8','error',{},'求 Z · 直接改 L')],[link('metric.metric','error.metric')]]
 if(i===10)return [[comp('T7','growth'),comp('T8','error',{G:[[0,0],[0,0]],L:[[0,0],[0,0]]},'单份 · 只借 b、q'),comp('T9','proof',graph())],[link('growth.budget','error.budget'),link('error.experiment','proof.experiment')]]
 if(i===11)return [[comp('T1','table',{tensor:unit},'I₂ · 展开秩'),comp('T8','error',{b:0,q:1,G:[[0,0],[0,0]],L:[[0,0],[0,0]]},'零误差 · 与原表核对'),comp('T9','proof',graph('rank'))],[link('error.experiment','proof.experiment')]]
 if(i===12)return [[comp('T6','metric',{a:'1',b:'1',trace:true},'ℚ(√2) · 观察两个嵌入'),comp('T9','proof',transferGraph())],[]]
 throw Error(i)
}
const layout=(s,cols,edges,question,footer)=>{
 let x=0;const colsCount=cols.length
 for(let col of cols){
  const group=Array.isArray(col)?col:[col]
  if(colsCount===1)group[0].w=635
  else if(colsCount===2)group[0].w=470
  else if(!Array.isArray(col))group[0].w=411
  group.forEach((n,i)=>{n.x=x;n.y=64+211*i;s.nodes.push(n)})
  x+=group[0].w+32
 }
 const width=x-32
 s.nodes.unshift(rect('question','问题',0,0,width,51,question,'#e2edff'))
 if(!s.study.key.endsWith('00')){
  s.nodes.push(rect('scratch','推导留白 · 原答在课签',0,490,width,69,footer,'#fff2d5'))
 }else{
  const third=(width-28)/3
  ;[['definition','共享一次  /  Δ(I) × log₂ d\n各独立组的费用相加。','#def3ef'],['bound','两种误差受控，项数次指数增长\n至少一项线成本 ≥ nw(Y) − o(n)','#fff2d5'],['reasoning','10 读量词 → 11 追证明 → 12 看应用\n例子不能替代证明。','#e9e9fb']].forEach(([id,t,col],j)=>s.nodes.push(rect(id,'导读 · 非实时计算',j*(third+14),489,third,78,t,col)))
 }
 s.edges=edges
 return s
}
const serialize=v=>JSON.stringify(v,null,2)+'\n'
const write=async s=>{
 validate(s)
 const r=evaluateScene(s)
 if(Object.keys(r.errors).length)throw Error(s.title+' '+JSON.stringify(r.errors))
 await out(s.study.key+'.json',serialize(s))
 console.log(s.study.key,s.nodes.length,s.edges.length)
}
const k=i=>String(i).padStart(2,'0')
let teacher='# 算术张量几何 · 课板导读与教师核对\n\n请先让学习者独立写下预测，再一次只改一个条件。以下答案是对初始素材的核对，不是学习者的实时结果或自动判分。完整导读可在每课的“推导”和“迁移”页中查看。\n'
for(const [i,l] of lessons.entries()){
 const s=board('ATG-'+k(i),'ATG '+k(i)+' · '+l.title)
 const [cols,edges]=studyNodes(i)
 await write(layout(s,cols,edges,k(i)+'     /     '+l.question,'手写推导区     ·     先记猜想，再连出依据。原答和复盘写在课签。'))
 teacher+='\n## '+k(i)+' '+l.title+' · '+l.minutes+' 分钟\n\n'+l.question+'\n\n先猜：'+l.prompt+'\n\n'+l.steps.map((v,j)=>String(j+1)+'. '+v).join('\n')+'\n\n'+l.derivation.join('\n\n')+'\n\n独立迁移：'+l.transfer+'\n\n核对：'+l.answer+'\n\n原文定位：main.tex L'+l.source.join('–')+'；PDF 第 '+pages[i]+' 页起。\n'
}
for(const [tool,[name,q,action,title,task,answer,reuse]] of Object.entries(labs)){
 const s=board('LAB-'+tool,tool+' · '+name+'实验室')
 const a=comp(tool,'lab')
 const b=comp(tool,'reuse',reuse,'换题 · '+title)
 await write(layout(s,[a,b],[],tool+'     /     '+q,'左：最小实例      右：'+title+'     ·     两者独立，可任意修改。'))
 teacher+='\n### '+tool+' '+name+'\n\n'+action+'\n\n'+title+'：'+task+'\n\n核对：'+answer+'\n'
}
await writeFile(new URL('../docs/atg/TEACHER.md',import.meta.url),teacher)
