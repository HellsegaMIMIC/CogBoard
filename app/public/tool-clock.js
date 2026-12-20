// Shared scheduling, revision fences and teardown. A loaded tool contributes
// only its clock profile; no tool name, formula, time unit or model lives here.
export function makeToolClock({lookup,profile,busy,bump,beforeStart,paint,refresh,save,
    now=()=>performance.now(),request=fn=>requestAnimationFrame(fn),cancel=id=>cancelAnimationFrame(id)}) {
  const running=new Map();
  let token=null,lastFrame=0,lastCheckpoint=0;
  function unschedule() {if(token!==null)cancel(token);token=null;}
  function schedule() {if(running.size&&token===null)token=request(tick);}
  function stop(key,settle=true) {
    if(!running.delete(key))return false;
    if(!running.size)unschedule();
    bump();
    if(settle){paint();save();}
    return true;
  }
  function stopAll(settle=true) {
    if(!running.size){unschedule();return;}
    for(const key of [...running.keys()])stop(key,false);
    if(settle)paint();
    save();
  }
  function tick(stamp) {
    token=null;
    if(!running.size)return;
    if(stamp-lastFrame>=1000/30-1){
      lastFrame=stamp;
      const moving=new Set(),finished=[];
      const halted=busy();
      for(const [key,before] of running){
        const n=lookup(key),handler=n&&profile(n);
        if(!handler||n.hidden||n.locked){finished.push(key);continue;}
        running.set(key,stamp);
        if(halted)continue;
        if(handler.advance(n,Math.max(0,stamp-before)))finished.push(key);
        moving.add(key);
      }
      if(finished.length){
        for(const key of finished)stop(key,false);
        paint();save();
      }else if(moving.size){
        refresh(moving);
        if(stamp-lastCheckpoint>400){save();lastCheckpoint=stamp;}
      }
    }
    schedule();
  }
  function play(n) {
    if(running.has(n.id)){stop(n.id);return false;}
    const handler=profile(n);
    if(!handler||n.hidden||n.locked)return false;
    handler.restart(n);
    if(!running.size){lastFrame=lastCheckpoint=now();beforeStart();}
    bump();running.set(n.id,now());paint();save();schedule();return true;
  }
  return Object.freeze({running,stop,stopAll,play});
}
