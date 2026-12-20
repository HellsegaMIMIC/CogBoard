// 1.1 API adapters; all general computation goes through the typed adapter.
import {computeRequest, matrixLimit, matrixShape, math, countCall} from './engine.js';
export {matrixShape, matrixLimit};
const input=value=>({type:!Array.isArray(value)?'scalar':Array.isArray(value[0])?'matrix':'vector',value});
function result(operation,...values) {
  const response=computeRequest({operation,inputs:values.map(input),precision:'approx',requestId:'adapter:'+operation,revision:0});
  if(!response.ok) throw Object.assign(Error(response.error.message),{code:response.error.code});
  return response;
}
export function transform(rows,v) {
  matrixShape(rows);
  if(!Array.isArray(v)||Array.isArray(v[0])) throw Error('变换需要列向量');
  return result('multiply',rows,v).value;
}
export function transpose(a) {
  const info=result('transpose',a);
  return info.type==='vector' ? [info.value] : info.value;
}
export const multiply=(a,b)=>result('multiply',a,b).value;
export const dot=(a,b)=>result('dot',a,b).value;
export const outer=(a,b)=>result('outer',a,b).value;
export const add=(a,b)=>result('add',a,b).value;
export const scale=(a,b)=>result('scale',a,b).value;
export const determinant=a=>result('determinant',a).value;

// Cells can contain explicitly named scalar expressions. Top-level commas and
// semicolons delimit cells/rows; commas inside parentheses are not stripped.
const inputCell=x=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(x)?Number(x):x;
function splitTop(source,separator){
 let level=0,start=0;const out=[];
 for(let i=0;i<source.length;i++){
   if(source[i]==='(')level++;
   else if(source[i]===')')level--;
   else if(level===0&&separator.includes(source[i])){out.push(source.slice(start,i));start=i+1}
 }
 return [...out,source.slice(start)];
}
export function parseMatrixPaste(text){
 if(typeof text!=='string'||!text.trim()||text.length>100000)throw Error('请输入矩阵，支持表格、嵌套数组和 diag(…)');
 const src=text.replace(/^[\r\n ]+|[\r\n ]+$/g,''),diag=/^diag\s*\(([\s\S]*)\)$/i.exec(src);
 let rows;
 if(diag){
   const d=splitTop(diag[1],',').map(s=>inputCell(s.trim()));
   if(d.length>matrixLimit||d.some(x=>x===''))throw Error('diag 需要 1–'+matrixLimit+' 个非空对角值');
   countCall('diag');
   rows=math.diag(d);
 }else if(src.startsWith('[')){
   try{rows=JSON.parse(src)}catch{throw Error('嵌套数组不是有效 JSON；表达式单元格请加双引号')}
 }else{
   rows=splitTop(src.replaceAll('\r',''),'\n;').filter(r=>r.trim()).map(row=>{
     const sep=row.includes('\t')?'\t':row.includes(',')?',':null;
     if(sep)return splitTop(row,sep).map(s=>inputCell(s.trim()||'0'));
     const parts=row.trim().split(/ +/);
     return parts.length>1&&parts.every(s=>typeof inputCell(s)==='number')?parts.map(inputCell):[inputCell(row.trim())];
   });
 }
 matrixShape(rows);
 if(rows.flat().some(x=>!(typeof x==='string'||Number.isFinite(x))))throw Error('每格须为数字或标量表达式');
 return rows;
}
