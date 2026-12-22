// Description and templates only; opening this drawer initializes no tool or provider.
import {CIRCUIT_LIST} from './circuit-catalog-data.js';
import {nnCourses,NN_TAB} from './nn-courses.js';
import {combinations} from './atg-combinations.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tensorTitles={
 geometry:'点集、凸包与分组成本',bounds:'分解残差与两种下界核验',
 tensor:'索引约束、切片与展开秩',network:'张量收缩与结果查看',transform:'张量局部变换前后对照',
 inference:'渐近条件与推理依赖',metric:'同一数值的二进与三进度量'
};
const circuitTitles={
 '01':'上拉按键 RC 响应','02':'下拉按键 RC 响应','03':'按键抖动与滤波','04':'PC13 推挽与 LED 接法',
 '05':'开漏总线与上拉','06':'RC 低通滤波','07':'三极管开关','08':'MOS 栅极充放电',
 '09':'光耦隔离传输','10':'迟滞比较器抗噪','11':'二阶 RLC 阻尼','12':'石英晶体 · 交流扫频','06-asc':'06 原理图 · 短／长脉冲',
 'plc-do':'PLC 输出 · 感性负载续流保护','plc-di':'PLC 输入 · 24 V 光耦与限流降额','plc-surge':'24 V 电源 · 防反接与浪涌钳位'
};
const PLC='PLC 硬件仿真',CLASSIC='经典电路 01–12',ALL_CIRCUIT='全部电路',SIGNALS='信号与外部仿真',TENSOR='数学与张量组合'
const categories=['全部',ALL_CIRCUIT,PLC,CLASSIC,SIGNALS,TENSOR,NN_TAB];
export function normalizeExperimentTab(value){
 const mapped={tensor:TENSOR,circuit:ALL_CIRCUIT,signals:SIGNALS}[value]??value
 return categories.includes(mapped)?mapped:'全部'
}
const signals=[
 {id:'exp-ltspice-workspace',title:'本机 LTspice .asc 工程',summary:'直接打开受控 circuits/ 目录中你或 AI 编辑的 .asc 原理图；支持在 LTspice 编辑保存自动刷新拓扑图、点击节点/元件切探针。',
  parts:['LTspice .asc 电路卡 · series → 示波器 A'],count:2,edges:1,dependency:'受控 .asc 目录 · 由你显式点击运行 · 默认不含 3D',action:'data-exp-workspace-asc="1"'},
 {id:'exp-rc-rlc',title:'RC 与 RLC 阶跃对照',summary:'单调的一阶响应与欠阻尼的二阶响应叠在同一时间轴；两路仿真，不是实测。',
  parts:['LTspice RC 来源 · series → 示波器 A','LTspice RLC 来源 · series → 示波器 B'],count:3,edges:2,dependency:'本机 LTspice · 由你显式运行',action:'data-exp-dual="rc-rlc"'},
 {id:'exp-rc-live',title:'RC 阶跃响应',summary:'独立的 LTspice RC 来源手动启动，波形流入示波器；支持冻结可复查副本。',
  parts:['LTspice RC 来源 · series → 示波器 A'],count:2,edges:1,dependency:'本机 LTspice · 由你显式运行',action:'data-external-case="ltspice-rc"'},
 {id:'exp-thermal',title:'合成温度监测',summary:'使用 s / °C 的合成源验证显示、游标和冻结。没有连接实体传感器，不是实测。',
  parts:['合成温度源 · series → 示波器 A'],count:2,edges:1,dependency:'本机合成数据 · 非实测',action:'data-external-case="thermal-live"'}
].map(d=>({...d,group:SIGNALS}));
const tensorInfo={
 geometry:'一个点集编辑、三个测量和五个标量；追踪凸包周长到共享成本。',
 bounds:'保留残差计算与平面、切分秩两个独立的规则卡，条件缺失不作为证明。',
 tensor:'同一组约束进入两个查看器，分别做切片与展开。',
 network:'收缩节点输出给独立结果查看器。',
 transform:'输入张量、独立变换、结果查看器。可分别编辑和重接。',
 inference:'条件输出接到独立推理图，采样不冒充证明。',
 metric:'同一有理数接入两张度量卡，比较二进与三进结果。'
}
const nodes=new Map()
async function templateFromFile(key){
 if(typeof window!=='undefined'){
  const r=await fetch('/combinations/'+key+'.json',{cache:'no-store'})
  if(!r.ok)throw Error('组合文件缺失：'+key)
  return r.json()
 }
 return JSON.parse(await (await import('node:fs/promises')).readFile(new URL('./combinations/'+key+'.json',import.meta.url),'utf8'))
}
export async function getTensorTemplate(key){
 if(!Object.hasOwn(combinations,key))throw Error('未知组合')
 if(!nodes.has(key)){
  const promise=templateFromFile(key)
  nodes.set(key,promise)
  promise.catch(()=>{if(nodes.get(key)===promise)nodes.delete(key)})
 }
 return structuredClone(await nodes.get(key))
}
const toolName=n=>n?.type==='atg'?
 ({T1:'张量数据 / 查看器',T2:'索引约束生成器',T3:'张量网络收缩',T4:({points:'点集编辑',measure:'凸包测量',cost:'分组成本'}[n.config?.mode]??'凸包工具'),T5:'张量局部变换',T6:'有理数度量',T7:'渐近条件计算',T8:n.config?.mode==='theorem'?'下界核验 · '+(n.config.rule==='rank'?'切分秩':'平面'):'分解残差',T9:'推理依赖图'}[n.tool]??n.tool):
 ({scalar:'标量参数',matrix:'矩阵',vector:'向量',formula:'静态公式'}[n?.type]??n?.type??'未识别对象');
