// Lazy-loaded course board builders for PLCdev circuit curriculum (F01-F08, 01-12, 06-asc, PLC DO/DI/Surge)
// and real-board schematic reader courses. Builds only ordinary editable CogBoard canvas objects
// with layered whiteboard composition: section frames, flow pills, sticky notes, chapter dividers,
// and Figma-style hover comment bubbles for secondary notes & spoiler-free answers.

async function fetchPngDataUrl(url){
 const r=await fetch(url,{cache:'no-store'});
 if(!r.ok)throw Error('无法读取原理图资源：'+url);
 const bytes=new Uint8Array(await r.arrayBuffer());
 let bin='';
 const chunk=0x8000;
 for(let i=0;i<bytes.length;i+=chunk){
  bin+=String.fromCharCode(...bytes.subarray(i,i+chunk));
 }
 return 'data:image/png;base64,'+btoa(bin);
}

// Parse text segmented by 【Heading】 markers into an intro block + titled sections.
function splitSections(raw){
 const clean=String(raw||'').replace(/\n{3,}/g,'\n\n').trim();
 if(!clean)return {intro:'',sections:[]};
 const parts=clean.split(/(?=【[^】]+】)/);
 const intro=[],sections=[];
 for(const p of parts){
  const t=p.trim();
  if(!t)continue;
  const m=t.match(/^【([^】]+)】\s*([\s\S]*)$/);
  if(m)sections.push({title:m[1].trim(),body:m[2].trim()});
  else intro.push(t);
 }
 return {intro:intro.join('\n\n'),sections};
}

function formatSec(sec){
 return sec.body?'【'+sec.title+'】\n'+sec.body:'【'+sec.title+'】';
}

function estimateH(text,w,fontSize=15,padY=52,minH=136,maxH=560){
 const charsPerLine=Math.max(12,Math.floor((w-34)/(fontSize*0.95)));
 const lines=String(text||'').split('\n').reduce((sum,line)=>sum+Math.max(1,Math.ceil(line.length/charsPerLine)),0);
 return Math.min(maxH,Math.max(minH,Math.round(lines*(fontSize*1.68)+padY)));
}

function makeFlowBar(items,startX,y,node,edge){
 const cards=[],wires=[];
 let x=startX;
 for(let i=0;i<items.length;i++){
  const it=items[i];
  const card=node(it.type??'rect',x,y,{w:it.w,h:44,name:it.name??it.text,color:it.color,text:it.text});
  cards.push(card);
  if(i>0)wires.push(edge(cards[i-1].id+'.right',card.id+'.left','visual'));
  x+=it.w+28;
 }
 return {cards,wires,endX:x-28};
}

