// Chrome via Playwright; all writes through public app controls (no storage or
// test-only mutation). Read native graph values for precise numeric assertions.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const root=join(import.meta.dirname,'..');
const app=join(root,'app');
const {chromium}=createRequire(join(app,'package.json'))('playwright');
const viewport={width:Number(process.env.MB_TEST_WIDTH||1366),height:Number(process.env.MB_TEST_HEIGHT||768)};
const out=resolve(process.argv[2]||join(root,'evidence142','standalone-T6-T9'));
const requested=(process.env.MB_TEST_TOOLS||'T6,T7,T8,T9,R1').split(',');
const tmp=await mkdtemp(join(tmpdir(),'mb142-proof-chrome-'));
await mkdir(out,{recursive:true});
const proc=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'142-ui-proof',TMPDIR:tmp},stdio:['ignore','pipe','pipe']});
const errors=[],results=[],serverLog=[];
proc.stderr.on('data',d=>serverLog.push(String(d)));
const startedAt=new Date().toISOString();
let browser,context,p,url;
try{
  url=await new Promise((res,rej)=>{
    const timer=setTimeout(()=>rej(Error('Local service timeout')),16000);
    proc.once('error',rej);
    proc.once('exit',code=>rej(Error('Local service exited '+code)));
    createInterface({input:proc.stdout}).on('line',line=>{
      serverLog.push(line);
      const url=line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      if(url){clearTimeout(timer);res(url);}
    });
  });
  const chrome=process.env.CHROMIUM_PATH;
  browser=await chromium.launch({...(chrome?{executablePath:chrome}:{}),args:['--no-sandbox','--disable-background-networking']});
  context=await browser.newContext({viewport});
  p=await context.newPage();
  p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push('Unexpected outbound '+new URL(r.url()).origin);});
  const ready=()=>p.waitForFunction(()=>!!window.mathboard?.read()?.docId,null,{timeout:12000});
  const status=()=>p.locator('#status[data-state=ok]').waitFor();
  const read=()=>p.evaluate(()=>window.mathboard.read());
  const show=id=>p.locator('.node[data-id="'+id+'"]');
  const value=async id=>{
    const n=await p.evaluate(i=>window.mathboard.state().nodes.find(node=>node.id===i),id);
    assert(n?.value,n?.error?.message??'Object '+id+' has no value');
    return n.value;
  };
  const menu=()=>p.getByRole('button',{name:'白板菜单',exact:true}).click();
  const undo=()=>p.locator('#undo').click();
  const note=async(name,resultsForStep)=>{
    await status();await p.mouse.move(1,1);
    const nameFile=name+'.png';
    await p.screenshot({path:join(out,nameFile)});
    return {image:nameFile,...resultsForStep};
  };
  const reveal=async loc=>{
    // Details, when present, must be opened by the learner in the same card.
    const ancestors=await loc.evaluate(el=>{
      const ids=[];for(let d=el.parentElement;d;d=d.parentElement)
        if(d.matches('details[data-detail]'))ids.unshift(d.getAttribute('data-detail'));
      return {ids,object:el.closest('.node')?.dataset.id};
    });
    for(const id of ancestors.ids) {
      const details=show(ancestors.object).locator('details[data-detail="'+id.replaceAll('"','\\"')+'"]');
      if(await details.getAttribute('open')===null)await details.locator(':scope > summary').click();
    }
  };
  const ctl=(id,action,suffix='')=>show(id).locator('[data-atg="'+action+'"]'+suffix).first();
  const control=async(id,action,suffix='')=>{
    const el=ctl(id,action,suffix);await reveal(el);return el;
  };
  const fill=async(id,action,v,suffix='')=>{
    const el=await control(id,action,suffix);
    await el.fill(String(v));await el.press('Tab');
  };
  const click=async(id,action,suffix='')=>(await control(id,action,suffix)).click();
  const draft=async(id,key,value)=>{
    const el=show(id).locator('textarea[data-draft="'+key+'"]');
    await reveal(el);await el.fill(JSON.stringify(value));await click(id,'applyValue','[data-key="'+key+'"]');
  };
  const zoomObject=async id=>{
    const el=show(id).locator('.node-title').first();await el.click();
    await p.locator('#locate').click();
  };
  const setConfig=async(id,changes)=>{
    await zoomObject(id);
    const props=p.locator('#right');
    if(await props.isHidden())await p.locator('#rightToggle').click();
    const advanced=props.locator('#atgAdvanced');
    if(await advanced.getAttribute('open')===null)await advanced.locator('summary').click();
    const ed=advanced.getByRole('textbox',{name:'表达工具 JSON'});
    const config=JSON.parse(await ed.inputValue());
    await ed.fill(JSON.stringify({...config,...changes},null,2));
    await advanced.getByRole('button',{name:'应用配置'}).click();
    if(await props.isVisible())await p.locator('#rightToggle').click();
  };
  const create=async tool=>{
    await status();const doc=(await read()).docId;
    await menu();await p.locator('#pop').getByRole('button',{name:'新建白板',exact:true}).click();
    await p.waitForFunction(id=>window.mathboard.read().docId!==id,doc);
    assert.deepEqual((await read()).nodes,[]);
    await p.locator('#moreTools').click();await p.locator('#toolSearch').fill(tool);await p.locator('#pop [data-atg-create="'+tool+'"]:visible').click();
    await p.locator('.node[data-atg="'+tool+'"]').waitFor();
    const s=await read();
    assert.equal(s.nodes.length,1);assert.equal(s.study,undefined);
    const id=s.nodes[0].id;
    assert.doesNotMatch(await show(id).innerText(),/换一题|查看参考解答|试一下 · 怎么算|预印本/);
    return id;
  };
  const persistence=async(id,file)=>{
    // Click application object header, duplicate by shortcut, undo, and use
    // committed save state as the precondition of reloading exactly once.
    await show(id).locator('.node-title').first().click();
    const before=await read(),v=await value(id);
    await p.keyboard.press('Control+d');
    const copied=(await read()).nodes.find(e=>e.id!==id);
    assert(copied);assert.deepEqual(copied.config,before.nodes[0].config);
    assert.deepEqual(await value(copied.id),v);
    await undo();
    assert.deepEqual((await read()).nodes,before.nodes);
    const pre=await note(file,{docId:before.docId,objectId:id});
    await p.reload();await ready();await status();
    assert.equal((await read()).docId,before.docId);
    assert.deepEqual((await read()).nodes,before.nodes);
    assert.deepEqual(await value(id),v);
    return pre;
  };
  const cutConditionWire=async edge=>{
    const line=p.locator('#wire .edge[data-id="'+edge+'"] path.hit');
    const point=await line.evaluate(path=>{
      const scale=path.getScreenCTM();
      for(let x=.05;x<.95;x+=.025){
        const pt=path.getPointAtLength(path.getTotalLength()*x).matrixTransform(scale);
        if(path.parentElement.contains(document.elementFromPoint(pt.x,pt.y)))return {x:pt.x,y:pt.y};
      }
      return null;
    });
    assert(point,'Condition link has no unoccluded hit point');
    await p.mouse.click(point.x,point.y);assert((await read()).selection.includes(edge));
    await p.keyboard.press('Delete');
  };
  await p.goto(url);await ready();await status();
  for(const name of requested) {
    try{
      if(name==='T6'){
        const id=await create(name);
        assert.equal((await value(id)).a.value,'0');
        await fill(id,'p',3);await fill(id,'q',3);await fill(id,'a','27/2');
        const m=await value(id);assert.equal(m.a.valuation,3);assert.equal(m.a.member,false);
        await fill(id,'a','0');assert.equal((await value(id)).a.valuation,'∞');await undo();
        await fill(id,'a','-27');assert.equal((await value(id)).a.member,true);await undo();
        await fill(id,'a','1/0');assert.equal((await value(id)).a.value,'27/2');
        await fill(id,'p',9);assert.equal((await value(id)).p,3);
        const saved=await persistence(id,'T6A-27-over-2');
        results.push({item:'T6A',status:'pass',steps:'空板插入；换素数、分数、零、负数；坏输入不提交；复制、撤销、保存、重开',expect:{valuation:3,lattice:false},actual:{valuation:m.a.valuation,lattice:m.a.member,...saved}});
      }else if(name==='T7'){
        const id=await create(name);
        await fill(id,'series','n','[data-key="left"]');await fill(id,'series','n^2','[data-key="right"]');await fill(id,'n',16);
        const sample=(await value(id)).current;
        assert.deepEqual([sample.left,sample.right],[16,256]);
        await fill(id,'series','n^2','[data-key="left"]');await fill(id,'series','2^n','[data-key="right"]');
        const view=await control(id,'seriesView');
        if(await view.evaluate(x=>x.tagName==='SELECT'))await view.selectOption('log2-over-n');
        else await click(id,'seriesView','[data-key="log2-over-n"]');
        const r=await value(id);assert.deepEqual([r.current.left,r.current.right],[.5,1]);
        const saved=await persistence(id,'T7A-algorithm-growth');
        results.push({item:'T7A',status:'pass',steps:'空板自填两条序列和 n；切换每项对数；复制、撤销、保存、重开',expect:[16,256,.5,1],actual:[sample.left,sample.right,r.current.left,r.current.right],...saved});
      }else if(name==='T8'){
        const id=await create(name);
        assert.equal((await value(id)).lower,null);
        // Update two arrays in one validated transaction to preserve shapes.
        const Y=show(id).locator('textarea[data-batch="Y"]'),Z=show(id).locator('textarea[data-batch="Z"]');
        await reveal(Y);await Y.fill(JSON.stringify([['17/4',1],[-2,2]]));await Z.fill(JSON.stringify([[4,1],['-3/2',2]]));
        await click(id,'batchArrays');await fill(id,'threshold','.6');
        const r=await value(id);assert.deepEqual(r.cells.map(x=>x.residual),['1/4','0','-1/2','0']);
        assert.equal(r.residualNorm,Math.sqrt(5)/4);assert.equal(r.thresholdOK,true);
        assert.doesNotMatch(await show(id).innerText(),/论文|单位线段/);
        await (await control(id,'operation')).selectOption('decomposition');
        const decomposed=await value(id);
        assert.deepEqual(decomposed.G,[['0','0'],['0','0']]);
        await (await control(id,'solve')).selectOption('Z');
        const solved=await value(id);assert.equal(solved.Z[0][0],'17/4');assert.equal(solved.residualNorm,0);
        await undo();await undo();
        assert.equal((await value(id)).operation,'difference');
        const saved=await persistence(id,'T8A-measurement-residual');
        results.push({item:'T8A',status:'pass',steps:'空白板添加残差对象；同时换成同形工程数据；切换到四项分解并验证反求及回退；复制、撤销、保存、重开',expect:{residual:['1/4','0','-1/2','0'],norm:Math.sqrt(5)/4},actual:{residual:r.cells.map(x=>x.residual),norm:r.residualNorm},...saved});
      }else if(name==='T9'){
        const id=await create(name);
        const blank=await value(id);assert.deepEqual(blank.nodes,[]);assert.deepEqual(blank.edges,[]);
        await click(id,'addStep');await fill(id,'proofTitle','直角条件');
        await click(id,'addStep');await fill(id,'proofTitle','应用勾股定理');
        let now=await value(id);const [condition,conclusion]=now.nodes.map(x=>x.id);
        await (await control(id,'premise')).selectOption(condition);await click(id,'addEdge');
        assert.deepEqual((await value(id)).edges,[{from:condition,to:conclusion,kind:'logic'}]);
        await (await control(id,'proofPick')).selectOption(condition);
        await (await control(id,'proofKind')).selectOption('condition');
        await click(id,'proofCheck');
        await fill(id,'proofCheckField','90','[data-key="target"]');
        await fill(id,'proofCheckField','90','[data-key="actual"]');
        const a=await value(id);assert.equal(a.applicabilityMap[conclusion],'satisfied');
        await fill(id,'proofCheckField','60','[data-key="actual"]');
        const b=await value(id);assert.equal(b.applicabilityMap[conclusion],'violated');
        assert.deepEqual(b.gaps,[]);assert.equal(b.verification,'not-verified');await undo();
        assert.equal((await value(id)).applicabilityMap[conclusion],'satisfied');
        await (await control(id,'proofPick')).selectOption(conclusion);
        const saved=await persistence(id,'T9A-angle-graph');
        results.push({item:'T9A',status:'pass',steps:'空图加条件与结论节点；拖之外的键盘可达连入操作；直角与非直角实例；撤销、复制、保存、重开',expect:['satisfied','violated',[],'not-verified'],actual:[a.applicability,b.applicability,b.gaps,b.verification],...saved});
      }else if(name==='R1'){
        await menu();await p.locator('#pop').getByRole('button',{name:/^内置示例/}).click();
        await p.locator('[data-atg-course="ATG-B4"]').click();
        await p.waitForFunction(()=>window.mathboard.read().docId==='course-ATG-B4');
        const g='b4s1-growth',id='b4s1-proof',edge='conditions-b4s1-proof';
        const state=async()=>{
          const s=await value(id),t=await value(g);
          return {current:t.current.per,limit:t.perLimit,ratio:t.ratioLimit,epsilon:t.epsilonLimit,
            structure:s.gaps,verification:s.verification,branches:{terms:s.applicabilityMap.terms,max:s.applicabilityMap.max,
            spectrum:s.applicabilityMap.spectrum,rank:s.applicabilityMap.rank}};
        };
        const initial=await state();
        assert.equal(initial.limit,0);assert.equal(initial.branches.max,'satisfied');
        const m=ctl(g,'m',':is(select)');
        if(await m.count())await (await control(g,'m',':is(select)')).selectOption('2^n');
        else await fill(g,'m','2^n');
        const exp=await state();assert.equal(exp.current,1);assert.equal(exp.limit,1);
        assert.equal(exp.branches.terms,'violated');assert.equal(exp.branches.max,'violated');
        assert.equal(exp.branches.spectrum,initial.branches.spectrum);assert.equal(exp.branches.rank,initial.branches.rank);
        assert.deepEqual(exp.structure,initial.structure);assert.equal(exp.verification,'not-verified');
        const statusCard=show(id).locator('.au-proof-state');
        assert.equal(await statusCard.getAttribute('data-applicability'),'violated');
        assert.match(await statusCard.innerText(),/路径未断[\s\S]*不适用[\s\S]*未核验/);
        const screenshot=await note('R1-B4-exponential',exp);
        await undo();assert.deepEqual(await state(),initial);
        await fill(g,'m','n+1',':is(input)');const unknown=await state();
        assert.equal(unknown.limit,null);assert.equal(unknown.branches.max,'unknown');await undo();
        await fill(g,'b','n');const ratio=await state();assert.equal(ratio.ratio,1);
        assert.equal(ratio.branches.spectrum,'violated');assert.equal(ratio.branches.rank,initial.branches.rank);await undo();
        await fill(g,'epsilon','1/20');const epsilon=await state();assert.equal(epsilon.epsilon,.05);
        assert.equal(epsilon.branches.spectrum,'violated');await undo();assert.deepEqual(await state(),initial);
        // Fit the actual course scope after inspector-oriented zoom.
        await p.locator('#fit').click();
        await cutConditionWire(edge);
        const disconnected=await state();assert.equal(disconnected.branches.max,'unknown');
        assert.equal(disconnected.branches.rank,initial.branches.rank);
        await undo();assert.deepEqual(await state(),initial);
        results.push({item:'R1',status:'pass',steps:'真实第四板，原表单换指数律、撤销；换未知律、常比、常误差；删除条件线与恢复',
          expect:'仅沿逻辑依赖传播；未知/断线非自动通过；结构/核验不被改写',actual:{initial,exp,unknown,ratio,epsilon,disconnected},image:screenshot.image});
      }else throw Error('Unknown test '+name);
    }catch(e){
      results.push({item:name==='R1'?'R1':name+'A',status:'fail',error:String(e),image:name+'-failure.png'});
      await p.screenshot({path:join(out,name+'-failure.png')}).catch(()=>{});
      console.error('FAIL',name,e);
    }
  }
  assert.deepEqual(errors,[]);
}catch(e){errors.push(String(e));}
finally{
  await writeFile(join(out,'results.json'),JSON.stringify({startedAt,endedAt:new Date().toISOString(),node:process.version,platform:process.platform,
    chromium:browser?.version(),viewport,results,errors,serverLog},null,2));
  await browser?.close();proc.kill();await rm(tmp,{recursive:true,force:true});
}
console.log(JSON.stringify({results,errors},null,2));
if(errors.length||results.length!==requested.length||results.some(x=>x.status!=='pass'))process.exitCode=1;
