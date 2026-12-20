// Whiteboard syntax adapter, NOT a second expression evaluator. Math.js
// parses, associates operators, compiles and evaluates all arithmetic.
// Names typed by users never become lookups in Math.js' built-in namespace.
import {math,engineInfo,countCall} from './engine.js';

const builtins = new Map([
 ['sin','sin'],['cos','cos'],['tan','tan'],['asin','asin'],['acos','acos'],['atan','atan'],
 ['exp','exp'],['sqrt','sqrt'],['ln','log'],['log','log10'],['abs','abs']
]);
export const expressionFunctions = Object.freeze([...builtins.keys()]);
export const expressionConstants = Object.freeze(['pi','π','e']);
export const expressionLimit = 240;
const reserved = new Set([...expressionFunctions,...expressionConstants,'x','__proto__','prototype','constructor']);
const hostCalls = new Set(['import','createUnit','reviver','evaluate','parse','simplify','derivative','resolve','compile','eval','Function','alert']);
const validName = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
export const symbolOK = name => typeof name==='string' && validName.test(name) && !reserved.has(name);
const texName = s=>s.length===1?s:'\\mathrm{'+s.replaceAll('_','\\_')+'}';
const texFns={asin:'arcsin',acos:'arccos',atan:'arctan'};
const grammar = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9_]*|[π+\-*/^()]/y;
const curveLabel = /^\s*([A-Za-z][A-Za-z0-9_]{0,31})\s*\(\s*([A-Za-z][A-Za-z0-9_]{0,31})\s*\)\s*=\s*/;
const operators=new Set(['add','subtract','multiply','divide','unaryPlus','unaryMinus','pow']);
function fail(pos,msg) { throw Error('第 '+(pos+1)+' 位：'+msg); }
function tokenize(source,offset) {
  const tokens=[];
  for(let pos=offset;pos<source.length;) {
    grammar.lastIndex=pos;
    const m=grammar.exec(source);
    if(!m) fail(pos,'仅支持实数、已声明的名称、函数调用、四则运算、幂和括号');
    if(m[0].trim()) {
      if(tokens.length>=128) fail(pos,'运算过多，请简化表达式');
      const s=m[0];
      tokens.push({s,start:pos,end:grammar.lastIndex,num:/^[0-9.]/.test(s),name:/^[A-Za-zπ]/.test(s)});
    }
    pos=grammar.lastIndex;
  }
  return tokens;
}

// Convert the 1.1 implicit products to explicit "*" at the lexical boundary.
// This makes 2/3x = (2/3)*x while preserving function calls f(x). Parentheses
// after a local argument (or constant) are multiplication, not a function.
function normalize(src,offset,parameter) {
  const tokens=tokenize(src,offset), symbols=new Set(), calls=new Set(), refs=[];
  const names=new Map(), byAlias=new Map(), pos=[], fragments=[];
  function put(text,at) {
    fragments.push(text+' ');
    for(let i=0;i<=text.length;i++) pos.push(at);
  }
  let depth=0;
  for(const [i,t] of tokens.entries()) {
    const {s,start,end}=t, previous=tokens[i-1];
    if(t.num&&previous?.num) fail(start,'两个数字之间需要运算符');
    if((previous?.num||previous?.s===')'||(previous?.name&&!previous.call))&&(t.num||t.name||s==='('))
      put('*',start);
    if(t.num) {
      if(!Number.isFinite(Number(s))) fail(start,'数字超出范围');
      put(s,start);
    } else if(t.name) {
      const local=s===parameter, constant=expressionConstants.includes(s), builtin=builtins.has(s);
      const call=t.call=!constant&&!local&&tokens[i+1]?.s==='(';
      if(builtin&&!call) fail(start,s+' 后需要括号');
      if(call&&hostCalls.has(s)) fail(start,'不支持该函数');
      if(!constant&&!builtin&&!local) {
        if(!symbolOK(s)) fail(start,s==='x'?'x 只在函数曲线中是自变量':'请使用有效的标量名或函数名');
        (call?calls:symbols).add(s);
        refs.push({symbol:s,start,end,call});
      }
      const key=(call?'call:':'value:')+s;
      if(!names.has(key)) {
        const alias='MBref'+names.size;
        names.set(key,alias);
        byAlias.set(alias,{s,call,constant,builtin});
      }
      put(names.get(key),start);
    } else {
      if(s==='('&&++depth>28) fail(start,'嵌套层次过深');
      if(s===')'&&--depth<0) fail(start,'缺少左括号');
      put(s,start);
    }
  }
  if(depth) fail(src.length,'缺少右括号');
  if(!tokens.length) fail(offset,'表达式未写完');
  return {text:fragments.join(''),pos,byAlias,refs,symbols:[...symbols],calls:[...calls]};
}

