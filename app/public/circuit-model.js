import {CIRCUIT_LIST,circuitMeta,declarativeSpec} from './circuit-catalog-data.js';
/* 电路内核。SI 制；所有视图读同一个 sample(t)。null 表示没有确定值。 */
const VCC=3.3, TAU=2*Math.PI;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const fmt=(x,d=3)=>x==null?'不确定':String(+x.toFixed(d));
const volts=x=>x==null?'悬空':fmt(x)+' V';
function si(x,u='',d=3){
 if(x==null||!Number.isFinite(x))return '—';
 const [k,l]=[[1e9,'G'],[1e6,'M'],[1e3,'k'],[1,''],[1e-3,'m'],[1e-6,'μ'],[1e-9,'n'],[1e-12,'p']].find(([k])=>Math.abs(x)>=k*(1-1e-10)||x===0&&k===1)||[1e-15,'f'];
 return fmt(x/k,d)+' '+l+u;
}
const timeStr=x=>si(x,'s'),freqStr=x=>si(x,'Hz'),resStr=x=>si(x,'Ω'),capStr=x=>si(x,'F');
const option=(key,title,values,label=x=>x,init=values[0])=>({key,title,values:values.map(x=>[x,label(x)]),init});
const toggle=(key,title,no,yes,init=0)=>({key,title,init,values:[[0,no],[1,yes]],switch:true});
const R=(key='r',title='R1',vals=[1000,4700,10000,22000,47000,100000],def=10000)=>option(key,title,vals,resStr,def);
const C=(key='c',title='C1',vals=[1e-9,10e-9,47e-9,100e-9,220e-9,1e-6],def=100e-9)=>option(key,title,vals,capStr,def);
const k1=toggle('press','K1','松开','按下');
const settings={
 '01':[k1,R(),C()],
 '02':[k1,R(),C()],
 '03':[option('bounce','回弹时长',[.0005,.002,.004,.008],timeStr,.004),R(),C()],
 '04':[toggle('high','PC13','输出低','输出高'),option('sink','接灯方式',[1,0],v=>v?'灌电流':'拉电流'),R('r','R7',[330,510,1000,2200],510)],
 '05':[toggle('a','Q1','释放','拉低'),toggle('b','Q2','释放','拉低'),toggle('pull','R1','断开上拉','接入上拉',1),R(),C('c','总线电容',[50e-12,100e-12,400e-12,1e-9],100e-12)],
 '06':[option('wave','激励',['square','pulse','sine'],v=>({square:'方波',pulse:'窄脉冲',sine:'正弦波'})[v]),option('f','频率',[10,50,100,200,500,1000,5000,10000],freqStr,200),R(),C()],
 '07':[option('vin','驱动上限',[0,.5,.8,1,1.5,2,2.5,3.3],volts,3.3),R('rb','RB',[10000,22000,47000,100000,220000,470000],47000),R('rc','RC',[470,1000,2200,4700],1000),option('beta','β',[30,50,100,150,200],String,100)],
 '08':[R('r','RG',[100,470,1000,4700,10000],1000),C('c','等效 CG',[100e-12,470e-12,1e-9,4.7e-9,10e-9],1e-9),option('vg','驱动',[1,1.8,2.5,3.3,5],volts,3.3)],
 '09':[R('r','R1',[330,470,1000,2200,4700],1000),option('ctr','CTR',[.1,.2,.5,1,2],x=>fmt(x*100)+'%',.5),R('rl','RL',[1000,2200,4700,10000],4700),option('delay','传播延迟',[1e-6,5e-6,10e-6,20e-6,40e-6],timeStr,10e-6)],
 '10':[option('noise','噪声峰值',[0,.08,.18,.3,.5],volts,.18),option('lo','下门限',[.6,1,1.2,1.4,1.6],volts,1.2),option('hi','上门限',[1.7,1.9,2.1,2.3,2.7],volts,2.1)],
 '11':[option('damping','阻尼',[.08,1,2.5],x=>x===1?'临界阻尼':x<1?'欠阻尼':'过阻尼'),option('l','电感 L1',[1e-3,10e-3,.1],x=>si(x,'H'),.01),C('c','电容 C1',[10e-9,100e-9,1e-6],100e-9)],
 '12':[option('f','晶体',[8e6,32768],freqStr),C('c1','C1',[10e-12,12e-12,15e-12,18e-12,22e-12,27e-12],18e-12),C('c2','C2',[10e-12,12e-12,15e-12,18e-12,22e-12,27e-12],18e-12),option('mult','PLL 倍频',[1,2,4,8,16,20],x=>'×'+x,8),option('div','总分频',[1,2,4,8,16],x=>'÷'+x,2)]
};
function normalize(id,p){
 if(id==='11')p.r=2*p.damping*Math.sqrt(p.l/p.c);
 if(id==="12"&&p.f===32768){p.mult=1;p.div=32768;}
 return p;
}
function defaults(id,saved={}){
 const p={};
 for(const a of settings[id]){
  const v=saved?.[a.key];p[a.key]=a.values.some(o=>o[0]===v)?v:a.init;
 }
 return normalize(id,p);
}
function makeModel(id,p){
 normalize(id,p);
 const {r,c}=p,V=VCC,rc=r*c,ex=Math.exp,ln=Math.log,time=timeStr;
 const out=(duration,channels,fn,values,formula,initial,limit,predict,opts={})=>({
  duration,channels,sample(t){t=clamp(t,0,duration);return Object.assign({t},fn(t))},
  values,formula,initial,limit,predict,mode:'解析模型',...opts
 });
 const decay=(v0,v1,t,tau)=>v1+(v0-v1)*ex(-t/tau);
 if(id==='01'||id==='02'){
  const up=id==='01',hold=!!p.press;
  const pressed=V*(up?100:r)/(r+100),free=up?V:0,u0=hold?free:pressed,uf=hold?pressed:free;
  const tau=hold?rc*100/(r+100):rc, edge=ln(9)*tau;
  const duration=5.8*tau, pre=.08*duration;
  return out(duration,['sense','触点激励'],t=>{
   const on=t>=pre?hold:!hold,v=decay(u0,uf,Math.max(0,t-pre),tau);
   return {on,v,w:(up?!on:on)?V:0,i:(uf-v)*c/tau};
  },s=>[['K1',s.on?'闭合':'断开'],['τ',time(tau)],['10–90% 跨度',time(edge)],['电容电流',si(s.i,'A')]],
  ['C · du/dt = (U∞ − u) / R等效','u(t′) = U∞ + (U₀ − U∞) e^(−t′/τ)','τ = R等效 C · Δt₁₀₋₉₀ = τ ln 9'],
  '触点在 '+time(pre)+' 动作，此刻 t′ = 0。U₀ = '+volts(u0)+'，目标 U∞ = '+volts(uf)+'。'+(hold?'闭合，R等效 = R1 ∥ 100 Ω。':'松开，R等效 = R1。'),
  '假定动作前已稳态，探头不取电流，R2 = 100 Ω。百分比相对本次电压跨度；松开时用电源的 10% 和 90% 作阈值，若两点都跨过，时间差也为 τ ln 9。激励通道是理想逻辑参考，不是第二个测点。',
  up?'C1 不变，将 R1 从 10 kΩ 换成 47 kΩ。松开后的上升时间变为几倍？':'松开后哪条支路仍闭合？给 R1 换一个更大的阻值，下降沿会变快还是变慢？',
  {cursor:!hold?(up?[.33,2.97].map(v=>pre+tau*ln((V-u0)/(V-v))):[2.97,.33].map(v=>pre+tau*ln(u0/v))):[pre-tau*ln(.9),pre-tau*ln(.1)],measure:['边沿跨度','ms',edge*1e3],thresholds:[.33,2.97]});
 }
 if(id==='03'){
  const start=.001,b=p.bounce,duration=start+b+Math.max(.002,rc*5);
  const events=[0,.06,.15,.27,.43,.67,1].map(t=>start+t*b);
  function sample(t){
   let v=0,on=false,last=0;
   for(const when of events){
    if(t<when)break;
    v=decay(v,on?V:0,when-last,(r+(on?0:1000))*c);last=when;on=!on;
   }
   v=decay(v,on?V:0,t-last,(r+(on?0:1000))*c);
   return {v,w:on?V:0,x:t>=start?V:0,on,raw:on?V:v*1000/(r+1000),bouncing:t>=start&&t<start+b};
  }
  return out(duration,['滤波后','触点逻辑','理想按键'],sample,
   s=>[['实际触点',s.on?'闭合':'断开'],['raw 电压',volts(s.raw)],['充电 τ',time(rc)],['回弹',s.bouncing?'进行中':s.t<start?'待按下':'已结束']],
   ['uₖ₊₁ = U∞ + (uₖ − U∞) exp(−Δt / τ)','触点闭合：τ = R1 C1 · 断开：τ = (R1 + R2) C1'],
   't = 0，C1 无电荷；1 ms 后按下。按回弹时长的 0%、6%、15%、27%、43%、67%、100% 翻转，逐段继承电压。',
   '这是自定义的机械回弹序列，不是采集记录。R2 = 1 kΩ。断开时 raw 会因 C1 回放而略高于 0 V，CH2 仅标触点逻辑。RC 输出是模拟量，不等于去抖后的确定逻辑。','缩小 C1，观察多次闭合是否让滤波电压反复跨过 1.65 V。加大 C1 的代价是什么？',
   {mode:'分段解析 · 回弹示意',thresholds:[1.65],measure:['充电 τ','ms',rc*1000],cursor:[start,start+b]});
 }
 if(id==='04'){
  const current=(V-1.9)/r;
  return out(.004,['PC13','LED 压降'],t=>{
   const high=t<.001?!p.high:!!p.high,on=p.sink?!high:high;
   return {v:high?V:0,w:on?1.9:0,on,high,i:on?current:0};
  },s=>[['上管 / 下管',s.high?'通 / 断':'断 / 通'],['D1',s.on?'发光':'熄灭'],['电流',si(s.i,'A')],['R7 功耗',si(s.i*s.i*r,'W')]],
  ['I亮 = (VDD − VF) / R7 · Pᴿ = I² R7','灌电流：VDD → R7 → D1 → PC13 → GND','拉电流：VDD → PC13 → R7 → D1 → GND'],
  '电源 3.3 V，t = 1 ms 时 PC13 从相反状态切至设定值。两只理想开关互斥，不同时导通。','LED 以 1.9 V 恒压降近似。忽略输出内阻、漏电和开关延迟；实际电流需核对器件及端口限值。','先不改 PC13，反转接灯方式。为什么同一逻辑电平可以让灯从亮变灭？',
  {mode:'理想开关',measure:['导通电流','mA',current*1000]});
 }
 if(id==='05'){
  const locked=!!(p.a||p.b),τ=p.pull?rc*30/(r+30):30*c,d=locked?8*τ:6*rc,pre=.12*d;
  const low=p.pull?V*30/(r+30):0;
  return out(d,['BUS','Q1 栅控','Q2 栅控'],t=>{
   const a=t<pre?!locked:!!p.a,b=t<pre?false:!!p.b,on=a||b,k=Number(a)+Number(b);
   const rd=30/Math.max(1,k),ut=p.pull?V*rd/(r+rd):0;
   const v=on?(t<pre?low:decay(p.pull?V:0,ut,t-pre,c*(p.pull?r*rd/(r+rd):rd))):!p.pull?null:t<pre?V:decay(low,V,t-pre,rc);
   return {v,w:a?V:0,x:b?V:0,on,a,b};
  },s=>[['驱动',s.on?'下拉导通':'高阻态 Z'],['总线',s.v==null?'悬空 · 未知':s.on?'拉低':'上拉充电'],['释放 τ',p.pull?time(rc):'无确定值'],['上升时间',p.pull?time(ln(9)*rc):'—']],
  ['Z 表示不主动驱动，不是高电平','全释放：u = VDD − (VDD − U₀) e^(−t′/RpC)','拉低时：Rd = 30 Ω / 导通管数，τ = (Rd ∥ Rp) C'],
  '在 '+time(pre)+' 切到所选组合。若最终全释放，先由 Q1 拉低；若最终有管导通，则从释放开始。无上拉且开始释放时，假定电容残压为 0 V，仅用于随后导通的初值。',
  '只要有一只管导通，共享线就被拉低。无上拉且全释放时，漏电、寄生电荷未知，因此 BUS 曲线留空，不能判为 0 或 1。','依次拉低两路，再分别释放。断开上拉后，哪种组合不再能给出逻辑电平？',
  {measure:['释放上升时间','μs',p.pull?ln(9)*rc*1e6:null]});
 }
 if(id==='06'){
  const {f,wave}=p,T=1/f,fc=1/(TAU*rc),q=f/fc,gain=1/Math.hypot(1,q),phi=Math.atan(q),duty=wave==='pulse'?.1:.5;
  const a=ex(-T*duty/rc),b=ex(-T*(1-duty)/rc),A=V*(1-a)/(1-a*b),B=A*b;
  function sample(t){
   const h=t%T,ang=TAU*f*t;
   if(wave==='sine')return {w:V/2*(1+Math.sin(ang)),v:V/2*(1+gain*Math.sin(ang-phi)),on:Math.sin(ang)>0};
   const on=h<T*duty;
   return {w:on?V:0,v:on?decay(B,V,h,rc):decay(A,0,h-T*duty,rc),on};
  }
  return out(3*T,['电容输出','输入'],sample,s=>[['τ',time(rc)],['截止频率',freqStr(fc)],['正弦增益',fmt(20*Math.log10(gain),2)+' dB'],['相位',fmt(-phi*180/Math.PI,1)+'°']],
   ['RC · du/dt + u = uᵢₙ · H(jω) = 1 / (1 + jωRC)','fc = 1 / (2πRC) · |H| = 1 / √(1 + (f/fc)²)','全零起始复位阶跃：t阈 = −RC ln(1 − U阈 / VDD)'],
   '从周期稳态开始，u(0) = '+volts(sample(0).v)+'。正弦偏置和幅值各 1.65 V；方波占空比 50%，脉冲占空比 10%。分段指数解首尾电压相等。','理想电压源、输出空载。增益和相位仅指单频正弦。1.65 V 只是示意门限，零初值单次上电跨越它需 '+time(rc*ln(2))+'，不是 NRST 的规格。','把频率调到截止频率附近，输入正弦后幅值还剩多少？再换窄脉冲，查看峰值能否过线。',
   {thresholds:[1.65],measure:['截止频率','Hz',fc],chart:{title:'幅频响应 · 正弦稳态',x:'f / fc（对数）',y:'dB',xlab:['0.01','0.1','1','10','100'],ymin:-42,ymax:0,series:[x=>-10*Math.log10(1+10**(8*x-4))],point:[(Math.log10(q)+2)/4,20*Math.log10(gain)]}});
 }


 if(id==='07'){
  const {rb,rc:RL,beta,vin}=p,limit=(V-.2)/RL;
  const point=u=>{
   const ib=Math.max(0,(u-.7)/rb),i=Math.min(beta*ib,limit);
   return {w:u,v:V-i*RL,on:i>0,ib,i,region:ib===0?'截止':beta*ib>=limit?'饱和':'放大'};
  };
  const peak=point(vin);
  return out(.004,['集电极 VC','基极驱动'],t=>point(vin*Math.min(1,t/.002)),
   s=>[['工作区',s.region],['基极 IB',si(s.ib,'A')],['集电极 IC',si(s.i,'A')],['饱和上限',si(limit,'A')]],
   ['IB ≈ max(0, (VIN − 0.7) / RB)','IC ≈ min(β IB, (VCC − 0.2) / RC)','VC = VCC − IC RC · 发射极 E 接地'],
   '集电极供电 3.3 V。输入从 0 V 线性爬升，2 ms 时抵达设定上限并保持；初始 IB = IC = 0。','以 0.7 V 为导通压降、0.2 V 为饱和压降，β 取常数。曲线是带负载的静态传输特性，未计结电容、温度和储存时间。','基极电流加倍，集电极电流会一直加倍吗？对照负载上限，找出变化停止的那个驱动电压。',
   {mode:'分段线性模型',measure:['峰值 IC','mA',peak.i*1000],chart:{title:'带负载传输特性',x:'VIN / V',y:'IC / mA',xlab:['0','0.83','1.65','2.48','3.3'],ymin:0,ymax:limit*1100,series:[x=>point(x*V).i*1000],live:s=>[s.w/V,s.i*1000]}});
 }
 if(id==='08'){
  const {vg}=p,th=1.5,delay=vg<=th?null:-rc*ln(1-th/vg);
  return out(13*rc,['栅极 VG','漏极 VD','门极驱动'],t=>{
   const on=t>=rc&&t<7*rc,x=on?vg:0,v=t<rc?0:on?vg*(1-ex(-(t-rc)/rc)):vg*(1-ex(-6))*ex(-(t-7*rc)/rc);
   const conduct=Math.max(0,v-th)*.025,w=V/(1+1000*conduct);
   return {v,w,x,on:v>th,i:(x-v)/r,id:(V-w)/1000};
  },s=>[['沟道',s.on?'已形成':'截止'],['栅极电流',si(s.i,'A')],['开通延时',delay==null?'达不到':time(delay)],['漏极电流',si(s.id,'A')]],
  ['CG · dVG/dt = (V驱动 − VG) / RG','t开启 = −RG CG ln(1 − Vth/V驱动)，V驱动 > Vth','gDS = 0.025 max(VG − Vth, 0) S/V　·　VD = 3.3 / (1 + RL gDS)'],
  '源极 S 接地，VG(0) = 0。t = τ 加驱动，7τ 撤去；τ = RG CG，RL = 1 kΩ。等效阈值 Vth = 1.5 V。',
  '直流绝缘的栅极在切换时仍要充放电。此处以线性电导粗估漏极；不含米勒平台、寄生电容变化和体二极管。过阈值不等于充分导通。','让驱动降到 1 V，再增大 RG。即便等待更久，漏极能被拉低吗？',
  {thresholds:[th],mode:'RC 解析 · 电导近似',measure:['栅极 10–90%','μs',ln(9)*rc*1e6],cursor:[rc*(1-ln(.9)),rc*(1-ln(.1))]});
 }
 if(id==='09'){
  const {ctr,rl,delay}=p,led=(V-1.2)/r,ic=Math.min(ctr*led,(V-.2)/rl),lo=V-ic*rl;
  const pulse=t=>t>=20e-6&&t<100e-6;
  return out(180e-6,['隔离输出 B','输入 A'],t=>{
   const on=pulse(t),receives=pulse(t-delay);
   return {w:on?V:0,v:receives?lo:V,on,receives,i:on?led:0,ic:receives?ic:0};
  },s=>[['LED 电流',si(s.i,'A')],['接收 IC',si(s.ic,'A')],['输出下限',volts(lo)],['延迟',time(delay)]],
  ['IF = (VA − VF) / R1 · CTR = IC / IF（未饱和）','IC = min(CTR · IF(t − td), (VB − 0.2) / RL)','VOUT = VB − IC RL'],
  '两侧各自以本侧地为 0 V，电源均为 3.3 V。初始 LED 不发光，20–100 μs 输入为高。发光二极管 VF = 1.2 V。','用纯延迟 td 近似传播，用 0.2 V 近似饱和压降；不模拟温度、暗电流与拖尾。两轨均相对各自隔离地，不能据此把两个地夹相接。','降低 CTR 时，接收管还拉得动这只上拉电阻吗？观察发光和输出跳变之间的时间差。',
  {mode:'纯延迟 · 分段模型',measure:['输出低平台','V',lo],cursor:[20e-6,20e-6+delay]});
 }
 if(id==='10'){
  const {lo,hi,noise}=p,N=4096,T=.01;
  const u=z=>.45+2.4*(1-Math.abs(2*z-1))+noise*(.7*Math.sin(71*TAU*z)+.3*Math.sin(119*TAU*z));
  let y=false,prev=false,jumps=0,flips=0;const states=new Uint8Array(N+1);
  for(let i=0;i<=N;i++){
   const vin=u(i/N),b=vin>=V/2,old=y;
   if(vin>=hi)y=true;else if(vin<=lo)y=false;
   if(b!==prev)jumps++;if(old!==y)flips++;prev=b;states[i]=+y;
  }
  return out(T,['施密特','含噪输入','单门限'],t=>{
    const z=t/T,w=u(z),on=!!states[Math.floor(z*N)];
    return {w,v:on?V:0,x:w>=V/2?V:0,on};
   },s=>[['迟滞宽度',volts(hi-lo)],['当前判据',s.on?'≤ '+volts(lo):'≥ '+volts(hi)],['单阈翻转',jumps+' 次'],['双阈翻转',flips+' 次']],
   ['普通：y = 3.3 · 𝟙(u ≥ 1.65 V)','上升至 VH 置高，下降至 VL 置低，中间保留 yₖ₋₁','ΔVHYS = VH − VL · tₖ = k × 10 ms / 4096'],
   '从低输出开始。输入为 0.45–2.85 V 的三角波，叠加 7.1 和 11.9 kHz 两项确定噪声（权重 0.7 / 0.3）。以 4096 步更新记忆状态。','横轴是输入电压，回线两支分别对应上升、下降。翻转数按采样点统计，非硬件实测；忽略传播延迟、共模范围及失调。','把噪声增大，再收窄迟滞宽度。哪个输出先出现重复边沿？',
   {mode:'离散状态模拟',thresholds:[lo,hi],measure:['迟滞宽度','V',hi-lo],chart:{title:'迟滞回线 · 升 / 降',x:'输入 / V',y:'输出 / V',xlab:['0','0.83','1.65','2.48','3.3'],ymin:-.2,ymax:3.5,series:[x=>x*V>=hi?V:0,x=>x*V>lo?V:0],live:s=>[s.w/V,s.v]}});
 }
 if(id==='11'){
  const {l,damping:z}=p,w0=1/Math.sqrt(l*c),a=r/(2*l),wD=w0*Math.sqrt(Math.abs(1-z*z)),E0=.5*c*V*V;
  const duration=(z<1?7*TAU:z===1?9:29)/w0;
  function sample(t){
   let v,i;
   if(z<1){
    v=V*ex(-a*t)*(Math.cos(wD*t)+a/wD*Math.sin(wD*t));
    i=V*ex(-a*t)*Math.sin(wD*t)/(l*wD);
   }else if(z===1){
    v=V*ex(-a*t)*(1+a*t);i=V*t*ex(-a*t)/l;
   }else{
    const s1=-a+wD,s2=-a-wD;
    v=V*(s1*ex(s2*t)-s2*ex(s1*t))/(s1-s2);
    i=V*(ex(s1*t)-ex(s2*t))/(l*(s1-s2));
   }
   const ec=.5*c*v*v,el=.5*l*i*i,er=Math.max(0,E0-ec-el);
   return {v,w:v-r*i,i,on:i>0,ec,el,er,energy:[ec/E0,el/E0,er/E0]};
  }
  return out(duration,['电容电压','电感电压'],sample,s=>[['总电阻',resStr(r)],['固有频率',freqStr(w0/TAU)],['阻尼比 ζ',fmt(z)],['回路电流',si(s.i,'A')]],
    ['LC · u″ + RC · u′ + u = 0 · i = −C u′','ω₀ = 1/√(LC) · α = R/(2L) · ζ = α/ω₀','s₁,₂ = −α ± √(α² − ω₀²) · EC = Cu²/2 · EL = Li²/2','ER = E₀ − EC − EL = ∫ Ri² dt'],
    'C1 初压 3.3 V，i(0) = 0，初始能量 '+si(E0,'J')+'。无外部驱动；电容正端向电阻放电为电流正方向，CH2 沿该方向取电感压降。',
    '通过 R = 2ζ√(L/C) 选定阻尼。ζ < 1 为衰减振荡；ζ = 1 为重根；ζ > 1 为两个负实根。总电阻含等效损耗，不计磁芯饱和和寄生参数。','把时间线拖到第一次电容过零附近，能量都去了哪里？临界与过阻尼哪一个更快回到零附近？',
    {measure:['固有频率','Hz',w0/TAU],range:[-4,4],energy:true});
 }
 if(id==='12'){
  const {f,c1,c2,mult,div}=p,rtc=f===32768,clk=f*mult/div,cl=c1*c2/(c1+c2)+2e-12;
  return out(4/f,['晶体端示意','整形参考'],t=>{
   const q=Math.sin(TAU*f*t),on=q>=0;
   return {v:1.65+.7*q,w:on?V:0,on,deflect:q};
  },s=>[['等效负载',capStr(cl)],['晶体周期',time(1/f)],[rtc?'RTC 秒拍':'假设输出',freqStr(clk)],['应变方向',s.deflect>=0?'正向':'反向']],
  ['CL ≈ C1 C2 / (C1 + C2) + C杂散','石英等效：C₀ ∥ (Rm 串 Lm 串 Cm) · fs ≈ 1/(2π√(Lm Cm))','f演算 = f参考 × PLL 倍率 / 分频比','RTC 例：32 768 Hz / 32 768 = 1 Hz'],
  '已进入稳定振荡，初相 0。反压电效应使晶片形变，正压电效应把机械应变转回电信号。演示将位移和振幅放大，杂散假设 2 pF。','CH1 为假设偏置 1.65 V、幅值 0.7 V 的正弦，CH2 为同频整形参考，不是 PLL 输出。精确起振、频偏需晶体参数和驱动电路；演算不校验芯片约束。板上晶体不能直接确定 CPU 主频，需读时钟源、PLL 及分频配置。','保持晶体不变，改变倍频与分频。晶体端周期变了吗？再切换到 32.768 kHz 看 RTC 秒拍。',
  {mode:'压电慢放 · 时钟算例',measure:['晶体周期','μs',1e6/f],cursor:[.5/f,1.5/f]});
 }
 const spec=declarativeSpec(id);if(spec)return makeDeclarativeModel(spec,p);
 throw Error('课程未注册：'+id);
}



