// Formula source validation is independent of the browser's KaTeX runtime.
import {validateLatexSource} from './formula-render.js';

export const tools=Object.freeze({formula:Object.freeze({
  defaults:()=>({latex:'\\frac{x^2+1}{2}'}),
  validate:n=>{
    if(typeof n.latex!=='string'||n.latex.length>1600)throw Error('LaTeX 含非法标记、控制字符或超长');
    validateLatexSource(n.latex);
  },
  loadUI:()=>import('./formula-render.js').then(m=>({html:n=>m.mathHTML(n)})),
  instructions:'静态 LaTeX 排版，不参与实时求值。用数值或命名函数工具建立计算关系。'
})});