// This allowlist applies to the AST, independently of token validation.
// Reject implicit products produced by the parser itself, property access,
// assignments, indexing, composite values and all other Math.js node types.
function validate(ast,byAlias) {
  let count=0;
  ast.traverse((node,path,parent)=>{
    if(++count>210) fail(0,'表达式过于复杂');
    if(node.isConstantNode&&Number.isFinite(node.value)) return;
    if(node.isParenthesisNode) return;
    if(node.isOperatorNode&&operators.has(node.fn)&&!node.implicit) return;
    if(node.isFunctionNode&&node.fn.isSymbolNode&&byAlias.get(node.name)?.call&&node.args.length===1) return;
    if(node.isSymbolNode&&byAlias.has(node.name)&&byAlias.get(node.name).call===(path==='fn'&&!!parent?.isFunctionNode)) return;
    fail(0,'仅允许实数表达式和单参数函数');
  });
}
const domain=Symbol('outside real finite domain');
function real(x) {
  if(!Number.isFinite(x)) throw domain;
  return x;
}
function trig(method,x) {
  const halfPi=math.pi/2;
  const n=Math.round(x/halfPi);
  // Only canonical floating-point multiples of π/2 qualify. Testing a
  // tolerance band around zero would remove valid neighboring samples.
  const canonical=Number.isSafeInteger(n)&&x===n*halfPi;
  const odd=n%2!==0;
  if(method==='tan'&&canonical&&odd) throw domain;
  countCall(method);
  const value=math[method](x);
  // Make reciprocal expressions at exact zeros undefined as well.
  return canonical&&(method==='cos'?odd:!odd)?0:value;
}
function builtin(name) {
  if(['sin','cos','tan'].includes(name)) return x=>trig(name,x);
  const method=builtins.get(name);
  return x=>{countCall(method);return math[method](x)};
}
// Ensure non-finite intermediates cannot be masked by a later operation
// (for instance atan(1/0) or sqrt(-1)^0). Keep all native operator nodes.
function finiteGuards(node) {
  const copy=node.map(finiteGuards);
  return node.isOperatorNode||node.isFunctionNode ? new math.FunctionNode('MBreal',[copy]) : copy;
}
let depth=0,budget=0;
function runner(ast,byAlias) {
  const ids=new Set();
  ast.traverse(n=>{if(n.isSymbolNode)ids.add(n.name)});
  const base=new Map([['MBreal',real]]), dynamic=[];
  for(const id of ids) {
    const item=byAlias.get(id);
    if(item.constant) base.set(id,item.s==='e'?math.e:math.pi);
    else if(item.builtin) base.set(id,builtin(item.s));
    else dynamic.push([id,item]);
  }
  countCall('compile');
  const compiled=finiteGuards(ast).compile();
  return (get=()=>undefined)=>{
    // One budget per top-level scalar evaluation or plot sample; prevents
    // exponential nested composition even when a dependency graph is acyclic.
    if(!depth) budget=512;
    if(depth>=48||--budget<0) throw Error('函数复合过深或调用过多，请简化表达式');
    depth++;
    try {
      const scope=new Map(base);
      for(const [id,item] of dynamic) {
        const val=get(item.s);
        if(item.call&&typeof val!=='function') throw Error('找不到函数「'+item.s+'」');
        scope.set(id,item.call?val:real(val));
      }
      countCall('evaluate');
      return real(compiled.evaluate(scope));
    } catch(e) {
      if(e===domain) return NaN;
      throw e;
    } finally {depth--}
  };
}
function asTex(ast,byAlias) {
  return ast.toTex({handler(node,opts) {
    if(!node.isSymbolNode&&!node.isFunctionNode) return;
    const {s,builtin}=byAlias.get(node.name);
    if(node.isSymbolNode) return ['pi','π'].includes(s)?'\\pi ':' '+texName(s)+' ';
    const arg=node.args[0].toTex(opts);
    if(s==='sqrt') return '\\sqrt{'+arg+'}';
    if(s==='abs') return '\\left|'+arg+'\\right|';
    return (builtin?'\\'+(texFns[s]??s):' '+texName(s))+'\\left('+arg+'\\right)';
  }});
}
export function parseExpression(source,{allowX=false,equation=allowX,parameter='x'}={}) {
  if(typeof source!=='string'||!source.trim()) fail(0,'请输入表达式，如 2*p+1');
  if(source.length>expressionLimit) throw Error('表达式不可超过 '+expressionLimit+' 个字符');
  if(allowX&&parameter!=='x'&&!symbolOK(parameter)) fail(0,'形参名称非法');
  const src=source.replaceAll('−','-').replaceAll('×','*').replaceAll('÷','/').replaceAll('·','*');
  const eq=equation?curveLabel.exec(src):null;
  if(eq&&eq[2]!==parameter) fail(0,'函数形参应为 '+parameter);
  const {text,pos,byAlias,refs,symbols,calls}=normalize(src,eq?.[0].length??0,allowX?parameter:null);
  let ast;
  try { countCall('parse');ast=math.parse(text); }
  catch(e){fail(pos[e.char-1]??src.length,'表达式不完整，请检查数字、括号与运算符')}
  validate(ast,byAlias);
  const tex=(eq?texName(eq[1])+'('+texName(parameter)+')=':'')+asTex(ast,byAlias);
  const denominators=[];
  ast.traverse(node=>{
    if(node.isOperatorNode&&node.fn==='divide') denominators.push(runner(node.args[1],byAlias));
    if(node.isFunctionNode&&byAlias.get(node.name).s==='tan') {
      const argument=runner(node.args[0],byAlias);
      denominators.push(get=>trig('cos',argument(get)));
    }
  });
  return {...engineInfo,tex,label:eq?.[1]??'',run:runner(ast,byAlias),denominators,symbols,calls,refs};
}
export function rewriteSymbol(source,from,to,options) {
  if(from===to||typeof source!=='string')return source;
  const {refs}=parseExpression(source,options);
  for(const ref of refs.reverse()) if(ref.symbol===from)
    source=source.slice(0,ref.start)+to+source.slice(ref.end);
  return source;
}
// Adapter for old plot fixtures. Named functions resolve through the graph,
// never through Math.js' ambient namespace.
export function parseFunction(source,allowed=['k']) {
  const p=parseExpression(source,{allowX:true});
  const unknown=p.symbols.find(k=>!allowed.includes(k));
  if(unknown) throw Error('未声明参数 '+unknown);
  if(p.calls.length) throw Error('未声明函数 '+p.calls[0]);
  const lookup=(name,x,k,env)=>name==='x'?x:name==='k'&&!Object.hasOwn(env??{},name)?k:
    env&&Object.hasOwn(env,name)?env[name]:NaN;
  const fn=(x,k=1,env)=>p.run(name=>lookup(name,x,k,env));
  fn.denominators=p.denominators.map(d=>(x,k=1,env)=>d(name=>lookup(name,x,k,env)));
  return {fn,tex:p.tex,symbols:p.symbols};
}
