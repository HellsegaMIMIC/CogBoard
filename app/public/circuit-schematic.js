import {VCC,si,declarativeSpec} from './circuit-model.js';
// PLCdev CircuitLab — original, offline IEC-style teaching schematic symbols.
// Connection points are explicit; the animated overlays are qualitative only.
function schematic(id,p={},s={}) {
  const ink='#334155', white='#0f172a', muted='#64748b', teal='#0d9488', amber='#d97706';
  const ref=s?.selectedPart?.id || s?.selectedPart || s?.part;
  const active=n=>ref===n?' active':'';
  const safe=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const num=(v,d=2)=>Number.isFinite(v)?Number(v.toFixed(d)).toString():'—';
  const vtag=v=>Number.isFinite(v)?num(v)+' V':'高阻 / 未定';
  let bones=[], pieces=[], notes=[];
  const path=(pts,col=ink,w=1.8,extra='')=>'<polyline points="'+pts.map(q=>q.join(',')).join(' ')+'" stroke="'+col+'" stroke-width="'+w+'" fill="none" stroke-linecap="round" stroke-linejoin="round" '+extra+'/>';
  const line=(x,y,x2,y2,col,w)=>path([[x,y],[x2,y2]],col,w);
  const wire=(...pts)=>bones.push(path(pts));
  const flow=(pts,col=teal)=>bones.push(path(pts,col,3,'class="sch-flow" stroke-dasharray="4 7"'+(s.running===false?' style="animation-play-state:paused"':'')));
  const dot=(x,y,col=ink,r=3.4)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+col+'"/>';
  const node=(x,y)=>pieces.push(dot(x,y,teal,4));
  const circle=(x,y,r,fill='#ffffff',stroke=ink)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.65"/>';
  const rect=(x,y,w,h,fill='#ffffff',stroke=ink,rx=2)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.65"/>';
  const txt=(x,y,t,fill=white,a='middle',size=13,weight=550)=>'<text x="'+x+'" y="'+y+'" text-anchor="'+a+'" fill="'+fill+'" font-size="'+size+'" font-weight="'+weight+'">'+safe(t)+'</text>';
  const label=(x,y,t,fill=muted,a='middle')=>notes.push(txt(x,y,t,fill,a,12));
  const pill=(x,y,t,col=teal)=>{const w=Math.max(76,Array.from(String(t)).reduce((n,c)=>n+(/[\u3000-\uffff]/.test(c)?13:7.1),0)+20);notes.push(rect(x,y-17,w,23,'#eff6ff','#93c5fd',6)+txt(x+10,y,t,col,'start',12,620));};
  const sym=(name,x,y,shape,value='',vertical=false,lit=false)=>{
    const col=lit||ref===name?teal:ink, on=lit||ref===name;
    const cx=vertical?25:0, cy=vertical?-11:-29, a=vertical?'start':'middle';
    const html='<g class="sch-part'+(on?' active':'')+'" data-part="'+safe(name)+'" tabindex="0" role="button" aria-label="'+safe(name+(value?' '+value:''))+'" transform="translate('+x+' '+y+')">'+
      '<title>'+safe(name+(value?' · '+value:''))+'</title><rect class="sch-hit" x="'+(-41)+'" y="-24" width="82" height="48" fill="transparent" stroke="transparent" rx="6"/>'+
      '<g'+(vertical?' transform="rotate(90)"':'')+'>'+shape(col)+'</g>'+txt(cx,cy,name,on?teal:white,a)+
      (value?txt(cx,vertical?9:31,value,muted,a,11,500):'')+'</g>';
    pieces.push(html);
  };
  const R=(name,x,y,value,v=false)=>sym(name,x,y,c=>line(-40,0,-24,0,c)+rect(-24,-8,48,16,'#ffffff',c)+line(24,0,40,0,c),value,v);
  const C=(name,x,y,value,v=false)=>sym(name,x,y,c=>line(-40,0,-5,0,c)+line(-5,-13,-5,13,c,2.4)+line(5,-13,5,13,c,2.4)+line(5,0,40,0,c),value,v);
  const K=(name,x,y,closed,value='',v=false)=>sym(name,x,y,c=>line(-40,0,-22,0,c)+line(22,0,40,0,c)+circle(-19,0,3,'#ffffff',c)+circle(19,0,3,'#ffffff',c)+line(-16,0,16,closed?0:-16,c,2.3),value,v,closed);
  const LED=(name,x,y,on,v=false)=>sym(name,x,y,c=>line(-40,0,-13,0,c)+path([[-13,-12],[7,0],[-13,12],[-13,-12]],c)+line(7,-13,7,13,c,2.1)+line(7,0,40,0,c)+
    path([[-5,-16],[11,-29],[5,-28]],on?amber:c)+path([[8,-13],[24,-26],[17,-25]],on?amber:c),on?'发光':'熄灭',v,on);
  const L=(name,x,y,val)=>sym(name,x,y,c=>line(-40,0,-28,0,c)+'<path d="M-28,0 q7,-22 14,0 q7,-22 14,0 q7,-22 14,0 q7,-22 14,0" fill="none" stroke="'+c+'" stroke-width="1.8"/>'+line(28,0,40,0,c),val);
  const X=(name,x,y,val)=>sym(name,x,y,c=>line(-40,0,-16,0,c)+line(-16,-15,-16,15,c)+rect(-11,-11,22,22,'#ffffff',c)+line(16,-15,16,15,c)+line(16,0,40,0,c),val);
  const S=(x,y,name='VCC',val='3.3 V')=>{pieces.push(path([[x,y],[x,y-14],[x-7,y-7],[x,y-14],[x+7,y-7]],amber,1.7)); label(x,y-21,name+' '+val,amber);};
  const G=(x,y,name='0 V')=>{pieces.push(line(x,y,x,y+6)+line(x-12,y+6,x+12,y+6)+line(x-8,y+10,x+8,y+10)+line(x-4,y+14,x+4,y+14));if(name)label(x+20,y+13,name,muted,'start');};
  const source=(x,y,n,kind='∿')=>{ pieces.push('<g class="sch-part'+active(n)+'" data-part="'+safe(n)+'" tabindex="0" role="button" aria-label="'+safe(n)+' 信号源">'+line(x,y-40,x,y-18)+circle(x,y,18)+line(x,y+18,x,y+40)+txt(x,y+5,kind,amber)+'</g>');label(x-25,y+4,n,muted,'end');};
  const transistor=(name,x,y,mos,on)=>{
    pieces.push('<g class="sch-part'+active(name)+'" data-part="'+safe(name)+'" tabindex="0" role="button" aria-label="'+safe(name)+'">'+
    rect(x-44,y-47,89,94,'transparent','transparent',6)+circle(x,y,34)+
    (mos?line(x-40,y,x-13,y)+line(x-13,y-19,x-13,y+19)+line(x-5,y-18,x+16,y-18)+line(x-5,y,x+7,y)+line(x-5,y+18,x+16,y+18)+line(x+16,y-40,x+16,y-18)+line(x+16,y+18,x+16,y+40)+path([[x+5,y],[x+5,y+18],[x+16,y+18]],on?teal:ink)+path([[x+1,y-4],[x-5,y],[x+1,y+4]],on?teal:ink):line(x-40,y,x-12,y)+line(x-12,y-18,x-12,y+18)+path([[x-12,y-10],[x+16,y-26],[x+16,y-40]],ink)+path([[x-12,y+10],[x+16,y+26],[x+16,y+40]],on?teal:ink)+path([[x+5,y+25],[x+15,y+26],[x+10,y+18]],on?teal:ink))+
    txt(x+49,y+4,name,on?teal:white,'start')+'</g>');
    label(x-43,y+17,mos?'G':'B',amber);label(x+30,y-32,mos?'D':'C',amber);label(x+30,y+42,mos?'S':'E',amber);
  };
  const block=(name,x,y,w,h,line1,line2='',accent=ink)=>{pieces.push('<g class="sch-part'+active(name)+'" data-part="'+safe(name)+'" tabindex="0" role="button" aria-label="'+safe(name)+'">'+
    rect(x,y,w,h,'#ffffff',accent,6)+txt(x+w/2,y+h/2+(line2?-4:4),line1,white)+(line2?txt(x+w/2,y+h/2+16,line2,muted,'middle',11):'')+'</g>');};
  const comparator=(name,x,y,hyst,yHigh)=>{pieces.push('<g class="sch-part'+active(name)+'" data-part="'+safe(name)+'" tabindex="0" role="button" aria-label="'+safe(name)+'">'+
    path([[x,y-38],[x+95,y],[x,y+38],[x,y-38]],ink,1.8,'style="fill:#ffffff"')+
    txt(x+10,y-9,'+',white)+txt(x+10,y+21,'−',white)+
    (hyst?path([[x+32,y+8],[x+32,y-7],[x+57,y-7],[x+57,y+8],[x+32,y+8],[x+42,y-7],[x+50,y+8]],teal,1.3):txt(x+39,y+4,name,yHigh?teal:white))+'</g>');};
  const rail=(name,x,y,t)=>{wire([x,y],[x+55,y]);node(x,y);pill(x+66,y+4,name+' '+t);};
    const ohm=(v)=>v>=1000?num(v/1000)+' kΩ':num(v)+' Ω';
  const cap=(v)=>v>=1e-6?num(v*1e6)+' µF':v>=1e-9?num(v*1e9)+' nF':num(v*1e12)+' pF';
  const freq=(v)=>v>=1e6?num(v/1e6,3)+' MHz':v>=1e3?num(v/1e3,3)+' kHz':num(v)+' Hz';
  let caption='教学等效图 · 元件可选中 · 动画路径为定性说明';
  switch(id) {
    case '01': {
      const on=!!s.on;
      S(97,87,'VDD');wire([97,87],[189,87]);R('R1',229,87,ohm(p.r));wire([269,87],[342,87],[480,87]);node(342,87);
      wire([342,87],[342,154]);C('C1',342,194,cap(p.c),true);wire([342,234],[342,254],[480,254],[480,251]);G(342,254);
      R('R2',480,127,'100 Ω',true);wire([480,167],[480,171]);K('K1',480,211,on,on?'按住':'松开',true);
      if(on) {flow([[97,87],[189,87]]);flow([[269,87],[342,87],[480,87],[480,104]]);flow([[480,150],[480,191]]);flow([[480,231],[480,254],[342,254]]);if(s.i < -1e-7) flow([[342,154],[342,87],[480,87]],amber);}
      else if(s.v<3.299) {flow([[97,87],[189,87]]);flow([[269,87],[342,87],[342,154]]);}
      pill(302,57,'SENSE '+vtag(s.v));
      caption='DevEBox K1 接地触点的教学等效图 · C1 为练习外加 · 未连接 MCU';
      break;
    }
    case '02': {
      const on=!!s.on;
      S(74,99,'VDD');wire([74,99],[112,99]);K('K1',152,99,on,on?'按住':'松开');wire([192,99],[217,99]);R('R2',257,99,'100 Ω');
      wire([297,99],[354,99],[471,99],[471,140]);node(354,99);
      wire([354,99],[354,140]);R('R1',354,180,ohm(p.r),true);C('C1',471,180,cap(p.c),true);
      wire([354,220],[354,247],[471,247],[471,220]);G(354,247);
      if(on) flow([[74,99],[112,99],[297,99],[471,99],[471,140]]);
      else if(s.v>.002) flow([[471,140],[471,99],[354,99],[354,140]]);
      pill(314,56,'SENSE '+vtag(s.v));
      caption='K1 接正电源 · 松开后 C1 经下拉电阻 R1 放电';
      break;
    }
    case '03': {
      const on=!!s.on;
      S(67,100,'VDD');wire([67,100],[102,100]);K('K1',142,100,on,on?'回弹中：合':'断开');wire([182,100],[248,100],[318,100]);node(248,100);
      R('R1',358,100,ohm(p.r));wire([398,100],[475,100],[475,139]);node(475,100);
      wire([248,100],[248,139]);R('R2',248,179,'1 kΩ',true);C('C1',475,179,cap(p.c),true);
      wire([248,219],[248,249],[475,249],[475,219]);G(248,249);
      if(on) {flow([[67,100],[102,100]]);flow([[182,100],[475,100],[475,139]]);}
      else if(s.v>.002) flow([[475,139],[475,100],[248,100],[248,139]]);
      pill(184,55,'RAW '+vtag(s.raw??s.w));pill(412,55,'SENSE '+vtag(s.v));
      caption='同一触点 · RAW 未滤波、SENSE 经 R1–C1；R2 为触点断开时提供回路';
      break;
    }
    case '04': {
      const hi=!!(s.high??p.high), sink=!!p.sink;
      S(143,58,'VDD');K('上开关',143,98,hi,'',true);K('下开关',143,198,!hi,'',true);
      wire([143,138],[143,158],[143,158]);G(143,238);node(143,148);
      pieces.push('<g class="sch-part'+active('U1')+'" data-part="U1" tabindex="0" role="button" aria-label="U1 推挽驱动">'+
        '<rect x="108" y="50" width="107" height="190" rx="10" stroke="#557490" stroke-dasharray="5 4" fill="none"/>'+txt(225,45,'U1 推挽驱动',white,'start')+'</g>');
      wire([143,148],[268,148]);
      if(sink){
        wire([348,148],[381,148]);
        // LED symbol direction is right-to-left; labels remain upright.
        R('R7',421,148,ohm(p.r));
        sym('D1',308,148,c=>line(-40,0,-7,0,c)+line(-7,-13,-7,13,c,2.1)+path([[13,-12],[-7,0],[13,12],[13,-12]],c)+line(13,0,40,0,c)+path([[3,-16],[18,-29],[11,-28]],s.on?amber:c)+path([[15,-13],[30,-26],[23,-25]],s.on?amber:c),s.on?'发光':'熄灭',false,!!s.on);
        wire([461,148],[509,148],[509,92]);S(509,92,'VDD');
        if(s.on){flow([[509,92],[509,148],[461,148]],amber);flow([[381,148],[348,148]],amber);flow([[268,148],[143,148],[143,158]],amber);}
      } else {
        R('R7',308,148,ohm(p.r));wire([348,148],[381,148]);LED('D1',421,148,!!s.on);wire([461,148],[509,148],[509,203]);G(509,203);
        if(s.on){flow([[143,58],[143,148],[268,148]],amber);flow([[348,148],[381,148]],amber);flow([[461,148],[509,148],[509,203]],amber);}
      }
      pill(236,87,'PC13 '+vtag(s.v));
      label(224,214,hi?'下开关互锁关闭':'上开关互锁关闭',muted,'start');
      caption=sink?'灌电流接法 · D1 阳极向 VDD · 输出低时点亮':'拉电流接法 · D1 阴极向 0 V · 输出高时点亮';
      break;
    }
    case '05': {
      const a=!!s.a,b=!!s.b;
      S(145,51,'VDD');R('R1',145,100,p.pull?ohm(p.r):'未安装',true);
      if(p.pull) {wire([145,51],[145,60]);wire([145,140],[145,151]);}
      else {wire([145,51],[145,55]);label(224,101,'上拉断开',amber);}
      wire([145,151],[243,151],[366,151],[498,151]);node(243,151);node(366,151);node(498,151);
      K('Q1',243,199,a,a?'A 拉低':'A 释放',true);K('Q2',366,199,b,b?'B 拉低':'B 释放',true);C('C1',498,199,cap(p.c),true);
      for(const x of [243,366,498]) {wire([x,151],[x,159]);wire([x,239],[x,254]);}
      wire([243,254],[366,254],[498,254]);G(366,254);
      if(p.pull&&(a||b)) flow([[145,51],[145,151],[a?243:366,151],[a?243:366,159]]);
      else if(p.pull&&s.v<3.299)flow([[145,51],[145,151],[498,151],[498,159]]);
      pill(275,63,'BUS '+vtag(s.v),s.v==null?amber:teal);
      caption='Q1/Q2 以开关等效 · 任一导通则拉低 · 两路释放且无上拉时不定义逻辑';
      break;
    }
    case '06': {
      source(112,172,'U1','∿');wire([112,132],[112,93],[225,93]);node(112,93);R('R1',265,93,ohm(p.r));wire([305,93],[434,93],[434,135]);node(434,93);
      C('C1',434,175,cap(p.c),true);wire([112,212],[112,246],[434,246],[434,215]);G(112,246);
      if(Math.abs((s.w??0)-(s.v??0))>.01) {
        for(const branch of [[[112,93],[225,93]],[[305,93],[434,93],[434,135]]]) flow(s.w>s.v?branch:branch.slice().reverse());
      }
      pill(70,52,'VIN '+vtag(s.w));pill(391,52,'VOUT '+vtag(s.v));
      label(116,116,freq(p.f)+' / '+({square:'方波',pulse:'脉冲',sine:'正弦'}[p.wave]||'信号'),muted,'start');
      caption='R1 与 C1 一阶低通 · RC 值决定边沿快慢 · 与工程复位门限分开看';
      break;
    }
    case '07': {
      const on=(s.v??3.3)<3.29;
      S(392,50,'VCC');R('RC',392,90,ohm(p.rc),true);wire([392,130],[392,142]);node(392,132);
      transistor('Q1',376,182,false,on);wire([392,222],[392,249]);G(392,249);
      wire([113,182],[185,182]);R('RB',225,182,ohm(p.rb));wire([265,182],[336,182]);node(113,182);pill(49,150,'VIN '+vtag(s.w));
      rail('VC',392,132,vtag(s.v));
      if(on){flow([[113,182],[185,182]]);flow([[265,182],[336,182]]);flow([[392,50],[392,142]],amber);flow([[392,222],[392,249]],amber);}
      caption='NPN 共射极 · 基极电流走 RB，集电极电流走 RC · 输出在集电极';
      break;
    }
    case '08': {
      const on=s.on??((s.w??3.3)<3.29);
      S(433,48,'VDD');R('RL',433,88,'1 kΩ',true);wire([433,128],[433,145]);node(433,136);
      transistor('Q1',417,185,true,on);wire([433,225],[433,253]);G(433,253);
      wire([91,185],[129,185]);R('RG',169,185,ohm(p.r));wire([209,185],[312,185],[377,185]);node(312,185);
      // The equivalent gate-source capacitor branches at the gate node.
      wire([312,185],[295,185],[295,198]);
      sym('CG',295,229,c=>line(-31,0,-5,0,c)+line(-5,-11,-5,11,c,2.4)+line(5,-11,5,11,c,2.4)+line(5,0,31,0,c),cap(p.c),true);
      wire([295,260],[295,267],[433,267],[433,253]);pill(54,140,'驱动 '+vtag(s.x));pill(228,142,'VG '+vtag(s.v));
      rail('VD',433,136,vtag(s.w));
      if(on){flow([[433,48],[433,145]],amber);flow([[433,225],[433,253]],amber);}
      if(Math.abs((s.x??0)-(s.v??0))>.01) flow(s.x>s.v?[[209,185],[295,185],[295,198]]:[[295,198],[295,185],[209,185]]);
      caption='N-MOS 低边开关 · CG 表示门极等效电容，不是给 G 提供稳态直流';
      break;
    }
    case '09': {
      const rec=!!(s.receives??((s.v??3.3)<3.29));
      wire([77,120],[139,120]);R('R1',179,120,ohm(p.r));wire([219,120],[250,120],[250,140]);
      LED('LED',250,180,!!s.on,true);wire([250,220],[250,244]);G(250,244,'GND A');
      pill(48,94,'VIN '+vtag(s.w));label(134,49,'输入侧 · 3.3 V 系统',white);
      bones.push(path([[322,61],[322,255]],'#7599b3',1.6,'stroke-dasharray="3 6"'));
      pieces.push('<g class="sch-part'+active('U1')+'" data-part="U1" tabindex="0" role="button" aria-label="U1 隔离式光耦">'+rect(218,135,198,91,'transparent',ink,9)+txt(322,125,'U1 光耦',white)+'</g>');
      for(const dy of [-9,9]) pieces.push(path([[293,180+dy],[352,180+dy],[344,176+dy],[352,180+dy],[344,184+dy]],s.on?amber:muted,1.65));
      S(476,58,'VDD B');R('RL',476,98,ohm(p.rl),true);wire([476,138],[476,152],[390,152],[390,151]);node(476,152);
      pieces.push(circle(388,181,28)+path([[369,180],[379,180],[379,166],[390,157],[390,151]])+path([[379,166],[379,196],[390,205],[390,211]],rec?teal:ink)+path([[382,204],[390,205],[386,199]],rec?teal:ink));
      wire([390,211],[390,244]);G(390,244,'GND B');pill(463,198,'OUT '+vtag(s.v));
      if(s.on) flow([[77,120],[139,120]]);
      if(rec)flow([[476,138],[476,152],[390,152]]);
      caption='隔离边界两侧地不相连 · 光由左到右 · CTR 与响应速度不是同一个量';
      break;
    }
    case '10': {
      const low=Number.isFinite(p.lo)?p.lo:1.1, high=Number.isFinite(p.hi)?p.hi:2.2;
      wire([103,132],[215,132],[215,90],[303,90]);wire([215,132],[215,193],[303,193]);node(215,132);
      block('IN',40,111,63,42,'VIN');pill(58,88,vtag(s.w),amber);
      comparator('U1',303,104,false,s.x>1);comparator('U2',303,207,true,s.v>1);
      wire([283,118],[303,118]);wire([283,221],[303,221]);label(279,121,'1.65 V',muted,'end');label(282,224,num(low)+' / '+num(high)+' V',muted,'end');
      wire([398,104],[458,104]);wire([398,207],[458,207]);if(s.x>1)flow([[398,104],[458,104]],amber);if(s.v>1)flow([[398,207],[458,207]]);pill(466,108,'比较 '+vtag(s.x));pill(466,211,'迟滞 '+vtag(s.v));
      label(359,162,'普通比较 / 施密特模型',white);
      caption='施密特图块内的滞回符号表示双门限和历史依赖；双门限并非同一时刻生效';
      break;
    }
    case '11': {
      R('R1',205,98,ohm(p.r));L('L1',393,98,num(p.l*1000)+' mH');
      wire([165,98],[112,98],[112,237],[494,237],[494,205]);wire([245,98],[353,98]);wire([433,98],[494,98],[494,125]);
      C('C1',494,165,cap(p.c),true);G(112,237,'参考地');
      const i=s.i||0;if(Math.abs(i)>1e-7){const q=[[165,98],[112,98],[112,237],[494,237],[494,205]];flow(i>0?q:q.slice().reverse());}
      pill(418,57,'VC '+vtag(s.v));pill(283,183,'I '+num(i*1000,3)+' mA',amber);
      label(250,212,'初始电容 3.3 V · 无持续供电',muted);
      caption='闭合串联 RLC 自由响应 · 地仅作选定参考 · 方向随电流正负反转';
      break;
    }
    case '12': {
      const clk=Number(p.f)>1e6?'Y1':'Y2';
      X(clk,247,133,freq(p.f));wire([207,133],[155,133],[155,80],[310,80]);wire([287,133],[349,133],[349,102]);node(155,133);node(349,133);
      block('U1',310,57,78,45,'反相级','等效振荡器');
      wire([155,133],[155,157]);wire([349,133],[349,157]);C('C1',155,197,cap(p.c1),true);C('C2',349,197,cap(p.c2),true);
      wire([155,237],[155,255],[349,255],[349,237]);G(155,255);
      wire([349,133],[415,133]);block('PLL',415,109,58,48,clk==='Y2'?'直连':'PLL',clk==='Y2'?'RTC 旁路':'×'+num(p.mult));wire([473,133],[490,133]);block('DIV',490,109,59,48,'分频','÷'+num(p.div));
      flow([[349,133],[415,133]]);
      pill(77,55,'XIN '+vtag(s.v));label(473,180,'时钟 '+freq(p.div?Number(p.f)*p.mult/p.div:NaN),teal);
      label(479,213,clk==='Y2'?'典型低速 RTC 参考':'高速晶体参考',muted);
      caption='Pierce 等效起振拓扑 · PLL/分频是独立时钟配置 · 此图不反推实际 CPU 主频';
      break;
    }
    default: label(300,150,'此课程未注册教学原理图');
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300" role="group" aria-label="课程 '+safe(id)+' 的电气原理图" class="lab-schematic">'+
    '<title>课程 '+safe(id)+' · 电气原理图</title><defs><pattern id="sch-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#cbd5e1" stroke-width=".6" opacity=".48"/></pattern></defs>'+
    '<style>@keyframes schDash{to{stroke-dashoffset:-11}}.lab-schematic{display:block;width:100%;height:100%;max-height:100%;font-family:system-ui,sans-serif}.sch-flow{animation:schDash .55s linear infinite;pointer-events:none}.sch-part{cursor:pointer;outline:none}.sch-part:hover,.sch-part:focus-visible,.sch-part.active{filter:drop-shadow(0px 0px 4px rgba(13,148,136,.28))}.sch-part:hover .sch-hit,.sch-part:focus-visible .sch-hit{stroke:#0d9488;stroke-width:.8;stroke-dasharray:3 3;fill:rgba(13,148,136,.08)}@media(prefers-reduced-motion:reduce){.sch-flow{animation:none}}</style>'+
    '<rect width="600" height="300" rx="8" fill="#f8fafc"/><rect width="600" height="300" rx="8" fill="url(#sch-grid)"/>'+
    bones.join('')+pieces.join('')+notes.join('')+txt(18,290,caption,muted,'start',11,500)+'</svg>';
}


function renderDeclarativeSchematic(spec, p = {}, s = {}) {
 const sc = spec.schematic || {};
 const ink = '#334155', white = '#0f172a', muted = '#64748b', teal = '#0d9488', amber = '#d97706', dim = '#94a3b8';
 const ref = s?.selectedPart?.id || s?.selectedPart || s?.part || '';
 const safe = v => String(v ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
 const path = (pts, col = ink, w = 1.8) => '<polyline points="' + pts.map(q => q.join(',')).join(' ') + '" stroke="' + col + '" stroke-width="' + w + '" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
 const line = (x, y, x2, y2, col = ink, w = 1.8) => path([[x, y], [x2, y2]], col, w);
 const rect = (x, y, w, h, fill = '#ffffff', stroke = ink, rx = 2) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + rx + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1.65"/>';
 const txt = (x, y, t, fill = white, a = 'middle', size = 12.5, weight = 550) => '<text x="' + x + '" y="' + y + '" text-anchor="' + a + '" fill="' + fill + '" font-size="' + size + '" font-weight="' + weight + '">' + safe(t) + '</text>';
 const bones = (sc.wires || []).map(pts => path(pts));
 const pieces = [];
 const sym = (id, x, y, drawFn, label, val, vertical = false, enabled = true) => {
  const on = ref === id, col = !enabled ? dim : on ? teal : ink;
  const cx = vertical ? 24 : 0, cy = vertical ? -8 : -27, a = vertical ? 'start' : 'middle';
  pieces.push('<g class="sch-part' + (on ? ' active' : '') + '" data-part="' + safe(id) + '" tabindex="0" role="button" opacity="' + (enabled ? '1' : '.42') + '" transform="translate(' + x + ' ' + y + ')">' +
   '<rect class="sch-hit" x="-42" y="-24" width="84" height="48" fill="transparent" stroke="transparent" rx="6"/>' +
   '<g' + (vertical ? ' transform="rotate(90)"' : '') + '>' + drawFn(col) + '</g>' +
   txt(cx, cy, label || id, on ? teal : white, a) +
   (val ? txt(cx, vertical ? 10 : 28, val, muted, a, 11, 500) : '') + '</g>');
 };
 for (const pt of sc.parts || []) {
  const enabled = pt.activeKey ? !!p[pt.activeKey] : true;
  const val = pt.paramKey && p[pt.paramKey] !== undefined ? si(Number(p[pt.paramKey]), pt.unit || '', 3) : (pt.activeKey ? (enabled ? '已接入' : '已断开') : '');
  if (pt.kind === 'vcc') {
   pieces.push(path([[pt.x, pt.y], [pt.x, pt.y - 14], [pt.x - 7, pt.y - 7], [pt.x, pt.y - 14], [pt.x + 7, pt.y - 7]], amber, 1.8) + txt(pt.x, pt.y - 20, pt.label || 'VCC', amber, 'middle', 12));
  } else if (pt.kind === 'gnd') {
   pieces.push(line(pt.x, pt.y, pt.x, pt.y + 6) + line(pt.x - 12, pt.y + 6, pt.x + 12, pt.y + 6) + line(pt.x - 8, pt.y + 10, pt.x + 8, pt.y + 10) + line(pt.x - 4, pt.y + 14, pt.x + 4, pt.y + 14) + txt(pt.x + 18, pt.y + 13, pt.label || '0V', muted, 'start', 11));
  } else if (pt.kind === 'R') {
   sym(pt.id, pt.x, pt.y, c => line(-40, 0, -24, 0, c) + rect(-24, -8, 48, 16, '#ffffff', c) + line(24, 0, 40, 0, c), pt.label, val, pt.vertical, enabled);
  } else if (pt.kind === 'C') {
   sym(pt.id, pt.x, pt.y, c => line(-40, 0, -5, 0, c) + line(-5, -13, -5, 13, c, 2.3) + line(5, -13, 5, 13, c, 2.3) + line(5, 0, 40, 0, c), pt.label, val, pt.vertical, enabled);
  } else if (pt.kind === 'L') {
   sym(pt.id, pt.x, pt.y, c => line(-40, 0, -28, 0, c) + '<path d="M-28,0 q7,-20 14,0 q7,-20 14,0 q7,-20 14,0 q7,-20 14,0" fill="none" stroke="' + c + '" stroke-width="1.8"/>' + line(28, 0, 40, 0, c), pt.label, val, pt.vertical, enabled);
  } else if (pt.kind === 'D') {
   sym(pt.id, pt.x, pt.y, c => line(-40, 0, -12, 0, c) + path([[-12, -11], [10, 0], [-12, 11], [-12, -11]], c) + line(10, -12, 10, 12, c, 2.2) + line(10, 0, 40, 0, c), pt.label, val, pt.vertical, enabled);
  } else if (pt.kind === 'mos') {
   const on = !!s.on;
   pieces.push('<g class="sch-part' + (ref === pt.id ? ' active' : '') + '" data-part="' + safe(pt.id) + '" tabindex="0" role="button">' +
    '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="32" fill="#ffffff" stroke="' + (on ? teal : ink) + '" stroke-width="1.7"/>' +
    line(pt.x - 36, pt.y, pt.x - 12, pt.y, ink) + line(pt.x - 12, pt.y - 16, pt.x - 12, pt.y + 16, ink) +
    line(pt.x - 4, pt.y - 16, pt.x + 16, pt.y - 16, ink) + line(pt.x - 4, pt.y + 16, pt.x + 16, pt.y + 16, on ? teal : ink) +
    line(pt.x + 16, pt.y - 40, pt.x + 16, pt.y - 16, ink) + line(pt.x + 16, pt.y + 16, pt.x + 16, pt.y + 40, on ? teal : ink) +
    txt(pt.x - 44, pt.y + 5, pt.label || pt.id, on ? teal : white, 'end', 12) + '</g>');
  } else if (pt.kind === 'block') {
   pieces.push('<g class="sch-part' + (ref === pt.id ? ' active' : '') + '" data-part="' + safe(pt.id) + '" tabindex="0" role="button">' +
    rect(pt.x, pt.y, pt.w || 100, pt.h || 60, '#ffffff', ref === pt.id ? teal : ink, 6) +
    txt(pt.x + (pt.w || 100) / 2, pt.y + (pt.h || 60) / 2 - 4, pt.label || pt.id, white) +
    (pt.sub ? txt(pt.x + (pt.w || 100) / 2, pt.y + (pt.h || 60) / 2 + 14, pt.sub, muted, 'middle', 10.5) : '') + '</g>');
  }
 }
 const pills = (sc.pills || []).map(pl => {
  const raw = s[pl.field];
  const label = (pl.prefix || '') + (typeof raw === 'number' && Number.isFinite(raw) ? raw.toFixed(2) : '—') + ' ' + (pl.unit || '');
  const w = Math.max(82, label.length * 8.5 + 18);
  return rect(pl.x, pl.y - 17, w, 23, '#eff6ff', '#93c5fd', 6) + txt(pl.x + 9, pl.y, label, pl.color || teal, 'start', 11.5, 620);
 });
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300" role="group" aria-label="' + safe(spec.title) + ' 声明式原理图" class="lab-schematic">' +
  '<title>' + safe(spec.title) + '</title><defs><pattern id="sch-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#cbd5e1" stroke-width=".6" opacity=".48"/></pattern></defs>' +
  '<style>.lab-schematic{display:block;width:100%;height:100%;max-height:100%;font-family:system-ui,sans-serif}.sch-part{cursor:pointer;outline:none}.sch-part:hover,.sch-part.active{filter:drop-shadow(0 0 4px rgba(13,148,136,.28))}.sch-part:hover .sch-hit{stroke:#0d9488;stroke-width:.8;stroke-dasharray:3 3;fill:rgba(13,148,136,.08)}</style>' +
  '<rect width="600" height="300" rx="8" fill="#f8fafc"/><rect width="600" height="300" rx="8" fill="url(#sch-grid)"/>' +
  bones.join('') + pieces.join('') + pills.join('') + txt(18, 290, sc.caption || spec.title, muted, 'start', 11, 500) + '</svg>';
}
export function renderSchematic(id, p = {}, s = {}) {
 const spec = declarativeSpec(id);
 if (spec) return renderDeclarativeSchematic(spec, p, s);
 return schematic(id, p, s);
}

// New LTspice cases never call the historical schematic or infer a topology
// from a provider's generic diagram. A preview is a versioned read-only asset.
export function renderLtSchematic(meta,state={}){
 const spec=meta?.ltspiceSpec??{},sc=spec.schematic,channels=state.series?.channels??state.channels??spec.channels??[];
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const pathOK=typeof sc?.url==='string'&&/^\/circuit-results\/[A-Za-z0-9_.-]+\.(?:png|webp|svg)$/.test(sc.url);
 const versionOK=/^[a-f0-9]{64}$/.test(sc?.sourceHash??'')&&(!spec.sourceHash||sc.sourceHash===spec.sourceHash);
 const params=state.params??{},conditionOK=Object.entries(sc?.params??{}).every(([k,v])=>Object.is(params[k],v));
 const resultVersion=state.result?.sourceHash??state.result?.templateHash;
 const versionDiff=!!(resultVersion&&resultVersion!==sc?.sourceHash);
 if(pathOK&&versionOK&&conditionOK&&!versionDiff){
  return '<figure class="lt-diagram"><img src="'+esc(sc.url)+'" alt="'+esc(meta.title)+' · LTspice 源图静态预览（无运行状态）"><figcaption>LTspice 源图静态预览 · '+esc(sc.sourceHash.slice(0,12))+'</figcaption></figure>';
 }
 return '<div class="lt-no-schematic" data-cb-schematic-unavailable><b>暂无匹配原理图</b><span>'+
  (pathOK?'源版本或参数与静态原理图不一致。':'本案例由受审 LTspice 网表定义，不显示替代电路。')+'</span>'+
  (Array.isArray(channels)&&channels.length?'<small>测点：'+channels.map(c=>esc((c.label||c.id)+(c.unit?' / '+c.unit:''))).join(' · ')+'</small>':'')+'</div>';
}
