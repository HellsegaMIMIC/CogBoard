// Independent sample source. Generated locally as time advances, not captured hardware.
import {setTimeout as sleep} from 'node:timers/promises';
export const thermalProvider={
 meta:{id:'thermal-live',title:'温度监测 · 独立数据源',description:'对照探头温度和设定值，观察恒温控制的滞后。',engine:'本机 Node 数据源',kind:'sensor',origin:'合成数据 · 非实体传感器',timeUnit:'s',available:true,channels:[
  {id:'temp',label:'探头温度',unit:'°C'},{id:'target',label:'设定温度',unit:'°C'}
 ],preview:{temperature:true}},
 async run({emit,signal}) {
  let temp=22.3;
  for(let i=0;i<=104;i++){
   signal.throwIfAborted();
   const t=i*.25;
   const target=t>=12?27.5:30;
   if(i>0)temp += (target-temp)*.071 + .07*Math.sin(t*4.1);
   emit({t,values:{temp:Number(temp.toFixed(3)),target}});
   if(i<104) await sleep(112,undefined,{signal});
  }
 }
};
