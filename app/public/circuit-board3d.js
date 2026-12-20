import {TAU,clamp,si,freqStr,resStr,capStr,declarativeSpec} from './circuit-model.js';
let threePromise = null;
export function loadThree() {
 if (globalThis.THREE) return Promise.resolve(globalThis.THREE);
 if (!threePromise) {
  threePromise = new Promise((resolve, reject) => {
   const s = document.createElement('script');
   s.src = '/vendor/three.min.js';
   s.onload = () => globalThis.THREE ? resolve(globalThis.THREE) : reject(Error('Three.js 初始化失败'));
   s.onerror = () => { threePromise = null; reject(Error('无法加载本机 Three.js')); };
   document.head.append(s);
  });
 }
 return threePromise;
}

/* 可复用电子器件库。坐标 Y 向上，XZ 为 PCB 平面，尺寸为示意单位。 */
function createBench(canvas,tags,onPick,onView){
 const T=globalThis.THREE;if(!T)throw Error("Three.js 未加载");const vec=(x,y,z)=>new T.Vector3(x,y,z);
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-80,80,48,-48,1,800);
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true})||canvas.getContext('webgl',{alpha:true,antialias:true,preserveDrawingBuffer:true});
 const renderer=gl?new T.WebGLRenderer({context:gl,canvas,alpha:true,antialias:true,preserveDrawingBuffer:true}):null;
 if(renderer)renderer.setClearColor(0,0);
 scene.add(new T.HemisphereLight(0xe3f4ff,0x8996b6,2));
 for(const [x,y,z,c,k] of [[-90,135,38,0xfff1dd,2.25],[105,54,-110,0xb8e2ff,2.1],[60,20,95,0x8ccde5,.55]]){
  const light=new T.DirectionalLight(c,k);light.position.set(x,y,z);scene.add(light);
 }
 let world,base,part,art,faceMat,items={},drivers=[],marks=[],updateSig='',sizes={},materials=new Map();
 let view,selected='',lastState,showTags=true,dirty=true,id='',params={},pitchDefault=.83;
 const baseView=()=>({yaw:-.34,pitch:pitchDefault,zoom:1,px:0,py:0});
 view=baseView();
 const metal='#bdc9d4',gold='#eec070',dark='#15283a',cream='#fff4cf',black='#172834';
 function group(parent=world){const g=new T.Group();parent.add(g);return g}
 function mesh(geo,color,x,y,z,matte=.57,shine=.13,parent=part){
  const name=typeof color==='string'?color+'/'+matte+'/'+shine+'/'+(parent.userData.pid||''):'';
  let mat=materials.get(name);
  if(!mat){mat=name?new T.MeshStandardMaterial({color,roughness:matte,metalness:shine}):color;if(name)materials.set(name,mat)}
  const o=new T.Mesh(geo,mat);o.position.set(x,y,z);parent.add(o);return o;
 }
 const box=(x,y,z,w,h,d,color,rough,metallic)=>mesh(new T.BoxGeometry(w,h,d),color,x,y,z,rough,metallic);
 function round(x,y,z,w,h,d,r,color,rough=.42,shine=.2){
  const a=w/2,b=d/2,s=new T.Shape();r=Math.min(r,a,b);
  s.moveTo(-a+r,-b);s.lineTo(a-r,-b);s.quadraticCurveTo(a,-b,a,-b+r);s.lineTo(a,b-r);s.quadraticCurveTo(a,b,a-r,b);s.lineTo(-a+r,b);s.quadraticCurveTo(-a,b,-a,b-r);s.lineTo(-a,-b+r);s.quadraticCurveTo(-a,-b,-a+r,-b);
  const bevel=Math.min(.32,h*.2,r*.34),g=new T.ExtrudeGeometry(s,{steps:1,depth:h-2*bevel,bevelSegments:2,bevelSize:bevel,bevelThickness:bevel,curveSegments:5});
  g.rotateX(-Math.PI/2);return mesh(g,color,x,y-h/2+bevel,z,rough,shine);
 }
 function cylinder(x,y,z,r,h,c,axis='Y',r2=r,n=28,shiny=0){
  const o=mesh(new T.CylinderGeometry(r,r2,h,n),c,x,y,z,shiny?.28:.52,shiny?.7:.17);
  if(axis==='X')o.rotation.z=-Math.PI/2;if(axis==='Z')o.rotation.x=Math.PI/2;
  return o;
 }
 function sphere(x,y,z,r,c,sx=1,sy=1,sz=1){const m=mesh(new T.SphereGeometry(r,20,12),c,x,y,z,.27,.16);m.scale.set(sx,sy,sz);return m}
 function lead(list,r=.53,c=metal){
  const points=list.map(a=>vec(...a));
  const path=new T.CatmullRomCurve3(points,false,'centripetal');
  return mesh(new T.TubeGeometry(path,Math.max(10,points.length*3),r,7,false),c,0,0,0,.26,.65);
 }
 function begin(pid,name,desc,x,y,z,tag=true){
  part=group();part.userData.pid=pid;items[pid]={pid,name,desc,anchor:vec(x,y,z),part,tag};
  if(tag){
   const el=document.createElement('button');el.type='button';el.className='componentTag';el.dataset.part=pid;
   el.textContent=pid+'  '+name;el.title=desc;el.onclick=()=>onPick(pid);tags.append(el);items[pid].el=el;
  }
 }
 function shadow(x,z,w,d,h=4){
  art.save();art.translate(x+h*.24,z+h*.13);art.scale(w*.84,d*.82);
  const g=art.createRadialGradient(0,0,.1,0,0,1);g.addColorStop(0,'#001724be');g.addColorStop(.5,'#001d2999');g.addColorStop(1,'#001d2900');
  art.fillStyle=g;art.fillRect(-1,-1,2,2);art.restore();
 }
 function silk(x,z,s,h=2.3,c='#ddf5e9',align='center'){
  art.save();art.font='bold '+h+'px Consolas,monospace';art.fillStyle=c;art.textAlign=align;art.textBaseline='middle';art.fillText(s,x,z);art.restore();
 }
 function ring(x,z,r,fill){
  art.beginPath();art.arc(x,z,r,0,TAU);art.fillStyle=fill;art.fill();
 }
 function pin(x,z,r=1.65){
  ring(x,z,r+.6,'#093332');ring(x,z,r+.3,'#f6d492');ring(x,z,r,'#aa792e');
  cylinder(x,.24,z,r*.82,.46,'#e1b65d','Y',r,16,1);sphere(x,.55,z,r*.68,'#d0d8d9',1,.66,1);
 }
 function trace(pts,c='#8edbc2',width=1.32){
  art.beginPath();pts.forEach(([x,z],i)=>i?art.lineTo(x,z):art.moveTo(x,z));
  art.lineJoin=art.lineCap='round';
  art.lineWidth=width+1.3;art.strokeStyle='#034b49';art.stroke();
  art.lineWidth=width;art.strokeStyle=c;art.stroke();
 }
 function pcb(idx){
  base=group();part=base;
  round(0,-1.35,0,132,2.2,74,4,'#096157');
  round(0,-1.88,0,132.1,.32,74.1,4,'#8f9c71');
  const sheet=document.createElement('canvas');sheet.width=2112;sheet.height=1184;
  art=sheet.getContext('2d');art.scale(16,16);art.translate(66,37);
  const mask=art.createLinearGradient(-55,-37,30,37);mask.addColorStop(0,'#128375');mask.addColorStop(.5,'#0f7066');mask.addColorStop(1,'#075750');
  art.fillStyle=mask;art.beginPath();art.roundRect(-66,-37,132,74,4);art.fill();
  art.lineWidth=.3;art.strokeStyle='#b0f1ce99';art.beginPath();art.roundRect(-64.8,-35.8,129.6,71.6,3);art.stroke();
  art.strokeStyle='#8fe1b099';art.lineWidth=.2;art.strokeRect(-56,-26.6,112,53.2);
  for(const z of [-31.5,31.5])for(const x of [-60.5,60.5]){
   ring(x,z,4,'#053935');ring(x,z,3.75,'#efdba7');ring(x,z,3.45,'#91662d');
   const ann=mesh(new T.TorusGeometry(3.02,.68,8,36),gold,x,.08,z,.3,.72);ann.rotation.x=Math.PI/2;
   cylinder(x,.12,z,2.5,.16,'#092335');
  }
  for(let i=-8;i<=8;i++)for(let side of [-1,1]){
   const x=3.55*i,z=31.5*side;ring(x,z,1.32,'#104e48');ring(x,z,1.05,'#e5bf78');ring(x,z,.55,'#072935');
   if(i%2===0){art.strokeStyle='#a6e4ba32';art.lineWidth=.3;art.beginPath();art.moveTo(x,z-side*1);art.lineTo(x,z-side*2.1);art.lineTo(x+1.35,z-side*3.4);art.stroke()}
  }
  silk(-43.4,-31.45,'PLCdev  /  '+idx,2.6);silk(42.5,-31.45,'LAB  REV.2',2.45);
  silk(-43.1,31.4,'TRAINING PCB',2.15);silk(43.8,31.4,'3V3    GND',2.45);
  const tex=new T.CanvasTexture(sheet);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=renderer?Math.min(8,renderer.capabilities.getMaxAnisotropy()):1;
  faceMat=new T.MeshStandardMaterial({map:tex,roughness:.83,metalness:.08,transparent:false,alphaTest:.5});
  const plane=mesh(new T.PlaneGeometry(132,74),faceMat,0,0,0);plane.rotation.x=-Math.PI/2;
  const shadowCanvas=document.createElement('canvas');shadowCanvas.width=512;shadowCanvas.height=256;
  const pen=shadowCanvas.getContext('2d');pen.fillStyle='#000a18';pen.shadowColor='#000a18';pen.shadowBlur=25;
  pen.beginPath();pen.roundRect(54,41,412,182,20);pen.fill();
  const so=mesh(new T.PlaneGeometry(165,102),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowCanvas),transparent:true,opacity:.58,depthWrite:false}),2,-5,2);
  so.rotation.x=-Math.PI/2;
 }
 function terminal(x,z,label){
  part=base;pin(x,z,2.35);cylinder(x,2.2,z,1.9,3.4,gold,'Y',2.1,20,1);
  cylinder(x,4.1,z,1.4,.55,dark);cylinder(x,4.4,z,.75,.4,metal);
  silk(x,z+5,label,2.5);
 }
 function resistor(pid,x,z,val,desc,compact=false){
  const safeVal=Number.isFinite(val)&&val>0?val:1000;
  const labelText=Number.isFinite(val)&&val>0?resStr(val):'—';
  begin(pid,labelText,desc,x,7,z,!compact);shadow(x,z,25,8,6);
  for(const sign of [-1,1]){
   pin(x+sign*14,z);
   lead([[x+sign*14,.5,z],[x+sign*14,3.6,z],[x+sign*13.3,5,z],[x+sign*10.4,5.4,z],[x+sign*6,5.4,z]],.57);
  }
  let exponent=Math.floor(Math.log10(safeVal))-1,baseVal=Math.round(safeVal/10**exponent);if(baseVal===100){baseVal=10;exponent++}
  const bands=['#151a26','#78341e','#c82426','#ed781e','#f2d339','#16814c','#1854c6','#803a9b','#6b7b86','#e1e9e9'];
  cylinder(x,5.4,z,2.83,12.8,'#e9d2a0','X');
  for(const dir of [-1,1]){
   cylinder(x+dir*6.05,5.4,z,3.18,4,'#e9d2a0','X');
   cylinder(x+dir*8.35,5.4,z,dir>0?2.48:3.18,.66,'#d4b37d','X',dir>0?3.18:2.48);
  }
  const cols=[bands[Math.floor(baseVal/10)]||'#894122',bands[baseVal%10]||'#151a26',exponent===-1?gold:exponent===-2?metal:(bands[exponent]||'#894122'),gold];
  [-5.8,-2.4,.92,5.8].forEach((offset,i)=>cylinder(x+offset,5.4,z,i===0||i===3?3.25:2.9,1.26,cols[i],'X'));
  silk(x,z+6.9,pid+' '+labelText.replace(' ','').replace('Ω','R'),2.45);
 }
 function capacitor(pid,x,z,val,desc,tall=true){
  const safeVal=Number.isFinite(val)&&val>0?val:1e-7;
  const labelText=Number.isFinite(val)&&val>0?capStr(val):'—';
  begin(pid,labelText,desc,x,tall?16:8,z);shadow(x,z,15,7,tall?14:7);
  for(const dx of [-4,4]){pin(x+dx,z);cylinder(x+dx,3,z,.51,5,metal,'Y',.51,10,1)}
  const h=tall?12:6;
  round(x,4+h/2,z,13,h,5.2,1.3,tall?'#f6bd39':'#459ad5',.36,.04);
  round(x,4+h,z,11.3,.26,4,.85,tall?'#fbd16f':'#81cbe9');
  silk(x,z+5.8,pid,2.7);
  const pf=safeVal*1e12,exp=Math.max(0,Math.floor(Math.log10(pf))-1);
  const code=pf<100?Math.round(pf)+'p':Math.round(pf/10**exp)+''+exp;
  sticker(x,4+h+.16,z,8.5,3.4,code,'#4d3925');
 }
 function sticker(x,y,z,w,h,text,color='#f2f7fb'){
  const a=document.createElement('canvas');a.width=320;a.height=100;
  const ctx=a.getContext('2d');ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 71px monospace';ctx.fillStyle=color;ctx.fillText(text,160,50,300);
  const tex=new T.CanvasTexture(a);tex.colorSpace=T.SRGBColorSpace;
  const m=mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}),x,y,z);
  m.rotation.x=-Math.PI/2;
 }
 function button(x,z,bounce=false){
  begin('K1',bounce?'触点回弹':'轻触按钮',bounce?'放慢后的弹片会多次接触和分离。拖动时间线，对照 CH2 的每个跳变。':'常开触点。点击「按下 / 松开」切换动作，橙色帽与开关符号同步。',x,12,z);
  shadow(x,z,24,20,10);
  for(let a of [-1,1])for(let b of [-1,1]){
   pin(x+a*10,z+b*5);lead([[x+a*10,0,z+b*5],[x+a*10,2,z+b*5],[x+a*6.5,3,z+b*5]],.7);
  }
  round(x,3.4,z,17,5,16,1.5,'#172639');round(x,6,z,16.3,1,15.6,.95,metal,.3,.7);
  for(let a of [-1,1])for(let b of [-1,1])cylinder(x+a*6,6.85,z+b*5.8,1.05,.75,'#354451');
  cylinder(x,7.4,z,5.65,1.6,black);
  const cap=cylinder(x,10,z,4.38,5.8,'#ff742b','Y',4.68,36),top=cylinder(x,13,z,4.06,.42,'#ff9b56');
  const contacts=bounce?box(x,5,z+10,13,.8,2,gold,.3,.7):null;
  if(bounce)for(const a of [-1,1])cylinder(x+6*a,2,z+10,1.3,4,metal);
  drivers.push(s=>{const move=s.on?2.8:0;cap.position.y=10-move;top.position.y=13-move;if(contacts){contacts.rotation.z=s.on?0:-.27;contacts.position.y=s.on?4.55:6.25}});
  silk(x,z+(bounce?14:11.4),'K1',2.65);
 }
 function led(x,z,opts={}){
  const pid=opts.pid||'D1',name=opts.name||'发光二极管',field=opts.field||'on';
  begin(pid,name,opts.desc||'长脚、短脚仅为示意。导通时电流从阳极流入，限流电阻决定本例亮灯电流。',x,18,z);
  shadow(x,z,16,17,15);
  for(const sign of [-1,1]){pin(x+4*sign,z);cylinder(x+4*sign,4,z,.68,8,metal)}
  const mat=new T.MeshStandardMaterial({color:opts.color||'#ce3833',roughness:.23,metalness:.12,emissive:opts.emissive||'#ff3504',emissiveIntensity:.1});
  cylinder(x,7,z,7.6,2,mat);cylinder(x,11,z,6.6,7,mat);sphere(x,14.35,z,6.6,mat,1,.89,1);
  const shine=sphere(x-2.5,19.4,z+2.35,1.15,'#ffc3a3',1.25,.4,.78);
  const glow=new T.PointLight(opts.lightHex||0xff4519,0,42);glow.position.set(x,12,z);part.add(glow);
  drivers.push(s=>{const on=Boolean(s[field]);mat.emissiveIntensity=on?1.25:0;glow.intensity=on?120:0;shine.visible=on});
  silk(x,z+10,opts.silk||(params.sink?'A   D1   K':'K   D1   A'),2.6);
 }
 function ic(pid,x,z,caption,desc,n=4,w=19,d=20){
  begin(pid,caption,desc,x,8,z);shadow(x,z,w+10,d+4,7);
  for(let side of [-1,1])for(let i=0;i<n;i++){
   const dz=z+((i+.5)/n-.5)*d,X=x+side*w/2;
   box(X+side*3,.48,dz,5.6,.67,1.68,gold,.21,.76);
   lead([[X-side,4.2,dz],[X+side*1.7,4.2,dz],[X+side*2.7,1.12,dz],[X+side*5.1,.95,dz]],.65);
  }
  round(x,4.5,z,w,5.9,d,1.1,'#1a2532',.52,.1);
  cylinder(x-w/2+2.4,7.52,z-d/2+2.5,.92,.16,'#556473');
  sticker(x,7.53,z,w*.74,d*.29,caption);silk(x,z+d*.5+3,pid,2.55);
 }
 function to92(pid,x,z,mos=false,second=false){
  const id=mos?'G  D  S':'B  C  E';
  begin(pid,mos?'N-MOS':'NPN',mos?'G 栅极隔着氧化层控制沟道，D 漏极接负载，S 源极接本地地。引脚顺序为教学示意。':'E 发射极接地；B 基极控制；C 集电极接负载。实际引脚顺序请查具体料号。',x,21,z);
  shadow(x,z,18,11,16);
  for(let i=-1;i<=1;i++){
   pin(x+i*5,z);lead([[x+i*5,.4,z],[x+i*5,4.2,z],[x+i*3.8,7.6,z],[x+i*3.8,11,z]],.64);
  }
  if(mos){
   round(x,18,z-2,14,17,2.4,1,metal,.3,.7);cylinder(x,23.7,z-.65,1.64,.5,'#1a2c3b','Z');
   round(x,14.7,z,16,12,6.4,1.15,'#172535');box(x,20.8,z,10,.22,2,'#344655');
  }else{
   cylinder(x,15.3,z,7,12,'#1d2b38','Y',7,16);
   round(x,15.2,z+3,13,12,6,1,'#192838');
   sticker(x,21.4,z,8.8,4,'NPN');
  }
  const light=box(x,14.5,z+(mos?3.3:6.45),7,1.35,.45,new T.MeshStandardMaterial({color:'#293947',emissive:'#29ffb9'}));
  drivers.push(s=>{light.material.emissiveIntensity=(second?s.b:pid==='Q1'&&s.a!==undefined?s.a:s.on)?.9:0});
  silk(x,z+8.7,id,3.4);silk(x,z+13,pid,2.65);
 }
 function source(x,z,tag='U1'){
  begin(tag,'信号源','提供波形输入。左侧 BNC 插座仅示意信号发生器输出，不对应真实仪器接口。',x,11,z);
  shadow(x,z,21,20);round(x,5.5,z,16,10,16,1.2,'#346184');
  cylinder(x,10.5,z,6,1.3,gold,'Y',6,6,1);
  cylinder(x,14,z,5.35,6.4,metal,'Y',5.35,28,1);
  cylinder(x,17.2,z,4,.4,cream);cylinder(x,17.55,z,1.2,.46,'#40322d');silk(x,z+11,'IN',2.7);
 }


 function machine(idx,p){
  const pos='#eeb567',neg='#85b8e0',sig='#8ee8c0',mid='#7fc6ff';
  const wire=(c,...arr)=>trace(arr,c);
  const via=(x,z)=>{ring(x,z,1.8,'#073b37');ring(x,z,1.4,'#ffcf77');ring(x,z,.75,'#604a32')};
  pcb(idx);
  const declSpec=declarativeSpec(idx);
  if(declSpec&&declSpec.board3d){
   const b3=declSpec.board3d;
   silk(0,-24,b3.silkTitle||idx,3.1);
   for(const tr of b3.traces||[])trace(tr.pts,tr.color||'#8edbc2',1.35);
   for(const pt of b3.parts||[]){
    const px=pt.x||0,pz=pt.z||0;
    begin(pt.id,pt.name||pt.id,pt.desc||'',px,8,pz,true);
    silk(px,pz+11,pt.id,2.2);
    if(pt.kind==='terminal'){
     shadow(px,pz,12,16,8);
     round(px,5.5,pz,10,10.5,14,1.1,'#1e6a4b',.42,.15);
     for(const dz of [-3.5,3.5]){cylinder(px,10.8,pz+dz,2.1,.8,metal,'Y',2.1,16,1);pin(px+4,pz+dz,1.4);}
    }else if(pt.kind==='resistor'){
     shadow(px,pz,14,6,5);pin(px-7,pz);pin(px+7,pz);
     lead([[px-7,.5,pz],[px-7,4.2,pz],[px-4.5,4.2,pz]]);lead([[px+7,.5,pz],[px+7,4.2,pz],[px+4.5,4.2,pz]]);
     cylinder(px,4.2,pz,2.1,9,'#d4a973','X',2.1,18,0);
     for(const [dx,col] of [[-2.4,'#8f2d1c'],[-.6,'#222'],[1.2,'#c97b18'],[3,'#d9ad48']])cylinder(px+dx,4.2,pz,2.15,.8,col,'X',2.15,18,0);
    }else if(pt.kind==='capacitor'){
     shadow(px,pz,9,9,9);pin(px-3,pz);pin(px+3,pz);
     cylinder(px,6.5,pz,4.2,12,'#1e3654','Y',4.2,24,0);
     cylinder(px,12.6,pz,3.9,.3,metal,'Y',3.9,24,1);
    }else if(pt.kind==='inductor'){
     shadow(px,pz,18,10,8);pin(px-9,pz);pin(px+9,pz);
     cylinder(px,5.5,pz,2.8,14,'#2b3440','X',2.8,20,0);
     for(let k=-5.5;k<=5.5;k+=1.55)cylinder(px+k,5.5,pz,4.1,1.1,'#c46b2c','X',4.1,20,1);
    }else if(pt.kind==='diode'){
     shadow(px,pz,12,6,4);pin(px-6,pz);pin(px+6,pz);
     const dMat=new T.MeshStandardMaterial({color:pt.color||'#1d2733',roughness:.38,metalness:.25});
     mesh(new T.BoxGeometry(8.5,4.2,5),dMat,px,2.8,pz);
     box(px+2.8,2.9,pz,1.2,4.3,5.1,'#cfd8e3',.3,.4);
     if(pt.drive){const key=pt.drive;drivers.push(st=>{const on=!!st[key];dMat.opacity=on?1:.35;dMat.transparent=!on;dMat.emissive=new T.Color(st.clamping||st.spike?'#ff7b3b':'#000000');dMat.emissiveIntensity=st.clamping||st.spike?.65:0;});}
    }else if(pt.kind==='mosfet'){
     shadow(px,pz,11,8,10);
     for(const dx of [-3,0,3])pin(px+dx,pz+4,1.2);
     round(px,6,pz,9.5,10,4.5,.6,'#19232f',.4,.2);
     box(px,12.5,pz-1.4,9.5,4,1.4,metal,.28,.75);
     const mMat=new T.MeshStandardMaterial({color:'#1f3246',roughness:.35,metalness:.2});
     mesh(new T.BoxGeometry(8,2,.6),mMat,px,6.5,pz+2.2);
     drivers.push(st=>{mMat.emissive=new T.Color(st.spike?'#ff5233':st.on?'#24e0b8':'#000000');mMat.emissiveIntensity=st.spike?.9:st.on?.55:0;});
    }else if(pt.kind==='opto'){
     shadow(px,pz,12,10,6);
     for(const sx of [-4,4])for(const sz of [-3,3])pin(px+sx,pz+sz,1.1);
     round(px,3.6,pz,9,5,9,.5,'#f0f3f7',.38,.1);
     const oMat=new T.MeshStandardMaterial({color:'#234866',roughness:.35,metalness:.1});
     mesh(new T.CylinderGeometry(1.1,1.1,.4,16),oMat,px,6.2,pz);
     drivers.push(st=>{oMat.emissive=new T.Color(st.on?'#38f2cc':'#000000');oMat.emissiveIntensity=st.on?.8:0;});
    }else if(pt.kind==='led'){
     shadow(px,pz,6,6,6);pin(px-2,pz,1);pin(px+2,pz,1);
     const lMat=new T.MeshStandardMaterial({color:'#2e7d6c',emissive:'#000000',emissiveIntensity:0,roughness:.22,metalness:.1});
     mesh(new T.CylinderGeometry(2.6,2.6,4.8,20),lMat,px,3.4,pz);
     mesh(new T.SphereGeometry(2.6,20,12),lMat,px,5.8,pz);
     drivers.push(st=>{const warn=!!st.spike||!!st.clamping;const lit=warn||!!st.on;lMat.color.set(warn?'#ff6b3d':'#3de8c4');lMat.emissive.set(warn?'#ff4518':'#22f0c0');lMat.emissiveIntensity=lit?.95:.08;});
    }
   }
  }else if(idx==='01'||idx==='02'){
   const up=idx==='01';
   if(up){
    wire(pos,[-54,-12],[-42,-12]);wire(sig,[-14,-12],[1,-12],[15,-12]);wire(mid,[43,-12],[51,-12],[54,-9],[54,5],[46,5]);
    wire(neg,[26,5],[26,19],[-54,19]);wire(neg,[4,7],[4,19]);wire(sig,[1,-12],[1,-4],[-4,1],[-4,7]);via(1,-12);
    resistor('R1',-28,-12,p.r,'上拉把 sense 接向电源；按钮松开后，它限制流入 C1 的电流。');
    resistor('R2',29,-12,100,'按钮闭合时与 R1 分压，并限制电容的瞬时放电电流。',true);
    capacitor('C1',0,7,p.c,'外加教学电容。它储存电荷，端电压不能在有限电流下瞬间跳变。原板 K1 没有这颗电容。');
    button(36,10);terminal(-54,-12,'3V3');terminal(-54,19,'GND');
   }else{
    wire(pos,[-54,-12],[-45,-12]);wire(mid,[-25,-12],[-14,-12]);wire(sig,[14,-12],[29,-12],[29,10],[16,10]);wire(sig,[29,-12],[40,-12]);
    wire(neg,[48,-12],[54,-12],[54,20],[-54,20]);wire(neg,[-12,10],[-12,20]);via(29,-12);
    button(-35,-7);resistor('R2',0,-12,100,'高侧按钮经 R2 限流，再给并联的 R1 与 C1 供电。',true);
    capacitor('C1',44,-12,p.c,'松开开关时，正极上的电荷会经下拉电阻回到负极。');
    resistor('R1',2,10,p.r,'下拉电阻位于 sense 与地之间；松开时仅剩它与 C1 构成回路。');terminal(-54,-12,'3V3');terminal(-54,20,'GND');
   }
  }else if(idx==='03'){
   wire(pos,[-55,-10],[-46,-10]);wire(sig,[-26,-10],[-6,-10]);wire(sig,[-15,-10],[-15,1],[-28,14],[-28,15]);
   wire(mid,[22,-10],[36,-10]);wire(neg,[44,-10],[52,-10],[52,20],[-54,20]);wire(neg,[0,15],[0,20]);via(-15,-10);
   terminal(-55,-10,'3V3');button(-36,-5,true);resistor('R1',8,-10,p.r,'与 C1 形成低通，短促的弹跳不一定能变成完整电平。');resistor('R2',-14,15,1000,'触点打开时，下拉电阻为滤波网络提供泄放路径。',true);capacitor('C1',40,-10,p.c,'电荷积累可压低毛刺，但会让有效边沿跟着变慢。');terminal(-54,20,'GND');
  }else if(idx==='04'){
   const dualBranches=p.sink===undefined;
   const rVal=Number.isFinite(p.r)?p.r:510;
   if(dualBranches){
    // Canonical 04.asc simulates both sink (R7+D1) and source (Rsource+D2) branches simultaneously.
    wire(pos,[-54,-14],[-42,-14]);wire(sig,[-14,-14],[-2,-14]);wire(mid,[6,-14],[22,-14],[29,0]);
    wire(neg,[-54,14],[-42,14]);wire(sig,[-14,14],[-2,14]);wire(mid,[6,14],[22,14],[29,0]);
    wire(pos,[45,-12],[54,-12]);wire(neg,[45,12],[54,12]);
    terminal(-54,-14,'3V3');terminal(-54,14,'GND');terminal(54,-12,'3V3');terminal(54,12,'GND');
    resistor('R7',-28,-14,rVal,'灌电流支路限流电阻：PC13 拉低时导通。');
    led(2,-14,{pid:'Bsink',name:'灌电 LED',field:'sinkOn',silk:'A  SINK  K',color:'#ce3833',emissive:'#ff3504',lightHex:0xff4519});
    resistor('Rsource',-28,14,rVal,'拉电流支路限流电阻：PC13 拉高时导通。');
    led(2,14,{pid:'Bsource',name:'拉电 LED',field:'sourceOn',silk:'K  SRC  A',color:'#22a88a',emissive:'#26f0be',lightHex:0x22f0c0});
   }else{
    wire(p.sink?pos:neg,[-54,-7],[-42,-7]);wire(sig,[-14,-7],[0,-7]);wire(mid,[8,-7],[16,-7],[23,0],[29,0]);
    wire(pos,[45,-12],[54,-12]);wire(neg,[45,12],[54,12]);
    terminal(-54,-7,p.sink?'3V3':'GND');terminal(54,-12,'3V3');terminal(54,12,'GND');
    resistor('R7',-28,-7,rVal,'串联限流；灯亮时电阻承担 VDD 与 LED 正向压降之差。');led(4,-7);
   }
   begin('U1','推挽级','转换触片等效上管和下管。上管接 3.3 V，下管接地，公共点连接输出端。',36,10,0);
   shadow(36,0,24,32);round(36,2.5,0,24,4,32,2.4,'#233248');
   for(const [x,z] of [[29,0],[45,12],[45,-12]])cylinder(x,5.5,z,2.56,2.4,gold,'Y',2.56,20,1);
   const arm=group(part);arm.position.set(29,7.4,0);const bar=box(10,0,0,22,1.54,3.4,metal,.21,.8);arm.add(bar);
   drivers.push(s=>{arm.rotation.y=s.high?.6435:-.6435});silk(36,20,'PC13',2.9);
  }else if(idx==='05'){
   if(p.pull){wire(pos,[-54,-14],[-44,-14]);wire(sig,[-16,-14],[-4,-14]);resistor('R1',-30,-14,p.r,'把总线拉向电源。移除它之后，全部释放不再意味着高电平。')}
   else{silk(-30,-16,'OPEN / NO Rp',3);for(const x of [-44,-16])via(x,-14)}
   terminal(-54,-14,'3V3');wire(sig,[-4,-14],[42,-14]);wire(sig,[-4,-14],[-4,-1]);wire(sig,[29,-14],[29,-1]);
   wire(neg,[50,-14],[54,-14],[54,20],[-54,20]);for(const x of [1,34])wire(neg,[x,-1],[x,20]);terminal(-54,20,'GND');
   capacitor('C1',46,-14,p.c,'总线布线与输入端的合并寄生电容，决定释放后的上升时间。',false);
   to92('Q1',-4,-1,true);to92('Q2',29,-1,true,true);silk(-29,6,'OPEN DRAIN',3.2);
  }else if(idx==='06'){
   wire(pos,[-30,0],[-12,0]);wire(sig,[16,0],[33,0],[33,-16],[52,-16]);wire(neg,[41,0],[41,18],[-36,18],[-36,9]);
   terminal(52,-16,'OUT');source(-38,0);resistor('R1',2,0,p.r,'串联电阻限制对电容充放电的速率，控制截止频率。');capacitor('C1',37,0,p.c,'并联到地的电容对快速变化阻抗较低，输出取电容两端。');silk(1,-16,'LOW PASS   /   RC',3.5);
  }else if(idx==='07'||idx==='08'){
   const mos=idx==='08';wire(pos,[-54,-15],[-32,-15]);wire(pos,[-4,-15],[27,-15],[27,0]);wire(sig,[-54,7],[-40,7]);wire(sig,[-12,7],[15,7],[22,0]);wire(neg,[32,0],[32,19],[54,19]);
   terminal(-54,-15,'3V3');terminal(-54,7,'VIN');terminal(54,19,'GND');
   resistor(mos?'RL':'RC',-18,-15,mos?1000:p.rc,mos?'漏极负载将沟道导通引起的电流变化转换成电压变化。':'从 3.3 V 到集电极的负载电阻，限制最大集电极电流。');
   resistor(mos?'RG':'RB',-26,7,mos?p.r:p.rb,mos?'栅极限流电阻与等效电容相乘，决定门极过渡速度。':'控制基极电流。基极电流经发射极回到信号源的参考地。');
   to92('Q1',27,0,mos);
   if(mos){
    wire(sig,[-1,7],[-1,11]);wire(neg,[7,11],[7,19],[32,19]);capacitor('CG',3,11,p.c,'栅氧化层隔开两侧导体，形成门极电容。实体电容只代表等效项。',false);
   }
   silk(10,-6,mos?'GATE':'BASE',2.4);silk(44,6,mos?'N-MOS':'NPN',3.1);
  }else if(idx==='09'){
   wire(sig,[-55,-10],[-47,-10]);wire(mid,[-19,-10],[-11,-10]);wire(neg,[-11,10],[-55,10]);
   wire(pos,[55,-10],[47,-10]);wire(sig,[19,-10],[11,-10]);wire(neg,[11,10],[55,10]);
   terminal(-55,-10,'IN A');terminal(-55,10,'0V A');terminal(55,-10,'VDD B');terminal(55,10,'0V B');
   resistor('R1',-33,-10,p.r,'限制输入侧红外发光二极管的电流。');resistor('RL',33,-10,p.rl,'接收侧上拉负载，决定所需下拉电流。');
   begin('U1','光耦剖视','红外 LED 以光传递信号，输出光敏管接收光子。透明间隙只是剖视示意，两边没有导电桥。',0,12,0);
   shadow(0,0,26,24);
   for(const z of [-10,10])for(const side of [-1,1]){pin(11*side,z);cylinder(11*side,3.1,z,.72,6.1,metal)}
   round(0,5.3,0,25,4.2,23,1.3,'#dce4e6');round(0,7.7,0,23,.7,20,1.25,dark);
   for(const z of [-10,10])box(0,10,z,24,5.8,1.4,'#e6ebed');
   const emitter=sphere(-6,9.2,0,3.4,new T.MeshStandardMaterial({color:'#bb3d30',emissive:'#ff6620'}));
   const sensor=box(7,10,0,3.3,5.5,9,new T.MeshStandardMaterial({color:'#284872',emissive:'#67efcd'}));
   const photons=[-2,0,2].map(a=>sphere(a,10,0,.8,'#ffd25c'));
   drivers.push(s=>{emitter.material.emissiveIntensity=s.on?1.4:0;sensor.material.emissiveIntensity=s.receives?.84:0;photons.forEach((a,i)=>{a.visible=s.on;a.position.x=-2.9+((s.t*1e5+i*.3333)%1)*7.8})});
   silk(0,18,'A   | |   B',2.9);silk(-32,17,'ISOLATED',2.3);silk(32,17,'RECEIVER',2.3);
  }else if(idx==='10'){
   wire(sig,[-34,0],[-15,0],[-15,-13],[1,-13]);wire(sig,[-15,0],[-15,13],[1,13]);
   wire(mid,[30,-13],[52,-13]);wire(mid,[30,13],[52,13]);source(-42,0,'IN');
   ic('U1',16,-13,'CMP','单门限比较器：输入在 1.65 V 周围来回跨越时会连续翻转。',4,18,16);
   ic('U2',16,13,'SCHMITT','施密特级：触发后改变下一次判定门限，中间区域保持先前状态。',4,18,16);
   for(const z of [-13,13]){
    terminal(52,z,z<0?'CMP':'HYS');const lamp=sphere(41,1.5,z,2.8,new T.MeshStandardMaterial({color:'#24443b',emissive:z<0?'#fdb94f':'#39efc2'}),1,.58,1);
    drivers.push(s=>lamp.material.emissiveIntensity=(z<0?s.x:s.v)>1?1.35:.01);
   }
  }else if(idx==='11'){
   const lVal=Number.isFinite(p.l)?p.l:0.01,cVal=Number.isFinite(p.c)?p.c:1e-7,zVal=Number.isFinite(p.damping)?p.damping:0.08;
   const rVal=Number.isFinite(p.r)?p.r:2*zVal*Math.sqrt(lVal/cVal);
   wire(sig,[-48,-10],[-43,-10]);wire(pos,[-15,-10],[4,-10]);wire(mid,[28,-10],[42,-10],[42,9]);wire(neg,[50,9],[50,19],[-48,19],[-48,-10]);
   resistor('R1',-29,-10,rVal,'代表串联电阻和线圈损耗。总阻值由所选阻尼比和 L、C 决定，色环仅近似。');
   capacitor('C1',46,9,cVal,'电容在开始时储存全部电场能量，电压过零时电场能为零。');
   begin('L1',si(lVal,'H'),'电感对抗电流的变化。绕组中流过电流时储存磁场能量。本例忽略磁芯饱和。',16,14,-10);
   shadow(16,-10,32,19,12);
   cylinder(16,10,-10,6,25,'#2c3947','X',6,26,1);
   const turns=[];for(let i=0;i<=138;i++){const phi=TAU*i/12;turns.push([4+24*i/138,10+7*Math.cos(phi),-10+7*Math.sin(phi)])}
   lead(turns,.83,'#c97b36');for(const [x,y,z] of [turns[0],turns[turns.length-1]]){pin(x,-10);lead([[x,y,z],[x,3,-10],[x,1,-10]],.7,'#de8e47')}
   silk(15,2,'L1',2.9);
   for(let i=0;i<3;i++){
    const ring=mesh(new T.TorusGeometry(10+i*1.5,.23,5,36),new T.MeshBasicMaterial({color:'#78efff',transparent:true}),16,10,-10);ring.rotation.y=Math.PI/2;ring.position.x+=9*(i-1);
    drivers.push(s=>{const eL=s.energy?s.energy[1]:0;ring.material.opacity=Math.sqrt(Math.max(0,Math.min(1,eL)))*.95;ring.visible=ring.material.opacity>.045});
   }
   silk(-15,13,'R   /   L   /   C',3.5);
  }else if(idx==='12'){
   // Canonical 12.asc is an 8 MHz quartz crystal motional AC sweep with 22 pF load capacitors.
   const fVal=Number.isFinite(p.f)?p.f:8e6;
   const c1Val=Number.isFinite(p.c1)?p.c1:22e-12;
   const c2Val=Number.isFinite(p.c2)?p.c2:22e-12;
   const hasLegacyClock=Number.isFinite(p.f);
   wire(sig,[-44,-6],[-44,-16],[16,-16],[16,-9]);wire(sig,[-12,-6],[-12,3],[16,3]);wire(mid,[-44,-6],[-44,11]);wire(mid,[-12,3],[-12,11]);wire(neg,[-36,11],[-36,21],[-4,21],[-4,11]);
   capacitor('C10',-40,11,c1Val,'晶体输入端负载电容（12.asc 基准 22 pF）。',false);
   capacitor('C11',-8,11,c2Val,'晶体另一端负载电容（12.asc 基准 22 pF）。',false);
   const high=fVal>=1e6;
   begin(high?'Y1':'Y2',freqStr(fVal),'8 MHz 石英晶体运动支路模型（Rm=40 Ω, Lm=19.79 mH, Cm=20 fF）。',-28,14,-8);
   shadow(-28,-8,37,18,9);round(-28,3,-8,35,4,16,7,metal,.27,.67);round(-28,5,-8,31,1.8,13,6,'#213044');
   for(const x of [-41,-15])box(x,7.6,-8,2,6,5,gold);
   const disc=cylinder(-28,9,-8,6.7,1.1,'#b8dcf1');disc.scale.x=1.65;
   const elec=cylinder(-28,9.78,-8,3.8,.43,gold);elec.scale.x=1.84;
   drivers.push(s=>{const d=Number.isFinite(s.deflect)?s.deflect:0;disc.rotation.z=elec.rotation.z=.09*d;disc.position.y=9+1.45*d;elec.position.y=disc.position.y+.8});
   ic('Vtest',32,0,hasLegacyClock?(high?'MCU / HSE':'MCU / LSE'):'AC SWEEP',hasLegacyClock?'时钟配置决定参考时钟如何到达内核与外设。':'单端口交流扫频激励源（7.99–8.01 MHz），不模拟起振或 PLL。',9,24,29);
   silk(34,21,hasLegacyClock?(high?'PLL   /   DIV':'RTC   /   32768'):'8 MHz  AC',2.8);
  }
  faceMat.map.needsUpdate=true;
 }


 function dispose(){
  if(!world)return;
  scene.remove(world);
  const mats=new Set(),geos=new Set();
  world.traverse(o=>{if(o.material)mats.add(o.material);if(o.geometry)geos.add(o.geometry)});
  geos.forEach(g=>g.dispose());mats.forEach(m=>{if(m.map)m.map.dispose();m.dispose()});
  materials.clear();
 }
 function load(idx,p,opt={}){
  dispose();tags.replaceChildren();items={};drivers=[];world=group(scene);id=idx;params=p;
  selected='';showTags=opt.labels!==false;view={...baseView(),...opt.camera};
  machine(id,p);updateSig='';dirty=true;lastState=null;
 }
 function focus(pid){
  selected=pid;dirty=true;
  for(const rec of Object.values(items)){
   const active=rec.pid===pid;rec.el?.setAttribute('aria-pressed',active);
   rec.part.traverse(o=>{
    const m=o.material;
    if(!m?.emissive||m.emissive.getHex()!==0&&!m.userData.accent)return;
    m.userData.accent=true;m.emissive.set(active?0x08655b:0);m.emissiveIntensity=active?.78:0;
   });
  }
  render();
 }
 function project(p){
  const a=p.clone().project(camera);return [(a.x+1)*sizes.w/2,(1-a.y)*sizes.h/2,a.z];
 }
 function labelScene(){
  tags.hidden=!showTags;if(!showTags)return;
  const W=sizes.w,H=sizes.h;
  const pts=Object.values(items).filter(o=>o.el).map(o=>({...o,pos:project(o.anchor)})).sort((a,b)=>a.pos[0]-b.pos[0]);
  const n=pts.length,small=W<435;
  let lines='',interval=(W-12)/n;
  for(let i=0;i<n;i++){
   const {el,pid,pos:[x,y],name}=pts[i],tx=6+(i+.5)*interval;
   const ty=n>3&&(i%2===1)?H-16:15,active=selected===pid,hidden=x<0||x>W||y<0||y>H;
   el.hidden=hidden;if(hidden)continue;
   const txt=small&&interval<99?pid:pid+'  '+name;
   if(el.textContent!==txt)el.textContent=txt;
   el.style.left=tx+'px';el.style.top=ty+'px';el.style.maxWidth=(interval-4)+'px';
   const c=active?'#84ffdd':'#bde7f8';
   lines+='<path d="M'+tx+' '+(ty>H/2?ty-10:ty+10)+' L'+x+' '+y+'" stroke="'+c+'" stroke-width="1" opacity=".6"/><circle cx="'+x+'" cy="'+y+'" r="2.25" fill="'+c+'"/>';
  }
  let overlay=tags.querySelector('svg');
  if(!overlay){overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');tags.prepend(overlay)}
  overlay.innerHTML=lines;
 }
 // 同一几何的 Canvas 降级，以便禁用 WebGL 的离线终端仍然能旋转、点选。
 function cpuRender(){
  const W=sizes.w,H=sizes.h,ctx=canvas.getContext('2d');
  canvas.width=W*1.5;canvas.height=H*1.5;ctx.setTransform(1.5,0,0,1.5,0,0);
  const paintPlane=(map,x,y,z,w,d)=>{
   const A=project(vec(x-w/2,y,z-d/2)),B=project(vec(x+w/2,y,z-d/2)),C=project(vec(x-w/2,y,z+d/2));
   ctx.save();ctx.transform((B[0]-A[0])/map.width,(B[1]-A[1])/map.width,(C[0]-A[0])/map.height,(C[1]-A[1])/map.height,A[0],A[1]);ctx.drawImage(map,0,0);ctx.restore();
  };
  ctx.save();ctx.globalAlpha=.35;paintPlane(art.canvas,1,-3,1,132,74);ctx.restore();
  paintPlane(art.canvas,0,0,0,132,74);
  const records=[];
  const key=vec(-.5,.8,.4).normalize(),eye=camera.position.clone().normalize();
  world.traverseVisible(o=>{
   if(!o.isMesh||o.parent===base&&o.position.y<=0)return;
   const geometry=o.geometry,mat=o.material;
   if(mat.map){if(mat!==faceMat&&o.position.y>0)records.push([project(o.position)[2]-.0001,()=>paintPlane(mat.map.image,o.position.x,o.position.y,o.position.z,geometry.parameters.width,geometry.parameters.height)]);return}
   const m=geometry.attributes.position,idx=geometry.index?.array,screen=[],wp=[];
   for(let i=0;i<m.count;i++){
    const v=new T.Vector3().fromBufferAttribute(m,i).applyMatrix4(o.matrixWorld);wp.push(v);screen.push(project(v));
   }
   for(let i=0;i<(idx?idx.length:m.count);i+=3){
    const a=idx?idx[i]:i,b=idx?idx[i+1]:i+1,c=idx?idx[i+2]:i+2;
    const n=new T.Vector3().subVectors(wp[b],wp[a]).cross(new T.Vector3().subVectors(wp[c],wp[a])).normalize();
    if(n.dot(eye)<0)continue;
    const col=mat.color.clone().multiplyScalar(.41+.84*Math.max(0,n.dot(key)));
    if(mat.emissive)col.addScaledVector?col.addScaledVector(mat.emissive,mat.emissiveIntensity):col.add(mat.emissive.clone().multiplyScalar(mat.emissiveIntensity));
    const A=screen[a],B=screen[b],C=screen[c],style=col.getStyle();
    records.push([(A[2]+B[2]+C[2])/3,()=>{ctx.beginPath();ctx.moveTo(A[0],A[1]);ctx.lineTo(B[0],B[1]);ctx.lineTo(C[0],C[1]);ctx.closePath();ctx.fillStyle=ctx.strokeStyle=style;ctx.fill();ctx.stroke()}]);
   }
  });
  ctx.lineWidth=.55;records.sort((a,b)=>b[0]-a[0]).forEach(x=>x[1]());
 }
 function render(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!world||!w||!h)return;
  if(w!==sizes.w||h!==sizes.h){
   sizes={w,h};
   if(renderer){renderer.setPixelRatio(Math.min(2,Math.max(1.3,devicePixelRatio||1)));renderer.setSize(w,h,false)}
   dirty=true;
  }
  if(!dirty)return;
  const {yaw,pitch,zoom,px,py}=view,co=Math.cos(yaw),si=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const scale=Math.min(w/156,h/100)*zoom;
  camera.left=(-w*.5-px*w)/scale;camera.right=(w*.5-px*w)/scale;camera.top=(h*.5+py*h)/scale;camera.bottom=(-h*.5+py*h)/scale;
  camera.position.set(si*cp*300,5+sp*300,co*cp*300);camera.up.set(0,1,0);camera.lookAt(0,5,0);camera.updateProjectionMatrix();camera.updateMatrixWorld();
  world.updateMatrixWorld(true);
  if(renderer)renderer.render(scene,camera);else cpuRender();
  labelScene();dirty=false;
 }
 function draw(s){
  lastState=s;
  const sig=[s.on,s.a,s.b,s.high,s.sinkOn,s.sourceOn,s.receives,s.flyback,s.tvs,s.spike,s.clamping,s.x>1,s.deflect!=null?Math.round(s.deflect*30):'',s.energy?Math.round(s.energy[1]*30):'',id==='09'&&s.on?Math.round(s.t*1e6):''].join('|');
  if(sig!==updateSig){drivers.forEach(fn=>fn(s));if(drivers.length)dirty=true;updateSig=sig}
  render();
 }
 function update(options){
  Object.assign(view,options);view.zoom=clamp(view.zoom,.52,4.8);view.pitch=clamp(view.pitch,.12,Math.PI/2-.005);
  view.px=clamp(view.px,-.8,.8);view.py=clamp(view.py,-.8,.8);
  dirty=true;render();onView({...view},showTags);
 }
 const points=new Map();let anchor,down;
 function pointer(){const a=[...points.values()],f=a[0],g=a[1]||f;return {x:(f.x+g.x)/2,y:(f.y+g.y)/2,span:Math.hypot(f.x-g.x,f.y-g.y)}}
 canvas.oncontextmenu=e=>e.preventDefault();
 canvas.dataset.exportCanvas="1";
 canvas.onpointerdown=e=>{e.stopPropagation();
  canvas.setPointerCapture(e.pointerId);points.set(e.pointerId,{x:e.clientX,y:e.clientY});anchor=pointer();
  down={...anchor,pan:e.button!==0||e.shiftKey||points.size>1,moved:false};
 };
 canvas.onpointermove=e=>{if(points.has(e.pointerId))e.stopPropagation();
  if(!points.has(e.pointerId))return;
  points.set(e.pointerId,{x:e.clientX,y:e.clientY});const next=pointer(),dx=next.x-anchor.x,dy=next.y-anchor.y;
  if(Math.hypot(next.x-down.x,next.y-down.y)>3)down.moved=true;
  if(down.pan||points.size>1)update({px:view.px+dx/sizes.w,py:view.py+dy/sizes.h,zoom:view.zoom*(anchor.span&&next.span?next.span/anchor.span:1)});
  else if(down.moved)update({yaw:view.yaw-dx*.009,pitch:view.pitch+dy*.008});
  anchor=next;
 };
 canvas.onpointerup=e=>{if(points.has(e.pointerId))e.stopPropagation();
  if(!points.has(e.pointerId))return;
  if(!down.moved&&!down.pan){
   const rect=canvas.getBoundingClientRect(),ray=new T.Raycaster();
   ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2),camera);
   let picked='';
   for(const hit of ray.intersectObjects(world.children,true)){
    let q=hit.object;
    while(q&&!q.userData.pid)q=q.parent;
    if(q){picked=q.userData.pid;break}
   }
   onPick(picked);
  }
  points.delete(e.pointerId);if(points.size)anchor=pointer();
 };
 canvas.onlostpointercapture=canvas.onpointercancel=e=>{points.delete(e.pointerId);if(points.size)anchor=pointer()};
 canvas.onwheel=e=>{if(!canvas.dataset.engaged)return;e.preventDefault();e.stopPropagation();update({zoom:view.zoom*Math.exp(-clamp(e.deltaY,-110,110)*.0017)})};
 canvas.onkeydown=e=>{
  const a={ArrowLeft:{yaw:view.yaw+.12},ArrowRight:{yaw:view.yaw-.12},ArrowUp:{pitch:view.pitch+.12},ArrowDown:{pitch:view.pitch-.12},'+':{zoom:view.zoom*1.15},'-':{zoom:view.zoom/1.15},Home:baseView()};
  if(a[e.key]){e.preventDefault();update(a[e.key])}
 };
 const ro=new ResizeObserver(()=>{dirty=true;render()});ro.observe(canvas);
 return {load,draw,focus,render,hasGL:!!renderer,
  info:pid=>items[pid],names:()=>Object.keys(items),
  camera(name){if(name==='in'||name==='out')update({zoom:view.zoom*(name==='in'?1.22:1/1.22)});else update({...baseView(),...(name==='top'?{yaw:0,pitch:1.56}:name==='front'?{yaw:0,pitch:.27}:name==='side'?{yaw:1.1,pitch:.65}:{})})},
  labels(show){showTags=show;dirty=true;render();onView({...view},showTags)},
  setEngaged(on){if(on)canvas.dataset.engaged="1";else delete canvas.dataset.engaged;},
  dispose(){
   try{ro.disconnect();}catch{}
   try{if(world){world.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){const ms=Array.isArray(o.material)?o.material:[o.material];ms.forEach(m=>{if(m.map)m.map.dispose();m.dispose();});}});scene.remove(world);}}catch{}
   materials.clear();
   try{renderer?.dispose();}catch{}
   canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onwheel=canvas.onkeydown=canvas.oncontextmenu=null;
  }
 };
}


export {createBench};
