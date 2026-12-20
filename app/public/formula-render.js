// Shared safe KaTeX rendering. No import of document, plotting, or RC tools.
const cache=new Map();

// Untrusted equations may arrive via JSON or the bridge. No HTML, links, macros, file or style primitives.
export function validateLatexSource(source){
  if(typeof source!=='string'||!source.trim()) throw Error('请输入 LaTeX 公式');
  if(source.length>2000) throw Error('公式不可超过 2000 个字符');
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]|<\s*\/?\s*[a-z]+(?:[^>]*>)|\\(?:html\w*|href|url|includegraphics|class|style|cssId|def|edef|xdef|gdef|let|futurelet|global|(?:new|renew|provide)command|require|catcode|expandafter|csname|loop|input|write|read|special|unicode|char|verb)(?![a-z])/i.test(source)) {
    throw Error('公式不能含 HTML、链接、文件引用或自定义命令');
  }
}
export function renderLatex(source){
  validateLatexSource(source);
  if(cache.has(source)) return cache.get(source);
  if(!globalThis.katex) throw Error('本地公式库未加载，请检查安装后刷新');
  let html;
  try {
    html=globalThis.katex.renderToString(source,{displayMode:true,throwOnError:true,trust:false,strict:'error',
      maxExpand:200,maxSize:12,globalGroup:false,macros:{},output:'htmlAndMathml'});
  } catch(err) {
    const at=Number.isInteger(err.position)?'（第 '+(err.position+1)+' 位）':'';
    throw Error('LaTeX 格式有误'+at+'，请检查命令、上下标和大括号');
  }
  if(html.length>250000) throw Error('排版结果过大，请拆分为短公式');
  if(cache.size>=120) cache.delete(cache.keys().next().value);
  cache.set(source,html);
  return html;
}
export function validateMath(node) {
  if(node.type==='formula') renderLatex(node.latex);
  // Computation (including named functions) is checked by validateComputeNode.
}
export function mathHTML(node) {
  switch (node.type) {
    case 'formula': return `<div class="mb-formula" style="color:${node.color??'#162239'}">${renderLatex(node.latex)}</div>`;
    default: return '';
  }
}