export function buildPlcdevLessonBoard({circuitId,meta,props,lesson,node,edge,empty,kinds}){
 const scene=empty('电路研习 · '+(lesson?.title??meta.title));
 const [bw,bh]=kinds.circuitBench,[w3,h3]=kinds.circuit3d,[pw]=kinds.externalPlot;
 const has3d=Boolean(lesson?.has3d);
 const frames=[],cards=[],bubbles=[],edges=[];

 // --- Parse lesson sections cleanly so main board stays airy & scannable ---
 const guideParsed=splitSections(lesson?.guide??(meta.summary||''));
 const pitfallRe=/实战与易错点|单片机与\s*PLC\s*里用在哪/;
 const mainGuideSecs=guideParsed.sections.filter(s=>!pitfallRe.test(s.title));
 const pitfallSecs=guideParsed.sections.filter(s=>pitfallRe.test(s.title));
 const coreGuideText=[guideParsed.intro,...mainGuideSecs.map(formatSec)].filter(Boolean).join('\n\n')||(meta.summary||'');
 const pitfallText=pitfallSecs.map(formatSec).join('\n\n');

 const termsParsed=splitSections(lesson?.terms??'');
 const boardRefSecs=termsParsed.sections.filter(s=>/DevEBox|参考真板|原图对照/.test(s.title));
 const coreTermsSecs=termsParsed.sections.filter(s=>!/DevEBox|参考真板|原图对照/.test(s.title));
 const coreTermsText=[termsParsed.intro,...coreTermsSecs.map(formatSec)].filter(Boolean).join('\n\n');
 const boardRefText=boardRefSecs.map(formatSec).join('\n\n');

 const predictParsed=splitSections(lesson?.predict??'');
 const labCardSecs=predictParsed.sections.filter(s=>/实搭与示波器/.test(s.title));
 const mainPredictSecs=predictParsed.sections.filter(s=>!/实搭与示波器/.test(s.title));
 const predictText=[predictParsed.intro,...mainPredictSecs.map(formatSec)].filter(Boolean).join('\n\n');
 const labCardText=labCardSecs.map(formatSec).join('\n\n');

 const stepsParsed=splitSections(lesson?.steps??'');
 const ltTipSecs=stepsParsed.sections.filter(s=>/LTspice\s*复核提示/.test(s.title));
 const caseSecs=stepsParsed.sections.filter(s=>/实战案例/.test(s.title));
 const coreStepsSecs=stepsParsed.sections.filter(s=>!/LTspice\s*复核提示|实战案例/.test(s.title));
 const coreStepsText=[stepsParsed.intro,...coreStepsSecs.map(formatSec)].filter(Boolean).join('\n\n');
 const caseText=caseSecs.map(formatSec).join('\n\n');
 const ltTipText=ltTipSecs.map(formatSec).join('\n\n');

 // --- Geometry constants ---
 const pad=24;
 const frameGap=32;
 const benchToSubGap=76;
 const benchH=Math.max(bh,492);
 const leftFrameX=24,leftFrameW=496,leftInnerX=leftFrameX+pad,leftCardW=leftFrameW-pad*2;
 const rightFrameX=leftFrameX+leftFrameW+frameGap;
 const benchX=rightFrameX+pad;
 const rightSubX=benchX+bw+benchToSubGap;
 const rightInnerW=bw+benchToSubGap+Math.max(has3d?w3:0,pw);
 const rightFrameW=rightInnerW+pad*2;
 const totalW=rightFrameX+rightFrameW-24;

 // --- Row 1: Hero Title Banner + Core LaTeX Formula ---
 const titleW=Math.min(740,Math.round(totalW*0.44));
 const header=node('rect',24,20,{
  w:titleW,h:108,name:'课程目标与路线',color:'#eff6ff',
  text:(lesson?.title??meta.title)+'\n核心问题：'+(lesson?.goal??meta.summary??'')
 });
 cards.push(header);
 if(lesson?.latex){
  cards.push(node('formula',24+titleW+22,20,{w:totalW-titleW-22,h:108,name:'核心数学公式',color:'#0f172a',latex:lesson.latex}));
 }

 // --- Row 1.5: Visual 4-Step Study Flow Strip ---
 const flowY=146;
 const flow=makeFlowBar([
  {type:'ellipse',w:238,color:'#eff6ff',text:'① 读直觉与电路怎么走'},
  {type:'rect',w:218,color:'#fefce8',text:'② 黄便签先写盲预测'},
  {type:'rect',w:278,color:'#f0fdfa',text:'③ 点 LTspice 原理图切探针'},
  {type:'ellipse',w:296,color:'#f5f3ff',text:'④ 下方自测 · 悬浮绿气泡对答案'}
 ],24,flowY,node,edge);
 cards.push(...flow.cards);
 edges.push(...flow.wires);
 bubbles.push(node('callout',flow.endX+20,flowY+2,{
  name:'白板使用小贴士',tone:'note',color:'#2563eb',collapsed:true,
  text:'• 彩色圆角小气泡：鼠标悬浮即可展开看术语、易错点、LTspice 提示与参考解析；点击气泡内图钉可固定展开为卡片。\n• LTspice 实算：点击原理图上的节点 V(...) 或元件 I(...) 可零重跑切换示波器探针；改参数后点击「用 LTspice 运行」重新实算。\n• 手写推演：按 B 切换手写笔，在留白便签或原图上画电流路径。'
 }));

 // --- Row 2: Main Workbench Stage (Zone 1 Concept/Predict + Zone 2 LTspice Lab) ---
 const row2Y=212;
 const innerTopY=row2Y+76;

 // Left Zone 1 contents: Core Guide + Yellow Blind Prediction Sticky + Mint Scratchpad Sticky
 const guideH=estimateH(coreGuideText,leftCardW,15,52,174,380);
 const guideCard=node('sticky',leftInnerX,innerTopY,{w:leftCardW,h:guideH,name:'原理导学 · 核心直觉',color:'#f8fafc',text:coreGuideText});
 cards.push(guideCard);

 const predictY=innerTopY+guideH+20;
 const predictH=estimateH(predictText||'先写下你的预测，再到右侧 LTspice 实验台验证。',leftCardW,15,52,148,250);
 const predictCard=node('sticky',leftInnerX,predictY,{w:leftCardW,h:predictH,name:'先盲预测 · 再动参数',color:'#fefce8',text:predictText||'先在下方写下盲预测，再运行右侧 LTspice 电路核对。'});
 cards.push(predictCard);

 const scratchY=predictY+predictH+20;
 const scratchH=172;
 const scratchCard=node('sticky',leftInnerX,scratchY,{
  w:leftCardW,h:scratchH,name:'手写推演与预测区',color:'#f0fdfa',
  text:'【手写留白】按 B 切手写笔，在这里画电流流向、标电压高低，或写下你的猜想理由。'
 });
 cards.push(scratchCard);

 // Right Zone 2 contents: LTspice .asc Bench + Optional 3D + Oscilloscope
 const bench=node('circuitBench',benchX,innerTopY,{w:bw,h:benchH,name:meta.title,circuitId,...props,ltspice:true,time:0,selectedPart:''});
 cards.push(bench);
 let rightContentBottom=innerTopY+benchH;
 if(has3d){
  const view3d=node('circuit3d',rightSubX,innerTopY,{w:w3,h:h3,name:'3D · '+(meta.short??meta.title),circuitId,params:props.params,ltspice:true,time:0,selectedPart:'',showTags:true});
  const scopeY=innerTopY+h3+26;
  const scopeH=440;
  const scope=node('externalPlot',rightSubX,scopeY,{w:pw,h:scopeH,name:'LTspice 波形 · '+(meta.short??meta.title)});
  cards.push(view3d,scope);
  edges.push(edge(bench.id+'.state',view3d.id+'.state','data'),edge(bench.id+'.series',scope.id+'.seriesA','data'));
  rightContentBottom=Math.max(rightContentBottom,scopeY+scopeH);
 }else{
  const scopeH=Math.max(492,benchH);
  const scope=node('externalPlot',rightSubX,innerTopY,{w:pw,h:scopeH,name:'LTspice 波形 · '+(meta.short??meta.title)});
  cards.push(scope);
  edges.push(edge(bench.id+'.series',scope.id+'.seriesA','data'));
  rightContentBottom=Math.max(rightContentBottom,innerTopY+scopeH);
 }

 const leftContentBottom=scratchY+scratchH;
 const row2H=Math.max(leftContentBottom,rightContentBottom)-row2Y+pad;

 frames.push(
  node('frame',leftFrameX,row2Y,{w:leftFrameW,h:row2H,name:'分区一 · 原理直觉与盲预测',color:'#2563eb',style:'dashed',text:'① 原理直觉与盲预测\n悬浮卡片右上角小气泡，按需展开术语、易错点与实搭提示'}),
  node('frame',rightFrameX,row2Y,{w:rightFrameW,h:row2H,name:'分区二 · LTspice 实算实验台',color:'#0d9488',style:'solid',text:'② LTspice 实算实验台 · 点击原理图节点切探针\n已附权威 .asc 矢量图与核验快照；改参后点击「用 LTspice 运行」实算'})
 );

 // Pin Figma hover bubbles cleanly in Zone 1 & Zone 2 header bars (zero overlap with card text)
 let z1BubbleX=leftFrameX+leftFrameW-pad-40;
 if(coreTermsText){
  bubbles.push(node('callout',z1BubbleX,row2Y+14,{name:'核心术语与模型边界',tone:'note',color:'#2563eb',collapsed:true,text:coreTermsText}));
  z1BubbleX-=48;
 }
 if(pitfallText){
  bubbles.push(node('callout',z1BubbleX,row2Y+14,{name:'实战与易错点',tone:'warn',color:'#d97706',collapsed:true,text:pitfallText}));
  z1BubbleX-=48;
 }
 if(labCardText){
  bubbles.push(node('callout',z1BubbleX,row2Y+14,{name:'实搭与测量实验卡',tone:'question',color:'#7c3aed',collapsed:true,text:labCardText}));
 }
 let z2BubbleX=rightFrameX+rightFrameW-pad-40;
 if(ltTipText){
  bubbles.push(node('callout',z2BubbleX,row2Y+14,{name:'LTspice 复核提示',tone:'note',color:'#2563eb',collapsed:true,text:ltTipText}));
  z2BubbleX-=50;
 }
 if(boardRefText){
  bubbles.push(node('callout',z2BubbleX,row2Y+14,{name:'真板原图对照 · DevEBox',tone:'ok',color:'#0d9488',collapsed:true,text:boardRefText}));
 }

 // --- Chapter Divider between Lab Stage & Derivation/Quiz Stage ---
 const row2Bottom=row2Y+row2H;
 if(lesson){
  const divY=row2Bottom+24;
  cards.push(node('divider',24,divY,{w:totalW,h:36,name:'章节分割线',color:'#64748b',text:'推导演算 · 独立自测 · 悬浮气泡核对解析'}));

  // --- Row 3: Zone 3 Worked Derivation + Zone 4 Self-Check Quiz & Hover Answer Bubble ---
  const row3Y=divY+58;
  const r3InnerY=row3Y+72;
  const z3X=24;
  const z3W=caseText?Math.round(totalW*0.56):Math.round(totalW*0.50);
  const z4X=z3X+z3W+frameGap;
  const z4W=totalW-z3W-frameGap;

  // Zone 3 contents: Worked steps (+ distinct Engineering Case sticky when F01-F08 provides one)
  let z3Bottom=r3InnerY;
  if(caseText){
   const stepW=Math.round((z3W-pad*2-20)*0.52);
   const caseW=z3W-pad*2-20-stepW;
   const stepH=estimateH(coreStepsText,stepW,15,52,246,480);
   const caseH=estimateH(caseText,caseW,15,52,246,480);
   const colH=Math.max(stepH,caseH);
   cards.push(
    node('sticky',z3X+pad,r3InnerY,{w:stepW,h:colH,name:'固定算例 · 分步推导',color:'#f8fafc',text:coreStepsText}),
    node('sticky',z3X+pad+stepW+20,r3InnerY,{w:caseW,h:colH,name:'工程实战案例',color:'#eff6ff',text:caseText})
   );
   z3Bottom=r3InnerY+colH;
  }else{
   const stepW=z3W-pad*2;
   const stepH=estimateH(coreStepsText,stepW,15,52,246,480);
   cards.push(node('sticky',z3X+pad,r3InnerY,{w:stepW,h:stepH,name:'固定算例 · 分步推导',color:'#f8fafc',text:coreStepsText}));
   z3Bottom=r3InnerY+stepH;
  }

  // Zone 4 contents: Self-Check Quiz + Spoiler-free Hint Card -> Emerald Hover Answer Bubble
  const hintW=218;
  const quizW=z4W-pad*2-hintW-22;
  const quizH=estimateH(lesson.quiz,quizW,15,52,246,480);
  const quizCard=node('sticky',z4X+pad,r3InnerY,{w:quizW,h:quizH,name:'推导自测与设计答辩（先做再核对）',color:'#fefce8',text:lesson.quiz});
  const answerHint=node('sticky',z4X+pad+quizW+22,r3InnerY,{
   w:hintW,h:150,name:'核对解析指引',color:'#f0fdfa',
   text:'写完左侧自测后再核对：\n\n悬浮下方绿色小气泡展开「参考解析与避坑核对」，点图钉可常驻展开。'
  });
  const answerBubble=node('callout',z4X+pad+quizW+22+Math.round((hintW-40)/2),r3InnerY+182,{
   name:'参考解析与避坑核对',tone:'ok',color:'#0d9488',collapsed:true,
   text:'【参考解析与避坑核对】\n\n'+lesson.answers
  });
  cards.push(quizCard,answerHint);
  bubbles.push(answerBubble);
  edges.push(edge(answerHint.id+'.bottom',answerBubble.id+'.top','visual'));

  const z4Bottom=Math.max(r3InnerY+quizH,r3InnerY+248);
  const row3H=Math.max(z3Bottom,z4Bottom)-row3Y+pad;

  frames.push(
   node('frame',z3X,row3Y,{w:z3W,h:row3H,name:'分区三 · 固定算例与分步推导',color:'#4f46e5',style:'dashed',text:'③ 固定算例 · 分步推导\n边对照上方 LTspice 波形，边核对每一步物理含义与数量级'}),
   node('frame',z4X,row3Y,{w:z4W,h:row3H,name:'分区四 · 推导自测与答辩',color:'#d97706',style:'dashed',text:'④ 推导自测与设计答辩\n先独立给出判断与计算，再悬浮绿色气泡核对解析'})
  );
 }

 // Layer order: background frames first -> content cards & instruments -> Figma hover bubbles on top
 scene.nodes.push(...frames,...cards,...bubbles);
 scene.edges.push(...edges);
 scene.viewport={x:24,y:18,zoom:0.68};
 return scene;
}

