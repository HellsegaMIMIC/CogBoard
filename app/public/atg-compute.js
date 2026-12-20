import {atgPorts,computeAtg,readAtgOutput,standaloneAtg,toolTitles,validateAtg,markBroken,heal,remapEvidence} from './atg-runtime.js';

// The graph does not know about selected tensor coordinates, commercial
// IDs or proof preconditions. This adapter owns that meaning.
export const atgComputation={
 defaults(extra){
   const tool=extra.tool??'T1';
   return {tool,name:toolTitles[tool],config:extra.config??standaloneAtg(tool),atgVersion:1};
 },
 validate:validateAtg,disconnect:markBroken,connect:heal,remap:remapEvidence,
 strictBinding:n=>['T3','T5'].includes(n.tool),
 ports:(n,ctx)=>atgPorts(n,ctx.state),
 compute(n,ctx){
   const args=ctx.result.atgInputs[ctx.id]={};
   for(const [port,t] of ctx.inputs){
     if(n.tool==='T9'&&port==='conditions'){
       // An invalid precondition makes dependent claims unknown, while the
       // remaining dependency structure stays readable.
       if(t.e)try{args[port]=ctx.input(port).value}catch{}
       continue;
     }
     if(t.e||n.broken?.includes(port))args[port]=ctx.input(port).value;
   }
   const upstream=ctx.upstream('tensor');
   const focus=upstream?.port==='tensor'&&upstream.node?.tool==='T2'&&upstream.state?.focus;
   const config=n.tool==='T1'&&focus?{...n,config:{...n.config,focus}}:n;
   const value=computeAtg(config,args);
   ctx.setState(value);
   ctx.result.atg[ctx.id]=value; // historical viewers and MCP snapshots
   return {engine:'MathBoard · expression tools',precision:'mixed',type:'atg',operation:n.tool,value};
 },
 readOutput:(n,state,id)=>readAtgOutput(n,state,id),
 loadUI:()=>import('./atg-tool-ui.js').then(m=>m.atgToolUI)
};
