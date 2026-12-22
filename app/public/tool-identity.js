// Trusted presentation data only. Never imports or initializes a tool.
// Directory/toolbar describe the same entry that a saved node resolves on canvas.
const role=(label,icon)=>Object.freeze({label,icon})
export const roles=Object.freeze({
 source:role('数据源','Database'),compute:role('运算','Calculator'),model:role('模型','Box'),
 view:role('视图','Eye'),instrument:role('仪表','Activity'),verify:role('分析验证','ListChecks'),
 readonly:role('只读','LockKeyhole'),static:role('静态','Sigma'),basic:role('基础对象','Shapes'),command:role('命令','MousePointer2')
})
export const packNames=Object.freeze({
 basics:'白板基础',math:'数学与计算',circuit:'电路与电子',circuitLab:'电路与电子 · 模型与 3D 视图',
 external:'信号与测量',learning:'数据与神经网络',tensor:'张量与推理',example:'开发示例',internal:'白板快照'
})
const words=x=>Object.freeze(x?x.split('|'):[])
const rows=[
 // id, fixed type label, role, presentation pack, old label, aliases, purpose, input and output hints, dependencies, action
 ['select','选择','command','basics','选择','框选|多选|select','切换选择操作。','','','','switch'],
 ['pan','平移画布','command','basics','手掌','拖动画布|平移|pan','切换平移，不新增对象。','','','','switch'],
 ['ink','手写','command','basics','笔','普通笔|荧光笔|整笔橡皮|套索选择|ink','切换手写，支持荧光笔、整笔橡皮和套索。','','','','switch'],
 ['connect','连线','command','basics','连线','标注线|数据线|connect','切换连线，由后续手势连接对象。','','','','switch'],
 ['text','文字','basic','basics','文字','笔记|注释','放置一张可编辑文字。'],
 ['sticky','便签','basic','basics','便签','便利贴|贴纸|想法|头脑风暴|sticky|note','放一张彩色便利贴，随手记灵感、猜想或待查点。'],
 ['callout','备注','basic','basics','备注','批注|注释|气泡|提示|注意|结论|疑问|说明|callout|annotation|comment|figma','Figma 风格小气泡标注，悬浮展开详情，也可固定展开为卡片。'],
 ['link','外部链接','basic','basics','链接','网址|超链接|外链|书签|参考链接|link|url|http|href','放置一张外部网址卡片，点击即可在新标签页直接打开，无需复制。'],
 ['code','代码块','basic','basics','代码块','代码|源码|伪代码|python|javascript|c|bash|spice|code|snippet|脚本','只读展示带行号与语法高亮的代码片段，支持高亮关键行、一键复制与源码外链（不执行代码）。'],
 ['rect','矩形','basic','basics','矩形','图形|方框','放置一个可标注矩形。'],
 ['ellipse','椭圆','basic','basics','椭圆','圆形|圆|圈选|起止|图形|ellipse|circle|oval','放置可填文字的椭圆或圆形图形，支持视觉连线。'],
 ['diamond','菱形','basic','basics','菱形','判断|条件|流程图|决策|图形|diamond|flowchart','流程图判断节点与概念框，四顶点对齐连线端口。'],
 ['frame','分区画框','basic','basics','分区画框','画框|分组|区域|底板|板块|section|frame','带标题栏的半透明分区框，用来整理大白板上的不同区域。'],
 ['divider','分割线','basic','basics','分割线','横线|分隔线|章节|标题条|divider|line','带可选章节小标题的水平分割线，用于切分白板段落。'],
 ['arrow','标注箭头','basic','basics','箭头','关系|指向','只作视觉标注，不传递数据。'],
 ['image','参考图片','basic','basics','参考图','图像|导入图片','选择本机图片，插入一张参考图。','','','本机图片','file'],
 ['formula','静态公式','static','basics','公式','LaTeX|排版|数学公式','只作 LaTeX 排版，不参与计算。','','','本机 KaTeX'],
 ['scalar','标量参数','source','math','数值与参数','标量|数值|表达式|参数','用名称定义可复用的单个数值或表达式。','可选的上游参数','标量','Math.js'],
 ['function','函数定义','source','math','命名函数','函数|f(x)|函数定义','定义函数给图形和算式复用。','参数或函数引用','命名函数','Math.js'],
 ['vector','向量','source','math','向量','行向量|列向量|向量分量','定义行向量或列向量。','可选上游参数','向量','Math.js'],
 ['matrix','矩阵','source','math','矩阵','数组|矩阵元素|行列式','定义矩阵供独立运算卡使用。','可选上游参数','矩阵','Math.js'],
 ['calculation','线性代数运算','compute','math','线性代数运算','线代|乘法|转置|求解|行列式','按选定操作用真实端口接入并计算。','矩阵或向量','运算结果','Math.js'],
 ['science','科学计算','compute','math','科学计算','微分|导数|积分|梯度|精确','保留可复核的运算结果，部分操作用本机后端。','本地表达式或已绑定输入','精确或数值结果','Math.js|部分操作需本机 Python 后端'],
 ['functionPlot','函数图','view','math','函数图','曲线|读数|sin','查看函数曲线、定义域和读点。','本地表达式或命名函数','函数图呈现','Math.js'],
 ['vectorPlot','向量变换图','view','math','向量变换','投影图|向量图|Av','观察 v 和 Av；计算复用另可选运算卡。','向量|可选矩阵','变换后的向量','Math.js'],
 ['rc','双节点 RC 模型','model','circuit','双节点 RC','RC|RC 电路|电容|A B 节点|电压向量','调整双节点初态，明确用 LTspice 取两条通道；输出为当前游标的列向量。','本地两节点初态与时间','当前 2×1 电压向量（V）','新结果需 LTspice；旧板另保留历史来源'],
 ['waveform','CSV 采样源','source','external','采样曲线','CSV|波形|导入数据|测量','导入本机 CSV 为只读采样，保留轴单位和出处。','本机 CSV','冻结时间序列','本机 CSV 文件','file'],
 ['circuitBench','电路模型','model','circuitLab','电路原理图','RC|PLC|续流|LTspice|原理图|仿真','选择电路场景，查看 LTspice 快照，手动运行新条件；不自动插入视图。','本地元件与电路参数','电路状态|LTspice 采样序列|实际采样电压','离线查看已保存结果；新仿真需配置 LTspice'],
 ['circuit3d','3D 元件视图','view','circuitLab','3D 元件板','三维|3D|元件板|WebGL','独立查看元件布局，或接入真实模型状态。元件是教学示意。','可选电路状态','三维观察','离线 Three.js|WebGL'],
 ['externalSource','本机信号源','source','external','外部仿真源','外部来源|RC|RLC|阶跃|温度|LTspice|信号','选择本机已登记来源，手动运行；RC/RLC 的新实验只读取 LTspice。','已登记的本机来源及参数','只读时间序列','本机来源；LTspice 仅在配置并启用后可选'],
 ['externalPlot','双通道示波器','instrument','external','波形示波器','波形|曲线|采样|A/B|游标','对照两路时间序列，可用游标并冻结；自身不运行求解。','时间序列 A|可选时间序列 B','波形观察与冻结','本机画布；来源由各输入端决定'],
 ['nnDataset','数据集','source','learning','数据集','CSV|标签|样本|表格|训练集|验证集','编辑样本、标签及验证集。接受已有矩阵，不运行拟合。','可选特征矩阵与标签矩阵','带标签数据集','本机数据'],
 ['nnNetwork','神经网络结构','model','learning','神经网络编辑器','网络层|权重|激活|多层感知机|MLP','配置可重复使用的全连接网络。定义模型，不训练。','层宽与激活方式','网络规格','本机数据'],
 ['nnTrainer','训练控制器','compute','learning','训练控制器','训练|PyTorch|单步|Adam|SGD','按要求运行小批训练；检查点与白板一起保存，重开不会自行运行。','数据集|网络规格|可选学习率','前向反向记录|权重|梯度|索引曲线','本机 PyTorch CPU'],
 ['nnGraph','计算图','view','learning','计算图','计算拓扑|反向传播|逐节点|乘加','查看实际数据线，连接追踪输出可逐层检查前向与反向。','可选追踪','拓扑与实算细节','本机画布'],
 ['nnProbe','数据探针','instrument','learning','数据探针','探头|读数|信号|梯度|中间值','观测真实计算输出，可从可枚举字段取值后转接。','标量、向量、矩阵或结构化输出','观测值与来源','本机画布'],
 ['T1','张量数据','source','tensor','张量浏览器','张量查看器|张量|数组|切片|展开|秩','编辑本地张量；接入后作为张量查看器。','可选矩阵或张量','张量|切片|展开矩阵','本机 ATG'],
 ['T2','索引约束生成器','source','tensor','索引约束','指标|等式|有限域','生成允许值表与参与点组。','可选档数','约束张量|参与点组','本机 ATG'],
 ['T3','张量网络收缩','compute','tensor','张量网络','网络|张量收缩|格次','连接两个数值数组并收缩，可追踪计算坐标。','左端张量|右端张量','收缩张量|展开矩阵','本机 ATG'],
 ['T4','凸包测量','instrument','tensor','凸包测量','几何|长度|直径|周长|面积','对点集选取测量凸包边界。','点集','周长|面积|直径|测量结果','本机 ATG'],
 ['T4-points','点集编辑','source','tensor','凸包测量','T4|点坐标|几何数据','编辑点的坐标，供测量或成本卡使用。','本地点','点集','本机 ATG'],
 ['T4-cost','分组成本','compute','tensor','凸包测量','T4|几何成本|权重','根据点集和分组条件计算加权成本。','点集|参与点组','成本|几何条件','本机 ATG'],
 ['T5','张量局部变换','compute','tensor','局部线性变换','矩阵|线性映射|前后对照','对特定张量轴应用线性映射。','张量|矩阵','变换张量|展开矩阵','本机 ATG'],
 ['T6','有理数度量','verify','tensor','多重度量','p 进|p-adic|格点|实数轴','比较有理数的实数与 p 进度量。','数 a 或本地有理数','度量依据|格点检查','本机 ATG'],
 ['T7','序列增长比较','verify','tensor','渐近比较','极限|采样|增长|序列比较','对照两个序列及采样，不把采样当渐近证明。','本地序列或两个函数','序列样本|对应数值','本机 ATG'],
 ['T7-budget','渐近条件计算','compute','tensor','渐近比较','T7|预算|渐近|次指数','指定份数及成本规则，输出可供推理读取的条件。','基准成本或本地规则','解析条件|当前预算','本机 ATG'],
 ['T8','分解残差','compute','tensor','双误差与下界','残差|误差|范数|分解','计算同形数组或分解的残差及范数。','矩阵或张量','残差数组|范数|相对误差','本机 ATG'],
 ['T8-theorem','下界条件核验','verify','tensor','双误差与下界','T8|切分秩|平面下界|条件核验','按平面或秩规则核查下界条件，不猜测缺失依赖。','分解数组|几何条件|份数预算','核验结果|当前有效下界','本机 ATG'],
 ['T9','推理依赖图','verify','tensor','推理依赖图','证明图|条件|核验|推理','显示命题与依据的依赖和未知；不是形式证明。','实验与解析条件','依赖状态与缺口','本机 ATG'],
 ['double','标量加倍（开发示例）','compute','example','加倍','标量加倍|两倍|插件示例','用标量倍乘验证独立工具接口。','标量','标量','本机开发适配器'],
 ['snapshot','冻结快照','readonly','internal','冻结快照','快照|只读','冻结时生成，之后不跟随实时源。','','冻结值','无实时依赖','internal']
]
const modeMap=Object.freeze({T4:'measure','T4-points':'points','T4-cost':'cost',T7:'compare','T7-budget':'budget',T8:'residual','T8-theorem':'theorem'})
const cross=Object.freeze({nnDataset:['math'],nnGraph:['math'],nnProbe:['math','external'],circuitBench:['circuit'],circuit3d:['circuit'],formula:['math'],waveform:['circuit'],externalSource:['circuit'],externalPlot:['circuit'],T4:['math'],'T4-points':['math'],T6:['math'],T7:['math']})
export const identityEntries=Object.freeze(Object.fromEntries(rows.map(([id,title,role,pack,legacyTitle,aliases,purpose,inputs,outputs,dependencies,action])=>{
 const isAtg=/^T[1-9](?:-|$)/.test(id)
 return [id,Object.freeze({id,type:isAtg?'atg':id,...(isAtg?{variant:id.slice(0,2)}:{}),...(modeMap[id]?{mode:modeMap[id]}:{}),
  title,role,pack,legacyTitle,aliases:Object.freeze([legacyTitle,...words(aliases)]),links:Object.freeze(cross[id]??[]),purpose,inputs:words(inputs),outputs:words(outputs),dependencies:words(dependencies),action:action??'insert'})]
})))
export const entryIdentity=id=>Object.hasOwn(identityEntries,id)?identityEntries[id]:undefined
const rules=Object.freeze({T4:Object.freeze({measure:'T4',points:'T4-points',cost:'T4-cost'}),T7:Object.freeze({compare:'T7',budget:'T7-budget'}),T8:Object.freeze({residual:'T8',theorem:'T8-theorem'})})
export function atgMode(n){
 const rule=n&&Object.hasOwn(rules,n.tool)?rules[n.tool]:null,mode=n?.config?.mode
 if(!rule)return {key:n?.tool,modeStatus:null}
 if(mode===undefined||((n.tool==='T7'||n.tool==='T8')&&mode==='legacy'))return {key:n.tool,modeStatus:'legacy',mode:'legacy'}
 if(typeof mode==='string'&&Object.hasOwn(rule,mode))return {key:rule[mode],modeStatus:null,mode}
 return {key:n.tool,modeStatus:'unknown',mode:typeof mode==='string'?mode:'（未识别值）'}
}
export function nodeIdentity(n,{scene,computed}={}){
 if(!n)return
 const f=n.type==='atg'?atgMode(n):{key:n.type,modeStatus:null},base=entryIdentity(f.key)
 const validWire=e=>e.kind==='data'&&typeof e.to==='string'&&e.to.startsWith(n.id+'.')
 const boundT1=(scene?.edges??[]).some(e=>validWire(e)&&e.to===n.id+'.tensor')
 const t1Missing=n.broken?.includes('tensor')&&!n.inputSnapshots?.tensor
 const t1View=n.type==='atg'&&n.tool==='T1'&&(boundT1||t1Missing)
 const title=f.modeStatus==='unknown'?base?.legacyTitle??n.type:t1View?'张量查看器':base?.title??n.type
 const role=t1View?'view':base?.role??'basic'
 const d=base?new Set([base.title,base.legacyTitle,title]):null
 const displayInstance=d?.has(n.name)?'':n.name
 const val=computed?.values?.[n.id],result=computed?.results?.[n.id],error=computed?.errors?.[n.id]
 const state=f.modeStatus==='unknown'?'unrecognized':n.type==='snapshot'||n.type==='waveform'&&n.snapshot||n.type==='externalPlot'&&n.frozen!==undefined?'frozen':
   n.type==='externalSource'?({offline:'offline',failed:'invalid',disconnected:'invalid',running:'running',receiving:'running',starting:'running',stopping:'running',completed:'completed',snapshot:'frozen',frozen:'frozen',cancelled:'stopped',stopped:'stopped'})[val?.state]??'offline':
   n.type==='nnTrainer'&&!n.broken?.length&&['WAITING','NOT_READY'].includes(result?.error?.code)&&!computed?.states?.[n.id]?.error?'offline':
   n.broken?.length||error?'invalid':computed?.pending?.some(p=>p.id===n.id)?'pending':(scene?.edges??[]).some(validWire)||computed?.dependencies?.some(e=>e.to.startsWith(n.id+'.'))?'connected':'independent'
 return {...base,title,role,displayInstance,mode:f.mode,modeStatus:f.modeStatus,state,error,engine:result?.engine??val?.engine}
}
export const states=Object.freeze({unrecognized:'模式未识别',frozen:'冻结',invalid:'失效',offline:'未运行',running:'运行中',completed:'已完成',stopped:'已停止',pending:'等待计算',connected:'已连接',independent:'独立'})
