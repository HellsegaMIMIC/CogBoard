import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const folder=join(import.meta.dirname,'..','app');
export const app=folder;
const {chromium}=createRequire(join(app,'package.json'))('playwright');
export async function sandbox(env={}){
 const dir=await mkdtemp(join(tmpdir(),'mathboard142-test-'));
 const server=spawn(process.execPath,['server.mjs'],{cwd:app,env:{...process.env,PORT:'0',MB_MANAGED:'0',MATHBOARD_PROFILE:'verify-142',TMPDIR:dir,...env},stdio:['ignore','pipe','inherit']});
 let browser;
 try{
  const url=await new Promise((resolve,reject)=>{
   let buf='';const timer=setTimeout(()=>reject(Error('server: '+buf)),12000);
   server.on('exit',code=>{clearTimeout(timer);reject(Error('server exit '+code+': '+buf))});
   server.stdout.setEncoding('utf8').on('data',x=>{buf+=x;const match=buf.match(/http:\/\/127\.0\.0\.1:\d+\//);if(match){clearTimeout(timer);resolve(match[0])}});
  });
  browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-background-networking']});
  return {browser,url,async close(){await browser.close();server.kill();await once(server,'exit').catch(()=>{});await rm(dir,{recursive:true,force:true});}};
 }catch(e){await browser?.close();server.kill();throw e}
}
