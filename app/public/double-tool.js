// Registered V03 example, deliberately independent of whiteboard code.
export const tools=Object.freeze({double:Object.freeze({
  defaults:()=>({}),
  validate:n=>{if(Object.hasOwn(n,'unit'))throw Error('未知字段：加倍继承输入单位，不可单独设置');},
  ports:(n,{state,source}={})=>{
    const input=source?.('value');
    const unit=state?.unit??input?.unit;
    return {
      inputs:[{id:'value',label:'待加倍的标量',accepts:['scalar'],shape:[1,1],required:true}],
      outputs:[{id:'value',label:'两倍 · 标量',type:'scalar',shape:[1,1],...(unit?{unit}:{})}]
    };
  },
  compute:(n,{input})=>{
    const a=input('value');
    if(!a || a.type!=='scalar' || !Number.isFinite(a.value) || !Number.isFinite(a.value*2))
      throw Error('加倍需要有限标量，结果不可溢出');
    return {type:'scalar',value:2*a.value,shape:[1,1],...(a.unit?{unit:a.unit}:{})};
  },
  loadUI:()=>import('./double-ui.js').then(m=>m.ui),
  instructions:'接入 value 标量；本对象仅输出输入的两倍，不保存计算结果或改写来源。'
})});