for (const c of CIRCUIT_LIST) {
 if (c.engine === 'declarative' && Array.isArray(c.params)) {
  settings[c.id] = c.params.map(d => ({
   key: d.key, title: d.title, values: d.values, init: d.init, switch: !!d.switch
  }));
 }
}

function makeDeclarativeModel(spec, p) {
 const sv = spec.solver || {};
 const out = (duration, channels, fn, values, opts = {}) => ({
  duration, channels,
  sample(t) { t = clamp(t, 0, duration); return Object.assign({ t }, fn(t)); },
  values, formula: spec.formula || [], initial: spec.initial || '', limit: spec.limit || '',
  predict: spec.summary || '', mode: '声明式解析模型', ...opts
 });
 if (sv.kind === 'rl-flyback') {
  const vcc = sv.vcc ?? 24, vclamp = sv.vclamp ?? 40, vf = sv.vdiode ?? 0.85;
  const dur = sv.duration ?? 0.008, tOff = sv.turnOffAt ?? 0.002;
  const r = Number(p.r) || 600, l = Number(p.l) || 0.5, fly = !!p.flyback;
  const i0 = vcc / r, tau = l / r;
  return out(dur, ['漏极 VD', '栅极控制'], t => {
   if (t < tOff) {
    return { v: 0.05, w: 5, i: i0, i_mA: i0 * 1e3, on: true, flyback: fly };
   }
   const dt = t - tOff;
   if (fly) {
    const i = i0 * Math.exp(-dt / tau);
    const v = i > 1e-4 ? vcc + vf : vcc;
    return { v, w: 0, i, i_mA: i * 1e3, on: false, flyback: true };
   }
   // Without flyback diode, inductive energy discharges into TVS clamp (Vclamp - Vcc)
   const tDecay = l * i0 / Math.max(1, vclamp - vcc);
   const i = dt < tDecay ? i0 * (1 - dt / tDecay) : 0;
   const v = dt < tDecay ? vclamp : vcc;
   return { v, w: 0, i, i_mA: i * 1e3, on: false, flyback: false, spike: dt < tDecay };
  }, s => [
   ['漏极 VD', fmt(s.v, 2) + ' V'],
   ['线圈电流', fmt(s.i_mA, 1) + ' mA'],
   ['RS1M', fly ? '已接续流' : '断开(有反峰)'],
   ['时间常数 L/R', timeStr(tau)]
  ]);
 }
 if (sv.kind === 'opto-di-threshold') {
  const vcc = sv.vcc ?? 3.3, vf = sv.vf ?? 1.2, dur = sv.duration ?? 0.01;
  const vinMax = Number(p.vin) || 24, rin = Number(p.rin) || 4800, ctr = Number(p.ctr) || 0.5, rpu = 4700;
  return out(dur, ['MCU 电平', '输入电压(÷10)'], t => {
   const z = t / dur;
   const vin = vinMax * (1 - Math.abs(2 * z - 1));
   const iled = Math.max(0, vin - vf) / rin;
   const pr = iled * iled * rin;
   const vmcu = Math.max(0.2, vcc - iled * ctr * rpu);
   return { v: vmcu, w: vin / 10, vin, i: iled, p_mW: pr * 1e3, on: vmcu < 1.65 };
  }, s => [
   ['现场输入', fmt(s.vin, 1) + ' V'],
   ['MCU 电平', fmt(s.v, 2) + ' V'],
   ['光耦电流', si(s.i, 'A', 2)],
   ['Rin 功耗', fmt(s.p_mW, 1) + ' mW' + (s.p_mW > 125 ? ' ⚠超1206降额' : ' (安全)')]
  ]);
 }
 if (sv.kind === 'tvs-surge-clamp') {
  const vnom = sv.vnom ?? 24, dur = sv.duration ?? 0.004;
  const vpeak = Number(p.vpeak) || 45, tvs = !!p.tvs, rsrc = Number(p.rsrc) || 5;
  const vbr = 31, rdyn = 0.8, vf = 0.6;
  return out(dur, ['后端母线 Vbus', '浪涌输入'], t => {
   const surge = t >= 0.0005 && t <= 0.002;
   const vsrc = surge ? vpeak : vnom;
   const vopen = Math.max(0, vsrc - vf);
   let vbus = vopen * (120 / (120 + rsrc)), itvs = 0;
   if (tvs && vbus > vbr) {
    itvs = (vopen - vbr) / (rsrc + rdyn);
    vbus = vbr + itvs * rdyn;
   }
   return { v: vbus, w: vsrc, i_A: itvs, p_W: vbus * itvs, on: true, tvs, clamping: itvs > 0.05 };
  }, s => [
   ['输入电压', fmt(s.w, 1) + ' V'],
   ['后端母线', fmt(s.v, 2) + ' V' + (s.v > 36 ? ' ⚠过压风险' : '')],
   ['TVS 电流', fmt(s.i_A, 2) + ' A'],
   ['TVS 瞬态功率', fmt(s.p_W, 1) + ' W']
  ]);
 }
 throw Error('未知声明式电路求解器：' + sv.kind);
}

