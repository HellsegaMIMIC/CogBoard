// Real browser UI validation. No write by test-only interfaces, no expected
// output injected into the application. window.mathboard.read/state only observe.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const root=join(import.meta.dirname,'..');
const app=join(root,'app');
const {chromium}=createRequire(join(app,'package.json'))('playwright');
const tmp=await mkdtemp(join(tmpdir(),'mb142-T1-T5-'));
const viewport={width:Number(process.env.MB_TEST_WIDTH||1366),height:Number(process.env.MB_TEST_HEIGHT||768)};
const out=process.argv[2]??join(root,'evidence142','standalone-T1-T5');
const requested=(process.env.MB_TEST_TOOLS||'T4,T1,T2,T3,T5').split(',');
await mkdir(out,{recursive:true});
const proc=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'142-ui-standalone-'+process.pid,TMPDIR:tmp},stdio:['ignore','pipe','pipe']});
const errors=[],checks=[],log=[],shots=[];
const startedAt=new Date().toISOString();
proc.stderr.on('data',d=>log.push(String(d)));
let browser,context,page,currentTool,browserVersion,origin,failCount=0;
try{
  origin=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Timed out starting MathBoard')),16000);
    proc.once('error',reject);
    proc.once('exit',code=>reject(Error('mathboard service exited '+code)));
    createInterface({input:proc.stdout}).on('line',line=>{
      log.push(line);
      const m=line.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if(m){clearTimeout(timer);resolve(m[0]);}
    });
  });
  const chrome=process.env.CHROMIUM_PATH;
  browser=await chromium.launch({...(chrome?{executablePath:chrome}:{}),args:['--no-sandbox','--disable-background-networking']});
  browserVersion=browser.version();
  context=await browser.newContext({viewport});
  page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  const ready=()=>page.waitForFunction(()=>!!window.mathboard?.read()?.docId&&document.getElementById('title').value!=='',null,{timeout:12000});
  const read=()=>page.evaluate(()=>window.mathboard.read());
  const results=()=>page.evaluate(()=>window.mathboard.state().nodes);
  const result=async id=>{const n=(await results()).find(n=>n.id===id); assert(n?.value,n?.error??'no value '+id);return n.value;};
  const byID=(id)=>page.locator('.node[data-id="'+id+'"]');
  const assertSaved=()=>page.waitForFunction(()=>document.querySelector('#status')?.dataset?.state==='ok');
  const toolbar=(action)=>page.locator('#'+action);
  const shot=async name=>{await page.screenshot({path:join(out,name+'.png')});shots.push(name+'.png');};
  const button=(box,action,suffix='')=>box.locator('button[data-atg="'+action+'"]'+suffix);
  const openAncestors=async loc=>{
    const all=await loc.evaluate(el=>{
      const ids=[];
      for(let d=el.parentElement;d;d=d.parentElement)
        if(d.matches('details[data-detail]'))ids.unshift(d.getAttribute('data-detail'));
      return ids;
    });
    const box=loc.page().locator('.node.selected .atg-scroll');
    for(const id of all){
      const details=(await box.count()===1?box:page.locator('.node[data-atg="'+currentTool+'"] .atg-scroll').first())
        .locator('details[data-detail="'+id.replaceAll('"','\\"')+'"]');
      if((await details.getAttribute('open'))===null)await details.locator(':scope > summary').click();
    }
  };
  const draft=async(box,key,value)=>{
    const text=box.locator('textarea[data-draft="'+key+'"]');
    await openAncestors(text);await text.fill(JSON.stringify(value));
    await button(box,'applyValue','[data-key="'+key+'"]').click();
  };
  const clickInside=async(box,action,extra='')=>{
    const loc=button(box,action,extra);await openAncestors(loc);await loc.click();
  };
  const auxField=async(box,action,extra,v)=>{
    const field=box.locator('input[data-atg="'+action+'"]'+extra);
    await openAncestors(field);await field.fill(String(v));await field.press('Tab');
  };
  const checkMetrics=r=>[r.perimeter,r.area,r.diameter];
  const matrixA=[[1,2],[3,4]],matrixB=[[0,1],[1,0]];
  const setups={
    T4:async(id,box)=>{
      assert.deepEqual(await box.locator('[data-measure]').allTextContents(),['0','0','0']);
      assert.doesNotMatch(await box.innerText(),/成本|档数|比特|橡皮筋/);
      await shot('01-T4-empty-neutral');
      const points=[[0,0],[3,0],[3,4],[0,4],[1,1]].map(([x,y],i)=>({id:'P'+(i+1),x,y}));
      await draft(box,'points',points);
      const r=await result(id);
      assert.deepEqual(checkMetrics(r),[14,12,5]);
      assert.deepEqual(r.lengths,[3,4,3,4]);assert.equal(r.cost,undefined);
      assert.deepEqual(await box.locator('[data-measure]').allTextContents(),['14','12','5']);
      assert.equal(await box.locator('svg[data-hull] circle[data-point]').count(),5);
      // Keyboard handle edit and reversal, independently of batch input.
      const inner=box.locator('[data-point="4"]');
      await inner.focus();await inner.press('ArrowRight');
      assert.notEqual((await result(id)).points[4].x,1);
      await toolbar('undo').click();
      assert.equal((await result(id)).points[4].x,1);
      return {steps:'添加 T4 → 批量输入矩形四角和内点 → 内点键盘右移 → 撤销',expected:{perimeter:14,area:12,diameter:5,lengths:[3,4,3,4],cost:'不存在'},actual:{perimeter:r.perimeter,area:r.area,diameter:r.diameter,lengths:r.lengths,cost:'不存在'}};
    },
    T1:async(id,box)=>{
      const tensor={axes:['设备','时刻','通道'],shape:[2,3,4],values:Array.from({length:24},(_,i)=>100*Math.floor(i/12)+10*(Math.floor(i/4)%3)+i%4)};
      await draft(box,'tensor',tensor);
      await button(box,'tensorCell','[data-index="1,2,3"]').click();
      assert.equal((await result(id)).value,123);
      await clickInside(box,'rotate');
      const r=await result(id);
      assert.deepEqual(r.focus,[1,2,3]);assert.equal(r.value,123);assert.equal(r.matrix[r.row][r.col],123);
      assert.notDeepEqual(r.order,tensor.axes);
      const uiView=box.locator('button[data-atg="tensorView"][data-key="layers"]');
      await uiView.click();
      assert.deepEqual((await result(id)).focus,[1,2,3]);
      const cell=box.locator('.au-layers g[data-index="1,2,3"]');
      assert.equal(await cell.getAttribute('aria-pressed'),'true');
      const beforeX=await cell.locator('circle').getAttribute('cx');
      const angle=box.locator('input[data-atg="tensorAngle"]');
      await angle.focus();await angle.press('ArrowRight');
      assert.notEqual(await cell.locator('circle').getAttribute('cx'),beforeX);
      await shot('T1-layers-original-123');
      const next=box.locator('.au-layers g[data-index="1,2,2"]');
      await next.focus();await next.press('Enter');
      const after=await result(id);assert.equal(after.value,122);
      await box.locator('button[data-atg="tensorView"][data-key="table"]').click();
      assert.deepEqual((await result(id)).focus,[1,2,2]);
      return {steps:'添加 T1 → 填 2×3×4 设备数据 → 选 123 → 轮换轴 → 切层图后旋转 → 键盘选 122 → 回表格',expected:{focus:[1,2,3],value:123,after:122},actual:{focus:r.focus,value:r.value,order:r.order,after:after.value}};

    },
    T2:async(id,box)=>{
      await clickInside(box,'addPort');await clickInside(box,'addPort');await clickInside(box,'shareAll');
      const r2=await result(id);assert.equal(r2.nonzero,2);
      const middle=button(box,'unbind','[data-i="1"]');
      await middle.click();
      const r4=await result(id);assert.equal(r4.nonzero,4);
      await clickInside(box,'unbindAll');const r8=await result(id);assert.equal(r8.nonzero,8);
      await clickInside(box,'shareAll');
      await auxField(box,'domain','',4);
      const r=await result(id);assert.deepEqual([r.nonzero,r.count],[4,64]);
      return {steps:'添加 T2 → 补齐 3 端 → 全共享 → 解绑中端 → 全独立 → 重绑改四档',expected:[2,4,8,[4,64]],actual:[r2.nonzero,r4.nonzero,r8.nonzero,[r.nonzero,r.count]]};
    },
    T3:async(id,box)=>{
      await draft(box,'left',matrixA);await draft(box,'right',matrixB);
      const from=box.locator('g[data-atg="leg"][data-key="0"][data-i="1"] circle');
      const to=box.locator('g[data-atg="leg"][data-key="1"][data-i="0"] circle');
      await from.scrollIntoViewIfNeeded();await to.scrollIntoViewIfNeeded();
      const [a,b]=[await from.boundingBox(),await to.boundingBox()];
      assert(a&&b,'two interactive SVG legs are visible');
      await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
      await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:12});
      assert.equal(await box.locator('.au-draft-wire').count(),1);
      await page.mouse.up();
      const r=await result(id);assert.deepEqual(r.matrix,[[2,1],[4,3]]);
      await clickInside(box,'unwire','[data-i="0"]');
      const detached=await result(id);
      assert.deepEqual(detached.shape,[2,2,2,2]);assert.deepEqual(detached.leftTensor,r.leftTensor);
      await toolbar('undo').click();assert.deepEqual((await result(id)).matrix,[[2,1],[4,3]]);
      return {steps:'添加 T3 → 输入两矩阵 → 接 A:j 与 B:i → 断线 → 撤销恢复',expected:{matrix:[[2,1],[4,3]],shapeAfterDetach:[2,2,2,2]},actual:{matrix:r.matrix,shapeAfterDetach:detached.shape},trace:r.terms};
    },
    T5:async(id,box)=>{
      await draft(box,'tensor',{axes:['通道'],shape:[2],values:[3,5]});
      await draft(box,'matrix',matrixB);
      const r=await result(id);assert.deepEqual(r.tensor.values,[5,3]);
      const slider=box.locator('input[data-atg="progress"]');
      await slider.focus();await slider.press('Home');
      const initial=await result(id);assert.deepEqual(initial.tensor.values,[3,5]);assert.equal(initial.progress,0);
      for(let i=0;i<5;i++){await slider.focus();await slider.press('ArrowRight');}
      const next=await result(id);assert.equal(next.progress,.25);
      assert.deepEqual(next.tensor.values,[3.5,4.5]);
      assert.deepEqual(next.maps[0].matrix,[[.75,.25],[.25,.75]]);
      assert.match(await box.innerText(),/当前应用 M\(t\) = \[\[0\.75, 0\.25\], \[0\.25, 0\.75\]\]/);
      await shot('T5-actual-interpolation');
      await slider.focus();await slider.press('End');
      assert.deepEqual((await result(id)).tensor.values,[5,3]);
      return {steps:'添加 T5 → 录入通道向量和交换矩阵 → 滑杆 0、1/4、1 → 检查输出及实际应用矩阵',expected:{end:[5,3],quarter:[3.5,4.5]},actual:{end:r.tensor.values,quarter:next.tensor.values,appliedMatrix:next.maps[0].matrix}};

    }
  };
  await page.goto(origin);await ready();
  for(const tool of requested){
    currentTool=tool;
    try{
      const before=await read();
      await toolbar('docs').click();await page.locator('#pop #new').click();
      await page.waitForFunction(id=>window.mathboard.read().docId!==id,before.docId);
      assert.equal((await read()).nodes.length,0);
      await toolbar('moreTools').click();
      await page.locator('#toolSearch').fill(tool);
      await page.locator('#pop [data-atg-create="'+tool+'"]:visible').click();
      await page.waitForFunction(t=>window.mathboard.read().nodes.some(n=>n.tool===t),tool);
      const board=await read(),id=board.nodes[0].id,box=byID(id);
      assert.equal(board.nodes.length,1);assert.equal(board.nodes[0].tool,tool);
      await box.locator('.atg-scroll').waitFor();
      assert.equal(await box.locator('details[data-detail="guide"]').count(),0);
      assert.equal(await box.getByRole('link',{name:'工具用法 ↗'}).count(),1);
      const report=await setups[tool](id,box);
      await box.locator('.atg-scroll').evaluate(el=>el.scrollTop=0);
      await shot(tool+'-standalone');
      const original=await result(id);
      await box.locator('.node-title').click();await page.keyboard.press('Control+d');
      const duplicate=(await read()).nodes.find(n=>n.id!==id);
      assert.equal(duplicate.tool,tool);
      assert.deepEqual(await result(duplicate.id),original);
      await toolbar('undo').click();assert.equal((await read()).nodes.length,1);
      await assertSaved();await page.reload();await ready();
      await page.waitForFunction(id=>window.mathboard.read().docId===id,board.docId);
      assert.deepEqual(await result(id),original);
      checks.push({case:tool+'A',status:'通过',...report,copy:true,undo:true,coldReload:true,noEmbeddedGuide:true,screenshot:tool+'-standalone.png'});
      console.log(tool+'A PASSED');
    }catch(err){
      failCount++;
      await shot(tool+'-failure').catch(()=>{});
      const toast=await page.locator('#toast').textContent().catch(()=>null);
      checks.push({case:tool+'A',status:'失败',error:String(err.stack),toast});
      console.error(tool+'A',String(err.stack),toast);
      await page.reload().catch(()=>{});await ready().catch(()=>{});
    }
  }
  if(errors.length){failCount++;console.error('Browser errors:',errors);}
}finally{
  await writeFile(join(out,'results.json'),JSON.stringify({platform:process.platform,node:process.version,browserVersion,viewport,startedAt,
    finishedAt:new Date().toISOString(),appOrigin:origin,requested,checks,shots,errors},null,2)+'\n');
  await writeFile(join(out,'service.log'),log.join('\n')+'\n');
  await browser?.close();
  proc.kill();
  await rm(tmp,{recursive:true,force:true}).catch(()=>{});
  if(failCount)process.exitCode=1;
}
