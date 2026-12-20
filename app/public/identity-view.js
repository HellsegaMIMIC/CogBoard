import {entryIdentity,nodeIdentity,roles,packNames,states} from './tool-identity.js'
const opLabels=Object.freeze({exact:'精确表达式',differentiate:'求导',integrate:'积分',gradient:'梯度',symbolicDet:'行列式',multiply:'乘法',inverse:'求逆',transpose:'转置',solve:'方程求解',dot:'点积',outer:'外积',add:'加法',subtract:'减法',norm:'范数'})
const chips=new Set(['unrecognized','frozen','invalid','offline','running','pending','stopped'])
const split=end=>typeof end==='string'?end.split('.'):['','']
export function roleHTML(r,ic,esc){
 const m=roles[r]??roles.basic
 return '<span class="cg-role" data-role="'+esc(r)+'" role="img" aria-label="'+esc(m.label)+'" title="'+esc(m.label)+'">'+ic(m.icon)+'<span class="cg-role-word">'+esc(m.label)+'</span></span>'
}
// Only the icon is visible at rest; preserve a semantic role name and a
// non-layout-changing hint for pointer and keyboard users.
function roleMark(r,ic,esc,label=roles[r]?.label??roles.basic.label){
 const m=roles[r]??roles.basic
 return '<span class="cg-role cg-role-mark" data-role="'+esc(r)+'" data-tool-role-icon tabindex="0" role="img" aria-label="'+esc(label)+'" title="">'+ic(m.icon)+'</span>'+
   '<span class="cg-role-tip" data-tool-role-hint aria-hidden="true" data-noexport>'+esc(label)+'</span>'
}
const statusText=id=>states[id.state]??'独立'
const currentKind=(n,info)=>{
 if(info.modeStatus==='unknown')return info.mode
 if(n.type==='scalar'&&n.symbol)return n.symbol
 if(n.type==='function'&&n.symbol&&n.parameter)return n.symbol+'('+n.parameter+')'
 if(['science','calculation'].includes(n.type)&&n.operation)return (opLabels[n.operation]??n.operation)+(n.operation==='differentiate'&&n.variable?' / '+n.variable:'')
 return ''
}
export function identityView({ic,esc,byId,portSchema,toolFor}){
 const names=(n,i)=>roles[i.role]?.label+' · '+i.title+(i.displayInstance?' · '+i.displayInstance:'')
 const detail=(n,i)=>'<button class="cg-tool-details" type="button" data-act="identityDetails" data-tool-details aria-label="'+esc('查看 '+names(n,i)+' 的详情')+'" title="'+esc(names(n,i)+' · 详情')+'" data-noexport>'+ic('Info')+'</button>'
 const miniStatus=i=>chips.has(i.state)?'<span class="cg-status" data-tool-state="'+esc(i.state)+'" title="'+esc(i.error??statusText(i))+'">'+esc(statusText(i))+'</span>':''
 const mark=(info,label)=>roleMark(info.role,ic,esc,label)
 function titles(info,withMarkers=false,extra=''){
  const instance=info.displayInstance??''
  const fixed='<span class="cg-system-title" data-tool-fixed-title title="'+esc(info.title)+'">'+esc(info.title)+'</span>'
  const primary=instance?'<strong class="cg-instance" data-tool-instance title="'+esc(instance)+'">'+esc(instance)+'</strong>':
    '<strong class="cg-default-title" data-tool-fixed-title title="'+esc(info.title)+'">'+esc(info.title)+'</strong>'
  const sub=(instance?fixed:'')+extra
  return '<div class="cg-title-main">'+
    '<div class="cg-title-line">'+primary+(withMarkers&&info.state!=='unrecognized'?miniStatus(info):'')+'</div>'+
    (sub?'<div class="cg-title-sub">'+sub+'</div>':'')+'</div>'
 }
 function heading(n,info,engine,extra){
  const qualifier=currentKind(n,info),hasFlag=!!info.modeStatus
  const mode=hasFlag?'<span class="cg-mode" data-tool-mode-state="'+esc(info.modeStatus)+'">'+(info.modeStatus==='legacy'?'兼容模式':'模式未识别')+'</span>':''
  const badge=extra&&extra!==info.title&&extra!==roles[info.role]?.label&&n.type==='atg'?extra:''
  const adornment=mode+(badge?'<span class="cg-basis">'+esc(badge)+'</span>':'')+
    (qualifier?'<span class="cg-symbol" title="'+esc(qualifier)+'">'+esc(qualifier)+'</span>':'')+engine
  return '<div class="node-title cg-title" title="'+esc(names(n,info))+'" data-tool-identity data-tool-role="'+esc(info.role)+'" data-tool-key="'+esc(info.id??n.type)+'">'+
    mark(info)+titles(info,true,adornment)+detail(n,info)+'<span class="cg-grip" aria-hidden="true">'+ic('GripHorizontal')+'</span></div>'
 }
 function overview(n,info){
  return '<div class="cg-overview" title="'+esc(names(n,info))+'" data-noexport>'+
    mark(info)+titles(info,true,info.state==='unrecognized'?miniStatus(info):'')+detail(n,info)+'</div>'
 }
 const livePort=(node,p,c)=>{
  const r=c?.results?.[node.id],state=c?.states?.[node.id]
  if(!r?.ok||!p)return p
  let read
  try{read=toolFor(node.type)?.readOutput?.(node,state,p.id,r)}catch{}
  const value=read?.value??r.value,series=(read?.type??p.type)==='series'&&value
  const multi=series&&Array.isArray(value.channels)?[...new Set(value.channels.map(t=>t.unit).filter(Boolean))].join(' / '):''
  return {...p,shape:read?.shape??p.shape,unit:read?.unit??p.unit??(series?value.valueUnit||multi:undefined),
   timeUnit:read?.timeUnit??p.timeUnit??(series?value.timeUnit:undefined)}
 }
 const units=p=>[p?.unit,p?.timeUnit?'时间 '+p.timeUnit:'',p?.shape?.length?p.shape.join(' × '):''].filter(Boolean).join(' · ')
 function endpoint(s,end,computed,direction){
  const [id,port]=split(end),other=byId(s,id)
  if(!other)return '<em>失效 · '+esc(end??'')+'</em>'
  const info=nodeIdentity(other,{scene:s,computed}),schema=portSchema(other,s,computed),raw=schema[direction].find(x=>x.id===port),spec=direction==='outputs'?livePort(other,raw,computed):raw
  const name=info.displayInstance?info.title+'「'+info.displayInstance+'」':info.title
  return '<span class="cg-endpoint">'+esc(name)+' <code>'+esc(port)+'</code></span>'+
   (spec?.label&&spec.label!==port?'<small> · '+esc(spec.label)+'</small>':'')+(units(spec)?'<small> · '+esc(units(spec))+'</small>':'')+
   (computed?.errors?.[id]?'<em> · 上游失效</em>':'')
 }
 function panel(s,n,c){
  const x=nodeIdentity(n,{scene:s,computed:c})
  if(!x)return ''
  const schema=portSchema(n,s,c),ins=schema.inputs??[],outs=schema.outputs??[],record=c?.results?.[n.id],val=c?.values?.[n.id]
  const bindings=c?.dependencies??[]
  const match=(key)=>s.edges.find(e=>e.kind==='data'&&e.to===key)??bindings.find(e=>e.to===key)
  const flows=(label,rows)=>'<div class="cg-flow"><b>'+label+'</b>'+(rows.length?'<ul>'+rows.join('')+'</ul>':'<p>无数据端口</p>')+'</div>'
  const pIn=ins.map(p=>{
   const key=n.id+'.'+p.id,t=match(key),stored=n.inputSnapshots?.[p.id]
   const actual=t?endpoint(s,t.from,c,'outputs')+(t.implicit?'<small> · 表达式引用</small>':''):
     stored?'<span>本地副本</span><small> · 来自 '+esc(stored.label)+' / '+esc(stored.from)+'</small>':
     n.broken?.includes(p.id)?'<em>失效 · 来源已丢失</em>':'<span>未连接</span>'
   return '<li><span class="cg-port-label">'+esc(p.label??p.id)+' <code>'+esc(p.id)+'</code>'+(units(p)?' · '+esc(units(p)):'')+'</span><div>'+actual+'</div></li>'
  })
  const pOut=outs.filter(p=>!p.legacy).map(p=>{
   const key=n.id+'.'+p.id,edges=[...s.edges.filter(e=>e.kind==='data'&&e.from===key),...bindings.filter(e=>e.implicit&&e.from===key)]
   const unit=units(livePort(n,p,c))||(!outs.some(q=>q.id!==p.id&&!q.legacy)?units(record):'')
   return '<li><span class="cg-port-label">'+esc(p.label??p.id)+' <code>'+esc(p.id)+'</code>'+(unit?' · '+esc(unit):'')+
     (p.available===false||x.state==='invalid'||x.state==='unrecognized'?' · 不可用':'')+'</span>'+
     (edges.length?edges.map(e=>'<div>'+endpoint(s,e.to,c,'inputs')+'</div>').join(''):'<div>未接到其他对象</div>')+'</li>'
  })
  const external=(n.type==='externalSource'||n.type==='externalPlot')
  const stringInfo=[typeof x.engine==='string'?x.engine.replace(/^MathBoard\b/,'CogBoard'):x.engine,val?.origin,record?.version].filter((v,i,a)=>typeof v==='string'&&v.trim()&&a.indexOf(v)===i)
  const specific=[
   n.type==='externalSource'&&n.sourceId?['当前信号源',n.sourceId]:null,
   n.type==='snapshot'&&n.sample?.source?['冻结来源',n.sample.source+' · 修订 '+n.sample.revision]:null,
   n.type==='waveform'&&n.snapshot?.source?.name?['采样文件',n.snapshot.source.name]:null,
   n.type==='externalPlot'&&n.frozen!==undefined?['采样记录',n.frozen.filter(Boolean).map(q=>q.title+' · '+(q.origin??'')).join('；')||'无冻结样本']:null
  ].filter(Boolean)
  const type=n.type==='atg'?'atg / '+n.tool:n.type,status=x.modeStatus==='legacy'?'兼容模式 · '+statusText(x):statusText(x)
  const defs=[['实例名',n.name],['角色',roles[x.role]?.label],['所属包',packNames[x.pack]??'白板基础'],
   ['内部类型',type],...(x.mode?[['配置模式',x.mode]]:[]),['当前状态',status],...specific]
  if(stringInfo.length)defs.push(['实际后端',stringInfo.join(' · ')])
  if(external&&!stringInfo.length)defs.push(['实际后端','尚未报告'])
  if(x.dependencies?.length)defs.push(['依赖',x.dependencies.join('；')])
  return '<section id="toolIdentityDetails" class="section cg-identity-panel" tabindex="-1" aria-label="工具身份与当前连接" data-identity-key="'+esc(x.id??n.type)+'">'+
    '<h3>'+roleHTML(x.role,ic,esc)+'<span>'+esc(x.title)+'</span></h3>'+
    '<dl>'+defs.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v??'')+'</dd></div>').join('')+'</dl>'+
    (schema.scope?'<p class="cg-scope">'+esc(schema.scope)+'</p>':'')+(x.error?'<p class="cg-identity-error">'+esc(x.error)+'</p>':'')+
    (x.role==='basic'||x.role==='static'?'<small>'+esc(x.purpose??'不参与专业计算。')+'</small>':flows('当前输入来源',pIn)+flows('当前输出去向',pOut))+'</section>'
 }
 return {heading,overview,panel,mark}
}
