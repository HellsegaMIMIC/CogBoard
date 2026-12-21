import {capabilitiesFor} from './tool-catalog.js';
import {editableScope,guardScope} from './ai-scope.js';
// Editing is never delegated to the relay: one live browser applies all
// mutations through the editor's ordinary transaction function and acks them.
export function mountBridge(container,{getState,getNotes,getSummary=getState,coEditor,applyOps,inkAI,visibleTools=()=>[]}) {
  if(globalThis.mathboardRuntimeSettings?.aiDisabled){container.textContent='此启动配置已禁用本机 AI。白板可独立使用。';return ()=>{};} 
  container.innerHTML=`
    <section class="mb-bridge" aria-label="本机 AI 工具">
      <div class="mbb-top">
        <span id="aiStatus" data-status="offline" role="status">等待连接</span>
        <div class="mbb-conn-actions">
          <button id="aiConnect" type="button" hidden>恢复</button>
          <button id="aiDisconnect" type="button">暂停</button>
        </div>
      </div>
      <div class="mbb-perm" data-grant="none">
        <div class="mbb-perm-head"><small id="aiWriteScope" aria-live="polite">仅只读</small><button id="aiRevokeWrite" type="button" hidden>撤回</button></div>
        <div class="mbb-grant"><button id="aiGrantSelection" type="button">授权选区</button><button id="aiGrantDocument" type="button">授权本板</button></div>
      </div>
      <div id="coPanel">
        <div class="mbb-subhead"><span>最近更改</span><small id="coCount"></small></div>
        <div id="coTimeline"></div>
        <small id="coHint" role="status"></small>
      </div>
      <div class="mbb-scope">
        <span>当前选区</span><b id="aiSelection"></b>
        <small id="aiRevision"></small>
      </div>
      <details id="coAdvanced"><summary>连接设置与记录</summary>
      <p class="mbb-intro">默认开放当前白板的文字笔记、学习回答与数学对象给可信本机工具。这里不内置模型，不主动发送资料。原始笔迹仍需套索后分享。</p>
      <div class="mbb-ink"><small id="inkScope"></small><button id="inkPermitOpen" type="button" hidden>分享手写原迹</button></div>
      <p class="mbb-detail" id="aiDetail" aria-live="polite"></p>
      <details><summary>如何连接外部智能体？</summary>
        <ol><li>在可信的本机 MCP 客户端中添加 AI白板（CogBoard）的 stdio 工具，按包内 AI-TOOLS.md 配置。</li>
        <li>命令为 <code>node</code>，参数为 <code>mcp.mjs</code> 的完整路径。无需在白板输入密钥。</li>
        <li>直接在已配置的客户端提问。文字笔记无需另开权限。只信任自己的系统账户和客户端：同一账户下的本机程序可能读取这个通道。若客户端联网，由其决定如何处理收到的文字。</li></ol>
        <p>先选中参数或计算对象，要求智能体读取端口、尺寸和修订号，再修改所选对象。</p>
        <p>连接随当前白板切换。最小化或被其他窗口遮挡不会断开；切换到其他白板标签、关闭窗口或点暂停会停止连接。手稿分享和待审转写不会跨板保留。</p>
      </details>
      <div class="mbb-log-head"><strong>工具记录</strong><span>本次会话</span></div>
      <ol id="aiEvents" aria-live="polite"></ol></details>
    </section>`;
  const $=id=>container.querySelector('#'+id);
  const ui={status:$('aiStatus'),selection:$('aiSelection'),revision:$('aiRevision'),connect:$('aiConnect'),
    disconnect:$('aiDisconnect'),detail:$('aiDetail'),events:$('aiEvents')};
  const pauseKey='mathboard.arch.ai.paused',ownerKey='mathboard.arch.ai.owner';
  const owner=crypto.randomUUID();
  let usableStorage=true,paused=false,localOwner=false;
  try{paused=localStorage.getItem(pauseKey)==='1'}catch{usableStorage=false}
  let docId=null,current=null,departing=false,code='offline',binding=Promise.resolve(),released=Promise.resolve();
  function owns(){
    if(!usableStorage)return localOwner;
    try{return localStorage.getItem(ownerKey)===owner&&localStorage.getItem(pauseKey)!=='1'}
    catch{return false}
  }
  const wanted=()=>!paused&&!departing&&owns();
  const valid=c=>current===c&&c.docId===getSummary().docId&&wanted();
  function status(next,detail) {
    code=next;
    if(next==='connected')refresh();
    inkAI?.connection(next==='connected');
    ui.status.dataset.status=next;
    ui.status.textContent=({offline:paused?'已暂停':'等待当前白板',connected:'已连接',connecting:'连接中',error:'已离线'})[next];
    ui.detail.textContent=detail || ({
      offline:paused?'已停止本机客户端的读取和写入。恢复后仅开放当前白板。':'切回此白板后自动连接。',
      connecting:'正在核验本机服务与浏览器会话…',
      connected:'只开放当前白板，含已保存的文字笔记和批注。可随时暂停。'
    })[next];
    ui.connect.hidden=!paused&&next!=='error';
    ui.connect.disabled=next==='connecting';
    ui.disconnect.hidden=paused;
    ui.connect.textContent=paused?'恢复':'重连';
  }
  function log(text,failed=false) {
    const line=document.createElement('li'), clock=document.createElement('time');
    clock.textContent=new Date().toTimeString().slice(0,8);
    line.append(clock,document.createTextNode(text));
    if(failed) line.className='mbb-failed';
    ui.events.prepend(line);
    while(ui.events.children.length>18) ui.events.lastElementChild.remove();
  }
  async function post(endpoint,body,channel='',opts={}) {
    const headers={'Content-Type':'application/json','X-MathBoard-Client':'1'};
    if(channel) headers['X-MB-Channel']=channel;
    const r=await fetch('/bridge/'+endpoint,{method:'POST',body:JSON.stringify(body),headers,
      cache:'no-store',credentials:'same-origin',redirect:'error',...opts});
    const val=await r.json();
    if(!r.ok) throw Error(val.error||'会话失效，请重试。');
    return val;
  }
  function release(c) {
    if(c?.channel) return post('unbind',{},c.channel,{keepalive:true}).catch(()=>{});
    return Promise.resolve();
  }
  let writeGrant=null;
  const getEditScope=()=>writeGrant?{mode:writeGrant.mode,ids:[...writeGrant.ids],bounds:writeGrant.bbox}:null;
  function scopeText(){
   const mode=writeGrant?.mode??'none';
   container.querySelector('.mbb-perm')?.setAttribute('data-grant',mode);
   $('aiWriteScope').textContent=writeGrant?(mode==='document'?'已授权本板':'已授权选区 · '+writeGrant.ids.size+' 项'):'仅只读 · 编辑需授权';
   $('aiRevokeWrite').hidden=!writeGrant;
   $('aiGrantSelection').classList.toggle('active',mode==='selection');
   $('aiGrantDocument').classList.toggle('active',mode==='document');
  }
  let co,loading;
  function loadRounds(){
    return loading??=import('./coauthor.js').then(({mountCoauthor})=>{
      co=mountCoauthor({$,getSummary,getState,getEditScope,...coEditor});
      co.refresh(getSummary());
      return co;
    }).catch(e=>{loading=null;$('coHint').textContent=e.message});
  }
  const clearScope=()=>{writeGrant=null;scopeText()};
  function stop(why='已断开本机工具。',failed=false) {
    const previous=current; current=null; clearScope(); co?.reset();
    previous?.abort.abort();
    if(previous) log(why,failed);
    status(failed?'error':'offline',failed?why:undefined);
    released=Promise.allSettled([released,release(previous)]).then(()=>{});
    return released;
  }
  function refresh() {
    const state=getSummary({});
    if(docId && state.docId!==docId) {
      stop('已关闭上一张白板的本机通道。');
      ui.events.replaceChildren();
    }
    docId=state.docId;
    const ids=state.selection||[];
    const labels={matrix:'矩阵',vectorPlot:'向量图',rc:'RC 实验',text:'文字',rect:'矩形',formula:'公式',functionPlot:'函数图',image:'图片'};
    const n=ids.length===1 && state.nodes?.find(x=>x.id===ids[0]);
    ui.selection.textContent=ids.length===1?(n?.name||labels[n?.type]||'连线')+'  ·  '+ids[0]:
      ids.length?ids.length+' 项，提问时请指明对象':'未选中对象';
    ui.revision.textContent='修订 '+state.revision+'  ·  '+(state.nodes?.length??0)+' 个对象';
    if(!co&&state.coRounds?.length)loadRounds();
    co?.refresh(state);
    inkAI?.refresh();
    if(!current&&code!=='error'&&wanted())start();
    return state;
  }
  async function pump(c) {
    try {
      while(valid(c)) {
        const task=await post('poll',{},c.channel,{signal:c.abort.signal});
        if(!valid(c)) break;
        if(!task.ticket) continue;
        const before=refresh();
        if(!valid(c) || task.docId!==before.docId) break;
        let result;
        const write=task.tool==='apply_ops';
        try {
          if(Date.now()>=task.deadline) result={ok:false,error:'任务已超时，请重新读取。'};
          else if(write) {
            const fence=async()=>valid(c)&&(await post('verify',{ticket:task.ticket},c.channel,{signal:c.abort.signal})).ok;
            const scope=writeGrant;
            guardScope(scope,before,task.args);
            const guardPlan=(state,plan)=>guardScope(scope,state,task.args,plan);
            const invoke=()=>applyOps(task.args,task.deadline,()=>valid(c)&&docId===task.docId&&scope===writeGrant,fence,guardPlan);
            result=inkAI?await inkAI.transact(task.client,task.args,invoke):await invoke();
            if(result.ok&&!result.duplicate&&(result.round||result.changedIds?.length)){await loadRounds();if(valid(c))co?.record()}
            if(!result.ok&&!result.code)result.code=errorCode(result.error);
          }
          else if(['external_status','external_start','external_stop'].includes(task.tool)){
            const object=before.nodes?.find(n=>n.id===task.args.objectId&&n.type==='externalSource'&&!n.hidden);
            if(!object) throw Error('当前白板中没有这个可见外部源对象。');
            const scope=writeGrant;
            if(task.tool!=='external_status'){
              if(!scope||object.locked||(scope.mode==='selection'&&!scope.ids.has(object.id)))
                throw Error('启动或停止外部程序需要当前白板的编辑授权。');
              const action=task.tool==='external_start'?'启动已配置的外部来源':'停止这个外部会话';
              if(!confirm('本机 AI 工具请求'+action+'。允许这次操作吗？'))
                throw Object.assign(Error('本人取消了外部操作。'),{code:'CANCELLED'});
              const fresh=getSummary();
              if(!valid(c)||scope!==writeGrant||fresh.docId!==before.docId||fresh.revision!==before.revision||Date.now()>=task.deadline||
                 !(await post('verify',{ticket:task.ticket},c.channel,{signal:c.abort.signal})).ok)
                throw Error('外部操作授权已过期，请重新读取白板。');
            }
            const {externalTool}=await import('./external-stream.js');
            if(!valid(c)||Date.now()>=task.deadline||(task.tool!=='external_status'&&(writeGrant!==scope||getSummary().revision!==before.revision))) throw Error('外部操作会话已失效。');
            result=await externalTool(task.tool,task.args,before);
            if(result&&typeof result.ok!=='boolean')result={ok:true,...result};
            if(result?.ok)result.revision=before.revision;
          }
          else if(task.tool==='get_context'){
            await loadRounds();
            if(!valid(c)||!co)throw Error('请重新连接当前白板');
            result=co.context();
          }
          else if(task.tool==='get_state') {
            result={...getState({ids:task.args.ids}),ok:true,toolCatalog:capabilitiesFor(before,visibleTools(),!!writeGrant),
              editScope:getEditScope()};
            // Hidden mind maps or notes are not silently exposed through the
            // board's general math snapshot. Keep IDs useful to the user.
            for(const n of result.nodes)if(n.hidden&&['text','rect','sticky','callout','frame','ellipse','diamond','divider'].includes(n.type)){delete n.text;n.name='隐藏的文字对象';}
            if(getNotes)Object.assign(result,getNotes({ids:task.args.ids}));
            if(result.computeSupport)result.computeSupport.notes=result.computeSupport.notes.replace('Study responses are private.','Visible committed study answers are in notes.');
            if(inkAI)result=inkAI.state(result,task.client);
          }
          else if(task.tool==='get_notes'&&getNotes)result={ok:true,docId:c.docId,revision:before.revision,...getNotes(task.args)};
          else if(inkAI) result=await inkAI.tool(task.client,task.tool,task.args);
          else result={ok:false,error:'不支持该工具。'};
          if(!result || typeof result.ok!=='boolean') result={ok:false,error:'未获得有效的画布回执，请重新读取。'};
          if(new Blob([JSON.stringify(result)]).size>1980000) result={ok:false,error:'结果太大，请分批按对象 ID 读取，或用 get_notes 分页读取笔记。'};
        } catch(e) {
          result={ok:false,code:e.code||errorCode(e.message),error:String(e?.message||'工具处理失败').slice(0,300),revision:before.revision};
        }
        if(!valid(c) || refresh().docId!==task.docId) break;
        const inkLabel=({get_context:"读取变化",get_ink_selection:'读取选中笔迹',render_selection:'读取选区裁图',propose_transcription:'提议转写',external_status:'读取外部来源状态',external_start:'启动外部来源',external_stop:'停止外部来源'})[task.tool];
        const label=inkLabel|| (result.duplicate?'重发 · 未重复执行':write?'写入 '+task.args.ops.length+' 步':task.tool==='get_notes'?'读取笔记':'读取'+(task.args.ids?.length?'对象':'画布'));
        log(label+(result.ok?' · r'+result.revision:' · '+(result.code||'失败')),!result.ok);
        // Write returns only after the shared editor committed; an inactive tab
        // must not block its response by waiting for a suspended rAF loop.
        await post('ack',{ticket:task.ticket,result},c.channel,{signal:c.abort.signal});
      }
    } catch(e) {
      if(current===c) await stop(e instanceof TypeError?'本机服务已离线，请检查启动窗口并重试。':e.message,wanted());
    }
    if(current===c&&!valid(c))await stop();
  }
  $('inkPermitOpen').onclick=()=>inkAI?.share();
  function start(){
    if(current||!wanted())return;
    const c=current={docId,abort:new AbortController()};
    status('connecting');
    binding=binding.then(async()=>{
      await released;
      if(!valid(c)){if(current===c)stop();return;}
      try{
        const r=await post('bind',{docId:c.docId,follow:usableStorage},'',{signal:AbortSignal.timeout(6000)});
        c.channel=r.channel;
        if(!valid(c)){if(current===c)stop();await release(c);return;}
        status('connected'); log('已跟随当前白板'); pump(c);
      }catch(e){
        if(current===c)stop(e instanceof TypeError?'找不到本机服务，请从启动窗口的地址重新打开。':e.message,true);
      }
    });
  }
  function activate(event){
    // Browser focus, not OS app focus, chooses the tab. Leaving Chrome to
    // type into a local MCP client does not cancel a still-visible tab.
    if(paused||departing||document.hidden||(!document.hasFocus()&&event?.type!=='pointerdown'&&event?.type!=='visibilitychange'&&!(event?.type==='click'&&event.isTrusted)))return;
    localOwner=true;
    if(usableStorage)try{localStorage.setItem(ownerKey,owner)}catch{return;}
    if(code==='error')status('offline');
    refresh();
  }
  function setPaused(on,event){
    paused=on;
    if(usableStorage)try{if(on)localStorage.setItem(pauseKey,'1');else localStorage.removeItem(pauseKey)}catch{}
    if(on)stop('已暂停本机连接。');
    else{status('offline');activate(event);}
  }
  const authorize=mode=>{
   try{if(paused||!current)throw Error('请先恢复本机连接');
    if(mode==='document'&&!confirm('允许已连接的可信本机工具编辑当前白板，直到切换、刷新、暂停或撤回？'))return;
    writeGrant=editableScope(getSummary(),mode);scopeText();log('已授予 '+(mode==='selection'?'选区':'本板')+' 编辑');
   }catch(e){ui.detail.textContent=e.message}
  };
  $('aiGrantSelection').onclick=()=>authorize('selection');
  $('aiGrantDocument').onclick=()=>authorize('document');
  $('aiRevokeWrite').onclick=()=>{clearScope();log('已撤回编辑授权')};
  ui.connect.onclick=event=>setPaused(false,event);
  ui.disconnect.onclick=()=>setPaused(true);
  window.addEventListener('focus',activate);
  document.addEventListener('visibilitychange',event=>{if(!document.hidden)activate(event);});
  document.addEventListener('pointerdown',event=>{if(event.isTrusted&&(!owns()||code==='error'))activate(event);},{capture:true});
  window.addEventListener('storage',event=>{
    if(event.key===pauseKey){paused=event.newValue==='1';if(paused)stop();else activate();}
    if(event.key===ownerKey&&event.newValue!==owner&&current)stop();
  });
  window.addEventListener('pagehide',()=>{departing=true;stop();});
  window.addEventListener('pageshow',()=>{departing=false;activate();});
  status('offline'); refresh(); activate();
  return refresh;
}

// Keep the original user-facing error alongside a stable kind for clients.
function errorCode(message=''){
  if(/锁定|解锁/.test(message))return 'LOCKED';
  if(/播放/.test(message))return 'PLAYING';
  if(/修订|冲突|requestId/.test(message))return 'CONFLICT';
  if(/编辑|正在写|正在书写/.test(message))return 'BUSY';
  if(/过期|失效/.test(message))return 'EXPIRED';
  if(/撤销|取消/.test(message))return 'CANCELLED';
  return 'REJECTED';
}
