// One local Math.js instance for every real-time path: canvas, editor, MCP,
// plot sampling and tests. No dependency on a Python session or a CDN.
async function loadMath() {
  const config = {
    matrix: 'Array', predictable: true, number: 'number',
    // A small nonzero pivot is *not* an exact zero. Avoid Math.js' default
    // absolute tolerance when it checks pivots during determinant evaluation.
    absTol: Number.MIN_VALUE, relTol: Number.EPSILON
  };
  if (typeof document === 'undefined') {
    const { create, all } = await import('mathjs');
    return create(all, config);
  }
  // lib/browser/math.js is a UMD classic script, not an ES module.
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/mathjs.js';
    script.onload = resolve;
    script.onerror = () => reject(Error('本地 Math.js 加载失败，请检查 npm ci 和本地服务'));
    document.head.append(script);
  });
  return globalThis.math.create(config);
}

export const math = await loadMath();
export const mathVersion = math.version;
export const engineInfo = Object.freeze({engine:'Math.js', version:mathVersion, precision:'approx'});
const counts = Object.create(null);
export function countCall(method) { counts[method] = (counts[method] || 0) + 1; }
export function engineEvidence() { return { ...engineInfo, calls:{...counts} }; }
function invoke(method,...args) {
  countCall(method);
  return math[method](...args);
}