export async function buildPlcdevReaderBoard({readerBoard,node,edge,empty}){
 const scene=empty(readerBoard.title);
 const frames=[],cards=[],bubbles=[],edges=[];
 const pad=24;
 const multiTopic=readerBoard.topics.length>1;

 // Load embedded high-res schematic PNG(s) first so we know exact width/height for balanced framing
 const imgLoaded=[];
 let imgRowW=0,imgRowH=0;
 for(const img of readerBoard.images){
  const dataUrl=await fetchPngDataUrl(img.url);
  imgLoaded.push({...img,dataUrl});
  imgRowW+=(imgRowW?28:0)+img.w;
  imgRowH=Math.max(imgRowH,img.h);
 }

 const imgFrameW=imgRowW+pad*2;
 const sideW=504;
 const totalW=multiTopic?imgFrameW+30+sideW:Math.max(imgFrameW,1360);

 // --- Row 1: Hero Banner + 4-Step Schematic Reading Flow ---
 const banner=node('rect',24,20,{
  w:totalW,h:98,name:'真板原理图研读指南',color:'#eff6ff',
  text:readerBoard.title+'\n'+readerBoard.subtitle
 });
 cards.push(banner);

 const flowY=136;
 const flow=makeFlowBar([
  {type:'ellipse',w:236,color:'#eff6ff',text:'① 滚轮放大高清原图'},
  {type:'rect',w:236,color:'#fefce8',text:'② 按 B 手写圈画网络走线'},
  {type:'rect',w:256,color:'#fffbeb',text:'③ 区分图纸事实 vs 查手册'},
  {type:'ellipse',w:290,color:'#f0fdfa',text:'④ 悬浮卡片右上绿气泡对答案'}
 ],24,flowY,node,edge);
 cards.push(...flow.cards);
 edges.push(...flow.wires);

 // --- Row 2: Zone 1 High-Res Schematic Frame (+ Right-side Scratchpad & Quiz Overview for multi-topic DevEBox!) ---
 const imgFrameY=202;
 const imgInnerY=imgFrameY+68;
 let imgX=24+pad;
 for(const img of imgLoaded){
  cards.push(node('image',imgX,imgInnerY,{w:img.w,h:img.h,name:img.name,src:img.dataUrl}));
  imgX+=img.w+28;
 }
 const imgFrameH=imgRowH+68+pad;
 frames.push(node('frame',24,imgFrameY,{
  w:imgFrameW,h:imgFrameH,name:'分区一 · 高清真板原理图',color:'#0d9488',style:'solid',
  text:'① 高清真板原理图区 · 滚轮缩放细节，按 B 切手写笔直接在原图上圈画信号流'
 }));

 const quizText=readerBoard.topics.map(t=>t.quiz).join('\n\n');
 const answerText='【读图参考答案总览 · 建议独立判断后再看】\n\n'+readerBoard.topics.map(t=>t.answer).join('\n\n');

 if(multiTopic){
  // Place Zone 3 (Scratchpad + Quiz Overview + Answer Bubble) right beside the DevEBox schematic!
  const sideX=24+imgFrameW+30;
  const sideInnerW=sideW-pad*2;
  const scratchH=210;
  const quizH=Math.max(260,imgFrameH-68-pad-scratchH-20);
  cards.push(
   node('sticky',sideX+pad,imgInnerY,{
    w:sideInnerW,h:scratchH,name:'读图手写追踪笔记',color:'#fefce8',
    text:'【手写追踪区】按 B 切手写笔，记录待查信号的完整网络名与芯片引脚号，区分「图纸直接给出」与「须查数据手册/固件」。'
   }),
   node('sticky',sideX+pad,imgInnerY+scratchH+20,{w:sideInnerW,h:quizH,name:'读图自测题总览（先独立判断）',color:'#fffbeb',text:quizText})
  );
  bubbles.push(node('callout',sideX+sideW-pad-40,imgFrameY+14,{
   name:'参考解析总览 · 悬浮查看',tone:'ok',color:'#0d9488',collapsed:true,text:answerText
  }));
  frames.push(node('frame',sideX,imgFrameY,{
   w:sideW,h:imgFrameH,name:'分区三 · 手写追踪与自测总览',color:'#d97706',style:'dashed',
   text:'③ 手写追踪与自测总览\n写完判断后，悬浮右上角绿色气泡核对全题解析'
  }));
 }

 // --- Chapter Divider ---
 const divY=imgFrameY+imgFrameH+24;
 cards.push(node('divider',24,divY,{w:totalW,h:36,name:'读图任务分割线',color:'#64748b',text:'模块拆解任务 · 每张卡片右上角绿气泡内含自测题与解析'}));

 // --- Row 3: Zone 2 Topic Stickies (full width 3-col grid for DevEBox, or 2-zone side-by-side for single-topic Back2School) ---
 const topicsFrameY=divY+56;
 const topicsInnerY=topicsFrameY+70;
 const cols=multiTopic?3:1;
 const cardGap=26;
 const z2W=multiTopic?totalW:Math.round(totalW*0.60);
 const cardW=Math.floor((z2W-pad*2-(cols-1)*cardGap)/cols);
 const palette=['#f8fafc','#eff6ff','#f0fdfa','#f5f3ff'];
 const rowHeights=[];
 readerBoard.topics.forEach((t,i)=>{
  const r=Math.floor(i/cols);
  const h=estimateH(t.body,cardW,15,56,226,400);
  rowHeights[r]=Math.max(rowHeights[r]??0,h);
 });
 const rowTops=[topicsInnerY];
 for(let r=1;r<rowHeights.length;r++)rowTops[r]=rowTops[r-1]+rowHeights[r-1]+cardGap;

 let maxTopicBottom=topicsInnerY;
 readerBoard.topics.forEach((t,i)=>{
  const col=i%cols,row=Math.floor(i/cols);
  const x=24+pad+col*(cardW+cardGap),y=rowTops[row],h=rowHeights[row];
  const color=palette[i%palette.length];
  cards.push(node('sticky',x,y,{w:cardW,h,name:`${t.num} · ${t.short} · ${t.tag}`,color,text:t.body}));
  bubbles.push(node('callout',x+cardW-24,y-18,{
   name:`自测与解析 · ${t.num} ${t.short}`,tone:'ok',color:'#0d9488',collapsed:true,
   text:t.quiz+'\n\n── 参考解析 ──\n'+t.answer
  }));
  maxTopicBottom=Math.max(maxTopicBottom,y+h);
 });

 let row3H=maxTopicBottom-topicsFrameY+pad;
 if(!multiTopic){
  const z3X=24+z2W+30;
  const z3W=totalW-z2W-30;
  const z3InnerW=z3W-pad*2;
  const scratchH=172;
  const quizH=estimateH(quizText,z3InnerW,15,52,182,360);
  cards.push(
   node('sticky',z3X+pad,topicsInnerY,{
    w:z3InnerW,h:scratchH,name:'读图手写追踪笔记',color:'#fefce8',
    text:'【手写追踪区】按 B 切手写笔，记录待查信号的完整网络名与芯片引脚号，区分「图纸直接给出」与「须查数据手册/固件」。'
   }),
   node('sticky',z3X+pad,topicsInnerY+scratchH+20,{w:z3InnerW,h:quizH,name:'读图自测题总览（先独立判断）',color:'#fffbeb',text:quizText})
  );
  bubbles.push(node('callout',z3X+z3W-pad-40,topicsFrameY+14,{
   name:'参考解析总览 · 悬浮查看',tone:'ok',color:'#0d9488',collapsed:true,text:answerText
  }));
  row3H=Math.max(row3H,topicsInnerY+scratchH+20+quizH-topicsFrameY+pad);
  frames.push(node('frame',z3X,topicsFrameY,{
   w:z3W,h:row3H,name:'分区三 · 手写追踪与自测总览',color:'#d97706',style:'dashed',
   text:'③ 手写追踪与自测总览\n写完判断后，悬浮右上角绿色气泡核对全题解析'
  }));
 }

 frames.push(node('frame',24,topicsFrameY,{
  w:z2W,h:row3H,name:'分区二 · 分题读图导览',color:'#2563eb',style:'dashed',
  text:'② 分题读图导览 · 按电路模块逐一追线\n每张卡片右上角的绿色气泡内含该题自测与参考解析'
 }));

 scene.nodes.push(...frames,...cards,...bubbles);
 scene.edges.push(...edges);
 scene.viewport={x:24,y:18,zoom:0.66};
 return scene;
}
