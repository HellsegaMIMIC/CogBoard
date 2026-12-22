import {evaluateScene,portSchema,isScientific,mathTypes,participates} from './compute.js';
import {renderLatex,curveD,vectorHTML,coefficientSlider} from './math.js';
import {node,edge,makeRoom,kinds} from './core.js';
import {matrixLimit,parseMatrixPaste} from './numeric.js';

const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const val=x=>Number.isFinite(x) ? (Math.abs(x)>=1e8||Math.abs(x)>0&&Math.abs(x)<1e-5?x.toExponential(5):String(+x.toFixed(6))) : '未定义';
// Keep an exact x coordinate visible near singularities: two close probes
// must not read as the same rounded input when one of them is undefined.
const probeText=x=>x===Math.PI/2?'π/2':x===-Math.PI/2?'−π/2':String(x);
const types={rationalArray:'精确数组',points:'点集',measurement:'测量',series:'序列样本',conditions:'条件依据',domains:'有限域',tuples:'有限元组',constraints:'等式约束',tensor:'张量',groups:'共享组',geometry:'几何',metric:'度量',budget:'预算',experiment:'实验',proof:'推理',scalar:'标量',matrix:'矩阵',vector:'向量',function:'函数',functionGroup:'函数图',expression:'解析式',unknown:'待计算'};
const operations={multiply:'矩阵乘法',transpose:'转置',determinant:'行列式',add:'相加',scale:'数乘',dot:'点积',outer:'外积',softmaxRows:'逐行 Softmax',correlate1d:'一维互相关（不翻核）',solve:'解方程组',leastSquares:'最小二乘'};
const dual={multiply:'A × B',transpose:'Aᵀ',determinant:'det A',add:'A + B',scale:'k · A',dot:'u · v',outer:'u ⊗ v',softmaxRows:'softmax(A)',correlate1d:'x ★ k',solve:'Ax = b',leastSquares:'min ‖Ax − b‖₂'};
const opHints={
 multiply:'左、右输入按矩阵形状相乘。内维须相等；行向量和列向量可用转置转换。',
 transpose:'把矩阵的行列互换；行向量变列向量，列向量变行向量。',
 determinant:'输入必须是方阵。若含未赋值的字母，改用「科学 → 符号行列式」。',
 add:'选择两个形状相同的输入。行向量与列向量的方向也须一致。',
 scale:'左侧连接标量参数或标量结果，右侧连接向量或矩阵。',
 dot:'连接两个等长向量，结果为标量。若要生成矩阵，请选外积。',
 outer:'连接两个向量，用各自的分量生成矩阵。顺序会改变行列。',
 softmaxRows:'对矩阵每一行先减去该行最大值再做指数归一化，要求输入无量纲。',
 correlate1d:'左端连接一维信号向量，右端连接卷积核向量，按有效窗口滑动求点积（不翻转卷积核）。',
 solve:'左侧连接方阵 A，右侧连接列向量 b。NumPy 求解 Ax = b，返回解和残差。',
 leastSquares:'左侧连接系数矩阵 A，右侧连接列向量 b。NumPy 最小化残差的二范数。'
};
const scienceOps={exact:'表达式 · SymPy',symbolicDet:'符号行列式 · SymPy',differentiate:'求导 · SymPy',integrate:'定积分 · SciPy',gradient:'梯度 · PyTorch（可选）'};
const exactOps=['exact','symbolicDet','differentiate'];
const orientation=v=>v==='row'?'行向量':'列向量';
const issue=e=>e?.message??e;
const measure=(d,label,k)=>Number.isFinite(d?.[k])?'<span data-diagnostic="'+k+'" title="'+d[k]+'">'+label+' '+val(d[k])+'</span>':'';
function diagnostic(d){
  if(!d)return '';
  const details=measure(d,'残差 ‖r‖₂','residualNorm')+measure(d,'误差估计','errorEstimate')+measure(d,'条件数','conditionNumber')+measure(d,'秩','rank');
  const warnings=[d.warning,d.determinantError,...(Array.isArray(d.warnings)?d.warnings:[])].filter(Boolean);
  return (details?'<div class="math-diagnostics">'+details+'</div>':'')+
    warnings.map(w=>'<small class="math-warning">'+html(issue(w))+'</small>').join('');
}
// Render only response metadata, not the engine a request was expected to use.
export function engineBadge(r,compact=false){
  if(!r)return '';
  const precision=r.precision==='exact'?'精确':r.precision==='approx'?'近似':'';
  const kind=r.type==='vector'&&r.orientation?orientation(r.orientation):types[r.type]??r.type;
  const shape=r.shape?.join(' × ');
  const name=r.engine?.replace(/^MathBoard\b/,'CogBoard');
  const engine=[name,r.version].filter(Boolean).join(' ');
  const summary=[engine,precision,kind,shape].filter(Boolean).join(' · ');
  if(!summary&&!r.pending)return '';
  const body=compact?[name,precision].filter(Boolean).join(' · '):summary;
  return '<small class="engine-badge'+(compact?' engine-compact':'')+'" data-engine="'+html(r.engine)+'" data-version="'+html(r.version)+'" data-precision="'+html(r.precision)+'" data-result-type="'+html(r.type)+'" title="'+html(summary)+'">'+html(r.pending?'正在计算…':body)+'</small>';
}
const colors=['#315cec','#008076','#ae5419','#8b47c7','#a74473','#b5790e','#287086','#516176'];
export const isCompute=n=>!!n&&mathTypes.has(n.type);
const typeOf=v=>typeof v==='number'?'scalar':Array.isArray(v)?(Array.isArray(v[0])?'matrix':'vector'):'unknown';
const dims=v=>Array.isArray(v)?(Array.isArray(v[0])?v.length+' × '+v[0].length:v.length+' 维'):'数值';
function latex(tex,fallback=tex){
  try{return renderLatex(tex)}catch{return '<code>'+html(fallback)+'</code>'}
}
function heatCell(x, mode, maxAbs) {
  const num = Number(x);
  if (!Number.isFinite(num)) return { cls: '', style: '', bar: '' };
  if (mode === 'prob') {
    const p = Math.max(0, Math.min(1, num));
    const alpha = p < 1e-4 ? 0.02 : 0.08 + p * 0.72;
    const cls = p >= 0.58 ? 'is-hi' : p < 1e-4 ? 'is-dim' : '';
    return {
      cls,
      style: 'background:rgba(49,92,236,' + alpha.toFixed(3) + ')',
      bar: '<span class="cm-bar" aria-hidden="true" style="width:' + (p * 100).toFixed(1) + '%"></span>'
    };
  }
  if (num === 0) return { cls: 'is-zero', style: '', bar: '' };
  const ratio = Math.min(1, Math.abs(num) / maxAbs);
  const alpha = (0.045 + ratio * 0.165).toFixed(3);
  return {
    cls: num > 0 ? 'is-pos' : 'is-neg',
    style: num > 0
      ? 'background:rgba(37,99,235,' + alpha + ')'
      : 'background:rgba(220,38,38,' + alpha + ')',
    bar: ''
  };
}
function mathTable(value,record={},opts={}){
  if(record.type==='expression'||typeof value==='string'){
    return '<div class="math-expression" data-compute-value data-raw="'+html(value)+'" title="'+html(value)+'">'+
      (record.latex?latex(record.latex,value):'<code>'+html(value)+'</code>')+'</div>';
  }
  if(!Array.isArray(value))return '<output class="compute-number" title="'+html(value)+'" data-compute-value>'+val(value)+'</output>';
  const matrix=Array.isArray(value[0]);
  const rows=matrix?value:record.orientation==='row'?[value]:value.map(x=>[x]);
  const numeric=rows.every(r=>r.every(x=>typeof x==='number'&&Number.isFinite(x)));
  const mode=numeric?(opts.mode==='prob'?'prob':'signed'):'';
  const maxAbs=mode==='signed'?Math.max(0,...rows.flat().map(Math.abs))||1:1;
  const cls='compute-result'+(mode?' is-heatmap is-'+mode:'');
  return '<div class="compute-scroll" tabindex="0" aria-label="完整结果，可滚动查看"><table class="'+cls+'" aria-label="'+dims(value)+'结果" data-compute-value><tbody>'+
    rows.map((row,i)=>'<tr><th scope="row">'+(i+1)+'</th>'+row.map(x=>{
      if(!mode)return '<td title="'+html(x)+'">'+val(x)+'</td>';
      const h=heatCell(x,mode,maxAbs);
      return '<td class="'+h.cls+'" style="'+h.style+'" title="'+html(x)+'">'+val(x)+h.bar+'</td>';
    }).join('')+'</tr>').join('')+
    '</tbody></table></div>';
}
function projection(v,n){
  if(!Array.isArray(v)||Array.isArray(v[0])||v.length<2)return '';
  if(n.projection&&Math.max(...n.projection)>=v.length)return '<small class="math-warning">投影分量超出向量长度，请重新选择</small>';
  const [a,b]=n.projection??[0,1];
  const scale=Math.max(1,Math.abs(v[a]),Math.abs(v[b])),x=76+57*(v[a]/scale),y=70-54*(v[b]/scale);
  return '<div class="projection"><svg data-plot="projection" viewBox="0 0 156 144" role="img" aria-label="所选两个分量的投影"><path d="M10 70h134M76 7v126" fill="none" stroke="#cad7e6"/><path d="M76 70L'+x+' '+y+'" fill="none" stroke="#315cec" stroke-width="3"/><circle cx="'+x+'" cy="'+y+'" r="5" fill="#315cec"/></svg><small title="('+val(v[a])+', '+val(v[b])+')">分量 '+(a+1)+' / '+(b+1)+' 投影</small></div>';
}
const edit=(label='编辑来源')=>'<button class="compute-edit" data-compute-edit data-noexport type="button">'+label+'</button>';
// Use a finite percentile per curve, not a single probe as the viewport scale.
// An extreme (but valid) reading remains visible numerically off the chart.
function verticalSpan(curves,rx){
  let span=0;
  for(const c of curves){
    if(c.error)continue;
    const series=Array.from({length:129},(_,i)=>Math.abs(c.run((i-64)*rx/64))).filter(Number.isFinite).sort((a,b)=>a-b);
    if(!series.length)continue;
    const band=series[Math.floor((series.length-1)*.94)];
    span=Math.max(span,band||series.at(-1));
  }
  if(!span)return 1;
  const full=span*1.15;
  if(!Number.isFinite(full))return span;
  const unit=10**Math.floor(Math.log10(full))/2;
  return unit>0 && Number.isFinite(Math.ceil(full/unit)*unit)? Math.ceil(full/unit)*unit:full;
}
function curveName(n,c,i){
  const direct=c.source?.replace(/\s/g,'').match(/^([A-Za-z]\w*)\(x\)$/);
  if(direct&&c.calls?.includes(direct[1])&&!n.curves?.[i]?.label)return direct[1];
  return c.label||String.fromCharCode(102+i);
}
function plots(n,curves,kSlider=false){
  const probe=n.probe??Math.PI/2;
  const samples=curves.map(c=>c.sample===undefined?c.run(probe):c.sample);
  const rx=Math.max(2*Math.PI,Math.abs(probe)*1.08);
  const span=verticalSpan(curves,rx);
  const parameter=n.parameter??'x';
  const grid=Array.from({length:9},(_,i)=>'<path d="M'+(24+i*38.75)+' 11V167" '+(i===4?'class="axis"':'')+'/>').join('')+
    Array.from({length:7},(_,i)=>'<path d="M24 '+(11+i*26)+'H334" '+(i===3?'class="axis"':'')+'/>').join('');
  const d=curves.map((c,i)=>{
    if(c.error)return '';
    const fn=x=>c.run(x*rx/(2*Math.PI));
    fn.denominators=c.run.denominators?.map(check=>x=>check(x*rx/(2*Math.PI)));
    return '<path data-curve="'+(i===0?'fn':i)+'" stroke="'+colors[i%colors.length]+'" d="'+curveD(fn,0,span)+'"/>';
  }).join('');
  const x=179+155*probe/rx;
  const marker='<path d="M'+x+' 11V167" stroke="#8e99ab" stroke-dasharray="3 4"/>'+samples.map((v,i)=>Number.isFinite(v)&&Math.abs(v)<=span?'<circle cx="'+x+'" cy="'+(89-(v/span)*78)+'" r="4" fill="'+colors[i%colors.length]+'" stroke="white"/>':'').join('');
  return '<div class="compute-plot"><div class="compute-formulas">'+curves.map((c,i)=>'<div><span class="compute-swatch" aria-hidden="true" style="color:'+colors[i%colors.length]+'"></span><button type="button" data-compute-edit data-read="formula" title="'+html(c.source)+'">'+latex(c.tex,c.source)+'</button></div>').join('')+
    '</div><svg data-plot="function" data-span="'+span+'" viewBox="0 0 358 188" aria-label="同轴函数图"><g class="compute-plot-grid">'+grid+'</g><g class="compute-curve">'+d+'</g>'+marker+
    '<g class="compute-plot-label"><text x="24" y="181" text-anchor="middle">'+val(-rx)+'</text><text x="179" y="181" text-anchor="middle">0</text><text x="334" y="181" text-anchor="middle">'+val(rx)+'</text><text x="18" y="17" text-anchor="end">'+val(span)+'</text><text x="18" y="168" text-anchor="end">'+val(-span)+'</text></g></svg>'+
    '<div class="compute-probes"><span title="'+html(probe)+'">在 '+html(parameter)+' = '+html(probeText(probe))+'</span>'+samples.map((v,i)=>'<label style="color:'+colors[i%colors.length]+'">'+html(curveName(n,curves[i],i))+' <output '+(i===0?'data-read="sample"':'')+' data-curve-result="'+i+'" title="'+html(v)+'">'+val(v)+'</output>'+(Number.isFinite(v)&&Math.abs(v)>span?' · 图外':'')+'</label>').join('')+'</div>'+(kSlider?coefficientSlider(n.k):'')+curves.filter(c=>c.error).map(c=>'<small class="compute-error" data-compute-error>'+html(issue(c.error))+'</small>').join('')+'</div>';
}
export function mathName(n){
  if(n.name!==kinds[n.type]?.[2])return n.name;
  if(n.type==='science'){
    if(n.operation==='exact')return n.precision==='exact'?'精确表达式':'数值代入';
    if(n.operation==='differentiate')return '求导 · d/d'+n.variable;
    return scienceOps[n.operation].split(' · ')[0];
  }
  if(n.type==='calculation')return operations[n.operation];
  if(n.type==='scalar')return '参数 · '+n.symbol;
  if(n.type==='function')return '函数 · '+n.symbol+'('+n.parameter+')';
  return n.name;
}
function sourceSummary(n,result){
  const link=result.dependencies.find(d=>d.to===n.id+'.source');
  const expr=link?result.values[link.from.split('.')[0]]:n.source;
  const prefix=n.operation==='differentiate'?'d/d'+n.variable+' ':
    n.operation==='integrate'?'∫ ['+n.lower+', '+n.upper+'] ':
    n.operation==='gradient'?'∇ ('+n.variables.join(', ')+') · ':'';
  const substitutions=n.variables?.length&&n.point?.length?
    '<span data-evaluation-point>代入 '+html(n.variables.map((name,i)=>name+' = '+n.point[i]).join('，'))+'</span>':'';
  const source=n.operation==='symbolicDet'?'det ['+n.rows.map(r=>r.join(', ')).join('; ')+']':
    prefix+(n.operation==='differentiate'?'('+expr+')':expr)+(n.operation==='integrate'?' d'+n.variable:'');
  return '<code class="science-source" title="'+html(source)+'">'+(link?'<span title="引用上游解析式">↳ </span>':'')+html(source)+'</code>'+substitutions;
}
const hasInput=(s,n,key)=>s.edges.some(e=>e.kind==='data'&&e.to===n.id+'.'+key);
function summary(r,v){
  if(!r)return dims(v);
  const label=r.type==='vector'?orientation(r.orientation):types[r.type];
  return [label,r.shape?.join(' × ')].filter(Boolean).join(' · ')||dims(v);
}
const pendingCard=()=>'<div class="compute-card"><small class="math-pending" role="status"><span>本机计算中…</span></small>'+edit()+'</div>';
export function computeCard(n,result,scene){
  if(!isCompute(n)||!result)return null;
  const value=result.values[n.id],error=result.errors[n.id],curves=result.curves[n.id];
  const r=result.results?.[n.id],diagnostics=result.diagnostics?.[n.id]??r?.diagnostics;
  if(r?.pending||result.pending?.some(p=>p.id===n.id))return pendingCard();
  if(n.type==='functionPlot'&&curves?.length){
    const canSlide=Number.isFinite(n.k)&&curves.some(c=>c.symbols?.includes('k'))&&!result.dependencies.some(d=>d.to===n.id+'.k');
    return plots(n,curves,canSlide);
  }
  if(error||r?.error)return '<div class="compute-card"><p class="compute-error" data-compute-error role="status">'+html(issue(error||r.error))+'</p>'+diagnostic(diagnostics)+edit('检查来源')+'</div>';
  if(n.type==='function'){
    const c=curves?.[0],sample=c?.sample;
    const definition=n.symbol+'('+n.parameter+')';
    const rhs=(c?.tex??'').split('=').at(-1);
    return '<div class="compute-card function-definition"><div class="compute-scalar"><b>'+html(definition)+'</b><span>=</span>'+latex(rhs,n.source)+'</div>'+
      '<div class="compute-probes"><span>'+html(n.symbol)+'('+html(probeText(n.probe??Math.PI/2))+') = </span><output data-curve-result="0" data-read="sample" title="'+html(sample)+'">'+val(sample)+'</output></div>'+edit('编辑函数')+'</div>';
  }
  if(value===undefined)return '<div class="compute-card"><small>还没有输入</small>'+edit()+'</div>';
  if(n.type==='vectorPlot'){
    const input=result.vectors?.[n.id],matrixFlow=result.dependencies.find(d=>d.to===n.id+'.matrix');
    const [originId,port]=matrixFlow?.from.split('.')??[];
    const matrix=matrixFlow?(result.atg?.[originId]?result.atg[originId][port]:result.values[originId]):null;
    if(r?.orientation!=='row'&&!n.projection&&value.length===2&&input?.length===2&&(!matrix||(matrix.length===2&&matrix[0]?.length===2))){
      const editable=!hasInput(scene,n,'vector')&&n.v.every(Number.isFinite);
      const edge=result.dependencies.find(d=>d.to===n.id+'.vector');
      const origin=edge&&result.results[edge.from.split('.')[0]];
      return vectorHTML(input,matrix,value,diagnostics?.determinant,editable,origin);
    }
  }
  if(n.type==='scalar'){
    const preview=latex(result.previews?.[n.id]??'',n.source);
    return '<div class="compute-card"><div class="compute-scalar"><b>'+html(n.symbol)+'</b><span>=</span>'+preview+'</div>'+mathTable(value,r)+edit()+'</div>';
  }
  if(n.type==='science'){
    return '<div class="compute-card science-result"><div class="compute-card-tag">'+html(diagnostics?.reusable===false?'形式结果 · 不可引用':summary(r,value))+'</div>'+
      sourceSummary(n,result)+'<div class="compute-card-value">'+mathTable(value,r)+'</div>'+diagnostic(diagnostics)+edit()+'</div>';
  }
  const square=typeOf(value)==='matrix'&&value.length===value[0].length;
  const label=n.type==='calculation'?dual[n.operation]:n.type==='vectorPlot'?(hasInput(scene,n,'matrix')?'Av':'v'):'';
  let detail=[label,summary(r,value)].filter(Boolean).join(' · ');
  if(n.type==='matrix'&&square)detail+=' · det A = '+val(diagnostics?.determinant);
  const mode=n.type==='calculation'&&n.operation==='softmaxRows'?'prob':'signed';
  return '<div class="compute-card"><div class="compute-card-tag">'+html(detail)+'</div><div class="compute-card-value">'+mathTable(value,r,{mode})+projection(value,n)+'</div>'+diagnostic(diagnostics)+edit()+'</div>';
}
const cellValue=raw=>{
  const t=String(raw).trim();
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(t)&&Number.isFinite(+t)?+t:t;
};
const range=(v,min,max,label)=>{
  const n=+v;
  if(!Number.isInteger(n)||n<min||n>max)throw Error(label+'应为 '+min+'–'+max+' 的整数');
  return n;
};
const field=(label,key,value,attrs='')=>'<label class="compute-field">'+label+'<input id="'+key+'" value="'+html(value)+'" '+attrs+'></label>';
const help='<small class="compute-hint">支持实数、四则、^、sqrt、abs、sin、cos、tan、exp。log 以 10 为底，ln 为自然对数。2/3x 等于 (2/3)*x。f(x) 是函数调用，乘法请写 p*(x+1)。</small>';
const select=(label,key,values,current)=>'<label class="compute-field">'+label+'<select id="'+key+'" aria-label="'+label+'">'+Object.entries(values).map(([v,l])=>opt(v,l,current)).join('')+'</select></label>';
const list=text=>text.trim().replace(/^[(\[]|[)\]]$/g,'').split(/[,，\n]/).map(x=>x.trim());
function readSymbolicMatrix(text){
  const raw=text.trim();
  if(!raw)throw Error('请输入方阵，各行用分号或换行分隔');
  // Never parse numbers to JS floats in the exact path (large integers, decimals).
  const normalized=raw.replace(/^\[\s*\[/,'').replace(/\]\s*\]$/,'').replace(/\]\s*,\s*\[/g,';');
  const rows=normalized.split(/\s*(?:[;；]|\n)\s*/).map(row=>
    row.split(/\s*(?:[,，]|\t)\s*/).map(v=>v.trim().replace(/^"([^"]*)"$/,'$1')));
  if(rows.some(r=>r.some(c=>!c)))throw Error('矩阵中存在空白格');
  if(rows.length>6)throw Error('符号行列式最多支持 6 × 6 方阵');
  if(rows.some(r=>r.length!==rows.length))throw Error('符号行列式需要方阵，各行长度必须与行数相同');
  return rows;
}
function scienceForm(n,s){
  const bound=hasInput(s,n,'source');
  const sub=(keys,body)=>'<div class="compute-fields" data-science-show="'+keys+'">'+body+'</div>';
  const f=(l,k,v,placeholder='')=>field(l,k,v,'spellcheck="false" maxlength="512" placeholder="'+html(placeholder)+'"');
  const matrix=n.rows?.map(r=>r.join(', ')).join('\n')??'x, 1\n0, x';
  return '<div class="compute-fields">'+select('本机科学计算','computeScience',scienceOps,n.operation)+
    select('结果模式','computePrecision',{exact:'精确 · 保留解析式',approx:'近似 · 输出数值'},n.precision)+'</div>'+
    sub('exact differentiate integrate gradient',f(bound?'备用表达式（当前使用关联来源）':'表达式','computeSource',n.source??'','如 sin(x) + x^2'))+
    sub('symbolicDet','<label class="compute-field">符号方阵 · 最大 6 × 6，逗号分列，换行或分号分行<textarea id="computeRowsText" rows="4" maxlength="16000" spellcheck="false">'+html(matrix)+'</textarea></label>')+
    sub('differentiate integrate',f('自变量','computeVariable',n.variable??'x'))+
    sub('integrate',f('积分下限','computeLower',n.lower??'0')+f('积分上限','computeUpper',n.upper??'1'))+
    sub('point',f('变量名 · 逗号分隔','computeVariables',n.variables?.join(', ')??'','如 x, y')+
      f('代入坐标 · 逗号分隔','computePoint',n.point?.join(', ')??'','如 1, 1'))+
    '<small class="compute-hint" id="computeScienceHint" aria-live="polite"></small>';
}
function scienceControls($,body){
  const op=$('computeScience').value,precision=$('computePrecision');
  if(!exactOps.includes(op)){
    if(!precision.disabled)precision.dataset.previous=precision.value;
    precision.value='approx';precision.disabled=true;
  }else if(precision.disabled){
    precision.value=precision.dataset.previous||'exact';precision.disabled=false;
  }
  const showPoint=op==='gradient'||op==='differentiate'||(precision.value==='approx'&&op!=='integrate');
  for(const el of body.querySelectorAll('[data-science-show]')){
    el.hidden=!(el.dataset.scienceShow==='point'?showPoint:el.dataset.scienceShow.split(' ').includes(op));
  }
  $('computeScienceHint').textContent=op==='gradient'?'输入两个不同的变量名及对应坐标。需本机安装 PyTorch CPU 扩展。':
    op==='integrate'?'以弧度为角度单位，支持 pi。显示数值积分及误差估计；不提供解析原函数。':
    op==='differentiate'?('可留空以求解析导数。要计算某点的导数，填写变量和坐标；原式须有定义，且双侧导数一致。'+(precision.value==='exact'?'精确坐标可写分数或 pi。':'')):
    precision.value==='approx'?'填写变量和坐标以数值代入；常量可留空。':
    '保留分数与字母。乘法请写 *，幂用 ^。精确结果可直接连接另一项科学计算；向数值运算输出前，请显式选择近似模式。';
}
function readScience(d,$){
  d.operation=$('computeScience').value;
  d.precision=$('computePrecision').value;
  // Remove hidden fields, so a stale variable/point is not silently substituted.
  for(const key of ['source','rows','variable','lower','upper','point','variables'])delete d[key];
  if(d.operation==='symbolicDet')d.rows=readSymbolicMatrix($('computeRowsText').value);
  else d.source=$('computeSource').value.trim();
  if(['integrate','differentiate'].includes(d.operation))d.variable=$('computeVariable').value.trim();
  if(d.operation==='integrate'){
    d.lower=$('computeLower').value.trim();
    d.upper=$('computeUpper').value.trim();
  }else if(d.operation==='gradient'||((d.operation==='differentiate'||(d.precision==='approx'&&d.operation!=='integrate'))&&
      ($('computeVariables').value.trim()||$('computePoint').value.trim()))){
    d.variables=list($('computeVariables').value);
    const point=list($('computePoint').value);
    if(d.operation==='differentiate'&&d.precision==='exact'){
      if(point.some(x=>!x))throw Error('请输入精确坐标，例如 1/2 或 pi');
      d.point=point; // keep exact source, including decimals and large integers
    }else{
      if(point.some(x=>typeof cellValue(x)!=='number'))throw Error('请输入有限数值坐标');
      d.point=point.map(Number);
    }
  }
}
export function mountComputeEditor({s,n,body,err,accept,validate,previewScience}){
  const local=structuredClone(n);
  const $=key=>body.querySelector('#'+key);
  let rows=n.type==='matrix'?n.rows.map(r=>[...r]):null, curves=n.type==='functionPlot'?(n.curves?.length?n.curves.map(c=>typeof c==='string'?{source:c}:{...c}):[{source:n.expr,label:''}]):null;
  let pending=null;
  const initialVal=evaluateScene(s).values[n.id];
  const projectionSize=n.type==='vector'?n.values.length:n.type==='vectorPlot'?initialVal?.length:n.type==='calculation'&&typeOf(initialVal)==='vector'?initialVal.length:0;
  const projectionControls=(projectionSize>=2||n.type==='vector'||n.type==='calculation'||n.type==='vectorPlot')?
    '<details class="compute-more"><summary>分量投影（仅二维视图，不改变完整结果）</summary><div class="compute-fields">'+field('横轴分量','computeAxisA',(n.projection?.[0]??0)+1,'type="number" min="1" max="'+matrixLimit+'"')+
      field('纵轴分量','computeAxisB',(n.projection?.[1]??1)+1,'type="number" min="1" max="'+matrixLimit+'"')+'</div></details>':'';
  body.classList.add('compute-editor');
  body.innerHTML=(n.type==='matrix'?
    '<div class="compute-fields">'+field('行数','computeRows',rows.length,'type="number" min="1" max="'+matrixLimit+'" aria-label="行数"')+field('列数','computeCols',rows[0].length,'type="number" min="1" max="'+matrixLimit+'" aria-label="列数"')+
    '<button type="button" id="computeResize">调整尺寸</button></div><div id="computeGrid"></div><details class="compute-more"><summary>批量粘贴表格</summary>'+
    '<textarea id="computePaste" aria-label="粘贴表格" placeholder="Excel/TSV、CSV、[[1,2],[3,4]] 或 diag(1,1,2)"></textarea>'+
    '<button type="button" id="computeApplyPaste">使用粘贴数据</button></details>'+help:
    n.type==='scalar'?'<div class="compute-fields">'+field('参数名','computeSymbol',n.symbol,'maxlength="32" spellcheck="false" aria-label="参数名"')+
    field('数值或表达式','computeSource',n.source,'maxlength="240" spellcheck="false" aria-label="数值或表达式"')+'</div>'+help:
    n.type==='function'?'<div class="compute-fields">'+field('函数名','computeSymbol',n.symbol,'maxlength="32" spellcheck="false"')+
      field('形参','computeParameter',n.parameter,'maxlength="32" spellcheck="false"')+
      field('读数位置','computeProbe',n.probe??2,'type="number" step="any"')+'</div>'+
      field('表达式 · 等号右侧','computeSource',n.source,'maxlength="240" spellcheck="false"')+
      '<small class="compute-hint">只需输入右侧，例如 a*x^2。引用其他函数可写 f(x)+1，定义后可创建任意多个关联图。</small>'+help:
    n.type==='science'?scienceForm(n,s):
    n.type==='vector'?select('方向','computeOrientation',{column:'列向量 · n × 1',row:'行向量 · 1 × n'},n.orientation??'column')+
      field('向量分量（逗号分隔）','computeVector',n.values.join(', '),'maxlength="1400" spellcheck="false" aria-label="向量分量"')+projectionControls+help:
    n.type==='vectorPlot'?field(hasInput(s,n,'vector')?'备用向量（当前使用关联向量）':'输入向量（逗号分隔）','computeVector',n.v.join(', '),'maxlength="1400" spellcheck="false" aria-label="向量分量"')+
      '<small class="compute-hint">在属性里关联已有向量或矩阵。绑定后编辑来源，所有视图同步更新。</small>'+projectionControls:
    n.type==='calculation'?select('运算','computeOperation',operations,n.operation)+
      '<small class="compute-hint" id="computeHint"></small><small class="compute-hint">确定后在属性中选择来源，或用数据端口连接。</small>'+projectionControls:
    '<div id="computeCurves"></div><div class="compute-fields"><button type="button" id="computeAddCurve">添加曲线</button>'+field('读数 x','computeProbe',n.probe??Math.PI/2,'type="number" step="any" aria-label="读数 x"')+'</div>'+help)+
    '<div id="computeConfirmation" hidden role="alert"></div><div id="preview" aria-live="polite"></div>';
  function matrixInputs(){
    const host=$('computeGrid');if(!host)return;
    host.innerHTML='<div class="compute-grid-scroll"><table class="compute-grid"><thead><tr><th></th>'+rows[0].map((_,j)=>'<th scope="col">'+(j+1)+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map((r,i)=>'<tr><th scope="row">'+(i+1)+'</th>'+r.map((v,j)=>'<td><input type="text" value="'+html(v)+'" maxlength="240" spellcheck="false" aria-label="第 '+(i+1)+' 行 '+(j+1)+' 列" data-calc-cell="'+i+','+j+'"></td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  function curveInputs(){
    const host=$('computeCurves');if(!host)return;
    host.innerHTML=curves.map((c,i)=>'<div class="compute-curve-form"><label>名称<input aria-label="曲线 '+(i+1)+' 名称" data-curve-label="'+i+'" value="'+html(c.label??'')+'" maxlength="32"></label>'+
      '<label>表达式<input aria-label="曲线 '+(i+1)+' 表达式" data-curve-source="'+i+'" value="'+html(c.source)+'" maxlength="240" spellcheck="false"></label>'+
      (curves.length>1?'<button type="button" data-remove-curve="'+i+'" aria-label="删除曲线 '+(i+1)+'">移除</button>':'')+'</div>').join('');
    $('computeAddCurve').disabled=curves.length>=8;
  }
  function sync(){
    body.querySelectorAll('[data-calc-cell]').forEach(el=>{const [i,j]=el.dataset.calcCell.split(',').map(Number);rows[i][j]=cellValue(el.value)});
    body.querySelectorAll('[data-curve-source]').forEach(el=>{curves[+el.dataset.curveSource].source=el.value.trim()});
    body.querySelectorAll('[data-curve-label]').forEach(el=>{curves[+el.dataset.curveLabel].label=el.value.trim()});
  }
  function replaceRows(next,confirm=false){
    sync();
    const losses=rows.flatMap((r,i)=>r.filter((v,j)=>(i>=next.length||j>=next[0].length)&&v!==''&&v!==null)).length;
    const host=$('computeConfirmation');
    if(losses&&!confirm){
      pending=next;host.hidden=false;host.innerHTML='调整会删除 '+losses+' 个非空格。<div><button type="button" id="computeDiscard">确认截断</button> <button type="button" id="computeRetain">保留原矩阵</button></div>';
      accept.disabled=true;return;
    }
    pending=null;host.hidden=true;
    rows=next;$('computeRows').value=rows.length;$('computeCols').value=rows[0].length;matrixInputs();preview();
  }
  function read(){
    sync();
    if(pending)throw Error('请先选择是否截断矩阵');
    const d=structuredClone(local);
    if(rows){
      if(+$('computeRows').value!==rows.length||+$('computeCols').value!==rows[0].length)throw Error('行列数已修改，请先点「调整尺寸」');
      d.rows=rows.map(r=>r.map(x=>x===''?0:x));
    }
    if(n.type==='scalar'||n.type==='function'){
      d.symbol=$('computeSymbol').value.trim();d.source=$('computeSource').value.trim();
    }
    if(n.type==='function'){
      d.parameter=$('computeParameter').value.trim();
      const def=d.source.match(/^([A-Za-z]\w*)\s*\(\s*([A-Za-z]\w*)\s*\)\s*=\s*(.*)$/);
      if(def){
        if(def[1]!==d.symbol||def[2]!==d.parameter)throw Error('请让函数名、形参与等号左侧一致，或只填写右侧表达式');
        d.source=def[3];
      }
      if(!$('computeProbe').value)throw Error('请输入读数位置');
      d.probe=+$('computeProbe').value;
    }
    if(n.type==='science')readScience(d,$);
    if(n.type==='vector'||n.type==='vectorPlot'){
      if(n.type==='vector')d.orientation=$('computeOrientation').value;
      const text=$('computeVector').value.trim().replaceAll('，',',').replace(/^[(\[]|[)\]]$/g,'');
      const arr=(text.includes(',')||text.includes('\n')?text.split(/[,\n]/):text.split(/\s+/)).map(cellValue);
      if(arr.some(x=>x===''))throw Error('请输入每个分量');
      d[n.type==='vector'?'values':'v']=arr;
    }
    if(n.type==='calculation')d.operation=$('computeOperation').value;
    if(curves){
      d.curves=curves.map(c=>({...c}));
      d.expr=curves[0].source;
      if($('computeProbe').value==='')throw Error('请输入读数位置 x');
      d.probe=+$('computeProbe').value;
    }
    if($('computeAxisA')){
      const a=range($('computeAxisA').value,1,matrixLimit,'横轴分量'),b=range($('computeAxisB').value,1,matrixLimit,'纵轴分量');
      if(a===b)throw Error('请选不同的分量作为横轴和纵轴');
      if(a!==1||b!==2||local.projection)d.projection=[a-1,b-1];
    }
    validate(d);return d;
  }
  let timer,controller;
  const host=$('preview');
  function cancel(){
    clearTimeout(timer);
    controller?.abort();controller=null;
  }
  body.closest('dialog')?.addEventListener('close',cancel,{once:true});
  function preview(){
    cancel();
    try{
      if(n.type==='science')scienceControls($,body);
      if(n.type==='calculation')$('computeHint').textContent=opHints[$('computeOperation').value];
      const draft=read();
      const scene={...s,nodes:s.nodes.some(o=>o.id===draft.id)?s.nodes.map(o=>o.id===draft.id?draft:o):[...s.nodes,draft]};
      const calc=evaluateScene(scene),record=calc.results?.[draft.id];
      if(calc.error)throw Error(issue(calc.error));
      const result=calc.values[draft.id],curves=calc.curves[draft.id]??[];
      const tex=n.type==='matrix'&&Array.isArray(result)&&result.length<=8&&result[0]?.length<=8?
        latex('\\begin{pmatrix}'+result.map(r=>r.map(val).join('&')).join('\\\\')+'\\end{pmatrix}'):
        n.type==='scalar'?latex(calc.previews?.[draft.id]??'',draft.source):
        curves.map((c,i)=>'<div class="preview-curve">'+latex(c.tex,c.source)+
          '<span>'+html(curveName(draft,c,i))+'('+html(probeText(draft.probe))+') = <output data-preview-sample title="'+html(c.sample)+'">'+val(c.sample)+'</output></span></div>').join('');
      const show=(r,value,error)=>{
        const bad=error||r?.error;
        return engineBadge(r)+tex+(bad?'<small class="compute-error">'+html(issue(bad))+'</small>':
          !curves.length&&value!==undefined?'<div class="compute-preview-value">'+mathTable(value,r)+'</div>':'')+diagnostic(r?.diagnostics);
      };
      const pendingRequest=calc.pending?.some(p=>p.id===draft.id);
      if(pendingRequest&&previewScience){
        host.innerHTML=draft.operation==='gradient'
          ? '<small class="math-pending">正在请求梯度。首次会加载本机 PyTorch CPU 运行库…</small>'
          : '<small class="math-pending">正在请求本机计算…</small>';
        controller=new AbortController();
        const {signal}=controller;
        timer=setTimeout(async()=>{
          if(signal.aborted||!host.isConnected)return;
          try{
            const r=await previewScience(draft,scene,signal);
            if(!signal.aborted&&host.isConnected)host.innerHTML=r?show(r,r.value):'<small>等待上游来源</small>';
          }catch(e){
            if(!signal.aborted&&host.isConnected)host.textContent=e.message;
          }
        },225);
      }else host.innerHTML=show(record,result,calc.errors[draft.id]);
      err.textContent='';accept.disabled=false;
    }catch(e){host.textContent='';err.textContent=e.message;accept.disabled=true}
  }
  const act=run=>{try{run()}catch(e){err.textContent=e.message}};
  // Browsers fire change on blur before the Save button's click. Re-requesting
  // a preview on that event used to shrink the modal beneath the pointer.
  let lastEdited;
  body.oninput=ev=>{lastEdited={el:ev.target,value:ev.target.value};preview()};
  body.onchange=ev=>{
    if(lastEdited?.el!==ev.target||lastEdited.value!==ev.target.value)preview();
  };
  body.onclick=e=>{const t=e.target;act(()=>{
    if(t.id==='computeResize'){
      sync();const height=range($('computeRows').value,1,matrixLimit,'行数'),width=range($('computeCols').value,1,matrixLimit,'列数');
      replaceRows(Array.from({length:height},(_,i)=>Array.from({length:width},(_,j)=>rows[i]?.[j]??0)));
    }else if(t.id==='computeApplyPaste')replaceRows(parseMatrixPaste($('computePaste').value));
    else if(t.id==='computeDiscard'&&pending)replaceRows(pending,true);
    else if(t.id==='computeRetain'){
      $('computeRows').value=rows.length;$('computeCols').value=rows[0].length;$('computeConfirmation').hidden=true;pending=null;preview();
    }else if(t.id==='computeAddCurve'){
      sync();curves.push({source:'sqrt(x)',label:''});curveInputs();preview();
      body.querySelector('[data-curve-source="'+(curves.length-1)+'"]')?.focus();
    }else if(t.dataset.removeCurve!==undefined){
      sync();curves.splice(Number(t.dataset.removeCurve),1);curveInputs();preview();
    }
  })};
  body.onpaste=e=>{
    if(!e.target.matches('[data-calc-cell]'))return;
    const value=e.clipboardData?.getData('text/plain')??'';
    if(!/[\t\n]/.test(value.trim()))return;
    e.preventDefault();act(()=>{
      sync();const g=parseMatrixPaste(value),[i,j]=e.target.dataset.calcCell.split(',').map(Number);
      const h=range(Math.max(rows.length,i+g.length),1,matrixLimit,'行数'),w=range(Math.max(rows[0].length,j+g[0].length),1,matrixLimit,'列数');
      replaceRows(Array.from({length:h},(_,a)=>Array.from({length:w},(_,b)=>g[a-i]?.[b-j]??rows[a]?.[b]??0)));
    });
  };
  matrixInputs();curveInputs();preview();
  return read;
}
// Selection shortcuts use the same declarative node and typed data edge
// as manual bindings/MCP. No copies of the upstream values are embedded.
function actionsFor(o){
  const square=o.shape&&o.shape[0]===o.shape[1];
  const knownShape=!!o.shape?.length;
  switch(o.type){
    case 'function':return ['functionPlot'];
    case 'scalar':return ['scale'];
    case 'expression':return ['approximate','differentiate','integrate'];
    case 'matrix':return ['vectorPlot','multiply','transpose',...(square||!knownShape?['determinant','solve']:[]),'leastSquares','add','scale'];
    case 'vector':return ['vectorPlot','transpose','multiply','asRight','dot','outer','add','scale'];
    default:return [];
  }
}
function quickButtons(o){
  const names={...operations,vectorPlot:'关联投影图',functionPlot:'关联函数图',approximate:'取近似值',differentiate:'求导',integrate:'定积分',
    ...(o.type==='vector'?{multiply:'v × B',asRight:'A × v'}:{})};
  const actions=actionsFor(o);
  if(!actions.length)return '';
  return '<div class="math-quick"><small>从此输出创建</small><div>'+actions.map(k=>{
    const legacy=k==='vectorPlot'&&o.type==='matrix'&&o.shape?.join(',')==='2,2';
    return '<button type="button" '+(legacy?'id="linkedPlot" ':'')+'data-quick-math="'+k+'">'+names[k]+'</button>';
  }).join('')+'</div></div>';
}
export function makeQuickMath(s,source,action){
  if(source.locked)throw Error('请先解锁来源');
  const o=portSchema(source,s,evaluateScene(s)).outputs.find(p=>!p.legacy);
  if(!o||!actionsFor(o).includes(action))throw Error('此输出不适用于该操作');
  let type='calculation',input='left',extra;
  if(action==='functionPlot'){
    type='functionPlot';input=source.symbol;
    const expr=source.symbol+'(x)';
    extra={expr,curves:[{source:expr}],probe:source.probe??Math.PI/2};
  }else if(action==='vectorPlot'){
    type='vectorPlot';input=o.type;
    // Local vector is used only when a vector is not connected.
    extra=o.type==='matrix'?{v:Array.from({length:o.shape?.[1]??2},(_,i)=>i<2?i+1:0)}:{};
  }else if(o.type==='expression'){
    type='science';input='source';
    const operation=action==='approximate'?'exact':action;
    extra={operation,precision:action==='differentiate'?'exact':'approx',source:''};
    if(action!=='approximate')extra.variable=source.variable??'x';
    if(action==='integrate')Object.assign(extra,{lower:'0',upper:'1'});
  }else{
    extra={operation:action==='asRight'?'multiply':action};
    if(action==='asRight'||(action==='scale'&&o.type!=='scalar'))input='right';
  }
  const created=node(type,source.x+source.w+120,source.y,extra);
  created.y+=Math.round((source.h-created.h)/2);

  const placed=makeRoom(s,created);
  return {node:placed,edges:[edge(source.id+'.'+o.id,placed.id+'.'+input,'data')]};
}
export function compatibleSources(s,n,p,result=evaluateScene(s)){
  const out=[];
  for(const other of s.nodes){
    if(other.id===n.id||other.locked)continue;
    for(const o of portSchema(other,s,result).outputs.filter(o=>!o.legacy)){
      if(p.accepts.includes(o.type)||o.type==='unknown'&&other.type==='calculation')
        out.push({endpoint:other.id+'.'+o.id,label:mathName(other)+(other.type==='atg'?' · '+o.label+' ('+other.id+'.'+o.id+')':'')+(other.symbol&&!mathName(other).includes(other.symbol)?' · '+other.symbol:'')+' · '+summary(o,undefined)+(o.unit?' · '+(o.order?.length?o.order.join('/')+' ':'')+o.unit:''),id:other.id});
    }
  }
  return out;
}
const opt=(v,label,current)=>'<option value="'+html(v)+'" '+(v===current?'selected ':'')+'>'+html(label)+'</option>';
export function computePanel(s,n,result=evaluateScene(s)){
  if(!participates(n))return '';
  if(n.type==='rc'){
    const o=portSchema(n,s,result).outputs[0];
    const [a,b]=result.values[n.id];
    return '<div class="mb-rc-source"><b>当前电压 · 只读列向量 2 × 1</b>'+
      '<output data-rc-output title="顺序 A、B；完整精度参与计算">'+html(voltageText(a,b))+'</output>'+
      '<small>点右侧绿色方口，再点目标输入。改变初态或时间即可联动。</small></div>'+quickButtons(o);
  }
  const schema=portSchema(n,s,result);
  const current=result.values[n.id];
  const error=result.errors[n.id],record=result.results?.[n.id];
  const output=schema.outputs.filter(o=>!o.legacy).map(o=>'<small>输出：'+html(o.label)+' · '+html(o.shape?.join(' × ')||types[o.type]||o.type)+'</small>').join('');
  const implicit=result.dependencies.filter(d=>d.implicit&&d.to.startsWith(n.id+'.'));
  const controls=schema.inputs.map(p=>{
    const to=n.id+'.'+p.id,explicit=s.edges.find(e=>e.kind==='data'&&e.to===to),dep=implicit.find(e=>e.to===to),source=explicit?.from??'';
    const referenced=dep?s.nodes.find(o=>o.id===dep.from.split('.')[0]):null;
    const sources=compatibleSources(s,n,p,result);
    const fallback=n.type==='atg'?(n.broken?.includes(p.id)?'来源已丢失':'使用本地参数'):n.type==='vectorPlot'&&p.id==='vector'?'本地向量 ('+n.v.join(', ')+')':
      n.type==='vectorPlot'&&p.id==='matrix'?'不做变换':n.type==='science'&&p.id==='source'?(n.source?'使用本地表达式':'未绑定 · 无本地表达式'):'未绑定';
    if(source&&!sources.some(o=>o.endpoint===source))sources.unshift({endpoint:source,label:source+'（当前）'});
    return '<div class="compute-bind"><label for="input-'+html(p.id)+'">'+html(p.label)+' <small>'+html(p.symbol||p.accepts.length===1&&p.label.includes(types[p.accepts[0]])?'':p.accepts.map(t=>types[t]).join(' / '))+'</small></label>'+
      '<input data-bind-search="'+html(p.id)+'" type="search" aria-label="搜索 '+html(p.label)+' 来源" placeholder="搜索来源…">'+
      '<select id="input-'+html(p.id)+'" data-bind-port="'+html(p.id)+'" aria-label="'+html(p.label)+' 来源">'+opt('',referenced?'按表达式：'+(referenced.symbol??referenced.name):fallback,source)+sources.map(o=>opt(o.endpoint,o.label,source)).join('')+'</select></div>';
  }).join('');
  if(n.type==='atg')return '<small>'+html(n.tool+' · '+n.id)+'</small><small>'+html(schema.scope)+'</small><small>输入来自下列对象，优先于本地参数。绿色方口传数据：右侧输出，左侧输入。蓝色圆口只画说明线。</small>'+controls+
    (error?'<small class="compute-error" data-compute-error>'+html(issue(error))+'</small>':'')+
    '<div class="atg-outputs">'+schema.outputs.map(o=>'<small>'+html(o.label)+' · '+html(o.id)+' · '+html(o.available===false?'当前不可用':o.shape?.join(' × ')||types[o.type]||o.type)+'</small>').join('')+'</div>';
  const note=implicit.length?'<small>表达式引用：'+implicit.map(d=>html(d.to.split('.')[1])).join('、')+'</small>':'';
  const resultSummary=Array.isArray(current)?'<div class="compute-inspector-table">'+mathTable(current,record)+'</div>':
    record?.type==='expression'?'<label class="compute-field">解析结果 · 可复制或继续运算<textarea data-raw-expression rows="2" readonly>'+html(current)+'</textarea></label>':
    Number.isFinite(current)?'<output class="scalar-full" data-raw-value>'+html(current)+'</output>':'';
  const retry=isScientific(n)&&error?'<button type="button" class="retry-science" data-retry-science>重试本机计算</button>':'';
  const pending=result.pending?.some(p=>p.id===n.id)?'<small class="math-pending">正在请求本机计算…</small>':'';
  const o=schema.outputs.find(o=>!o.legacy);
  const head=engineBadge(record)||pending||output;
  const diagnostics=result.diagnostics?.[n.id]??record?.diagnostics;
  const det=diagnostics?.determinantEngine?'<small>行列式：'+html(diagnostics.determinantEngine)+' '+html(diagnostics.determinantVersion)+'</small>':'';
  return head+controls+note+resultSummary+diagnostic(diagnostics)+det+
    (error?'<small class="compute-error" data-compute-error>'+html(issue(error))+'</small>'+retry:'')+
    (o?quickButtons(o):'');

}
export function computeEdgePanel(s,e,result=evaluateScene(s)){
  const [id,port]=e.to.split('.'),target=s.nodes.find(n=>n.id===id);
  const p=target&&portSchema(target,s,result).inputs.find(o=>o.id===port);
  if(!p)return '';
  const sources=compatibleSources(s,target,p,result);
  if(!sources.some(o=>o.endpoint===e.from))sources.unshift({endpoint:e.from,label:e.from+'（当前）'});
  return '<small>已连接至「'+html(p.label)+'」。数据线更新数值，视觉箭头不会。</small>'+
    '<label class="compute-field">更换来源<input type="search" data-bind-search="_rebind" aria-label="搜索替换来源" placeholder="搜索来源…">'+
    '<select data-rebind="'+html(e.id)+'" data-bind-port="_rebind" aria-label="更换来源">'+sources.map(o=>opt(o.endpoint,o.label,e.from)).join('')+'</select></label>';
}
export function searchBindings(ev){
  const key=ev.target.dataset.bindSearch;
  if(key===undefined)return;
  const select=ev.target.parentElement.querySelector('select')??ev.target.nextElementSibling;
  if(select?.tagName!=='SELECT')return;
  const q=ev.target.value.toLowerCase().trim();
  for(const o of select.options)o.hidden=!!o.value&&!o.selected&&!o.textContent.toLowerCase().includes(q);
}
export const voltageText=(a,b)=>'A '+val(a)+' V  ·  B '+val(b)+' V';
export function computePorts(s,n,result){
  if(!participates(n)||n.locked)return '';
  const schema=portSchema(n,s,result);
  const esc=html;
  return schema.outputs.filter(o=>!o.legacy).map((o,i,items)=>'<button class="port compute-port compute-output" '+(items.length>1?'style="top:'+((i+1)*100/(items.length+1))+'%" ':'')+'type="button" data-compute-output="'+esc(o.id)+'" title="使用输出：'+esc(o.label)+'" aria-label="使用输出：'+esc(o.label)+'" data-noexport></button>').join('')+
    schema.inputs.slice(0,20).map((p,i,items)=>'<button class="port compute-port compute-input" style="top:'+((i+1)*100/(items.length+1))+'%" type="button" data-compute-input="'+esc(p.id)+'" title="绑定输入：'+esc(p.label)+'" aria-label="绑定输入：'+esc(p.label)+'" data-noexport></button>').join('');
}