export const matrixLimit = 20;
function fail(code, message) { throw Object.assign(Error(message),{code}); }
const dimensions = shape => shape.join('×');
export function matrixShape(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length>matrixLimit ||
      !Array.isArray(rows[0]) || !rows[0].length || rows[0].length>matrixLimit)
    fail('SHAPE','矩阵必须有 1–'+matrixLimit+' 行和 1–'+matrixLimit+' 列');
  const n=rows[0].length, bad=rows.findIndex(r=>!Array.isArray(r)||r.length!==n);
  if (bad!==-1) fail('SHAPE','矩阵第 '+(bad+1)+' 行不是 '+n+' 列；请将每一行补齐为相同长度');
  return [rows.length,n];
}
function finite(x, output) {
  if (!Number.isFinite(x)) fail(output ? 'RANGE':'DOMAIN',output
    ? '结果超出实数范围，请缩小输入或切换到精确运算'
    : '输入含未定义值或非数字，请检查每个分量或单元格');
  return x===0 ? 0 : x;
}
// A direction is data, not inferred from the other operand. Shapes are checked
// rather than trusted. The document never holds Matrix or Fraction instances.
function typed(input,output=false) {
  if (!input||typeof input!=='object') fail('TYPE','缺少带类型的输入');
  const {type,value,orientation='column'}=input;
  let data;
  if (type==='matrix') {
    const shape=matrixShape(value);
    data={type,value:Array.from(value,r=>Array.from(r,x=>finite(x,output))),shape};
  } else if (type==='vector') {
    if(!Array.isArray(value)||!value.length||value.length>matrixLimit)
      fail('SHAPE','向量必须有 1–'+matrixLimit+' 个分量');
    if(!['row','column'].includes(orientation)) fail('DIRECTION','向量方向应为 row 或 column');
    data={type,value:Array.from(value,x=>finite(x,output)),orientation,
      shape:orientation==='row'?[1,value.length]:[value.length,1]};
  } else if(type==='scalar') data={type,value:finite(value,output),shape:[1,1]};
  else fail('TYPE','只支持实数标量、向量与矩阵');
  if(input.shape!==undefined && (!Array.isArray(input.shape)||input.shape.length!==2||
     input.shape[0]!==data.shape[0]||input.shape[1]!==data.shape[1]))
     fail('SHAPE','声明的尺寸与数据或方向不符，实际为 '+dimensions(data.shape));
  return data;
}
const vector=x=>x.type==='vector', scalar=x=>x.type==='scalar';
const rectangular=x=>!vector(x)?x.value:x.orientation==='row'?[x.value]:x.value.map(v=>[v]);
const asVector=(matrix,orientation)=>({type:'vector',value:matrix.flat(),orientation});
function evaluate(op,a,b) {
  switch(op) {
    case 'softmaxRows': {
      if(a.type!=='matrix')fail('TYPE','逐行 Softmax 需要矩阵数据');
      if(a.unit&&a.unit!=='1')fail('UNIT','指数的输入须为无量纲');
      // Subtract each maximum before exponentiation, including large logits.
      return {type:'matrix',value:a.value.map(row=>{
        const pivot=invoke('max',row), exp=invoke('map',invoke('subtract',row,pivot),x=>invoke('exp',x));
        return invoke('divide',exp,invoke('sum',exp));
      })};
    }
    case 'correlate1d': {
      if(!vector(a)||!vector(b))fail('TYPE','一维互相关需要信号与卷积核两个向量');
      const length=a.value.length-b.value.length+1;
      if(length<1)fail('SHAPE','有效窗口模式下，卷积核不能比信号长');
      return {type:'vector',orientation:a.orientation,
        value:Array.from({length},(_,i)=>invoke('dot',a.value.slice(i,i+b.value.length),b.value))};
    }
    case 'transpose': {
      if(scalar(a)) fail('TYPE','转置需要矩阵或向量');
      const result=invoke('transpose',rectangular(a));
      return vector(a)?asVector(result,a.orientation==='row'?'column':'row'):{type:'matrix',value:result};
    }
    case 'determinant': {
      if(a.type!=='matrix') fail('TYPE','行列式需要方阵');
      if(a.shape[0]!==a.shape[1]) fail('SHAPE','行列式需要方阵；当前矩阵 '+dimensions(a.shape)+'，请将行数和列数改为一致');
      // Preserve the 1.1 safe-integer case with library rational arithmetic;
      // convert only the final result for this *approximate* display path.
      const integers=a.value.every(r=>r.every(Number.isSafeInteger));
      const matrix=integers ? a.value.map(r=>r.map(x=>invoke('fraction',x))) : a.value;
      const det=invoke('det',matrix);
      return {type:'scalar',value:integers?invoke('number',det):det};
    }
    case 'dot':
    case 'outer': {
      if(!vector(a)||!vector(b)) fail('TYPE','点积和外积都需要两个向量');
      if(op==='dot') {
        if(a.value.length!==b.value.length) fail('SHAPE','点积需要两个等长向量：'+a.value.length+' 与 '+b.value.length+' 个分量');
        return {type:'scalar',value:invoke('dot',a.value,b.value)};
      }
      // Deliberately define outer(u,v) as u_col × v_row regardless of
      // storage direction. This conversion is never performed by multiply.
      return {type:'matrix',value:invoke('multiply',a.value.map(v=>[v]),[b.value])};
    }
    case 'scale': {
      if(!scalar(a)&&!scalar(b)) fail('TYPE','数乘需要至少一个标量');
      const target=scalar(a)?b:a;
      return {type:target.type,orientation:target.orientation,value:invoke('multiply',a.value,b.value)};
    }
    case 'add': {
      if(a.type!==b.type||a.orientation!==b.orientation||dimensions(a.shape)!==dimensions(b.shape))
        fail('SHAPE','加法需两侧同类型、同尺寸且方向一致：'+dimensions(a.shape)+' 与 '+dimensions(b.shape));
      return {type:a.type,orientation:a.orientation,value:invoke('add',a.value,b.value)};
    }
    case 'multiply': {
      if (scalar(a)||scalar(b)) fail('TYPE','标量与其他对象相乘，请选「数乘」');
      if (vector(a)&&vector(b)) fail('TYPE','两个向量请明确选择「点积」或「外积」，不会自动转置');
      if(a.shape[1]!==b.shape[0]) {
        const repair=vector(a)&&a.orientation==='column'?'；左侧为列向量，若需行向量请显式转置':
          vector(b)&&b.orientation==='row'?'；右侧为行向量，若需列向量请显式转置':
          vector(b)?'；请把右向量改为 '+a.shape[1]+' 个分量':'';
        fail('SHAPE','尺寸不匹配：左侧 '+dimensions(a.shape)+'，右侧 '+dimensions(b.shape)+'；请让左侧列数等于右侧行数'+repair);
      }
      const product=invoke('multiply',rectangular(a),rectangular(b));
      if(vector(a)&&a.orientation==='row') return asVector(product,'row');
      if(vector(b)&&b.orientation==='column') return asVector(product,'column');
      return {type:'matrix',value:product};
    }
    default: fail('OPERATION','Math.js 实时引擎不支持该运算');
  }
}

const unary=new Set(['transpose','determinant','softmaxRows']);
const supported=new Set([...unary,'add','scale','multiply','dot','outer','correlate1d']);
export function computeRequest(request={}) {
  const {operation,inputs,precision='approx',requestId,revision}=request;
  const scope={...engineInfo,operation,requestId,revision,precision};
  try {
    if(precision!=='approx') fail('PRECISION','Math.js 实时路径只提供近似值，请选精确引擎，不会自动降级');
    if(!supported.has(operation)) fail('OPERATION','不支持的 Math.js 实时运算');
    if(!Array.isArray(inputs)||inputs.length!==(unary.has(operation)?1:2))
      fail('ARITY','请连接该运算所需的全部输入');
    const args=inputs.map(x=>typed(x));
    const result=typed(evaluate(operation,...args),true);
    return {...scope,ok:true,...result,diagnostics:{inputShapes:args.map(x=>x.shape)}};
  } catch(error) {
    return {...scope,ok:false,type:null,shape:null,error:{code:error.code||'COMPUTE',message:error.message}};
  }
}
