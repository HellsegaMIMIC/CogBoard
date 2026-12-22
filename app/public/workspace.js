// Workspace preferences are independent of documents, history and permissions.
export const workspaceStorage='mathboard.arch.workspace.v1'
const base=['select','pan','ink','text','connect']
export const presets=Object.freeze({
 notes:{title:'纯笔记',ids:['select','pan','ink','text','sticky','callout','link','code','connect','rect','image']},
 functions:{title:'函数研究',ids:[...base,'formula','scalar','function','functionPlot']},
 circuit:{title:'电路研究',ids:[...base,'rc','vectorPlot','waveform']}
})
const builtin=Object.keys(presets)
const safeId=v=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v)
const trimmed=v=>typeof v==='string'?v.trim().slice(0,36):''
const keyOf=d=>d.cmd??d.id??d.type
export function makeWorkspace(descriptors,storage){
 const known=new Map(descriptors.map(d=>[keyOf(d),d]))
 const unique=arr=>[...new Set((Array.isArray(arr)?arr:[]).filter(v=>safeId(v)&&known.has(v)))].slice(0,48)
 let state={active:'notes',boards:{}}
 try{
  const raw=JSON.parse((storage??globalThis.localStorage)?.getItem(workspaceStorage)??'null')
  if(raw?.boards&&typeof raw.boards==='object')for(const [id,p] of Object.entries(raw.boards).slice(0,15)){
   if(!(builtin.includes(id)||(/^user-[1-9]\d?$/.test(id)&&trimmed(p?.title)))||!Array.isArray(p?.ids))continue
   state.boards[id]={title:presets[id]?.title||trimmed(p.title),ids:unique(p.ids)}
  }
  if(builtin.includes(raw?.active)||Object.hasOwn(state.boards,raw?.active))state.active=raw.active
 }catch{}
 const get=(id=state.active)=>state.boards[id]??(Object.hasOwn(presets,id)?{title:presets[id].title,ids:unique(presets[id].ids)}:undefined)
 const save=()=>{try{(storage??globalThis.localStorage)?.setItem(workspaceStorage,JSON.stringify(state));return true}catch{return false}}
 const current=()=>({id:state.active,title:get().title,ids:[...get().ids]})
 const put=ids=>{state.boards[state.active]={title:get().title,ids:unique(ids)};return save()}
 return {known,current,all:()=>[...builtin,...Object.keys(state.boards).filter(id=>!builtin.includes(id))].map(id=>({id,title:get(id).title})),
  select:id=>{if(!safeId(id)||!get(id))throw Error('找不到工作空间');state.active=id;return save()},
  reset:()=>{if(!builtin.includes(state.active))throw Error('自定义布局没有预设原样');delete state.boards[state.active];return save()},
  pin:(id,on)=>{if(!known.has(id))throw Error('工具不可用');const p=get().ids;return put(on?[...p,id]:p.filter(k=>k!==id))},
  move:(id,delta)=>{const p=[...get().ids],i=p.indexOf(id),j=Math.min(p.length-1,Math.max(0,i+delta));if(i<0||i===j)return true;[p[i],p[j]]=[p[j],p[i]];return put(p)},
  customize:title=>{title=trimmed(title);if(!title)throw Error('请输入布局名称');let i=1;while(Object.hasOwn(state.boards,'user-'+i))i++;if(i>12)throw Error('自定义布局最多 12 个');const id='user-'+i;state.boards[id]={title,ids:[...get().ids]};state.active=id;return save()},
  removeCurrent:()=>{if(builtin.includes(state.active))throw Error('不能删除内置预设');delete state.boards[state.active];state.active='notes';return save()}}
}
export function shortcuts(descriptors){
 const uses={}
 for(const d of descriptors){const key=String(d.key??'').toLowerCase();if(/^[a-z]$/.test(key))(uses[key]??=[]).push(d)}
 const keys={},conflicts={}
 for(const [key,ds] of Object.entries(uses)){
  if(ds.length===1)keys[key]=keyOf(ds[0])
  else{
   const reserved=ds.find(d=>d.command)
   if(reserved)keys[key]=keyOf(reserved)
   conflicts[key]=ds.map(d=>d.title)
  }
 }
 return {keys,conflicts}
}
