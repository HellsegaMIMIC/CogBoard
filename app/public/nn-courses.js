// Recipes only. Every card is the same independently insertable tool and
// every numerical relationship is a typed, removable whiteboard data edge.
export const NN_TAB='神经网络与数据';
const entries=[
 ['nn-holdout','灯亮不亮：写规则与学规则','先预测被留出的第四行，再只用前三行训练。把第四行加入训练不等于通过独立测试。',7,5,['数据集','网络规格','训练','计算图','梯度探针','双通道示波器','讲解便签']],
 ['nn-xor','异或：非线性的用处','用同一批样本观察两层感知机。删除隐藏层后重新训练，比较验证损失与单样本轨迹。',7,5,['数据集','两层全连接模型','训练','计算图','梯度探针','双通道示波器','讲解便签']],
 ['nn-attention','拆开看：单头注意力','修改 Q、K、V，追踪转置、点积、缩放、逐行 Softmax 与加权求和。不是完整 Transformer。',11,9,['普通矩阵 Q、K、V','标量','既有运算卡','数据探针','讲解便签']],
 ['nn-convolution','滑动窗口：一维信号与核','观察同一套向量和运算卡如何在序列上滑动，对照核翻转前后。不是完整 CNN。',5,3,['信号向量','核向量','既有运算卡','数据探针','讲解便签']]
];
export const nnCourses=Object.freeze(entries.map(([id,title,summary,count,edges,parts])=>Object.freeze({
 id,title,summary,count,edges,parts,group:NN_TAB,
 dependency:id==='nn-holdout'||id==='nn-xor'?'本机 PyTorch CPU · 由学习者显式开始':'本机 Math.js · 不需要启动训练',
 action:'data-nn-course="'+id+'"'
})));
const link=(a,b)=>[a,b];
export function createNnRecipe(key,{node,edge,empty}){
 const info=nnCourses.find(d=>d.id===key);
 if(!info)throw Error('未知神经网络实验');
 const s=empty(info.title), names=new Map();
 const add=(id,type,x,y,name,extra={})=>{const a=node(type,x,y,{name,...extra});names.set(id,a.id);s.nodes.push(a);return a};
 const set=(conns)=>{for(const [from,to] of conns){
   const [a,p]=from.split('.'),[b,q]=to.split('.');s.edges.push(edge(names.get(a)+'.'+p,names.get(b)+'.'+q,'data'));
 }};
 function note(x,y,text){add('note','sticky',x,y,'可删除的讲解',{w:393,h:220,text})}
 if(key==='nn-holdout'||key==='nn-xor'){
   const xor=key==='nn-xor';
   add('dataset','nnDataset',0,30,xor?'异或样本（两行验证）':'合格／复检的标注',{config:xor?{
    features:[[0,0],[0,1],[1,0],[1,1],[.08,.1],[.95,.08]],targets:[[0],[1],[1],[0],[0],[1]],split:['train','train','train','train','validation','validation']
   }:{features:[[0,0],[0,1],[1,0],[1,1]],targets:[[0],[0],[1],[0]],split:['train','train','train','validation']}});
   add('network','nnNetwork',0,530,xor?'模型：2 → 4 → 1':'模型：单个神经元',{config:{inputSize:2,layers:xor?[{size:4,activation:'tanh'},{size:1,activation:'sigmoid'}]:[{size:1,activation:'sigmoid'}]}});
   add('trainer','nnTrainer',560,165,'训练与检查点',{h:474,config:{settings:{learningRate:xor?.03:.20,optimizer:xor?'adam':'sgd',loss:'bce',seed:42},sampleIndex:xor?4:3,runSteps:15}});
   add('graph','nnGraph',1120,0,'追踪这条样本',{config:{direction:'forward',stage:0}});
   add('probe','nnProbe',1120,520,'观察第一层的权重梯度',{config:{path:'layers.0.weightGradient'}});
   add('plot','externalPlot',560,675,'训练与验证损失',{w:468,h:355});
   note(0,1060,xor?'先问：一条直线能分开四个角上的两类吗？观察前向和梯度，再连续训练。把隐藏层去掉，保留同一数据划分重训：比较损失和两条独立验证样本。':'规则是「合格且不需复检」。先猜第 4 行；只训练前 3 行，留意验证损失可能不随训练损失下降。把第 4 行改为训练再比较；它已经不是独立验证。');
   set([link('dataset.dataset','trainer.dataset'),link('network.network','trainer.network'),link('trainer.trace','graph.trace'),
    link('trainer.trace','probe.signal'),link('trainer.series','plot.seriesA')]);
 }else if(key==='nn-attention'){
   add('q','matrix',0,0,'查询 Q',{rows:[[1,0],[0,1]]});add('k','matrix',0,248,'键 K',{rows:[[1,0],[0,1],[1,1]]});
   add('v','matrix',0,515,'值 V',{rows:[[1,0],[0,1],[.5,.5]]});add('kt','calculation',350,234,'转置键：Kᵀ',{operation:'transpose'});
   add('scores','calculation',706,65,'点积：QKᵀ',{operation:'multiply'});
   add('scale','scalar',695,379,'缩放因子 1/√d',{symbol:'scale_nn',source:'1/sqrt(2)'});
   add('scaled','calculation',1047,65,'缩放分数',{operation:'scale'});
   add('weights','calculation',1047,370,'从分数到注意力权重',{operation:'softmaxRows'});
   add('output','calculation',1414,370,'加权求和：权重 × V',{operation:'multiply'});
   add('probe','nnProbe',1781,364,'读第一条查询的输出',{config:{path:'0'}});
   note(409,680,'先预测：把 Q 的首行从 [1,0] 改为 [0,1]，它会更偏向哪个键？Softmax 每一行加总为 1。以 V 的行数匹配键数，维度 d 改变也应同步更新缩放。');
   set([link('k.value','kt.left'),link('q.value','scores.left'),link('kt.value','scores.right'),link('scores.value','scaled.right'),link('scale.value','scaled.left'),
    link('scaled.value','weights.left'),link('weights.value','output.left'),link('v.value','output.right'),link('output.value','probe.signal')]);
 }else{
   add('src','vector',0,0,'一维信号',{values:[0,0,1,3,2,0],orientation:'row'});add('kernel','vector',0,269,'核：前差分',{values:[-1,1],orientation:'row'});
   add('op','calculation',360,115,'滑窗点积 · 无填充',{operation:'correlate1d'});
   add('probe','nnProbe',718,85,'读滑窗结果',{config:{path:''}});
   note(363,435,'先手算信号前三个窗口的点积。把核 [-1,1] 改成 [1,-1] 观察符号翻转。此卡不翻转核，是常用的有效窗口互相关；若想做数学定义下的卷积，先翻核。');
   set([link('src.value','op.left'),link('kernel.value','op.right'),link('op.value','probe.signal')]);
 }
 return s;
}
