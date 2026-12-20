export const ui=Object.freeze({
  html(n,{value,computed,result}={}){
    const v=value??(computed??result)?.values?.[n.id];
    return Number.isFinite(v)?
      '<div class="compute-body"><small>输入 × 2</small><output class="scalar-full" data-raw-value>'+String(v)+'</output></div>':
      '<div class="compute-body"><small>连接左侧标量输入 · 尚无结果</small></div>';
  },
  inspector:(n,{computePanel})=>computePanel()
});
