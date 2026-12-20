import {performance} from 'node:perf_hooks'
import {cpus,arch,release} from 'node:os'
const base='../app/public/'
const {evaluateMath,mathLimits}=await import(base+'atg-math.js')
const {computeProof}=await import(base+'atg-proof.js')
const benchmarks=[]
for(let i=1;i<=9;i++){
 const fn=i<6?evaluateMath:computeProof,tool='T'+i
 for(let j=0;j<5;j++)fn(tool)
 const samples=[]
 for(let j=0;j<40;j++){
  const t=performance.now();fn(tool);samples.push(performance.now()-t)
 }
 samples.sort((a,b)=>a-b)
 benchmarks.push({tool,typicalExample:'factory default',samples:samples.length,medianMs:samples[20],p95Ms:samples[37],maxMs:samples.at(-1)})
}
const heavy=[
 ['T1',evaluateMath,{tensor:{axes:['device','sample','channel'],shape:[10000,10000,4],sparse:[{index:[9999,9999,3],value:1}]},focus:[9999,9999,3]}],
 ['T3',evaluateMath,{left:Array.from({length:40},()=>Array(50).fill(3)),right:Array.from({length:50},()=>Array(41).fill(1)),pairs:[[1,0]]}],
 ['T4',evaluateMath,{points:Array.from({length:128},(_,i)=>({id:'p'+i,x:Math.cos(i*Math.PI/64),y:Math.sin(i*Math.PI/64)})),groups:[{id:'set',ports:Array.from({length:128},(_,i)=>'p'+i),d:2}]}],
 ['T7',computeProof,{n:1000000,end:1000000,m:'3^n'}]
]
for(const [tool,fn,cfg] of heavy){
 const t=performance.now();const x=fn(tool,cfg)
 benchmarks.push({tool,typicalExample:'bounded larger representation',samples:1,elapsedMs:performance.now()-t,status:x.summary??x.note})
}
console.log(JSON.stringify({platform:process.platform,release:release(),arch:arch(),node:process.version,cpu:cpus()[0].model,method:'direct local calculation not browser gesture latency; 5 warmups then 40 measured trials',mathLimits,benchmarks},null,2))
