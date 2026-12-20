// Pure structural selection. Never start a process or modify a caller's document.
const incoming=(scene,to)=>scene.edges.find(e=>e.kind==='data'&&e.to===to)
const object=(scene,endpoint)=>scene.nodes.find(n=>n.id===endpoint?.split('.')[0])
export function planContrast(scene,bench,provider){
 const own=bench.id+'.series'
 const plots=scene.edges.filter(e=>e.kind==='data'&&e.from===own&&e.to.endsWith('.seriesA'))
  .map(e=>object(scene,e.to)).filter(n=>n?.type==='externalPlot'&&!n.hidden)
 let open=null,conflict=null
 for(const plot of plots){
  if(plot.frozen!==undefined||plot.locked){
   conflict??=plot.frozen!==undefined?'已有示波器已冻结':'已有示波器已锁定';continue
  }
  const link=incoming(scene,plot.id+'.seriesB')
  if(!link){open??=plot;continue}
  const source=object(scene,link.from), r=source?.experimentOrigin
  const owner=r?.owner===bench.id
  const shared=scene.edges.some(e=>e.kind==='data'&&e.from===link.from&&e.id!==link.id)
  if(source?.type==='externalSource'&&source.sourceId===provider&&owner&&!shared&&!source.locked&&!source.hidden)
   return {kind:'rerun',plot:plot.id,source:source.id,reused:3,added:0}
  conflict??=shared?'B 的信号还在其他卡上使用':source?.sourceId===provider&&!owner?'B 的来源归属未记录':'B 已接其他来源'
 }
 if(open)return {kind:'add-source',plot:open.id,reused:2,added:1}
 return {kind:conflict?'separate':'add-pair',reason:conflict,reused:1,added:2}
}

// Current comparison uses a complete historical archive on B, not a second
// button that could silently start a different job or replace an occupied B.
export function planArchiveComparison(scene,ownerId,archiveId){
 const a=scene.edges.filter(e=>e.kind==='data'&&e.from===ownerId+'.series'&&e.to.endsWith('.seriesA'))
  .map(e=>object(scene,e.to)).filter(n=>n?.type==='externalPlot'&&!n.hidden&&!n.locked&&n.frozen===undefined)
 let empty=null;
 for(const p of a){
  const b=incoming(scene,p.id+'.seriesB');
  if(!b)empty??=p.id;
  else if(object(scene,b.from)?.ltArchive?.jobId===archiveId)return {kind:'duplicate',plot:p.id};
 }
 return empty?{kind:'open',plot:empty}:{kind:'new',plot:null};
}