export {CIRCUIT_LIST,circuitMeta,declarativeSpec,VCC,TAU,clamp,fmt,volts,si,timeStr,freqStr,resStr,capStr,settings,normalize,defaults,makeModel};
export function sampleSeries(id, rawParams, cursorTime = 0, count = 241) {
 const p = defaults(id, rawParams);
 const m = makeModel(id, p);
 const meta = circuitMeta(id);
 const chDefs = m.channels.map((label, idx) => ({
  id: idx === 0 ? 'v' : idx === 1 ? 'w' : 'x',
  label,
  unit: 'V'
 }));
 const samples = [];
 const n = Math.max(2, Math.min(480, count));
 for (let i = 0; i < n; i++) {
  const t = (m.duration * i) / (n - 1);
  const s = m.sample(t);
  const values = {};
  for (const c of chDefs) {
   const val = s[c.id];
   if (typeof val === 'number' && Number.isFinite(val)) values[c.id] = val;
  }
  samples.push({ i, t, values });
 }
 return {
  format: 'external-v1',
  sourceId: 'circuit-bench-' + id,
  title: meta.title + '（解析）',
  origin: meta.engine === 'declarative' ? '声明式解析模型 · 来自 circuit-catalog.json' : '解析模型 · 理想教学电路',
  engine: m.mode || '解析模型',
  jobId: 'circuit-' + id,
  state: 'completed',
  samples,
  channels: chDefs,
  timeUnit: 's',
  cursorTime: clamp(Number(cursorTime) || 0, 0, m.duration)
 };
}
