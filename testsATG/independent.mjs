import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {writeFile} from 'node:fs/promises'
const prefix='../app/public/'
const {evaluateMath}=await import(prefix+'atg-math.js')
const {computeProof}=await import(prefix+'atg-proof.js')
let seed=0x68c092be
const rand=m=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%m
const ints=n=>Array.from({length:n},()=>rand(19)-9)
const mk=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9*Math.max(1,Math.abs(y)),[x,y].join(' / '))
const record={}
const start=performance.now()
function run(label,n,fn){
 const t=performance.now()
 for(let i=0;i<n;i++)fn(i)
 record[label]={cases:n,elapsedMs:performance.now()-t}
}
run('T1 梁截面测量：自定义三轴、换轴回读',50,()=>{
 const a=2+rand(3),b=2+rand(4),c=2+rand(5)
 const index=[rand(a),rand(b),rand(c)]
 const values=mk(a*b*c,i=>1+i*13)
 const t={axes:['传感器','频段','时间'],shape:[a,b,c],values}
 const r=evaluateMath('T1',{tensor:t,order:['时间','频段','传感器'],rows:['时间'],focus:index})
 assert.equal(r.value,values[(index[0]*b+index[1])*c+index[2]])
 assert.deepEqual(r.indices[index[2]][index[1]*a+index[0]],index)
 assert.equal(r.matrix[index[2]][index[1]*a+index[0]],r.value)
})
run('T2 开关逻辑：独立穷举核对约束',40,()=>{
 const d=2+rand(4)
 const ps=mk(4,i=>({id:'I'+i,name:'输入'+i,group:'G'+rand(3),d}))
 const r=evaluateMath('T2',{ports:ps,focus:[0,0,0,0]})
 const allowed=[]
 for(let i=0;i<d;i++)for(let j=0;j<d;j++)for(let k=0;k<d;k++)for(let l=0;l<d;l++){
  const xs=[i,j,k,l]
  if(ps.every((p,x)=>ps.every((q,y)=>p.group!==q.group||xs[x]===xs[y])))allowed.push(xs.join(''))
 }
 assert.deepEqual([...r.allowed].sort(),allowed.sort())
 assert.equal(r.nonzero,allowed.length)
})
run('T3 线性系统：非方阵相乘独立三重循环',80,()=>{
 const m=2+rand(4),k=2+rand(5),n=2+rand(6)
 const A=mk(m,()=>ints(k)),B=mk(k,()=>ints(n))
 const want=mk(m,i=>mk(n,j=>A[i].reduce((s,x,h)=>s+x*B[h][j],0)))
 const result=evaluateMath('T3',{left:A,right:B,op:'contract',pairs:[[1,0]],focus:[m-1,n-1]})
 assert.deepEqual(result.matrix,want)
 assert.equal(result.value,want[m-1][n-1])
})
run('T4 测点包络：独立矩形闭式公式',50,()=>{
 const a=1+rand(25),b=1+rand(17),d=1+rand(9)
 const points=mk(4,i=>({id:'edge'+i,x:[0,a,a,0][i]-12,y:[0,0,b,b][i]+19}))
 points.push({id:'interior',x:a/2-12,y:19+b/2})
 const groups=[{id:'env',ports:points.map(p=>p.id),d}]
 const r=evaluateMath('T4',{points,groups})
 near(r.cost,(a+b)*Math.log2(d));near(r.perimeter,2*(a+b));near(r.diameter,Math.hypot(a,b))
 assert.equal(r.hull.includes('interior'),false)
})
run('T5 数据通道：原数据保留，独立向量加权',50,()=>{
 const a=2+rand(4),b=2+rand(4),c=2+rand(4)
 const values=ints(a*b*c)
 const matrix=mk(3,()=>ints(b))
 const tensor={axes:['批次','通道','样本'],shape:[a,b,c],values}
 const want=mk(a,i=>mk(3,j=>mk(c,k=>matrix[j].reduce((s,x,l)=>s+x*values[(i*b+l)*c+k],0)))).flat(2)
 const result=evaluateMath('T5',{tensor,axes:[1],matrix,focus:[]})
 assert.deepEqual(result.tensor.values,want)
 assert.deepEqual(tensor.values,values)
})
run('T6 余数：随机素数和有理数的赋值',50,()=>{
 const p=[2,3,5,7][rand(4)], exponent=1+rand(21), intLeft=BigInt(p)**BigInt(exponent)*BigInt(p+1)
 const a=computeProof('T6',{a:String(intLeft),b:'1/'+intLeft,p,q:exponent})
 assert.equal(a.a.valuation,exponent)
 assert.equal(a.b.valuation,-exponent)
 assert.equal(a.a.member,true)
 assert.equal(a.b.member,false)
})
run('T7 数据增长：安全尺寸内独立计算指数',35,()=>{
 const n=1+rand(24),base=1+rand(6)
 const r=computeProof('T7',{n,m:base+'^n'})
 near(r.current.per,Math.log2(base**n)/n)
 near(r.perLimit,Math.log2(base))
})
run('T8 矩阵残差：非论文数据只做数值判断',40,()=>{
 const b=3,q=4,Y=mk(2,()=>ints(2)),G=mk(2,()=>ints(2).map(x=>16*x)),L=mk(2,()=>ints(2).map(x=>x/8))
 if(Y.flat().every(x=>x===0))Y[0][0]=1
 const r=computeProof('T8',{Y,G,L,b,q,solve:'Z',source:'array'})
 const parse=x=>{let [n,d]=x.split('/').map(Number);return d?n/d:n}
 assert.deepEqual(r.Z.map(row=>row.map(parse)),Y.map((row,i)=>row.map((x,j)=>x-G[i][j]-L[i][j])))
 assert.equal(r.provenance,false)
 assert.equal(r.lower,null)
})
run('T9 归纳结构：例证和逻辑边不可混用',15,i=>{
 const a='def'+i,b='fact'+i,c='conclusion'+i
 const scope={nodes:[{id:a,title:'定义',kind:'definition'},{id:b,title:'假设',kind:'assumption'},{id:c,title:'结论',kind:'corollary'}],
  edges:[{from:a,to:c,kind:'logic'},{from:b,to:c,kind:'example'}],focus:c}
 assert.equal(computeProof('T9',{...scope,removed:[a]}).gaps.includes(c),true)
 assert.equal(computeProof('T9',{...scope,removed:[b]}).gaps.includes(c),false)
})
console.log(JSON.stringify({seed:'0x68c092be',elapsedMs:performance.now()-start,record},null,2))
if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(record,null,2)+'\n')
