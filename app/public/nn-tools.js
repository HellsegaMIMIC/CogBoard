// Bounded data-driven whiteboard tools. Computation is pure; only an explicit
// trainer command in the host may dispatch work to the local science service.
const plain=x=>!!x&&Object.getPrototypeOf(x)===Object.prototype;
const finite=(x,abs=1e100)=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=abs;
const integer=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
function check(test,message){if(!test)throw Error(message)}
const own=(x,k)=>Object.hasOwn(x,k);
function keys(x,names){check(plain(x)&&Object.keys(x).every(k=>names.includes(k)),'工具配置字段无效')}
const layerKinds=['linear','relu','tanh','sigmoid','softmax'];
const losses=['mse','bce','crossEntropy'], optimizers=['sgd','adam'];
export const historyLimit=320;
export const stepLimit=10000;
const inbound=(id,label,accepts)=>({id,label,accepts});
const outbound=(id,label,type,more={})=>({id,label,type,readOnly:true,...more});
const card=(type,value,more={})=>({ok:true,type,value,...more});
const ui=()=>import('./nn-ui.js').then(m=>m.nnUI);
const observed=['scalar','matrix','vector','tensor','points','conditions','series','nn-dataset','nn-network','nn-trace','external-plot','circuit-state','exact','expression','symbolic','functionGroup'];
function matrix(x,rows=null,cols=null,maxRows=96,limit=1e6){
 return Array.isArray(x)&&integer(x.length,1,maxRows)&&(rows===null||x.length===rows)&&
  Array.isArray(x[0])&&integer(x[0].length,1,16)&&(cols===null||x[0].length===cols)&&
  x.every(row=>Array.isArray(row)&&row.length===x[0].length&&row.every(v=>finite(v,limit)));
}
export function validateDataset(d){
 keys(d,['features','targets','split']);
 check(matrix(d.features)&&matrix(d.targets,d.features.length),'样本必须是 1–96 行、每行 1–16 个有限数值（绝对值不超过 10⁶），特征与标签行数相同');
 check(Array.isArray(d.split)&&d.split.length===d.features.length&&d.split.every(x=>['train','validation'].includes(x))&&d.split.includes('train'),'每行须标为训练或验证，至少保留一条训练样本');
 return d;
}
export function validateNetwork(c){
 keys(c,['inputSize','layers']); check(integer(c.inputSize,1,16)&&Array.isArray(c.layers)&&integer(c.layers.length,1,6),'网络支持 1–16 个输入和 1–6 个全连接层');
 let count=0,prev=c.inputSize;
 for(const l of c.layers){keys(l,['size','activation']);check(integer(l.size,1,16)&&layerKinds.includes(l.activation)&&(l.activation!=='softmax'||l.size>=2),'每层需要 1–16 个单元及受支持的激活函数');count+=(prev+1)*l.size;prev=l.size}
 check(count<=192,'教学模型最多 192 个可训练参数');
 return c;
}
export function validateTrainer(c){
 keys(c,['settings','sampleIndex','runSteps']);keys(c.settings,['learningRate','optimizer','loss','seed']);
 const a=c.settings;
 check(finite(a.learningRate)&&a.learningRate>=1e-6&&a.learningRate<=1&&optimizers.includes(a.optimizer)&&losses.includes(a.loss)&&integer(a.seed,0,2147483647),'优化器、损失函数、学习率（0.000001–1）或随机种子无效');
 check(integer(c.sampleIndex,0,95)&&integer(c.runSteps??10,1,25),'样本序号或每批步数（1–25）无效');
 return c;
}
// Check any persisted backend output before accepting a board or publishing ports.
function safeTree(data,depth=0,count={n:0}){
 check(++count.n<=24000&&depth<=12,'训练记录结构超限');
 if(data===null||typeof data==='boolean'||finite(data)||typeof data==='string'&&data.length<=120)return;
 check(Array.isArray(data)||plain(data),'训练记录含非法值');
 if(Array.isArray(data)){for(const x of data)safeTree(x,depth+1,count)}
 else for(const [k,x] of Object.entries(data)){check(/^[A-Za-z0-9_-]{1,60}$/.test(k)&&!['constructor','prototype','__proto__'].includes(k),'训练记录字段无效');safeTree(x,depth+1,count)}
}
const vec=(v,len=null)=>Array.isArray(v)&&integer(v.length,1,16)&&(len===null||v.length===len)&&v.every(x=>finite(x));
export function validateTraining(t){
 keys(t,['signature','step','history','trace','checkpoint','engine','version']);
 check(typeof t.signature==='string'&&t.signature.length<=105000&&typeof t.version==='string'&&t.version.length<=100&&t.engine==='PyTorch'&&integer(t.step,0,stepLimit),'训练记录版本、来源或步数无效');
 check(Array.isArray(t.history)&&integer(t.history.length,1,historyLimit),'训练记录历史无效');
 let last=-1;
 for(const h of t.history){keys(h,['step','trainingLoss','validationLoss']);check(integer(h.step,last+1,t.step)&&finite(h.trainingLoss)&&h.trainingLoss>=0&&(h.validationLoss===null||finite(h.validationLoss)&&h.validationLoss>=0),'训练历史步数、损失或顺序无效');last=h.step}
 check(last===t.step,'训练历史与保存步数不匹配');
 check(plain(t.checkpoint)&&plain(t.trace)&&t.trace.step===t.step&&t.trace.phase==='after','保存的检查点或追踪阶段无效');
 const q=t.trace;
 check(vec(q.input)&&vec(q.inputGradient,q.input.length)&&vec(q.output)&&vec(q.target,q.output.length)&&finite(q.loss)&&q.loss>=0&&Array.isArray(q.layers)&&integer(q.layers.length,1,6),'追踪输入、输出或损失无效');
 let before=q.input.length;
 for(const layer of q.layers){
  check(plain(layer)&&vec(layer.bias)&&vec(layer.preactivation,layer.bias.length)&&vec(layer.activation,layer.bias.length)&&vec(layer.biasGradient,layer.bias.length)&&vec(layer.activationGradient,layer.bias.length)&&matrix(layer.weights,layer.bias.length,before,16,1e100)&&matrix(layer.weightGradient,layer.bias.length,before,16,1e100),'分层参数或梯度形状不匹配');
  before=layer.bias.length;
 }
 check(before===q.output.length,'输出尺寸与末层不匹配');
 check(t.checkpoint.step===t.step&&integer(q.sampleIndex,0,95)&&['train','validation'].includes(q.split),'检查点或样本追踪与记录不符');
 safeTree(t.checkpoint);safeTree(t.trace);
 check(JSON.stringify(t).length<=230000,'保存的训练记录超过容量限制');
 return t;
}
const dtype={type:'nn-dataset',label:'带标签数据集',id:'dataset',readOnly:true};
const model={type:'nn-network',label:'网络规格',id:'network',readOnly:true};
const trainerInputs=[inbound('dataset','带标签样本',['nn-dataset']),inbound('network','网络规格',['nn-network']),inbound('rate','学习率（可选标量）',['scalar'])];
const trainerOutputs=[
 outbound('trace','前向／反向记录','nn-trace'),outbound('series','训练与验证损失','series'),
 outbound('output','样本预测','vector'),outbound('weights','末层权重','matrix'),outbound('gradient','末层权重梯度','matrix'),
 outbound('loss','训练损失','scalar',{shape:[1,1]}),outbound('step','训练步数','scalar',{shape:[1,1]})
];
function dataInput(ctx,name){
 const r=ctx.input(name,false);
 if(!r)throw Error('请连接「'+trainerInputs.find(x=>x.id===name).label+'」');
 return r.value;
}
export function trainerRequest(scene,n,computed){
 // Use the exact producer outputs, including optional matrix bindings and
 // scalar expressions, via the same evaluator API as the stored card.
 const state=computed.states?.[n.id];
 if(!state?.input)throw Error(computed.errors?.[n.id]??'请先连接数据集和神经网络');
 return state.input;
}
export function signatureOf(network,dataset,settings){
 const {seed,optimizer,loss}=settings;
 // Store exact structural input (not a collision-prone short fingerprint).
 // A learning-rate edit is intentionally permitted during a paused run.
 return JSON.stringify([network,dataset,seed,optimizer,loss]);
}
function normalOutput(port,t,n){
 const q=t?.trace,layer=q?.layers.at(-1);
 if(port==='trace')return card('nn-trace',q);
 if(port==='series')return card('series',{format:'indexed-v1',title:n.name,engine:t.engine,axis:{kind:'step',unit:'step'},
  lines:[{id:'train-loss',label:'训练损失',unit:'1',points:t.history.map(h=>[h.step,h.trainingLoss])},
   {id:'validation-loss',label:'验证损失',unit:'1',points:t.history.filter(h=>h.validationLoss!==null).map(h=>[h.step,h.validationLoss])}].filter(l=>l.points.length)});
 if(port==='output')return card('vector',q.output,{shape:[q.output.length,1],orientation:'column'});
 if(port==='weights'||port==='gradient'){const v=port==='weights'?layer.weights:layer.weightGradient;return card('matrix',v,{shape:[v.length,v[0].length]})}
 if(port==='loss')return card('scalar',t.history.at(-1).trainingLoss,{shape:[1,1]});
 if(port==='step')return card('scalar',t.step,{shape:[1,1]});
 throw Error('未知训练输出');
}
function validateGraph(c){
 keys(c,['direction','layer','stage']);check((c.direction===undefined||['forward','backward'].includes(c.direction))&&
  (c.layer===undefined||integer(c.layer,0,5))&&(c.stage===undefined||integer(c.stage,0,23)),'图视图配置无效');
}
function validateProbe(c){
 keys(c,['path']);check(typeof c.path==='string'&&c.path.length<=120&&(!c.path||/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+){0,9}$/.test(c.path))&&
  !c.path.split('.').some(k=>['__proto__','prototype','constructor'].includes(k)),'探针路径只支持字段名或数字下标，用点分隔');
}
function readPath(x,path){
 if(!path)return x;
 for(const k of path.split('.')){check(x!==null&&typeof x==='object'&&own(x,k),'探针字段不存在：'+k);x=x[k]}
 return x;
}
function describeValue(value,original={}){
 if(Number.isFinite(value))return {type:'scalar',shape:[1,1]};
 if(Array.isArray(value)&&value.length&&value.length<=20&&value.every(Number.isFinite))return {type:'vector',shape:[value.length,1],orientation:'column'};
 if(Array.isArray(value)&&value.length&&value.length<=20&&Array.isArray(value[0])&&value[0].length&&value[0].length<=20&&value.every(x=>Array.isArray(x)&&x.length===value[0].length&&x.every(Number.isFinite)))return {type:'matrix',shape:[value.length,value[0].length]};
 return {type:original.type??'nn-observed',shape:original.shape};
}
export const tools={
 nnDataset:{loadUI:ui, validate:n=>validateDataset(n.config),allowLocalUnbind:true,
  ports:()=>({inputs:[inbound('features','特征矩阵（可选）',['matrix']),inbound('targets','标签矩阵（可选）',['matrix'])],outputs:[dtype]}),
  compute(n,ctx){
   const features=ctx.input('features',false)?.value??n.config.features,targets=ctx.input('targets',false)?.value??n.config.targets;
   const value=validateDataset({...n.config,features,targets});ctx.setState(value);return card('nn-dataset',value);
  }},
 nnNetwork:{loadUI:ui,validate:n=>validateNetwork(n.config),ports:()=>({inputs:[],outputs:[model]}),compute:n=>card('nn-network',n.config)},
 nnTrainer:{loadUI:ui,
  validate(n){validateTrainer(n.config);if(n.training!==undefined)validateTraining(n.training)},
  ports:()=>({inputs:trainerInputs,outputs:trainerOutputs}),
  compute(n,ctx){
   const network=dataInput(ctx,'network'),dataset=dataInput(ctx,'dataset');
   const rate=ctx.input('rate',false)?.value,settings={...n.config.settings,...(rate===undefined?{}:{learningRate:rate})};
   validateTrainer({...n.config,settings});validateDataset(dataset);validateNetwork(network);
   check(dataset.features[0].length===network.inputSize&&dataset.targets[0].length===network.layers.at(-1).size,'网络输入／输出尺寸与数据集的特征／标签不一致');
   check(n.config.sampleIndex<dataset.features.length,'要观察的样本序号超出数据集行数');
   const signature=signatureOf(network,dataset,settings), valid=n.training?.signature===signature;
   const training=valid?n.training:null;
   const input={network,dataset,settings,signature,sampleIndex:n.config.sampleIndex,checkpoint:training?.checkpoint};
   const trace=training?.trace.sampleIndex===n.config.sampleIndex?training.trace:undefined;
   ctx.setState({input,step:training?.step??0,history:training?.history??[],trace,traceStale:!!training&&!trace,stale:!!n.training&&!valid,engine:training?.engine});
   if(!training)return {ok:false,error:{code:valid?'WAITING':'NOT_READY',message:n.training?'结构、样本或训练方法已变化；旧结果未采用，显式运行会从零开始。':'尚未训练。可先点观察前向/梯度，或单步训练。'}};
   return card('nn-trace',trace,{engine:training.engine,version:training.version});
  },
  readOutput(n,state,port){
   check(state?.history?.length,'训练结果尚未生成');
   if(!['series','loss','step'].includes(port))check(state.trace,'样本选择已变化，点训练器的「仅计算」刷新该样本追踪');
   return normalOutput(port,n.training,n)
  }},
 nnGraph:{loadUI:ui,validate:n=>validateGraph(n.config),
  ports:()=>({inputs:[inbound('trace','可选：展开运算追踪',['nn-trace'])],outputs:[]}),
  compute(n,ctx){
   let trace,issue;try{trace=ctx.input('trace',false)?.value}catch(e){issue=e.message}
   // Generic topology (real data edges, never visually drawn arrows).
   const ptr=new Map(ctx.scene.nodes.map(x=>[x.id,x]));
   const dependencies=ctx.result.dependencies.filter(d=>d.to.split('.')[0]!==n.id).slice(0,100).map(d=>{
    const a=d.from.split('.')[0],b=d.to.split('.')[0],from=ptr.get(a),to=ptr.get(b);
    return {from:d.from,to:d.to,fromName:from?.name??a,toName:to?.name??b,
     value:ctx.result.states[a]?.trace?.output??((ctx.result.values[a]===null||typeof ctx.result.values[a]==='number')?ctx.result.values[a]:undefined)};
   });
   const value={trace,issue,dependencies};ctx.setState(value);return card('nn-graph',value);
  }},
 nnProbe:{loadUI:ui,validate(n){
  validateProbe(n.config);
  if(n.readings!==undefined){
   check(Array.isArray(n.readings)&&n.readings.length<=24,'最多保留 24 次探针手动读数');
   let prev=-1;
   for(const r of n.readings){
    keys(r,['revision','source','path','value']);
    check(integer(r.revision,prev,1e14)&&typeof r.source==='string'&&r.source.length<=200,'探针读数来源或修订无效');prev=r.revision;
    validateProbe({path:r.path});
    check(finite(r.value)||Array.isArray(r.value)&&integer(r.value.length,1,20)&&r.value.every(x=>finite(x)),'手动留存仅支持有限标量或不超过 20 维的向量；矩阵请用既有冻结快照');
   }
  }
 },
  ports(n,ctx){
   const r=ctx.source('signal'),meta=ctx.state?.output;
   return {inputs:[inbound('signal','观测源',observed)],outputs:[outbound('value','探针读数',n.config.path?(meta?.type??'unknown'):(r?.type??'unknown'),
    n.config.path?(meta??{}):(r?{shape:r.shape,orientation:r.orientation,unit:r.unit}:{}))]};
  },
  compute(n,ctx){
   const src=ctx.upstream('signal'),r=ctx.input('signal');
   const value=readPath(r.value,n.config.path),output=n.config.path?describeValue(value):{type:r.type,shape:r.shape,orientation:r.orientation,unit:r.unit};
   const history=src?.port==='loss'?src.state?.history?.slice(-12):(value?.format==='indexed-v1'?value.lines?.map(l=>({label:l.label,points:l.points.slice(-12)})):undefined);
   ctx.setState({value,source:src?{name:src.node.name,port:src.port,id:src.node.id,label:src.node.name+" · "+src.port}:null,type:output.type,unit:output.unit,history,output});
   return card(output.type,value,output);
  }}
};