export function experimentTitle(template){
 if(template.startsWith('circuit-'))return circuitTitles[template.slice(8)]??template
 return tensorTitles[template]??signals.find(d=>d.id===template)?.title??template
}
const expectedTensor={geometry:[9,9],bounds:[5,12],tensor:[3,2],network:[2,1],transform:[3,2],inference:[2,1],metric:[3,2]};
export async function experimentCards(){
 const circuits=CIRCUIT_LIST.map(c=>({
  id:'exp-circuit-'+c.id,template:'circuit-'+c.id,group:c.category===PLC?PLC:CLASSIC,subCategory:c.category,
  title:experimentTitle('circuit-'+c.id),summary:c.summary||c.title,
  parts:['电路模型 · state → 3D 元件视图','电路模型 · series → 示波器 A'],
  dependency:'基准快照可离线阅读 · 新结果由 LTspice 运行 · 3D 只显示',count:3,edges:2,caseId:c.id,
  action:'data-circuit-combo="'+esc(c.id)+'"'
 }))
 const tensors=await Promise.all(Object.keys(tensorTitles).map(async key=>{
  const info={id:'exp-atg-'+key,template:key,group:TENSOR,title:experimentTitle(key),summary:tensorInfo[key],dependency:'随应用 · 本地计算',
   action:'data-combination="'+esc(key)+'"'}
  try{
   const model=await getTensorTemplate(key)
   const mix=new Map(),by=new Map(model.nodes.map(n=>[n.id,n]))
   for(const n of model.nodes){const name=toolName(n);mix.set(name,(mix.get(name)||0)+1)}
   const wires=model.edges.filter(e=>e.kind==='data');
   const graph=wires.map(e=>{const [a,ap]=e.from.split('.'),[b,bp]=e.to.split('.');return toolName(by.get(a))+' · '+ap+' → '+toolName(by.get(b))+' · '+bp})
   return {...info,count:model.nodes.length,edges:wires.length,parts:[...mix].map(([k,v])=>k+(v>1?' ×'+v:'')),graph}
  }catch{
   const [count,edges]=expectedTensor[key];return {...info,count,edges,parts:[],disabled:'模板不可读；请检查安装后重试'}
  }
 }));
 return [...circuits.filter(x=>x.group===PLC),...signals,...circuits.filter(x=>x.group===CLASSIC),...tensors,...nnCourses];
}
export async function readExperimentAvailability(){
 // This endpoint only lists capability/availability; it never starts a job.
 const r=await fetch('/api/external/sources',{credentials:'same-origin',cache:'no-store',headers:{'X-MathBoard-Client':'1'},signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error('本机来源未响应');
 const v=await r.json();
 if(!Array.isArray(v.sources))throw Error('本机来源清单无效');
 return v.sources.filter(s=>s&&typeof s.id==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,65}$/.test(s.id)).slice(0,32)
  .map(s=>({id:s.id,available:s.available===true,title:String(s.title??s.id).slice(0,100)}));
}
export function populateExperimentAvailability(view,rows){
 for(const b of view.querySelectorAll('[data-lt-provider]')){
  const ok=rows.find(p=>p.id===b.dataset.ltProvider)?.available===true;
  b.disabled=!ok;delete b.dataset.awaiting;const msg=b.parentElement.querySelector('.exp-lt-state');
  if(msg)msg.textContent=ok?'4 张卡 · 3 条线':'LTspice 不可用';
 }
 const select=view.querySelector('#expSignalSource'),add=view.querySelector('[data-exp-source-pair]');
 if(select&&add){
  for(const row of rows.filter(r=>r.available||r.id.startsWith('ltspice-'))){
   const opt=document.createElement('option');opt.value=row.id;opt.textContent=row.title+(row.available?'':' · 离线未启用');select.append(opt)
  }
  select.disabled=select.options.length===1;add.disabled=select.disabled;
  if(select.disabled)view.querySelector('.exp-builder-note').textContent='本机没有可用信号源。'
 }
}
export function renderExperimentDrawer(ic,activeTab='全部',query='',cards=[]){
 activeTab=normalizeExperimentTab(activeTab);
 const q=query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
 const visible=cards.filter(c=>{
  if(activeTab==='全部电路'?![CLASSIC,PLC].includes(c.group):activeTab!=='全部'&&c.group!==activeTab)return false;
  const words=[c.id,c.template,c.title,c.summary,c.group,c.subCategory,...c.parts,c.dependency].join(' ').toLowerCase();
  return q.every(w=>words.includes(w));
 });
 const labels={[ALL_CIRCUIT]:'电路',[PLC]:'PLC',[CLASSIC]:'经典电路',[SIGNALS]:'信号仿真',[TENSOR]:'数学与张量',[NN_TAB]:'神经网络'}
 const tabsHtml=categories.map(cat=>
  '<button type="button" role="tab" aria-selected="'+String(cat===activeTab)+'" class="exp-tab'+(cat===activeTab?' active':'')+'" data-exp-tab="'+esc(cat)+'" title="'+esc(cat)+'">'+esc(labels[cat]??cat)+'</button>'
 ).join('');
 const cardsHtml=visible.map(c=>
  '<article class="exp-card" data-exp-card="'+esc(c.id)+'" data-card-count="'+c.count+'" data-edge-count="'+c.edges+'">'+
   '<div class="exp-card-head"><strong>'+ic('Layers')+' '+esc(c.title)+'</strong></div>'+
   '<details><summary>'+c.count+' 张卡 · '+c.edges+' 条数据线</summary>'+
    '<p>'+esc(c.summary)+'</p>'+
    '<div class="exp-parts">'+ic('GitBranch')+'<span>'+c.parts.map(esc).join('　·　')+'</span></div>'+
    (c.graph?.length?'<ul>'+c.graph.map(g=>'<li>'+esc(g)+'</li>').join('')+'</ul>':'')+
    '<p>'+esc(c.dependency)+'</p></details>'+
   (c.disabled?'<p role="status">'+esc(c.disabled)+'</p>':'')+
   '<div class="exp-actions">'+
    '<button type="button" class="exp-insert" '+c.action+(c.disabled?' disabled':'')+'>'+ic('Plus')+'插入组合</button>'+
   '</div>'+
  '</article>'
 ).join('')||'<p class="exp-empty">没有匹配的实验组合。</p>';
 const builder=activeTab===SIGNALS&&!q.length?
 '<section class="exp-card" aria-label="按来源搭建"><div class="exp-card-head"><strong>'+ic('Layers')+' 来源与示波器</strong></div>'+
 '<p>接入 A 通道，插入后手动启动。</p>'+
 '<div class="exp-actions"><label>信号来源 <select id="expSignalSource" disabled><option value="">请选择…</option></select></label>'+
 '<button type="button" data-exp-source-pair disabled>插入组合</button></div><small class="exp-builder-note"></small></section>':'';
 return '<section id="experimentCatalog" aria-label="实验组合目录">'+
  '<div class="mb-panel-heading"><h2>实验组合</h2></div>'+
  '<label class="mb-tool-search">'+ic('Search')+'<input id="expSearch" type="search" aria-label="搜索实验组合" placeholder="搜索实验，如续流、凸包" value="'+esc(query)+'"></label>'+
  '<div class="exp-tabs" role="tablist" aria-label="实验分类">'+tabsHtml+'</div>'+
  '<div class="exp-grid" id="expGrid">'+cardsHtml+'</div>'+builder+
  '<footer class="mb-tool-extra"><button type="button" data-act="openTools">'+ic('LibraryBig')+'打开工具库</button></footer></section>';
}
